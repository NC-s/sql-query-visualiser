'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const fs=require('node:fs');

test('offline XML, linked tipping point and guided write comparison', {timeout:120000}, async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||undefined,
    args:['--disable-dev-shm-usage','--disable-gpu']});
  try{
    const p=await browser.newPage({viewport:{width:1280,height:850}});
    p.setDefaultTimeout(6000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(r.url());});
    await p.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href+'?step=5');
    const el=id=>p.locator('#'+id);
    const read=id=>el(id).innerText();
    const click=id=>el(id).click();
    await el('extras').selectOption('0');
    assert.equal(await read('nextStep'),'Finish');
    assert.equal(await el('guide').isVisible(),true);
    assert.match(await read('writeDelta'),/4,000 → 2,000.*32,000 → 24,000/);
    await p.reload();
    assert.equal(await el('extras').inputValue(),'0');
    await click('guideAction');
    assert.equal(await el('extras').inputValue(),'2');
    await click('guideAction');
    await click('nextStep');
    assert.ok(await el('guide').isHidden());
    await click('tipLeft');
    assert.equal(await read('narrowCost'),'257');
    assert.equal(await read('tipScan'),'256');
    await el('curveMin').focus();
    await p.keyboard.press('ArrowRight');
    assert.equal(await read('narrowCost'),'253');
    assert.equal(await el('minimum').inputValue(),'910');
    assert.match(await read('tipReadout'),/712.*11.*242/);
    await click('tipZoom');
    assert.ok(Number(await el('curveMin').getAttribute('min'))>0);
    await click('tipRight');
    await el('minimum').fill('500');
    assert.equal(await el('curveMin').inputValue(),'500');
    await el('key').selectOption('b');
    assert.match(await read('crossTitle'),/No crossover/);
    await click('tipExample');
    assert.equal(await read('narrowCost'),'257');
    const fixture=name=>path.resolve(__dirname,'fixtures',name);
    const xml=fixture('synthetic-operators.sqlplan');
    const upload=file=>el('planFile').setInputFiles(file);
    await upload(xml);
    await el('planResults').waitFor();
    assert.equal(await el('statement').inputValue(),'1');
    assert.equal(await read('planCPU'),'14 ms');
    assert.equal(await read('planElapsed'),'10 ms');
    assert.equal(await read('planEst'),'11');
    const cells=await p.locator('#planNodes tr').nth(1).locator('td').allTextContents();
    assert.match(cells[0],/Index Seek.*Parent #1/);
    assert.deepEqual(cells.slice(1),['11','2','9','4','11','8']);
    assert.match(await read('planNodes'),/RID Lookup/);
    assert.doesNotMatch(await p.content(),/secret_literal|private_table|synthetic-operators/);
    await el('statement').selectOption('0');
    assert.match(await read('planNodes'),/Table Scan/);
    assert.equal(await read('planCPU'),'—');
    assert.match(await read('planKind'),/No operator runtime/);
    await el('statement').selectOption('2');
    assert.match(await read('planNodes'),/Key Lookup[\s\S]*Other operator/);
    assert.equal(await p.locator('#planNodes tr').nth(1).locator('td').nth(4).innerText(),'—');
    for(const width of [320,390,768,901,1280]){
      await p.setViewportSize({width,height:800});
      for(const lang of ['zh','en']){
        await click(lang);
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        assert.equal(await el('statement').inputValue(),'2');
      }
    }
    await click('clearPlan');
    assert.equal(await read('planNodes'),'');
    const raw=fs.readFileSync(xml,'utf8').replace('utf-8','utf-16');
    await upload({name:'synthetic.xml',mimeType:'application/xml',buffer:Buffer.from('\uFEFF'+raw,'utf16le')});
    await el('planResults').waitFor();
    assert.equal(await read('planCPU'),'14 ms');
    for(const input of [fixture('synthetic-invalid.xml'),'<ShowPlanXML><x>', '<?xml-stylesheet href="https://example.invalid/unsafe"?><ShowPlanXML/>','<html/>']){
      await upload(input.startsWith('<')?{name:'invalid.xml',mimeType:'application/xml',buffer:Buffer.from(input)}:input);
      await p.waitForFunction(()=>document.getElementById('planStatus').textContent.includes('Unable'));
      assert.equal(await el('planResults').isVisible(),false);
      assert.equal(await read('planNodes'),'');
    }
    await upload({name:'large.xml',mimeType:'application/xml',buffer:Buffer.alloc(8388609)});
    await p.waitForFunction(()=>document.getElementById('planStatus').textContent.includes('8 MiB'));
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
