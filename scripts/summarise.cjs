'use strict';
// Read only the known lab cases. Keep raw XML and local paths outside the bundle.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const source=path.resolve(process.argv[2]);
const targets=['baseline','narrow','covered','automatic'];
const {version,captures}=JSON.parse(fs.readFileSync(path.join(source,'measurements.json'),'utf8'));
assert.match(version,/^\d+(?:\.\d+){3}$/);
assert.deepEqual(captures.map(c=>c.min),[500,900,910]);
async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROME || undefined});
  try {
    const page=await browser.newPage({offline:true});
    await page.addScriptTag({path:path.resolve(__dirname,'../src/plans.js')});
    const cases=[];
    for (const {min,size,rows,reads,files} of captures) {
      assert.equal(size,32768);
      assert.equal(reads.length,4);
      assert.ok(reads.every(value=>Number.isSafeInteger(value)&&value>=0));
      assert.deepEqual(files,targets.map(target=>min+'-'+target+'.sqlplan'));
      const plans=[];
      for(const file of files){
        const raw=fs.readFileSync(path.join(source,file)).toString('base64');
        const parsed=await page.evaluate(data=>QueryPlans.parse(Uint8Array.from(atob(data),c=>c.charCodeAt(0)).buffer),raw);
        assert.equal(parsed.length,1);
        const p=parsed[0];
        assert.equal(p.lab,targets[plans.length]);
        assert.ok(p.runtime);
        assert.equal(p.nodes[0].actual,rows);
        assert.equal(p.nodes[0].op,'Table Insert');
        // Result capture is a separate table. Reconcile only source reads.
        const access=p.nodes.filter(n=>/Scan|Seek|Lookup/.test(n.op));
        assert.ok(access.length && access.every(n=>n.reads!==null));
        assert.equal(access.reduce((s,n)=>s+n.reads,0),reads[plans.length]);
        plans.push(p);
      }
      cases.push({min,size,rows,reads,plans});
    }
    process.stdout.write(JSON.stringify({version,cases},null,2)+'\n');
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
