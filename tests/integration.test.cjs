'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const fs=require('node:fs');
const entry=pathToFileURL(path.resolve(__dirname,'../index.html')).href;
const button=(p,id)=>p.locator('#'+id);
test('bilingual, offline end-to-end review', {timeout:180000}, async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||undefined,
    args:['--disable-dev-shm-usage','--disable-gpu']});
  try {
    const p=await browser.newPage({viewport:{width:1440,height:920}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(r.url())});
    p.setDefaultTimeout(15000);
    const read=id=>button(p,id).innerText();
    const click=id=>button(p,id).click();
    await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}));
    await p.goto(entry+'?scenario=lookup&lang=zh-Hant');
    assert.equal(await p.locator('html').getAttribute('lang'),'zh-Hant');
    assert.equal(await read('narrowCost'),'292');
    assert.equal(await read('confirmed'),'編號相同');
    await click('en');
    assert.equal(await read('wideCost'),'36');
    await click('pin');
    await click('wide');
    assert.match(await read('compareCaption'),/292.*36/);
    await click('share');
    assert.ok(await button(p,'shareBox').isVisible());
    const search=await button(p,'shareUrl').inputValue();
    assert.ok(search.startsWith('?'));
    assert.ok(!search.includes('file:'));
    await click('dismiss');
    await p.goto(entry+search);
    assert.match(await read('compareCaption'),/292.*36/);
    await click('reset');
    await click('copy');
    assert.equal(await button(p,'copybuffer').inputValue(),fs.readFileSync(path.resolve(__dirname,'../sql/verify.sql'),'utf8'));
    await click('guideStart');
    assert.match(await read('seekRoute'),/7,994[\s\S]+3,967[\s\S]+4,027/);
    for(let step=2;step<=5;step++){
      await click('nextStep');
      assert.ok((await read('stepNumber')).includes('0'+step+' / 05'));
    }
    assert.ok(await button(p,'writes').isVisible());
    assert.match(await read('costTable'),/32,000/);
    await button(p,'extras').selectOption('0');
    assert.match(await read('costTable'),/2,000/);
    assert.match(await read('costTable'),/24,000/);
    await p.reload();
    assert.ok(await button(p,'writes').isVisible());
    await click('reset');
    await click('resultsBtn');
    await click('next');
    assert.equal(await read('range'),'7–12 / 4,027');
    await click('prev');
    assert.equal(await read('range'),'1–6 / 4,027');
    await button(p,'minimum').fill('1000');
    assert.match(await read('rows'),/No matching orders/);
    await click('reset');
    await button(p,'indexMap').focus();
    await p.keyboard.press('ArrowRight');
    assert.match(await read('hint'),/Page 2/);
    await p.keyboard.press('Escape');
    assert.ok(await button(p,'hint').isHidden());
    await click('replay');
    await p.emulateMedia({reducedMotion:'reduce'});
    assert.ok(await button(p,'replay').isHidden());
    await p.setViewportSize({width:390,height:844});
    assert.ok(await button(p,'branch').isHidden());
    await click('edit');
    await p.locator('#advanced summary').click();
    await button(p,'size').selectOption('65536');
    await button(p,'skew').selectOption('busy');
    assert.equal(await read('scanCost'),'512');
    assert.ok((await read('bars')).includes('Mong Kok'));
    await button(p,'key').selectOption('b');
    await click('narrow');
    assert.match(await read('seekRoute'),/Filter/);
    await click('edit');
    await p.evaluate(()=>window.scrollTo(0,0));
    assert.ok((await button(p,'wideCost').boundingBox()).y<640);
    for(const w of [320,360,390,540,581,768,860,861,930,1024,1280,1440]){
      await p.setViewportSize({width:w,height:844});
      for(const lang of ['zh','en']){
        await click(lang);
        const clipped=await p.evaluate(()=>{
          const overflow=[];
          if(document.documentElement.scrollWidth>innerWidth)overflow.push('document');
          for (const e of document.querySelectorAll('button,.metric,.map,.node,.topline,.panel,.tabs,.trio,.codehead,.mast,.presets')){
            if(e.offsetWidth>0 && e.scrollWidth>e.clientWidth+2)overflow.push(e.id||e.className);
          }
          return overflow;
        });
        assert.deepEqual(clipped,[],w+' '+lang+' overflow '+clipped.join(', '));
        assert.equal(await read('confirmed'),lang==='en'?'Same IDs':'編號相同');
      }
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close()}
});
