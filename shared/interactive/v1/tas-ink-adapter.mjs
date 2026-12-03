// Explicit adapter for the existing incremental ink engine. No arbitrary
// database paths or credentials. All state is reconstructed from ordered events.
export function tasUuid(){
 if(globalThis.crypto?.randomUUID)return crypto.randomUUID();
 const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
 const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clone=x=>JSON.parse(JSON.stringify(x));
const point=p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&x>=0&&x<=1000);
const snap=(key,value)=>({key,val:()=>clone(value)});
export function createTasInkAdapter({channel,scope,writeStream,readStreams=[writeStream],surfacePattern,decodeMeta=v=>v&&Number.isFinite(v.rotation)?{rotation:v.rotation}:null,onError=()=>{}}){
 if(!uuid.test(scope)||!(surfacePattern instanceof RegExp))throw new Error('Invalid ink scope');
 const root='ink-v2/'+scope,records=new Map(),listeners={added:new Set(),changed:new Set(),removed:new Set()},unsubs=[];
 let disposed=false;
 const validKey=k=>uuid.test(k);
 const recordKey=(path)=>{if(!path.startsWith(root+'/')||!validKey(path.slice(root.length+1)))throw new Error('Invalid ink target');return path.slice(root.length+1);};
 function patch(id,value){
  if(!value||typeof value!=='object'||Array.isArray(value)||!Number.isInteger(value.rev)||value.rev<1)return;
  const old=records.get(id);if(old?.deleted||old&&value.rev<=old.rev)return;
  if(value.id!==undefined&&value.id!==id||value.scope!==undefined&&value.scope!==scope)return;
  const next=old?clone(old):{id,scope,points:{}};
  for(const [k,v] of Object.entries(value)){
   if(k==='rev')next.rev=v;
   else if(k==='surface'&&typeof v==='string'&&surfacePattern.test(v))next.surface=v;
   else if(k==='author'&&typeof v==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(v))next.author=v;
   else if(k==='color'&&typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v))next.color=v;
   else if(k==='width'&&Number.isFinite(v)&&v>=1&&v<=30)next.width=v;
   else if(k==='at'&&Number.isSafeInteger(v)&&v>=0)next.at=v;
   else if((k==='done'||k==='deleted')&&typeof v==='boolean')next[k]=v;
   else if(k==='count'&&Number.isInteger(v)&&v>=1&&v<=4096)next.count=v;
   else if(k==='meta'){const meta=decodeMeta(v);if(!meta)return;next.meta=meta;}
   else if(/^points\/(?:0|[1-9]\d{0,3})$/.test(k)&&Number(k.slice(7))<4096&&point(v))next.points[k.slice(7)]=v.slice();
   else if(k!=='id'&&k!=='scope')return;
  }
  if(!next.surface||!surfacePattern.test(next.surface))return;
  if(next.deleted){next.points={};next.count=0;}
  else if(!next.author||!next.color||!Number.isFinite(next.width)||!Number.isInteger(next.count)||Object.keys(next.points).length!==next.count||
    Array.from({length:next.count},(_,i)=>next.points[i]).some(p=>!point(p)))return;
  records.set(id,next);
  for(const f of listeners[old?'changed':'added'])f(snap(id,next));
 }
 function accept(event){
  if(disposed||event.kind!=='ink'||!event.target.startsWith('stroke:'))return;
  const id=event.target.slice(7);if(validKey(id))try{patch(id,event.value);}catch(e){onError(e);}
 }
 for(const stream of readStreams)unsubs.push(channel.subscribe(stream,accept));
 function subscribe(kind,path,fn){
  if(path!==root||disposed)throw new Error('Invalid ink subscription');
  listeners[kind].add(fn);
  if(kind==='added')for(const [id,value] of records)fn(snap(id,value));
  return ()=>listeners[kind].delete(fn);
 }
 return {
  accept,
  newKey(path){if(path!==root||disposed)throw new Error('Invalid ink scope');return tasUuid();},
  update(path,value){if(disposed)return Promise.reject(new Error('Ink closed'));return channel.send(writeStream,'ink','stroke:'+recordKey(path),value);},
  subscribeChildAdded:(path,fn)=>subscribe('added',path,fn),subscribeChildChanged:(path,fn)=>subscribe('changed',path,fn),subscribeChildRemoved:(path,fn)=>subscribe('removed',path,fn),
  dispose(){disposed=true;for(const f of unsubs)f();records.clear();for(const set of Object.values(listeners))set.clear();}
 };
}
