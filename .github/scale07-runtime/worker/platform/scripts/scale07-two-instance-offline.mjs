// SCALE-07 disposable configuration only. No launcher, network, Docker or database I/O.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {realpathSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {checkConnectionBudgetPlan} from '../board-prototype/scale06-connection-budget-plan.mjs';

const sourcePins={
  'compose.yaml':'b677866048b68f2afcc6ca763533d126847d4368',
  'platform/Dockerfile':'849d441bf465bfbfb964437a8c61040eae1ca238',
  'platform/scripts/runtime-entrypoint.sh':'8d467eeb4794bd7e99c744df4495d9fb2a3fa2a1',
  'platform/scripts/r207-one-room-fixture.mjs':'ac08294226b32a5e34311c43dae5dc44e692bdbf',
  'platform/src/Platform.Api':'de476ba30757ef98ffe04d89de7f2221439096fa',
  'platform/board-prototype/postgres.mjs':'a49f9a078c0beb1efdbc2e5c41a04fc60aaf09b6',
  'platform/board-prototype/scale06-connection-budget-plan.mjs':'26e24f81413b15d2d5b51be2845e9c4d951cd29e',
  'platform/board-prototype/editor/main.jsx':'e2dcbd649cb28e8c1f508241a1d700f27ec5a5da',
  'platform/board-prototype/editor/room-route.mjs':'dc7b522e8a387a9f8ea7e3639992ff47c30169e8',
  'platform/board-prototype/editor/signalr-transport.mjs':'cd34909c0e0900e444f187e519c83e5615921662',
  'platform/board-prototype/editor/scene-client.mjs':'c85431ecd2e24a5afb27ce17ddfdd93e17efc3e7',
  'platform/board-prototype/editor/transient-preview.mjs':'f42ee1789a924a0a3af6f2fad78eeec17baa90be'
};
const poolMax=12, journalMax=12, margin=20;
const dbSettings={max_connections:100,superuser_reserved_connections:3,reserved_connections:0};
const origins=['http://127.0.0.1:18081','http://127.0.0.1:18082'];
const routePrefix='BoardSignalR__StaticRoomRouting__';
const ownerKey=routePrefix+'LocalOwner';
const apiOwners=[['api_a','a',18081],['api_b','b',18082]];
const profiles=['scale07-offline'];
const secretFields=['Jwt__SigningKey','StudentCodes__Pepper','BoardPrototype__SigningKey','BoardPrototype__SceneRootKey'];
const build={context:'./platform',target:'runtime'};
const fixedEnv={Jwt__Issuer:'testing-hosting-platform',Jwt__Audience:'testing-hosting-students',Jwt__LifetimeMinutes:'10',
  ASPNETCORE_ENVIRONMENT:'IntegrationTests',ASPNETCORE_URLS:'http://+:8080',DOTNET_EnableDiagnostics:'0',
  BoardPrototype__Enabled:'true',BoardPrototype__PermitLifetimeSeconds:'120',BoardSignalR__Enabled:'true',
  BoardSignalR__AdmissionTest:'true',BoardSignalR__PreviewDiagnostics:'true',BoardSignalR__Scale1000Fixture:'false',
  StudentSessions__RateLimitPermitLimit:'5',StudentSessions__RateLimitWindowSeconds:'60',
  Cors__AllowedOrigins__0:'http://127.0.0.1:8767',Cors__AllowedOrigins__1:'http://127.0.0.1:8768'};
const port=(published,target)=>({host_ip:'127.0.0.1',published:String(published),target,protocol:'tcp'});
const dbCommand=()=>['postgres',...Object.entries(dbSettings).flatMap(([k,v])=>['-c',k+'='+v])];
const need=(ok,code)=>{if(!ok)throw new Error(code);};

// Match StaticBoardRoomRouting's canonical (workspace, board) map. Only
// synthetic independent-board IDs are planned here; bootstrap must later
// create these exact authorized resources, not substitute a relay address.
function canonicalRooms(rooms){
  const validId=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)&&!/^0+$/.test(x);
  need(Array.isArray(rooms)&&rooms.length===2,'static-assignment');
  for(const r of rooms)need(r&&Object.keys(r).sort().join(',')==='board,owner,workspace'&&validId(r.workspace)&&
    typeof r.board==='string'&&r.board.startsWith('board-')&&validId(r.board.slice(6))&&['a','b'].includes(r.owner),'static-assignment');
  need(new Set(rooms.map(r=>r.owner)).size===2&&new Set(rooms.map(r=>r.workspace+'|'+r.board)).size===2,'static-assignment');
  return [...rooms].sort((a,b)=>{const x=a.workspace+'|'+a.board,y=b.workspace+'|'+b.board;return x<y?-1:x>y?1:0;});
}
function roomEnvironment(rooms,owner){
  return {[ownerKey]:owner,...Object.fromEntries(canonicalRooms(rooms).flatMap((r,i)=>
    [['Workspace',r.workspace],['Board',r.board],['Owner',r.owner]].map(([k,v])=>[routePrefix+'Rooms__'+i+'__'+k,v])))};
}
// Check both raw and Compose-normalized service environments against the same
// immutable manifest. A declaration of one service per owner is NOT a census
// of live .NET processes. Keep the existing no-replica/no-override policy.
export function verifyOwnerTopology(f,services){
  const rooms=canonicalRooms(f.rooms),common=services.migrate.environment;
  need(Object.keys(services).sort().join(',')==='api_a,api_b,db,migrate','owner-service-set');
  need(!Object.keys(common).some(k=>k.toLowerCase().startsWith(routePrefix.toLowerCase())),'migration-route');
  for(const [name,owner,published] of apiOwners){
    const service=services[name],env=service.environment;
    need(!Object.hasOwn(service,'scale')&&!Object.hasOwn(service,'deploy'),'owner-replicas');
    need(!service.command&&!service.entrypoint&&service.restart==='no','owner-process-policy');
    need(isDeepStrictEqual(env,{...common,...roomEnvironment(rooms,owner)}),'owner-config-mismatch');
    const ports=service.ports;
    need(Array.isArray(ports)&&ports.length===1&&ports[0].host_ip==='127.0.0.1'&&String(ports[0].published)===String(published)&&Number(ports[0].target)===8080&&ports[0].protocol==='tcp','owner-port');
  }
  const revision=createHash('sha256').update('tas-static-room-routing:v1\n'+rooms.map(r=>r.workspace+'|'+r.board+'|'+r.owner).join('\n')).digest('hex');
  return {mapRevision:revision,declaredOwnerServices:{a:1,b:1},databaseServices:1,syntheticRooms:'PLANNED_NOT_SEEDED',liveOwnerProcesses:'NOT_OBSERVED'};
}
// Real preflight must check the same source pins and a clean pinned worktree.
// The scratch self-test has no source evidence and cannot admit a live launch.
// Separate immutable overlay for the exact build-only source; old callers keep all legacy pins.
const buildPins={...sourcePins,
  'platform/scripts/r207-one-room-fixture.mjs':'c34dfd83e226f1a661891b923efd25850d299b0d',
  'platform/src/Platform.Api':'69c9bb9120f2f53f891388741e71192046c581fc',
  'platform/board-prototype/editor/main.jsx':'e923c62e33ba93475512f041821c2c5c69912bb4',
  'platform/board-prototype/editor/room-route.mjs':'c158846095722309a9c15a6e5900efb89fa41aa3',
  'platform/board-prototype/editor/signalr-transport.mjs':'1b1588e706d26d0a512044a45cb56f37ec1177f3',
  'platform/board-prototype/editor/scene-client.mjs':'b81be57a075024fc78015fac34ce61641e1fcbe3',
  'platform/board-prototype/editor/transient-preview.mjs':'68b63c0a5f6bda0e912726de7b053e08b0a7aec8'
};
export function verifySourcePins(root=process.cwd()){return checkedPins(root,sourcePins);}
export function verifyBuildSourcePins(root){return checkedPins(root,buildPins);}
function checkedPins(root,sourcePins){
  const git=(args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:5000,
    env:{PATH:process.env.PATH??'/usr/bin:/bin',HOME:process.env.HOME??'/nonexistent',LANG:'C',GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1'}}).trim();
  try{
    need(realpathSync(root)===realpathSync(git(['rev-parse','--show-toplevel'])),'source-root');
    if(sourcePins===buildPins)need(git(['rev-parse','HEAD','HEAD^{tree}','HEAD:platform'])===
      ['1e313d50b17209f2ffce99834417bd0b56c8458b','ba554a31f57696a0ea47ea6e9274080e95cedbe1','b17ba41b16af19793c388e9ded715426fd999c53'].join('\n'),'wrong-build-tree');
    for(const [path,sha] of Object.entries(sourcePins))need(git(['rev-parse','HEAD:'+path])===sha,'source-pin');
    git(['diff','--quiet','--no-ext-diff','HEAD','--',...Object.keys(sourcePins)]);
    need(git(['ls-files','--others','--',...Object.keys(sourcePins)])==='','source-untracked');
    return {status:'MATCHED',pins:Object.keys(sourcePins).length};
  }catch{throw Error('SOURCE_PINS_UNPROVEN');}
}

export function createFixture(){
  const name='tas-scale07-'+randomBytes(12).toString('hex');
  const password=randomBytes(24).toString('hex');
  const b64=n=>randomBytes(n).toString('base64');
  const env={Database__ConnectionString:'Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password='+password+';Maximum Pool Size=12;Minimum Pool Size=0',
    ...fixedEnv,Jwt__SigningKey:b64(48),StudentCodes__Pepper:b64(48),BoardPrototype__SigningKey:b64(32),BoardPrototype__SceneRootKey:b64(32)};
  const workspace=randomUUID().replaceAll('-','');
  const rooms=canonicalRooms(apiOwners.map(([,owner])=>({workspace,board:'board-'+randomUUID().replaceAll('-',''),owner})));
  const service=(owner)=>({build:structuredClone(build),profiles:[...profiles],restart:'no',environment:{...env,...(owner?roomEnvironment(rooms,owner):{})}});
  return {compose:{name,services:{
    db:{image:'postgres:17-alpine',profiles:[...profiles],restart:'no',command:dbCommand(),
      environment:{POSTGRES_DB:'platform_tests',POSTGRES_USER:'platform_tests',POSTGRES_PASSWORD:password},
      ports:[port(15439,5432)],volumes:['postgres-data:/var/lib/postgresql/data'],networks:{default:{aliases:['test-db']}},
      healthcheck:{test:['CMD-SHELL','pg_isready -U platform_tests -d platform_tests'],interval:'3s',timeout:'3s',retries:20,start_period:'5s'}},
    migrate:{...service(),command:['--migrate']},
    api_a:{...service('a'),ports:[port(18081,8080)]},api_b:{...service('b'),ports:[port(18082,8080)]}
  },volumes:{'postgres-data':{}},networks:{default:{}}},rooms:structuredClone(rooms)};
}

// Closed declared schedule: no replacement, scale-out, parallel admin or extra runner.
// A container's normal entrypoint waits for --migrate to exit before exec of web API.
// During B startup, A may already serve; both allocations are charged throughout.
const phases=[
  ['migration',['admin-migrate'],false],['start-a',['a-migrate-or-web'],false],
  ['start-b',['a-web','b-migrate-or-web'],false],['journal-setup',['a-web','b-web'],true],
  ['ordinary',['a-web','b-web'],true],['stop',['a-web-or-exiting','b-web-or-exiting'],true]
];
function budget(processes,journal){
  const processGroups=processes.map((_,i)=>({processCount:1,processSlots:[i+1],pools:[{allocation:10+i*2,maxConnections:poolMax},{allocation:11+i*2,maxConnections:poolMax}]}));
  if(journal)processGroups.push({processCount:1,processSlots:[99],pools:[{allocation:30,maxConnections:journalMax}]});
  // Inherit the old local fixture's conservative nonpool allowance PER .NET process,
  // plus a separate serialized observer/admin probe and the DB health probe.
  const nonPool=processes.map((_,i)=>({allocation:40+i,maxConnections:3}));
  nonPool.push({allocation:50,maxConnections:1});
  return {capacity:dbSettings.max_connections,superuserReserved:dbSettings.superuser_reserved_connections,reserved:dbSettings.reserved_connections,safetyMargin:margin,processGroups,
    nonPool:{maxConnections:nonPool.reduce((n,x)=>n+x.maxConnections,0),allocations:nonPool},otherClients:{maxConnections:1,allocations:[{allocation:60,maxConnections:1}]}};
}
export function verifyFixture(f){
  const c=f.compose,s=c.services,a=s.api_a,b=s.api_b,d=s.db;
  need(/^tas-scale07-[a-f0-9]{24}$/.test(c.name),'project');
  need(Object.keys(s).sort().join(',')==='api_a,api_b,db,migrate','services');
  need(JSON.stringify(c.volumes)==='{"postgres-data":{}}'&&JSON.stringify(c.networks)==='{"default":{}}','isolated-project');
  need(JSON.stringify(d.command)===JSON.stringify(dbCommand())&&d.image==='postgres:17-alpine','db-settings');
  need(Object.keys(c).sort().join(',')==='name,networks,services,volumes'&&Object.keys(d.environment).sort().join(',')==='POSTGRES_DB,POSTGRES_PASSWORD,POSTGRES_USER','unexpected-config-field');
  need(d.environment.POSTGRES_DB==='platform_tests'&&d.environment.POSTGRES_USER==='platform_tests'&&/^[a-f0-9]{48}$/.test(d.environment.POSTGRES_PASSWORD),'db-identity');
  need(JSON.stringify(d.volumes)==='["postgres-data:/var/lib/postgresql/data"]'&&JSON.stringify(d.networks)==='{"default":{"aliases":["test-db"]}}','db-storage');
  need(JSON.stringify(d.ports)===JSON.stringify([port(15439,5432)]),'db-port');
  need(JSON.stringify(d.healthcheck)===JSON.stringify({test:['CMD-SHELL','pg_isready -U platform_tests -d platform_tests'],interval:'3s',timeout:'3s',retries:20,start_period:'5s'}),'db-health');
  for(const [i,x] of [a,b].entries()){
    need(JSON.stringify(x.ports)===JSON.stringify([port(18081+i,8080)]),'api-port');
    need(!x.command&&!x.entrypoint,'entrypoint');
  }
  need(JSON.stringify(s.migrate.command)==='["--migrate"]'&&!s.migrate.ports&&!s.migrate.entrypoint,'migration');
  for(const [name,x] of Object.entries(s)){
    need(x.restart==='no'&&JSON.stringify(x.profiles)===JSON.stringify(profiles),'process-policy');
    const allowed=name==='db'?['image','profiles','restart','command','environment','ports','volumes','networks','healthcheck']:name==='migrate'?['build','profiles','restart','environment','command']:['build','profiles','restart','environment','ports'];
    need(Object.keys(x).sort().join(',')===allowed.sort().join(','),'unexpected-service-field');
  }
  for(const x of [a,b,s.migrate]){
    need(JSON.stringify(x.build)===JSON.stringify(build),'build');
    const e=Object.fromEntries(Object.entries(x.environment).filter(([k])=>!k.startsWith(routePrefix)));
    need(isDeepStrictEqual(e,s.migrate.environment),'shared-config');
    need(e.Database__ConnectionString==='Host=test-db;Port=5432;Database=platform_tests;Username=platform_tests;Password='+d.environment.POSTGRES_PASSWORD+';Maximum Pool Size='+poolMax+';Minimum Pool Size=0','pool-db');
    need(Object.keys(e).sort().join(',')===['Database__ConnectionString',...Object.keys(fixedEnv),...secretFields].sort().join(',')&&Object.entries(fixedEnv).every(([k,v])=>e[k]===v),'test-policy');
    const keys=secretFields.map(k=>e[k]);
    need(keys.every((k,i)=>typeof k==='string'&&Buffer.from(k,'base64').length===(i<2?48:32))&&new Set(keys).size===keys.length,'distinct-key-purposes');
  }
  const topology=verifyOwnerTopology(f,s);
  const results=phases.map(([phase,processes,journal])=>({phase,processes,journal,budget:checkConnectionBudgetPlan(budget(processes,journal))}));
  need(results.every(x=>x.budget.status==='PASS_DECLARED_BUDGET_PLAN'),'budget');
  return {status:'PASS_OFFLINE_CONFIG_AND_DECLARED_BUDGET',origins,rooms:f.rooms,topology,phases:results.map(x=>({phase:x.phase,processes:x.processes,journal:x.journal,allocated:x.budget.allocatedOrdinarySlots,ordinary:x.budget.ordinarySlots,remaining:x.budget.remainingOrdinarySlots})),
    composeEngine:'NOT_RUN',effectiveDbSettings:'NOT_RUN',processOverlapEnforcement:'NOT_IMPLEMENTED',runtimeAdmission:'BLOCKED',productRouting:'SOURCE_IMPLEMENTED_RUNTIME_NOT_RUN',productAcceptance:'NOT_RUN',servicesStarted:0};
}
function selfTest(){
  const f=createFixture(),r=verifyFixture(f),next=createFixture();
  assert.notEqual(f.compose.name,next.compose.name);
  assert.ok(secretFields.every(k=>f.compose.services.api_a.environment[k]!==next.compose.services.api_a.environment[k]));
  assert.deepEqual(r.phases.map(p=>p.allocated),[49,49,76,88,88,88]);
  const mutations=[x=>x.compose.services.api_b.ports=x.compose.services.api_a.ports,x=>x.compose.services.api_a.ports[0].host_ip='0.0.0.0',x=>x.compose.services.db.command[2]='max_connections=101',x=>x.compose.services.api_b.environment.Jwt__SigningKey=next.compose.services.api_b.environment.Jwt__SigningKey,x=>x.compose.services.api_a.environment.Database__ConnectionString+=';Maximum Pool Size=30',x=>x.compose.services.api_b.deploy={replicas:2},x=>x.compose.services.api_a.entrypoint=['dotnet'],x=>x.compose.volumes['postgres-data'].external=true,x=>x.rooms[1].owner='invalid',x=>x.compose.services.extra={}];
  for(const mutate of mutations){const x=structuredClone(f);mutate(x);assert.throws(()=>verifyFixture(x));}
  const over=budget(['a','b','c'],true);assert.equal(checkConnectionBudgetPlan(over).reason,'reserve-budget-exceeded');
  return {...r,negativeCases:mutations.length+1,positiveCases:2};
}
// CLI intentionally has no mode to export credentials or start a service.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)try{
  const args=process.argv.slice(2);need(args.length===0||(args.length===1&&args[0]==='--self-test'),'arguments');
  const sourceAudit=args.length?'NOT_RUN_SCRATCH':verifySourcePins().status;
  console.log(JSON.stringify({...selfTest(),sourceAudit}));
}catch{console.error('BLOCKED_OFFLINE_CONFIG');process.exitCode=1;}
