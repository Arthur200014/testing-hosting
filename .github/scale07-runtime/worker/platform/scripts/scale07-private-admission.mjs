// Trusted *worker* side of the single private job. No socket path, Docker CLI,
// injected test backend, saved receipt, public mint or implicit fallback.
// The reviewed parent/child channel must hold the real OS lease throughout;
// no provisioner has been admitted yet. Data predicates cannot mint a lease.
import {request} from 'node:http';
import {bindWorkerSelfView} from './scale07-worker-self.mjs';
import {isDeepStrictEqual as same} from 'node:util';
import {createFixture,verifyBuildSourcePins,verifyFixture,verifyOwnerTopology} from './scale07-two-instance-offline.mjs';
import {verifyResolved,verifyOwned,parseDbSettings,readDatabase} from './scale07-compose-adapter.mjs';
import {PrivateDbLease} from './scale07-db-engine.mjs';
import {postgresImage} from './scale07-db-only.mjs';
import {observeOrdinary} from './scale07-runtime-evidence.mjs';
import {health,endpoints,bindSetup,collect} from './scale07-endpoint-policy.mjs';
import {createTwoRoomSeed,preparePrivateTwoRoomInputs} from '../board-prototype/scale07-two-room-inputs.mjs';
import {runTwoRoomBrowserDriver} from '../board-prototype/scale07-two-room-driver.mjs';

const channels=new WeakMap(), grants=new WeakMap(), workers=new WeakMap();
const need=(ok,code='PRIVATE_PHASE_UNPROVEN')=>{if(!ok)throw Error(code);};
const checkId=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const phases=Object.freeze(['migration','start-a','start-b','journal-setup','ordinary','stop']);
const allocations=Object.freeze([49,49,76,88,88,88]);
const observedOnly={runtimeAdmission:'BLOCKED',productAcceptance:'NOT_RUN'};
function freeze(value){
  if(value&&typeof value==='object'&&!Object.isFrozen(value)){
    for(const child of Object.values(value))freeze(child);
    Object.freeze(value);
  }
  return value;
}
function plan(root){
  need(same(verifyBuildSourcePins(root),{status:'MATCHED',pins:12}),'BUILD_SOURCE');
  const fixture=freeze(createFixture()),verified=verifyFixture(fixture),seed=createTwoRoomSeed(fixture);
  need(same(verified.phases.map(p=>p.phase),phases)
    &&same(verified.phases.map(p=>p.allocated),allocations)
    &&verified.phases.every(p=>p.ordinary===97&&p.remaining===97-p.allocated)
    &&seed.project===fixture.compose.name&&seed.mapRevision===verified.topology.mapRevision);
  for(const room of seed.rooms)for(const role of ['teacher','student']){
    const e=endpoints(seed,room.owner,role);
    need(e.origin===room.origin&&e.site==='http://127.0.0.1:8768');
  }
  return {fixture,seed};
}
// Source/config projections only; never return generated credentials, routing
// IDs or a capability. This is not a request to start a second CI operation.
export function checkBuildPlan(root){
  plan(root);
  return freeze({status:'PLANNED_ONLY',pins:12,allocated:allocations,ordinary:97,margin:20,
    servicesStarted:0,...observedOnly});
}

export async function assertPrivateWorker(fixture,seed,privateRuntime){
  const w=workers.get(privateRuntime);
  need(w&&w.seed===seed&&w.fixture===fixture,'ATTESTED_JOB_CHANNEL_REQUIRED');
  await w.check();
  return true;
}

export async function consumePrivateBrowserGrant(seed,grant){
  const backend=grants.get(grant);
  grants.delete(grant);
  need(backend&&backend.seed===seed,'PRIVATE_GRANT_UNPROVEN');
  await backend.assertOwnedScope();
  return backend;
}

// The only callers are health() and bindSetup's closed 20-operation queue.
// Numeric private loopback, no ambient proxy/redirect, DNS, HTTP agent reuse,
// logging or server-chosen URLs. A lost response consumes the transition.
async function send(q,plain=false){
  const port=['http://127.0.0.1:18081','http://127.0.0.1:18082'].indexOf(q.origin)+18081;
  need(port>=18081&&['GET','POST','PUT'].includes(q.method)
    &&/^\/(?:api\/v1\/|health\/)[a-z0-9/-]+$/.test(q.path)&&!q.path.includes('//'));
  const payload=q.body===undefined?Buffer.alloc(0):Buffer.from(JSON.stringify(q.body));
  need(payload.length<=8192);
  const headers={'Content-Length':String(payload.length),Connection:'close','Accept-Encoding':'identity'};
  if(payload.length)headers['Content-Type']='application/json';
  if(q.token!==undefined){
    need(typeof q.token==='string'&&q.token.length<=8192&&/^[\w.-]+$/.test(q.token));
    headers.Authorization='Bearer '+q.token;
  }
  const opts={hostname:'127.0.0.1',port,family:4,agent:false,path:q.path,method:q.method,
    headers,signal:AbortSignal.timeout(5000),maxHeaderSize:16384};
  const res=await new Promise((resolve,reject)=>{
    const req=request(opts,resolve);
    req.once('error',reject);
    req.once('upgrade',(_,s)=>{s.destroy();reject(Error('UNEXPECTED_UPGRADE'));});
    req.end(payload);
  });
  const chunks=[];let size=0;
  try{
    need(res.socket.remoteAddress===opts.hostname&&res.socket.remotePort===port
      &&[200,201,204].includes(res.statusCode)&&!res.headers['content-encoding']);
    for await(const part of res){
      size+=part.byteLength;need(size<=262144);chunks.push(part);
    }
    need(res.complete&&!res.aborted&&res.rawTrailers.length===0);
    const text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
    if(res.statusCode===204)need(!text);
    else if(!plain)need(/^application\/json(?:;\s*charset=utf-8)?$/i.test(res.headers['content-type']));
    return {status:res.statusCode,url:q.origin+q.path,redirected:false,
      body:plain?text:res.statusCode===204?null:JSON.parse(text)};
  }finally{res.destroy();}
}
function settings(o,max){
  need(o.capacity===100&&o.superuserReserved===3&&o.reserved===0&&o.safetyMargin===20
       &&o.phaseBound==='NOT_PROVEN'&&Number.isSafeInteger(o.otherClientBackends)
       &&o.otherClientBackends>=0&&o.otherClientBackends<=max,'DATABASE_RESERVE');
}
function verifiedReceipt(project,r){
  need(r.project===project&&r.type==='container'&&r.service==='db'&&checkId(r.id)&&checkId(r.token));
}

// Called exactly once by the authenticated in-process job adapter; it has
// no public constructor in this revision. A cross-process worker receives
// neither an Engine FD nor a Docker host. Only fixed RPCs on the private
// parent channel can implement dbLease(), inspectDb(), settings() and execute().
export async function openPrivateWorker(capability){
  const guard=channels.get(capability);
  channels.delete(capability);
  need(guard,'ATTESTED_JOB_CHANNEL_REQUIRED');
  const view=bindWorkerSelfView();
  need(guard.root===view.root&&await view.verifyParent(),'WORKER_PARENT_UNPROVEN');
  const {fixture,seed}=plan(view.root),project=seed.project;
  need(await guard.bindProject(project)===true,'PROJECT_UNBOUND');
  const {openServices}=await import('./scale07-worker-services.mjs');
  let off=false,failed=false,busy=false,next=0,services,db;
  async function check(){
    need(!off&&!failed&&busy);
    need(await view.verifyParent()&&await guard.assertOwnedScope(project)===true&&
      await view.verifyParent()&&!off&&!failed&&busy);
  }
  need(!workers.has(guard.privateRuntime),'WORKER_REUSED');
  workers.set(guard.privateRuntime,{seed,fixture,check});
  async function within(fn){await check();const result=await fn();need(result!==false);await check();return result;}
  async function before(index){
    const role=['api_a','api_b'][index];
    // Independent continuous process/slot enforcement is mandatory. SQL can
    // disprove the ceiling; a low count never establishes it.
    const expected=allocations[index+1];
    await within(()=>guard.requireBound(phases[index+1],expected));
    const o=await within(()=>readDatabase(project,db,async(p,id)=>{
      need(p===project&&id===db.id);
      const c=await guard.inspectDb();
      need(c.Image===postgresImage&&c.Config.Image==='postgres:17-alpine'
        &&c.Config.Labels['tas.scale07.receipt']===db.token);
      return c;
    },async(p,id)=>{
      need(p===project&&id===db.id);
      return guard.settings();
    }));
    need(o.source==='PSQL_OBSERVATION');
    settings(o,index===0?1:28);
    await within(()=>guard.requireBound(phases[index+1],expected));
    return {role,allocated:expected,observedOtherClients:o.otherClientBackends};
  }
  async function ready(index){
    const origin=seed.rooms[index].origin;
    const rows=[];
    for(const path of ['/health/migrations','/health/ready']){
      rows.push(await within(()=>send({method:'GET',origin,path},true)));
    }
    health(index,rows);
    return {checks:2};
  }
  async function ordinary(){
    await within(()=>guard.requireBound('ordinary',88));
    const {receipts,ips,images}=await within(()=>guard.inventory());
    need(same(db,receipts.db)&&images.db===postgresImage
       &&/^sha256:[a-f0-9]{64}$/.test(images.runtime)&&images.runtime!==images.db);
    const snap=await within(()=>observeOrdinary(fixture,receipts,{
      verifyOwned,parseDbSettings,execute:(verb,q)=>within(async()=>{
        const s=await guard.execute(verb,q);
        if(verb==='inspect'){
          const [view]=JSON.parse(s);
          const rec=Object.values(receipts).find(x=>x.type===q.type&&(x.id??x.name)===q.resource);
          need(q.project===project&&rec&&checkId(rec.token));
          const labels=rec.type==='container'?view.Config.Labels:view.Labels;
          need(labels['tas.scale07.receipt']===rec.token);
          if(q.type==='container')need(view.Image===(rec.service==='db'?images.db:images.runtime));
        }
        return s;
      })
    }));
    need(snap.status==='ORDINARY_SNAPSHOT_MATCH'&&same(snap.owners,{a:1,b:1})&&
      snap.continuousExclusivity==='NOT_PROVEN'&&snap.phaseBounds==='NOT_PROVEN'&&
      snap.runtimeAdmission==='BLOCKED'&&snap.productAcceptance==='NOT_RUN');
    settings(snap.database,67);
    // Previous psql and active TCP probe are serialized by the supervisor,
    // never used together. No additional observer, SQL result or IP logged.
    need(await within(()=>services.tcpBinding(ips))===true,'DB_OWNER_UNVERIFIED');
    const current=await within(()=>guard.inventory());
    need(same(receipts,current.receipts)&&same(ips,current.ips)&&same(images,current.images));
    return {owners:snap.owners,observedOtherClients:snap.database.otherClientBackends};
  }
  async function rooms(){
    const setup=bindSetup(seed,q=>within(()=>send(q)));
    const grant=Object.freeze({});
    grants.set(grant,Object.freeze({seed,assertOwnedScope:check,request:setup.request,
      journal:Object.freeze({seed,read:(scope,after,limit)=>within(()=>services.read(scope,after,limit))}),
      newPage:spec=>within(()=>services.newPage(spec))}));
    try{
      const inputs=await preparePrivateTwoRoomInputs(seed,grant);
      need(inputs.status==='PRIVATE_INPUTS_READY'&&inputs.runtimeAdmission==='BLOCKED'
        &&inputs.productAcceptance==='NOT_RUN'&&setup.completed()===20);
      for(const room of inputs.rooms)for(const m of room.members)await within(()=>services.navigate(m.page));
      return within(()=>collect(seed,inputs,setup,runTwoRoomBrowserDriver));
    }finally{grants.delete(grant);}
  }
  const ops={
    async preflight(){
      const resolved=await within(()=>guard.resolveCompose(fixture.compose));
      need(verifyResolved(fixture,resolved,guard.root)
        &&verifyOwnerTopology(fixture,resolved.services).mapRevision===seed.mapRevision);
      services=await within(()=>openServices({fixture,seed,assertOwnedScope:check,privateRuntime:guard.privateRuntime}));
      return {pins:12,allocated:allocations};
    },
    async dbOnly(){
      const lease=await within(()=>guard.dbLease());
      const observed=await within(()=>PrivateDbLease.observe(fixture,lease));
      settings(observed,1);
      need(observed.stage==='before-migration'&&observed.ordinarySlots===97
        &&observed.declaredWithMargin===49&&observed.declaredRemaining===48
        &&observed.source==='DB_INPUT_CONSISTENCY_ONLY'&&observed.runtimeAdmission==='BLOCKED'
        &&observed.continuousExclusivity==='NOT_PROVEN');
      db=freeze(structuredClone(await within(()=>guard.dbReceipt())));
      verifiedReceipt(project,db);
      await within(()=>guard.requireBound('migration',49));
      return {observedOtherClients:observed.otherClientBackends};
    },
    async bootstrap(){await within(()=>services.bootstrap());},
    beforeA:()=>before(0),healthA:()=>ready(0),beforeB:()=>before(1),healthB:()=>ready(1),
    async journal(){
      await within(()=>guard.requireBound('journal-setup',88));
      await within(()=>services.openJournal());
    },
    ordinary,
    async site(){await within(()=>services.openSite());},
    rooms
  };
  const names=Object.keys(ops);
  async function step(name){
    if(off||failed||busy||next>=names.length||names[next]!==name){
      failed=true;throw Error('WORKER_SEQUENCE');
    }
    busy=true;next++;
    try{
      const evidence=await within(ops[name]);
      return freeze({op:name,...evidence,...observedOnly});
    }catch{failed=true;throw Error('WORKER_PHASE_UNPROVEN');}
    finally{busy=false;}
  }
  async function close(){
    // Always separately attempt scoped teardown, even with a rejected phase.
    // No continuation or re-use of a stale grant is possible after this.
    if(off||busy){failed=true;throw Error('WORKER_SEQUENCE');}
    off=true;workers.delete(guard.privateRuntime);
    try{
      try{if(services)need(await services.close()!==false);}
      finally{need(await guard.closeObserver()!==false);}
      return freeze({op:'closed',...observedOnly});
    }catch{throw Error('WORKER_CLOSE_UNPROVEN');}
  }
  return Object.freeze({step,close});
}

// Direct entry of the *staged* role only. The externally pinned, one-shot
// owner must continue to attest this endpoint; the local checks below do
// not establish sole use. No import, argument, environment or saved file
// exposes a registrar. The daemon is not admitted when the editor is built.
async function main(){
  const view=bindWorkerSelfView();
  need(await view.verifyParent());
  const {buildEditorInventory}=await import('./scale07-worker-services.mjs');
  const {openVerifiedJobChannel}=await import('./scale07-lease-channel.mjs');
  let editor=await buildEditorInventory(),pair=null,worker=null,retired=false;
  const digest='533cdb6423a5416859b777f11856276de66411f10701f828981d02b00442c8cc';
  need(editor.digest===digest&&editor.assets.size===363&&
    [...editor.assets.values()].reduce((sum,b)=>sum+b.length,0)===21829744&&await view.verifyParent());
  async function takeEditor(){
    need(editor!==null&&editor.digest===digest&&await view.verifyParent());
    const held=editor;
    editor=null;
    // The consumer verifies every byte before and after the private copy.
    return held;
  }
  async function assertBrowser({site,browser}){
    need(editor===null&&!retired&&await view.verifyParent());
    if(pair===null)pair=Object.freeze({site,browser});
    need(site===pair.site&&browser===pair.browser&&site.listening&&browser.isConnected()&&
      browser.browserType().name()==='chromium'&&browser.version()==='141.0.7390.37'&&
      same(site.address(),{address:'127.0.0.1',family:'IPv4',port:8768}));
    // The channel additionally requires the inner owner's independent PID,
    // process and socket check. Nothing returned here authorizes a listener.
    return true;
  }
  const link=await openVerifiedJobChannel({...view,takeEditor,assertBrowser});
  need(await view.verifyParent());
  const key=Object.freeze({});
  channels.set(key,link.guard);
  async function close(){
    need(worker&&!retired);
    retired=true;
    return worker.close();
  }
  try{
    worker=await openPrivateWorker(key);
    await link.serve(Object.freeze({step:worker.step,close}));
    need(retired);
  }finally{
    channels.delete(key);
    if(worker&&!retired)await close();
  }
}
// Do not block evaluation of this module: the service reimports the private
// worker predicate and the one-use grant during later operations.
if(import.meta.main)void main().catch(()=>process.exit(78));
