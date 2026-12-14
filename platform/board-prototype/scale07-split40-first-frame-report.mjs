// Keep the final PASS/FAIL record compact even when every peer produced a trace.
// Input is the harness's already redacted first-frame projection, not wire data.
export function emitSplit40FirstFrame(snapshot, emit=console.log){
  if(!snapshot)return null;
  const {rows=[],...meta}=snapshot, columns=new Map(), firstLoss={};
  let index=0;
  for(const row of rows){
    const boundaries={...row.ms};
    for(const group of ['firstPublish','publish','receive']){
      for(const [key,value] of Object.entries(row[group]??{})){
        if(key.endsWith('Ms'))boundaries[group+'.'+key]=value;
      }
    }
    for(const [stage,ms] of Object.entries(boundaries))if(Number.isFinite(ms)&&ms>=0){
      if(!columns.has(stage))columns.set(stage,[]);
      columns.get(stage).push(ms);
    }
    for(const stage of row.missing??[])firstLoss[stage]=(firstLoss[stage]??0)+1;
  }
  for(let offset=0;offset<rows.length;offset+=4){
    emit('SPLIT40_FIRST_FRAME_ROWS '+JSON.stringify({index:index++,offset,rows:rows.slice(offset,offset+4)}));
  }
  const metrics=Object.fromEntries([...columns.entries()].map(([key,values])=>{
    values.sort((a,b)=>a-b);
    return [key,{samples:values.length,p50Ms:values[Math.ceil(.50*values.length)-1],p95Ms:values[Math.ceil(.95*values.length)-1]}];
  }));
  return {...meta,rowCount:rows.length,chunks:index,metrics,missingByStage:firstLoss};
}
