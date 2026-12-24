import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,dimensions,teacherRows} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';

// Browser view + real Interactive SDK using a fake bounded SignalR journal.
// This one never contacts Timeweb or uses real pupils. Back-end hub/DB tests
// must independently prove authoritative stream and membership restrictions.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(), address='https://tas-studio-fixture.invalid';
const title='QA: живой урок Studio',date='2026-12-24T00:00:00Z';
const uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
const publishedLesson=uid(9900), teacherMember=uid(9901), seats=[dimensions.memberId,uid(23)];
const graphId='curve';
const document={schemaVersion:1,title,pages:[{id:'p0',blocks:[
 {id:graphId,type:'graph',version:1,config:{label:'Парабола',points:[{x:-1,y:1},{x:0,y:0},{x:1,y:1}],parameter:{label:'a',min:-2,max:2,step:1,initial:0}}},
 {id:'q',type:'numeric-question',version:1,config:{prompt:'Сколько пересечений при a = 0?'}}
]},{id:'p1',blocks:[{id:'t',type:'theory',version:1,config:{text:'Вторая страница: нуль параметра.'}}]}]};
const teacherDoc=structuredClone(document);teacherDoc.pages[0].blocks[1].rubric={correctAnswer:1,tolerance:0};
const classId=dimensions.groupId, materialId='studio:'+publishedLesson.replaceAll('-','');
const teacherLessons='teacher/studio/lessons';
const apiPath=u=>u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const roomPath=label=>label==='teacher'?'teacher/studio/sessions':'student/studio/sessions';
const tokenFor=label=>label==='teacher'?'synthetic-qa-north':'synthetic-qa-pupil-'+label;
const assignPath='student/studio/assignments';
const rooms=new Map(),bad=[],joins=[],writes=[],sockets=[],requests=[],errors=[];
const sep='\u001e';
let browser, deferTeacherWrite=false, receiveWriteGate;
const roster=room=>seats.map((membershipId,i)=>({membershipId,assignmentId:uid(9910+room.index*2+i),slot:i+1}));
const attempts=new Map();
function summary(room){return {id:room.id,studioLessonId:publishedLesson,version:1,mode:room.mode,classKind:'group',classId,lessonId:null,participantCount:2,title};}
function roomView(room,label){
 const full={...summary(room),document};
 if(label==='teacher')return {...full,assignmentId:null,participantSlot:0,participantAssignments:roster(room)};
 return {...full,assignmentId:roster(room)[label-1].assignmentId,participantSlot:label};
}
function assertNoTeacherKeys(value){assert.doesNotMatch(JSON.stringify(value),/"(?:rubric|correctAnswer|tolerance|participantAssignments)"/);}
async function http(route,label){
 const request=route.request(),u=new URL(request.url()),method=request.method(),path=apiPath(u);
 if(u.origin!==address)return route.abort('blockedbyclient');
 const reply=(status,json)=>{
  if(label!=='teacher')assertNoTeacherKeys(json);
  return route.fulfill({status,json,headers:{'cache-control':'no-store'}});
 };
 try{
  if(path.includes('/studio/')){
   const bearer=request.headers().authorization;
   assert.equal(bearer,'Bearer '+tokenFor(label));
   requests.push({label,method,path});
   if(path.startsWith('teacher/')&&label!=='teacher')return reply(403,{code:'forbidden'});
   if(path.startsWith('student/')&&label==='teacher')return reply(403,{code:'forbidden'});
   if(path===teacherLessons&&method==='GET')return reply(200,[{id:publishedLesson,title,draftRevision:1,latestVersion:1,updatedAt:date}]);
   if(path===teacherLessons+'/'+publishedLesson&&method==='GET')return reply(200,{id:publishedLesson,title,draftRevision:1,latestVersion:1,updatedAt:date,document:teacherDoc});
   if(path===roomPath(label)&&method==='GET')return reply(200,label===3?[]:[...rooms.values()].map(summary));
   if(path.startsWith(roomPath(label)+'/')){
    const id=path.slice(roomPath(label).length+1);
    if(method==='PUT'&&label==='teacher'){
     const input=request.postDataJSON();
     assert.equal(input.studioLessonId,publishedLesson);assert.equal(input.version,1);
     assert.equal(input.classKind,'group');assert.equal(input.classId,classId);
     assert.ok(['shared','teacher-led'].includes(input.mode));
     assert.deepEqual([...input.participantIds].sort(),[...seats].sort(),'deliberate selected roster only');
     const room={id,index:rooms.size,mode:input.mode,events:{shared:[],1:[],2:[]}};assert.ok(!rooms.has(id));rooms.set(id,room);
     return reply(200,roomView(room,label));
    }
    if(method==='GET')return label!==3&&rooms.has(id)?reply(200,roomView(rooms.get(id),label)):reply(404,{code:'not_found'});
   }
   if(path===assignPath&&method==='GET')return reply(200,{items:[],nextOffset:null});
   if(label!==3&&label!=='teacher'&&path.startsWith(assignPath+'/')){
    const [aid,operation,...rest]=path.slice(assignPath.length+1).split('/');assert.deepEqual(rest,[]);
    const own=[...rooms.values()].map(room=>roster(room)[label-1]).find(recipient=>recipient.assignmentId===aid);
    if(!own)return reply(404,{code:'not_found'});
    if(!operation&&method==='GET')return reply(200,{id:aid,title,version:1,document,attempt:attempts.get(aid)??null});
    if(operation==='attempt'&&method==='POST'){
     const input=request.postDataJSON();
     assert.equal(input.expectedRevision,0);assert.equal(input.submit,true);
     assert.deepEqual(Object.keys(input).sort(),['answers','expectedRevision','operationId','submit']);
     assert.deepEqual(input.answers,[{blockId:'q',value:1}]);
     const attempt={id:uid(9990),revision:1,status:'submitted',answers:input.answers,submittedAt:date,points:1,maxPoints:1};
     assert(!attempts.has(aid),'one immutable pupil attempt');attempts.set(aid,attempt);
     return reply(200,attempt);
    }
   }
   assert.fail('Unexpected Studio HTTP '+path+' '+method);
  }
  // The actual cabinet fixture runs on loopback; make its origin look like
  // same-origin HTTPS without touching public DNS. Routes not in this harness
  // cannot leave Chromium. Synthetic user cookies never reach a deployed site.
  const fixtureHeaders={...request.headers()};
  if(path==='teacher-sessions/current'||path==='student-sessions/current')fixtureHeaders.cookie=label==='teacher'?'qa_teacher=north':'qa_student=1';
  if(label!=='teacher'&&fixtureHeaders.authorization==='Bearer '+tokenFor(label))fixtureHeaders.authorization='Bearer synthetic-qa-pupil';
  const response=await route.fetch({url:f.origin+u.pathname+u.search,maxRedirects:0,headers:fixtureHeaders});
  if(path==='student-sessions/current'&&label!=='teacher'&&response.ok()){
   const identity=await response.json();
   return route.fulfill({response,json:{...identity,accessToken:tokenFor(label),student:{...identity.student,id:uid(9950+label)}}});
  }
  if(u.pathname.endsWith('.html'))return route.fulfill({response,body:(await response.text()).replaceAll(f.origin,address)});
  return route.fulfill({response});
 }catch(error){bad.push(String(error));return route.fulfill({status:500,json:{code:'test_contract_error'}});}
}
function mapSocket(ws,label){
 assert.equal(ws.url(),address.replace(/^https/,'wss')+'/hubs/interactives','no auth token or workspace IDs in websocket URL');
 let room=null;
 const peer={ws,label,live:true};sockets.push(peer);
 ws.onClose(()=>{peer.live=false;});
 const send=value=>ws.send(JSON.stringify(value)+sep);
 ws.onMessage(wire=>{
  try{
   for(const serialized of String(wire).split(sep).filter(Boolean)){
    const m=JSON.parse(serialized);
    if(m.protocol){assert.deepEqual(m,{protocol:'json',version:1});send({});continue;}
    if(m.type===6)continue;
    assert.equal(m.type,1);
    const ack=result=>send({type:3,invocationId:m.invocationId,result});
    if(m.target==='Join'){
     const [token,id]=m.arguments;
     assert.equal(token,tokenFor(label));
     assert.ok(rooms.has(id),'reconnect same immutable scope');room=rooms.get(id);peer.roomId=id;
     joins.push({label,id});
     ack({protocolVersion:1,workspace:teacherRows.north.workspaceId,member:label==='teacher'?teacherMember:seats[label-1],role:label==='teacher'?'teacher':'student',
      expiresAt:Math.floor(Date.now()/1000)+3600,
      session:{id,mode:room.mode,classKind:'group',classId,materialId,materialVersion:1,participantCount:2,participantSlot:label==='teacher'?0:label}});
     continue;
    }
    assert.ok(room);
    if(m.target==='GetCheckpoint'||m.target==='Replay'){
     const [stream,cursor]=m.arguments;
     assert.ok(stream==='shared'||stream==='personal'&&label!=='teacher','no teacher or peer raw-trace subscription');
     const branch=room.events[stream==='shared'?'shared':label],head=branch.length;
     if(m.target==='GetCheckpoint'){ack(head?{revision:head,events:branch}:null);continue;}
     assert.ok(Number.isInteger(cursor)&&cursor>=0&&cursor<=head);const events=branch.slice(cursor,cursor+32),next=cursor+events.length;
     ack({head,next,more:next<head,events});continue;
    }
    if(m.target==='Submit'){
     const [op]=m.arguments;
     assert.ok(op.kind==='page'||op.kind==='object','answers/scored state cannot enter journal');
     assert.ok(op.stream==='shared'||op.stream==='personal'&&label!=='teacher');
     if(op.kind==='page'){assert.equal(label,'teacher');assert.equal(op.stream,'shared');assert.equal(op.target,'studio:navigation');assert.ok(['p0','p1'].includes(op.value));}
     else{assert.equal(op.target,'studio:parameter:'+graphId);assert.ok([-2,-1,0,1,2].includes(op.value.value));
      if(label!=='teacher'&&op.stream==='shared')assert.equal(room.mode,'shared','teacher-led students have no shared write');}
     const branch=room.events[op.stream==='shared'?'shared':label];
     const seen=branch.find(event=>event.operationId===op.operationId);
     if(seen){ack({operationId:op.operationId,revision:seen.revision});continue;}
     assert.equal(op.baseRevision,branch.length);
     const event={revision:branch.length+1,operationId:op.operationId,actor:label==='teacher'?teacherMember:seats[label-1],kind:op.kind,target:op.target,value:op.value};
     const commit=()=>{branch.push(event);writes.push({room:room.id,label,stream:op.stream,...event});ack({operationId:op.operationId,revision:event.revision});};
     if(deferTeacherWrite&&label==='teacher'&&op.kind==='object'){deferTeacherWrite=false;receiveWriteGate?.(commit);}
     else commit();
     continue;
    }
    assert.fail('Unexpected Studio signal '+m.target);
   }
  }catch(error){bad.push(String(error));ws.close({code:1011,reason:'fixture contract'});}
 });
}
async function makeContext(label,viewport){
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport,reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.route('**/*',route=>http(route,label));
 await ctx.routeWebSocket(/^wss:\/\/tas-studio-fixture\.invalid\/hubs\/interactives$/,ws=>mapSocket(ws,label));
 await ctx.addCookies([{name:label==='teacher'?'qa_teacher':'qa_student',value:label==='teacher'?'north':'1',url:address,httpOnly:true}]);
 return ctx;
}
async function open(label,ctx,hash=''){
 const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
 const role=label==='teacher'?'teacher':'student';
 await p.goto(address+'/board-pilot/cabinet/'+role+'.html'+hash);
 const ready=p.locator('[data-tas-react-shell][data-cabinet-role="'+role+'"]'),retry=p.getByRole('button',{name:'Повторить',exact:true});
 await ready.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await ready.waitFor();return p;
}
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const slider=root=>root.getByRole('slider');
const level=root=>root.locator('[data-studio-level]');
const live=(p,role)=>p.locator('[data-tas-studio-live="'+role+'"]');
async function near(locator,attribute,value){await locator.page().waitForFunction(
 ([sel,name,wanted])=>document.querySelector(sel)?.getAttribute(name)===wanted,
 [await locator.evaluate(node=>{
  const owner=node.closest('[data-tas-studio-live]');return '[data-tas-studio-live="'+owner.getAttribute('data-tas-studio-live')+'"] [data-studio-level]';
 }),attribute,String(value)]);}
// Prefer real keyboard-driven range steps; assert graph coordinates and receipts.
async function expectLevel(scope,value){await near(level(scope),'data-studio-level',value);}
async function connected(scope){await scope.getByText('На связи',{exact:true}).waitFor();}
async function startRoom(t,mode){
 await t.locator('[data-cabinet-nav="studio"]').click();
 const editor=t.locator('[data-tas-studio]');await button(editor,'Открыть: '+title).click();
 await button(editor,'Начать совместный урок').click();
 const form=t.getByRole('dialog',{name:'Совместный урок Studio',exact:true});
 await chooseSelect(form.getByRole('combobox',{name:'Режим урока',exact:true}),mode);
 await chooseSelect(form.getByRole('combobox',{name:'Класс',exact:true}),'group:'+classId);
 for(const name of [dimensions.pupilName,'Fixture Group Pupil'])await form.getByRole('checkbox',{name,exact:true}).check();
 const [response]=await Promise.all([
  t.waitForResponse(r=>r.request().method()==='PUT'&&apiPath(new URL(r.url())).startsWith('teacher/studio/sessions/')),
  button(form,'Открыть совместный урок').click(),
 ]);
 assert.ok(response.ok());return response.json();
}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const tc=await makeContext('teacher',{width:1440,height:900}), t=await open('teacher',tc);
 const room=await startRoom(t,'teacher-led'), tl=live(t,'teacher');await connected(tl);
 const joinLink=await t.getByRole('textbox',{name:'Ссылка для учеников',exact:true}).inputValue();
 const link=new URL(joinLink);assert.equal(link.origin,address);assert.equal(link.search,'');assert.equal(link.hash,'#studio-session='+room.id);
 const ca=await makeContext(1,{width:390,height:844}),cb=await makeContext(2,{width:1440,height:900});
 const [a,b]=await Promise.all([open(1,ca),open(2,cb,link.hash)]);
 const studentStudio=a.locator('[data-cabinet-nav="studio"]');
 if(!await studentStudio.isVisible())await button(a,'Открыть меню').click();
 await studentStudio.click();
 await button(a,'Присоединиться к уроку 1: '+title).click();
 assert.equal(new URL(a.url()).hash,link.hash,'discovery uses the same protected join address');
 const al=live(a,'student'),bl=live(b,'student');await Promise.all([connected(al),connected(bl)]);
 const cx=await makeContext(3,{width:800,height:720}),x=await open(3,cx,link.hash);
 await x.getByRole('alert').filter({hasText:'В этом кабинете совместный урок недоступен.'}).waitFor();
 assert.equal(await live(x,'student').count(),0);assert(!joins.some(j=>j.label===3),'HTTP denial must prevent any room Join');
 await cx.close();
 await Promise.all([expectLevel(tl,0),expectLevel(al,0),expectLevel(bl,0)]);
 assert.equal(await slider(al).isDisabled(),true,'teacher-led pupil shared graph should be readonly');
 assert.equal(await t.locator('iframe').count(),0,'native Studio renderer must not fall through to legacy iframe');
 assert.equal(await a.locator('iframe').count(),0);
 const left=await level(al).getAttribute('y1');
 let timer;
 const waiting=new Promise((resolve,reject)=>{deferTeacherWrite=true;receiveWriteGate=resolve;timer=setTimeout(()=>reject(Error('Submit was not sent')),5000);});
 await slider(tl).press('ArrowRight');
 const commit=await waiting;clearTimeout(timer);receiveWriteGate=undefined;
 await tl.getByText('Отправляем изменение…',{exact:true}).waitFor();
 await Promise.all([expectLevel(al,0),expectLevel(bl,0)]);
 commit();
 await Promise.all([connected(tl),expectLevel(al,1),expectLevel(bl,1)]);assert.notEqual(await level(al).getAttribute('y1'),left);
 await button(al,'Свой график').click();await expectLevel(al,0);
 assert.equal(await slider(al).isEnabled(),true,'own graph remains writable');
 await slider(al).press('ArrowLeft');await expectLevel(al,-1);await connected(al);
 await expectLevel(tl,1);await expectLevel(bl,1);
 await button(bl,'Свой график').click();await expectLevel(bl,0); // Other pupil did not receive A's calculation.
 await Promise.all([button(al,'Общий график').click(),button(bl,'Общий график').click()]);
 await Promise.all([expectLevel(al,1),expectLevel(bl,1)]);
 await button(tl,'Страница 2').click();
 await Promise.all([tl,al,bl].map(x=>x.getByText('Вторая страница: нуль параметра.',{exact:true}).waitFor()));
 assert.equal(await button(al,'Страница 1').isDisabled(),true,'teacher owns shared navigation');
 const firstSocket=sockets.find(s=>s.label===2&&s.roomId===room.id&&s.live);assert.ok(firstSocket);
 await firstSocket.ws.close({code:1001,reason:'synthetic reconnect'});
 await button(tl,'Страница 1').click();await expectLevel(tl,1);
 await slider(tl).press('ArrowRight');await expectLevel(tl,2);
 await Promise.all([expectLevel(al,2),expectLevel(bl,2)]);
 assert(joins.filter(row=>row.label===2&&row.id===room.id).length>=2,'same room resumed with a new connection');
 assert.deepEqual(writes.filter(w=>w.room===room.id&&w.stream==='personal').map(w=>[w.label,w.value]),[[1,{value:-1}]]);
 assert.deepEqual(writes.filter(w=>w.room===room.id&&w.stream==='shared').map(w=>w.label),[...Array(4)].map(()=> 'teacher'));
 assert.equal(await a.evaluate(()=>document.body.scrollWidth<=document.documentElement.clientWidth+1),true,'390px viewport has no horizontal clipping');
 await ca.close();await cb.close();await tc.close();

 // A second explicit room has a new scope and is writable by its pupils.
 const st=await makeContext('teacher',{width:1440,height:900}),t2=await open('teacher',st);
 const shared=await startRoom(t2,'shared');assert.notEqual(shared.id,room.id);
 const stl=live(t2,'teacher');await connected(stl);
 const sa=await makeContext(1,{width:390,height:844}),sb=await makeContext(2,{width:1440,height:900});
 const [a2,b2]=await Promise.all([open(1,sa,'#studio-session='+shared.id),open(2,sb,'#studio-session='+shared.id)]);
 const sal=live(a2,'student'),sbl=live(b2,'student');await Promise.all([connected(sal),connected(sbl)]);
 await Promise.all([expectLevel(stl,0),expectLevel(sal,0),expectLevel(sbl,0)]);
 assert.equal(await slider(sal).isEnabled(),true,'shared mode permits the pupil to change the common graph');
 await slider(sal).press('ArrowRight');await Promise.all([expectLevel(stl,1),expectLevel(sbl,1)]);
 assert.equal(await button(sal,'Страница 2').isDisabled(),true,'shared mode still leaves navigation with teacher');
 const submitted=sbl.getByRole('textbox',{name:'Сколько пересечений при a = 0?',exact:true});
 await submitted.fill('1');await button(sbl,'Сдать урок').click();await button(sbl,'Подтвердить сдачу').click();
 await sbl.getByRole('heading',{name:'Результат: 1 из 1',exact:true}).waitFor();
 assert.equal(await sal.getByRole('textbox',{name:'Сколько пересечений при a = 0?',exact:true}).inputValue(),'','peer sees no pupil answer');
 assert.equal(await stl.getByText('Результат: 1 из 1',{exact:true}).count(),0,'teacher shared screen stays independent from the personal score');
 assert.deepEqual(writes.filter(w=>w.room===shared.id).map(w=>[w.label,w.kind,w.stream,w.value]),[[1,'object','shared',{value:1}]]);
 assert.deepEqual(requests.filter(x=>x.path.endsWith('/attempt')).map(x=>[x.label,x.method]),[[2,'POST']]);
 await sa.close();await sb.close();await st.close();
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 assert.deepEqual(f.requests.filter(r=>!['GET','HEAD'].includes(r.method)&&!r.path.includes('sessions')),[],'old API must not receive writes');
 console.log('PASS Studio live canonical teacher-led + shared UI via existing SignalR SDK: graph/page sync, distinct pupils/private graph, durable ack UI, reconnect same version, personal answer HTTP only, denied seat never joins, pupil room discovery, mobile; no iframe/legacy writes. Simulated journal, not backend authorization proof.');
}finally{await browser?.close();await f.close();}
