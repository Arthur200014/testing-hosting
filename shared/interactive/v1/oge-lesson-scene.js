const modes=new Set(['sheet','theory','quest','formulas','race','help']);
const token=/^[a-zA-Z0-9_-]{1,70}$/;
const isToken=value=>typeof value==='string'&&token.test(value);
// Scene data is ephemeral and scoped to the current epoch and worksheet. UI
// modules validate their own state before applying it; no command is replayed.
function safeState(value,depth=0){
 if(value==null||typeof value==='boolean')return value??null;
 if(typeof value==='number')return Number.isFinite(value)&&Math.abs(value)<1e10?value:null;
 if(typeof value==='string')return value.length<=100?value:null;
 if(depth>=6||typeof value!=='object')return null;
 if(Array.isArray(value))return value.length<=48?value.map(v=>safeState(v,depth+1)):null;
 const entries=Object.entries(value);
 if(entries.length>40)return null;
 return Object.fromEntries(entries.filter(([k])=>/^[\w-]{1,70}$/.test(k)&&!['__proto__','constructor','prototype'].includes(k))
  .map(([k,v])=>[k,safeState(v,depth+1)]));
}
function bounded(value){
 const safe=safeState(value);
 return JSON.stringify(safe).length<=12000?safe:null;
}
function fromWire(value,compat){
 if(typeof value!=='string')return bounded(compat);
 if(value.length>12000)return null;
 try{return bounded(JSON.parse(value));}catch{return null;}
}
// Realtime Database drops empty arrays. Pack only these small UI snapshots so
// an empty route queue, a reset set of formula links, etc. survive round-trip.
export function writeLessonScene(scene){
 const {state,reference,sheet,...identity}=scene;
 return {...identity,stateJson:JSON.stringify(state),
  reference:reference?{stateJson:JSON.stringify(reference.state)}:null,
  sheetJson:JSON.stringify(sheet)};
}
export function readLessonScene(raw,{epoch,page,turn=0}){
 if(!raw||raw.v!==1||raw.epoch!==epoch||raw.page!==page||raw.turn!==turn||!isToken(raw.id)||
   !isToken(raw.client)||!isToken(raw.member)||!modes.has(raw.kind)||
   !Number.isSafeInteger(raw.rev)||raw.rev<1)return null;
 return {v:1,epoch,page,turn,id:raw.id,client:raw.client,member:raw.member,kind:raw.kind,rev:raw.rev,
  state:fromWire(raw.stateJson,raw.state),reference:raw.reference?{state:fromWire(raw.reference.stateJson,raw.reference.state)}:null,
  sheet:fromWire(raw.sheetJson,raw.sheet),driver:isToken(raw.driver)?raw.driver:null};
}
export function changeLessonScene(raw,scope,change){
 const old=readLessonScene(raw,scope);
 if(change.type==='close'&&(!old||old.id!==change.id))return;
 if(change.type==='state'&&(!old||old.id!==change.id))return;
 if(change.type==='state'&&(old.kind==='sheet'||old.kind==='race'&&old.driver!==scope.client&&!change.takeover))return;
 if(change.type==='state'&&old.kind==='race'){
  const reset=change.restart===true&&change.state?.mode==='ready';
  if(JSON.stringify(old.state?.route)!==JSON.stringify(change.state?.route)&&!reset)return;
  if(Number.isInteger(old.state?.station)&&change.state?.station<old.state.station&&!reset)return;
 }
 if(change.type==='reference'&&(!old&&!change.value||old&&old.id!==change.id&&(old.kind!=='sheet'||old.reference||!change.value)))return;
 const base=old??{id:change.id,kind:'sheet',state:null,reference:null,sheet:null};
 let next={...base,v:1,epoch:scope.epoch,page:scope.page,turn:scope.turn??0,client:scope.client,member:scope.member,
  rev:(Number.isSafeInteger(raw?.rev)&&raw.rev>=0?raw.rev:0)+1};
 if(change.type==='open'||change.type==='close')next={...next,id:change.id,
  kind:change.type==='close'?'sheet':change.kind,state:bounded(change.state),reference:null,
  driver:change.type==='open'&&change.kind==='race'?scope.client:null};
 else if(change.type==='state'){
  next.state=bounded(change.state);
  if(old.kind==='race'&&change.takeover)next.driver=scope.client;
 }
 else if(change.type==='reference'){
  next.reference=change.value?{state:bounded(change.value.state)}:null;
  if(!old||old.kind==='sheet'&&change.value)next.id=change.id;
 }
 else if(change.type==='sheet')next.sheet={...(next.sheet??{}),...(bounded(change.value)??{})};
 else return;
 return readLessonScene(next,scope)??undefined;
}

// An acknowledgement is visual only, valid for one open scene/worksheet
// revision, and short-lived. It carries no answers or scoring data.
export function readCelebrationEvent(raw,{epoch,page,turn,scene},now){
 if(!raw||raw.epoch!==epoch||raw.page!==page||raw.turn!==turn||raw.scene!==scene||
   !isToken(raw.id)||!isToken(raw.client)||!isToken(raw.member)||!Number.isFinite(raw.at))return null;
 const age=now-raw.at;
 if(!Number.isFinite(age)||age < -1000||age > 2500)return null;
 return {id:raw.id,client:raw.client,member:raw.member};
}
