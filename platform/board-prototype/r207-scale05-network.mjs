// Test-only, private two-runner fixture transport. No public listener or remote Docker API.
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {openSignalRCompatibilityFixture,switchSignalRFixtureWriter,openSignalRScaleMetricsReader} from './postgres.mjs';
import {budget40Mode,createBudgetGuard} from './scale06-budget40.mjs';

const command=promisify(execFile),wait=ms=>new Promise(r=>setTimeout(r,ms));
const port=18705, apiPort=18081, control='/__tas_scale05/';
const privateIP=ip=>net.isIPv4(ip)&&Number(ip.split('.')[0])===100&&Number(ip.split('.')[1])>=64&&Number(ip.split('.')[1])<=127;
const runKey=()=>[process.env.GITHUB_RUN_ID,process.env.GITHUB_RUN_ATTEMPT,process.env.TAS_SCALE05_PROFILE].join('-');
function assertCI(){
  assert.equal(process.env.GITHUB_ACTIONS,'true');
  assert.equal(process.env.GITHUB_REPOSITORY,'Arthur200014/testing-hosting');
  assert.equal(process.env.GITHUB_EVENT_NAME,'push');
  assert.equal(process.env.GITHUB_REF,'refs/heads/tas/release-02-r2-07-board-navigation');
  assert.equal(process.env.GITHUB_WORKFLOW_REF,'Arthur200014/testing-hosting/.github/workflows/r207-scale05-preflight.yml@refs/heads/tas/release-02-r2-07-board-navigation');
  assert.match(runKey(),/^\d+-\d+-(smoke|21|40|scale06-40|scale06-100|scale06-500|scale06-1000)$/);
  budget40Mode(process.env);
}
async function status(){return JSON.parse((await command('tailscale',['status','--json'],{timeout:5000})).stdout);}
async function peer(role){
  assertCI();
  const other=role==='server'?'browser':'server',name='tas-s05-'+other+'-'+runKey(),own='tas-s05-'+role+'-'+runKey();
  const deadline=performance.now()+480000;
  do{
    const s=await status(),self=s.Self;
    assert.equal(self.HostName,own,'Unexpected runner identity');
    assert.ok(self.Tags.includes('tag:tas-scale05-'+role));
    const ownIPs=self.TailscaleIPs.filter(privateIP);
    assert.equal(ownIPs.length,1);
    const matches=Object.values(s.Peer??{}).filter(x=>x.HostName===name&&x.Tags?.includes('tag:tas-scale05-'+other));
    if(matches.length===1){
      const ips=matches[0].TailscaleIPs.filter(privateIP);
      assert.equal(ips.length,1);assert.notEqual(ips[0],ownIPs[0]);
      return {local:ownIPs[0],remote:ips[0]};
    }
    await wait(2000);
  }while(performance.now()<deadline);
  throw new Error('BLOCKED: exact private peer unavailable');
}
function listen(server,host,port){return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});}
function allowed(req,remote){
  return req.socket.remoteAddress===remote && req.headers.host==='127.0.0.1:18081' &&
    req.url?.startsWith('/')&&!req.url.startsWith('//');
}
function json(res,value,status=200){
  const payload=JSON.stringify(value);
  res.writeHead(status,{'content-type':'application/json','content-length':Buffer.byteLength(payload),'cache-control':'no-store'});
  res.end(payload);
}
function relayHttp(req,res){
  const upstream=http.request({hostname:'127.0.0.1',port:apiPort,path:req.url,method:req.method,headers:req.headers},reply=>{
    res.writeHead(reply.statusCode,reply.headers);reply.pipe(res);
  });
  upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
  req.on('aborted',()=>upstream.destroy());
  res.on('close',()=>{if(!res.writableEnded)upstream.destroy();});
  req.pipe(upstream);
}
function relayUpgrade(req,socket,head,accounting){
  const upstream=http.request({hostname:'127.0.0.1',port:apiPort,path:req.url,method:req.method,headers:req.headers});
  upstream.on('upgrade',(reply,backend,backendHead)=>{
    accounting.opened++;accounting.live++;accounting.peak=Math.max(accounting.peak,accounting.live);
    let frontClosed=false,backClosed=false,recorded=false;
    const reconcile=()=>{if(frontClosed&&backClosed&&!recorded){recorded=true;accounting.closed++;accounting.live--;}};
    socket.once('close',()=>{frontClosed=true;reconcile();});backend.once('close',()=>{backClosed=true;reconcile();});
    socket.write('HTTP/1.1 '+reply.statusCode+' '+reply.statusMessage+'\r\n'+reply.rawHeaders.reduce((s,v,i)=>s+(i%2?v+'\r\n':v+': '),'')+'\r\n');
    if(backendHead.length)socket.write(backendHead);
    if(head.length)backend.write(head);
    socket.on('error',()=>backend.destroy());backend.on('error',()=>socket.destroy());
    socket.on('close',()=>backend.destroy());backend.on('close',()=>socket.destroy());
    socket.pipe(backend);backend.pipe(socket);
  });
  upstream.on('response',reply=>{reply.resume();socket.end('HTTP/1.1 '+reply.statusCode+' '+reply.statusMessage+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');});
  upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());socket.on('close',()=>upstream.destroy());upstream.end();
}
const resourcePaths=['/proc/pressure/cpu','/proc/pressure/memory','/proc/pressure/io','/sys/fs/cgroup/cpu.stat','/sys/fs/cgroup/memory.max','/sys/fs/cgroup/memory.current','/proc/meminfo'];
async function files(){return Object.fromEntries(await Promise.all(resourcePaths.map(async p=>[p,await readFile(p,'utf8').catch(()=>null)])));}
async function server(){
  assertCI();assert.equal(process.env.TAS_SCALE05_SERVER_ONLY,'1');
  assert.equal(process.env.TAS_REAL_API,'http://127.0.0.1:18081');
  assert.equal(process.env.TAS_SIGNALR_RT02_TEST_ONLY,'1');
  const project=process.env.TAS_REAL_COMPOSE_PROJECT,password=process.env.TAS_REAL_TEST_PASSWORD;
  assert.match(project,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);assert.match(password,/^[a-f0-9]{48}$/);
  assert.ok(!process.env.JWT_SIGNING_KEY&&!process.env.TAS_BOARD_SCENE_ROOT_KEY);
  const fixture=await openSignalRCompatibilityFixture(process.env.BOARD_TEST_DATABASE_URL);await fixture.close();
  await switchSignalRFixtureWriter(process.env.BOARD_TEST_DATABASE_URL,'socketio','signalr');
  const ids=(await command('docker',['ps','--filter','label=com.docker.compose.project='+project,'--format','{{.ID}}'])).stdout.trim().split('\n').filter(Boolean);
  const db=(await command('docker',['ps','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service=db','--format','{{.ID}}'])).stdout.trim();
  assert.match(db,/^[a-f0-9]{12,64}$/);assert.ok(ids.length>=2&&ids.includes(db)&&ids.every(id=>/^[a-f0-9]{12,64}$/.test(id)));
  const {local,remote}=await peer('server');let done=false,metricBusy=false;
  const metricsDb=await openSignalRScaleMetricsReader(process.env.BOARD_TEST_DATABASE_URL);
  const host={cores:os.availableParallelism(),totalMemoryBytes:os.totalmem(),arch:os.arch(),platform:os.platform()};
  const snapshots=[],metricFailures=[],relay={opened:0,closed:0,live:0,peak:0};
  const budget={intervalMs:1000,limit:3000,observed:0,omitted:0,samples:[],failures:[]};
  const smallBudget=budget40Mode(process.env),guard=createBudgetGuard();
  async function measureBudget(){
    budget.observed++;
    if(budget.samples.length+budget.failures.length>=budget.limit){budget.omitted++;if(smallBudget)guard.fail('sample-cap');return;}
    const startedAt=Date.now();
    try{const pg=await metricsDb.sampleBudget();const row={startedAt,finishedAt:Date.now(),pg};budget.samples.push(row);if(smallBudget)guard.observe(row,row.finishedAt);}
    catch(e){budget.failures.push({startedAt,finishedAt:Date.now(),sqlState:typeof e?.code==='string'&&/^[0-9A-Z]{5}$/.test(e.code)?e.code:null});if(smallBudget)guard.fail('sample-failure');}
  }
  async function metrics(){
    // Wait for every bounded subprocess to settle before releasing metricBusy.
    // Preserve stage and duration only, never raw subprocess stderr/arguments.
    const begun=performance.now();
    const stages=[
      ['docker-stats',async()=>{const x=await command('docker',['stats','--no-stream','--format','{{json .}}',...ids],{timeout:8000});const rows=x.stdout.trim().split('\n').filter(Boolean).map(JSON.parse);assert.ok(rows.length>=2);return rows;}],
      ['postgres',()=>metricsDb.sample()],
      ['host-pressure',files]
    ];
    const settled=await Promise.all(stages.map(async([stage,fn])=>{
      const started=performance.now();
      try{const value=await fn();return {stage,ok:true,ms:Math.round(performance.now()-started),value};}
      catch(e){return {stage,ok:false,ms:Math.round(performance.now()-started),reason:e?.killed?'subprocess-timeout':e instanceof SyntaxError?'invalid-json':e?.name==='AssertionError'?'invalid-sample':typeof e?.code==='number'?'subprocess-exit':'collector-error',sqlState:stage==='postgres'&&typeof e?.code==='string'&&/^[0-9A-Z]{5}$/.test(e.code)?e.code:null};}
    }));
    const failed=settled.filter(x=>!x.ok).map(({stage,reason,ms,sqlState})=>({stage,reason,ms,...(sqlState?{sqlState}:{})}));
    if(failed.length){
      const evidence={at:Date.now(),elapsedMs:Math.round(performance.now()-begun),failed,relay:{...relay}};
      if(metricFailures.length<1200)metricFailures.push(evidence);
      console.log('SCALE05 METRICS FAILED '+JSON.stringify(evidence));
      return {error:'isolated metrics unavailable',failed};
    }
    const result={host,at:Date.now(),stats:settled[0].value,pg:settled[1].value,pressure:settled[2].value,relay:{...relay}};
    if(snapshots.length<1200)snapshots.push(result);
    return result;
  }
  const srv=http.createServer(async(req,res)=>{
    const receivedAt=Date.now(),serverMono=performance.now();
    if(!allowed(req,remote)){res.writeHead(403);res.end();return;}
    if(!req.url.startsWith(control)){relayHttp(req,res);return;}
    if(req.method!=='GET'||!req.url.endsWith('/'+runKey())){res.writeHead(403);res.end();return;}
    const endpoint=req.url.slice(control.length,-runKey().length-1);
    try{
      if(endpoint==='fixture'){json(res,{run:runKey(),password,project});return;}
      if(endpoint==='clock'){json(res,{run:runKey(),receivedAt,serverMono,sentAt:Date.now()});return;}
      if(endpoint==='budget'&&smallBudget){const latest=budget.samples.at(-1)??null,serverAt=Date.now();guard.observe(latest,serverAt);json(res,{serverAt,stop:guard.stop,latest});return;}
      if(endpoint==='metrics'){
        if(metricBusy){json(res,{error:'metrics busy'},429);return;}
        metricBusy=true;try{const result=await metrics();json(res,result,result.error?503:200);}finally{metricBusy=false;}return;
      }
      if(endpoint==='done'){json(res,{run:runKey(),done:true});done=true;return;}
      res.writeHead(404);res.end();
    }catch{if(!res.headersSent)json(res,{error:'isolated metrics unavailable'},503);else res.end();}
  });
  srv.on('upgrade',(req,socket,head)=>{if(!allowed(req,remote)||req.url.startsWith(control)){socket.destroy();return;}relayUpgrade(req,socket,head,relay);});
  srv.requestTimeout=120000;srv.headersTimeout=15000;
  try{
    const baseline=await metricsDb.sample().catch(()=>{throw new Error('BLOCKED: initial read-only PostgreSQL metrics unavailable');});
    console.log('PASS: read-only metrics session established before workload; PostgreSQL max_connections='+baseline.maxConnections);
    await measureBudget();
    await listen(srv,local,port);console.log('PASS: isolated API and disposable PostgreSQL ready; private peer validated');
    const deadline=performance.now()+48*60*1000;
    let nextPeerCheck=performance.now()+15000,absent=0;
    while(!done&&performance.now()<deadline){
      await wait(1000);
      // Independent from slow docker-stats snapshots; never open a second observer.
      await measureBudget();
      if(performance.now()>=nextPeerCheck){
        nextPeerCheck=performance.now()+15000;
        const s=await status();
        const active=Object.values(s.Peer??{}).some(p=>p.HostName==='tas-s05-browser-'+runKey()&&p.Tags?.includes('tag:tas-scale05-browser')&&p.TailscaleIPs?.includes(remote)&&p.Online!==false);
        absent=active?0:absent+1;
        if(absent>=4&&!done)throw new Error('BLOCKED: private browser peer disappeared');
      }
    }
    if(!done)throw new Error('BLOCKED: browser runner did not complete');
    console.log('PASS: private fixture teardown requested');
  }finally{
    try{
      await mkdir('test-results',{recursive:true});
      await writeFile('test-results/scale05-server.json',JSON.stringify({profile:process.env.TAS_SCALE05_PROFILE,host,metrics:snapshots,metricFailures,connectionBudget:smallBudget?{...budget,stop:guard.stop}:budget,relay:{...relay},finalResources:await files()},null,2));
    }finally{
      srv.closeAllConnections();srv.close();await metricsDb.close().catch(()=>{});
    }
  }
}
async function browser(){
  const {remote}=await peer('browser');
  const srv=net.createServer(client=>{
    const backend=net.createConnection({host:remote,port});
    client.on('error',()=>backend.destroy());backend.on('error',()=>client.destroy());
    client.on('close',()=>backend.destroy());backend.on('close',()=>client.destroy());
    client.pipe(backend);backend.pipe(client);
  });
  await listen(srv,'127.0.0.1',apiPort);
  console.log('PASS: browser runner loopback connected only to expected private server peer');
}
export async function splitRequest(endpoint){
  assertCI();assert.equal(process.env.TAS_SCALE05_SPLIT,'1');assert.ok(['fixture','clock','metrics','done'].includes(endpoint)||(endpoint==='budget'&&budget40Mode(process.env)));
  const r=await fetch('http://127.0.0.1:18081'+control+endpoint+'/'+runKey(),{signal:AbortSignal.timeout(endpoint==='metrics'?15000:endpoint==='budget'?4000:10000),cache:'no-store'});
  if(endpoint==='metrics'&&r.status===503){const body=await r.json().catch(()=>null);const failed=Array.isArray(body?.failed)?body.failed.filter(x=>['docker-stats','postgres','host-pressure'].includes(x.stage)&&['subprocess-timeout','invalid-json','invalid-sample','subprocess-exit','collector-error'].includes(x.reason)).map(x=>x.stage+':'+x.reason+(typeof x.sqlState==='string'&&/^[0-9A-Z]{5}$/.test(x.sqlState)?':'+x.sqlState:'')):[];assert.fail('Private fixture metrics 503'+(failed.length?' '+failed.join(','):''));}
  assert.equal(r.status,200,'Private fixture '+endpoint+' status');return r.json();
}
export class SplitClock {
  constructor(){this.samples=[];this.lower=Infinity;this.upper=-Infinity;}
  sample(){
    if(!this.inFlight)this.inFlight=this.measure().finally(()=>{this.inFlight=null;});
    return this.inFlight;
  }
  async measure(){
    const wall=Date.now(),mono=performance.now(),reply=await splitRequest('clock'),end=Date.now(),elapsed=performance.now()-mono;
    assert.equal(reply.run,runKey());
    const row={wall,mono,serverWall:reply.receivedAt,serverMono:reply.serverMono,rttMs:elapsed,lower:reply.sentAt-end-2,upper:reply.receivedAt-wall+2};
    assert.ok([row.serverWall,row.serverMono,row.lower,row.upper].every(Number.isFinite)&&row.lower<=row.upper&&elapsed<1000,'Unbounded cross-host clock probe');
    assert.ok(Math.abs((end-wall)-elapsed)<10,'Browser clock changed during probe');
    const prev=this.samples.at(-1);
    if(prev){
      assert.ok(Math.abs((wall-prev.wall)-(mono-prev.mono))<10,'Browser clock changed');
      assert.ok(Math.abs((row.serverWall-prev.serverWall)-(row.serverMono-prev.serverMono))<10,'Server clock changed');
    }
    this.samples.push(row);this.lower=Math.min(this.lower,row.lower);this.upper=Math.max(this.upper,row.upper);
    this.last=performance.now();return row;
  }
  assertFresh(){assert.ok(this.samples.length&&performance.now()-this.last<20000,'Cross-host clock evidence stale');}
  summary(){return {offsetLowerMs:this.lower,offsetUpperMs:this.upper,samples:this.samples};}
}
if(process.argv[2]==='server'){await server();process.exit(0);}
if(process.argv[2]==='browser')await browser();
