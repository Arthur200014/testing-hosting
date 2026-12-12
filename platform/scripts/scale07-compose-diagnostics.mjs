// Diagnostic only. Never return Compose values, dynamic field names, or exception text.
// Known field names below come from compose-go v2.7.1 types, not the input.
const names=s=>s.split(' ');
const rootFields=names('name services networks volumes secrets configs models version include');
const serviceFields=names('profiles annotations attach build develop blkio_config cap_add cap_drop cgroup_parent cgroup cpu_count cpu_percent cpu_period cpu_quota cpu_rt_period cpu_rt_runtime cpus cpuset cpu_shares command configs container_name credential_spec depends_on deploy device_cgroup_rules devices dns dns_opt dns_search dockerfile domainname entrypoint provider environment env_file expose extends external_links extra_hosts group_add gpus hostname healthcheck image init ipc isolation labels label_file links logging log_driver log_opt mem_limit mem_reservation memswap_limit mem_swappiness mac_address models net network_mode networks oom_kill_disable oom_score_adj pid pids_limit platform ports privileged pull_policy read_only restart runtime scale secrets security_opt shm_size stdin_open stop_grace_period stop_signal storage_opt sysctls tmpfs tty ulimits use_api_socket user userns_mode uts volume_driver volumes volumes_from working_dir post_start pre_stop');
const networkFields=names('name driver driver_opts ipam external internal attachable labels enable_ipv4 enable_ipv6');
const volumeFields=names('name driver driver_opts external labels');
const buildFields=names('context dockerfile dockerfile_inline entitlements args ssh labels cache_from cache_to no_cache additional_contexts pull extra_hosts isolation network target secrets shm_size tags ulimits platforms privileged');
const portFields=names('name mode host_ip target published protocol app_protocol');
const mountFields=names('type source target read_only consistency bind volume tmpfs image');
const attachmentFields=names('aliases driver_opts gw_priority interface_name ipv4_address ipv6_address link_local_ips mac_address priority');
const healthFields=names('test timeout interval retries start_period start_interval disable');
const serviceNames=names('db migrate api_a api_b');
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const shape=x=>x===undefined?'MISSING':x===null?'NULL':Array.isArray(x)?'ARRAY':record(x)?'OBJECT':'OTHER';
function inventory(scope,x,known,compared=known){
  const keys=record(x)?Object.keys(x):[];
  return {scope,shape:shape(x),fields:known.filter(k=>keys.includes(k)),unrecognizedFieldCount:keys.filter(k=>!known.includes(k)).length,notComparedFields:known.filter(k=>keys.includes(k)&&!compared.includes(k))};
}
function entries(scope,x,known,compared){
  const a=Array.isArray(x)?x:[],keys=new Set();let invalidEntries=0;
  for(const item of a){if(!record(item)){invalidEntries++;continue;}for(const k of Object.keys(item))keys.add(k);}
  return {scope,shape:shape(x),fields:known.filter(k=>keys.has(k)),unrecognizedFieldCount:[...keys].filter(k=>!known.includes(k)).length,notComparedFields:known.filter(k=>keys.has(k)&&!compared.includes(k)),invalidEntries};
}
// All scopes and reported names are fixed. Environment, commands, labels and
// arbitrary nested values are never traversed. Unknown keys are counted only.
export function resolvedFieldInventory(c){
  const out=[inventory('project',c,rootFields),inventory('services',c?.services,serviceNames),inventory('networks',c?.networks,['default']),inventory('network.default',c?.networks?.default,networkFields),inventory('network.default.ipam',c?.networks?.default?.ipam,names('driver config')),inventory('volumes',c?.volumes,['postgres-data']),inventory('volume.postgres-data',c?.volumes?.['postgres-data'],volumeFields)];
  for(const name of serviceNames){
    const s=c?.services?.[name],p='service.'+name;
    out.push(inventory(p,s,serviceFields),inventory(p+'.build',s?.build,buildFields),inventory(p+'.networks',s?.networks,['default']),inventory(p+'.networks.default',s?.networks?.default,attachmentFields),inventory(p+'.healthcheck',s?.healthcheck,healthFields),entries(p+'.ports',s?.ports,portFields,names('host_ip target published protocol mode')),entries(p+'.volumes',s?.volumes,mountFields,names('type source target read_only volume')));
  }
  return out;
}
// Fixed source-backed neutral-shape probes. These are evidence categories only;
// they cannot admit a config or substitute for strict validation.
const emptyRecord=x=>record(x)&&Object.keys(x).length===0;
function propertyCategory(x,k,match){
  if(!record(x)||!Object.hasOwn(x,k))return 'ABSENT';
  return match(x[k])?'MATCH':'DIFFERENT';
}
function arrayPropertyCategory(a,k,match){
  if(a===undefined)return 'ABSENT';
  if(!Array.isArray(a))return 'DIFFERENT';
  const results=a.map(x=>record(x)?propertyCategory(x,k,match):'DIFFERENT');
  return results.includes('DIFFERENT')?'DIFFERENT':results.includes('MATCH')?(results.includes('ABSENT')?'MIXED':'MATCH'):'ABSENT';
}
export function neutralShapeCategories(c){
  const out=[];
  const add=(scope,category,result)=>out.push({scope,category,result});
  add('network.default','EMPTY_IPAM',propertyCategory(c?.networks?.default,'ipam',emptyRecord));
  for(const name of serviceNames){
    const s=c?.services?.[name],p='service.'+name;
    add(p,'UNSET_ENTRYPOINT_NULL',propertyCategory(s,'entrypoint',x=>x===null));
    if(name==='api_a'||name==='api_b')add(p,'UNSET_COMMAND_NULL',propertyCategory(s,'command',x=>x===null));
    add(p+'.ports','DEFAULT_PORT_MODE',arrayPropertyCategory(s?.ports,'mode',x=>x==='ingress'));
    add(p+'.volumes','EMPTY_NAMED_VOLUME_OPTIONS',arrayPropertyCategory(s?.volumes,'volume',emptyRecord));
  }
  return out;
}
// The strict adapter supplies the same check predicates that it uses for its
// fail-fast gate. Continue only here, and never expose the actual error message.
export function collectResolvedDiagnostics(c,runChecks){
  const failures=[];
  runChecks((scope,category,predicate)=>{
    try{if(!predicate())failures.push({scope,category});}catch{failures.push({scope,category});}
  });
  return {status:'DIAGNOSTIC_ONLY',failures,fields:resolvedFieldInventory(c),neutralShapes:neutralShapeCategories(c)};
}
