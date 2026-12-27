'use strict';
const fs=require('node:fs'), path=require('node:path');
const root=path.resolve(__dirname,'..');
const load=name=>fs.readFileSync(path.join(root,'src',name),'utf8');
const scenarios=require('../src/scenarios.js');
const sql=require('../src/sql.js');
const engine=require('../src/engine.js');
function batch(min,options){
  const state={...scenarios.make('seek'),min};
  const result=engine.dataset(state.size,state.skew).compare(state);
  return sql.build(state,result.rows.length,options).batch;
}
const data=JSON.stringify(JSON.parse(load('measurements.json'))).replaceAll('<','\\u003c');
const control=JSON.stringify(JSON.parse(load('control.json'))).replaceAll('<','\\u003c');
const code='const labMeasurements='+data+';\nconst labControlRun='+control+';\n'+['scenarios','engine','sql','curve','plans','app'].map(s=>load(s+'.js')).join('\n');
const output=load('layout.html').replace('/* STYLES */',()=>load('styles.css')+'\n'+load('companion.css'))
  .replace('/* SCRIPTS */',()=>code+'\n'+load('companion.js'));
const outputs=[
  ['index.html',output],
  ['sql/verify.sql',batch(500)],
  ['sql/verify-910.sql',batch(910)],
  ['sql/verify-910-control.sql',batch(910,{control:true})]
];
for(const [file,data] of outputs){
  const target=path.join(root,file);
  if(process.argv.includes('--check')){
    if(fs.readFileSync(target,'utf8')!==data) throw new Error('Rebuild '+file);
  }else{
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,data);
  }
}
