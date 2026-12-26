(() => {
'use strict';
const $ = id => document.getElementById(id);
const text = (id, value) => $(id).textContent = value;
const pressed = (el, v) => el.setAttribute('aria-pressed', String(v));
const num = n => n.toLocaleString('en-US');
let zh = false;
const t = (en, cn) => zh ? cn : en;
const cities = [
  ['All branches','全部分店'],['Central','中環'],['Mong Kok','旺角'],['Kwun Tong','觀塘'],
  ['Sha Tin','沙田'],['Tsuen Wan','荃灣'],['Tseung Kwan O','將軍澳']
];

const initialParams=new URLSearchParams(location.search);
const curve=QueryCurve({$,text,num,t,changeState,saveURL,startZoomed:initialParams.get('zoom')==='1',example(){
  applyPreset('lookup');
  changeState('min',900);
}});
const planView=QueryPlans.view({$,text,t,saveURL,applyCapture,navigate});
const sections={simulation:'showSimulation',recorded:'showRecorded',compare:'showCompare'};
const initialSection=initialParams.get('section');
let section=Object.hasOwn(sections,initialSection)?initialSection:'simulation';
function highlight(next){
  section=next;
  for(const [key,id] of Object.entries(sections)){
    if(key===section)$(id).setAttribute('aria-current','location');
    else $(id).removeAttribute('aria-current');
  }
}
function navigate(next,target){
  highlight(next);
  saveURL();
  const el=$(target||$(sections[next]).getAttribute('aria-controls'));
  el.tabIndex=-1;
  el.focus({preventScroll:true});
  el.scrollIntoView({block:'start'});
}
for(const [key,id] of Object.entries(sections)){
  $(id).onclick=()=>navigate(key);
  const region=$($(id).getAttribute('aria-controls'));
  for(const event of ['input','click'])region.addEventListener(event,()=>{
    if(section!==key){highlight(key);saveURL();}
  },true);
}
function applyCapture(min,index,linked){
  if(!linked)return render(false);
  const cover=index===1?false:index===2?true:state.cover;
  const next={...state,branch:2,key:'bt',size:32768,skew:'retail',cover,min};
  const changed=Object.keys(next).some(k=>next[k]!==state[k]);
  if(changed && guide>=0){guide=-1;pin=null;}
  state=next;
  render(changed);
}
const cfg=QueryScenarios;
const start=cfg.parse(location.search);
let state=start.state,guide=start.guide,pin=null;
let source,pages,sqlText,copyTimer,toastTimer;
const compact=matchMedia('(max-width:860px)');
function scenarioSearch(){
  const search=new URLSearchParams(cfg.toSearch(state,zh?'zh-Hant':'en',guide));
  if(!$('writes').hidden) search.set('view','writes');
  else if(!$('results').hidden){
    search.set('view','results');
    if(offset>0)search.set('page',String(offset/limit+1));
  }
  else if(cfg.nameFor(state)==='writes' || guide===cfg.steps.length-1) search.set('view','pipeline');
  if(pin && guide<0) search.set('pin',pin.key+(pin.cover?'+':'-'));
  if(section!=='simulation')search.set('section',section);
  if(curve.zoomed())search.set('zoom','1');
  planView.write(search);
  return '?'+search.toString();
}
const bookmark=initialParams.get('pin');
if(guide<0 && /^(?:bt|tb|b|t)[+-]$/.test(bookmark||'')){
  pin={key:bookmark.slice(0,-1),cover:bookmark.endsWith('+')};
}
function permalink(){
  const url=new URL(location.href);
  url.search=scenarioSearch();
  url.hash='';
  return url;
}
function saveURL(){
  if(!['https:','http:','file:'].includes(location.protocol)) return;
  try { history.replaceState(null,'',permalink().href); } catch {}
}
$('share').onclick=async()=>{
  const online=['https:','http:'].includes(location.protocol);
  const value=online ? permalink().href : scenarioSearch();
  if(online){
    try{
      if(!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(value);
      text('toast',t('Scenario link copied','已複製情境連結'));
      $('toast').hidden=false;
      clearTimeout(toastTimer);
      toastTimer=setTimeout(()=>$('toast').hidden=true,2000);
      return;
    }catch{}
  }
  text('shareHint',online?t('Copy this URL to reopen the same settings.','複製此連結即可重開相同設定。'):
    t('Copy these settings. In another local copy, choose Load setup and paste them. The query excludes your file path and private plans.',
      '複製下列參數，在另一份離線副本選擇「載入設定」再貼上。當中不包含本機路徑或私人計劃。'));
  $('shareUrl').value=value;
  $('shareBox').showModal();
  $('shareUrl').select();
};
$('dismiss').onclick=()=>$('shareBox').close();

function showCode({preview,batch}) {
  sqlText=batch;
  const value=preview;
  clearTimeout(copyTimer);
  $('copybuffer').hidden = true;
  text('copyText',t('Copy batch','複製測試批次'));
  $('sql').replaceChildren();
  value.split('\n').forEach((line,i)=>{
    const div = document.createElement('span');
    div.className = 'ln';
    div.dataset.no = i+1;
    const parts = line.split(/\b(SELECT|FROM|WHERE|AND|CREATE|INDEX|ON|INCLUDE|NcsQueryLabOrders|ix_covered|ix_keys|OPTION|RECOMPILE|WITH|NONCLUSTERED|\d+)\b/);
    parts.forEach((part,k)=>{
      if (!(k%2)) return div.append(part);
      const el = document.createElement('span');
      el.className = /^\d/.test(part) ? 'number' : /^[a-z]/.test(part) ? 'obj' : 'kw';
      el.textContent = part;
      div.append(el);
    });
    $('sql').append(div);
  });
}
$('copy').onclick = async ()=>{
  try {
    await navigator.clipboard.writeText(sqlText);
    text('copyText',t('Copied','已複製'));
    clearTimeout(copyTimer);
    copyTimer = setTimeout(()=>text('copyText',t('Copy batch','複製測試批次')),1600);
  } catch {
    openSQL(true);
    $('copybuffer').hidden = false;
    $('copybuffer').value = sqlText;
    $('copybuffer').select();
    text('copyText',t('Copy selection','請手動複製'));
  }
};
function openSQL(open) {
  $('sql').hidden = $('sqlTip').hidden = !open;
  $('code').toggleAttribute('open',open);
  $('arrow').style.transform = open ? 'rotate(180deg)' : '';
  $('showSQL').setAttribute('aria-expanded',String(open));
  $('copybuffer').hidden = true;
  text('copyText',t('Copy batch','複製測試批次'));
}
$('showSQL').onclick = ()=>openSQL($('sql').hidden);

openSQL(!compact.matches);
$('edit').onclick=()=>{
  const expand=$('edit').getAttribute('aria-expanded')!=='true';
  $('edit').setAttribute('aria-expanded',String(expand));
};
compact.addEventListener('change',e=>openSQL(!e.matches));

// Each grid preserves the first-visit order for replay.
let focused, timer;
function hideHint() {
  focused?.classList.remove('focus');
  focused = null;
  $('hint').hidden = true;
}
function reveal(cell) {
  hideHint();
  focused = cell;
  cell.classList.add('focus');
  const state = cell.classList.contains('hit') ? t('Read','已讀取') :
    cell.classList.contains('probe') ? t('Probe only','只供搜尋') : t('Skipped','略過');
  const n = Number(cell.dataset.i)+1;
  text('hint', t('Page '+n,'第 '+n+' 頁')+' · '+state);
  const box = cell.getBoundingClientRect(), hint = $('hint');
  hint.hidden = false;
  hint.style.left = Math.min(innerWidth-hint.offsetWidth-6, Math.max(6,box.x-hint.offsetWidth/2))+'px';
  hint.style.top = (box.top>50 ? box.top-hint.offsetHeight-7 : box.bottom+7)+'px';
}
for (const map of document.querySelectorAll('.map')) {
  map.onpointerover = e=> { if(e.target.tagName==='I') reveal(e.target); };
  map.onpointerleave = map.onblur = hideHint;
  map.onfocus = ()=>reveal(map.firstChild);
  map.onkeydown = e=>{
    if (e.key==='Escape') return hideHint();
    const columns = getComputedStyle(map).gridTemplateColumns.split(' ').length;
    const delta = {ArrowDown:columns,ArrowUp:-columns,ArrowLeft:-1,ArrowRight:1}[e.key];
    if (!delta) return;
    e.preventDefault();
    const index = Number(focused?.dataset.i || 0) + delta;
    reveal(map.children[Math.max(0,Math.min(pages-1,index))]);
  };
}
window.addEventListener('scroll',hideHint);
window.addEventListener('resize',hideHint);
function paint(id, label, visits) {
  const map = $(id);
  if(map.children.length!==pages){
    map.replaceChildren();
    for (let i=0;i<pages;i++) {
      const cell = document.createElement('i');
      cell.dataset.i = i;
      map.append(cell);
    }
  }
  map.setAttribute('aria-label',label+' · '+visits.size+' / '+pages+t(' pages. Use arrow keys to inspect.',' 頁。請以方向鍵查看。'));
  for (const cell of map.children) cell.className = '';
  let i = 0;
  for (const [page, status] of visits) {
    const el = map.children[page];
    el.className = status;
    el.style.setProperty('--wait',i++*Math.min(3,800/pages)+'ms');
  }
}
$('replay').onclick = ()=>{
  clearTimeout(timer);
  const visual = $('visual');
  visual.classList.remove('play');
  void visual.offsetWidth;
  visual.classList.add('play');
  timer = setTimeout(()=>visual.classList.remove('play'),1400);
};

const limit = 6;
const initialPage=initialParams.get('page');
let result = [], offset = initialParams.get('view')==='results' && /^[1-9]\d{0,4}$/.test(initialPage)
  ? (Number(initialPage)-1)*limit : 0;
function table() {
  const end = Math.min(offset+limit,result.length);
  $('rows').replaceChildren();
  for (let j=offset;j<end;j++) {
    const {id,b,t:total} = result[j];
    const tr = $('rows').insertRow();
    for (const value of [id,b,total]) tr.insertCell().textContent = value;
  }
  if (!result.length) {
    const td = $('rows').insertRow().insertCell();
    td.colSpan = 3;
    td.textContent = t('No matching orders','沒有符合條件的訂單');
  }
  text('range', (end ? num(offset+1)+'–'+num(end) : '0')+' / '+num(result.length));
  $('prev').disabled = offset===0;
  $('next').disabled = end===result.length;
}
$('prev').onclick = ()=>{offset -= limit; table(); saveURL();};
$('next').onclick = ()=>{offset += limit; table(); saveURL();};

const tabs={pipeline:'planBtn',results:'resultsBtn',writes:'writeBtn'};
function tab(name){
  for(const [view,button] of Object.entries(tabs)){
    $(view).hidden=view!==name;
    pressed($(button),view===name);
  }
}
for(const [view,button] of Object.entries(tabs)) $(button).onclick=()=>{tab(view);saveURL();};
function route(id, nodes) {
  const el = $(id);
  el.replaceChildren();
  el.classList.toggle('extended',nodes.length>3);
  el.style.setProperty('--length',nodes.length);
  nodes.forEach(([title,detail],i)=>{
    const node = document.createElement('div');
    node.className = i ? 'node' : 'node first';
    const h = document.createElement('strong'), s = document.createElement('small');
    h.textContent = title;
    s.textContent = detail;
    node.append(h,s);
    el.append(node);
  });
}
function explanation(b,min,k,cover,r) {
  if (!cover && r.lookups) {
    const n = num(r.lookups), p = r.extra.size;
    return t(n+(r.lookups===1?' row lookup touched ':' row lookups touched ')+p+' extra table '+(p===1?'page':'pages')+'. Include the missing columns to avoid these reads.',
      n+' 次回表查詢額外讀取了 '+p+' 頁資料。用索引覆蓋其餘欄位就能省下這些讀取。');
  }
  if (!b && !min) return t('Without a filter both paths must visit every entry. This model gives the table and index the same page capacity.',
    '沒有篩選條件，兩種方案都要讀取所有記錄。此模型中資料頁和索引頁的容量相同。');
  if (!r.seek) return k[0]==='b' ?
    t('The index starts with branch_id, but the query covers all branches. Put total_hkd first to skip smaller orders.',
      '索引先按分店排序，但查詢涵蓋全部分店。把 total_hkd 放在第一位即可略過金額較小的訂單。') :
    t('There is no minimum total, so the first key cannot narrow this search. Put branch_id first to jump to the selected branch.',
      '沒有最低金額限制，無法用首個鍵縮小範圍。把 branch_id 放在第一位即可直接找到指定分店。');
  if (!r.candidates) return t('The search reached the end of the range without a match. The highlighted pages were needed to locate that boundary.',
    '搜尋已到達範圍盡頭，並沒有符合條件的記錄。亮起的頁面是用來找到邊界的。');
  if (k[0]==='t' && b) return t('The range on total_hkd mixes branches. The model checks each candidate’s branch. Try branch_id first, then total_hkd.',
    '金額範圍內包含多間分店，仍要逐筆核對分店。試試把 branch_id 放在 total_hkd 之前。');
  if (k[0]==='t') return t('Totals are in ascending order. Binary search finds the first qualifying amount, then the range continues to the end.',
    '訂單按金額遞增排列。二分搜尋找到首筆達標訂單，然後順序讀到末端。');
  if (k==='b' && min) return t('The index locates the branch but still checks each order total. Add total_hkd as the second key to narrow the range.',
    '索引找到分店後仍需逐筆核對金額。加入 total_hkd 作為第二個鍵可進一步縮小範圍。');
  if (!min) return t('All orders for this branch sit together in the index. The search stops when the branch changes.',
    '此分店的所有訂單在索引內連續排列。讀到下一間分店時就會停止搜尋。');
  return t('Within each branch, orders are sorted by total. The seek skips smaller orders and stops at the next branch.',
    '每間分店的訂單都按金額排列。搜尋可略過金額較小的訂單，在下一間分店前停止。');
}

function drawPipeline(r,rows){
  const label=n=>num(n)+t(n===1?' row':' rows',' 筆');
  const filter=n=>[t('Filter','篩選'),num(n)+t(' removed',' 筆剔除')];
  const output=n=>[t('Result','結果'),label(n)];
  const name=r.seek?t('Index seek','索引搜尋'):t('Index scan','索引掃描');
  text('name',name);
  route('scanRoute',[[t('Table scan','全表掃描'),label(state.size)],filter(state.size-rows),output(rows)]);
  const nodes=[[name,num(r.candidates)+t(r.candidates===1?' entry':' entries',' 筆候選')]];
  if(r.cover || r.preFiltered) nodes.push(filter(r.preFiltered));
  if(!r.cover) nodes.push([t('Row lookups','回表查詢'),label(r.lookups)]);
  if(r.postFiltered) nodes.push(filter(r.postFiltered));
  nodes.push(output(r.returned));
  route('seekRoute',nodes);
}
function drawWrites(){
  const key=QueryEngine.writes(state,false), wide=QueryEngine.writes(state,true);
  const body=$('costTable');
  body.replaceChildren();
  const plans=[
    [t('Heap only','僅資料表'),0,0,false],
    [t('Covering','覆蓋索引'),wide.entries,wide.bytes,state.cover],
    [t('Non-covering','非覆蓋索引'),key.entries,key.bytes,!state.cover]
  ];
  for(const [name,count,bytes,active] of plans){
    const row=body.insertRow();
    if(active) row.className='active';
    for(const value of [name,num(count),num(bytes)]) row.insertCell().textContent=value;
  }
  const active=state.cover?wide:key;
  const extras=active.entries-active.components[0].entries;
  const guided=guide===cfg.steps.length-1;
  $('guidedWrite').hidden=!guided;
  if(guided){
    const original=QueryEngine.writes(cfg.make('writes'));
    const delta=num(original.entries)+' → '+num(active.entries)+t(' entry edits',' 次項目變動')+
      '  ·  '+num(original.bytes)+' → '+num(active.bytes)+t(' field bytes',' 個欄位位元組');
    text('writeDelta',delta);
    text('writeReason',t('Updating a total changes the total index twice per row. The branch index is untouched.',
      '每次更新金額會先移除再加入金額索引項目，分店索引則不變。'));
    if(state.extras===0) text('instruction',delta);
  }
  text('writeSummary',t(
    'Each design changes '+num(state.batch)+' table '+(state.batch===1?'row':'rows')+'. The selected index adds '+num(active.components[0].entries)+' entry edits. Other indexes add '+num(extras)+'.',
    '每個方案都更改 '+num(state.batch)+' 筆資料。所選索引額外帶來 '+num(active.components[0].entries)+' 次項目變動，其他索引再增加 '+num(extras)+' 次。'));
}
function drawComparison(r){
  const baseline=r.before?.cost ?? pages;
  const saving=baseline-r.active.cost;
  text('score',saving ? (100*Math.abs(saving)/baseline).toFixed(1)+'%' : '0%');
  $('score').classList.toggle('worse',saving<0);
  const target=r.before?t('pinned design','固定設計'):t('table scan','全表掃描');
  text('outcome',saving>0?t('fewer pages than '+target,'頁數減幅（相對'+target+'）'):
    saving<0?t('more pages than '+target,'頁數增幅（相對'+target+'）'):
    t('same page count as '+target,'與'+target+'觸及相同頁數'));
  text('scanCost',num(pages));
  text('wideCost',num(r.covered.cost));
  text('narrowCost',num(r.narrow.cost));
  const rowLabel=n=>num(n)+t(n===1?' row':' rows',' 筆訂單');
  text('scanCount',rowLabel(r.rows.length));
  text('wideCount',rowLabel(r.covered.returned));
  text('narrowCount',rowLabel(r.narrow.returned));
  pressed($('wide'),state.cover);
  pressed($('narrow'),!state.cover);
  const describe=plan=>[...plan.key].map(x=>x==='b'?t('branch','分店'):t('total','金額')).join(' + ')+(plan.cover?t(' · covered',' · 覆蓋'):t(' · keys only',' · 僅鍵值'));
  text('compareCaption',t('Before ','原有 ')+num(baseline)+' → '+t('After ','目前 ')+num(r.active.cost)+t(' pages',' 頁'));
  text('compareText',pin?t('Pinned: ','固定設計：')+describe(pin):t('Pin a design to compare changes.','固定目前設計，再改動索引作對照。'));
  text('pin',pin?t('Clear pin','解除固定'):t('Pin design','固定設計'));
  text('confirmed',r.same?t('Same IDs','編號相同'):t('Mismatch','結果不同'));
  $('match').querySelector('svg').style.visibility=r.same?'visible':'hidden';
  $('match').classList.toggle('error',!r.same);
}
function drawBars(){
  const counts=source.counts;
  $('bars').replaceChildren();
  cities.slice(1).forEach((name,i)=>{
    const row=document.createElement('div');
    const area=document.createElement('span'), track=document.createElement('i'), fill=document.createElement('b');
    const number=document.createElement('span');
    area.textContent=t(...name);
    number.textContent=num(counts[i+1]);
    number.className='mono';
    fill.style.width=(100*counts[i+1]/state.size)+'%';
    track.append(fill);
    row.append(area,track,number);
    row.classList.toggle('selected',state.branch===i+1);
    $('bars').append(row);
  });
}
function updateGuide(){
  const enabled=guide>=0;
  $('guide').hidden=!enabled;
  pressed($('guideStart'),enabled);
  text('guideLabel',enabled?t('Exit lab','結束練習'):t('Index lab','索引練習'));
  $('guideAction').hidden=guide!==cfg.steps.length-1;
  text('guideAction',state.extras===0?t('Restore both','還原兩個索引'):t('Remove extras','移除額外索引'));
  if(!enabled)return;
  const [,name,cn,body,translation]=cfg.steps[guide];
  text('stepNumber',t('Index lab','索引練習')+' · 0'+(guide+1)+' / 0'+cfg.steps.length);
  text('stepTitle',t(name,cn));
  text('instruction',t(body,translation));
  $('previousStep').disabled=guide===0;
  text('nextStep',guide===cfg.steps.length-1?t('Finish','完成'):t('Next step','下一步'));
}
function render(change=true){
  hideHint();
  $('visual').classList.remove('play');
  const {branch,min,key,cover,size,skew}=state;
  if(!source || source.n!==size || source.skew!==skew){
    source=QueryEngine.dataset(size,skew);
    pages=size/QueryEngine.capacity;
  }
  for(const id of ['branch','key','size','skew','operation','batch','extras']) $(id).value=state[id];
  $('minimum').value=min;
  $('minimum').style.setProperty('--val',(min/10)+'%');
  $('cover').checked=cover;
  text('price','HK$'+num(min));
  text('subtitle',t('Compare three paths through '+num(size)+' simulated orders.','比較三種查詢方案如何讀取 '+num(size)+' 筆模擬訂單。'));
  text('summaryLine',t(...cities[branch])+' · HK$'+num(min)+'+ · '+t('Edit query','調整查詢'));
  text('sampleText',num(size)+' · '+t({retail:'Retail',even:'Uniform',busy:'Skewed'}[skew],{retail:'一般零售',even:'六店平均',busy:'旺角繁忙'}[skew]));
  for(const el of document.querySelectorAll('[data-preset]')) pressed(el,el.dataset.preset===cfg.nameFor(state));
  const report=source.compare(state,pin),r=report.active;
  result=report.rows;
  if(change || offset>=result.length) offset=0;
  text('count',num(result.length));
  showCode(QuerySql.build(state,result.length));
  drawComparison(report);
  planView.sync(state,report);
  curve(state,source,pages,t(...cities[branch]));
  text('scanPages',num(pages));
  text('pages',r.cost);
  text('unit',t(r.cost===1?'page':'pages','頁'));
  text('fullCount',pages+' / '+pages);
  text('indexCount',r.reads.size+' / '+pages);
  text('lookupCount',r.extra.size+' / '+pages);
  $('lookups').hidden=cover;
  $('indexMap').parentElement.classList.toggle('uncovered',!cover);
  paint('fullMap',t('Table scan','全表掃描'),report.full);
  paint('indexMap',t('Index pages','索引頁'),r.reads);
  paint('lookupMap',t('Table lookups','回表讀取'),r.extra);
  text('insight',explanation(branch,min,key,cover,r));
  drawPipeline(r,result.length);
  updateGuide();
  drawWrites();
  if($('advanced').open) drawBars();
  table();
  saveURL();
}
function selectStep(step){
  highlight('simulation');
  guide=step;
  if(guide>=0){
    state=cfg.make(cfg.steps[guide][0]);
    if(guide>0){
      const before=cfg.make(cfg.steps[guide-1][0]);
      pin={key:before.key,cover:before.cover};
    }else pin=null;
    tab(guide===cfg.steps.length-1?'writes':'pipeline');
    $('edit').setAttribute('aria-expanded','false');
  }else pin=null;
  render();
}
function applyPreset(name){
  highlight('simulation');
  state=cfg.make(name);
  pin=null; guide=-1;
  tab(name==='writes'?'writes':'pipeline');
  render();
}
function changeState(k,v){
  if(guide>=0 && !(guide===cfg.steps.length-1 && k==='extras')){guide=-1;pin=null;}
  state[k]=v;
  render();
}
for(const el of document.querySelectorAll('[data-preset]')) el.onclick=()=>applyPreset(el.dataset.preset);
$('reset').onclick=()=>applyPreset('seek');
$('modelWrites').onclick=()=>{
  // A controlled write comparison keeps the recorded query's keys and amount.
  const min=planView.recordedMinimum();
  state={...cfg.make('seek'),min,batch:1000};
  pin=null;
  guide=-1;
  tab('writes');
  render();
  navigate('simulation','writes');
};
$('pin').onclick=()=>{
  guide=-1;
  pin=pin?null:{key:state.key,cover:state.cover};
  render(false);
};
$('advanced').ontoggle=()=>{if($('advanced').open) drawBars();};
$('wide').onclick=()=>changeState('cover',true);
$('narrow').onclick=()=>changeState('cover',false);
$('guideStart').onclick=()=>selectStep(guide>=0?-1:0);
$('guideAction').onclick=()=>{tab('writes');changeState('extras',state.extras===0?2:0);};
$('finishWrite').onclick=()=>selectStep(-1);
$('previousStep').onclick=()=>selectStep(guide-1);
$('nextStep').onclick=()=>selectStep(guide<cfg.steps.length-1?guide+1:-1);
for(const id of ['branch','minimum','key','cover','size','skew','operation','batch','extras']){
  $(id).oninput=()=>{
    const prop=id==='minimum'?'min':id;
    const val=id==='cover'?$('cover').checked:$(id).value;
    const v=cfg.choices[prop].find(x=>String(x)===String(val));
    if(v!==undefined) changeState(prop,v);
  };
}
$('notes').onclick=()=>$('model').showModal();
$('close').onclick=()=>$('model').close();
for(const el of document.querySelectorAll('[data-zh]')) el.dataset.en=el.textContent;
function language(chinese){
  zh=chinese;
  document.documentElement.lang=zh?'zh-Hant':'en';
  document.title=t('SQL Query Visualiser','SQL 查詢視覺化')+' · NC-s';
  updateNavigation(zh);
  for(const el of document.querySelectorAll('[data-zh]')) el.textContent=t(el.dataset.en,el.dataset.zh);
  for(const el of document.querySelectorAll('[data-tip]')){
    el.title=t(...el.dataset.tip.split('|'));
    el.setAttribute('aria-label',el.title);
  }
  $('branch').replaceChildren(...cities.map((name,i)=>new Option((i?'0'+i+'  ·  ':'')+t(...name),i)));
  render(false);
}
$('en').onclick=()=>language(false);
$('zh').onclick=()=>language(true);
if(guide>0) {
  const before=cfg.make(cfg.steps[guide-1][0]);
  pin={key:before.key,cover:before.cover};
}
const initialView=initialParams.get('view');
if(Object.hasOwn(tabs,initialView)) tab(initialView);
else if(guide===cfg.steps.length-1 || cfg.nameFor(state)==='writes') tab('writes');
highlight(section);
language(start.lang==='zh-Hant');
if(section!=='simulation')navigate(section);
})();

function updateNavigation(chinese) {
  const locale = chinese ? 'zh-Hant' : 'en'
  const label = (english, traditional) => chinese ? traditional : english
  const home = document.getElementById('portfolio')
  home.href = 'https://nc-s.github.io/?lang=' + locale + '#projects'
  home.setAttribute('aria-label',label('Back to NC-s portfolio in a new tab','在新分頁返回 NC-s 作品集'))
  home.title = label('Back to portfolio','返回作品集')
  document.getElementById('backLink').textContent = label('Portfolio','作品集')
  document.getElementById('localCaption').textContent = label('Local simulation','本機模擬')
  for (const id of ['en','zh']) {
    document.getElementById(id).setAttribute('aria-pressed',String((id === 'zh') === !!chinese))
  }
  const share = document.getElementById('share')
  share.title = label('Copy setup','複製設定')
  share.setAttribute('aria-label',share.title)
  document.getElementById('shareText').textContent = share.title
}
