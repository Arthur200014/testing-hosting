// Real observation is deliberately separate from the simulation witness/admission.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
const flags=['privateSocket','privateState','processBound','rootless','fresh','stopped','stateDisposed','daemonAttempted'];
const stages=['PREREQUISITES','PRIVATE_STATE','START','OBSERVE','CLEANUP','COMPLETE'];
const reasons=new Set('UNPROVEN UNPRIVILEGED_LINUX_REQUIRED RUNNER_UNPROVEN ROOTLESS_SCRIPT_MISSING DOCKERD_MISSING CONTAINERD_MISSING UIDMAP_MISSING GIDMAP_MISSING ROOTLESSKIT_MISSING TOOL_PROVENANCE_UNPROVEN SUBORDINATE_MAPPING_UNPROVEN ENGINE_VERSION_MISMATCH SOCKET_COLLISION NAMESPACE_UNPROVEN PROCESS_CHANGED DAEMON_NOT_READY SOCKET_UNPROVEN SHARED_SOCKET PEER_PROCESS_UNPROVEN API_UNPROVEN ENDPOINT_INVALID DAEMON_INFO_UNPROVEN INVENTORY_UNPROVEN DAEMON_ARGUMENTS_UNPROVEN PIDFILE_UNPROVEN PRIVATE_CONTAINERD_UNPROVEN DAEMON_ID_UNPROVEN INTERRUPTED CLEANUP_UNPROVEN NONE'.split(' '));
const nums=['supervisorPid','initPid','initStartTicks','peerPid','peerStartTicks','socketDevice','socketInode'];
const keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&isDeepStrictEqual(Object.keys(o).sort(),[...k].sort());
const need=ok=>{if(!ok)throw Error('OBSERVATION_UNPROVEN');};
export function verifyObservedDaemonFacts(r){
  need(keys(r,['status','stage','reason','runtimeAdmission','soleWriter','volumeRemoval','servicesStarted','binding','termination',...flags]));
  need(r.runtimeAdmission==='BLOCKED'&&r.soleWriter==='NOT_PROVEN'&&r.volumeRemoval==='BLOCKED'&&r.servicesStarted===0&&stages.includes(r.stage)&&reasons.has(r.reason)&&flags.every(k=>typeof r[k]==='boolean'));
  need(['NOT_RUN','GRACEFUL','OWNED_SCOPE_SIGNALLED','UNPROVEN'].includes(r.termination));
  need(!r.stateDisposed||!r.daemonAttempted||r.stopped);
  if(r.binding!==null){
    const b=r.binding;need(keys(b,['engine','api','daemonIdHash',...nums])&&b.engine==='28.0.4'&&b.api==='1.48'&&typeof b.daemonIdHash==='string'&&/^[a-f0-9]{64}$/.test(b.daemonIdHash)&&nums.every(k=>Number.isSafeInteger(b[k])&&b[k]>0));
    need(b.supervisorPid!==b.initPid&&b.supervisorPid!==b.peerPid);
  }
  if(r.status==='OBSERVED_DAEMON_LIFECYCLE')need(r.stage==='COMPLETE'&&r.reason==='NONE'&&r.binding!==null&&flags.every(k=>r[k])&&['GRACEFUL','OWNED_SCOPE_SIGNALLED'].includes(r.termination));
  else need(r.status==='BLOCKED'&&r.stage!=='COMPLETE'&&r.reason!=='NONE');
  return Object.freeze({...r});
}
// No alternate executable, custom args, socket/context override or live backend.
export function runObservedDaemonProbe(){
  const script=fileURLToPath(new URL('./scale07-daemon-facts.py',import.meta.url));
  const env=Object.fromEntries(['GITHUB_ACTIONS','RUNNER_ENVIRONMENT','RUNNER_OS','GITHUB_RUN_ATTEMPT'].filter(k=>typeof process.env[k]==='string').map(k=>[k,process.env[k]]));
  const p=spawnSync('/usr/bin/python3',['-I','-B',script,'--one-shot'],{env:{...env,PATH:'/usr/bin:/bin',LANG:'C'},encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:110000,killSignal:'SIGTERM',maxBuffer:65536});
  need(!p.error&&[0,1].includes(p.status));
  let r;try{r=verifyObservedDaemonFacts(JSON.parse(p.stdout));}catch{throw Error('OBSERVATION_UNPROVEN');}
  need((p.status===0)===(r.status==='OBSERVED_DAEMON_LIFECYCLE'));
  // Only fixed-schema observations, no config, paths, raw process output or credentials.
  return r;
}
