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
