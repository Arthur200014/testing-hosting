// Read-only evidence for the ordinary two-owner phase. Never starts or removes
// resources. A snapshot is not a continuous lease or permission to launch.
import {isDeepStrictEqual} from 'node:util';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const fullId=/^[a-f0-9]{64}$/;
const names=['api_a','api_b','db'];
const ownerKey='BoardSignalR__StaticRoomRouting__LocalOwner';
const same=(a,b)=>isDeepStrictEqual([...a].sort(),[...b].sort());

// Docker top returns host PIDs. In the ordinary phase the pinned runtime
// entrypoint has exec'd the web process. Reject a surviving shell, migration,
// extra process, malformed census, or a PID differing from inspect.State.Pid.
export function verifyOrdinaryProcess(stdout,pid){
  need(Number.isSafeInteger(pid)&&pid>0&&typeof stdout==='string','OWNER_PROCESS_UNPROVEN');
  const lines=stdout.trim().split(/\r?\n/);
  need(lines.length===2&&/^PID\s+PPID\s+(?:ARGS|COMMAND|CMD)$/.test(lines[0].trim()),'OWNER_PROCESS_SET');
  const row=lines[1].trim().match(/^(\d+)\s+(\d+)\s+dotnet\s+\/app\/Platform\.Api\.dll$/);
  need(row&&Number(row[1])===pid,'OWNER_PROCESS_SET');
  return true;
}
function one(stdout){
  let value;try{value=JSON.parse(stdout);}catch{throw Error('EVIDENCE_INSPECT_INVALID');}
  need(Array.isArray(value)&&value.length===1&&value[0]&&typeof value[0]==='object','EVIDENCE_INSPECT_INVALID');
  return value[0];
}
function list(stdout){
  need(typeof stdout==='string','EVIDENCE_LIST_INVALID');
  const rows=stdout.trim()?stdout.trim().split(/\r?\n/):[];
  need(rows.every(x=>fullId.test(x))&&new Set(rows).size===rows.length,'EVIDENCE_LIST_INVALID');
  return rows;
}
function environment(actual,want){
  need(Array.isArray(actual.Config?.Env),'OWNER_ENV_UNPROVEN');
  const seen=new Set(),env={};
  for(const item of actual.Config.Env){
    const i=typeof item==='string'?item.indexOf('='):-1;
    need(i>0,'OWNER_ENV_UNPROVEN');
    const k=item.slice(0,i);need(!seen.has(k.toLowerCase()),'OWNER_ENV_DUPLICATE');
    seen.add(k.toLowerCase());Object.defineProperty(env,k,{value:item.slice(i+1),enumerable:true});
  }
  need(Object.entries(want).every(([k,v])=>env[k]===v),'OWNER_ENV_MISMATCH');
  return env;
}
function containerPolicy(actual,want,networkId,project){
  const host=actual.HostConfig,net=actual.NetworkSettings?.Networks;
  need(actual.State?.Running===true&&!actual.State.Paused&&!actual.State.Restarting&&Number.isSafeInteger(actual.State.Pid)&&actual.State.Pid>0,'CONTAINER_NOT_READY');
  need(host?.Privileged===false&&host.RestartPolicy?.Name==='no'&&host.NetworkMode===project+'_default'&&!host.PidMode&&!host.IpcMode?.startsWith('container:')&&!host.CapAdd?.length&&!host.Devices?.length,'CONTAINER_POLICY');
  need(net&&Object.keys(net).length===1&&net[project+'_default']?.NetworkID===networkId,'CONTAINER_NETWORK');
  const port=want.ports[0],expected={[port.target+'/tcp']:[{HostIp:port.host_ip,HostPort:String(port.published)}]};
  need(isDeepStrictEqual(host.PortBindings,expected)&&isDeepStrictEqual(actual.NetworkSettings.Ports,expected),'CONTAINER_PORT');
}
export async function observeOrdinary(fixture,receipts,{execute,verifyOwned,parseDbSettings}){
  const {name:project,services}=fixture.compose;
  need(receipts&&Object.keys(receipts).sort().join(',')==='api_a,api_b,db,network,volume','EVIDENCE_RECEIPTS');
  const ids=names.map(n=>receipts[n]?.id);
  need(ids.every(x=>fullId.test(x))&&new Set(ids).size===3&&fullId.test(receipts.network?.id),'EVIDENCE_RECEIPTS');
  need(names.every(n=>receipts[n].service===n),'EVIDENCE_RECEIPTS');
  const inventory=async()=>{
    const byLabel=list(await execute('list',{project,type:'container'}));
    const byName=list(await execute('list-names',{project,type:'container'}));
    need(same(byLabel,ids)&&same(byName,ids),'UNEXPECTED_CONTAINER_SET');
  };
  await inventory();
  const network=one(await execute('inspect',{project,type:'network',resource:receipts.network.id}));
  verifyOwned(project,'network',network,receipts.network);
  need(network.Driver==='bridge'&&network.Scope==='local'&&network.Attachable!==true&&same(Object.keys(network.Containers??{}),ids),'UNEXPECTED_NETWORK_MEMBERS');
  const volume=one(await execute('inspect',{project,type:'volume',resource:receipts.volume.name}));
  verifyOwned(project,'volume',volume,receipts.volume);
  const found={};
  for(const name of names){
    const receipt=receipts[name],actual=one(await execute('inspect',{project,type:'container',resource:receipt.id}));
    verifyOwned(project,'container',actual,receipt);
    const want=services[name];containerPolicy(actual,want,network.Id,project);
    const env=environment(actual,want.environment);
    if(name==='db'){
      const mounts=actual.Mounts;
      need(mounts?.length===1&&mounts[0].Type==='volume'&&mounts[0].Name===volume.Name&&mounts[0].Destination==='/var/lib/postgresql/data'&&mounts[0].RW===true,'DB_MOUNT_MISMATCH');
      need(actual.Config.Image===want.image&&isDeepStrictEqual(actual.Config.Cmd,want.command),'DB_COMMAND_MISMATCH');
    }else{
      need(Array.isArray(actual.Mounts)&&actual.Mounts.length===0&&actual.Config.Entrypoint?.length===1&&actual.Config.Entrypoint[0]==='/app/runtime-entrypoint.sh'&&(!actual.Config.Cmd||actual.Config.Cmd.length===0),'OWNER_ENTRYPOINT_MISMATCH');
      need(/^sha256:[a-f0-9]{64}$/.test(actual.Image),'OWNER_IMAGE_UNPROVEN');
      verifyOrdinaryProcess(await execute('top',{project,type:'container',resource:receipt.id}),actual.State.Pid);
    }
    found[name]={pid:actual.State.Pid,image:actual.Image,env};
  }
  const stripOwner=e=>Object.fromEntries(Object.entries(e).filter(([k])=>k!==ownerKey));
  need(found.api_a.image===found.api_b.image&&found.api_a.pid!==found.api_b.pid,'OWNER_INSTANCE_MISMATCH');
  need(isDeepStrictEqual(stripOwner(found.api_a.env),stripOwner(found.api_b.env)),'OWNER_COMMON_ENV_MISMATCH');
  const db=parseDbSettings(await execute('db',{project,type:'container',resource:receipts.db.id}));
  need(db.otherClientBackends+1<=db.capacity-db.superuserReserved-db.reserved-db.safetyMargin,'OBSERVED_DB_RESERVE_EXCEEDED');
  // Recheck identity after the query. A race or process replacement between
  // observations is still not ruled out; do not promote to launch admission.
  for(const name of names){
    const actual=one(await execute('inspect',{project,type:'container',resource:receipts[name].id}));
    verifyOwned(project,'container',actual,receipts[name]);
    need(actual.State?.Running===true&&actual.State.Pid===found[name].pid&&actual.Image===found[name].image,'EVIDENCE_PROCESS_CHANGED');
  }
  await inventory();
  return {status:'ORDINARY_SNAPSHOT_MATCH',owners:{a:1,b:1},database:db,continuousExclusivity:'NOT_PROVEN',phaseBounds:'NOT_PROVEN',runtimeAdmission:'BLOCKED',productAcceptance:'NOT_RUN'};
}
