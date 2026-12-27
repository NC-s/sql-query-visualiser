'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const scenarios=require('../src/scenarios');
const sql=require('../src/sql');
const sample=require('../src/measurements.json').cases.find(row=>row.min===910);
const run=require('../src/control.json');
const five=readFileSync(resolve(__dirname,'../sql/verify-910-control.sql'),'utf8');
const targets=['baseline','keychoice','narrow','covered','automatic'];

test('HK$910 control changes index availability before the forced plans and checks all five row sets',()=>{
  const state={...scenarios.make('seek'),min:sample.min};
  assert.equal(five,sql.build(state,sample.rows,{control:true}).batch);
  assert.equal(readFileSync(resolve(__dirname,'../sql/verify-910.sql'),'utf8'),sql.build(state,sample.rows).batch);
  const queries=Array.from(five.matchAll(/INSERT INTO @(\w+)\nSELECT[^;]+;/g));
  assert.deepEqual(queries.map(m=>m[1]),targets);
  assert.deepEqual(queries.map(m=>m[0].match(/WITH \(INDEX\((\w+)\)\)/)?.[1]),
    [undefined,undefined,'ix_keys','ix_covered',undefined]);
  const ix=five.indexOf('CREATE NONCLUSTERED INDEX ix_keys');
  const covered=five.indexOf('CREATE NONCLUSTERED INDEX ix_covered');
  assert.ok(queries[0].index<ix && ix<queries[1].index && queries[2].index<covered && covered<queries[3].index);
  for(const [statement,label] of queries){
    assert.match(statement,/branch_id = 2\s+AND total_hkd >= 910\s+OPTION \(RECOMPILE\);/);
    if(label==='baseline')continue;
    assert.ok(five.includes('COUNT(*) FROM @'+label+') <> @expected'));
    assert.ok(five.includes('FROM @baseline EXCEPT SELECT * FROM @'+label+')'));
    assert.ok(five.includes('FROM @'+label+' EXCEPT SELECT * FROM @baseline)'));
  }
  assert.equal((five.match(/SET STATISTICS XML ON;/g)||[]).length,5);
  assert.match(five,/All five result sets agree/);
});

test('independent HK$910 capture reconciles source-only counters without storing raw plans',()=>{
  assert.deepEqual(Object.keys(run).sort(),['min','plans','rows','size','version']);
  assert.deepEqual([run.version,run.size,run.min,run.rows],['16.0.4335.5',32768,910,712]);
  assert.deepEqual(run.plans.map(p=>p.lab),targets);
  assert.deepEqual(run.plans.map(p=>p.reads),[90,90,717,6,6]);
  assert.deepEqual(run.plans[1].source,[{op:'Table Scan',rows:712,reads:90}]);
  assert.deepEqual(run.plans[4].source,[{op:'Index Seek',rows:712,reads:6}]);
  for(const p of run.plans){
    assert.deepEqual(Object.keys(p).sort(),['lab','reads','source']);
    assert.equal(p.reads,p.source.reduce((sum,n)=>sum+n.reads,0));
    for(const source of p.source){
      assert.deepEqual(Object.keys(source).sort(),['op','reads','rows']);
      assert.ok(['Index Seek','Table Scan','RID Lookup'].includes(source.op));
      assert.equal(source.rows,run.rows);
    }
  }
});

test('HK$910 control is a separate bilingual download and never incorporates local plans',async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME||undefined});
  try{
    const p=await browser.newPage({viewport:{width:320,height:740},offline:true,reducedMotion:'reduce'});
    p.setDefaultTimeout(9000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(pathToFileURL(resolve(__dirname,'../index.html')).href+'?section=compare&scenario=lookup&min=910');
    const details=p.locator('#compareControl');
    assert.ok(await details.isVisible());
    await details.locator('summary').click();
    assert.match(await details.innerText(),/HK\$910/);
    assert.deepEqual((await details.locator('tbody tr td:last-child').allTextContents()).map(Number),run.plans.map(x=>x.reads));
    assert.match(await details.innerText(),/90 vs 6 reads/);
    await p.waitForFunction(()=>new URL(location.href).searchParams.get('control')==='1');
    await p.reload();
    assert.ok(await p.isVisible('#compareControl table'));
    await p.click('#zh');
    assert.match(await details.innerText(),/只有非覆蓋 · 自選\s+Table Scan\s+90/);
    assert.match(await p.innerText('#labControl'),/只有非覆蓋索引時.*全表掃描.*90 次.*自行選擇覆蓋索引.*6 次/);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const [download]=await Promise.all([p.waitForEvent('download'),details.locator('button').click()]);
    assert.equal(download.suggestedFilename(),'verify-910-control.sql');
    assert.equal(readFileSync(await download.path(),'utf8'),five);
    await p.setInputFiles('#planFileB',resolve(__dirname,'fixtures/synthetic-operators.sqlplan'));
    await details.waitFor({state:'hidden'});
    await p.click('#clearImports');
    await details.waitFor({state:'visible'});
    await p.locator('#comparePrices button').nth(1).click();
    assert.ok(await details.isHidden());
    await p.locator('#prices button').last().click();
    assert.ok(await p.isVisible('#recordedControl'));
    assert.equal(await p.locator('#recordCards button').count(),4);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
