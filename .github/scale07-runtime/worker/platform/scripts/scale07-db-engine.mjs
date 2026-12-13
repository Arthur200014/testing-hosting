// Narrow Engine v1.48 codec, NOT an issuer. There is deliberately no localRunner,
// CLI, socket, supplied argv, environment override, auto-start or deletion here.
// Only the private supervisor may implement the interface below, *after* admitting
// a DB-bearing scope. The previous empty-volume lease is not such an issuer.
import {isDeepStrictEqual as same} from 'node:util';
import {createHash} from 'node:crypto';
import {observeDbOnly,observerArgv,postgresImage} from './scale07-db-only.mjs';

const requireFact=ok=>{if(!ok)throw Error('DB_ENGINE_UNPROVEN');};
const id=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const keys=(o,...names)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&same(Object.keys(o).sort(),names.sort());
const base='/v1.48/';
const lists={container:'containers/json?all=1',network:'networks',volume:'volumes'};

// Project from the original in-memory scope; no reconstruction of ownership
// from a name search. Journal projection: 37a7bf3 volume/network response
// records, DB create response + first accepted running inspect, handed over
// only after the supervisor verifies confirmations. Preserve start/end fields
// as BigInt via a lossless ledger decoder; a rounded JSON Number is not a pin.
// Pid is dockerd's State.Pid in *its* PID namespace, not host PID, PID 1 in
// the container, backend PID from SQL, or the PID of a later docker exec.
function issued(project,records){
  requireFact(typeof project==='string'&&/^tas-scale07-[a-f0-9]{24}$/.test(project)
    &&keys(records,'volume','network','db','started'));
  const r={};
  for(const slot of ['volume','network','db']){
    const entry=records[slot];
    const times=slot==='network'?['start','end']:[];
    requireFact(keys(entry,'event','slot','receipt',...times)&&entry.event==='CREATION_RESPONSE'&&entry.slot===slot);
    if(slot==='network')requireFact(typeof entry.start==='bigint'&&typeof entry.end==='bigint'
      &&entry.start>0n&&entry.end>=entry.start);
    const x=entry.receipt;
    requireFact(x.project===project&&id(x.token)&&x.type===(slot==='db'?'container':slot));
    const extra=slot==='volume'?['createdAt','name','mountpoint']:slot==='network'?['id']:['id','service'];
    requireFact(keys(x,'project','type','token',...extra));
    if(slot!=='volume')requireFact(id(x.id));
    r[slot]=x;
  }
  const s=records.started;
  requireFact(r.db.service==='db'&&keys(s,'event','slot','id','pid','startedAt')&&s.event==='STARTED'
    &&s.slot==='db'&&s.id===r.db.id&&Number.isSafeInteger(s.pid)&&s.pid>0);
  r.db={...r.db,pid:s.pid,startedAt:s.startedAt};
  return r;
}

function listPath({filter,resource,project,all}){
  requireFact(all===true&&Object.hasOwn(lists,resource)&&['name','label','unfiltered'].includes(filter));
  const path=lists[resource];
  if(filter==='unfiltered')return path;
  const term=filter==='name'?project:'com.docker.compose.project='+project;
  return path+(path.includes('?')?'&':'?')+'filters='+encodeURIComponent(JSON.stringify({[filter]:{[term]:true}}));
}

function listRows(doc,q,r){
  const k=q.resource;
  if(k==='volume'){
    requireFact(keys(doc,'Volumes','Warnings')&&(doc.Warnings===null||same(doc.Warnings,[])));
    doc=doc.Volumes;
  }
  requireFact(Array.isArray(doc));
  for(const x of doc){
    if(k==='container'){
      requireFact(same(x.Names,['/'+q.project+'-db-1'])&&x.ImageID===postgresImage&&x.State==='running'
        &&x.Labels?.['com.docker.compose.service']==='db'&&x.Labels?.['com.docker.compose.oneoff']==='False');
    }else if(k==='volume'){
      requireFact(x.Driver==='local'&&x.Scope==='local'&&x.CreatedAt===r.volume.createdAt
        &&x.Mountpoint===r.volume.mountpoint&&x.Labels?.['com.docker.compose.volume']==='postgres-data');
    }else if(!(q.filter==='unfiltered'&&['host','none'].includes(x.Name))){
      requireFact(x.Name===q.project+'_default'&&x.Driver==='bridge'&&x.Scope==='local'
        &&x.Labels?.['com.docker.compose.network']==='default');
    }
  }
  return doc;
}

function processInfo(x,execId,db,started){
  const p=x.ProcessConfig;
  requireFact(x.ID===execId&&x.ContainerID===db.id&&x.Running===false
    &&x.OpenStdin===false&&x.OpenStdout===true&&x.OpenStderr===true
    &&p.privileged===false&&p.tty===false&&p.user==='postgres'&&p.entrypoint===observerArgv[0]
    &&same(p.arguments,observerArgv.slice(1)));
  if(started){
    requireFact(x.ExitCode===0&&Number.isSafeInteger(x.Pid)&&x.Pid>0&&x.Pid!==db.pid);
  }else requireFact(x.ExitCode===null&&x.Pid===0);
}

// No Upgrade header: v28.0.4 postContainerExecStart hijacks with 200 and
// raw-stream content type, but still multiplexes non-TTY output (stdcopy).
// Parse only complete stdout frames, with no logging of arbitrary payloads.
function stdout(raw){
  requireFact(raw instanceof Uint8Array&&raw.length>=9&&raw.length<=1280);
  const bytes=Buffer.from(raw);
  let text='',frames=0;
  for(let i=0;i<bytes.length;){
    requireFact(++frames<=32&&i+8<=bytes.length&&bytes.readUInt32BE(i)===0x01000000);
    const n=bytes.readUInt32BE(i+4);
    i+=8;
    requireFact(n>0&&i+n<=bytes.length&&n+text.length<=1024);
    text+=bytes.toString('latin1',i,i+n);
    i+=n;
  }
  requireFact(/^[ -~]+\n$/.test(text));
  return text;
}

// No exchange or journaling function is returned to the caller. A future
// supervisor subclass must keep its original four pidfds, namespace, daemon
// identity, private peer/socket and issued ledger bound before/after EVERY
// exchange. guardedExchange must reject truncated, ambiguous or oversized
// replies and duplicate JSON keys; no HTTP retry/redirect. Return decoded
// {status,mediaType,body} (body is Uint8Array through EOF for raw-stream).
// persist must fsync and return the exact record read back from that ledger.
// The nominal type does not attest those OS facts. No production subclass
// exists until the nonempty resource and live process gate is reviewed.
export class PrivateDbLease {
  #records;
  #used=false;
  constructor(records){
    requireFact(new.target!==PrivateDbLease&&typeof this.guardedExchange==='function'&&typeof this.persist==='function');
    this.#records=structuredClone(records);
  }
  static async observe(fixture,scope){
    let r,exchange,persist,project;
    try{
      requireFact(#records in scope&&!scope.#used);
      scope.#used=true;
      project=fixture.compose.name;
      r=issued(project,scope.#records);
      exchange=scope.guardedExchange.bind(scope);
      persist=scope.persist.bind(scope);
    }catch{throw Error('DB_SCOPE');}

    let attempted=false;
    const db=r.db;
    const inspect={
      volume:[r.volume.name,'volumes/'+r.volume.name],network:[r.network.id,'networks/'+r.network.id],
      image:[postgresImage,'images/'+postgresImage+'/json'],container:[db.id,'containers/'+db.id+'/json']
    };
    return observeDbOnly(fixture,r,async q=>{
      requireFact(q.project===project&&Number.isSafeInteger(q.timeoutMs)&&q.timeoutMs>0&&q.timeoutMs<=5000);
      const end=performance.now()+q.timeoutMs;
      function remaining(){
        const ms=Math.floor(end-performance.now());
        requireFact(ms>0);
        return ms;
      }
      async function request(path,body=null,status=200,raw=false){
        // Leave time for an independent exit inspection after a lost stream.
        const timeoutMs=remaining()-(raw?500:0);
        requireFact(timeoutMs>0);
        const result=await exchange(Object.freeze({method:body===null?'GET':'POST',path:base+path,
          body:body===null?null:JSON.stringify(body),timeoutMs}));
        remaining();
        requireFact(result.status===status&&result.mediaType===(raw?'application/vnd.docker.raw-stream':'application/json'));
        return structuredClone(result.body);
      }
      if(q.op==='list')return listRows(await request(listPath(q)),q,r);
      if(q.op==='inspect'){
        requireFact(Object.hasOwn(inspect,q.resource)&&q.key===inspect[q.resource][0]);
        return request(inspect[q.resource][1]);
      }
      requireFact(q.key===db.id);
      if(q.op==='top'){
        requireFact(q.psArgs==='-eo pid,ppid,args');
        return request('containers/'+db.id+'/top?ps_args='+encodeURIComponent(q.psArgs));
      }
      requireFact(q.op==='psql'&&q.argv===observerArgv&&!attempted);
      attempted=true;
      const body={AttachStdin:false,AttachStdout:true,AttachStderr:true,Tty:false,Privileged:false,
        User:'postgres',Cmd:observerArgv};
      const stamp=async(event,details)=>{
        const record=Object.freeze({event,slot:'observer',dbId:db.id,...details});
        requireFact(same(await persist(record,remaining()),record));
      };
      await stamp('INTENT',{commandSha256:createHash('sha256').update(JSON.stringify(body)).digest('hex')});
      const created=await request('containers/'+db.id+'/exec',body,201);
      requireFact(keys(created,'Id')&&id(created.Id)&&![db.id,r.network.id].includes(created.Id));
      const execId=created.Id;
      await stamp('CREATION_RESPONSE',{execId});
      const url='exec/'+execId;
      processInfo(await request(url+'/json'),execId,db,false);
      await stamp('START_INTENT',{execId});
      let output,finished;
      try{
        output=stdout(await request(url+'/start',{Detach:false,Tty:false},200,true));
      }finally{
        // Never start twice, even if the response was lost. Independently
        // inspect exit status while this lease/deadline is still valid.
        finished=await request(url+'/json');
        processInfo(finished,execId,db,true);
        await stamp('EXIT_OBSERVED',{execId,pid:finished.Pid,exitCode:finished.ExitCode});
      }
      return {id:execId,inspect:finished,stdout:output,stderr:''};
    });
  }
}
