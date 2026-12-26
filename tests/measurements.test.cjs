'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const sample=require('../src/measurements.json');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
test('all twelve SQL Server captures reconcile source reads and rows independently of result writes',()=>{
  assert.deepEqual(sample.cases.map(r=>[r.min,r.rows]),[[500,4027],[900,815],[910,712]]);
  for(const row of sample.cases){
    assert.deepEqual(row.plans.map(p=>p.lab),['baseline','narrow','covered','automatic']);
    row.plans.forEach((plan,i)=>{
      assert.equal(plan.nodes[0].op,'Table Insert');
      assert.equal(plan.nodes[0].actual,row.rows);
      const source=plan.nodes.filter(n=>/Scan|Seek|Lookup/.test(n.op));
      assert.equal(source.reduce((a,n)=>a+n.reads,0),row.reads[i]);
      assert.ok(plan.runtime && plan.cpu>=0 && plan.elapsed>=0);
    });
  }
  assert.doesNotMatch(JSON.stringify(sample),/StatementText|ShowPlanXML|QueryHash|#NcsQueryLabOrders|ObjectId|ParameterList/i);
});
test('read-only plan snapshots work on phones and align with matching simulation settings',async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME||undefined});
  try{
    const p=await b.newPage({viewport:{width:320,height:720},offline:true,reducedMotion:'reduce',hasTouch:true});
    p.setDefaultTimeout(7000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(pathToFileURL(resolve(__dirname,'../index.html')).href);
    for(const [i,c] of sample.cases.entries()){
      await p.locator('#prices button').nth(i).click();
      const cards=await p.locator('#recordCards strong').allTextContents();
      assert.deepEqual(cards.map(t=>Number(t.replaceAll(',',''))),c.reads);
      for(let j=0;j<4;j++){
        await p.locator('#recordCards button').nth(j).click();
        assert.equal(await p.locator('#statement').inputValue(),String(j));
        assert.equal(await p.locator('#planNodes tr').count(),c.plans[j].nodes.length);
        assert.equal(await p.locator('#planCPU').innerText(),c.plans[j].cpu+' ms');
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      await p.click(i%2?'#en':'#zh');
      assert.match(await p.locator('#planStatus').textContent(),new RegExp('HK.+'+c.min));
      assert.equal(await p.locator('#minimum').inputValue(),String(c.min));
    }
    await p.click('#clearPlan');
    assert.equal(await p.locator('#planNodes tr').count(),0);
    assert.deepEqual(errors,[]);
  }finally{await b.close();}
});

test('the featured batch uses the HK$910 dataset and two independent unhinted controls',()=>{
  const fs=require('node:fs');
  const state=require('../src/scenarios.js').parse('?scenario=lookup&min=910').state;
  const report=require('../src/engine.js').dataset(state.size,state.skew).compare(state);
  const observed=sample.cases.find(c=>c.min===state.min);
  assert.ok(report.same);
  assert.equal(report.rows.length,712);
  assert.equal(observed.rows,report.rows.length);
  assert.deepEqual(observed.reads,[90,717,6,6]);
  const actual=fs.readFileSync(resolve(__dirname,'../sql/verify-910.sql'),'utf8');
  assert.equal(actual,require('../src/sql.js').build({...state,cover:true},report.rows.length).batch);
  const queries=Array.from(actual.matchAll(/INSERT INTO @(\w+)\nSELECT[^;]+;/g));
  assert.deepEqual(queries.map(q=>q[1]),['baseline','narrow','covered','automatic']);
  assert.deepEqual(queries.map(q=>q[0].match(/WITH \(INDEX\((\w+)\)\)/)?.[1]),[undefined,'ix_keys','ix_covered',undefined]);
  for(const [query] of queries)assert.match(query,/branch_id = 2\s+AND total_hkd >= 910/);
  assert.match(actual,/DECLARE @expected int = 712/);
  assert.equal((actual.match(/EXCEPT SELECT/g)||[]).length,6);
});

test('downloaded SQL follows the recording and disappears for local plans',async()=>{
  const fs=require('node:fs');
  const browser=await chromium.launch({executablePath:process.env.CHROME||undefined});
  try{
    const page=await browser.newPage({offline:true,reducedMotion:'reduce',viewport:{width:390,height:844}});
    page.setDefaultTimeout(8000);
    // Different simulator settings must not leak into the recorded sample.
    await page.goto(pathToFileURL(resolve(__dirname,'../index.html')).href+'?section=compare&capture=910&branch=4&min=180');
    for(const minimum of [910,500]){
      if(minimum===500)await page.locator('#comparePrices button').first().click();
      assert.match(await page.innerText('#exportBatch'),new RegExp(String(minimum)));
      const [download]=await Promise.all([page.waitForEvent('download'),page.click('#exportBatch')]);
      assert.equal(download.suggestedFilename(),'verify-'+minimum+'.sql');
      const expected=resolve(__dirname,minimum===910?'../sql/verify-910.sql':'../sql/verify.sql');
      assert.equal(fs.readFileSync(await download.path(),'utf8'),fs.readFileSync(expected,'utf8'));
      assert.match(await page.innerText('#labControl'),minimum===910?/90 reads.*6 reads/:/90 reads.*16 reads/);
    }
    await page.setInputFiles('#planFileB',resolve(__dirname,'fixtures/synthetic-operators.sqlplan'));
    await page.locator('#exportBatch').waitFor({state:'hidden'});
    await page.click('#clearImports');
    assert.ok(await page.isVisible('#exportBatch'));
  }finally{await browser.close();}
});
