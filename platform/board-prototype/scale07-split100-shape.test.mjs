import test from 'node:test';
import assert from 'node:assert/strict';
import {PROFILE,ROSTER,bindRoster,splitShape} from './scale07-split40-contract.mjs';
import {buildSplit40Map} from './scale07-split40-map.mjs';
import {projectOwnershipReadback} from './scale07-split40-preparation.mjs';
import {createSplit40LaunchBuilder} from './scale07-split40-launch.mjs';
import {createFixture} from '../scripts/scale07-two-instance-offline.mjs';
const id=n=>n.toString(16).padStart(32,'0');
function census(size){return splitShape(size).roster.map(r=>({index:r.index,workspace:id(r.side==='north'?1:2),board:'lesson-'+id(100+r.index),members:r.members.map(m=>({...m,subject:id(500+m.slot),membership:id(1000+m.slot)}))}));}
test('only two closed profiles; 100 is not claimed by the 40 default',()=>{
 assert.equal(splitShape().profile,PROFILE);assert.equal(splitShape().roster,ROSTER);
 for(const n of [0,99,101,500,1000,'100',null])assert.throws(()=>splitShape(n));
 assert.throws(()=>bindRoster(census(100)),/ROOM_COUNT/);assert.throws(()=>bindRoster(census(40),100),/ROOM_COUNT/);
 for(const [size,north,south] of [[40,5,5],[100,13,12]]){
  const shape=splitShape(size),rows=census(size),bound=bindRoster(rows,size),a=buildSplit40Map(rows,'a',size),b=buildSplit40Map(rows,'b',size);
  assert.deepEqual(bound.assignment,{a:{rooms:north,participants:north*4,browser:4,protocol:north*4-4},b:{rooms:south,participants:south*4,browser:4,protocol:south*4-4}});
  assert.deepEqual(bound.rooms.filter(r=>r.kind==='browser').map(r=>[r.index,r.owner]),[[0,'a'],[north,'b']]);
  assert.equal(a.revision,b.revision);assert.ok(Object.keys(a.settings).every(k=>k.startsWith(shape.section+':')));
  const dbRows=a.assignments.map(r=>({...r,generation:'1',state:'active',target_owner:null,transfer_id:null,cutover_head:null}));
  assert.equal(projectOwnershipReadback(rows,dbRows,size).length,north+south);
  const builder=createSplit40LaunchBuilder({fixture:createFixture(),privateRoot:'/tmp/synthetic-split',dotnet:'/tmp/synthetic-split/sdk/dotnet',dll:'/tmp/synthetic-split/app/Platform.Api.dll'},size);
  for(const role of ['setup','a','b']){
   const {env}=builder({role,poolMax:role==='setup'?4:16,testAdmission:false,...(role==='setup'?{}:{roster:rows,ownershipReadback:dbRows})}).privateSpawnArguments()[2];
   assert.equal(env.StudentSessions__RateLimitPermitLimit,size===100?'100':'5');
   assert.equal(env.StudentSessions__RateLimitWindowSeconds,'60');
   assert.equal(env.ASPNETCORE_ENVIRONMENT,'IntegrationTests');assert.equal(env.BoardSignalR__HostedEnabled,'false');
   assert.ok(!Object.keys(env).some(k=>k.startsWith('BoardSignalR__Split'+(size===40?100:40)+'RoomRouting')||k.includes('Scale1000')&&env[k]==='true'));
   assert.equal(env[shape.section.replaceAll(':','__')+'__LocalOwner'],role==='setup'?undefined:role);
  }
  const bad=census(size);bad.at(-1).members[0].subject=bad[0].members[0].subject;assert.throws(()=>bindRoster(bad,size),/IDENTITY/);
 }
});
