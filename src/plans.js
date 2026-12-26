'use strict';
const QueryPlans=(()=>{
  const maxBytes=8*1024*1024;
  const names='Index Seek|Index Scan|Table Scan|Clustered Index Seek|Clustered Index Scan|Key Lookup|RID Lookup|Nested Loops|Hash Match|Merge Join|Filter|Sort|Top|Compute Scalar|Table Insert|Index Insert|Clustered Index Insert|Table Update|Index Update|Clustered Index Update|Table Delete|Index Delete|Clustered Index Delete|Table Spool|Index Spool|Window Spool|Window Aggregate|Sequence|Sequence Project|Segment|Stream Aggregate|Concatenation|Parallelism|Adaptive Join|Assert|Bitmap|Constant Scan|Remote Query|Remote Scan|Table-valued function|Columnstore Index Scan|Clustered Columnstore Index Scan'.split('|');
  const operators=new Map(names.map(x=>[x.toLowerCase(),x]));
  function number(el,key){
    const value=el?.getAttribute(key);
    if(!value || value.length>32 || !/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value))return null;
    const n=Number(value);
    return Number.isFinite(n)?n:null;
  }
  function operator(el){
    const value=operators.get((el.getAttribute('PhysicalOp')||'').toLowerCase());
    const logical=operators.get((el.getAttribute('LogicalOp')||'').toLowerCase());
    if(logical==='Key Lookup' || logical==='RID Lookup')return logical;
    const lookup=[...el.children].find(e=>/^(IndexScan|TableScan)$/.test(e.localName) &&
      /^(true|1)$/i.test(e.getAttribute('Lookup')));
    if(lookup)return value==='RID Lookup' || lookup.localName==='TableScan'?'RID Lookup':'Key Lookup';
    return value || null;
  }
  function summarise(el,parent,depth){
    const info=[...el.children].find(e=>e.localName==='RunTimeInformation');
    const threads=info?[...info.children].filter(e=>e.localName==='RunTimeCountersPerThread'):[];
    function metric(key,aggregate=(a,b)=>a+b){
      const values=threads.map(e=>number(e,key));
      if(!values.length || values.includes(null))return null;
      const n=values.reduce((a,b)=>aggregate(a,b));
      return Number.isFinite(n)?n:null;
    }
    return {id:number(el,'NodeId'),parent,depth,op:operator(el),est:number(el,'EstimateRows'),
      actual:metric('ActualRows'),reads:metric('ActualLogicalReads'),cpu:metric('ActualCPUms'),
      elapsed:metric('ActualElapsedms',Math.max),executions:metric('ActualExecutions')};
  }
  function parse(buffer){
    if(buffer.byteLength>maxBytes)throw Error('size');
    const [a,b]=new Uint8Array(buffer);
    const encoding=a===0xff || b===0?'utf-16le':a===0xfe || a===0?'utf-16be':'utf-8';
    const xml=new TextDecoder(encoding,{fatal:true}).decode(buffer);
    // Parse a detached document only. Disallow DTDs, entities and processing
    // instructions before parsing. Never insert XML nodes or raw attributes.
    if(/<!\s*(?:DOCTYPE|ENTITY)|<\?(?!xml\s)/i.test(xml))throw Error('invalid');
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    const root=doc.documentElement,ns=root.namespaceURI;
    if(root.localName!=='ShowPlanXML' || (ns && ns!=='http://schemas.microsoft.com/sqlserver/2004/07/showplan') ||
      doc.getElementsByTagNameNS('*','parsererror').length)throw Error('invalid');
    const plans=[];
    let total=0;
    for(const query of root.getElementsByTagNameNS(ns,'QueryPlan')){
      const stmt=query.parentElement;
      const source=stmt.getAttribute('StatementText')||'';
      const target=/\binsert\s+(?:into\s+)?@(baseline|narrow|covered|automatic)\b/i.exec(source);
      const lab=target && /#NcsQueryLabOrders\b/i.test(source)?target[1].toLowerCase():null;
      const times=[...query.children].find(e=>e.localName==='QueryTimeStats');
      const nodes=[];
      function visit(node,parent,depth,nesting){
        if(nesting>192)throw Error('complex');
        for(const child of node.children){
          if(child.namespaceURI!==ns || child.localName==='QueryPlan')continue;
          if(child.localName==='RelOp'){
            if(++total>2000)throw Error('complex');
            const pos=nodes.length;
            nodes.push(summarise(child,parent,depth));
            visit(child,pos,depth+1,nesting+1);
          }else visit(child,parent,depth,nesting+1);
        }
      }
      visit(query,null,0,0);
      if(!nodes.length)continue;
      const cpu=number(times,'CpuTime'),elapsed=number(times,'ElapsedTime');
      const runtime=nodes.some(n=>[n.actual,n.reads,n.cpu,n.elapsed,n.executions].some(v=>v!==null));
      plans.push({lab,rows:number(stmt,'StatementEstRows'),cpu,elapsed,nodes,runtime});
    }
    if(!plans.length)throw Error('empty');
    return plans;
  }
  function view({$,text,t}){
    const messages={
      size:['Choose a plan up to 8 MiB.','請選擇不超過 8 MiB 的檔案。'],
      invalid:['Unable to read this file. Choose a SQL Server ShowPlan XML file without a DTD or stylesheet.','無法讀取此檔案。請選擇不含 DTD 或樣式表的 SQL Server ShowPlan XML。'],
      empty:['No relational operators found. Save a plan for a query with a data source.','找不到關聯運算子，請儲存包含資料來源的查詢計劃。'],
      complex:['Save a smaller plan with up to 2,000 operators and fewer nested elements.','請選用較少巢狀元素、最多 2,000 個運算子的計劃。'],
      busy:['Reading local plan…','正在讀取本機計劃…'],
      idle:['Import a plan to inspect operators, row estimates and recorded reads.','匯入計劃後，即可查看運算子、估計列數和實際讀取資料。']
    };
    const labs={
      baseline:['1 · Heap before indexing','1 · 建立索引前'],
      narrow:['2 · Forced non-covering','2 · 強制非覆蓋索引'],
      covered:['3 · Forced covering','3 · 強制覆蓋索引'],
      automatic:['4 · Optimiser choice','4 · 最佳化器選擇']
    };
    const format=v=>v===null?'—':v>0 && (v<0.001 || v>=1e12)?v.toExponential(2):v.toLocaleString('en-US');
    const ms=v=>format(v)+(v===null?'':' ms');
    let plans=[],selected=0,status='idle',version=0;
    let capture=0, recorded=false;
    function chooseRecording(index){
      version++;
      recorded=true;
      plans=labMeasurements.cases[capture].plans;
      selected=index;
      status='ok';
      render();
    }
    const prices=labMeasurements.cases.map((sample,i)=>{
      const b=document.createElement('button');
      b.className='action';
      b.textContent='HK$'+sample.min;
      b.onclick=()=>{
        capture=i;
        chooseRecording(recorded?selected:1);
      };
      $('prices').append(b);
      return b;
    });
    const labels=[['Table scan','全表掃描'],['Non-covering','非覆蓋索引'],['Covering','覆蓋索引'],['Optimiser choice','最佳化器自選']];
    const cards=labels.map((_,i)=>{
      const button=document.createElement('button');
      for(const tag of ['span','strong','small'])button.append(document.createElement(tag));
      button.setAttribute('aria-controls','planResults');
      button.onclick=()=>{
        chooseRecording(i);
        $('planStatus').scrollIntoView({block:'start'});
        $('statement').focus({preventScroll:true});
      };
      $('recordCards').append(button);
      return button;
    });
    function showCapture(){
      const sample=labMeasurements.cases[capture];
      prices.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===capture)));
      cards.forEach((button,i)=>{
        const plan=sample.plans[i];
        button.setAttribute('aria-pressed',String(recorded&&i===selected));
        button.children[0].textContent=t(...labels[i]);
        button.children[1].textContent=format(sample.reads[i]);
        button.children[2].textContent='CPU '+ms(plan.cpu)+' · '+t('Elapsed ','經過 ')+ms(plan.elapsed);
      });
      const common=t('All four plans returned '+format(sample.rows)+' matching rows. ','四個方案均傳回相同的 '+format(sample.rows)+' 筆訂單。');
      text('sampleHint',common+(capture===0?
        t('The narrow index required 14 reads for the seek and 4,027 for RID lookups. The covering index avoided the lookups.',
          '非覆蓋索引的搜尋需要 14 次讀取，另有 4,027 次 RID 回表讀取。覆蓋索引省去回表。'):
        t('The model crosses at HK$900–910. In this capture both thresholds still favour the scan over the non-covering index. The optimiser chose the covering index for both.',
          '模型在 HK$900 至 HK$910 之間出現交叉。實測兩個門檻皆是全表掃描比非覆蓋索引讀取少，最佳化器兩次均選擇覆蓋索引。')));
    }
    const picker=$('planFile');
    $('openPlan').onclick=()=>picker.click();
    function reset(next){
      recorded=false;
      plans=[];
      selected=0;
      status=next;
      version++;
      render();
    }
    $('clearPlan').onclick=()=>reset('idle');
    picker.onchange=async()=>{
      const file=picker.files[0];
      picker.value='';
      if(!file)return;
      reset('busy');
      const id=version;
      try{
        if(file.size>maxBytes)throw Error('size');
        const buffer=await file.arrayBuffer();
        if(id!==version)return;
        plans=parse(buffer);
        selected=Math.max(0,plans.findIndex(p=>p.lab));
        status='ok';
      }catch(e){
        if(id!==version)return;
        status=Object.hasOwn(messages,e.message)?e.message:'invalid';
      }
      render();
    };
    $('statement').onchange=e=>{selected=Number(e.target.value);showCapture();detail();};
    function detail(){
      const p=plans[selected];
      text('planEst',format(p.rows));
      text('planCPU',ms(p.cpu));
      text('planElapsed',ms(p.elapsed));
      text('planKind',p.runtime?t('Runtime counters present','包含執行階段計數器'):
        t('No operator runtime counters. For actual rows, capture an actual execution plan.','沒有運算子執行階段計數器。若要查看實際列數，請擷取實際執行計劃。'));
      text('planNote',recorded?t('Table Insert writes the result and is excluded from the source read count. Its time is part of the statement.','Table Insert 負責寫入結果，讀取次數不計入來源表統計，時間則包含在陳述式內。'):p.lab?t('Lab statement identified by its INSERT target. Statement timing includes result capture. Check the source operators below.',
        '按 INSERT 目標辨認測試陳述式。陳述式時間包括儲存結果的時間，請查看下方來源運算子。'):
        t('No lab label recognised. Match the statement and filters in SSMS before comparing.',
          '未能辨認測試標記，請在 SSMS 核對陳述式及篩選條件。'));
      const body=$('planNodes');
      body.replaceChildren();
      const titles=[...$('operatorTree').tHead.rows[0].cells].map(c=>c.textContent);
      p.nodes.forEach((n,i)=>{
        const row=body.insertRow(),title=row.insertCell();
        const name=n.op || t('Other operator','其他運算子');
        row.className=/lookup/i.test(name)?'fetch':/seek/i.test(name)?'search':/scan/i.test(name)?'sweep':'';
        title.style.setProperty('--level',Math.min(6,n.depth));
        const label=document.createElement('strong'),ref=document.createElement('small');
        label.textContent=name;
        ref.textContent='#'+(i+1)+(n.parent===null?t(' · Root',' · 根節點'):t(' · Parent #',' · 上層 #')+(n.parent+1));
        title.append(label,ref);
        [n.est,n.executions,n.actual,n.reads,n.cpu,n.elapsed].forEach((v,k)=>{
          const cell=row.insertCell();
          cell.dataset.label=titles[k+1];
          cell.textContent=format(v);
        });
      });
    }
    function render(){
      showCapture();
      const loaded=status==='ok';
      $('planResults').hidden=!loaded;
      $('clearPlan').hidden=status==='idle';
      $('statement').replaceChildren();
      $('planNodes').replaceChildren();
      text('planStatus',recorded?t('Recorded · SQL Server '+labMeasurements.version+' · HK$'+labMeasurements.cases[capture].min+'+','實測記錄 · SQL Server '+labMeasurements.version+' · HK$'+labMeasurements.cases[capture].min+' 起'):loaded?plans.length+t(plans.length===1?' statement imported':' statements imported',' 個陳述式已匯入'):t(...messages[status]));
      if(!loaded){
        for(const id of ['planCPU','planEst','planElapsed','planNote','planKind'])text(id,'');
        return;
      }
      plans.forEach((p,i)=>{
        const name=p.lab?t('Lab ','測試 ')+t(...labs[p.lab]):t('Statement','陳述式');
        $('statement').add(new Option('#'+(i+1)+' · '+name,String(i)));
      });
      $('statement').value=String(selected);
      detail();
    }
    return render;
  }
  return {parse,view};
})();
