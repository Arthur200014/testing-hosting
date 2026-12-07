const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TasReadClient, TasApiError, TasContractError } = require(process.env.TAS_CLIENT_BUILD + '/teacher-read.generated.js');
const id = '00000000-0000-0000-0000-000000000001';
test('exact routes and auth, additive fields, no redirects and no cache',async()=>{
  let url, init;
  const client = new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(u,i)=>{url=u;init=i;return Response.json([{id,code:'MATH',displayName:'Math',extra:true}]);}});
  assert.equal((await client.listPrograms())[0].id,id);
  assert.equal(url.href,'https://test.invalid/api/v1/teacher/programs');
  assert.equal(init.headers.Authorization,'Bearer synthetic');
  assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');
});
test('incompatible payload, missing field, nullable mismatch, status and missing token',async()=>{
  let payload = [{id,code:'MATH',displayName:null}];
  let status = 200, token='synthetic', calls=0;
  const client = new TasReadClient({origin:'https://test.invalid',getToken:()=>token,fetch:async()=>{calls++;return Response.json(payload,{status});}});
  await assert.rejects(client.listPrograms(),TasContractError);
  payload=[{id,code:'MATH'}];await assert.rejects(client.listPrograms(),TasContractError);
  status=403;await assert.rejects(client.listPrograms(),e=>e instanceof TasApiError && e.status===403);
  token=null;const before=calls;await assert.rejects(client.listPrograms(),e=>e instanceof TasApiError && e.status===401);assert.equal(calls,before);
  assert.throws(()=>client.getStudent('../evil'),TasContractError);
  assert.throws(()=>new TasReadClient({origin:'https://test.invalid/path',getToken:()=>null}));
});

test('profile and settings object reads preserve nulls and reject incompatible responses',async()=>{
  const profile={email:'teacher@example.invalid',workspace:'synthetic',role:'owner',displayName:null};
  const settings={lessonReminders:false,overdueInvoiceReminders:true,paymentRecipient:null,paymentBank:null,paymentUrl:null};
  let payload=profile; const calls=[];
  const client=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,init)=>{calls.push([url.pathname,init.method]);return Response.json(payload);}});
  assert.deepEqual(await client.getProfile(),profile);
  payload={...settings,paymentRecipient:'Synthetic recipient',paymentBank:'Synthetic bank',paymentUrl:'https://payment.example.invalid/'};
  assert.deepEqual(await client.getProfileSettings(),payload);
  payload=settings;assert.deepEqual(await client.getProfileSettings(),settings);
  payload={...settings,lessonReminders:'false'};await assert.rejects(client.getProfileSettings(),TasContractError);
  payload={email:profile.email,workspace:profile.workspace,role:profile.role};await assert.rejects(client.getProfile(),TasContractError);
  assert.deepEqual(calls,[['/api/v1/teacher/profile','GET'],['/api/v1/teacher/profile/settings','GET'],['/api/v1/teacher/profile/settings','GET'],['/api/v1/teacher/profile/settings','GET'],['/api/v1/teacher/profile','GET']]);
});
