import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import test from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createFixture,verifyFixture,verifySourcePins} from './scale07-two-instance-offline.mjs';
import {checkLocalSequence} from './scale07-sequence.mjs';
import {commandSpec,verifyOwned,parseDbSettings,verifyResolvedNetwork,verifyResolved,diagnoseResolved,createLocalComposeAdapter,timeouts} from './scale07-compose-adapter.mjs';
const f=createFixture(),project=f.compose.name,id='a'.repeat(64),label='com.docker.compose.';
const receipt={project,type:'container',id,service:'db'};
const actual={Id:id,Name:'/'+project+'-db-1',Config:{Labels:{[label+'project']:project,[label+'service']:'db',[label+'oneoff']:'False'}},State:{Running:true}};
const db={database:'platform_tests',user:'platform_tests',capacity:100,superuserReserved:3,reserved:0,otherClientBackends:1};
function normalized(f,root){const c=structuredClone(f.compose);c.networks.default.name=c.name+'_default';c.networks.default.ipam={};c.volumes['postgres-data'].name=c.name+'_postgres-data';for(const [n,s] of Object.entries(c.services)){s.networks??={default:null};if(s.build)s.build.context=join(root,'platform');if(n==='db')s.volumes=[{type:'volume',source:'postgres-data',target:'/var/lib/postgresql/data'}];}return c;}
function rootFixture(t){const root=mkdtempSync(join(tmpdir(),'scale07-test-'));mkdirSync(join(root,'platform'));writeFileSync(join(root,'platform','Dockerfile'),'fixture');t.after(()=>rmSync(root,{recursive:true,force:true}));return root;}
test('closed argv allowlist, local socket and bounded commands',()=>{for(const kind of ['version','config','list','inspect','db']){const x=commandSpec(kind,{project,root:'/repo',file:'/tmp/compose.json',type:'container',resource:id});assert.deepEqual(x.args.slice(0,2),['--host','unix:///var/run/docker.sock']);assert.equal(x.timeout,timeouts[kind]);}for(const kind of ['up','run','stop','rm','prune','down'])assert.throws(()=>commandSpec(kind,{project,type:'container',resource:id}),/COMMAND_NOT_ALLOWED/);assert.throws(()=>commandSpec('inspect',{project,type:'container',resource:'--all'}),/RESOURCE_ID_INVALID/);});
test('exact container receipt rejects foreign, changed ID and oneoff',()=>{assert.equal(verifyOwned(project,'container',actual,receipt),true);for(const a of [{...actual,Id:'b'.repeat(64)},{...actual,Name:'/other'},{...actual,Config:{Labels:{...actual.Config.Labels,[label+'project']:'other'}}},{...actual,Config:{Labels:{...actual.Config.Labels,[label+'oneoff']:'True'}}}])assert.throws(()=>verifyOwned(project,'container',a,receipt));assert.throws(()=>verifyOwned(project,'container',actual,null));});
test('network and volume ownership checks exact receipts',()=>{const n={Id:id,Name:project+'_default',Labels:{[label+'project']:project,[label+'network']:'default'}};const nr={project,type:'network',id};assert.ok(verifyOwned(project,'network',n,nr));assert.throws(()=>verifyOwned(project,'network',{...n,Id:'b'.repeat(64)},nr));const v={Name:project+'_postgres-data',Labels:{[label+'project']:project,[label+'volume']:'postgres-data'},Driver:'local',CreatedAt:'2026-12-10T00:00:00Z'};const vr={project,type:'volume',name:v.Name,createdAt:v.CreatedAt};assert.ok(verifyOwned(project,'volume',v,vr));assert.throws(()=>verifyOwned(project,'volume',{...v,CreatedAt:'other'},vr));assert.throws(()=>verifyOwned(project,'volume',{...v,Options:{device:'/other'}},vr));});
test('DB output validated without promoting observed clients into ceiling',()=>{const r=parseDbSettings(JSON.stringify(db));assert.equal(r.otherClientBackends,1);assert.equal(r.phaseBound,'NOT_PROVEN');for(const v of [{...db,capacity:99},{...db,user:'postgres'},{...db,reserved:1},{...db,otherClientBackends:'1'}])assert.throws(()=>parseDbSettings(JSON.stringify(v)));assert.throws(()=>parseDbSettings('garbage'));});
test('Compose 2.38.2 empty IPAM is accepted without weakening network isolation',()=>{
  const projectName='tas-scale07-regression',base={name:projectName+'_default'};
  for(const n of [base,{...base,driver:'bridge'},{...base,ipam:{}},{...base,driver:'bridge',ipam:{}}])assert.equal(verifyResolvedNetwork({default:n},projectName),true);
  for(const n of [null,{...base,name:'foreign_default'},{...base,driver:'host'},{...base,driver:''},{...base,driver:null},{...base,ipam:null},{...base,ipam:[]},{...base,ipam:''},{...base,ipam:{driver:'default'}},{...base,ipam:{config:[]}},{...base,ipam:{options:{}}},{...base,ipam:{config:[{subnet:'192.0.2.0/24'}]}},{...base,external:true},{...base,external:false},{...base,driver_opts:{}},{...base,internal:true},{...base,attachable:true},{...base,labels:{}},{...base,enable_ipv6:true},{...base,unknown:{}}])assert.throws(()=>verifyResolvedNetwork({default:n},projectName),/^Error: RESOLVED_NETWORK$/);
  for(const networks of [null,{}, {other:base},{default:base,other:base}])assert.throws(()=>verifyResolvedNetwork(networks,projectName),/^Error: RESOLVED_NETWORK$/);
});
// Model only the exact neutral representations observed in real config-only
// job 149668829503; this is a simulated normalization, not a Compose invocation.
function reportedNormalized(f,root){
  const c=normalized(f,root);
  for(const s of Object.values(c.services)){
    s.entrypoint=null;
    s.command??=null;
    if(s.build)s.build.dockerfile='Dockerfile';
    for(const p of s.ports??[])p.mode='ingress';
  }
  c.services.db.volumes[0].volume={};
  return c;
}
test('Compose 2.38.2 reported neutral entrypoint port and volume forms pass exactly',t=>{
  const root=rootFixture(t);
  const c=reportedNormalized(f,root);
  assert.equal(verifyResolved(f,c,root),true);
  assert.deepEqual(diagnoseResolved(f,c,root).failures,[]);
  for(const s of Object.values(c.services)){
    delete s.entrypoint;
    for(const p of s.ports??[])delete p.mode;
  }
  delete c.services.db.volumes[0].volume;
  assert.equal(verifyResolved(f,c,root),true);
  c.services.db.volumes[0].read_only=false;
  assert.equal(verifyResolved(f,c,root),true);
});
test('all four services reject non-null entrypoint overrides including empty forms',t=>{
  const root=rootFixture(t),c=reportedNormalized(f,root);
  for(const name of Object.keys(c.services)){
    for(const value of ['',[],['unexpected'],'unexpected',false,0,{},undefined]){
      const v=structuredClone(c);v.services[name].entrypoint=value;
      assert.throws(()=>verifyResolved(f,v,root),/^Error: RESOLVED_PROCESS_POLICY$/);
      assert.ok(diagnoseResolved(f,v,root).failures.some(x=>x.scope==='service.'+name&&x.category==='RESOLVED_PROCESS_POLICY'));
    }
  }
});
test('all published ports reject changed mode, extra fields and altered binding',t=>{
  const root=rootFixture(t),c=reportedNormalized(f,root);
  for(const name of ['db','api_a','api_b']){
    const cases=[
      ...['host','',null,false,[],{},undefined].map(mode=>p=>p.mode=mode),
      p=>p.name='unexpected',p=>p.app_protocol='http',p=>p.extra=true,
      p=>p.host_ip='0.0.0.0',p=>p.published='1',p=>p.target=1,p=>p.protocol='udp'
    ];
    for(const mutate of cases){
      const v=structuredClone(c);mutate(v.services[name].ports[0]);
      assert.throws(()=>verifyResolved(f,v,root),/^Error: RESOLVED_PORT$/);
    }
    for(const ports of [null,{},[],[null]]){
      const v=structuredClone(c);v.services[name].ports=ports;
      assert.throws(()=>verifyResolved(f,v,root),/^Error: RESOLVED_PORT$/);
    }
  }
  const v=structuredClone(c);v.services.migrate.ports=[structuredClone(c.services.db.ports[0])];
  assert.throws(()=>verifyResolved(f,v,root),/^Error: RESOLVED_PORT$/);
});
test('named database mount rejects nonempty options, other mount types and extra fields',t=>{
  const root=rootFixture(t),c=reportedNormalized(f,root);
  const cases=[
    ...[null,[],false,'',undefined,{nocopy:true},{nocopy:false},{subpath:'unexpected'},{labels:{}},{unknown:{}}].map(volume=>m=>m.volume=volume),
    m=>m.type='bind',m=>m.source='foreign',m=>m.target='/tmp',m=>m.read_only=true,m=>m.read_only=null,
    m=>m.bind={},m=>m.tmpfs={},m=>m.image={},m=>m.consistency='cached',m=>m.extra=true
  ];
  for(const mutate of cases){
    const v=structuredClone(c);mutate(v.services.db.volumes[0]);
    assert.throws(()=>verifyResolved(f,v,root),/^Error: RESOLVED_DB_MOUNT$/);
  }
  for(const volumes of [null,{},[],[null],[c.services.db.volumes[0],c.services.db.volumes[0]]]){
    const v=structuredClone(c);v.services.db.volumes=volumes;
    assert.throws(()=>verifyResolved(f,v,root),/^Error: RESOLVED_DB_MOUNT$/);
  }
});
test('real fixture aggregate rejects all original mismatches without further Docker calls or value leakage',async t=>{
  const root=rootFixture(t),c=normalized(f,root),marker='PRIVATE_SENTINEL_DO_NOT_LOG';
  assert.equal(verifyResolved(f,c,root),true);
  c.services.db.entrypoint=null;
  c.services.db.hostname=marker;
  c.services.db.ports[0].host_ip=marker;
  c.services.db.healthcheck.interval=marker;
  c.services.db.volumes[0].source=marker;
  c.services.migrate.entrypoint=[];
  c.services.api_a.build.args={[marker]:marker};
  c.services.api_b.environment[marker]=marker;
  c.services.api_b.networks.default={aliases:[marker]};
  const report=diagnoseResolved(f,c,root);
  for(const [scope,category] of [['service.db','RESOLVED_EXTRA_SERVICE_FIELD'],['service.db','RESOLVED_PORT'],['service.db','RESOLVED_DB_HEALTH'],['service.db','RESOLVED_DB_MOUNT'],['service.migrate','RESOLVED_PROCESS_POLICY'],['service.api_a','RESOLVED_BUILD'],['service.api_b','RESOLVED_ENV'],['service.api_b','RESOLVED_EXTRA_MOUNT'],['services','RESOLVED_OWNER_TOPOLOGY']])assert.ok(report.failures.some(x=>x.scope===scope&&x.category===category),category);
  assert.equal(JSON.stringify(report).includes(marker),false);
  assert.throws(()=>verifyResolved(f,c,root),/^Error: RESOLVED_EXTRA_SERVICE_FIELD$/);
  let calls=0;
  const adapter=createLocalComposeAdapter({runner:async spec=>{calls++;return spec.args.includes('version')?'28.0.4':spec.args.includes('config')?JSON.stringify(c):'';}});
  await assert.rejects(adapter.preflight(f,root),e=>e.message==='RESOLVED_EXTRA_SERVICE_FIELD'&&isDeepStrictEqual(e.resolvedDiagnostic,report));
  assert.equal(calls,2);
});
test('resolved config rejects changed network, mount, port and process policy',t=>{const root=rootFixture(t),c=normalized(f,root);assert.ok(verifyResolved(f,c,root));for(const mutate of [x=>x.networks.default.external=true,x=>x.services.api_b.ports[0].host_ip='0.0.0.0',x=>x.services.api_a.volumes=[{}],x=>x.services.api_a.deploy={replicas:2},x=>x.services.api_b.environment.Jwt__SigningKey='bad',x=>x.services.api_a.pid='host']){const v=structuredClone(c);mutate(v);assert.throws(()=>verifyResolved(f,v,root));}});
test('controller uses real adapter contract but never admits runtime on simulated evidence',async t=>{const root=rootFixture(t),calls=[];let file;const adapter=createLocalComposeAdapter({runner:async spec=>{calls.push(spec.args);if(spec.args.includes('version'))return '27.0.1';if(spec.args.includes('config')){file=spec.args[spec.args.indexOf('--file')+1];assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),f.compose);return JSON.stringify(normalized(f,root));}return '';}});const r=await checkLocalSequence(f,adapter,root);assert.equal(r.status,'BLOCKED_LOCAL_SEQUENCE');assert.equal(r.preflight.configuration,'RESOLVED_MATCH');assert.equal(r.preflight.execution,'SIMULATED_COMMANDS');assert.equal(r.servicesStarted,0);assert.equal(calls.length,8);assert.equal(existsSync(file),false);});
test('project collision stops before further actions',async t=>{const root=rootFixture(t);let calls=0;const a=createLocalComposeAdapter({runner:async s=>{calls++;return s.args.includes('version')?'27.0.1':s.args.includes('config')?JSON.stringify(normalized(f,root)):id;}});const r=await checkLocalSequence(f,a,root);assert.equal(r.reason,'PROJECT_COLLISION');assert.equal(calls,3);});
test('timeout or missing socket stops controller before config',async()=>{for(const reason of ['DOCKER_COMMAND_TIMEOUT','LOCAL_DOCKER_SOCKET_MISSING']){let calls=0;const a=createLocalComposeAdapter({runner:async()=>{calls++;throw Error(reason);}});const r=await checkLocalSequence(f,a,'/unused');assert.equal(r.reason,reason);assert.equal(calls,1);}});
test('DB command only follows exact DB ownership and running check',async()=>{const calls=[];const a=createLocalComposeAdapter({runner:async s=>{calls.push(s.args);return s.args.includes('inspect')?JSON.stringify([actual]):JSON.stringify(db);}});assert.equal((await a.readDatabase(project,receipt)).execution,'SIMULATED_COMMANDS');assert.equal(calls.length,2);await assert.rejects(a.readDatabase(project,{...receipt,service:'api_a'}));assert.equal(calls.length,3);});
const routing='BoardSignalR__StaticRoomRouting__',localOwner=routing+'LocalOwner';
function routingMap(env){return [0,1].map(i=>Object.fromEntries(['Workspace','Board','Owner'].map(k=>[k.toLowerCase(),env[routing+'Rooms__'+i+'__'+k]])));}
test('fixture configures both actual server owner names, identical map, shared DB and no migration owner',()=>{
  const one=createFixture(),two=createFixture(),s=one.compose.services,a=s.api_a.environment,b=s.api_b.environment,m=s.migrate.environment;
  assert.equal(a[localOwner],'a');assert.equal(b[localOwner],'b');assert.deepEqual(routingMap(a),one.rooms);assert.deepEqual(routingMap(b),one.rooms);
  assert.equal(a.Database__ConnectionString,b.Database__ConnectionString);assert.equal(a.Database__ConnectionString,m.Database__ConnectionString);
  assert.equal(Object.keys(m).filter(k=>k.startsWith(routing)).length,0);assert.notDeepEqual(one.rooms,two.rooms);
  const r=verifyFixture(one);assert.deepEqual(r.topology.declaredOwnerServices,{a:1,b:1});assert.equal(r.topology.databaseServices,1);assert.equal(r.topology.liveOwnerProcesses,'NOT_OBSERVED');assert.equal(r.topology.syntheticRooms,'PLANNED_NOT_SEEDED');
  assert.match(r.topology.mapRevision,/^[a-f0-9]{64}$/);assert.notEqual(r.topology.mapRevision,verifyFixture(two).topology.mapRevision);
  assert.deepEqual(r.phases.map(p=>p.allocated),[49,49,76,88,88,88]);assert.ok(r.phases.every(p=>p.ordinary===97));
});
test('raw candidate rejects duplicate owner, divergent or missing assignment, migration routing and altered common config',()=>{
  for(const mutate of [x=>x.compose.services.api_b.environment[localOwner]='a',x=>delete x.compose.services.api_a.environment[localOwner],x=>x.compose.services.api_b.environment[routing+'Rooms__0__Board']='board-'+'9'.repeat(32),x=>x.compose.services.migrate.environment[localOwner]='a',x=>x.compose.services.api_b.environment.Database__ConnectionString+=';Maximum Pool Size=13',x=>x.compose.services.api_b.scale=2,x=>x.rooms[1].owner=x.rooms[0].owner,x=>x.rooms[1].board=x.rooms[0].board]){
    const v=structuredClone(f);mutate(v);assert.throws(()=>verifyFixture(v));
  }
});
test('resolved config rejects same-owner replicas, map divergence, DB divergence, image overrides and invalid raw input',t=>{
  const root=rootFixture(t),c=normalized(f,root);assert.ok(verifyResolved(f,c,root));
  for(const mutate of [x=>x.services.api_b.environment[localOwner]='a',x=>delete x.services.api_a.environment[routing+'Rooms__1__Owner'],x=>x.services.api_b.environment[routing+'Rooms__0__Workspace']='9'.repeat(32),x=>x.services.api_b.scale=2,x=>x.services.api_a.environment.Database__ConnectionString='different',x=>x.services.api_a.image='unexpected',x=>x.services.db.build={context:root}]){
    const v=structuredClone(c);mutate(v);assert.throws(()=>verifyResolved(f,v,root));
  }
  const invalid=structuredClone(f);invalid.compose.services.api_b.environment[localOwner]='a';assert.throws(()=>verifyResolved(invalid,normalized(invalid,root),root));
});
test('preflight result separates configuration, simulated source evidence, planned budget and runtime evidence',async t=>{
  const root=rootFixture(t),a=createLocalComposeAdapter({runner:async s=>s.args.includes('version')?'27.0.1':s.args.includes('config')?JSON.stringify(normalized(f,root)):''});
  const r=await checkLocalSequence(f,a,root),p=r.preflight;
  assert.equal(p.sourceAudit.status,'NOT_RUN_SIMULATED');assert.equal(p.topology.mapRevision,verifyFixture(f).topology.mapRevision);assert.equal(p.topology.liveOwnerProcesses,'NOT_OBSERVED');assert.equal(p.effectiveDbSettings,'NOT_RUN');assert.equal(p.declaredBudget.scope,'DECLARED_ONLY');assert.equal(p.declaredBudget.safetyMargin,20);assert.equal(r.runtimeAdmission,'BLOCKED');assert.equal(r.productRouting,'SOURCE_IMPLEMENTED_RUNTIME_NOT_RUN');
});
test('missing checkout cannot satisfy real source pins',t=>{
  const root=rootFixture(t);assert.throws(()=>verifySourcePins(root),/SOURCE_PINS_UNPROVEN/);
});
