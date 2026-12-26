'use strict';
// Use an explicit file list so cmd.exe, PowerShell and POSIX shells agree.
const {readdirSync}=require('node:fs');
const {spawnSync}=require('node:child_process');
const {resolve}=require('node:path');
const root=resolve(__dirname,'..');
const files=readdirSync(resolve(root,'tests')).filter(name=>name.endsWith('.test.cjs')).sort();
function run(...args) {
  const result=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit'});
  if(result.error)throw result.error;
  if(result.status!==0)process.exit(result.status??1);
}
run('scripts/build.cjs','--check');
run('--test','--test-concurrency=2',...files.map(name=>'tests/'+name));
