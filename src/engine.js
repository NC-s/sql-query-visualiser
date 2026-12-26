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
    function lowerBound({branch,min,key},index,reads){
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
      return {start,seek,seekBranch};
    }
    function indexPath({branch,min,key},cover,rows){
      const expected=new Set(rows.map(row=>row.id));
      const index=indexFor(key,cover);
      const reads=new Map(),extra=new Map();
      const {start,seek,seekBranch}=lowerBound({branch,min,key},index,reads);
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
    // One pass gives all 101 thresholds. A heap page is visited if at least
    // one entry on it passes the predicates available *before* the lookup.
    const curves=new Map();
    function curve({branch,key}){
      const id=key+branch;
      if(curves.has(id))return curves.get(id);
      const index=indexFor(key,false), hasBranch=key.includes('b'), hasTotal=key.includes('t');
      const bins=cfg.choices.min.map(min=>({min,rows:0,lookups:0,heapPages:0}));
      for(let page=0;page<pages;page++){
        let last=-1;
        for(let i=page*capacity;i<(page+1)*capacity;i++){
          const r=heap[i], matches=!branch || r.b===branch;
          const bucket=Math.floor(r.t/10);
          if(matches) bins[bucket].rows++;
          if(matches || !hasBranch){
            const eligible=hasTotal?bucket:bins.length-1;
            bins[eligible].lookups++;
            last=Math.max(eligible,last);
          }
        }
        if(last>=0)bins[last].heapPages++;
      }
      const stop=counts.slice(0,branch+1).reduce((a,b)=>a+b,0);
      for(let i=bins.length-1;i>=0;i--){
        const point=bins[i], next=bins[i+1];
        if(next)for(const k of ['rows','lookups','heapPages'])point[k]+=next[k];
        const probes=new Map();
        const {start,seekBranch}=lowerBound({branch,key,min:point.min},index,probes);
        // Range pages include the first different branch (end probe).
        const first=Math.floor(start/capacity);
        const last=seekBranch?Math.min(pages-1,Math.floor(stop/capacity)):pages-1;
        point.indexPages=last-first+1;
        for(const page of probes.keys()) if(page<first || page>last)point.indexPages++;
        point.cost=point.indexPages+point.heapPages;
      }
      curves.set(id,bins);
      return bins;
    }
    return {compare,curve,n,skew,counts};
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
