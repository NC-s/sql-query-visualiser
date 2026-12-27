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
      ...(threads.length>1?{threads:threads.length}:{}),actual:metric('ActualRows'),reads:metric('ActualLogicalReads'),cpu:metric('ActualCPUms'),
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
      const target=/\binsert\s+(?:into\s+)?@(baseline|keychoice|narrow|covered|automatic)\b/i.exec(source);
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
  // EstimateRows is per execution. Many seeks/lookup operators run once per
  // qualifying row. A parallel worker count is not a serial execution count.
  function rowGap(n){
    if(n.threads>1 || !Number.isSafeInteger(n.executions) || n.executions<=0 ||
       !Number.isFinite(n.est) || !Number.isFinite(n.actual))return null;
    const mean=n.actual/n.executions;
    const smaller=Math.min(mean,n.est);
    const ratio=mean===n.est?1:smaller===0?null:Math.max(mean,n.est)/smaller;
    return {mean,ratio,direction:Math.sign(mean-n.est)};
  }
  function view({$,text,t,saveURL,applyCapture,navigate}){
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
      keychoice:['2a · Key-only available, no hint','2a · 只有非覆蓋索引，無索引提示'],
      narrow:['2 · Forced non-covering','2 · 強制非覆蓋索引'],
      covered:['3 · Forced covering','3 · 強制覆蓋索引'],
      automatic:['4 · Optimiser choice','4 · 最佳化器選擇']
    };
    const format=v=>v===null?'—':v>0 && (v<0.001 || v>=1e12)?v.toExponential(2):v.toLocaleString('en-US');
    const ms=v=>format(v)+(v===null?'':' ms');
    const labels=[['Table scan','全表掃描'],['Non-covering','非覆蓋索引'],['Covering','覆蓋索引'],['Optimiser choice','最佳化器自選']];
    const cases=labMeasurements.cases;
    const params=new URLSearchParams(location.search);
    const labIndex=key=>cases[0].plans.findIndex(p=>p.lab===params.get(key));
    let capture=Math.max(0,cases.findIndex(c=>String(c.min)===params.get('capture')));
    let inspected=labIndex('plan');
    let plans=[],selected=0,status='ok',version=0,recorded=true;
    let matched=false,previousCover,report,inspectorBackup=null,changes=[];
    function make(tag,className,content){
      const node=document.createElement(tag);
      if(className)node.className=className;
      if(content!==undefined)node.textContent=content;
      return node;
    }
    function option(p,i){
      const name=p.lab?t('Lab ','測試 ')+t(...labs[p.lab]):t('Statement','陳述式');
      return new Option('#'+(i+1)+' · '+name,String(i));
    }
    for(const id of ['compareControl','recordedControl']){
      const box=$(id);
      box.ontoggle=saveURL;
      if(params.get('control')==='1' && params.get('section')===(id==='compareControl'?'compare':'recorded'))box.open=true;
    }
    function write(search){
      const sample=cases[capture];
      if(!matched)search.set('capture',sample.min);
      const section=search.get('section');
      if(sample.min===910 && ((section==='compare' && $('compareControl').open && !$('pairEvidence').hidden) ||
          (section==='recorded' && $('recordedControl').open)))search.set('control','1');
      search.set('plan',sample.plans[inspected].lab);
      for(const slot of sides)search.set('plan'+slot.id,sample.plans[slot.builtIn].lab);
    }
    function sync(state,currentReport){
      report=currentReport;
      const found=cases.findIndex(c=>c.min===state.min);
      // A matching price alone says nothing about distribution, filters or key order.
      changes=[];
      if(state.size!==cases[0].size)changes.push(t('order count','訂單數量'));
      if(state.skew!=='retail')changes.push(t('distribution','分店分布'));
      if(state.branch!==2)changes.push(t('branch','分店'));
      if(state.key!=='bt')changes.push(t('index key','索引鍵'));
      if(found<0)changes.push(t('minimum','最低金額'));
      if(!changes.length && (!report.same || cases[found].rows!==report.rows.length))
        changes.push(t('result set','結果集'));
      matched=!changes.length;
      if(matched)capture=found;
      if(inspected<0 || (matched && (inspected===1 || inspected===2 ||
          (previousCover!==undefined && state.cover!==previousCover))))inspected=state.cover?2:1;
      previousCover=state.cover;
      if(recorded){
        plans=cases[capture].plans;
        selected=inspected;
      }
      text('simulationSummary',t(...labels[state.cover?2:1])+' · '+format(report.active.cost)+t(' distinct pages',' 個不同頁面'));
      render();
      sides.forEach(drawSide);
      describePair();
    }
    function chooseRecording(index,load=false){
      version++;
      if(!recorded && status==='ok')inspectorBackup={plans,selected};
      recorded=true;
      inspected=index;
      status='ok';
      applyCapture(cases[capture].min,index,matched || load);
    }
    function pricesFor(id){
      return cases.map((sample,i)=>{
        const b=make('button','action','HK$'+sample.min);
        b.onclick=()=>{
          capture=i;
          // Changing the comparison threshold must leave private plans intact.
          if(id==='comparePrices')applyCapture(sample.min,inspected,matched);
          else chooseRecording(inspected);
        };
        $(id).append(b);
        return b;
      });
    }
    const prices=pricesFor('prices'),comparePrices=pricesFor('comparePrices');
    $('loadCapture').onclick=()=>chooseRecording(inspected,true);
    $('tryCrossing').onclick=()=>{
      capture=cases.findIndex(c=>c.min===900);
      chooseRecording(1,true);
      navigate('simulation','curve');
    };
    const cards=labels.map((_,i)=>{
      const button=make('button');
      for(const tag of ['span','strong','small'])button.append(make(tag));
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
      const sample=cases[capture];
      const local=!recorded && status==='ok';
      const active=recorded?selected:inspected;
      text('recordedSummary',local?t('Local import','本機匯入'):
        matched?t(...labels[active])+' · '+format(sample.reads[active])+t(' logical reads',' 次邏輯讀取'):
        t('Separate example','獨立範例'));
      for(const buttons of [prices,comparePrices])buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===capture)));
      cards.forEach((button,i)=>{
        const plan=sample.plans[i];
        button.setAttribute('aria-pressed',String(recorded&&i===selected));
        button.children[0].textContent=t(...labels[i]);
        button.children[1].textContent=format(sample.reads[i]);
        button.children[2].textContent='CPU '+ms(plan.cpu)+' · '+t('Elapsed ','經過 ')+ms(plan.elapsed);
      });
      const common=t('All four plans returned '+format(sample.rows)+' matching rows. ','四個方案均傳回相同的 '+format(sample.rows)+' 筆訂單。');
      text('sampleHint',common+(capture===0?
        t('The non-covering index needed 14 reads for the seek and 4,027 for RID lookups. Covering removed the lookups.',
          '非覆蓋索引的搜尋需要 14 次讀取，另有 4,027 次 RID 回表讀取。覆蓋索引省去回表。'):
        t('The optimiser chose a covering index at both HK$900 and HK$910. Each used six source reads.',
          '最佳化器在 HK$900 及 HK$910 均選擇覆蓋索引，來源資料表的邏輯讀取均為六次。')));
      showControl($('recordedControl'),sample);
      $('loadCapture').hidden=matched;
      $('pairStatus').classList.toggle('different',!matched);
      text('pairStatus',matched?
        t('Linked to simulation · Same dataset, filters and key order.','已連結模擬 · 資料集、篩選及索引鍵順序相同。'):
        t('Separate example · Different '+changes.join(', ')+'. Load this preset to replace the simulated query.',
          '獨立範例 · '+changes.join('、')+'不同。套用此設定會取代模擬查詢。'));
      $('evidence').firstElementChild.hidden=!matched;
      $('unitsBody').replaceChildren();
      if(matched){
        [sample.size/QueryEngine.capacity,report.narrow.cost,report.covered.cost].forEach((cost,i)=>{
          const row=$('unitsBody').insertRow();
          for(const value of [t(...labels[i]),format(cost),format(sample.reads[i])])row.insertCell().textContent=value;
        });
      }
    }
    async function readLocal(file){
      if(file.size>maxBytes)throw Error('size');
      return parse(await file.arrayBuffer());
    }
    function problem(e){
      return Object.hasOwn(messages,e.message)?e.message:'invalid';
    }
    const picker=$('planFile');
    $('openPlan').onclick=()=>picker.click();
    function reset(next){
      recorded=false;
      inspectorBackup=null;
      plans=[];
      selected=0;
      status=next;
      version++;
      render();
    }
    $('clearPlan').onclick=()=>reset('idle');
    $('restoreImport').onclick=()=>{
      if(!inspectorBackup)return;
      version++;
      recorded=false;
      ({plans,selected}=inspectorBackup);
      inspectorBackup=null;
      render();
      $('planStatus').scrollIntoView({block:'start'});
      $('statement').focus({preventScroll:true});
    };
    picker.onchange=async()=>{
      const file=picker.files[0];
      picker.value='';
      if(!file)return;
      reset('busy');
      const id=version;
      try{
        const next=await readLocal(file);
        if(id!==version)return;
        plans=next;
        selected=Math.max(0,plans.findIndex(p=>p.lab));
        status='ok';
      }catch(e){
        if(id!==version)return;
        status=problem(e);
      }
      render();
    };
    $('statement').onchange=e=>{
      const index=Number(e.target.value);
      if(recorded)return chooseRecording(index);
      selected=index;
      render();
    };
    function gapLabel(n){
      const gap=rowGap(n);
      if(!gap)return null;
      const {mean,ratio,direction}=gap;
      const multiple=Number.isFinite(ratio)?format(Number(ratio.toPrecision(3)))+'× ':null;
      const label=direction===0?t('On estimate','符合估計'):!multiple?
        (direction>0?t('Above estimate','高於估計'):t('Below estimate','低於估計')):
        (direction>0?t('Actual = '+multiple+'estimate','實際為估計的 '+multiple):t('Estimate = '+multiple+'actual','估計為實際的 '+multiple));
      return make('small',ratio===null || ratio>=2?'gap alert':'gap',format(mean)+t(' actual/run · ',' 實際／次 · ')+label);
    }
    function detail(){
      const p=plans[selected];
      text('planEst',format(p.rows));
      text('planActual',format(p.nodes[0].actual));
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
        const hint=gapLabel(n);
        if(hint)title.append(hint);
        [n.est,n.executions,n.actual,n.reads,n.cpu,n.elapsed].forEach((v,k)=>{
          const cell=row.insertCell();
          cell.dataset.label=titles[k+1];
          cell.textContent=format(v);
        });
      });
    }
    // Moving a slider must not rebuild a private tree with up to 2,000 nodes.
    let displayed,displayLanguage;
    function render(){
      showCapture();
      updateClear();
      const lang=document.documentElement.lang;
      const loaded=status==='ok';
      const caption=recorded?
        (matched?t('Recorded','實測記錄'):t('Separate example','獨立範例'))+
        ' · SQL Server '+labMeasurements.version+' · HK$'+cases[capture].min+t('+',' 起'):
        loaded?plans.length+t(plans.length===1?' statement imported':' statements imported',' 個陳述式已匯入'):
        t(...messages[status]);
      if($('planStatus').textContent!==caption)text('planStatus',caption);
      if(status==='ok' && plans[selected]===displayed && displayLanguage===lang)return;
      displayed=plans[selected];
      displayLanguage=lang;
      $('planResults').hidden=!loaded;
      $('clearPlan').hidden=status==='idle';
      $('restoreImport').hidden=!inspectorBackup;
      $('statement').replaceChildren();
      $('planNodes').replaceChildren();
      if(!loaded){
        for(const id of ['planCPU','planEst','planActual','planElapsed','planNote','planKind'])text(id,'');
        return;
      }
      $('statement').replaceChildren(...plans.map(option));
      $('statement').value=String(selected);
      detail();
    }
    // Each side owns a private file, a statement cursor and a fallback built-in
    // selection. Only that last selection is ever serialised to a link.
    function createSide(id,fallback){
      const initial=labIndex('plan'+id);
      const slot={id,builtIn:initial<0?fallback:initial,local:null,cursor:0,version:0,message:null};
      const root=make('section','compareSide');
      root.id='side'+id;
      const head=make('div','slotHead'),label=make('label','slotLabel',id);
      const choose=make('select'),load=make('button','action'),input=make('input');
      const clear=make('button','action'),status=make('p','slotStatus'),info=make('div','slotInfo');
      const list=make('ol','opList');
      status.setAttribute('role','status');
      choose.id='planChoice'+id;
      label.htmlFor=choose.id;
      input.id='planFile'+id;
      input.type='file';input.accept='.sqlplan,.xml';input.hidden=true;
      load.id='openPlan'+id;
      input.setAttribute('aria-labelledby',load.id);
      clear.id='clearPlan'+id;
      head.append(label,choose,load,clear,input);
      root.append(head,status,info,list);
      $('compareSides').append(root);
      Object.assign(slot,{choose,load,clear,status,info,list});
      load.onclick=()=>input.click();
      clear.onclick=()=>{
        slot.version++;
        slot.local=null;
        slot.message=null;
        drawSide(slot);
        describePair();
        choose.focus();
      };
      choose.onchange=()=>{
        if(slot.local)slot.cursor=Number(choose.value);
        else slot.builtIn=Number(choose.value);
        drawSide(slot);
        describePair();
        saveURL();
      };
      $('jump'+id).onclick=()=>{
        root.scrollIntoView({block:'start'});
        choose.focus({preventScroll:true});
      };
      input.onchange=async()=>{
        const file=input.files[0];
        input.value='';
        if(!file)return;
        const current=++slot.version;
        slot.message='busy';
        updateClear();
        drawSide(slot);
        try{
          const next=await readLocal(file);
          if(current!==slot.version)return;
          slot.local=next;
          slot.cursor=Math.max(0,next.findIndex(p=>p.lab));
          slot.message=null;
        }catch(e){
          if(current!==slot.version)return;
          slot.message=problem(e);
        }
        drawSide(slot);
        describePair();
      };
      return slot;
    }
    const sides=[createSide('A',1),createSide('B',2)];
    function updateClear(){
      $('clearImports').hidden=!inspectorBackup && (recorded||status==='idle') &&
        !sides.some(slot=>slot.local||slot.message);
    }
    $('clearImports').onclick=()=>{
      for(const slot of sides){
        slot.version++;
        slot.local=null;
        slot.message=null;
        drawSide(slot);
      }
      inspectorBackup=null;
      $('restoreImport').hidden=true;
      if(!recorded)reset('idle');
      describePair();
      sides[0].choose.focus();
    };
    $('compareCurrent').onclick=()=>{
      const slot=sides[0];
      slot.version++;
      slot.message=null;
      if(recorded){
        slot.local=null;
        slot.builtIn=selected;
      }else{
        slot.local=plans;
        slot.cursor=selected;
      }
      drawSide(slot);
      describePair();
      navigate('compare');
    };
    function current(slot){
      return slot.local?slot.local[slot.cursor]:cases[capture].plans[slot.builtIn];
    }
    function drawSide(slot){
      const {id,choose,load,clear,info,status,list,local,builtIn}=slot;
      const sample=cases[capture],p=current(slot);
      const lang=document.documentElement.lang;
      if(slot.last===p && slot.lang===lang && slot.lastMessage===slot.message)return;
      slot.last=p;slot.lang=lang;slot.lastMessage=slot.message;
      choose.replaceChildren(...(local?local.map(option):labels.map((label,i)=>new Option(t(...label),String(i)))));
      choose.value=String(local?slot.cursor:builtIn);
      choose.setAttribute('aria-label',t('Plan ','計劃 ')+id);
      load.textContent=t('Import ','匯入 ')+id;
      clear.hidden=!local && !slot.message;
      clear.textContent=t('Clear ','清除 ')+id;
      const source=local?t('Local file · Check query in SSMS','本機檔案 · 請在 SSMS 核對查詢'):
        'HK$'+sample.min+'+ · '+format(sample.reads[builtIn])+t(' source logical reads',' 次來源邏輯讀取');
      status.textContent=(slot.message?t(...messages[slot.message])+' · ':'')+source;
      info.replaceChildren();
      const metrics=[
        [t('Estimated rows','估計列數'),format(p.rows)],
        [t('Actual rows (root)','實際列數（根）'),format(p.nodes[0].actual)],
        ['CPU',ms(p.cpu)],
        [t('Elapsed','經過時間'),ms(p.elapsed)]
      ];
      for(const [label,value] of metrics){
        const block=make('div');
        block.append(make('span',null,label),make('b',null,value));
        info.append(block);
      }
      const fragment=document.createDocumentFragment();
      p.nodes.forEach((n,i)=>{
        const row=make('li','opRow');
        row.style.setProperty('--level',Math.min(5,n.depth));
        const heading=make('div','opTitle');
        const ref='#'+(i+1)+(n.parent===null?t(' · Root',' · 根節點'):t(' · Parent #',' · 上層 #')+(n.parent+1));
        heading.append(make('strong',null,n.op||t('Other operator','其他運算子')),make('small',null,ref));
        if(!local && n.op==='Table Insert')
          heading.append(make('span','outputOp',t('Result write · excluded from source reads','結果寫入 · 不計入來源讀取')));
        const counters=make('div','opCounters');
        for(const [key,value] of [[t('Est./run','估計／次'),n.est],[t('Executions','執行次數'),n.executions],
          [t('Actual rows','實際列數'),n.actual],[t('Logical reads','邏輯讀取'),n.reads]]){
          const metric=make('span',null,key);
          metric.append(make('b',null,format(value)));
          counters.append(metric);
        }
        const gap=gapLabel(n)||make('small','gap',n.threads>1?t('Multiple threads · gap unavailable','多執行緒 · 無法比較'):
          t('Actual/run · —','實際／次 · —'));
        row.append(heading,counters,gap);
        fragment.append(row);
      });
      list.replaceChildren(fragment);
      list.scrollTop=0;
    }
    // Reproduce the selected lab capture, even if the simulator has diverged.
    // Never include a visitor's imported plans or user-supplied query text.
    function downloadBatch(sample,control=false){
      const fixed={...QueryScenarios.make('seek'),min:sample.min};
      const {batch}=QuerySql.build(fixed,sample.rows,{control});
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([batch],{type:'text/plain;charset=utf-8'}));
      link.download='verify-'+sample.min+(control?'-control':'')+'.sql';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    }
    $('exportBatch').onclick=()=>{
      if(!sides.some(slot=>slot.local))downloadBatch(cases[capture]);
    };
    // Keep the five-query follow-up separate from the original 12 recordings.
    // It has its own SQL version, statement order and source read counters.
    function showControl(box,sample){
      box.hidden=sample.min!==910;
      if(box.hidden){
        box.open=false;
        return;
      }
      const lang=t('en','zh');
      if(box.dataset.rendered===lang)return;
      box.dataset.rendered=lang;
      const run=labControlRun;
      const choice=run.plans.find(p=>p.lab==='keychoice');
      const both=run.plans.find(p=>p.lab==='automatic');
      const counts=format(choice.reads)+' vs '+format(both.reads);
      box.replaceChildren(make('summary',null,t(
        'No index hints · '+counts+' reads · See five plans',
        '無索引提示 · '+format(choice.reads)+' 對 '+format(both.reads)+' 次讀取 · 查看五組結果')));
      box.append(make('p',null,t(
        'Separate HK$910 test on SQL Server '+run.version+'. All five queries returned the same '+format(run.rows)+' orders.',
        '獨立 HK$910 實驗使用 SQL Server '+run.version+'。五個查詢均傳回相同的 '+format(run.rows)+' 筆訂單。')));
      const table=make('table');
      const head=table.createTHead().insertRow();
      for(const col of [t('Index options','索引條件'),t('Source path','存取路徑'),t('Reads','讀取')]){
        const th=make('th',null,col);
        th.scope='col';
        head.append(th);
      }
      const names={
        baseline:t('No index','無索引'),
        keychoice:t('Key only · auto','只有非覆蓋 · 自選'),
        narrow:t('Key only · forced','指定非覆蓋'),
        covered:t('Covering · forced','指定覆蓋'),
        automatic:t('Both · auto','兩個索引 · 自選')
      };
      const body=table.createTBody();
      for(const plan of run.plans){
        const row=body.insertRow();
        if(plan===choice || plan===both)row.className='observedChoice';
        row.insertCell().textContent=names[plan.lab];
        row.insertCell().textContent=plan.source.map(n=>n.op).join(' + ');
        row.insertCell().textContent=format(plan.reads);
      }
      box.append(table);
      if(box.id==='recordedControl')box.append(make('p',null,t(
        'Given just the non-covering index, SQL Server scanned the heap. With both indexes available, it chose the covering index.',
        '只有非覆蓋索引時，SQL Server 選擇全表掃描。兩個索引都可用時，則選擇覆蓋索引。')));
      const button=make('button','action',t('Download five-query SQL','下載五組對照 SQL'));
      button.type='button';
      button.onclick=()=>downloadBatch(sample,true);
      box.append(button);
    }
    function drawEvidence(){
      const sample=cases[capture];
      const peak=Math.max(...sides.map(s=>sample.reads[s.builtIn]));
      text('recordedContext',t('Measured reads · Mong Kok · '+format(sample.size)+' synthetic orders',
        '實測邏輯讀取 · 旺角 · '+format(sample.size)+' 筆合成訂單'));
      $('readBars').replaceChildren();
      for(const {id,builtIn} of sides){
        const reads=sample.reads[builtIn];
        const item=make('div','barLine');
        const track=make('span','barTrack');
        track.setAttribute('aria-hidden','true');
        track.style.setProperty('--share',100*reads/peak+'%');
        item.append(make('span',null,id+' · '+t(...labels[builtIn])),track,make('b',null,format(reads)));
        $('readBars').append(item);
      }
      const narrow=sample.plans[1];
      const seek=narrow.nodes.find(n=>n.op==='Index Seek').reads;
      const lookup=narrow.nodes.find(n=>n.op==='RID Lookup').reads;
      text('seekExplanation',sides.some(s=>s.builtIn===1)?
        t('Non-covering · '+format(seek)+' seek reads + '+format(lookup)+' RID lookup reads. Including order_id removes the lookups.',
          '非覆蓋索引 · 搜尋讀取 '+format(seek)+' 次，另有 '+format(lookup)+' 次 RID 回表讀取。包含 order_id 可省去回表。'):
        t('Logical reads include repeated page visits. The simulation counts distinct pages. Neither predicts latency.',
          '邏輯讀取會計入重複讀取。模擬只計不同頁數，兩者都不能預測延遲。'));
      const scan=format(sample.reads[0]),automatic=format(sample.reads[3]);
      const keyScan=format(labControlRun.plans.find(p=>p.lab==='keychoice').reads);
      const indexChoice=format(labControlRun.plans.find(p=>p.lab==='automatic').reads);
      const forced=sample.reads.slice(1,3).map(format);
      text('labControl',sample.min===910?t(
        'INDEX hints forced the two seeks ('+forced.join(' vs ')+' reads). With just the non-covering index, SQL Server chose a heap scan at '+keyScan+' reads. With both indexes and no hint, it chose the covering index at '+indexChoice+' reads.',
        '兩組索引搜尋以 INDEX 提示指定索引，分別讀取 '+forced.join(' 次和 ')+' 次。只有非覆蓋索引時，SQL Server 選擇全表掃描，讀取 '+keyScan+' 次。兩個索引都可用時，則自行選擇覆蓋索引，讀取 '+indexChoice+' 次。'):t(
        'INDEX hints force the two index plans. Heap scan: '+scan+' reads. With both indexes available and no hint, SQL Server used '+automatic+' reads.',
        '兩個索引方案均用 INDEX 提示指定索引。全表掃描讀取 '+scan+' 次。建立兩個索引後，讓 SQL Server 自行選擇則讀取 '+automatic+' 次。'));
      showControl($('compareControl'),sample);
      text('exportBatch',t('Download HK$'+sample.min+' SQL · 4 queries','下載 HK$'+sample.min+' 測試 SQL · 四組'));
      const workload={...QueryScenarios.make('seek'),batch:1000};
      const [thin,wide]=[false,true].map(cover=>format(QueryEngine.writes(workload,cover).bytes));
      text('writeHint',t('Model · Adding order_id raises the index payload from '+thin+' to '+wide+' bytes per 1,000 inserts.',
        '模擬 · 索引加入 order_id 後，每新增 1,000 筆訂單的索引欄位寫入量由 '+thin+' 增至 '+wide+' 位元組。'));
      const estimate=current(sides[0]).rows;
      const factor=format(Number((estimate/sample.rows).toFixed(2)))+'×';
      text('estimateReason',t('The estimate of '+format(estimate)+' rows is '+factor+' the result. Check branch and amount statistics.',
        '估計 '+format(estimate)+' 列，相當於實際列數的 '+factor+'。請檢查分店及金額的統計資料。'));
    }
    let previousPair=[];
    function describePair(){
      updateClear();
      const imports=sides.filter(slot=>slot.local);
      // Never imply that imported plans share the lab query or its input rows.
      $('comparePrices').hidden=imports.length===2;
      $('compareScope').classList.toggle('different',Boolean(imports.length)||!matched);
      const scope=matched?t('Built-in plans linked to the simulation.','內建計劃已連結模擬。'):
        t('Separate example · Different '+changes.join(', ')+'.','獨立範例 · '+changes.join('、')+'不同。');
      text('compareScope',imports.length===2?t('Two local plans · Filters and input data are unverified.','兩個本機計劃 · 未驗證篩選條件及資料。'):
        imports.length===1?t('Local plan '+imports[0].id+' stays fixed. ','本機計劃 '+imports[0].id+' 保持不變。')+scope:scope);
      const key=[...sides.map(current),...sides.map(slot=>slot.list.firstChild),document.documentElement.lang];
      if(key.every((v,i)=>v===previousPair[i]))return;
      previousPair=key;
      for(const slot of sides){
        text('brief'+slot.id,slot.id+' · '+(slot.local?t('Import','匯入'):t(...labels[slot.builtIn])));
      }
      $('briefValues').replaceChildren();
      for(const [label,value] of [
        [t('Source reads','來源讀取'),s=>s.local?null:cases[capture].reads[s.builtIn]],
        [t('Estimated rows','估計列數'),s=>current(s).rows],
        [t('Actual rows (root)','實際列數（根）'),s=>current(s).nodes[0].actual],
        [t('Operators','運算子'),s=>current(s).nodes.length]
      ]){
        const row=$('briefValues').insertRow();
        row.insertCell().textContent=label;
        for(const slot of sides)row.insertCell().textContent=format(value(slot));
      }
      const counts=sides.map(slot=>{
        const tally=new Map();
        for(const {op} of current(slot).nodes)if(op)tally.set(op,(tally.get(op)||0)+1);
        return tally;
      });
      const diff=[];
      for(const op of new Set([...counts[0].keys(),...counts[1].keys()])){
        const a=counts[0].get(op)||0,b=counts[1].get(op)||0;
        if(a!==b)diff.push(op+' '+a+' → '+b);
      }
      sides.forEach((slot,index)=>{
        current(slot).nodes.forEach(({op},i)=>{
          const unique=op && !counts[1-index].has(op);
          const title=slot.list.children[i].firstElementChild;
          title.querySelector('.uniqueOp')?.remove();
          if(unique)title.append(make('span','uniqueOp',t('Only in ','只在 ')+slot.id));
        });
      });
      const [a,b]=sides.map(s=>current(s).nodes[0].actual);
      const mismatch=a!==null && b!==null && a!==b;
      $('pairSummary').classList.toggle('different',mismatch);
      $('pairEvidence').hidden=Boolean(imports.length);
      $('pairSummary').classList.toggle('recorded',!imports.length);
      if(imports.length){
        text('pairImpact',mismatch?
          t('Different root row counts · '+format(a)+' → '+format(b)+'. Check the queries before comparing costs.',
            '根節點列數不同 · '+format(a)+' → '+format(b)+'。請先核對查詢，再比較成本。'):
          t('Source totals are available only for the built-in recordings.','只有內建實測記錄附有來源讀取總數。'));
      }else{
        drawEvidence();
        const [first,last]=sides.map(slot=>cases[capture].reads[slot.builtIn]);
        const delta=last-first;
        const difference=delta===0?t('No change','不變'):delta<0?
          t(format(-delta)+' fewer reads','減少 '+format(-delta)+' 次讀取'):
          t(format(delta)+' more reads','增加 '+format(delta)+' 次讀取');
        text('pairImpact',t('Source logical reads · ','來源邏輯讀取 · ')+format(first)+t(' vs ',' 對 ')+format(last)+' · '+difference+
          t(' · Same '+format(a)+' orders',' · 同樣 '+format(a)+' 筆訂單'));
      }
      text('operatorDiff',diff.length?t('Operator counts (A → B) · ','運算子數目（A → B）· ')+diff.join(' · '):
        t('A and B have the same counts for recognised operators. Check the tree and row estimates below.',
          'A 和 B 已識別的運算子數量相同。請比較下方的樹狀結構及估計列數。'));
    }
    return {sync,write,recordedMinimum:()=>cases[capture].min};
  }
  return {parse,view,rowGap};
})();
if(typeof module!=='undefined')module.exports=QueryPlans;
