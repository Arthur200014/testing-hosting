import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID,randomBytes,webcrypto} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {createFixture} from '../scripts/scale07-two-instance-offline.mjs';
import {sceneFingerprint} from './editor/reconcile.mjs';
import {createTwoRoomSeed,prepareLocalTwoRoomInputs} from './scale07-two-room-inputs.mjs';

// Local API response and already-open journal.read doubles, no HTTP client,
// database opener, browser launch or stored verdict supplied to the adapter.
function local(fixture=createFixture()){
  const seed=createTwoRoomSeed(fixture),teacherId=randomUUID(),teacherMembership=randomUUID(),teacherToken='teacher-'+randomUUID();
  const data=seed.rooms.map(room=>({room,pupil:{studentId:randomUUID(),membershipId:randomUUID(),inviteCode:'code-'+randomUUID()},token:'student-'+randomUUID(),key:randomBytes(32),head:0,checkpoint:null,frames:[]}));
  const calls=[],reads=[],pages=[],created=new Set(),granted=new Set();
  const ok=body=>({status:200,body});
  const backend={kind:'offline-two-room-input',seed,runtimeAdmission:'BLOCKED',
    journal:{kind:'offline-journal-input',seed,async read(scope,after,limit){
      assert.deepEqual(Object.keys(scope).sort(),['board','workspace']);assert.equal(limit,8);reads.push({scope:{...scope},after});
      const d=data.find(x=>x.room.workspace===scope.workspace&&x.room.board===scope.board);assert.ok(d,'Unknown journal scope');
      const checkpoint=d.checkpoint?.seq>after?d.checkpoint:null,frames=d.frames.filter(f=>f.seq>(checkpoint?.seq??after)).slice(0,limit);
      return structuredClone({checkpoint,frames,head:d.head,next:frames.at(-1)?.seq??checkpoint?.seq??after,more:frames.length===limit});
    }},
    async request({origin,method,path,token,body}){
      calls.push({origin,method,path});const d=data.find(x=>x.room.origin===origin);assert.ok(d);
      const base='/api/v1/teacher/board-prototype/boards/'+d.room.boardId;
      if(path==='/api/v1/teacher-sessions'){assert.equal(origin,seed.rooms[0].origin);assert.equal(method,'POST');assert.deepEqual(body,seed.teacherBootstrap);return ok({teacherId,accessToken:teacherToken,workspaceId:seed.workspace.id,workspace:seed.workspace.slug,workspaceRole:'owner',restrictedPilot:false});}
      if(path==='/api/v1/teacher/me'){assert.equal(token,teacherToken);return ok({teacherId,membershipId:teacherMembership,workspaceId:seed.workspace.id,workspaceRole:'owner',restrictedPilot:false});}
      if(path==='/api/v1/teacher/programs'){assert.equal(token,teacherToken);return ok([{id:seed.program.id,code:seed.program.code}]);}
      if(path==='/api/v1/teacher/board-prototype/boards'){assert.equal(method,'GET');assert.equal(token,teacherToken);return ok([]);}
      if(path==='/api/v1/teacher/students'){assert.equal(method,'POST');assert.equal(token,teacherToken);assert.equal(body.programId,seed.program.id);return {status:201,body:d.pupil};}
      if(path===base){assert.equal(method,'PUT');assert.equal(token,teacherToken);assert.ok(!created.has(d.room.board));created.add(d.room.board);return ok({id:d.room.boardId});}
      if(path===base+'/members/'+d.pupil.membershipId){assert.equal(method,'PUT');assert.equal(token,teacherToken);assert.deepEqual(body,{role:'editor'});granted.add(d.room.board);return {status:204};}
      if(path===base+'/members'){assert.equal(method,'GET');assert.equal(token,teacherToken);assert.ok(granted.has(d.room.board));return ok([{membershipId:d.pupil.membershipId,role:'editor'}]);}
      if(path==='/api/v1/student-sessions'){assert.equal(method,'POST');assert.deepEqual(body,{workspace:seed.workspace.slug,code:d.pupil.inviteCode});return ok({accessToken:d.token,student:{id:d.pupil.studentId,workspaceId:seed.workspace.id}});}
      if(path==='/api/v1/student/board-prototype/boards'){assert.equal(method,'GET');assert.equal(token,d.token);return ok([{id:d.room.boardId,role:'editor'}]);}
      if(path===base+'/permit'||path==='/api/v1/student/board-prototype/boards/'+d.room.boardId+'/permit'){
        assert.equal(method,'POST');assert.equal(token,path===base+'/permit'?teacherToken:d.token);assert.ok(created.has(d.room.board)&&granted.has(d.room.board));
        return ok({workspace:d.room.workspace,board:d.room.board,role:'editor',keyVersion:1,token:'permit-'+randomUUID(),expiresAt:Math.floor(Date.now()/1000)+120,sceneKey:d.key.toString('base64'),route:{owner:d.room.owner,origin:d.room.origin,revision:seed.mapRevision}});
      }
      assert.fail('Unexpected ordinary API request');
    },
    async newPage(){
      const context={routes:[],closed:false,async routeWebSocket(pattern,fn){this.routes.push({pattern,fn});},async close(){this.closed=true;}};
      const page=new EventEmitter();Object.assign(page,{context:()=>context,url:()=> 'about:blank',scripts:[],async addInitScript(fn,arg){this.scripts.push({fn,arg});}});pages.push(page);return page;
    }};
  return {fixture,seed,data,calls,reads,pages,backend,created,granted,teacherToken};
}
const element=(id,index)=>({id,index,type:'freedraw',isDeleted:false,version:1,versionNonce:1,points:[[0,0],[1,1]]});
async function frame(d,seq,elements,{checkpoint=false,key=d.key,messageId='op-'+seq}={}){
  const scope={workspace:d.room.workspace,board:d.room.board},iv=randomBytes(12),k=await webcrypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt']);
  const body={elements,attachments:[],...(checkpoint?{kind:'checkpoint-v1',base:seq}:{})};
  const ciphertext=await webcrypto.subtle.encrypt({name:'AES-GCM',iv,...(checkpoint?{additionalData:new TextEncoder().encode('tas-board-checkpoint:v1:'+scope.workspace+':'+scope.board+':'+seq)}:{})},k,new TextEncoder().encode(JSON.stringify(body)));
  return {...scope,seq,user:'teacher',messageId,iv:iv.toString('base64'),ciphertext:Buffer.from(ciphertext).toString('base64'),...(checkpoint?{kind:'checkpoint'}:{})};
}
const digest=e=>createHash('sha256').update(sceneFingerprint(e)).digest('hex');

test('generated map, ordinary session facts and one raw journal reader bind exact two-room driver inputs',async()=>{
  const f=local(),out=await prepareLocalTwoRoomInputs(f.seed,f.backend);
  assert.equal(out.status,'LOCAL_INPUTS_READY');assert.equal(out.runtimeAdmission,'BLOCKED');assert.equal(out.productAcceptance,'NOT_RUN');
  assert.deepEqual(out.rooms.map(({workspace,board,owner})=>({workspace,board,owner})),[...f.fixture.rooms].sort((a,b)=>a.owner.localeCompare(b.owner)));
  assert.equal(f.created.size,2);assert.equal(f.granted.size,2);assert.equal(f.pages.length,4);assert.equal(f.reads.length,2);
  assert.equal(out.site,'http://127.0.0.1:8768');
  for(const [i,room] of out.rooms.entries())for(const [j,member] of room.members.entries()){
    const p=f.pages[i*2+j],d=f.data[i];assert.equal(member.page,p);assert.equal(member.role,j?'student':'teacher');assert.equal(p.listenerCount('response'),1);assert.equal(p.listenerCount('websocket'),1);assert.equal(p.context().routes.length,j);
    assert.deepEqual(p.scripts.at(-1).arg,{url:d.room.origin,transport:'signalr',metrics:true,session:{apiBase:d.room.origin,role:member.role,boardId:d.room.boardId,accessToken:j?d.token:f.teacherToken}});
  }
  // Reconstruct from actual AES-GCM checkpoint + tail for one room and a
  // multi-page raw frame sequence for the other. The driver receives computed
  // scene/hash/head from the same existing read contract, not an asserted PASS.
  const [a,b]=f.data,ea=[element('a1','a0'),element('a2','a1')],eb=Array.from({length:9},(_,i)=>element('b'+i,'a'+i));
  a.head=3;a.checkpoint=await frame(a,2,[ea[0]],{checkpoint:true});a.frames=[await frame(a,3,[ea[1]])];
  b.head=9;b.frames=await Promise.all(eb.map((e,i)=>frame(b,i+1,[e])));
  const sa=await out.rooms[0].stored('recovered'),sb=await out.rooms[1].stored('recovered');
  assert.deepEqual(sa,{head:3,checkpoint:2,frames:1,elements:ea,hash:digest(ea)});assert.deepEqual(sb,{head:9,checkpoint:0,frames:9,elements:eb,hash:digest(eb)});
  assert.deepEqual(f.reads.slice(2).map(x=>[x.scope.board,x.after]),[[a.room.board,0],[b.room.board,0],[b.room.board,8]]);
  // Scope and key binding failures stop before any journal/page access.
  for(const kind of ['real-backend','wrong-journal','changed-map','forged-seed']){
    const x=local();let seed=x.seed;if(kind==='real-backend')x.backend.kind='real';if(kind==='wrong-journal')x.backend.journal.seed=f.seed;if(kind==='changed-map')x.fixture.rooms[0].owner=x.fixture.rooms[0].owner==='a'?'b':'a';if(kind==='forged-seed')seed=structuredClone(x.seed);
    await assert.rejects(prepareLocalTwoRoomInputs(seed,x.backend));assert.equal(x.calls.length,0);assert.equal(x.reads.length,0);assert.equal(x.pages.length,0);
  }
  for(const kind of ['wrong-workspace','wrong-board','wrong-owner','wrong-revision','different-member-key','same-room-keys']){
    const x=local(),request=x.backend.request;let firstKey;
    x.backend.request=async q=>{const r=await request(q);if(kind==='wrong-workspace'&&q.path==='/api/v1/teacher-sessions')r.body.workspaceId=randomUUID();
      if(q.path.endsWith('/permit')){const p=r.body;if(kind==='wrong-board')p.board=x.seed.rooms[1].board;if(kind==='wrong-owner')p.route.owner='b';if(kind==='wrong-revision')p.route.revision='0'.repeat(64);if(kind==='different-member-key'&&q.path.includes('/student/'))p.sceneKey=randomBytes(32).toString('base64');if(kind==='same-room-keys'){firstKey??=p.sceneKey;p.sceneKey=firstKey;}}return r;};
    await assert.rejects(prepareLocalTwoRoomInputs(x.seed,x.backend));assert.equal(x.reads.length,0);assert.equal(x.pages.length,0);
  }
  const original=structuredClone(b.frames);b.frames[1].board=a.room.board;await assert.rejects(out.rooms[1].stored(),/JOURNAL_SCOPE_OR_SEQUENCE/);b.frames=structuredClone(original);
  b.frames[1].messageId=b.frames[0].messageId;await assert.rejects(out.rooms[1].stored(),/DUPLICATE_STORED_OPERATION/);b.frames=structuredClone(original);
  b.frames[1]=await frame(b,2,[eb[1]],{key:a.key});await assert.rejects(out.rooms[1].stored(),/JOURNAL_DECRYPT_FAILED/);b.frames=structuredClone(original);
  b.frames[1].seq=3;await assert.rejects(out.rooms[1].stored(),/JOURNAL_SCOPE_OR_SEQUENCE/);b.frames=structuredClone(original);
  const pending=out.rooms[0].stored();await assert.rejects(out.rooms[1].stored(),/JOURNAL_READ_IN_PROGRESS/);await pending;
  await assert.rejects(prepareLocalTwoRoomInputs(f.seed,f.backend),/SEED_SCOPE_UNPROVEN/);
});
