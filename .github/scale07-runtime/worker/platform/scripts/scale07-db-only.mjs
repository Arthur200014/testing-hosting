// SCALE-07 pre-migration, single DB only. No Docker CLI, socket, credentials,
// launches, migrations or implicit transport. The private supervisor supplies
// one serialized in-process reader, bound to its fresh live lease. It must
// independently guard peer, lifetime, receipts and cleanup on every operation.
// This observer may reject a transition, never authorize one on its own.
import {isDeepStrictEqual as same} from 'node:util';
import {verifyFixture} from './scale07-two-instance-offline.mjs';
import {readDatabase,verifyOwned} from './scale07-compose-adapter.mjs';

// linux/amd64 config IID, not the registry index or manifest digest.
// docker.io/library/postgres:17.12-alpine manifest sha256:a47ffc115cc828d446c940effea9911ff81d845434449b821e260fbeab6bbf11.
const image='sha256:7ca836c067afa3803fd1bdfe759372265d0b1918a1cae475a16f4490034b3408';
export {image as postgresImage,argv as observerArgv};
const id=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const keys=(x,fields)=>object(x)&&same(Object.keys(x).sort(),[...fields].sort());
const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&Date.parse(x)>0;
const positive=x=>Number.isSafeInteger(x)&&x>0;
const once=new WeakSet(),active=new Set();
function requireFact(ok){if(!ok)throw Error('UNVERIFIED');}
const exact=(x,y)=>requireFact(same(x,y));

// One backend, one snapshot, no arbitrary SQL or path. The probe itself must
// be local psql on the fixture DB. Even one other client must match the health
// probe's local DB/user/application. An application name is not proof of origin.
const sql=[
  "SELECT json_build_object('database',current_database(),'user',current_user,",
  "'capacity',current_setting('max_connections')::int,",
  "'superuserReserved',current_setting('superuser_reserved_connections')::int,",
  "'reserved',current_setting('reserved_connections')::int,",
  "'otherClientBackends',count(*) FILTER (WHERE pid<>pg_backend_pid()),",
  "'observerBackends',count(*) FILTER (WHERE pid=pg_backend_pid() AND application_name='psql'",
  "AND datname='platform_tests' AND usename='platform_tests' AND client_addr IS NULL AND client_port=-1),",
  "'healthBackends',count(*) FILTER (WHERE pid<>pg_backend_pid() AND application_name='pg_isready'",
  "AND datname='platform_tests' AND usename='platform_tests' AND client_addr IS NULL AND client_port=-1))",
  "FROM pg_catalog.pg_stat_activity WHERE backend_type='client backend'"
].join(' ');
const argv=Object.freeze(['psql','-X','-v','ON_ERROR_STOP=1','-At','-U','platform_tests','-d','platform_tests','-c',sql]);

function verifyReadout(raw){
  requireFact(typeof raw==='string'&&raw.length<=1024);
  // PostgreSQL emits one flat json_build_object with the fixed fields above.
  // Reject duplicate members before JSON.parse could hide a second count.
  const fields=['database','user','capacity','superuserReserved','reserved','otherClientBackends','observerBackends','healthBackends'];
  exact([...raw.matchAll(/"([^"\\]+)"\s*:/g)].map(x=>x[1]),fields);
  requireFact(!raw.includes('\\')&&(raw.match(/:/g)??[]).length===fields.length);
  const row=JSON.parse(raw);
  requireFact(keys(row,fields)&&row.observerBackends===1&&[0,1].includes(row.otherClientBackends)
    &&row.healthBackends===row.otherClientBackends);
}

function env(items){
  requireFact(Array.isArray(items));
  const result=new Map();
  for(const entry of items){
    requireFact(typeof entry==='string');
    const at=entry.indexOf('='),key=entry.slice(0,at);
    requireFact(at>0&&/^[A-Z_0-9]+$/.test(key)&&!result.has(key));
    result.set(key,entry.slice(at+1));
  }
  return result;
}

function checkConfig(fixture,r,s){
  const {name,services:{db}}=fixture.compose,net=name+'_default';
  const {container:c,network:n,volume:v,postgres:p}=s;
  for(const [kind,x,rct] of [['container',c,r.db],['network',n,r.network],['volume',v,r.volume]]){
    verifyOwned(name,kind,x,rct);
    const labels=kind==='container'?x.Config.Labels:x.Labels;
    requireFact(labels['tas.scale07.receipt']===rct.token);
  }
  requireFact(p.Id===image&&p.Os==='linux'&&p.Architecture==='amd64'&&c.Image===image&&c.Config.Image===db.image);
  exact(p.Config.Cmd,['postgres']);
  exact(p.Config.Entrypoint,['docker-entrypoint.sh']);
  exact(c.Config.Cmd,db.command);
  exact(c.Config.Entrypoint,p.Config.Entrypoint);
  const base=env(p.Config.Env);
  exact([...base.keys()].sort(),['DOCKER_PG_LLVM_DEPS','GOSU_VERSION','LANG','PATH','PGDATA','PG_MAJOR','PG_SHA256','PG_VERSION']);
  requireFact(base.get('PG_VERSION')==='17.12'&&base.get('PG_MAJOR')==='17'&&base.get('PGDATA')==='/var/lib/postgresql/data');
  exact(env(c.Config.Env),new Map([...base,...Object.entries(db.environment)]));
  const h=c.HostConfig,st=c.State,health=st.Health;
  requireFact(st.Status==='running'&&st.Running===true&&st.Paused===false&&st.Restarting===false
    &&st.Dead===false&&st.OOMKilled===false&&st.Pid===r.db.pid&&st.StartedAt===r.db.startedAt
    &&c.RestartCount===0&&health.Status==='healthy'&&health.FailingStreak===0
    &&Array.isArray(health.Log)&&health.Log.at(-1)?.ExitCode===0
    &&Date.parse(health.Log.at(-1).End)>=Date.parse(st.StartedAt));
  exact(c.Config.Healthcheck,{Test:db.healthcheck.test,Interval:3e9,Timeout:3e9,Retries:20,StartPeriod:5e9});
  requireFact(h.Privileged===false&&h.RestartPolicy?.Name==='no'&&h.NetworkMode===net&&!h.PidMode
    &&!h.PublishAllPorts&&!h.CapAdd?.length&&!h.Devices?.length&&!h.Binds?.length&&!h.VolumesFrom?.length
    &&!h.IpcMode?.startsWith('container:')&&!Object.keys(h.Tmpfs??{}).length);
  requireFact(v.Scope==='local'&&v.Mountpoint===r.volume.mountpoint&&c.Mounts.length===1);
  const mount=c.Mounts[0];
  requireFact(mount.Type==='volume'&&mount.Name===v.Name&&mount.RW===true&&mount.Driver==='local'
    &&mount.Source===v.Mountpoint&&mount.Destination==='/var/lib/postgresql/data');
  const port={'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'15439'}]};
  exact(h.PortBindings,port);
  exact(c.NetworkSettings.Ports,port);
  requireFact(n.Driver==='bridge'&&n.Scope==='local'&&n.Internal===false&&n.Attachable===false&&n.Ingress===false
    &&keys(n.Containers,[c.Id])&&keys(c.NetworkSettings.Networks,[net]));
  const endpoint=c.NetworkSettings.Networks[net],other=n.Containers[c.Id];
  requireFact(endpoint.NetworkID===n.Id&&id(endpoint.EndpointID)&&endpoint.EndpointID===other.EndpointID
    &&other.Name===c.Name.slice(1)&&Array.isArray(endpoint.Aliases)&&endpoint.Aliases.includes('test-db'));
}

function checkProcesses(top,r,db){
  // Engine GET /containers/<db>/top?ps_args=-eo+pid,ppid,args. No shell.
  // Take both censuses outside the observer. An overlapping startup script,
  // client, health command or unrecognised worker makes this sample unusable.
  requireFact(['ARGS','COMMAND','CMD'].some(title=>same(top.Titles,['PID','PPID',title])));
  const workers=new Set(['checkpointer','background writer','walwriter','autovacuum launcher','logical replication launcher']);
  const pids=new Set();
  for(const row of top.Processes){
    requireFact(Array.isArray(row)&&row.length===3&&row.every(x=>typeof x==='string')
      &&[row[0],row[1]].every(x=>/^[1-9]\d*$/.test(x)&&positive(Number(x))));
    const pid=Number(row[0]),parent=Number(row[1]),command=row[2].trim();
    requireFact(!pids.has(pid)&&pid!==parent);
    pids.add(pid);
    if(pid===r.db.pid)exact(command,db.command.join(' '));
    else requireFact(parent===r.db.pid&&command.startsWith('postgres: ')&&workers.delete(command.slice(10)));
  }
  requireFact(pids.has(r.db.pid)&&!workers.size);
}

function checkReceipts(r,project){
  requireFact(keys(r,['db','network','volume'])&&Object.values(r).every(x=>x.project===project&&id(x.token))
    &&new Set(Object.values(r).map(x=>x.token)).size===3&&id(r.db.id)&&id(r.network.id)&&r.network.id!==r.db.id
    &&r.db.service==='db'&&positive(r.db.pid)&&stamp(r.db.startedAt)&&stamp(r.volume.createdAt)
    &&r.volume.name===project+'_postgres-data'&&typeof r.volume.mountpoint==='string'
    &&/^\/(?:[A-Za-z0-9._-]+\/)+scale07-[a-z0-9_]{8}\/data\/volumes\/[^/]+\/_data$/.test(r.volume.mountpoint)
    &&!r.volume.mountpoint.split('/').some(x=>x==='.'||x==='..')
    &&r.volume.mountpoint.endsWith('/data/volumes/'+r.volume.name+'/_data'));
}

// read(request) is the private supervisor's fixed capability, never localRunner.
// Inspect and top yield decoded Engine documents; lists yield complete decoded rows
// (including stopped containers); psql returns its create ID, inspected process,
// stdout and stderr. The private transport must serialize and bound its lifetime.
// No credentials, receipt tokens, URLs or caller-provided command cross this interface.
export async function observeDbOnly(fixture,receipts,read){
  let reason='DB_SCOPE',locked;
  try{
    requireFact(typeof read==='function'&&!once.has(read));
    once.add(read); // no re-entry or retries on the same transport, including errors
    const f=structuredClone(fixture),r=structuredClone(receipts),project=f.compose.name;
    const plan=verifyFixture(f).phases.find(x=>x.phase==='migration');
    checkReceipts(r,project);
    requireFact(plan.allocated===49&&plan.ordinary===97&&plan.remaining===48);
    requireFact(!active.has(r.db.id));
    locked=r.db.id;
    active.add(locked);
    // Never race an orphaned observer against cleanup. The lease holder owns
    // cancellation and must terminate in-flight I/O within the given deadline.
    let expiry=performance.now()+15000;
    const ask=async fields=>{
      const timeoutMs=Math.min(5000,Math.floor(expiry-performance.now()));
      requireFact(timeoutMs>0);
      const reply=await read(Object.freeze({project,...fields,timeoutMs}));
      requireFact(performance.now()<expiry);
      return structuredClone(reply);
    };
    const census=async()=>{
      for(const [resource,key] of [['container',r.db.id],['network',r.network.id],['volume',r.volume.name]]){
        for(const filter of ['label','name','unfiltered']){
          let rows=await ask({op:'list',resource,filter,all:true});
          if(resource==='network'&&filter==='unfiltered'){
            requireFact(Array.isArray(rows)&&rows.length===3&&new Set(rows.map(n=>n.Id)).size===3
              &&rows.some(n=>n.Name==='host'&&n.Driver==='host'&&id(n.Id))
              &&rows.some(n=>n.Name==='none'&&n.Driver==='null'&&id(n.Id)));
            rows=rows.filter(n=>!['host','none'].includes(n.Name));
          }
          requireFact(Array.isArray(rows)&&rows.length===1);
          const member=rows[0];
          requireFact((resource==='volume'?member.Name:member.Id)===key
            &&member.Labels?.['com.docker.compose.project']===project
            &&member.Labels?.['tas.scale07.receipt']===r[resource==='container'?'db':resource].token);
        }
      }
      const inspect=(resource,key)=>ask({op:'inspect',resource,key});
      const postgres=await inspect('image',image),network=await inspect('network',r.network.id),
        volume=await inspect('volume',r.volume.name),container=await inspect('container',r.db.id);
      checkConfig(f,r,{postgres,network,volume,container});
      const top=await ask({op:'top',key:r.db.id,psArgs:'-eo pid,ppid,args'});
      checkProcesses(top,r,f.compose.services.db);
      const {Config,HostConfig,Mounts,NetworkSettings,State:{Pid,StartedAt}}=container;
      return {container,stable:{Config,HostConfig,Mounts,NetworkSettings,Pid,StartedAt,network,volume,
        workers:top.Processes.map(row=>row.map(x=>x.trim())).sort((a,b)=>Number(a[0])-Number(b[0]))}};
    };
    reason='DB_BEFORE_OBSERVER';
    const before=await census();
    exact(receipts,r);
    exact(fixture,f);
    reason='DB_OBSERVER';
    let observed;
    try{
      observed=await readDatabase(project,r.db,async()=>before.container,async()=>{
        const probe=await ask({op:'psql',key:r.db.id,argv});
        const x=probe.inspect;
        requireFact(id(probe.id)&&probe.id!==r.db.id&&probe.id===x.ID&&x.ContainerID===r.db.id
          &&x.Running===false&&x.ExitCode===0&&x.OpenStdout===true&&x.OpenStderr===true
          &&x.OpenStdin===false&&x.ProcessConfig.tty===false&&x.ProcessConfig.privileged===false
          &&x.ProcessConfig.entrypoint===argv[0]&&probe.stderr==='');
        exact(x.ProcessConfig.arguments,argv.slice(1));
        verifyReadout(probe.stdout);
        return probe.stdout;
      });
    }finally{
      // A broken stream or ambiguous exec result must not skip the read-only
      // second census. Still subject to the supervisor's original lease.
      reason='DB_AFTER_OBSERVER';
      expiry=performance.now()+5000;
      const after=await census();
      exact(before.stable,after.stable);
      exact(receipts,r);
      exact(fixture,f);
      reason='DB_OBSERVER';
    }
    return Object.freeze({stage:'before-migration',...observed,ordinarySlots:plan.ordinary,
      declaredWithMargin:plan.allocated,declaredRemaining:plan.remaining,source:'DB_INPUT_CONSISTENCY_ONLY',
      runtimeAdmission:'BLOCKED',continuousExclusivity:'NOT_PROVEN'});
  }catch{
    // Do not surface arbitrary Engine replies, SQL errors or generated credentials.
    throw Error(reason);
  }finally{
    if(locked)active.delete(locked);
  }
}
