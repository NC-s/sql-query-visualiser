'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const {rowGap}=require('../src/plans.js');

test('compare rows per execution and skip incomplete or parallel counters',()=>{
  const lookup={est:1,executions:4027,actual:4027};
  assert.deepEqual(rowGap(lookup),{mean:1,ratio:1,direction:0});
  assert.deepEqual(rowGap({...lookup,est:4}),{mean:1,ratio:4,direction:-1});
  assert.deepEqual(rowGap({...lookup,est:0.5}),{mean:1,ratio:2,direction:1});
  assert.deepEqual(rowGap({...lookup,actual:0}),{mean:0,ratio:null,direction:-1});
  assert.deepEqual(rowGap({...lookup,est:0}),{mean:1,ratio:null,direction:1});
  assert.deepEqual(rowGap({...lookup,est:0,actual:0}),{mean:0,ratio:1,direction:0});
  for(const item of [{est:null},{actual:null},{executions:null},{executions:0},{threads:2}]){
    assert.equal(rowGap({...lookup,...item}),null);
  }
});

const entry=pathToFileURL(resolve(__dirname,'../index.html')).href;
const fixture=resolve(__dirname,'fixtures/synthetic-operators.sqlplan');
const planB={name:'privateName.sqlplan',mimeType:'application/xml',buffer:Buffer.from(
  '<ShowPlanXML><StmtSimple StatementText="hiddenText"><QueryPlan>'+
  '<RelOp PhysicalOp="Table Scan" EstimateRows="3"><RunTimeInformation>'+
  '<RunTimeCountersPerThread ActualRows="20006" ActualExecutions="2" ActualLogicalReads="0"/>'+
  '</RunTimeInformation></RelOp></QueryPlan></StmtSimple></ShowPlanXML>')};

test('linked captures, custom filters and two private imports survive the right interactions',{timeout:120000},async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--disable-dev-shm-usage']});
  try{
    const p=await browser.newPage({offline:true,reducedMotion:'reduce',viewport:{width:1280,height:830}});
    const errors=[];
    p.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(r.url());});
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(10000);
    const el=id=>p.locator('#'+id);
    const click=id=>el(id).click();
    const read=id=>el(id).textContent();
    const query=async()=>{
      await click('share');
      const str=await el('shareUrl').inputValue();
      await click('dismiss');
      return str;
    };
    await p.goto(entry+'?scenario=lookup&min=900&section=invalid&planA=no&planB=xyz');
    assert.match(await read('simulationSummary'),/257 distinct/);
    assert.match(await read('recordedSummary'),/820 logical/);
    assert.match(await read('pairStatus'),/Linked/);
    await el('minimum').fill('910');
    assert.equal(await p.locator('#prices [aria-pressed=true]').innerText(),'HK$910');
    assert.equal(await el('statement').inputValue(),'1');
    assert.equal(await p.locator('#sideA .gap.alert').count(),3);
    assert.match(await p.locator('#sideA li').last().textContent(),/On estimate/);
    assert.match(await read('pairSummary'),/RID Lookup 1 → 0/);
    await click('showRecorded');
    await p.locator('#prices button').nth(1).click();
    assert.equal(await el('minimum').inputValue(),'900');
    await p.locator('#recordCards button').nth(2).click();
    assert.equal(await el('cover').isChecked(),true);
    await click('showSimulation');
    await el('branch').selectOption('1');
    assert.match(await read('pairStatus'),/Separate example/);
    assert.ok(await el('unitsTable').isHidden());
    await p.locator('#prices button').nth(2).click();
    assert.equal(await el('branch').inputValue(),'1');
    assert.equal(await el('minimum').inputValue(),'900');
    await p.goto(entry+await query());
    assert.match(await read('planStatus'),/910/);
    assert.match(await read('pairStatus'),/Separate example/);
    await click('loadCapture');
    assert.equal(await el('branch').inputValue(),'2');
    assert.equal(await el('minimum').inputValue(),'910');
    assert.ok(await el('unitsTable').isVisible());
    assert.deepEqual(await p.locator('#unitsBody tr').nth(1).locator('td').allTextContents(),['Non-covering','253','717']);
    await click('narrow');
    await click('pin');
    await click('wide');
    await click('resultsBtn');
    await click('showCompare');
    await el('planChoiceA').selectOption('0');
    await el('planChoiceB').selectOption('3');
    const shared=await query();
    assert.match(shared,/section=compare/);
    assert.match(shared,/planA=baseline/);
    assert.match(shared,/planB=automatic/);
    assert.match(shared,/pin=bt-/);
    assert.match(shared,/view=results/);
    await el('planFileA').setInputFiles(fixture);
    await p.locator('#sideA .slotStatus').filter({hasText:'Local file'}).waitFor();
    await el('planFileB').setInputFiles(planB);
    await p.locator('#sideB .gap.alert').filter({hasText:'10,003 actual'}).waitFor();
    assert.match(await read('sideA'),/Multiple threads/);
    assert.match(await read('sideB'),/10,003 actual/);
    await el('planChoiceA').selectOption('2');
    assert.match(await read('sideA'),/Key Lookup/);
    assert.doesNotMatch(await p.content(),/privateName|hiddenText|secret_literal|private_table|synthetic-operators/);
    assert.equal(await query(),shared);
    await p.goto(entry+shared);
    assert.equal(await el('planChoiceA').inputValue(),'0');
    assert.equal(await el('planChoiceB').inputValue(),'3');
    assert.ok(await el('results').isVisible());
    assert.match(await read('compareText'),/Pinned/);
    assert.doesNotMatch(await read('sideB'),/10,003 actual/);
    await el('planFile').setInputFiles(fixture);
    await el('planStatus').filter({hasText:'statements imported'}).waitFor();
    await click('compareCurrent');
    await el('planFileB').setInputFiles(planB);
    await p.locator('#sideB .gap.alert').filter({hasText:'10,003 actual'}).waitFor();
    await click('quickTour');
    for(let i=0;i<4;i++)await click('tourNext');
    await click('tourExit');
    assert.equal(await el('minimum').inputValue(),'910');
    assert.equal(await el('statement').inputValue(),'2');
    assert.match(await read('sideB'),/10,003 actual/);
    await click('restoreImport');
    assert.equal(await el('statement').inputValue(),'1');
    assert.match(await read('planStatus'),/imported/);
    for(const width of [320,390,768,1024]){
      await p.setViewportSize({width,height:740});
      for(const lang of ['zh','en']){
        await click(lang);
        assert.equal(await el('planChoiceA').inputValue(),'1');
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      }
    }
    await click('clearPlanA');
    assert.match(await read('sideB'),/10,003 actual/);
    await click('clearImports');
    assert.equal(await read('planNodes'),'');
    assert.doesNotMatch(await read('sideB'),/10,003 actual/);
    assert.ok(await el('clearImports').isHidden());
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('setup preserves result page, curve zoom and inspector choices without mislabelling readings', {timeout:60000}, async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME||undefined});
  try {
    const p=await browser.newPage({offline:true,reducedMotion:'reduce',viewport:{width:1230,height:800}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(8000);
    const el=id=>p.locator('#'+id);
    const read=id=>el(id).textContent();
    await p.goto(entry+'?min=910&plan=baseline&view=results&page=2&zoom=1');
    assert.match(await read('simulationSummary'),/Covering.*11 distinct/);
    assert.match(await read('recordedSummary'),/Table scan.*90 logical/);
    assert.equal(await read('planActual'),'712');
    assert.equal(await read('planEst'),'1,451.63');
    assert.match(await read('pairImpact'),/717 vs 6.*711 fewer/);
    assert.match(await read('sideA'),/excluded from source reads/);
    assert.equal(await read('range'),'7–12 / 712');
    assert.equal(await read('tipZoom'),'Full range');
    await el('next').click();
    await el('planChoiceA').selectOption('2');
    assert.match(await read('pairImpact'),/No change/);
    await el('planChoiceB').selectOption('1');
    assert.match(await read('pairImpact'),/711 more/);
    await el('share').click();
    const shared=await el('shareUrl').inputValue();
    assert.match(shared,/page=3/);
    assert.match(shared,/zoom=1/);
    await p.goto(entry+shared);
    assert.equal(await read('range'),'13–18 / 712');
    assert.equal(await read('tipZoom'),'Full range');
    await el('tipZoom').click();
    assert.doesNotMatch(p.url(),/zoom=/);
    await el('minimum').fill('850');
    assert.equal(await read('range').then(v=>v.split(' ')[0]),'1–6');
    assert.match(await read('pairStatus'),/Different minimum/);
    await el('key').selectOption('b');
    assert.match(await read('compareScope'),/index key, minimum/);
    await p.goto(entry+'?zoom=1&view=results&page=99999&key=b');
    assert.match(await read('range'),/^1–6/);
    assert.doesNotMatch(p.url(),/zoom=|page=/);
    await el('planFile').setInputFiles(fixture);
    await el('recordedSummary').filter({hasText:'Local import'}).waitFor({state:'attached'});
    await el('compareCurrent').click();
    assert.match(await read('compareScope'),/Local plan A/);
    await el('planFileB').setInputFiles(planB);
    await el('pairImpact').filter({hasText:'Different root row counts'}).waitFor();
    assert.match(await read('compareScope'),/Two local plans/);
    assert.ok(await el('comparePrices').isHidden());
    await el('zh').click();
    assert.match(await read('pairImpact'),/根節點列數不同/);
    await el('clearImports').click();
    assert.ok(await el('comparePrices').isVisible());
    assert.equal(await read('planActual'),'');
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});
