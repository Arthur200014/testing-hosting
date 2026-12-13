// Endpoint/snapshot contract only. No launcher, DB opener, direct networking, authorization or admission.
// The separately reviewed private supervisor must authenticate all inputs and hold the process, socket,
// inventory, route and DB leases across this entire operation. Never use a decoded verdict as a lease.
import {createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {isDeepStrictEqual as same} from 'node:util';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const GUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SITE='http://127.0.0.1:8768';
const origins=['http://127.0.0.1:18081','http://127.0.0.1:18082'];
const api='/api/v1/', boards='/board-prototype/boards';
function rooms(seed){
  const rr=seed.rooms;
  need(rr.length===2&&new Set(rr.map(x=>x.board)).size===2&&rr.every((r,i)=>
    r.owner==='ab'[i]&&r.origin===origins[i]&&GUID.test(r.boardId)
    &&r.board==='board-'+r.boardId.replaceAll('-','')&&GUID.test(seed.workspace.id)
    &&r.workspace===seed.workspace.id.replaceAll('-','')),'ROOM_BINDING');
  const revision=createHash('sha256').update('tas-static-room-routing:v1\n'+
    rr.map(r=>r.workspace+'|'+r.board+'|'+r.owner).sort().join('\n')).digest('hex');
  need(revision===seed.mapRevision,'ROOM_REVISION');
  return rr;
}
export function endpoints(seed,owner,role){
  const r=rooms(seed).find(room=>room.owner===owner);
  need(r&&['teacher','student'].includes(role),'ROLE');
  return Object.freeze({site:SITE,origin:r.origin,
    permit:r.origin+api+role+boards+'/'+r.boardId+'/permit',
    socket:r.origin.replace('http:','ws:')+'/hubs/board-rt01'});
}
// Closed 4 + 8 + 8 setup sequence. No URL supplied by responses or caller-selected base URL.
// Sender is the in-scope transport (no redirect, no proxy, bounded response, no request logging).
export function bindSetup(seed,checkedSend){
  const queue=[];
  const append=(o,m,p,status=200)=>queue.push([o,m,api+p,status]);
  const rr=rooms(seed),a=rr[0].origin;
  append(a,'POST','teacher-sessions');
  for(const name of ['teacher/me','teacher/programs','teacher'+boards])append(a,'GET',name);
  for(const room of rr){
    const o=room.origin,base='teacher'+boards+'/'+room.boardId;
    append(o,'POST','teacher/students',201);
    append(o,'PUT',base);append(o,'PUT',base+'/members/{membership}',204);
    append(o,'GET',base+'/members');append(o,'POST','student-sessions');
    append(o,'GET','student'+boards);append(o,'POST',base+'/permit');
    append(o,'POST','student'+boards+'/'+room.boardId+'/permit');
  }
  let membership=null,used=0,active=false,failed=false;
  async function request(q){
    if(failed||active||used===queue.length){failed=true;throw Error('SEQUENCE');}
    active=true;
    try{
      const [origin,method,path,status]=queue[used++];
      const expected=path.replace('{membership}',membership??'');
      need(q.origin===origin&&q.method===method&&q.path===expected,'ENDPOINT');
      const r=await checkedSend({...q,origin,method,path:expected});
      need(!failed&&r.status===status,'SETUP_RESPONSE');
      if(path===api+'teacher/students'){
        need(GUID.test(r.body?.membershipId),'MEMBERSHIP');
        membership=r.body.membershipId;
      }
      return r;
    } catch { failed=true; throw Error('ORDINARY_SETUP_FAILED'); }
    finally { active=false; }
  }
  return Object.freeze({request,completed(){
    need(!failed&&!active&&used===20,'INCOMPLETE_SETUP');
    return used;
  }});
}
export function browserPolicy(seed,owner,role,staticUrls){
  const p=endpoints(seed,owner,role);
  need(Array.isArray(staticUrls)&&staticUrls.includes(SITE+'/')
    &&staticUrls.every(x=>typeof x==='string'&&x.startsWith(SITE+'/')&&new URL(x).href===x
       &&!/[?#%\\]/.test(x)),'STATIC_MANIFEST');
  const assets=new Set(staticUrls);
  return Object.freeze({
    // Bind before navigation. Never fulfill API or WS, rewrite a request or follow a redirect.
    http(method,url){return (method==='GET'&&assets.has(url))
      ||((method==='OPTIONS'||method==='POST')&&url===p.permit);},
    socket(url){return url===p.socket;},
    csp:"connect-src 'self' "+p.permit+' '+p.socket+'; object-src \'none\'; frame-src \'none\'; base-uri \'none\''
  });
}
// For the single approved health slot: separate, actual, nonredirected responses from each owner.
export function health(index,observed){
  need((index===0||index===1)&&Array.isArray(observed)&&observed.length===2&&
    observed.every((v,i)=>v.url===origins[index]+['/health/migrations','/health/ready'][i]
      &&v.status===200&&v.redirected===false&&v.body==='Healthy'),'HEALTH');
}
// Fixed read in the sole observer slot only after psql has terminated. No additional pool.
// An isolated loopback TCP observer connected through the DB's exact mapping sees the same server
// as both API client addresses. Only booleans leave the caller; no query/peer metadata is logged.
export const bindingSql="SELECT current_database()='platform_tests' AND current_user='platform_tests' AS scope, inet_server_port() AS port, host(inet_server_addr()) AS server, EXISTS(SELECT FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid() AND datname=current_database() AND usename=current_user AND client_addr=$1::inet) AS a, EXISTS(SELECT FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid() AND datname=current_database() AND usename=current_user AND client_addr=$2::inet) AS b";
export function tcpParameters(ips){
  need(ips&&typeof ips==='object'&&Object.getPrototypeOf(ips)===Object.prototype&&
    Object.keys(ips).sort().join(',')==='api_a,api_b,db','DB_OWNER_OBSERVATION');
  const all=['db','api_a','api_b'].map(k=>ips[k]);
  need(all.every(ip=>isIP(ip)===4&&/^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(ip))&&new Set(all).size===3,'DB_OWNER_OBSERVATION');
  return Object.freeze([ips.api_a,ips.api_b]);
}
export function dbObservation(ips,row){
  tcpParameters(ips);
  need(same(row,{scope:true,port:5432,server:ips.db,a:true,b:true}),'DB_OWNER_OBSERVATION');
}
// Pass only rooms constructed by an approved live adapter after the four fresh contexts navigate.
// The exact driver observes the joins, ink, saved states and reconnection. These are additional journal
// checks via the same in-process scoped reader for both rooms, not a second pool or direct DB client.
export async function collect(seed,inputs,setup,runTwoRoomBrowserDriver){
  need(inputs.site===SITE&&inputs.rooms.length===2&&setup.completed()===20,'SETUP');
  const expected=rooms(seed);
  const scopes=new Set();
  for(const [index,room] of inputs.rooms.entries()){
    need(['owner','workspace','board'].every(k=>room[k]===expected[index][k])
      &&room.members.length===2,'ASSIGNMENT');
    for(const [i,m] of room.members.entries()){
      need(m.role===['teacher','student'][i]&&m.page.url()===SITE+'/','CONTEXT');
      scopes.add(m.page.context());
    }
  }
  need(scopes.size===4,'CONTEXT_COUNT');
  const verdict=await runTwoRoomBrowserDriver(inputs.rooms);
  need(same(verdict,{status:'CRITERION_MATCH',rooms:2,members:4,strokes:4,reconnects:2,
    runtimeAdmission:'BLOCKED',productAcceptance:'NOT_RUN'}),'CRITERION');
  const seen=new Set(),head=[];
  for(const room of inputs.rooms){
    const s=await room.stored('final-owner');
    need(s.head===2&&s.frames===2&&s.checkpoint===0&&s.elements.length===2,'DURABLE_HEAD');
    for(const e of s.elements){
      need(typeof e.id==='string'&&e.id.length>0&&e.type==='freedraw'&&!e.isDeleted&&!seen.has(e.id),'DURABLE_ID');
      seen.add(e.id);
    }
    head.push(s.head);
  }
  return Object.freeze({...verdict,head:Object.freeze(head),journalSnapshots:2,
    composeAcceptance:'NOT_ESTABLISHED_BY_THIS_ADAPTER'});
}

// Disposable editor graph only, never the hosted runtime image. The production files stay untouched.
// Supply socketRoleProbe from the pinned test module, root = absolute board-prototype/editor path.
// Its own two input hashes must match. In addition require transform exactly once before navigation.
export function editorProbe(root,signalSource,routeSource,socketRoleProbe){
  const files=socketRoleProbe({mode:'scale07-disposable',root,write:false,configFile:false})(signalSource,routeSource);
  let count=0;
  return Object.freeze({plugin:{name:'tas-scale07-ephemeral-roles',enforce:'pre',
    transform(src,id){
      if(id!==root+'/signalr-transport.mjs')return null;
      need(count++===0&&src===signalSource,'TRANSPORT_CHANGED');
      return {code:files['/signalr-transport.mjs'],map:null};
    }
  },finish(){need(count===1,'TRANSPORT_NOT_OBSERVED');}});
}
