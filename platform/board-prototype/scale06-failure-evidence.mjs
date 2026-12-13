// Test-only, synchronous observation ledger. No network, secrets or payloads.
const ID=/^[0-9a-f]{32}$/;
const safeId=value=>typeof value==='string'&&ID.test(value)?value:null;
const integer=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const number=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
const choose=(value,allowed)=>allowed.includes(value)?value:'unknown';
const phases=['setup','create 250 distinct four-person rooms and both rosters','authenticate remaining pupils except final seat in each room','same-workspace and cross-workspace permit isolation','single targeted reproduction of original first mixed round','mixed active and idle rooms with simultaneous real drawing','leave, writes while absent, reconnect and exact durable catch-up','orderly participant exit and bounded socket cleanup'];
function phaseLabel(value){
  if(phases.includes(value))return value;
  if(typeof value==='string'&&/^\d{1,4} unique authenticated identities and \d{1,3} distinct four-person rooms$/.test(value))return 'identity-and-room-setup';
  if(typeof value==='string'&&/^join \d{1,4} real protocol clients and \d{1,3} Chromium editors$/.test(value))return 'initial-join';
  return 'unknown';
}
export function apiRoute(path){
  if(typeof path!=='string')return 'unknown';
  if(/^(student|teacher)\/board-prototype\/lessons\/[0-9a-f-]{36}\/permit$/i.test(path))return path.startsWith('student/')?'student-permit':'teacher-permit';
  return choose(path,['teacher-sessions','student-sessions','teacher/programs','teacher/students','teacher/groups','teacher/lessons']);
}
function scope(context={}){
  return {phase:phaseLabel(context.phase),room:integer(context.room),member:integer(context.member),after:integer(context.after)};
}
function header(headers,name){
  return typeof headers?.get==='function'?headers.get(name):headers?.[name];
}
function httpStatus(value){return Number.isInteger(value)&&value>=100&&value<=599?value:null;}
function errorKind(error){return error?.name==='AbortError'?'cancelled':error?.name==='TimeoutError'?'timeout':'other';}
export function createFailureEvidence({limit=256,now=Date.now}={}){
  if(!Number.isSafeInteger(limit)||limit<1||limit>4096)throw Error('Invalid diagnostic record limit');
  const bucket=()=>({observed:0,records:[],missingRequestId:0,missingTraceId:0,noHttpStatus:0,unknownStage:0});
  const http=bucket(),operations=bucket(),replay=bucket();
  function append(target,row){
    target.observed++;
    if(target.records.length<limit)target.records.push(row);
  }
  function recordHttp({context,source,route,stage,status,headers,kind}){
    const row={...scope(context),index:http.observed+1,at:integer(now()),source:choose(source,['protocol-http','browser-permit']),
      route:choose(route,['student-permit','teacher-permit','teacher-sessions','student-sessions','teacher/programs','teacher/students','teacher/groups','teacher/lessons']),
      stage:choose(stage,['fetch','response-status','response-body']),status:httpStatus(status),
      requestId:safeId(header(headers,'x-request-id')),traceId:safeId(header(headers,'x-tas-trace-id')),
      kind:choose(kind,['unexpected-status','cancelled','timeout','other'])};
    if(row.status===null)http.noHttpStatus++;
    else if(!row.requestId)http.missingRequestId++;
    if(row.status>=500&&!row.traceId)http.missingTraceId++;
    if(row.stage==='unknown'||row.route==='unknown')http.unknownStage++;
    append(http,row);
    return row;
  }
  function recordOperation(context,event){
    const row={...scope(context),index:operations.observed+1,at:integer(now()),operation:choose(event.operation,['renew','preview:wait','preview','preview:publish','submit','replay','checkpoint','file:get','file:put']),
      ok:false,stage:choose(event.stage,['identity','permit','transport','readiness','dispatch']),kind:choose(event.kind,['access-denied','cancelled','timeout','other']),
      elapsedMs:number(event.elapsedMs),generation:integer(event.generation),initialTtlMs:number(event.initialTtlMs),
      dispatchTtlMs:number(event.dispatchTtlMs),remainingTtlMs:number(event.remainingTtlMs),requestMs:number(event.requestMs),renewed:event.renewed===true};
    if(row.stage==='unknown')operations.unknownStage++;
    append(operations,row);
    if(row.operation==='replay'){if(row.stage==='unknown')replay.unknownStage++;append(replay,row);}
  }
  const report=target=>({limit,observed:target.observed,retained:target.records.length,omitted:target.observed-target.records.length,truncated:target.observed>target.records.length,
    unknownStage:target.unknownStage,records:target.records.map(row=>({...row}))});
  return {recordHttp,recordOperation,snapshot(){
    return {schema:1,http:{...report(http),missingRequestId:http.missingRequestId,missingTraceId:http.missingTraceId,noHttpStatus:http.noHttpStatus},
      operations:report(operations),replay:report(replay)};
  }};
}
// Observe each physical attempt at its source, before its rejection can be
// collapsed by an aggregate. Never store error.message, URL, body or headers.
export async function observeHttpRequest({evidence,context,route,expected,fetchResponse,consume}){
  let response;
  try{response=await fetchResponse();}
  catch(error){
    const kind=errorKind(error);
    evidence.recordHttp({context,source:'protocol-http',route,stage:'fetch',status:null,kind});
    const safe=Error(kind==='timeout'?'Isolated HTTP request timed out':'Isolated HTTP request failed');
    if(kind==='timeout')safe.name='TimeoutError';if(kind==='cancelled')safe.name='AbortError';
    throw safe;
  }
  if(!expected.includes(response.status)){
    const row=evidence.recordHttp({context,source:'protocol-http',route,stage:'response-status',status:response.status,headers:response.headers,kind:'unexpected-status'});
    try{await response.body?.cancel();}catch{} // original failure is already recorded
    const denied=[401,403,404].includes(response.status);
    throw Object.assign(Error(denied?'Isolated API access denied':'Unexpected isolated API status '+row.status+'; traceId='+(row.traceId??'unavailable')),
      {denied,status:response.status});
  }
  try{return await consume(response);}
  catch(error){
    const kind=errorKind(error);
    evidence.recordHttp({context,source:'protocol-http',route,stage:'response-body',status:response.status,headers:response.headers,kind});
    const safe=Error(kind==='timeout'?'Isolated HTTP response timed out':'Isolated HTTP response could not be consumed');
    if(kind==='timeout')safe.name='TimeoutError';if(kind==='cancelled')safe.name='AbortError';
    throw safe;
  }
}
