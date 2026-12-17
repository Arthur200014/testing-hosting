'use strict';
// CI only: no SDK hooks, tokens, provider secrets, or room names are returned.
const a=require('node:assert/strict');
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const https=require('node:https');
const http=require('node:http');
const p=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createHash,createHmac}=require('node:crypto');
const ORIGIN='video-preview.tas.test', MEDIA='media.tas.test';
const METRIC='livekit_node_twirp_request_status';
const ROOM=/^tas-live-preview-[0-9a-f]{64}$/;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TOKEN=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const READY=Buffer.from('SA08_SHIPPED_BOTH_MEDIA_READY\n');
const PROCEED='SA08_SHIPPED_END_PROCEED\n';
const hash=s=>createHash('sha256').update(s).digest('hex');
const compact=id=>id.replaceAll('-','');
const methods=['ListRooms','CreateRoom','DeleteRoom'];

function parseMetrics(raw) {
  a.ok(raw.split('\n').includes('# TYPE '+METRIC+' counter'));
  const counters=Object.fromEntries(methods.map(k=>[k,{all:0,ok:0}]));
  let node;const series=new Set();
  for(const line of raw.split('\n')){
    if(!line.startsWith(METRIC+'{'))continue;
    const match=line.match(/^livekit_node_twirp_request_status\{([^{}]*)\} ([0-9]+)$/);
    a.ok(match);
    const labels={};
    for(const pair of match[1].split(',')){
      const m=pair.match(/^([a-z_]+)="([a-zA-Z0-9_.:-]*)"$/);
      a.ok(m&&!Object.hasOwn(labels,m[1]));labels[m[1]]=m[2];
    }
    a.deepEqual(Object.keys(labels).sort(),['code','method','node_id','node_type','service','status']);
    a.ok(labels.node_id&&labels.node_type);
    node??=labels.node_id+':'+labels.node_type;
    a.equal(labels.node_id+':'+labels.node_type,node);
    if(labels.service!=='RoomService'||!Object.hasOwn(counters,labels.method))continue;
    const key=labels.method+':'+labels.status+':'+labels.code;
    a.ok(!series.has(key));series.add(key);
    const val=Number(match[2]);
    a.ok(Number.isSafeInteger(val)&&val>=0&&val<1_000_000);
    counters[labels.method].all+=val;
    if(labels.status==='200'&&labels.code==='') counters[labels.method].ok+=val;
  }
  a.ok(node&&counters.ListRooms.ok>0);
  return {node,counters};
}

function delta(before,after,method,total) {
  a.equal(after.node,before.node);
  for(const k of methods)for(const label of ['all','ok'])a.ok(after.counters[k][label]>=before.counters[k][label]);
  for(const label of ['all','ok'])a.equal(after.counters[method][label]-before.counters[method][label],total);
}
function managementToken(key,secret,now=Math.floor(Date.now()/1000)) {
  a.match(key,/^sa08_[0-9a-f]{24}$/); a.match(secret,/^[0-9a-f]{64}$/);
  const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const plain=enc({alg:'HS256',typ:'JWT'})+'.'+enc({iss:key,sub:'tas-stock-observe-readonly',nbf:now,exp:now+20,video:{roomList:true}});
  return plain+'.'+createHmac('sha256',secret).update(plain).digest('base64url');
}
function expectedBinding(uuid,workspace,row) {
  for(const id of [uuid,workspace,row])a.match(id,UUID);
  const binding='livekit-observed-v1:'+hash(MEDIA+':'+compact(uuid));
  const room='tas-live-preview-'+hash(compact(workspace)+':tas:'+compact(row)+':generation:1:'+binding);
  return {binding,room,marker:'tas-observed:'+hash(binding+':'+room)};
}
function request(client,options,payload,max) {
  return new Promise((resolve,reject)=>{
    const r=client.request({...options,signal:AbortSignal.timeout(6500)},response=>{
      const data=[];let len=0;
      response.on('error',reject);
      response.on('aborted',()=>reject(Error('INCOMPLETE_LOCAL_RESPONSE')));
      response.on('data',b=>{
        len+=b.length;if(len>max)response.destroy(Error('LOCAL_RESPONSE_TOO_LARGE'));else data.push(b);
      });
      response.on('end',()=>resolve({status:response.statusCode,type:response.headers['content-type']||'',body:Buffer.concat(data)}));
    });
    r.on('error',reject);r.end(payload);
  });
}
function jsonWire(x,status) {
  a.equal(x.status,status);
  a.match(x.type,/^application\/json(?:\s*;|$)/i);
  const v=JSON.parse(x.body.toString('utf8'));
  a.ok(v&&typeof v==='object'&&!Array.isArray(v));
  return v;
}
async function privateJson(file,max=8192){
  const f=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const st=await f.stat();
    a.ok(st.isFile()&&(st.mode&0o777)===0o600&&st.uid===process.getuid()&&st.size>0&&st.size<=max);
    const data=await f.readFile();a.ok(data.length>0&&data.length<=max);
    return JSON.parse(data.toString('utf8'));
  }finally{await f.close();}
}
function phase(work,label){return fs.writeFile(p.join(work,'phase'),label+'\n',{mode:0o600})}
function closeControlledPipe(child,fn) {
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('PIPE_CONFIRMATION_TIMEOUT')),115000);
    let offset=0,admitted=false,granted=false;
    const exited=once(child,'exit');
    child.on('error',reject);
    child.stdin.on('error',reject);
    child.stdout.on('data',data=>{
      if(admitted||!Buffer.isBuffer(data)||data.length>READY.length-offset||!data.equals(READY.subarray(offset,offset+data.length))){
        reject(Error('UNEXPECTED_CHILD_STDOUT'));return;
      }
      offset+=data.length;
      if(offset===READY.length){
        admitted=true;
        void Promise.resolve().then(fn).then(()=>{granted=true;child.stdin.end(PROCEED);}).catch(reject);
      }
    });
    Promise.all([exited,once(child.stdout,'end')]).then(([[code,signal]])=>{
      if(code!==0||signal||!admitted||!granted)reject(Error('BROWSER_NOT_CONFIRMED'));else resolve();
    },reject).finally(()=>clearTimeout(timer));
  });
}

const SQL="SELECT COALESCE(json_agg(r), '[]'::json)::text FROM (SELECT session_id, provider_key, room_id, generation, state, (ended_at IS NOT NULL) AS ended, idempotency_key, class_id, (SELECT count(*) FROM tas_video_sa08.call_participants p WHERE p.workspace_id=c.workspace_id AND p.session_id=c.session_id AND p.generation=1 AND p.role=1) AS teachers, (SELECT count(*) FROM tas_video_sa08.call_participants p WHERE p.workspace_id=c.workspace_id AND p.session_id=c.session_id AND p.generation=1 AND p.role=2) AS pupils FROM tas_video_sa08.call_sessions c WHERE workspace_id=:'workspace'::uuid AND lesson_id=:'lesson'::uuid) r;";
async function getSqlRows(env,seed) {
  const bin=env.SA08_PSQL;
  a.equal(bin,'/usr/lib/postgresql/16/bin/psql');
  a.match(seed.workspaceId,UUID);a.match(seed.lessonId,UUID);
  const child=spawn(bin,['-XAt','--set=ON_ERROR_STOP=1','--set=workspace='+seed.workspaceId,'--set=lesson='+seed.lessonId,'--file=-'],{
    env:{PATH:env.PATH,HOME:env.HOME,PGHOST:'127.0.0.1',PGPORT:'27433',PGUSER:'tas_product_observer',
      PGDATABASE:'tas_product_calls',PGPASSWORD:env.TAS_SA08_OBSERVER_PASSWORD,PGSSLMODE:'verify-full',
      PGSSLROOTCERT:env.SSL_CERT_FILE,PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=3500',
      PGCONNECT_TIMEOUT:'4'},stdio:['pipe','pipe','ignore'],signal:AbortSignal.timeout(6500)
  });
  child.stdin.on('error',()=>{});
  const outcome=once(child,'exit');
  child.stdin.end(SQL+'\n');
  const data=[];let length=0;
  for await(const bytes of child.stdout){
    length+=bytes.length;if(length>8192){child.kill('SIGKILL');throw Error('SQL_RESPONSE_TOO_LARGE');}data.push(bytes);
  }
  const [code]=await outcome;a.equal(code,0);
  const raw=JSON.parse(Buffer.concat(data).toString('utf8'));a.ok(Array.isArray(raw));
  return raw;
}
async function main() {
  const e=process.env, work=e.WORK;
  a.ok(e.TAS_SA08_SHIPPED_ORDINARY_CLOSE==='1'&&p.isAbsolute(work));
  const own=await fs.readlink('/proc/self/ns/net');
  a.ok(/^net:\[\d+\]$/.test(own)&&/^net:\[\d+\]$/.test(e.PARENT_NETNS)&&own!==e.PARENT_NETNS);
  a.match(e.TAS_SA08_OBSERVER_PASSWORD,/^[a-f0-9]{48}$/);
  a.match(e.TAS_SA08_OBSERVED_DEPLOYMENT,UUID);
  const seed=await privateJson(p.join(work,'synthetic-fixture.json'));
  for(const k of ['workspaceId','lessonId','groupId'])a.match(seed[k],UUID);
  a.match(seed.teacherEmail,/^synthetic-night-[a-f0-9]{16}@qa\.invalid$/);
  a.match(seed.pupilLogin,/^sa08-[a-f0-9]{12}$/);
  for(const v of [seed.teacherPassword,seed.pupilPassword])a.match(v,/^Synthetic-[a-f0-9]{48}$/);
  a.equal(e.SSL_CERT_FILE,p.join(work,'private-certs/ca.crt'));
  const ca=await fs.readFile(e.SSL_CERT_FILE);
  async function post(host,route,body,token){
    a.ok(host===ORIGIN||host===MEDIA);a.ok(route.startsWith('/')&&!route.includes('?')&&!route.includes('#'));
    const bytes=Buffer.from(JSON.stringify(body));
    return await request(https,{hostname:host,port:443,servername:host,path:route,method:'POST',ca,agent:false,
      headers:{'Content-Type':'application/json','Content-Length':bytes.length,...token&&{Authorization:'Bearer '+token}}},bytes,65536);
  }
  async function permits(){
    const entries=await Promise.all([['teacher',teacher],['student',pupil]].map(async ([role,token])=>{
      const out=jsonWire(await post(ORIGIN,'/api/v1/'+role+'/board-prototype/lessons/'+seed.lessonId+'/permit',null,token),200);
      a.equal(out.board,'lesson-'+compact(seed.lessonId));a.ok(typeof out.sceneKey==='string'&&out.sceneKey.length>0);
      return {board:out.board,scene:out.sceneKey};
    }));
    a.deepEqual(...entries);return entries[0];
  }
  const metrics=async()=>{
    const m=await request(http,{hostname:'127.0.0.1',port:27889,path:'/metrics',method:'GET',agent:false,
      headers:{Accept:'text/plain;version=0.0.4'}},null,1048576);
    a.equal(m.status,200);a.match(m.type,/^text\/plain(?:;|$)/);
    return parseMetrics(m.body.toString('utf8'));
  };
  const list=async name=>{
    a.ok(ROOM.test(name)||name==='tas-live-preview-readiness-v1');
    const tok=managementToken(e.TAS_SA08_MEDIA_KEY,e.TAS_SA08_MEDIA_SECRET);
    const doc=jsonWire(await post(MEDIA,'/twirp/livekit.RoomService/ListRooms',{names:[name]},tok),200);
    if(!Object.hasOwn(doc,'rooms')){a.deepEqual(doc,{});return []}
    a.deepEqual(Object.keys(doc),['rooms']);a.ok(Array.isArray(doc.rooms)&&doc.rooms.length<=1);return doc.rooms;
  };
  await phase(work,'SHIPPED_PRECALL');
  const teacher=jsonWire(await post(ORIGIN,'/api/v1/teacher-sessions',{email:seed.teacherEmail,password:seed.teacherPassword,persistent:true}),200).accessToken;
  const pupil=jsonWire(await post(ORIGIN,'/api/v1/student-sessions/login',{login:seed.pupilLogin,password:seed.pupilPassword,persistent:true}),200).accessToken;
  for(const v of [teacher,pupil]){a.ok(typeof v==='string'&&v.length<8192);a.match(v,TOKEN)}
  const before=await permits();
  a.deepEqual(await getSqlRows(e,seed),[]);
  a.deepEqual(await list('tas-live-preview-readiness-v1'),[]);
  const base=await metrics();
  for(const k of ['CreateRoom','DeleteRoom'])a.equal(base.counters[k].all,0);

  let active, bound, mediaReady;
  const node=p.join(work,'node/bin/node');
  const browserEnv={WORK:work,TAS_SA08_SHIPPED_ORDINARY_CLOSE:'1'};
  for(const k of ['HOME','PATH','SSL_CERT_FILE','SSL_CERT_DIR','PLAYWRIGHT_BROWSERS_PATH','SA08_CHROMIUM'])browserEnv[k]=e[k];
  const browser=spawn(node,[p.join(__dirname,'product-browser.cjs'),'shipped-close-browser'],{
    env:browserEnv,stdio:['pipe','pipe','ignore'],detached:true
  });
  try{
    await closeControlledPipe(browser,async()=>{
      await phase(work,'SHIPPED_ACTIVE_PROOF');
      const rows=await getSqlRows(e,seed);a.equal(rows.length,1);active=rows[0];
      a.equal(active.state,2);a.equal(active.ended,false);a.equal(active.generation,1);
      a.equal(active.class_id,seed.groupId);a.equal(active.idempotency_key,'lesson-preview-v1:'+compact(seed.lessonId));
      a.equal(active.teachers,1);a.equal(active.pupils,1);
      bound=expectedBinding(e.TAS_SA08_OBSERVED_DEPLOYMENT,seed.workspaceId,active.session_id);
      a.equal(active.provider_key,bound.binding);a.equal(active.room_id,bound.room);
      const seen=await list(bound.room);a.equal(seen.length,1);
      a.equal(seen[0].name,bound.room);a.equal(seen[0].metadata,bound.marker);
      a.ok(typeof seen[0].sid==='string'&&seen[0].sid.length>0);
      a.deepEqual(await permits(),before);
      mediaReady=await metrics();
      delta(base,mediaReady,'CreateRoom',1);delta(base,mediaReady,'DeleteRoom',0);
    });
  }finally{
    if(browser.pid&&browser.exitCode===null&&browser.signalCode===null){
      try{process.kill(-browser.pid,'SIGKILL')}catch{}
    }
  }
  await phase(work,'SHIPPED_FINAL_PROOF');
  a.ok(active&&bound&&mediaReady);
  const rows=await getSqlRows(e,seed);a.equal(rows.length,1);
  a.deepEqual(rows[0],{...active,state:4,ended:true});
  a.deepEqual(await list(bound.room),[]);
  const final=await metrics();
  delta(base,final,'CreateRoom',1);delta(mediaReady,final,'DeleteRoom',1);
  a.deepEqual(await permits(),before);
  await fs.writeFile(p.join(work,'shipped-close-server.private.json'),JSON.stringify({
    schema:1,providerCreateCompleted:1,providerDeleteCompleted:1,providerDelete200:1,
    sameProviderNode:true,exactRoomBound:true,exactRoomAbsent:true,postgresEnded:true,
    boardPermitSamples:3,sameBoardPermits:true,boardDrawingNotTested:true
  }),{mode:0o600,flag:'wx'});
}
module.exports={parseMetrics,delta,managementToken,expectedBinding,closeControlledPipe};
if(require.main===module)main().catch(()=>{process.stderr.write('SA08_SHIPPED_SERVER_NOT_CONFIRMED\n');process.exitCode=1;});
