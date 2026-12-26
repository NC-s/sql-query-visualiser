'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const E=require('../src/engine.js');
const S=require('../src/scenarios.js');
const SQL=require('../src/sql.js');
const ds=E.dataset(32768,'retail');

test('three strategies agree on the same 4,027 IDs and keep the reference costs',()=>{
  const x=ds.compare(S.make('seek'));
  assert.equal(x.same,true);
  assert.deepEqual([x.rows.length,x.pages,x.covered.cost,x.narrow.cost],[4027,256,36,292]);
  assert.equal(x.narrow.extra.size,256);
  assert.equal(x.narrow.lookups,4027);
  assert.equal(x.covered.lookups,0);
});
test('both filters are counted at the correct stage',()=>{
  const a=ds.compare(S.make('filter'));
  assert.deepEqual([a.narrow.candidates,a.narrow.lookups,a.narrow.postFiltered,a.narrow.returned],[7994,7994,3967,4027]);
  assert.equal(a.covered.preFiltered,3967);
  const b=ds.compare(S.make('reversed'));
  assert.equal(b.narrow.preFiltered,12465);
  assert.equal(b.narrow.postFiltered,0);
  assert.equal(b.narrow.lookups,4027);
});
test('changing the key prefix and pinning a baseline re-run the same predicates',()=>{
  const state=S.make('prefix');
  const a=ds.compare(state);
  assert.equal(a.covered.seek,false);
  assert.equal(a.covered.cost,256);
  const b=ds.compare({...state,key:'tb'},{key:'bt',cover:true});
  assert.equal(b.covered.seek,true);
  assert.ok(b.covered.cost<256);
  assert.equal(b.before.cost,256);
  assert.equal(b.before.returned,b.covered.returned);
  assert.ok(b.same);
});
test('756 filter combinations reproduce identical IDs and account for every candidate',()=>{
  let cases=0;
  for(const size of S.choices.size)for(const skew of S.choices.skew){
    const grid=E.dataset(size,skew);
    assert.equal(grid.counts.reduce((a,b)=>a+b,0),size);
    for(const key of S.choices.key)for(const branch of S.choices.branch)for(const min of [0,500,1000]){
      const x=grid.compare({branch,min,key,cover:true});
      assert.ok(x.same);
      for (const plan of [x.covered,x.narrow]){
        assert.equal(plan.candidates,plan.returned+plan.preFiltered+plan.postFiltered);
        assert.equal(plan.lookups,plan.cover?0:plan.returned+plan.postFiltered);
        assert.ok(plan.reads.size<=size/128);
        assert.ok(plan.extra.size<=size/128);
        if(min===1000) assert.equal(plan.returned,0);
      }
      cases++;
    }
  }
  assert.equal(cases,756);
});
test('bulk writes account for key updates, includes, unrelated columns and redundant indexes',()=>{
  const state={...S.make('filter'),operation:'amount'};
  assert.equal(E.writes(state,false).entries,0);
  assert.equal(E.writes(state,true).entries,100);
  assert.equal(E.writes({...state,operation:'branch'}).entries,200);
  assert.equal(E.writes({...state,operation:'delete'}).entries,100);
  assert.equal(E.writes({...state,operation:'insert',extras:2}).entries,300);
  const x=S.make('writes');
  assert.equal(E.writes(x).entries,4000);
  assert.equal(E.writes(x).bytes,32000);
  assert.equal(E.writes(x,false).bytes,24000);
});
test('scenario and language URLs roundtrip and ignore invalid input',()=>{
  for(const mode of ['prefix','filter','lookup','reversed','seek','writes']){
    const s=S.make(mode);
    assert.deepEqual(S.parse(S.toSearch(s,'zh-Hant')).state,s);
  }
  for(let i=0;i<S.steps.length;i++){
    const a=S.parse('?step='+(i+1)+'&lang=zh-Hant');
    assert.equal(a.lang,'zh-Hant');
    assert.equal(a.guide,i);
    assert.deepEqual(a.state,S.make(S.steps[i][0]));
  }
  const custom={...S.make('filter'),branch:0,size:8192,skew:'busy',batch:1};
  assert.deepEqual(S.parse(S.toSearch(custom,'en')).state,custom);
  assert.deepEqual(S.parse('?key=bad&size=-8&scenario=__proto__&branch=99&step=0').state,S.make('seek'));
});
test('isolated T-SQL seeds a heap, measures four choices and validates all results',()=>{
  for(const key of S.choices.key)for(const cover of S.choices.cover){
    const {batch,preview}=SQL.build({...S.make('seek'),key,cover},4027);
    assert.match(batch,/DECLARE @expected int = 4027/);
    assert.equal((batch.match(/SET STATISTICS IO ON/g)||[]).length,4);
    assert.equal((batch.match(/EXCEPT SELECT/g)||[]).length,6);
    assert.equal((batch.match(/WHERE branch_id = 2\s+AND total_hkd >= 500/g)||[]).length,4);
    assert.equal((batch.match(/CREATE TABLE #NcsQueryLabOrders/g)||[]).length,1);
    assert.doesNotMatch(batch,/(?:CREATE|DROP) TABLE (?!#NcsQueryLabOrders)/);
    assert.match(preview,cover?/INDEX\(ix_covered\)/:/INDEX\(ix_keys\)/);
  }
  assert.throws(()=>SQL.build({...S.make('seek'),branch:'2 OR 1=1'},4027),RangeError);
});
test('seed and integer draws agree with an independent bigint transcription of the SQL',()=>{
  const scale=4294967296n;
  for(const skew of S.choices.skew){
    let seed=20261225n;
    const next=()=>seed=(seed*1664525n+1013904223n)%scale;
    const rows=E.generate(65536,skew);
    let i=0;
    for(const row of rows){
      const draw=next()*BigInt(S.denominator(skew));
      const b=1+S.profiles[skew].filter(t=>draw>=BigInt(t)*scale).length;
      const total=1+Number(next()*999n/scale);
      assert.equal(row.b,b);assert.equal(row.t,total);assert.equal(row.id,100001+i++);
    }
  }
});
test('guided removal retains step 5 and the selected extras across reloads',()=>{
  for(const extras of [0,1,2]){
    const state={...S.make('writes'),extras};
    const parsed=S.parse(S.toSearch(state,'zh-Hant',4));
    assert.equal(parsed.guide,4);
    assert.deepEqual(parsed.state,state);
  }
  assert.equal(S.parse('?step=5&extras=99').state.extras,2);
  const after=E.writes(S.parse('?step=5&extras=0').state);
  assert.deepEqual([after.entries,after.bytes],[2000,24000]);
});
test('the full tipping curve agrees with the independent paths and is cached by branch and key',()=>{
  function check(grid,state,thresholds){
    const curve=grid.curve(state);
    assert.equal(curve.length,101);
    assert.equal(grid.curve({...state,min:980,cover:false}),curve);
    for(const min of thresholds){
      const a=grid.compare({...state,min}).narrow,b=curve[min/10];
      assert.deepEqual([b.min,b.rows,b.lookups,b.heapPages,b.indexPages,b.cost],
        [min,a.returned,a.lookups,a.extra.size,a.reads.size,a.cost]);
    }
  }
  check(ds,S.make('seek'),S.choices.min);
  assert.deepEqual(ds.curve(S.make('seek')).slice(90,92).map(p=>[p.cost,p.rows]),[[257,815],[253,712]]);
  for(const skew of S.choices.skew){
    const grid=E.dataset(8192,skew);
    for(const branch of S.choices.branch)for(const key of S.choices.key)
      check(grid,{branch,key},[0,10,490,900,910,990,1000]);
  }
});
test('each measured statement brackets execution with IO and TIME',()=>{
  const batch=SQL.build(S.make('seek'),4027).batch;
  for(const target of ['baseline','narrow','covered','automatic']){
    assert.ok(batch.includes('SET STATISTICS IO ON;\nSET STATISTICS TIME ON;\nSET STATISTICS XML ON;\nINSERT INTO @'+target));
  }
  assert.equal((batch.match(/SET STATISTICS XML OFF;\nSET STATISTICS TIME OFF;\nSET STATISTICS IO OFF;/g)||[]).length,4);
  assert.match(batch,/Include Actual Execution Plan/);
});
