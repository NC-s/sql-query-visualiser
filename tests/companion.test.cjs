'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const url = pathToFileURL(resolve(__dirname,'../index.html')).href;

test('offline guided example, notes, keyboard navigation and manual handoff',async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME||undefined});
  try {
    for(const [lang,width,height] of [['en',1366,768],['zh-Hant',390,844],['en',320,640]]){
      const page=await browser.newPage({viewport:{width,height},offline:true,reducedMotion:'reduce'});
      page.setDefaultTimeout(10000);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url+'?lang='+lang);
      await page.click('#engineeringNotes');
      assert.equal(await page.locator('#ncHeading').innerText(),lang==='en'?'Engineering notes':'工程筆記');
      assert.equal(await page.locator('.nc-dialog h4').count(),4);
      await page.keyboard.press('Escape');
      await page.keyboard.press('?');
      assert.ok(await page.locator('.nc-keyline').count()>=5);
      await page.click('#ncClose');
      await page.click('#quickTour');
      await page.keyboard.press('Space');
      assert.equal(await page.locator('#tourPause').innerText(),lang==='en'?'Resume':'繼續');
      for(let step=1;step<=5;step++){
        if(step!==1) await page.keyboard.press('ArrowRight');
        assert.match(await page.locator('.nc-caption b').innerText(),new RegExp('^'+step+' / 5'));
        assert.equal(await page.locator('.nc-highlight').count(),1);
        const visible=await page.evaluate(()=>{
          const region=document.querySelector('.nc-highlight').getBoundingClientRect();
          const bar=document.querySelector('.nc-transport').getBoundingClientRect();
          return region.top<bar.top && region.bottom>0 && bar.right<=innerWidth
            && bar.bottom<=innerHeight && document.documentElement.scrollWidth<=innerWidth;
        });
        assert.ok(visible,'tour stage '+step+' at '+width);
        if(step===1){
          assert.equal(await page.locator('#wideCost').innerText(),'36');
          assert.equal(await page.locator('#narrowCost').innerText(),'292');
        }
        if(step===2 || step===3){
          assert.equal(await page.inputValue('#minimum'),step===2?'900':'910');
          assert.equal(await page.innerText('#tipIndex'),step===2?'257':'253');
          assert.equal(await page.innerText('#tipScan'),'256');
          assert.equal(await page.locator('#curveMin').getAttribute('max'),'940');
        }
        if(step===5){
          assert.equal(await page.locator('.nc-highlight').getAttribute('id'),'pairEvidence');
          assert.equal(await page.locator('#showCompare').getAttribute('aria-current'),'location');
          assert.match(await page.innerText('#pairImpact'),/717 (?:vs|對) 6.*712/);
          assert.match(await page.innerText('#labControl'),lang==='en'?/INDEX hints.*90 reads.*no hint.*6 reads/:/INDEX.*90 次.*自行選擇.*6 次/);
          assert.match(await page.innerText('#estimateReason'),/1,451.63.*2.04×/);
          assert.deepEqual(await page.locator('#readBars b').allTextContents(),['717','6']);
        }
        if(step>=4){
          assert.equal(await page.locator('#statement').inputValue(),String(step-3));
          assert.deepEqual(await page.locator('#recordCards strong').allTextContents(),['90','717','6','6']);
        }
      }
      await page.click('#tourBack');
      assert.match(await page.locator('.nc-caption b').innerText(),/^4 /);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.nc-highlight').count(),0);
      await page.click('#quickTour');
      await page.click('#engineeringNotes');
      assert.ok(await page.locator('#tourPanel').isHidden());
      await page.keyboard.press('Escape');
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('restore the actual copied setup offline, reject unrelated input and respect focused fields',async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME||undefined});
  try {
    const page=await browser.newPage({viewport:{width:360,height:740},offline:true,reducedMotion:'reduce'});
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if (!r.url().startsWith('file:')) errors.push(r.url());});
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.setupCopy=text}});
    });
    await page.goto(url+'?lang=zh-Hant&scenario=lookup&min=910&pin=bt%2B&section=compare&view=results&page=2&zoom=1&unrelated=0');
    await page.keyboard.press('n');
    assert.match(await page.innerText('#ncHeading'),/工程筆記/);
    await page.keyboard.press('Escape');
    async function copy(){
      await page.keyboard.press('l');
      const text=await page.locator('#shareUrl').inputValue();
      await page.click('#dismiss');
      return text;
    }
    const setup=await copy();
    assert.ok(setup.startsWith('?'));
    assert.doesNotMatch(setup,/file:|unrelated/);
    await page.goto(url+'?lang=en');
    await page.click('#loadSetup');
    const input=page.locator('#setupText');
    await input.pressSequentially('rnt?');
    assert.equal(await input.inputValue(),'rnt?');
    for(const value of ['https://example.org/?lang=en','?scenario=wrong-lab','?lang=en&lang=zh-Hant','?unrelated=0']){
      await input.fill(value);
      await page.click('.nc-load button');
      assert.equal(await input.getAttribute('aria-invalid'),'true');
    }
    await input.fill(setup);
    await Promise.all([page.waitForEvent('load'),page.click('.nc-load button')]);
    assert.equal(await page.locator('html').getAttribute('lang'),'zh-Hant');
    assert.equal(await copy(),setup);
    assert.equal(await page.inputValue('#minimum'),'910');
    await page.keyboard.press('t');
    assert.ok(await page.locator('#tourPanel').isVisible());
    await page.keyboard.press('Escape');
    await page.keyboard.press('?');
    await page.locator('#ncShortcuts').uncheck();
    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    assert.ok(await page.locator('#tourPanel').isHidden());
    await page.click('#keyHelp');
    await page.locator('#ncShortcuts').check();
    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    assert.ok(await page.locator('#tourPanel').isVisible());
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});

test('public comparison, sticky mobile results, modelled inserts and custom pair reset',async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME||undefined});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
    const base='https://nc-s.github.io/sql-query-visualiser/';
    const requests=[];
    await page.route('**/*',route=>{
      requests.push(route.request().url());
      return route.fulfill({path:resolve(__dirname,'../index.html'),contentType:'text/html'});
    });
    await page.goto(base+'?lang=en&scenario=lookup&min=910&section=compare&planA=narrow&planB=covered');
    assert.ok(await page.isVisible('#pairEvidence'));
    await page.click('#jumpB');
    const [nav,ribbon,select]=await Promise.all(['.gateways','#pairSummary','#planChoiceB'].map(s=>page.locator(s).boundingBox()));
    assert.ok(nav.y+nav.height<=ribbon.y && ribbon.y+ribbon.height<=select.y);
    assert.match(await page.innerText('#seekExplanation'),/5 seek reads \+ 712 RID/);
    assert.match(await page.innerText('#writeHint'),/8,000.*12,000/);
    await page.click('#modelWrites');
    assert.equal(await page.inputValue('#minimum'),'910');
    assert.equal(await page.inputValue('#batch'),'1000');
    assert.ok(await page.isVisible('#costTable'));
    assert.deepEqual(await page.locator('#costTable tr td:last-child').allTextContents(),['0','12,000','8,000']);
    await page.selectOption('#planChoiceA','3');
    await page.selectOption('#planChoiceB','0');
    await page.click('#tourFromCompare');
    for(let i=0;i<4;i++)await page.click('#tourNext');
    await page.click('#tourExit');
    assert.deepEqual(await page.locator('#readBars b').allTextContents(),['717','6']);
    assert.equal(new URL(page.url()).searchParams.get('section'),'compare');
    await page.locator('#comparePrices button').first().click();
    assert.deepEqual(await page.locator('#readBars b').allTextContents(),['4,041','16']);
    await page.setInputFiles('#planFileA',resolve(__dirname,'fixtures/synthetic-operators.sqlplan'));
    await page.locator('#pairEvidence').waitFor({state:'hidden'});
    assert.match(await page.innerText('#compareScope'),/Local plan A/);
    assert.equal(requests.length,1);
  }finally{await browser.close();}
});
