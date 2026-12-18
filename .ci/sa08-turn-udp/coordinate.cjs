
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const work=process.env.WORK, control=process.env.CONTROL;
const roleKeys=['inboundAudio','inboundVideo','outboundAudio','outboundVideo'];
const count=n=>Number.isSafeInteger(n)&&n>=0&&n<1_000_000_000;
const own=new Set();
let phase='PRIVATE_WORKER_BOUNDARY';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function exact(o, keys) {
  return o&&typeof o==='object'&&!Array.isArray(o)&&
    JSON.stringify(Object.keys(o).sort())===JSON.stringify([...keys].sort());
}
function redact(result) {
  if(result===null)return null;
  assert.ok(exact(result,['candidateType','protocol','relayProtocol','pairProgress','pairEpochsChanged','counters']));
  assert.equal(result.candidateType,'relay');assert.equal(result.protocol,'udp');
  assert.equal(result.relayProtocol,'udp');
  assert.ok(['stable','changed_then_stable','revalidated_stable'].includes(result.pairProgress));
  assert.ok(count(result.pairEpochsChanged));assert.ok(exact(result.counters,roleKeys));
  for (const key of roleKeys) {
    const v=result.counters[key];
    assert.ok(exact(v,['rtpPackets','rtpBytes','pairBytes','mediaUnits','renderedFrames']));
    assert.ok(Object.values(v).every(count));assert.ok(v.rtpPackets>=5&&v.rtpBytes>0&&v.pairBytes>0);
    if(key.endsWith('Video'))assert.ok(v.mediaUnits>=4);
    if(key==='inboundAudio')assert.ok(v.mediaUnits>=1);
    if(key==='inboundVideo')assert.ok(v.renderedFrames>=4);
  }
  return result;
}
function worker(role, ns, fingerprint) {
  const cmd=spawn('sudo',['-n','ip','netns','exec',ns,'setpriv','--reuid='+process.getuid(),
    '--regid='+process.getgid(),'--clear-groups','--no-new-privs','env','-i',
    'HOME='+work+'/'+role,'PATH=/usr/local/bin:/usr/bin:/bin','WORK='+work,
    'SA08_CHROMIUM='+process.env.SA08_CHROMIUM,'SA08_PRIVATE_TURN_PROBE=1',
    'SA08_BROWSER_NETNS='+fingerprint,'SA08_HOST_NETNS='+process.env.HOST_NETNS,
    process.execPath,path.join(control,'stock-turn-worker.cjs'),'worker-'+role],
    {stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'}});
  own.add(cmd);const exited=once(cmd,'exit');exited.catch(()=>{});
  cmd.stdin.on('error',()=>{});
  const reader=createInterface({input:cmd.stdout,crlfDelay:Infinity});
  const lines=reader[Symbol.asyncIterator]();
  return {cmd,exited,reader,lines};
}
async function read(child,event, ms=22000) {
  let timeout;
  try {
    const result=await Promise.race([child.lines.next(),new Promise((_,reject)=>{
      timeout=setTimeout(()=>reject(Error('WORKER_FRAME_TIMEOUT')),ms);
    })]);
    assert.ok(!result.done&&result.value.length<4096);
    const body=JSON.parse(result.value);
    assert.ok(exact(body,(event==='SAMPLE'||event==='BASELINE')?['event','value']:['event']));
    assert.equal(body.event,event);
    return body.value;
  } finally {clearTimeout(timeout);}
}
function tell(child,line){
  assert.ok(['RESET','SAMPLE','STOP'].includes(line));child.cmd.stdin.write(line+'\n');
}
async function mark(next){
  phase=next;
  await fs.writeFile(path.join(work,'turn-worker-phase'),next+'\n',{mode:0o600});
}
async function report() {
  const [teacher,pupil,tn,pn]=process.argv.slice(2);
  const shellNs=await fs.readlink('/proc/self/ns/net');
  assert.equal(process.env.SA08_PRIVATE_TURN_PROBE,'1');assert.equal(shellNs,process.env.HOST_NETNS);
  assert.ok(work&&control&&path.isAbsolute(work)&&path.isAbsolute(control));
  assert.ok([teacher,pupil].every(n=>/^sat-[0-9]+-[0-9]+-[tp]$/.test(n)));assert.notEqual(teacher,pupil);
  const serviceNs=process.env.SERVICE_NETNS;
  const ids=[tn,pn,shellNs,serviceNs];
  assert.ok(ids.every(n=>/^net:\[[0-9]+\]$/.test(n))&&new Set(ids).size===4);
  await mark('TEACHER_JOIN');
  const t=worker('teacher',teacher,tn);await read(t,'JOINED',50000);
  await mark('PUPIL_JOIN');
  const p=worker('pupil',pupil,pn);await read(p,'JOINED',35000);
  await mark('SELECTED_RELAY_AND_MEDIA');
  let teacherMedia,pupilMedia;
  const deadline=Date.now()+26000;
  for (;Date.now()<deadline;){
    tell(t,'RESET');tell(p,'RESET');
    const [ts0,ps0]=await Promise.all([read(t,'BASELINE',3800),read(p,'BASELINE',3800)]);
    assert.equal(typeof ts0,'boolean');assert.equal(typeof ps0,'boolean');
    if(!ts0||!ps0) { await wait(400);continue; }
    // Both roles first reset all four stream baselines. This overlapping
    // window measures fresh progress and cannot reuse earlier inaudible stalls.
    await wait(1200);
    tell(t,'SAMPLE');tell(p,'SAMPLE');
    const [ts,ps]=await Promise.all([read(t,'SAMPLE',3800),read(p,'SAMPLE',3800)]);
    teacherMedia=redact(ts);pupilMedia=redact(ps);
    if(teacherMedia&&pupilMedia&&Date.now()<deadline)break;
    await wait(400);
  }
  assert.ok(teacherMedia&&pupilMedia&&Date.now()<deadline);
  await mark('CLEAN_BROWSER_WORKERS');
  tell(t,'STOP');await read(t,'CLEAN');
  tell(p,'STOP');await read(p,'CLEAN');
  for(const w of [t,p]){
    w.cmd.stdin.end();const [code,signal]=await w.exited;
    assert.equal(code,0);assert.equal(signal,null);
    assert.ok((await w.lines.next()).done);w.reader.close();own.delete(w.cmd);
  }
  await fs.writeFile(path.join(work,'turn-udp.private.json'),JSON.stringify({
    status:'BOTH_RELAY_UDP',namespaces:2,commonWindow:true,teacher:teacherMedia,pupil:pupilMedia
  }),{mode:0o600,flag:'wx'});
}
report().catch(()=>{console.error('SA08_TURN_FAILED '+phase);process.exitCode=1;})
 .finally(()=>{for(const child of own){child.stdin.destroy();child.kill('SIGTERM');}});

