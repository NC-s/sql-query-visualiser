'use strict';
const QueryScenarios = (() => {
  const defaults = {
    branch:2, min:500, key:'bt', cover:true, size:32768, skew:'retail',
    operation:'insert', batch:100, extras:0
  };
  const profiles = {
    retail:[30,54,71,85,95],
    even:[1,2,3,4,5],
    busy:[10,80,87,93,97]
  };
  // Both T-SQL and JS use the same integer thresholds and denominator.
  const denominator = skew => skew==='even' ? 6 : 100;
  const keys = { b:'branch_id', t:'total_hkd' };
  const presets = {
    seek:{},
    prefix:{ branch:0, min:800 },
    lookup:{ cover:false },
    filter:{ key:'b', cover:false },
    reversed:{ key:'tb' },
    writes:{ operation:'amount', extras:2, batch:1000 }
  };
  const steps = [
    ['filter','Find the missing filter','找出漏掉的篩選',
     'The index can locate a branch. It must fetch each order to check the amount. Follow the rows removed after lookup.',
     '索引只能找到分店，每筆訂單都要回表核對金額。留意回表後剔除的筆數。'],
    ['lookup','Narrow the range','縮小搜尋範圍',
     'Adding total_hkd to the key removes unnecessary lookups. The plan still needs the heap to read order_id.',
     '把 total_hkd 加入索引鍵可減少回表次數，但仍需讀取資料頁才能取得 order_id。'],
    ['seek','Cover the result','覆蓋查詢欄位',
     'Including order_id eliminates the remaining lookups. Compare the three page totals for exactly the same orders.',
     '索引包含 order_id 後便無須回表。比較三種方案傳回相同訂單時觸及的頁數。'],
    ['reversed','Swap the key order','交換鍵值次序',
     'Starting with an amount range makes the model inspect other branches. Compare the same query with branch_id first.',
     '金額範圍放在首位時，模型也要檢查其他分店。可跟分店鍵放在首位的方案比較。'],
    ['writes','Check the write budget','衡量寫入成本',
     'The best read path has a write cost. Inspect 1,000 changes to the amount, then remove the two extra indexes.',
     '讀取較少頁數也有寫入代價。查看更改 1,000 筆金額時的成本，再移除兩個額外索引。']
  ];
  const sizes = [8192,32768,65536];
  const modes = ['insert','delete','amount','branch'];
  const choices = {
    branch:[0,1,2,3,4,5,6], min:Array.from({length:101},(_,i)=>i*10),
    key:['bt','tb','b','t'], cover:[false,true], size:sizes, skew:Object.keys(profiles),
    operation:modes, batch:[1,100,1000], extras:[0,1,2]
  };
  const make = name => ({...defaults,...(Object.hasOwn(presets,name)?presets[name]:{})});
  function parse(search){
    const p = new URLSearchParams(search);
    const step = Number(p.get('step')) - 1;
    const guide = Number.isInteger(step) && step>=0 && step<steps.length ? step : -1;
    const lang = ['zh','zh-Hant'].includes(p.get('lang')) ? 'zh-Hant':'en';
    if(guide>=0) {
      const state=make(steps[guide][0]);
      if(guide===steps.length-1 && /^[012]$/.test(p.get('extras')||'')) state.extras=Number(p.get('extras'));
      return {lang,guide,state};
    }
    const state=make(p.get('scenario'));
    for (const [k,opts] of Object.entries(choices)){
      const v=opts.find(v=>String(v)===p.get(k));
      if(v!==undefined) state[k]=v;
    }
    return {lang,guide,state};
  }
  function nameFor(state) {
    return Object.keys(presets).find(name=>{
      const candidate=make(name);
      return Object.keys(choices).every(k=>candidate[k]===state[k]);
    }) || 'custom';
  }
  function toSearch(state,lang,guide=-1) {
    const scenario=nameFor(state);
    const p=new URLSearchParams({lang, scenario});
    if (guide>=0) {
      p.set('step',String(guide+1));
      if(guide===steps.length-1) p.set('extras',state.extras);
    }
    else if (scenario==='custom') {
      for (const k of Object.keys(choices)) if(state[k]!==defaults[k]) p.set(k,state[k]);
    }
    return '?'+p.toString();
  }
  return {make,parse,profiles,denominator,steps,nameFor,toSearch,keys,choices};
})();
if(typeof module!=='undefined') module.exports=QueryScenarios;
