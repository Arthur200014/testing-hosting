const {test}=require('node:test');
const assert=require('node:assert/strict');
const {TasWriteClient}=require(process.env.TAS_CLIENT_BUILD+'/teacher-write.generated.js');
const {TasApiError,TasContractError}=require(process.env.TAS_CLIENT_BUILD+'/teacher-read.generated.js');
const read=require('../tests/Platform.Api.IntegrationTests/Contracts/teacher-read.openapi.json');
const doc=require('../tests/Platform.Api.IntegrationTests/Contracts/teacher-write.openapi.json');
const schemas={...read.components.schemas,...doc.components.schemas};
const id='00000000-0000-0000-0000-000000000001';
function sample(s){
 if(s.$ref)return sample(schemas[s.$ref.split('/').pop()]);
 if(s.anyOf)return sample(s.anyOf[0]);
 if(s.const!==undefined)return s.const;
 if(s.enum)return s.enum[0];
 if(s.type==='object')return Object.fromEntries(Object.entries(s.properties).map(([k,v])=>[k,sample(v)]));
 if(s.type==='array')return [sample(s.items)];
 if(s.type==='string')return s.format==='uuid'?id:s.format==='date-time'?'2026-01-01T10:00:00Z':s.format==='date'?'2026-01-01':'synthetic';
 if(s.type==='integer')return 1;
 if(s.type==='number')return 12.34;
 if(s.type==='boolean')return false;
 if(s.type==='null')return null;
 throw Error('Unsupported fixture schema');
}
test('every authenticated JSON write method selects exact path, verb, request and success status',async()=>{
 let observed,reply;
 const c=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,init)=>{observed={url,init};return reply;}});
 for(const [template,methods] of Object.entries(doc.paths))for(const [method,op] of Object.entries(methods)){
  const parameters=op.parameters??[],pathValues=parameters.map(p=>sample(p.schema));
  const path=parameters.reduce((s,p,i)=>s.replace('{'+p.name+'}',encodeURIComponent(pathValues[i])),template);
  const req=op.requestBody?.content?.['application/json']?.schema,body=req?sample(req):undefined;
  for(const [status,response] of Object.entries(op.responses).filter(([n])=>/^2\d\d$/.test(n))){
   const schema=response.content?.['application/json']?.schema,expected=schema?sample(schema):null;
   reply=schema?Response.json(expected,{status:Number(status)}):new Response(null,{status:Number(status)});
   const result=await c[op.operationId](...pathValues,...(req?[body]:[]));
   assert.deepEqual(result,{status:Number(status),body:expected},op.operationId);
   assert.equal(observed.url.pathname,path);assert.equal(observed.init.method,method.toUpperCase());
   assert.equal(observed.init.headers.Authorization,'Bearer synthetic');assert.equal(observed.init.credentials,'omit');
   assert.equal(observed.init.redirect,'error');assert.equal(observed.init.cache,'no-store');
   assert.deepEqual(observed.init.body===undefined?undefined:JSON.parse(observed.init.body),body);
  }
 }
});
test('request IDs are caller-owned, errors are status-only and there is no implicit retry',async()=>{
 let calls=0,token='synthetic',status=409,last;
 const body={requestId:id,programId:id,title:'Task',prompt:'Calculate 2+2'};
 const c=new TasWriteClient({origin:'https://test.invalid',getToken:()=>token,fetch:async(url,init)=>{calls++;last=init;return status===201?Response.json({id,programId:id,title:'Task',prompt:'Calculate 2+2',createdAt:'2026-01-01T10:00:00Z'},{status}):new Response('not json',{status});}});
 await assert.rejects(c.createNativeTask(body),e=>e instanceof TasApiError&&e.status===409);assert.equal(calls,1);
 status=201;assert.equal((await c.createNativeTask(body)).status,201);assert.equal(calls,2);assert.equal(JSON.parse(last.body).requestId,id);
 await assert.rejects(c.createNativeTask({...body,requestId:'invalid'}),TasContractError);
 await assert.rejects(c.createNativeTask({...body,unexpected:'do not send'}),TasContractError);
 assert.throws(()=>c.updateClassPrice('other',id,{expectedRevision:1}),TasContractError);
 assert.throws(()=>c.archiveStudent('invalid'),TasContractError);assert.equal(calls,2);
 token=null;await assert.rejects(c.createNativeTask(body),e=>e instanceof TasApiError&&e.status===401);assert.equal(calls,2);
});
test('write client distinguishes 204, malformed successful responses, unexpected success and nullable decimal fields',async()=>{
 let response=Response.json({id,amount:12.34,receivedOn:'2026-01-01',note:null,recordedAt:'2026-01-01T10:00:00Z'},{status:201});
 const c=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async()=>response});
 const input={requestId:id,amount:12.34,receivedOn:'2026-01-01'};
 assert.equal((await c.recordTuitionPayment(id,input)).body.amount,12.34);
 response=Response.json({id,amount:'12.34'},{status:201});await assert.rejects(c.recordTuitionPayment(id,input),TasContractError);
 response=new Response(null,{status:204});assert.deepEqual(await c.logoutTeacher(),{status:204,body:null});
 response=Response.json({},{status:202});await assert.rejects(c.logoutTeacher(),TasContractError);
});
