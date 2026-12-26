'use strict';
function QueryCurve({$,text,num,t,changeState,example,saveURL,startZoomed=false}){
  let points,scan,left,right,zoom=false;
  const input=$('curveMin');
  input.oninput=()=>changeState('min',Number(input.value));
  $('tipExample').onclick=example;
  $('tipLeft').onclick=()=>changeState('min',left.min);
  $('tipRight').onclick=()=>changeState('min',right.min);
  $('tipZoom').onclick=()=>{
    zoom=!zoom;
    if(zoom)changeState('min',left.min);
    else {plot();saveURL();}
  };
  // Use a native range control for hit testing, touch and keyboard behaviour.
  // Match the SVG coordinates to the control's thumb travel in CSS pixels.
  function plot(){
    const width=$('plot').clientWidth;
    if(!points || !width)return;
    const start=zoom?Math.max(0,left.min/10-3):0, end=zoom?Math.min(100,right.min/10+3):100;
    input.min=start*10;
    input.max=end*10;
    input.value=selected.min;
    text('tipZoom',zoom?t('Full range','完整範圍'):t('Zoom in','放大'));
    const slice=points.slice(start,end+1);
    const low=zoom?Math.min(scan,...slice.map(p=>p.cost)):0;
    const high=Math.max(scan,...slice.map(p=>p.cost));
    const x=i=>38+(width-58)*(i-start)/(end-start);
    const y=p=>154-134*(p-low)/(high-low);
    const svg=$('plotSvg');
    svg.setAttribute('viewBox','0 0 '+width+' 190');
    const grid=$('grid');
    grid.replaceChildren();
    function tick(value,x,y,anchor){
      const el=document.createElementNS(svg.namespaceURI,'text');
      for(const [k,v] of Object.entries({x,y,'text-anchor':anchor}))el.setAttribute(k,v);
      el.textContent=num(value);
      grid.append(el);
    }
    const ticks=zoom?[low,scan,high]:[low,Math.round(scan/2),scan,high];
    for(const value of new Set(ticks)){
      if(value!==scan && Math.abs(y(value)-y(scan))<15)continue;
      tick(value,29,y(value)+4,'end');
      const line=document.createElementNS(svg.namespaceURI,'path');
      line.setAttribute('d','M38 '+y(value)+' H'+x(end));
      grid.append(line);
    }
    const step=zoom?Math.max(1,Math.ceil((end-start)/(width<440?4:8))):width<440?25:10;
    for(let i=start;i<=end;i+=step)tick(i*10,x(i),178,'middle');
    const d=slice.map((p,i)=>(i?'L':'M')+x(start+i)+' '+y(p.cost)).join(' ');
    $('line').setAttribute('d',d);
    $('area').setAttribute('d',d+' V'+y(scan)+' H38Z');
    $('scanLine').setAttribute('d','M38 '+y(scan)+' H'+x(end));
    const marker=x(selected.min/10);
    $('marker').setAttribute('d','M'+marker+' 10 V154');
    $('pointer').setAttribute('cx',marker);
    $('pointer').setAttribute('cy',y(selected.cost));
  }
  new ResizeObserver(plot).observe($('plot'));
  let selected;
  function render(state,source,pages,branch){
    const series=source.curve(state);
    if(series!==points){
      points=series;
      scan=pages;
      // Ignore exact ties while looking for a change in which path reads less.
      right=points.find((p,i)=>p.cost<scan && points.slice(0,i).some(q=>q.cost>scan));
      left=right && points.slice(0,right.min/10).reverse().find(p=>p.cost>scan);
      zoom=startZoomed && Boolean(right);
      startZoomed=false;
    }
    const p=selected=points[state.min/10];
    if(zoom && (state.min<left.min-30 || state.min>right.min+30))zoom=false;
    text('curveScope',branch+' · '+[...state.key].map(k=>QueryScenarios.keys[k]).join(', ')+
      ' · '+num(state.size)+t(' orders · Distinct pages',' 筆訂單 · 不同頁數'));
    text('tipScan',num(scan));
    text('tipIndex',num(p.cost));
    text('tipSelected','HK$'+num(state.min));
    const orders=num(p.rows)+t(' orders',' 筆訂單')+' ('+(p.rows/state.size*100).toFixed(2)+'%)';
    text('tipReadout',orders+' · '+num(p.lookups)+t(' lookups',' 次回表')+' · '+
      p.indexPages+t(' index + ',' 頁索引 + ')+p.heapPages+t(' table = ',' 頁資料 = ')+p.cost+t(' pages',' 頁'));
    input.setAttribute('aria-valuetext','HK$'+num(state.min)+' · '+orders+' · '+p.cost+t(' pages',' 頁'));
    $('tipExample').hidden=state.branch===2 && state.key==='bt' && state.skew==='retail' && state.size===32768;
    $('tipActions').hidden=!right;
    if(right){
      text('tipLeft','HK$'+left.min);
      text('tipRight','HK$'+right.min);
      for(const [k,v] of [['tipLeft',left],['tipRight',right]])$(k).setAttribute('aria-pressed',String(v===p));
      text('crossTitle',t('Fewer pages · scan at HK$','較少頁數 · HK$')+left.min+t(', index at HK$',' 時選全表掃描，HK$')+right.min+t('',' 時選非覆蓋索引'));
      text('crossDetail',t('Non-covering ','非覆蓋索引 ')+left.cost+' → '+right.cost+t(' pages. Scan stays at ',' 頁，全表掃描維持 ')+scan+t('.',' 頁。'));
    }else{
      const cheaper=points.some(q=>q.cost<scan);
      text('crossTitle',t('No crossover in this range','此範圍內沒有交叉點'));
      text('crossDetail',state.key==='b'?t('The total is checked after lookup, so the page count stays flat.','金額要回表後才能檢查，讀取頁數因此不變。'):
        cheaper?t('The non-covering index never visits more pages than the scan.','非覆蓋索引觸及的頁數一直低於或等於全表掃描。'):
        t('The scan never visits more pages than the non-covering index.','全表掃描觸及的頁數一直低於或等於非覆蓋索引。'));
    }
    plot();
  }
  render.zoomed=()=>zoom;
  return render;
}
