// Split40 preparation boundary: no child process, file, database or network I/O.
// Pass only the returned file/argv/options to the future native launch adapter;
// never merge process.env, append argv, or serialize/log a private invocation.
// The two-room native-handoff runner is intentionally not an entry point for Split40.
import {posix as path} from 'node:path';
import {splitShape} from './scale07-split40-contract.mjs';
import {verifyFixture} from '../scripts/scale07-two-instance-offline.mjs';
import {buildSplit40Map} from './scale07-split40-map.mjs';
import {projectOwnershipReadback} from './scale07-split40-preparation.mjs';

const need=(v,code)=>{if(!v)throw Error(code);};
const ownKeys=(o,names)=>o&&Object.getPrototypeOf(o)===Object.prototype&&
  Reflect.ownKeys(o).length===names.length&&names.every(k=>Object.hasOwn(o,k));
const absolute=v=>typeof v==='string'&&v.startsWith('/')&&v!=='/'&&
  v===path.normalize(v)&&!/[\x00-\x1f\x7f]/.test(v)&&!v.endsWith('/');

// Reuse the closed set of service settings and secrets from the verified fixture.
// Only its non-routing environment is reusable. Its Compose DB key, pool size,
// room assignments, process topology and previous budget are NOT Split40 evidence.
export function createSplit40LaunchBuilder(input,size=40){
  splitShape(size);
  need(ownKeys(input,['fixture','privateRoot','dotnet','dll']),'LAUNCH_INPUT');
  const {fixture,privateRoot,dotnet,dll}=input;
  need(absolute(privateRoot)&&absolute(dotnet)&&path.basename(dotnet)==='dotnet'&&
    absolute(dll)&&dll.startsWith(privateRoot+'/')&&path.basename(dll)==='Platform.Api.dll','LAUNCH_PATH');
  // Arbitrary errors from malformed input must not echo config/credentials.
  try { verifyFixture(fixture); } catch { throw Error('LAUNCH_BASE_FIXTURE'); }
  const base=Object.freeze({...fixture.compose.services.migrate.environment});
  const password=fixture.compose.services.db.environment.POSTGRES_PASSWORD;
  return function prepare(request){
    const role=request?.role;
    need(['setup','a','b'].includes(role),'LAUNCH_ROLE');
    const ordinary=['role','poolMax','testAdmission'];
    need(ownKeys(request,role==='setup'?ordinary:[...ordinary,'roster','ownershipReadback']),'LAUNCH_FIELDS');
    const {poolMax,testAdmission}=request;
    // 66 is the existing fixture role cap, not evidence that any P is admissible.
    need(Number.isSafeInteger(poolMax)&&poolMax>=1&&poolMax<=66,'LAUNCH_POOL_LIMIT');
    need(typeof testAdmission==='boolean','LAUNCH_ADMISSION');
    const url='http://127.0.0.1:'+(role==='b'?18082:18081);
    const key='Host=127.0.0.1;Port=15439;Database=platform_tests;Username=platform_tests;Password='+password+
      ';Pooling=true;Multiplexing=false;Minimum Pool Size=0;Maximum Pool Size='+poolMax;
    let revision=null,settings={};
    if(role!=='setup'){
      projectOwnershipReadback(request.roster,request.ownershipReadback,size);
      const map=buildSplit40Map(request.roster,role,size);
      revision=map.revision;
      settings=Object.fromEntries(Object.entries(map.settings).map(([k,v])=>[k.replaceAll(':','__'),v]));
    }
    const environment='IntegrationTests';
    const env=Object.freeze({...base,...settings,...(size===100?{StudentSessions__RateLimitPermitLimit:'100',StudentSessions__RateLimitWindowSeconds:'60'}:{}),Database__ConnectionString:key,
      ASPNETCORE_ENVIRONMENT:environment,DOTNET_ENVIRONMENT:environment,ASPNETCORE_URLS:url,URLS:url,
      DOTNET_HOSTBUILDER__RELOADCONFIGONCHANGE:'false',ASPNETCORE_PREVENTHOSTINGSTARTUP:'true',
      DOTNET_PREVENTHOSTINGSTARTUP:'true',DOTNET_CLI_TELEMETRY_OPTOUT:'1',
      WorkspaceActivation__TestAdmission:String(testAdmission),
      BoardSignalR__HostedEnabled:'false',BoardSignalR__HostedContractTest:'false',
      BoardPrototype__HostedPilot:'false',BoardSignalR__PlannedRoomHandoff:'false'});
    // Program.cs:224–230. The lease is skipped ONLY with BOTH these inputs.
    const lease=env.DOTNET_ENVIRONMENT==='IntegrationTests'&&env.ASPNETCORE_ENVIRONMENT==='IntegrationTests'&&
      env.WorkspaceActivation__TestAdmission==='false'?0:1;
    const receipt=Object.freeze({role,revision,declaredPoolMax:poolMax,declaredMaintenanceLease:lease,
      status:'PREPARED_NOT_STARTED',runtimeAdmission:'BLOCKED',effectiveRuntimeKey:'NOT_OBSERVED'});
    const options=Object.freeze({cwd:path.dirname(dll),env,shell:false});
    const invocation=Object.freeze([dotnet,Object.freeze([dll]),options]);
    // This accessor is intentionally non-enumerable: only the redacted receipt
    // is JSON-serializable. The launcher must check owned paths/loaded assemblies,
    // preparation/phase evidence and budget separately, BEFORE invoking spawn.
    const result={receipt};
    Object.defineProperty(result,'privateSpawnArguments',{value:()=>invocation});
    return Object.freeze(result);
  };
}

