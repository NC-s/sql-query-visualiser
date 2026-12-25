'use strict';
const QueryEngine = ((cfg) => {
  const capacity=128;
  function generate(n,skew){
    let seed=20261225;
    const next=()=>seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    const thresholds=cfg.profiles[skew],den=cfg.denominator(skew),scale=4294967296;
    return Array.from({length:n},(_,i)=>{
      const value=next()*den;
      let b=1;
      for (const edge of thresholds) if(value>=edge*scale) b++;
      return {id:100001+i,b,t:1+Math.floor(next()*999/scale)};
    });
  }

  // A heap and its sorted indexes are reused across predicate changes only.
  function dataset(n,skew){
    const heap=generate(n,skew), indexes=new Map();
    const counts=Array(7).fill(0);
    for(const row of heap) counts[row.b]++;
    const pages=n/capacity;
    const full=new Map(Array.from({length:pages},(_,i)=>[i,'hit']));
    function indexFor(key,cover){
      const name=key+Number(cover);
      if (!indexes.has(name)){
        const index=heap.map((row,pos)=>{
          const e={pos};
          if(cover) Object.assign(e,row);
          else for(const k of key) e[k]=row[k];
          return e;
        });
        index.sort((a,b)=>a[key[0]]-b[key[0]] ||
          (key.length>1 ? a[key[1]]-b[key[1]] : 0) || a.pos-b.pos);
        indexes.set(name,index);
      }
      return indexes.get(name);
    }
    function indexPath({branch,min,key},cover,rows){
      const expected=new Set(rows.map(row=>row.id));
      const index=indexFor(key,cover);
      const reads=new Map(),extra=new Map();
      const seekBranch=key[0]==='b' && branch>0;
      const seekTotal=key[0]==='t' && min>0;
      const seek=seekBranch || seekTotal;
      let start=0,end=n;
      // A leading equality can extend to the next key. A range ends the prefix.
      if(seek){
        while(start<end){
          const mid=(start+end)>>>1;
          reads.set(Math.floor(mid/capacity),'probe');
          const e=index[mid];
          const before=seekTotal ? e.t<min :
            e.b<branch || (e.b===branch && key==='bt' && e.t<min);
          if(before) start=mid+1;
          else end=mid;
        }
      }
      let candidates=0,lookups=0,returned=0,same=true,preFiltered=0,postFiltered=0;
      for(let i=start;i<n;i++){
        const e=index[i], page=Math.floor(i/capacity);
        if(seekBranch && e.b!==branch){
          if(!reads.has(page)) reads.set(page,'probe');
          break;
        }
        reads.set(page,'hit');
        candidates++;
        if((branch && e.b!==undefined && e.b!==branch) || (e.t!==undefined && e.t<min)){
          preFiltered++;
          continue;
        }
        let row=e;
        if(!cover){
          extra.set(Math.floor(e.pos/capacity),'hit');
          lookups++;
          row=heap[e.pos];
        }
        if((branch && row.b!==branch) || row.t<min){
          postFiltered++;
          continue;
        }
        if(!expected.delete(row.id)) same=false;
        returned++;
      }
      return {reads,extra,seek,candidates,lookups,returned,preFiltered,postFiltered,
        same:same && !expected.size,cost:reads.size+extra.size,cover};
    }
    function compare(query,pin=null){
      const rows=heap.filter(r=>(!query.branch || r.b===query.branch) && r.t>=query.min);
      const covered=indexPath(query,true,rows), narrow=indexPath(query,false,rows);
      const before=pin ? indexPath({...query,key:pin.key},pin.cover,rows) : null;
      return {rows,full,pages,covered,narrow,active:query.cover?covered:narrow,before,
        same:covered.same && narrow.same && (!before || before.same)};
    }
    return {compare,n,skew,counts};
  }

  // A key change counts as removing an old entry and inserting a new one.
  // This counts logical leaf mutations only. Each int payload field contributes 4 bytes.
  function writes(state,cover=state.cover){
    const {key,batch,operation,extras}=state;
    const column={amount:'t',branch:'b'}[operation];
    function count(k,included){
      const changes=!column?1:k.includes(column)?2:included?1:0;
      const entries=batch*changes;
      return {entries,bytes:entries*4*(included?3:k.length)};
    }
    const components=[count(key,cover)];
    if(extras>=1) components.push(count('b',false));
    if(extras>=2) components.push(count('t',false));
    return {rows:batch,entries:components.reduce((a,b)=>a+b.entries,0),
      bytes:components.reduce((a,b)=>a+b.bytes,0),components};
  }
  return {dataset,generate,writes,capacity};
})(typeof module==='undefined'?QueryScenarios:require('./scenarios.js'));
if(typeof module!=='undefined') module.exports=QueryEngine;
