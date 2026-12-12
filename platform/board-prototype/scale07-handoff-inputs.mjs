// Test-only adapter between the existing generated map and browser driver.
// Native functional input binding is separate from the unchanged offline gate.
// This module opens no DB or sockets and cannot promote Compose admission.
import {createHash,randomBytes,randomUUID,webcrypto} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {verifyFixture} from '../scripts/scale07-two-instance-offline.mjs';
import {readRoomRoute} from './editor/room-route.mjs';
import {reconcileScene,sceneFingerprint} from './editor/reconcile.mjs';
import {attachRoomBrowser} from './scale07-handoff-driver.mjs';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const toGuid=s=>s.replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5');
const validGuid=s=>typeof s==='string'&&guid.test(s)&&s!=='00000000-0000-0000-0000-000000000000';
const text=s=>typeof s==='string'&&s.length>0&&s.length<=4096;
const freeze=o=>{for(const x of Object.values(o))if(x&&typeof x==='object')freeze(x);return Object.freeze(o);};
const origins=Object.freeze({a:'http://127.0.0.1:18081',b:'http://127.0.0.1:18082'});
const plans=new WeakMap(),fixtures=new WeakSet();
const sceneHash=elements=>createHash('sha256').update(sceneFingerprint(elements)).digest('hex');
const integer=n=>Number.isSafeInteger(n)&&n>=0;
function bytes(s,length,max=length){
  need(typeof s==='string'&&s.length<=Math.ceil(max/3)*4,'FRAME_ENCODING_INVALID');
  const b=Buffer.from(s,'base64');need(b.length>=length&&b.length<=max&&b.toString('base64')===s,'FRAME_ENCODING_INVALID');return b;
}

// Keep the generated IDs; do not generate a second room map after bootstrap.
// Workspace/program rows must be seeded in the already-admitted admin phase
// before ordinary TeacherBootstrapper, which can reuse an existing workspace.
// This descriptor is not a DB mutation or a live seed receipt.
export function createTwoRoomSeed(fixture){
  need(fixture&&typeof fixture==='object'&&!fixtures.has(fixture),'FIXTURE_ALREADY_BOUND');
  const snapshot=structuredClone(fixture),checked=verifyFixture(snapshot);
  need(checked.runtimeAdmission==='BLOCKED','ADMISSION_UNEXPECTED');
  const rooms=[...snapshot.rooms].sort((a,b)=>a.owner.localeCompare(b.owner)).map(r=>({...r,boardId:toGuid(r.board.slice(6)),origin:origins[r.owner]}));
  need(rooms[0].workspace===rooms[1].workspace&&rooms.every(r=>validGuid(r.boardId)),'WORKSPACE_AMBIGUOUS');
  const project=snapshot.compose.name,workspaceId=toGuid(rooms[0].workspace);
  need(validGuid(workspaceId),'WORKSPACE_AMBIGUOUS');
  const seed=freeze({project,mapRevision:checked.topology.mapRevision,rooms,
    workspace:{id:workspaceId,slug:project,isActive:true},
    program:{id:randomUUID(),workspaceId,code:'TEST-MATH',displayName:'Synthetic SCALE-07',isActive:true},
    teacherBootstrap:{workspace:project,email:project+'@example.invalid',password:randomBytes(24).toString('hex')}});
  plans.set(seed,{fixture,snapshot,used:false});fixtures.add(fixture);
  return seed;
}
function permitKey(p,room,revision,planned=false){
  const route=readRoomRoute(p);
  need(p?.workspace===room.workspace&&p.board===room.board&&p.role==='editor'&&p.keyVersion===1&&text(p.token)&&integer(p.expiresAt)&&p.expiresAt>0&&route?.owner===room.owner&&route.origin===room.origin&&route.revision===revision&&(!planned||route.generation===1&&typeof p.actor==='string'&&typeof p.membership==='string'),'PERMIT_SCOPE_UNPROVEN');
  return bytes(p.sceneKey,32);
}

// Same existing journal.read(scope, after, limit) protocol and replay rules
// as the ordinary one-room recovery. The caller supplies raw encrypted rows,
// never a scene/hash/verdict. A single bound reader is shared by both rooms.
async function readScene(read,scope,key){
  let after=0,head=null,checkpoint=0,frames=0,elements=[];const operations=new Set(),operationEvidence=[];
  for(let page=0;page<16;page++){
    const view=await read(scope,after,8);
    need(view&&integer(view.head)&&view.head<=10000&&Array.isArray(view.frames)&&view.frames.length<=8&&typeof view.more==='boolean','JOURNAL_VIEW_INVALID');
    if(head===null)head=view.head;
    need(view.head===head&&after<=head,'JOURNAL_HEAD_CHANGED');
    if(view.checkpoint)need(page===0&&after===0&&view.checkpoint.kind==='checkpoint','CHECKPOINT_INVALID');
    for(const frame of [...(view.checkpoint?[view.checkpoint]:[]),...view.frames]){
      const cp=frame===view.checkpoint;
      need(frame.workspace===scope.workspace&&frame.board===scope.board&&integer(frame.seq)&&frame.seq<=head&&(cp?frame.seq>after:frame.kind===undefined&&frame.seq===after+1)&&text(frame.user)&&text(frame.messageId),'JOURNAL_SCOPE_OR_SEQUENCE');
      const operation=JSON.stringify([frame.user,frame.messageId]);need(!operations.has(operation),'DUPLICATE_STORED_OPERATION');operations.add(operation);
      if(!cp)operationEvidence.push({seq:frame.seq,message:createHash('sha256').update(frame.messageId).digest('hex'),envelope:createHash('sha256').update(JSON.stringify([frame.messageId,frame.ciphertext,frame.iv,frame.fileIds??[]])).digest('hex')});
      need(frame.fileIds===undefined||Array.isArray(frame.fileIds)&&frame.fileIds.length===0,'UNEXPECTED_STORED_FILE');
      let body;
      try{
        const iv=bytes(frame.iv,12),ciphertext=bytes(frame.ciphertext,17,2*1024*1024);
        const plain=await webcrypto.subtle.decrypt({name:'AES-GCM',iv,...(cp?{additionalData:new TextEncoder().encode('tas-board-checkpoint:v1:'+scope.workspace+':'+scope.board+':'+frame.seq)}:{})},key,ciphertext);
        body=JSON.parse(new TextDecoder().decode(plain));
      }catch{throw Error('JOURNAL_DECRYPT_FAILED');}
      need(Array.isArray(body?.elements)&&body.elements.every(e=>e&&text(e.id)&&e.type==='freedraw'&&!e.isDeleted)&&new Set(body.elements.map(e=>e.id)).size===body.elements.length&&(body.attachments===undefined||Array.isArray(body.attachments)&&!body.attachments.length),'STORED_ELEMENTS_INVALID');
      if(cp){need(body.kind==='checkpoint-v1'&&body.base===frame.seq,'CHECKPOINT_INVALID');checkpoint=frame.seq;}
      else frames++;
      elements=reconcileScene(elements,body.elements,{});after=frame.seq;
    }
    need(view.next===after&&view.more===(view.frames.length===8),'JOURNAL_CURSOR_INVALID');
    if(!view.more){need(after===head,'JOURNAL_HEAD_UNREACHED');return {head,checkpoint,frames,elements,hash:sceneHash(elements),operations:operationEvidence};}
    need(after>0,'JOURNAL_CURSOR_INVALID');
  }
  throw Error('JOURNAL_PAGE_LIMIT');
}

// Explicit local-input entry point. The scope object is not host attestation;
// no real backend can be admitted by passing a boolean or changing an env flag.
// Future live binding needs the separately proven disposable lifecycle.
export async function prepareLocalTwoRoomInputs(seed,backend){
  const p=plans.get(seed);
  need(p&&!p.used&&isDeepStrictEqual(p.fixture,p.snapshot),'SEED_SCOPE_UNPROVEN');
  need(backend?.kind==='offline-two-room-input'&&backend.seed===seed&&backend.runtimeAdmission==='BLOCKED'&&backend.journal?.kind==='offline-journal-input'&&backend.journal.seed===seed&&typeof backend.journal.read==='function'&&typeof backend.request==='function'&&typeof backend.newPage==='function','DISPOSABLE_ENVIRONMENT_UNPROVEN');
  return prepareBoundTwoRoomInputs(seed,backend,p,false);
}

// Separate, explicitly native functional path. The offline entry and its
// fail-closed checks remain unchanged. No promotion of Compose admission.
export async function prepareNativeTwoRoomInputs(seed,backend){
  const p=plans.get(seed);
  need(p&&!p.used&&isDeepStrictEqual(p.fixture,p.snapshot),'SEED_SCOPE_UNPROVEN');
  need(backend?.kind==='native-functional-input'&&backend.seed===seed&&backend.journal?.kind==='native-journal-input'&&backend.journal.seed===seed&&typeof backend.assertOwnedScope==='function'&&typeof backend.request==='function'&&typeof backend.newPage==='function'&&typeof backend.journal.read==='function','NATIVE_SCOPE_UNPROVEN');
  await backend.assertOwnedScope();
  need(!p.used&&isDeepStrictEqual(p.fixture,p.snapshot),'SEED_SCOPE_CHANGED');
  return prepareBoundTwoRoomInputs(seed,backend,p,true);
}
async function prepareBoundTwoRoomInputs(seed,backend,p,native){
  p.used=true; // Never retry a partially created synthetic scope.
  const request=backend.request.bind(backend),read=backend.journal.read.bind(backend.journal),newPage=backend.newPage.bind(backend);
  let busy=false,valid=true;const contexts=[],rooms=[],sessions=[],keys=[];
  const stillBound=()=>need(valid&&isDeepStrictEqual(p.fixture,p.snapshot),'SEED_SCOPE_CHANGED');
  async function call(origin,method,path,expected,token,body){
    stillBound();need(Object.values(origins).includes(origin),'API_ORIGIN_INVALID');
    let r;try{r=await request({origin,method,path,token,body});}catch{throw Error('ORDINARY_API_UNPROVEN');}
    stillBound();need(r?.status===expected,'ORDINARY_API_UNPROVEN');return r.body;
  }
  try{
    const teacher=await call(origins.a,'POST','/api/v1/teacher-sessions',200,undefined,seed.teacherBootstrap);
    need(text(teacher?.accessToken)&&teacher.workspaceId===seed.workspace.id&&teacher.workspace===seed.workspace.slug&&validGuid(teacher.teacherId)&&teacher.workspaceRole==='owner'&&teacher.restrictedPilot===false,'TEACHER_SCOPE_UNPROVEN');
    const token=teacher.accessToken;
    const me=await call(origins.a,'GET','/api/v1/teacher/me',200,token);
    need(me?.workspaceId===seed.workspace.id&&me.teacherId===teacher.teacherId&&me.workspaceRole==='owner'&&me.restrictedPilot===false&&validGuid(me.membershipId),'TEACHER_SCOPE_UNPROVEN');
    const programs=await call(origins.a,'GET','/api/v1/teacher/programs',200,token);
    need(Array.isArray(programs)&&programs.length===1&&programs[0].id===seed.program.id&&programs[0].code===seed.program.code,'PROGRAM_SCOPE_UNPROVEN');
    const boards=await call(origins.a,'GET','/api/v1/teacher/board-prototype/boards',200,token);
    need(Array.isArray(boards)&&boards.length===0,'BOARD_COLLISION');
    const memberships=new Set(),students=new Set(),studentTokens=new Set();
    for(const room of seed.rooms){
      const origin=room.origin,base='/api/v1/teacher/board-prototype/boards/'+room.boardId;
      const pupil=await call(origin,'POST','/api/v1/teacher/students',201,token,{requestId:randomUUID(),programId:seed.program.id,studentName:'Synthetic SCALE-07 '+room.owner});
      need(validGuid(pupil?.studentId)&&validGuid(pupil.membershipId)&&text(pupil.inviteCode)&&!students.has(pupil.studentId)&&!memberships.has(pupil.membershipId),'STUDENT_SCOPE_UNPROVEN');
      students.add(pupil.studentId);memberships.add(pupil.membershipId);
      const board=await call(origin,'PUT',base,200,token,{title:'Synthetic SCALE-07 '+room.owner});
      need(board?.id===room.boardId,'BOARD_SCOPE_UNPROVEN');
      await call(origin,'PUT',base+'/members/'+pupil.membershipId,204,token,{role:'editor'});
      const roster=await call(origin,'GET',base+'/members',200,token);
      need(Array.isArray(roster)&&roster.length===1&&roster[0].membershipId===pupil.membershipId&&roster[0].role==='editor','BOARD_MEMBER_UNPROVEN');
      const student=await call(origin,'POST','/api/v1/student-sessions',200,undefined,{workspace:seed.workspace.slug,code:pupil.inviteCode});
      need(text(student?.accessToken)&&student.accessToken!==token&&!studentTokens.has(student.accessToken)&&student.student?.workspaceId===seed.workspace.id&&student.student.id===pupil.studentId,'STUDENT_SCOPE_UNPROVEN');
      studentTokens.add(student.accessToken);
      const listing=await call(origin,'GET','/api/v1/student/board-prototype/boards',200,student.accessToken);
      need(Array.isArray(listing)&&listing.length===1&&listing[0].id===room.boardId&&listing[0].role==='editor','BOARD_MEMBER_UNPROVEN');
      const tp=await call(origin,'POST',base+'/permit',200,token,{});
      const sp=await call(origin,'POST','/api/v1/student/board-prototype/boards/'+room.boardId+'/permit',200,student.accessToken,{});
      const planned=native&&backend.plannedHandoff===true;
      const revision=planned?createHash('sha256').update('tas-planned-room-ownership:v1\n'+room.workspace+'|'+room.board+'|'+room.owner+'|1').digest('hex'):seed.mapRevision;
      const raw=permitKey(tp,room,revision,planned),studentRaw=permitKey(sp,room,revision,planned);
      need(raw.equals(studentRaw)&&tp.token!==sp.token&&!keys.some(k=>k.equals(raw)),'ROOM_KEY_AMBIGUOUS');keys.push(raw);
      const key=await webcrypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
      const scope=Object.freeze({workspace:room.workspace,board:room.board});
      const stored=async()=>{
        stillBound();need(!busy,'JOURNAL_READ_IN_PROGRESS');busy=true;
        try{
          const result=await readScene(async(...args)=>{stillBound();const view=await read(...args);stillBound();return view;},scope,key);
          stillBound();return result;
        }finally{busy=false;}
      };
      sessions.push({room,stored,tokens:[token,student.accessToken],oldPermit:tp.token});
    }
    // Do not touch the journal or prepare pages until ALL identity/map/key
    // bindings are unambiguous. The fresh-room gate uses the actual reader.
    for(const s of sessions){const initial=await s.stored();need(initial.head===0&&initial.elements.length===0,'JOURNAL_ROOM_NOT_EMPTY');}
    for(const s of sessions){
      const {room,stored,tokens}=s,members=[];
      for(const [i,role] of ['teacher','student'].entries()){
        stillBound();const page=await newPage();const context=page?.context();
        need(context&&page.url()==='about:blank'&&!contexts.includes(context),'BROWSER_CONTEXT_UNPROVEN');contexts.push(context);
        const member=await attachRoomBrowser(page,{apiBase:room.origin,role,boardId:room.boardId,observeOwnerOutage:native&&backend.observeOwnerOutage===true,plannedHandoff:native&&backend.plannedHandoff===true});
        await page.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},{url:room.origin,transport:'signalr',metrics:true,session:{apiBase:room.origin,role,boardId:room.boardId,accessToken:tokens[i]}});
        members.push(member);
      }
      rooms.push(Object.freeze({owner:room.owner,workspace:room.workspace,board:room.board,members:Object.freeze(members),stored,
        ...(native&&backend.plannedHandoff===true?{
          withOldPermit:async fn=>fn(s.oldPermit),
          ...(room.owner==='a'&&backend.checkpointTail===true?{async openColdStudent(expected){
            stillBound();const old=members[1].page.context(),browser=old.browser();
            need(expected.workspace===room.workspace&&expected.board===room.board&&browser&&browser.contexts().length===4&&
              contexts.includes(old),'COLD_CONTEXT_SCOPE_INVALID');
            await old.close();
            need(browser.contexts().length===3,'COLD_CONTEXT_RETIRE_UNPROVEN');
            const page=await newPage(),context=page.context();
            need(context.browser()===browser&&browser.contexts().length===4&&!contexts.includes(context)&&page.url()==='about:blank','COLD_CONTEXT_NOT_FRESH');
            contexts.push(context);
            const m=await attachRoomBrowser(page,{apiBase:room.origin,role:'student',boardId:room.boardId,plannedHandoff:true,freshReplay:expected});
            await page.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},{url:room.origin,transport:'signalr',metrics:true,
              session:{apiBase:room.origin,role:'student',boardId:room.boardId,accessToken:tokens[1]}});
            await page.goto('http://127.0.0.1:8768',{timeout:90000});return m;
          }}:{}),
          probePermit:async phase=>{
            stillBound();const reply=await request({origin:room.origin,method:'POST',path:'/api/v1/teacher/board-prototype/boards/'+room.boardId+'/permit',token:tokens[0],body:{}});
            if(phase==='draining')need(reply.status===409&&reply.body?.error==='ROOM_DRAINING','DRAINING_PERMIT_NOT_FENCED');
            else need(reply.status===200&&readRoomRoute(reply.body)?.owner==='b'&&readRoomRoute(reply.body)?.generation===2,'FRESH_PERMIT_NOT_PROVEN');
          }
        }:{})}));
    }
    stillBound();return Object.freeze({rooms:Object.freeze(rooms),site:'http://127.0.0.1:8768',runtimeAdmission:'BLOCKED',productAcceptance:'NOT_RUN',status:native?'NATIVE_INPUTS_READY':'LOCAL_INPUTS_READY'});
  }catch(e){valid=false;for(const context of contexts)try{await context.close();}catch{}throw e;}
}
