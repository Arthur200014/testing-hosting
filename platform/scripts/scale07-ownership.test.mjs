import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {claimOfflineProject,verifyOwned} from './scale07-ownership.mjs';
const project='tas-scale07-'+'1'.repeat(24),label='com.docker.compose.';
const tokenLabel='tas.scale07.receipt';
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'scale07-ledger-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const resources=new Map(),calls=[];let serial=0;
  const lookup=r=>r.type==='volume'?r.name:r.id;
  function identity(r,a){try{verifyOwned(project,r.type,a,r);return (r.type==='container'?a.Config.Labels:a.Labels)[tokenLabel]===r.token;}catch{return false;}}
  const backend={kind:'offline-ownership-simulation',
    async list({type,mode}){calls.push(['list',type,mode]);return [...resources].filter(([,v])=>v.type===type&&(mode==='name'?v.actual.Name.includes(project):(v.actual.Config?.Labels??v.actual.Labels)?.[label+'project']===project)).map(([k])=>k);},
    async create(s){calls.push(['create',s.service??s.type]);assert.ok(![...resources.values()].some(x=>x.actual.Name.replace(/^\//,'')===s.name));
      const id=(++serial).toString(16).padStart(64,'0'),labels={[label+'project']:project,[tokenLabel]:s.token};let a,r;
      if(s.type==='container'){a={Id:id,Name:'/'+s.name,Config:{Labels:{...labels,[label+'service']:s.service,[label+'oneoff']:'False'}},State:{Running:false}};r={id};}
      else if(s.type==='network'){a={Id:id,Name:s.name,Labels:{...labels,[label+'network']:'default'},dependents:[]};r={id};}
      else{a={Name:s.name,CreatedAt:'2026-12-11T00:00:00Z',Labels:{...labels,[label+'volume']:'postgres-data'},Driver:'local',Options:{},dependents:[]};r={name:s.name,createdAt:a.CreatedAt};}
      resources.set(s.type==='volume'?s.name:id,{type:s.type,actual:a});return {...r,created:true,token:s.token};},
    async inspect(r){calls.push(['inspect',r.service??r.type]);return structuredClone(resources.get(lookup(r))?.actual??null);},
    async removeIfOwned(r){calls.push(['remove',r.service??r.type]);const a=resources.get(lookup(r))?.actual;if(!a||!identity(r,a)|| (r.type==='container'?a.State?.Running!==false:!Array.isArray(a.dependents)||a.dependents.length!==0))return false;resources.delete(lookup(r));return true;}
  };
  const claim=()=>claimOfflineProject(project,root,backend);
  return {root,resources,calls,backend,claim};
}
const removals=f=>f.calls.filter(x=>x[0]==='remove').map(x=>x[1]);
test('exclusive durable one-shot claim, six census checks and no reuse after release',async t=>{
  const f=fixture(t),results=await Promise.allSettled([f.claim(),f.claim()]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.find(x=>x.status==='rejected').reason.message,'PROJECT_ALREADY_CLAIMED');
  const r=results.find(x=>x.status==='fulfilled').value;assert.equal(f.calls.length,6);assert.equal((await r.cleanup()).status,'PASS');await assert.rejects(f.claim(),/PROJECT_ALREADY_CLAIMED/);
});
test('collision on name or label and unproven inventory block all mutations',async t=>{
  for(const mode of ['name','label','unknown']){const f=fixture(t);const list=f.backend.list;f.backend.list=async p=>mode==='unknown'?null:p.mode===mode?['foreign']:list(p);await assert.rejects(f.claim(),/CLAIM_BLOCKED/);assert.deepEqual(removals(f),[]);assert.ok(!f.calls.some(x=>x[0]==='create'));}
});
test('intents precede creation, receipts precede verification, reverse cleanup and idempotence',async t=>{
  const f=fixture(t),file=()=>join(f.root,readdirSync(f.root)[0]),read=()=>readFileSync(file(),'utf8').trim().split('\n').map(JSON.parse);
  const create=f.backend.create;f.backend.create=async s=>{assert.equal(read().at(-1).event,'INTENT');return create(s);};
  const r=await f.claim();assert.equal(r.runtimeAdmission,'BLOCKED');for(const s of ['network','volume','db','migrate','api_a','api_b'])assert.equal((await r.create(s)).status,'REGISTERED');
  assert.equal((await r.cleanup()).status,'PASS');assert.deepEqual(removals(f),['api_b','api_a','migrate','db','network','volume']);assert.equal(f.resources.size,0);
  const before=f.calls.length;assert.equal((await r.cleanup()).status,'PASS');assert.equal(f.calls.length,before);await assert.rejects(r.create('db'),/CREATION_BLOCKED/);
  assert.equal(read().filter(x=>x.event==='RECEIPT').length,6);assert.equal(read().at(-1).event,'RELEASED');
});
test('partial creation with lost result never adopts ambiguous resource; cleans known ones only',async t=>{
  const f=fixture(t),r=await f.claim(),create=f.backend.create;assert.equal((await r.create('network')).status,'REGISTERED');
  f.backend.create=async s=>{await create(s);throw Error('PRIVATE_RAW_ERROR');};
  const result=await r.create('volume');assert.equal(result.status,'CREATION_UNPROVEN');assert.ok(!JSON.stringify(result).includes('PRIVATE'));await assert.rejects(r.create('db'),/CREATION_BLOCKED/);
  assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.deepEqual(removals(f),['network']);assert.equal(f.resources.size,1);
  assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.deepEqual(removals(f),['network']);
});
test('foreign or changed identity and unknown dependents are not removed',async t=>{
  for(const mutation of [a=>a.Labels[tokenLabel]='foreign',a=>a.CreatedAt='changed',a=>a.Labels[label+'project']='foreign',a=>a.dependents=['foreign'],a=>delete a.dependents]){
    const f=fixture(t),r=await f.claim();await r.create('volume');mutation([...f.resources.values()][0].actual);
    assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.deepEqual(removals(f),[]);assert.equal(f.resources.size,1);
  }
});
test('conditional deletion refuses replacement between inspection and deletion',async t=>{
  const f=fixture(t),r=await f.claim();await r.create('volume');const remove=f.backend.removeIfOwned;
  f.backend.removeIfOwned=async receipt=>{f.resources.get(receipt.name).actual.CreatedAt='replacement';return remove(receipt);};
  assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.equal(f.resources.size,1);
});
test('uncertain removal result can be reconciled by repeat cleanup; no double delete',async t=>{
  const f=fixture(t),r=await f.claim();await r.create('db');const remove=f.backend.removeIfOwned;
  f.backend.removeIfOwned=async receipt=>{assert.equal(await remove(receipt),true);throw Error('lost response');};
  assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.equal((await r.cleanup()).status,'PASS');assert.deepEqual(removals(f),['db']);
});
test('running container, failed inspect and additional foreign resource prevent clean PASS',async t=>{
  const f=fixture(t),r=await f.claim();await r.create('db');const own=[...f.resources.values()][0].actual;own.State.Running=true;
  assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.deepEqual(removals(f),[]);own.State.Running=false;
  const inspect=f.backend.inspect;f.backend.inspect=async()=>{throw Error('unknown');};assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.deepEqual(removals(f),[]);f.backend.inspect=inspect;
  f.resources.set('foreign',{type:'container',actual:{Name:project+'-foreign',Config:{Labels:{}}}});assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.deepEqual(removals(f),['db']);assert.equal(f.resources.size,1);
});
test('concurrent operations, duplicate slot and real adapter are refused',async t=>{
  const f=fixture(t);await assert.rejects(claimOfflineProject(project,f.root,{...f.backend,kind:'local-compose-readonly'}),/BACKEND_NOT_OFFLINE/);
  const r=await f.claim(),pending=r.create('network');await assert.rejects(r.cleanup(),/OPERATION_IN_PROGRESS/);await pending;await assert.rejects(r.create('network'),/SLOT_ALREADY_ATTEMPTED/);assert.equal((await r.cleanup()).status,'PASS');
});
test('collision after claim and non-creation replies never become receipts',async t=>{
  const f=fixture(t),r=await f.claim();await r.create('network');
  const foreign={type:'volume',actual:{Name:project+'_postgres-data',Labels:{[label+'project']:project},dependents:[]}};
  f.resources.set(foreign.actual.Name,foreign);
  assert.equal((await r.create('volume')).status,'CREATION_UNPROVEN');assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.deepEqual(removals(f),['network']);assert.equal(f.resources.get(foreign.actual.Name),foreign);
  const g=fixture(t),q=await g.claim(),create=g.backend.create;g.backend.create=async s=>({...await create(s),created:false});
  assert.equal((await q.create('db')).status,'CREATION_UNPROVEN');assert.equal((await q.cleanup()).status,'CLEANUP_UNPROVEN');assert.deepEqual(removals(g),[]);
});
test('changed container ID or network ID is not a deletion target',async t=>{
  for(const slot of ['db','network']){
    const f=fixture(t),r=await f.claim();await r.create(slot);[...f.resources.values()][0].actual.Id='f'.repeat(64);
    assert.equal((await r.cleanup()).status,'CLEANUP_UNPROVEN');assert.deepEqual(removals(f),[]);assert.equal(f.resources.size,1);
  }
});
