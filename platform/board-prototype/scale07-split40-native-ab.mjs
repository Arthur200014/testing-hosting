// Integrated Split40 experiment only. No action on import. The caller retains
// the private DB child and its authoritative same-generation observer, and must
// tear down its own browser/site/journal/DB before publishing final success.
import {spawn} from 'node:child_process';
import {readFile,readdir,readlink,realpath} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createSplit40LaunchBuilder} from './scale07-split40-launch.mjs';
import {terminateOwned,live} from './scale07-owned-lifecycle.mjs';

const origin=Object.freeze({a:'http://127.0.0.1:18081',b:'http://127.0.0.1:18082'});
const ports={a:18081,b:18082};
const read=p=>readFile(p,'utf8');
const need=(v,code)=>{if(!v)throw Error(code);};
const natural=x=>Number.isSafeInteger(x)&&x>=0;
const settings=['capacity','superuserReserved','reserved','roleLimit','databaseLimit'];
async function proc(pid){
  const s=await read('/proc/'+pid+'/stat'), fields=s.slice(s.lastIndexOf(')')+2).split(' ');
  return {ppid:Number(fields[1]),group:Number(fields[2]),born:fields[19]};
}
async function inspectListeners(){
  const out=[];
  for(const name of ['tcp','tcp6'])for(const line of (await read('/proc/net/'+name)).split('\n').slice(1)){
    const row=line.trim().split(/\s+/);
    if(row[3]!=='0A')continue;
    const [address,port]=row[1].split(':');
    if(Object.values(ports).includes(parseInt(port,16)))
      out.push({address,port:parseInt(port,16),inode:row[9],ipv4:name==='tcp'});
  }
  return out;
}
async function ownsListener(pid,inode){
  for(const fd of await readdir('/proc/'+pid+'/fd')){
    try{if(await readlink('/proc/'+pid+'/fd/'+fd)==='socket:['+inode+']')return true;}
    catch(e){if(e.code!=='ENOENT')throw e;}
  }
  return false;
}
async function emptyGroup(group){
  for(const candidate of await readdir('/proc'))if(/^\d+$/.test(candidate)){
    try{if((await proc(candidate)).group===group)return false;}
    catch(e){if(!['ENOENT','ESRCH'].includes(e.code))throw e;}
  }
  return true;
}
function envMatches(actual,expected){
  return Object.keys(actual).length===Object.keys(expected).length&&
    Object.entries(expected).every(([k,v])=>actual[k]===v);
}
function experimentBudget(e){
  need(e?.setupExit===true&&e.ownershipCommitted===true&&typeof e.generation==='string'&&
    /^[a-f0-9]{64}$/.test(e.generation)&&settings.every(k=>natural(e[k]))&&
    [0,12].includes(e.journalLimit),'AB_EVIDENCE');
  const ordinary=e.capacity-e.superuserReserved-e.reserved, margin=20;
  // Charge EF/direct as distinct even though particular audited keys share a
  // pool. Both hosts have no extra maintenance lease. Charge one CLI/admin
  // allowance plus one observer against all three limits; no other consumers.
  const allowed=Math.min(ordinary-margin,e.roleLimit,e.databaseLimit);
  const poolMax=Math.min(66,Math.floor((allowed-e.journalLimit-2)/4));
  need(poolMax>=1,'AB_BUDGET');
  return Object.freeze({ordinary,margin,poolMax,peakBound:4*poolMax+e.journalLimit+2});
}

export async function runSplit40AB({roster,ownershipReadback,launchBase,signal,dbEvidence,census,load,size=40}){
  need(process.platform==='linux'&&signal instanceof AbortSignal&&typeof census==='function'&&typeof load==='function','AB_INTERFACE');
  signal.throwIfAborted();
  const evidence=Object.freeze({...dbEvidence}),budget=experimentBudget(evidence);
  const prep=createSplit40LaunchBuilder(launchBase,size);
  const policy=Object.fromEntries(['a','b'].map(role=>[role,prep({role,roster,ownershipReadback,poolMax:budget.poolMax,testAdmission:false})]));
  const revision=policy.a.receipt.revision;
  need(/^[a-f0-9]{64}$/.test(revision)&&revision===policy.b.receipt.revision&&Object.values(policy).every(p=>p.receipt.declaredMaintenanceLease===0),'AB_ROUTE_OR_LEASE');
  const children=[],byRole=new Map(),sample={count:0,peakClients:0},ctl=new AbortController();
  const activeSignal=AbortSignal.any([signal,ctl.signal]);
  async function observe(upper){
    const row=await census();
    need(row&&row.generation===evidence.generation&&settings.every(k=>row[k]===evidence[k])&&
      row.foreign===0&&natural(row.clients)&&row.clients<=upper,'AB_CENSUS');
    sample.count++;sample.peakClients=Math.max(sample.peakClients,row.clients);
    return row.clients;
  }
  async function assertHost(role,{allowUnbound=false}={}){
    const {c,file,env,dll,born}=byRole.get(role);
    need(live(c),'AB_EXIT_EARLY');
    const info=await proc(c.pid);
    need(info.ppid===process.pid&&info.group===c.pid&&info.born===born&&
      await realpath('/proc/'+c.pid+'/exe')===file&&await realpath('/proc/'+c.pid+'/cwd')===dirname(dll),'AB_PID_IDENTITY');
    const args=(await read('/proc/'+c.pid+'/cmdline')).split('\0').filter(Boolean);
    const actualEnv=Object.fromEntries((await read('/proc/'+c.pid+'/environ')).split('\0').filter(Boolean).map(s=>[s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));
    need(args.length===2&&args[0]===file&&args[1]===dll&&envMatches(actualEnv,env)&&
      env.ASPNETCORE_ENVIRONMENT==='IntegrationTests'&&env.DOTNET_ENVIRONMENT==='IntegrationTests'&&
      env.WorkspaceActivation__TestAdmission==='false'&&env.URLS===origin[role]&&env.ASPNETCORE_URLS===origin[role],'AB_ACTUAL_CONFIG');
    const sockets=(await inspectListeners()).filter(x=>x.port===ports[role]);
    if(allowUnbound&&!sockets.length)return false;
    need(sockets.length===1&&sockets[0].ipv4&&sockets[0].address==='0100007F'&&
      await ownsListener(c.pid,sockets[0].inode),'AB_LISTENER_OWNERSHIP');
    const maps=await read('/proc/'+c.pid+'/maps');
    const privateShared=join(dirname(file),'shared');
    const paths=maps.split('\n').map(l=>l.match(/\s(\/.*)$/)?.[1]).filter(Boolean);
    need(paths.includes(join(privateShared,'Microsoft.NETCore.App','10.0.16','libcoreclr.so'))&&
      paths.filter(p=>/\/shared\/Microsoft\.(?:NETCore|AspNetCore)\.App\//.test(p))
        .every(p=>['Microsoft.NETCore.App','Microsoft.AspNetCore.App'].some(name=>p.startsWith(join(privateShared,name,'10.0.16')+'/'))),'AB_RUNTIME_ORIGIN');
    return true;
  }
  async function start(role){
    activeSignal.throwIfAborted();
    const [file,args,opts]=policy[role].privateSpawnArguments();
    need(file===join(launchBase.privateRoot,'sdk','dotnet')&&opts.shell===false&&args.length===1&&
      !(await inspectListeners()).some(x=>x.port===ports[role]),'AB_START_BINDING');
    const c=spawn(file,args,{...opts,stdio:'ignore',detached:true});
    children.push(c);
    await new Promise((ok,bad)=>{c.once('spawn',ok);c.on('error',()=>{c.failed=true;bad(Error('AB_SPAWN'));});});
    byRole.set(role,{c,file,dll:args[0],env:opts.env,born:(await proc(c.pid)).born});
    for(let i=0;i<60;i++){
      activeSignal.throwIfAborted();
      if(await assertHost(role,{allowUnbound:true})){
        let ready=true;
        for(const path of ['/health/migrations','/health/ready']){
          let r;try{r=await fetch(origin[role]+path,{redirect:'manual',signal:AbortSignal.any([activeSignal,AbortSignal.timeout(1000)])});}
          catch(e){activeSignal.throwIfAborted();if(e.name!=='TimeoutError'&&e.cause?.code!=='ECONNREFUSED')throw Error('AB_READY_REQUEST');}
          if(r){await r.body?.cancel();need(r.ok||r.status===503,'AB_READY_HTTP_'+r.status);}
          if(!r?.ok){ready=false;break;}
        }
        if(ready){await assertHost(role);return;}
      }
      await delay(500,undefined,{signal:activeSignal});
    }
    throw Error('AB_READY_TIMEOUT');
  }
  let pending=null,monitor=null,monitorFailure,loadReceipt,clientDrain=null;
  async function established(){
    let n=0;for(const net of ['tcp','tcp6'])for(const line of (await read('/proc/net/'+net)).split('\n').slice(1)){
      const f=line.trim().split(/\s+/);if(f[3]==='01'&&[ports.a,ports.b].includes(parseInt(f[1].split(':')[1],16)))n++;
    }return n;
  }
  // All observer calls, including the periodic check and workload boundary
  // checks, are single-flight. Include an independent check before/after load.
  function checkLive(){
    activeSignal.throwIfAborted();
    if(!pending){
      pending=(async()=>{await assertHost('a');await assertHost('b');await observe(budget.peakBound-1);})()
        .finally(()=>{pending=null;});
    }
    return pending;
  }
  try{
    need((await inspectListeners()).length===0,'AB_PRESET_LISTENER');
    need(await observe(0)===0,'AB_SETUP_NOT_DRAINED');
    await start('a');
    await observe(2*budget.poolMax+1);
    await start('b');
    await observe(4*budget.poolMax+1); // journal not opened before launch
    await checkLive();
    monitor=(async()=>{
      try{while(!activeSignal.aborted){await delay(1000,undefined,{signal:activeSignal});await checkLive();}}
      catch(e){if(!activeSignal.aborted){monitorFailure=/^AB_[A-Z0-9_]+$/.test(e.message)?e.message:'AB_MONITOR';ctl.abort(Error(monitorFailure));}}
    })();
    console.log('SPLIT'+size+'_AB_READY '+JSON.stringify({generation:evidence.generation,revision,budget,journalLimit:evidence.journalLimit}));
    loadReceipt=await load({checkLive,signal:activeSignal,origins:origin,revision,poolMax:budget.poolMax});
    need(!monitorFailure,'AB_MONITOR');activeSignal.throwIfAborted();await checkLive();
    // Workload and published HTTP responses have settled; allow idle HTTP keepalives
    // to expire, then verify actual TCP drainage while BOTH owned hosts still run.
    const expiry=Date.now()+15000;do{
      clientDrain=await established();if(!clientDrain)break;
      await delay(200,undefined,{signal:activeSignal});
    }while(Date.now()<expiry);need(clientDrain===0,'AB_CLIENT_SOCKETS_REMAIN');await checkLive();
  }finally{
    ctl.abort();await monitor;await pending?.catch(()=>{});
    let clean=true;
    for(const c of children.toReversed()){
      try{
        const r=await terminateOwned(c,children,'graceful');
        if(!r.clean||r.fallback||!r.gone||!await emptyGroup(c.pid))clean=false;
      }catch{clean=false;}
    }
    const deadline=Date.now()+5000;let drained=false;
    do{
      const n=await observe(budget.peakBound-1);
      if(!n){drained=true;break;}
      await delay(150);
    }while(Date.now()<deadline);
    need(clean&&drained&&(await inspectListeners()).length===0,'AB_CLEANUP');
  }
  return {status:'AB_LOAD_RETURNED_AND_DRAINED',runtimeAdmission:'NO_PRODUCTION_CLAIM',
    revision,establishedClientsBeforeStop:clientDrain,selection:'MAXIMUM_TEST_POOL_WITHIN_EXPLICIT_CONSERVATIVE_BUDGET',budget,
    census:{...sample,remaining:0},load:loadReceipt};
}
