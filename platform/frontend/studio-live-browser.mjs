import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,dimensions,teacherRows,clickCabinetNav} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';

// Browser view + real Interactive SDK using a fake bounded SignalR journal.
// This one never contacts Timeweb or uses real pupils. Back-end hub/DB tests
// must independently prove authoritative stream and membership restrictions.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const composition=process.env.TAS_COMPOSITION_ROOM==='1';
const activation=composition&&process.env.TAS_COMPOSITION_ACTIVATION==='1';
const annotations=activation&&process.env.TAS_COMPOSITION_ANNOTATION==='1';
const puzzle=activation&&process.env.TAS_COMPOSITION_PUZZLE==='1';
const singleScene=puzzle&&annotations&&process.env.TAS_COMPOSITION_SINGLE_SCENE==='1';
let pointerRevision=0,pointerSession=null,pickerRevoked=false,pickerDelay=null;const pointerWrites=[];
const f=await makeIntegrationFixture(), address=composition?'https://127.0.0.1:18083':'https://tas-studio-fixture.invalid';
const classKind=composition?'individual':'group';let lessonId=null;
const title=singleScene?'QA: самостоятельная игра Лабиринт':'QA: живой урок Studio',date='2026-12-24T00:00:00Z';
const uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
const publishedLesson=uid(9900), teacherMember=uid(9901), seats=composition?[dimensions.memberId]:[dimensions.memberId,uid(23)];
const graphId='curve',drawingId='ink';
const document={schemaVersion:1,title,pages:[{id:'p0',blocks:[
 {id:graphId,type:'graph',version:1,config:{label:'Парабола',points:[{x:-1,y:1},{x:0,y:0},{x:1,y:1}],parameter:{label:'a',min:-2,max:2,step:1,initial:0}}},
 {id:drawingId,type:'drawing',version:1,config:{label:'Чертёж QA',prompt:'Проведите линию.',grid:true}},
 {id:'q',type:'numeric-question',version:1,config:{prompt:'Сколько пересечений при a = 0?'}}
]},{id:'p1',blocks:[{id:'t',type:'theory',version:1,config:{text:'Вторая страница: нуль параметра.'}}]}]};
if(annotations)document.pages.push({id:'p2',blocks:[{id:'maze',type:'maze',version:1,config:{label:'Лабиринт QA',start:'q-1',nodes:[
 {id:'q-1',kind:'question',prompt:'Вычислите 2 + 4.',answerKind:'numeric',next:'exit',wrong:'c-1'},
 {id:'c-1',kind:'correction',text:'Проверьте сложение.',returnTo:'q-1'},
 {id:'exit',kind:'finish',text:'Путь пройден!' }]}}]});
const teacherDoc=structuredClone(document);
if(annotations)teacherDoc.pages[2].blocks[0].rubric={answers:[{nodeId:'q-1',kind:'numeric',correctAnswer:6,tolerance:0}]};teacherDoc.pages[0].blocks.find(b=>b.type==='numeric-question').rubric={correctAnswer:1,tolerance:0};
if(singleScene){document.pages=[document.pages[2]];teacherDoc.pages=[teacherDoc.pages[2]];}
const classId=composition?teacherRows.north.classId:dimensions.groupId, materialId='studio:'+publishedLesson.replaceAll('-','');
const teacherLessons='teacher/studio/lessons';
const apiPath=u=>u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const roomPath=label=>label==='teacher'?'teacher/studio/sessions':'student/studio/sessions';
const tokenFor=label=>label==='teacher'?'synthetic-qa-north':'synthetic-qa-pupil-'+label;
const assignPath='student/studio/assignments';
const rooms=new Map(),bad=[],joins=[],writes=[],sockets=[],requests=[],errors=[],terminalRequests=[];
const sep='\u001e';
let browser, deferTeacherWrite=false, receiveWriteGate;
const roster=room=>seats.map((membershipId,i)=>({membershipId,assignmentId:uid(9910+room.index*2+i),slot:i+1}));
const attempts=new Map(),mazeProgress=new Map();
function summary(room){return {id:room.id,studioLessonId:publishedLesson,version:1,mode:room.mode,classKind,classId,lessonId,participantCount:seats.length,title,status:room.endedAt?'ended':'active',endedAt:room.endedAt??null};}
function roomView(room,label){
 const full={...summary(room),document};
 if(label==='teacher')return {...full,assignmentId:null,participantSlot:0,participantAssignments:roster(room)};
 return {...full,assignmentId:roster(room)[label-1].assignmentId,participantSlot:label};
}
function assertNoTeacherKeys(value){assert.doesNotMatch(JSON.stringify(value),/"(?:rubric|correctAnswer|tolerance|participantAssignments)"/);}
async function http(route,label){
 const request=route.request(),u=new URL(request.url()),method=request.method(),path=apiPath(u);
 if(u.origin!==address)return route.abort('blockedbyclient');
 if(composition&&u.pathname==='/board-pilot/board/')return route.fulfill({contentType:'text/html',body:`<!doctype html><meta charset=utf-8><title>Synthetic board mount probe</title><textarea aria-label="Board probe"></textarea><p id=status>Сохранено</p><script>window.__TAS_BOARD_HAS_PENDING=()=>false;window.addEventListener('message',e=>{if(e.origin===location.origin&&e.data?.type==='tas:open-lesson-board'){document.documentElement.dataset.lesson=e.data.session.lessonId;document.documentElement.dataset.role=e.data.session.role;if(e.data.nativeStudio===true&&!document.querySelector('#puzzle')){const b=document.createElement('button');b.id='puzzle';b.setAttribute('aria-label','Интерактивы');b.textContent='Интерактивы';b.onclick=()=>parent.postMessage({type:'tas:open-native-studio'},location.origin);document.body.append(b);}}});</script>`});
 const reply=(status,json)=>{
  if(label!=='teacher')assertNoTeacherKeys(json);
  return route.fulfill({status,json,headers:{'cache-control':'no-store'}});
 };
 try{
  if(composition&&path.endsWith('/studio-active-material')){
   if(!activation)return reply(404,{code:'not_found'});
   const role=label==='teacher'?'teacher':'student';assert.equal(path,role+'/lessons/'+lessonId+'/studio-active-material');
   assert.equal(request.headers().authorization,'Bearer '+tokenFor(label));
   if(label===3||pickerRevoked&&label==='teacher')return reply(404,{code:'not_found'});
   if(method==='PUT'){
    assert.equal(label,'teacher');const command=request.postDataJSON();
    assert.deepEqual(Object.keys(command).sort(),['expectedRevision','operationId','sessionId']);
    assert.equal(command.expectedRevision,pointerRevision);assert.ok(command.sessionId===null||rooms.has(command.sessionId));
    assert.match(command.operationId,/^[a-f0-9-]{36}$/i);assert(!pointerWrites.some(p=>p.operationId===command.operationId));
    pointerWrites.push(command);pointerRevision++;pointerSession=command.sessionId;
   }else assert.equal(method,'GET');
   return reply(200,{lessonId,revision:pointerRevision,sessionId:pointerSession});
  }
  if(path.includes('/studio/')){
   const bearer=request.headers().authorization;
   assert.equal(bearer,'Bearer '+tokenFor(label));
   requests.push({label,method,path});
   if(path.startsWith('teacher/')&&label!=='teacher')return reply(403,{code:'forbidden'});
   if(path.startsWith('student/')&&label==='teacher')return reply(403,{code:'forbidden'});
   if(method==='GET'&&/^(?:teacher|student)\/studio\/assignments\/[a-f0-9-]{36}\/bank-assessment$/.test(path))return reply(404,{code:'bank_assessment_unavailable'});
   if(path===teacherLessons&&method==='GET'){if(pickerDelay)await pickerDelay;return reply(200,[{id:publishedLesson,title,draftRevision:1,latestVersion:1,updatedAt:date}]);}
   if(path===teacherLessons+'/'+publishedLesson&&method==='GET')return reply(200,{id:publishedLesson,title,draftRevision:1,latestVersion:1,updatedAt:date,document:teacherDoc});
   if(path===roomPath(label)&&method==='GET'){
    const list=label===3?[]:[...rooms.values()].filter(room=>label==='teacher'||!room.endedAt).sort((a,b)=>Number(!!a.endedAt)-Number(!!b.endedAt)).map(summary);
    if(composition&&label==='teacher'){
     assert.equal(u.searchParams.get('classKind'),classKind);assert.equal(u.searchParams.get('classId'),classId);
     list.push({...summary({id:uid(9890),mode:'teacher-led'}),lessonId:uid(9889),title:'QA unrelated scheduled room'});
     list.push({...summary({id:uid(9891),mode:'teacher-led'}),lessonId:null,title:'QA unscheduled room'});
    }
    return reply(200,list);
   }
   if(path.startsWith(roomPath(label)+'/')){
    const [id,operation,...rest]=path.slice(roomPath(label).length+1).split('/');assert.deepEqual(rest,[]);
    if(method==='PUT'&&label==='teacher'&&operation==='end'){
     assert.equal(request.postData(),null,'end command carries no participant data or new status');
     const room=rooms.get(id);if(!room)return reply(404,{code:'not_found'});
     room.endedAt??='2026-12-24T00:15:00Z';return reply(200,{id,status:'ended',endedAt:room.endedAt});
    }
    if(method==='PUT'&&label==='teacher'&&!operation){
     const input=request.postDataJSON();
     assert.equal(input.studioLessonId,publishedLesson);assert.equal(input.version,1);
     assert.equal(input.classKind,classKind);assert.equal(input.classId,classId);if(composition)assert.equal(input.lessonId,lessonId);
     assert.ok(['shared','teacher-led'].includes(input.mode));
     assert.deepEqual([...input.participantIds].sort(),[...seats].sort(),'deliberate selected roster only');
     const room={id,index:rooms.size,mode:input.mode,events:{shared:[],1:[],2:[]}};assert.ok(!rooms.has(id));rooms.set(id,room);
     return reply(200,roomView(room,label));
    }
    if(method==='GET'&&!operation)return label!==3&&rooms.has(id)?reply(200,roomView(rooms.get(id),label)):reply(404,{code:'not_found'});
   }
   if(path===assignPath&&method==='GET')return reply(200,{items:[],nextOffset:null});
   if(label!==3&&label!=='teacher'&&path.startsWith(assignPath+'/')){
    const [aid,operation,...rest]=path.slice(assignPath.length+1).split('/');
    if(operation!=='maze')assert.deepEqual(rest,[]);
    const assignedRoom=[...rooms.values()].find(room=>roster(room)[label-1].assignmentId===aid);
    if(!assignedRoom)return reply(404,{code:'not_found'});
    if(!operation&&method==='GET')return reply(200,{id:aid,title,version:1,document,attempt:attempts.get(aid)??null});
    if(annotations&&operation==='maze'){
     assert.deepEqual(rest,['maze','progress']);
     const initial={history:[],state:{nodeId:'q-1',completed:false,solved:[],steps:0,lastResult:null}};
     const previous=mazeProgress.get(aid)??initial;
     if(method==='GET')return reply(200,{commands:previous.history,state:previous.state});
     assert.equal(method,'POST');const {commands}=request.postDataJSON();
     assert.equal(commands.length,previous.history.length+1);assert.deepEqual(commands.slice(0,-1),previous.history);
     const last=commands.at(-1);assert.equal(last.nodeId,previous.state.nodeId);
     const state=last.kind==='continue'?{nodeId:'q-1',completed:false,solved:[],steps:commands.length,lastResult:'continued'}:
      last.answer==='6'?{nodeId:'exit',completed:true,solved:['q-1'],steps:commands.length,lastResult:'correct'}:
      {nodeId:'c-1',completed:false,solved:[],steps:commands.length,lastResult:'wrong'};
     mazeProgress.set(aid,{history:commands,state});return reply(200,state);
    }
    if(operation==='attempt'&&method==='POST'){
     const input=request.postDataJSON();
     assert.equal(input.expectedRevision,0);assert.equal(input.submit,true);
     assert.deepEqual(Object.keys(input).sort(),['answers','expectedRevision','operationId','submit']);
     assert.deepEqual(input.answers,[{blockId:'q',value:1}]);
     const attempt={id:uid(9990+assignedRoom.index*2+label),revision:1,status:'submitted',answers:input.answers,submittedAt:date,points:1,maxPoints:1};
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
  // The fixture's loopback static CSS reads can hit a closed keepalive
  // connection in Playwright. Retry ECONNRESET once for these two safe GETs
  // only; all API writes, statuses and other failures retain strict checks.
  const staticCss=method==='GET'&&['/board-pilot/cabinet/cabinet.css','/board-pilot/cabinet/design-tokens.css'].includes(u.pathname);
  const response=await route.fetch({url:f.origin+u.pathname+u.search,maxRedirects:0,maxRetries:staticCss?1:0,headers:fixtureHeaders});
  if(path==='student-sessions/current'&&label!=='teacher'&&response.ok()){
   const identity=await response.json();
   return route.fulfill({response,json:{...identity,accessToken:tokenFor(label),student:{...identity.student,id:uid(9950+label)}}});
  }
  if(u.pathname.endsWith('.html')){let body=(await response.text()).replaceAll(f.origin,address);if(composition)body=body.replace('<head>','<head><meta name="tas-lesson-composition" content="1">');return route.fulfill({response,body});}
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
    const ended=()=>{terminalRequests.push({label,id:room.id,action:m.target});send({type:3,invocationId:m.invocationId,error:"An unexpected error occurred invoking '"+m.target+"' on the server. HubException: ROOM_ENDED"});};
    if(m.target==='Join'){
     const [token,id]=m.arguments;
     assert.equal(token,tokenFor(label));
     assert.ok(rooms.has(id),'reconnect same immutable scope');room=rooms.get(id);peer.roomId=id;
     joins.push({label,id});if(room.endedAt){ended();continue;}
     ack({protocolVersion:1,workspace:teacherRows.north.workspaceId,member:label==='teacher'?teacherMember:seats[label-1],role:label==='teacher'?'teacher':'student',
      expiresAt:Math.floor(Date.now()/1000)+3600,
      session:{id,mode:room.mode,classKind,classId,materialId,materialVersion:1,participantCount:seats.length,participantSlot:label==='teacher'?0:label}});
     continue;
    }
    assert.ok(room);if(room.endedAt){ended();continue;}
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
     assert.ok(['page','object','ink'].includes(op.kind),'answers/scored state cannot enter journal');
     assert.ok(op.stream==='shared'||op.stream==='personal'&&label!=='teacher');
     if(op.kind==='page'){assert.equal(label,'teacher');assert.equal(op.stream,'shared');assert.equal(op.target,'studio:navigation');assert.ok((annotations?['p0','p1','p2']:['p0','p1']).includes(op.value));}
     else if(op.kind==='object'){assert.equal(op.target,'studio:parameter:'+graphId);assert.ok([-2,-1,0,1,2].includes(op.value.value));
      if(label!=='teacher'&&op.stream==='shared')assert.equal(room.mode,'shared','teacher-led students have no shared graph write');}
     else{
      const actor=label==='teacher'?teacherMember:seats[label-1];
      if(annotations&&op.target.startsWith('studio:annotation:')){
       assert.ok(['p0.b0','p2.b0.s0','p2.b0.s1'].some(surface=>op.target==='studio:annotation:'+surface+':'+actor.replaceAll('-','')));
       if(label!=='teacher'&&op.target.includes('.s'))assert.equal(op.stream,'personal','private game scene never enters shared stream');
      }else assert.equal(op.target,'studio:ink:'+drawingId+':'+actor.replaceAll('-',''));
      if(label!=='teacher'&&op.stream==='shared')assert.equal(room.mode,'shared','teacher-led students have no shared drawing write');
      assert.deepEqual(Object.keys(op.value),['strokes']);const {strokes}=op.value;
      assert(Array.isArray(strokes)&&strokes.length<=32);assert(strokes.reduce((n,stroke)=>n+stroke.length,0)<=1024);
      for(const stroke of strokes){assert(stroke.length>=1&&stroke.length<=128);for(const point of stroke)assert(Array.isArray(point)&&point.length===2&&Number.isInteger(point[0])&&point[0]>=0&&point[0]<=1000&&Number.isInteger(point[1])&&point[1]>=0&&point[1]<=600);}
     }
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
 await ctx.routeWebSocket(url=>url.href===address.replace(/^https/,'wss')+'/hubs/interactives',ws=>mapSocket(ws,label));
 await ctx.addCookies([{name:label==='teacher'?'qa_teacher':'qa_student',value:label==='teacher'?'north':'1',url:address,httpOnly:true}]);
 return ctx;
}
async function open(label,ctx,hash=''){
 const p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(String(e)));
 const role=label==='teacher'?'teacher':'student';
 await p.goto(address+'/board-pilot/cabinet/'+role+'.html'+hash);
 const ready=p.locator('[data-tas-react-shell][data-cabinet-role="'+role+'"]'),retry=p.getByRole('button',{name:'Повторить',exact:true});
 await ready.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await ready.waitFor();return p;
}
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const slider=root=>root.getByRole('slider');
const level=root=>root.locator('[data-studio-level]');
const drawing=root=>root.locator('[data-studio-block="drawing"]');
const paper=root=>drawing(root).locator('svg[aria-label^="Поле рисования"]');
async function draw(root){const svg=paper(root);await svg.press('Space');await svg.press('ArrowRight');await svg.press('Space');}
async function eventually(check,label){for(let i=0;i<80;i++){if(check())return;await new Promise(r=>setTimeout(r,100));}assert.fail(label);}
async function inkCount(root,own,peers){await root.page().waitForFunction(([selector,o,p])=>{const el=document.querySelector(selector);return el?.querySelectorAll('[data-studio-ink]').length===o&&el?.querySelectorAll('[data-studio-peer-ink] > polyline, [data-studio-peer-ink] > circle').length===p;},['[data-tas-studio-live="'+await root.getAttribute('data-tas-studio-live')+'"]',own,peers]);}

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
 await clickCabinetNav(t,'studio');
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
 if(composition){
  // Board iframe is a deliberately inert mount probe, not the Excalidraw engine.
  // Existing real-board browser suite separately verifies real editor persistence.
  await clickCabinetNav(t,'overview');
  await button(t,'Открыть: '+teacherRows.north.className).click();
  const nearest=t.getByRole('region',{name:'Занятия класса'});await nearest.waitFor();lessonId=await nearest.getAttribute('data-lesson-id');assert.ok([teacherRows.north.lessonId,teacherRows.north.nextLessonId].includes(lessonId),'exact scheduled fixture lesson');await button(nearest,'Открыть занятие').click();
  await button(t,'Открыть пространство занятия').click();
  const td=t.locator('dialog.tas-react-lesson-dialog');await td.waitFor();
  const boardProbe=async(page,dialog,role)=>{
   const iframe=dialog.locator('iframe');await iframe.waitFor({state:'attached'});
   const frame=await (await iframe.elementHandle()).contentFrame();assert.ok(frame);
   await frame.locator('html[data-lesson="'+lessonId+'"][data-role="'+role+'"]').waitFor({state:'attached'});
   await page.evaluate(()=>window.qaOriginalBoard=document.querySelector('dialog.tas-react-lesson-dialog iframe'));
   return frame;
  };
  const tb=await boardProbe(t,td,'teacher');await tb.getByRole('textbox',{name:'Board probe'}).fill('teacher preserved');
  if(puzzle){
   // Forged top-level message cannot open the trusted iframe's picker.
   await t.evaluate(()=>window.postMessage({type:'tas:open-native-studio'},location.origin));await tb.getByRole('button',{name:'Интерактивы',exact:true}).waitFor();
   assert.equal(await td.locator('[data-workspace-view="board"]').count(),1);
   let unblock;pickerDelay=new Promise(resolve=>unblock=resolve);
   await tb.getByRole('button',{name:'Интерактивы',exact:true}).click();await td.locator('[data-workspace-view="interactive-picker"]').waitFor();
   assert(await td.locator('iframe').isVisible(),'board visible behind native selector');
   await td.getByText('Загружаем интерактивы…',{exact:true}).waitFor();
   await td.getByRole('button',{name:'Закрыть',exact:true}).click();await td.locator('[data-workspace-view="board"]').waitFor();assert(await tb.locator('#puzzle').evaluate(e=>document.activeElement===e),'close during loading restores focus');
   unblock();pickerDelay=null;
   await tb.getByRole('button',{name:'Интерактивы',exact:true}).click();await td.locator('[data-workspace-view="interactive-picker"]').waitFor();await t.keyboard.press('Escape');await td.locator('[data-workspace-view="board"]').waitFor();assert(await tb.locator('#puzzle').evaluate(e=>document.activeElement===e),'Escape restores actual iframe focus');
   await tb.getByRole('button',{name:'Интерактивы',exact:true}).click();await td.locator('[data-workspace-view="interactive-picker"]').waitFor();
  }else await button(td,'Интерактивы').click();
  const tp=td.locator('[data-lesson-studio-pane="teacher"]');
  if(puzzle){await tp.getByRole('textbox',{name:'Поиск готового урока'}).fill('QA:');if(process.env.TAS_STUDIO_QA_ARTIFACTS)await t.screenshot({path:process.env.TAS_STUDIO_QA_ARTIFACTS+'/puzzle-native-drawer.png'});await tp.getByRole('button',{name:title+' Версия 1',exact:true}).click();}
  else await chooseSelect(tp.getByRole('combobox',{name:'Материал'}),publishedLesson);
  assert.equal(await tp.getByText('QA unrelated scheduled room',{exact:true}).count(),0);
  assert.equal(await tp.getByText('QA unscheduled room',{exact:true}).count(),0);
  const ca=await makeContext(1,{width:1440,height:900});let a,ad,al,ab,link;
  if(activation){
   // Learner opens one scheduled lesson URL before any interactive is launched.
   await tp.getByText('Одна ссылка на всё занятие',{exact:true}).click();
   link=new URL(await tp.getByRole('textbox',{name:'Ссылка для учеников',exact:true}).inputValue());
   assert.equal(link.origin,address);assert.equal(link.hash,'#lesson-room='+lessonId);
   a=await open(1,ca,link.hash);ad=a.locator('dialog.tas-react-lesson-dialog');al=live(a,'student');await ad.waitFor();
   ab=await boardProbe(a,ad,'student');await ab.getByRole('textbox',{name:'Board probe'}).fill('pupil preserved');
   assert.equal(await al.count(),0);assert.equal(pointerRevision,0);if(puzzle)assert.equal(await ab.getByRole('button',{name:'Интерактивы',exact:true}).count(),0,'pupil cannot open teacher launcher');
   await t.bringToFront();
  }
  await button(tp,'Открыть интерактив').click();const tl=live(t,'teacher');await connected(tl);if(puzzle){await td.locator('[data-workspace-view="interactives"]').waitFor();if(process.env.TAS_STUDIO_QA_ARTIFACTS)await t.screenshot({path:process.env.TAS_STUDIO_QA_ARTIFACTS+'/puzzle-native-stage.png'});}
  if(activation){
   await eventually(()=>pointerRevision===1&&rooms.has(pointerSession),'teacher launch did not publish active pointer');
   await a.bringToFront();await connected(al); // NO learner link click or manual tab open.
  }else{
   link=new URL(await t.getByRole('textbox',{name:'Ссылка для учеников'}).inputValue());
   assert.equal(link.origin,address);assert.match(link.hash,/^#studio-session=/);
   a=await open(1,ca,link.hash);ad=a.locator('dialog.tas-react-lesson-dialog');al=live(a,'student');await ad.waitFor();await connected(al);
   ab=await boardProbe(a,ad,'student');await button(ad,'Доска').click();await ab.getByRole('textbox',{name:'Board probe'}).fill('pupil preserved');
   await button(ad,'Интерактивы').click();await connected(al);
  }
  // A copied scheduled deep-link is not an entitlement to either Studio or board.
  const denied=await makeContext(3,{width:390,height:844}),x=await open(3,denied,link.hash);
  if(activation)await x.getByText('Занятие недоступно для вашего аккаунта.',{exact:true}).waitFor();
  else await x.getByRole('alert').filter({hasText:'В этом кабинете совместный урок недоступен.'}).waitFor();
  assert.equal(await x.locator('dialog.tas-react-lesson-dialog iframe').count(),0);
  assert.equal(await live(x,'student').count(),0);assert(!joins.some(j=>j.label===3));await denied.close();
  if(singleScene){
   const teacherMaze=tl.locator('[data-studio-block="maze"]'),pupilMaze=al.locator('[data-studio-block="maze"]');
   await teacherMaze.waitFor();await pupilMaze.waitFor();
   assert.equal(await tl.locator('[data-studio-block]').count(),1);assert.equal(await al.locator('[data-studio-block]').count(),1);
   await a.bringToFront();await pupilMaze.getByRole('textbox',{name:'Ваш ответ'}).fill('6');await button(pupilMaze,'Проверить и пройти').click();await pupilMaze.locator('[data-maze-node="exit"]').waitFor();
   await t.bringToFront();await button(tp,'Показать доску всем').click();await eventually(()=>pointerRevision===2&&pointerSession===null,'standalone game board pointer not published');
   await a.bringToFront();await ab.getByRole('textbox',{name:'Board probe'}).waitFor();assert.equal(await ab.getByRole('textbox',{name:'Board probe'}).inputValue(),'pupil preserved');
   await t.bringToFront();await tb.getByRole('button',{name:'Интерактивы',exact:true}).click();await td.locator('[data-workspace-view="interactive-picker"]').waitFor();await td.getByRole('button',{name:'Продолжить: '+title,exact:true}).click();
   await eventually(()=>pointerRevision===3&&pointerSession===pointerWrites[0].sessionId,'standalone game must restore same published room');
   await a.bringToFront();await connected(al);await pupilMaze.locator('[data-maze-node="exit"]').waitFor();
   assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);console.log('PASS published standalone one-scene game search, native open, existing pupil link, private Maze answer, return to board and resume same room/progress. Synthetic browser transport.');
  }else{
  await t.bringToFront();await slider(tl).press('ArrowRight');await a.bringToFront();await expectLevel(al,1);
  const answer=al.getByRole('textbox',{name:'Сколько пересечений при a = 0?',exact:true});await answer.fill('1');
  if(annotations){
   const bar=root=>root.getByRole('group',{name:'Рисование поверх урока'});
   const surface=(root,id)=>root.locator('[data-studio-annotation-surface="'+id+'"]');
   const own=(root,id)=>surface(root,id).locator('[data-studio-annotation-own]');
   const peer=(root,id)=>surface(root,id).locator('[data-studio-annotation-peer]');
   async function line(root,id){
    await button(bar(root),'Карандаш').click();
    const svg=surface(root,id);await svg.waitFor();await svg.press('Space');await svg.press('ArrowRight');await svg.press('ArrowDown');await svg.press('Space');
    await own(root,id).first().waitFor();await connected(root);
   }
   await t.bringToFront();await line(tl,'p0.b0');await button(bar(tl),'Задания').click();
   await a.bringToFront();await peer(al,'p0.b0').first().waitFor();
   const graph=al.locator('[data-studio-graph="'+graphId+'"]');const bounds=await graph.boundingBox(),overlay=await surface(al,'p0.b0').boundingBox();
   assert.ok(Math.abs(bounds.x-overlay.x)<2&&Math.abs(bounds.y-overlay.y)<2&&Math.abs(bounds.width-overlay.width)<2&&Math.abs(bounds.height-overlay.height)<2,'overlay anchored to graph on student');
   const sharedPoints=await peer(al,'p0.b0').locator('polyline').last().getAttribute('points');
   await a.setViewportSize({width:390,height:844});assert.equal(await peer(al,'p0.b0').locator('polyline').last().getAttribute('points'),sharedPoints,'normalized geometry survives viewport resize');
   await a.setViewportSize({width:1440,height:900});
   await button(al,'Свой экран').click();await line(al,'p0.b0');assert.equal(await peer(al,'p0.b0').count(),0);
   await button(bar(al),'Очистить мои линии').click();await own(al,'p0.b0').first().waitFor({state:'detached'});await connected(al);
   await button(bar(al),'Отменить линию').click();await own(al,'p0.b0').first().waitFor();
   await button(bar(al),'Задания').click();await button(al,'Общий экран').click();await peer(al,'p0.b0').first().waitFor();
   assert.equal(await own(al,'p0.b0').count(),0,'private annotation never appears on shared surface');
   await t.bringToFront();await button(tl,'Страница 3').click();await line(tl,'p2.b0.s0');await button(bar(tl),'Задания').click();
   await a.bringToFront();await peer(al,'p2.b0.s0').first().waitFor();await button(al,'Свой экран').click();
   await line(al,'p2.b0.s0');await button(bar(al),'Задания').click();
   const maze=al.locator('[data-studio-block="maze"]');await maze.getByRole('textbox',{name:'Ваш ответ'}).fill('5');await button(maze,'Проверить и пройти').click();
   await maze.locator('[data-maze-node="c-1"]').waitFor();await button(bar(al),'Карандаш').click();await surface(al,'p2.b0.s1').waitFor();
   assert.equal(await own(al,'p2.b0.s1').count(),0,'previous scene ink must not leak');await line(al,'p2.b0.s1');await button(bar(al),'Задания').click();
   await maze.getByRole('button',{name:/Вернуться/}).click();await maze.locator('[data-maze-node="q-1"]').waitFor();
   await own(al,'p2.b0.s0').first().waitFor();assert.equal(await surface(al,'p2.b0.s1').count(),0);
   await button(al,'Общий экран').click();await peer(al,'p2.b0.s0').first().waitFor();
   await t.bringToFront();await button(tl,'Страница 1').click();await a.bringToFront();await expectLevel(al,1);await peer(al,'p0.b0').first().waitFor();
   assert.equal(await answer.inputValue(),'1');
  }
  const joinCount=joins.length;
  if(activation){
   await t.bringToFront();await button(tp,'Показать доску всем').click();await eventually(()=>pointerRevision===2&&pointerSession===null,'board pointer not published');
   await a.bringToFront();await ab.getByRole('textbox',{name:'Board probe'}).waitFor();
   assert.equal(await ab.getByRole('textbox',{name:'Board probe'}).inputValue(),'pupil preserved');
   assert.ok(await a.evaluate(()=>window.qaOriginalBoard===document.querySelector('dialog.tas-react-lesson-dialog iframe')));
   await t.bringToFront();if(puzzle){await tb.getByRole('button',{name:'Интерактивы',exact:true}).click();await td.locator('[data-workspace-view="interactive-picker"]').waitFor();await td.getByRole('button',{name:'Продолжить: '+title,exact:true}).click();}else{await button(td,'Интерактивы').click();await button(tp,'Показать ученикам').click();}
   await eventually(()=>pointerRevision===3&&pointerSession===pointerWrites[0].sessionId,'same material pointer not restored');
   await a.bringToFront();await connected(al);await expectLevel(al,1);assert.equal(await answer.inputValue(),'1');assert.equal(joins.length,joinCount);
  }
  for(const [page,dialog,frame,value] of [[t,td,tb,'teacher preserved'],[a,ad,ab,'pupil preserved']]){
   await page.bringToFront();await button(dialog,'Доска').click();assert.equal(await frame.getByRole('textbox',{name:'Board probe'}).inputValue(),value);
   assert.ok(await page.evaluate(()=>window.qaOriginalBoard===document.querySelector('dialog.tas-react-lesson-dialog iframe')),'same board DOM node');
   await button(dialog,'Интерактивы').click();
  }
  await connected(al);await expectLevel(al,1);assert.equal(await answer.inputValue(),'1');assert.equal(joins.length,joinCount,'no Hub rejoin on tab switch');
  await button(a,'Сдать урок').click();await button(a,'Подтвердить сдачу').click();await a.getByRole('heading',{name:'Результат: 1 из 1',exact:true}).waitFor();
  assert.equal(writes.filter(w=>w.label===1&&(!annotations||w.kind!=='ink'||w.stream!=='personal'||!w.target.startsWith('studio:annotation:'))).length,0,'private answer never emitted to shared journal');
  assert.equal(requests.filter(r=>r.path.endsWith('/attempt')).length,1);
  if(puzzle){await t.bringToFront();await button(td,'Доска').click();await tb.getByRole('button',{name:'Интерактивы',exact:true}).click();await td.locator('[data-workspace-view="interactive-picker"]').waitFor();pickerRevoked=true;await td.getByText('Занятие больше недоступно.',{exact:true}).waitFor({timeout:15000});assert.equal(await td.getByRole('button',{name:'Открыть интерактив',exact:true}).count(),0);await td.getByRole('button',{name:'Закрыть',exact:true}).click();await td.locator('[data-workspace-view="board"]').waitFor();assert(await tb.locator('#puzzle').evaluate(e=>document.activeElement===e));assert.equal(pointerRevision,3);}
  assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
  console.log('PASS scheduled teacher/student cabinet'+(puzzle?', trusted teacher puzzle + native drawer + selected published card':'')+(activation?', one-link teacher-controlled pointer three revisions':'')+', board mount probe, graph and private attempt preserved across scenes; synthetic journal/board, not DB or live media proof.'+(annotations?' Shared/personal overlay, responsive coordinates and distinct Maze scenes also PASS.':''));
  }
 }else{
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
  // Teacher-led drawing uses the same protected scope as graph navigation.
 const beforeInk=writes.length;assert.equal(await paper(al).getAttribute('tabindex'),'-1');await draw(al);assert.equal(writes.length,beforeInk,'guided shared ink cannot be authored by pupils');
 await draw(tl);await Promise.all([inkCount(tl,1,0),inkCount(al,0,1),inkCount(bl,0,1)]);await connected(tl);
 await button(al,'Свой экран').click();await expectLevel(al,0);
 assert.equal(await slider(al).isEnabled(),true,'own graph remains writable');
 await slider(al).press('ArrowLeft');await expectLevel(al,-1);await connected(al);
 await expectLevel(tl,1);await expectLevel(bl,1);
 await inkCount(al,0,0);await draw(al);await inkCount(al,1,0);await eventually(()=>writes.some(w=>w.room===room.id&&w.label===1&&w.kind==='ink'&&w.stream==='personal'&&w.value.strokes.length===1),'private ink was not committed');await connected(al);
 await Promise.all([inkCount(tl,1,0),inkCount(bl,0,1)]);
 await button(bl,'Свой экран').click();await expectLevel(bl,0);await inkCount(bl,0,0); // Other pupil did not receive A's calculation or ink.
 // Reconnect A and inspect its private saved ink, not a local browser cache.
 const ownSocket=sockets.find(s=>s.label===1&&s.roomId===room.id&&s.live);assert.ok(ownSocket);await ownSocket.ws.close({code:1001,reason:'synthetic drawing reconnect'});
 await eventually(()=>joins.filter(row=>row.label===1&&row.id===room.id).length>=2,'private drawing did not reconnect');await connected(al);await inkCount(al,1,0);
 await Promise.all([button(al,'Общий экран').click(),button(bl,'Общий экран').click()]);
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
 assert.deepEqual(writes.filter(w=>w.room===room.id&&w.stream==='personal'&&w.kind==='object').map(w=>[w.label,w.value]),[[1,{value:-1}]]);
 assert.deepEqual(writes.filter(w=>w.room===room.id&&w.stream==='shared'&&w.kind!=='ink').map(w=>w.label),[...Array(4)].map(()=> 'teacher'));
 assert.deepEqual(writes.filter(w=>w.room===room.id&&w.kind==='ink').map(w=>[w.label,w.stream,w.value.strokes.length]),[['teacher','shared',1],[1,'personal',1]]);
 await Promise.all([inkCount(tl,1,0),inkCount(al,0,1),inkCount(bl,0,1)]);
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
 // Each participant owns only their drawing snapshot. Undo on A must leave
 // B's confirmed stroke visible on all three peers.
 await draw(sal);await Promise.all([inkCount(sal,1,0),inkCount(sbl,0,1),inkCount(stl,0,1)]);await connected(sal);
 await draw(sbl);await Promise.all([inkCount(sal,1,1),inkCount(sbl,1,1),inkCount(stl,0,2)]);await connected(sbl);
 await button(drawing(sal),'Отменить линию').click();await Promise.all([inkCount(sal,0,1),inkCount(sbl,1,0),inkCount(stl,0,1)]);await connected(sal);
 assert.deepEqual(writes.filter(w=>w.room===shared.id&&w.kind==='ink').map(w=>[w.label,w.stream,w.value.strokes.length]),[[1,'shared',1],[2,'shared',1],[1,'shared',0]]);
 const submitted=sbl.getByRole('textbox',{name:'Сколько пересечений при a = 0?',exact:true});
 await submitted.fill('1');await button(b2,'Сдать урок').click();await button(b2,'Подтвердить сдачу').click();
 await b2.getByRole('heading',{name:'Результат: 1 из 1',exact:true}).waitFor();
 assert.equal(await sal.getByRole('textbox',{name:'Сколько пересечений при a = 0?',exact:true}).inputValue(),'','peer sees no pupil answer');
 assert.equal(await stl.getByText('Результат: 1 из 1',{exact:true}).count(),0,'teacher shared screen stays independent from the personal score');
 assert.deepEqual(writes.filter(w=>w.room===shared.id&&w.kind!=='ink').map(w=>[w.label,w.kind,w.stream,w.value]),[[1,'object','shared',{value:1}]]);
 assert.deepEqual(requests.filter(x=>x.path.endsWith('/attempt')).map(x=>[x.label,x.method]),[[2,'POST']]);
 // Canonical teacher termination: cancel first, then an authoritative command.
 // A has an unsaved personal answer; B already has an immutable result. A
 // terminal Hub response must switch view without discarding either pupil state.
 await sal.getByRole('textbox',{name:'Сколько пересечений при a = 0?',exact:true}).fill('1');
 const endPath='teacher/studio/sessions/'+shared.id+'/end',endCount=()=>requests.filter(x=>x.method==='PUT'&&x.path===endPath).length;
 const endButton=button(t2,'Завершить урок');await endButton.click();
 const confirm=t2.getByRole('dialog',{name:'Завершить совместный урок?',exact:true});
 await button(confirm,'Отмена').click();assert.equal(endCount(),0,'cancel does not end the room');await connected(stl);
 await endButton.click();const [endResponse]=await Promise.all([
  t2.waitForResponse(r=>r.request().method()==='PUT'&&apiPath(new URL(r.url()))===endPath),button(confirm,'Завершить для всех').click()
 ]);
 assert.ok(endResponse.ok());assert.deepEqual(await endResponse.json(),{id:shared.id,status:'ended',endedAt:rooms.get(shared.id).endedAt});assert.equal(endCount(),1);
 const endedRegion=page=>page.getByRole('region',{name:'Совместный урок завершён',exact:true});
 await Promise.all([t2,a2,b2].map(p=>endedRegion(p).waitFor()));
 assert(terminalRequests.some(r=>r.id===shared.id&&r.label===1),'learner A saw server terminal Hub response');
 assert(terminalRequests.some(r=>r.id===shared.id&&r.label===2),'learner B saw server terminal Hub response');
 assert.equal(await live(t2,'teacher').count(),0);
 assert.equal(await t2.getByRole('textbox',{name:'Ссылка для учеников',exact:true}).count(),0,'closed teacher room must not retain an orphaned visible join link');
 const aAssignment=roster(rooms.get(shared.id))[0].assignmentId,bAssignment=roster(rooms.get(shared.id))[1].assignmentId;
 const personal=(page,aid)=>page.locator('[data-tas-studio-assignment-id="'+aid+'"]');
 const pa=personal(a2,aAssignment),pb=personal(b2,bAssignment),question='Сколько пересечений при a = 0?';
 await pa.getByRole('textbox',{name:question,exact:true}).waitFor();
 assert.equal(await pa.getByRole('textbox',{name:question,exact:true}).inputValue(),'1','unsaved answer survives shared-room terminal transition');
 assert.equal(await live(a2,'student').count(),0);assert.equal(await live(b2,'student').count(),0);
 await pb.getByRole('heading',{name:'Результат: 1 из 1',exact:true}).waitFor();
 const previousB=structuredClone(attempts.get(bAssignment)),sharedWrites=writes.length;
 await button(pa,'Сдать урок').click();await button(a2,'Подтвердить сдачу').click();await pa.getByRole('heading',{name:'Результат: 1 из 1',exact:true}).waitFor();
 assert.equal(attempts.get(aAssignment).points,1);assert.deepEqual(attempts.get(bAssignment),previousB);
 assert.equal(writes.length,sharedWrites,'post-end personal submission must never mutate the shared journal');
 assert.deepEqual(requests.filter(x=>x.path.endsWith('/attempt')).map(x=>[x.label,x.method]),[[2,'POST'],[1,'POST']]);
 // An ended deep link is a personal view, not a new Hub Join. The historic
 // teacher view is similarly read-only and the discovery list has active rooms only.
 const joinCount=()=>joins.filter(j=>j.id===shared.id).length;const endedJoins=joinCount();
 await b2.reload();await endedRegion(b2).waitFor();await pb.getByRole('heading',{name:'Результат: 1 из 1',exact:true}).waitFor();
 assert.equal(joinCount(),endedJoins,'opening ended pupil link does not join Hub');assert.deepEqual(attempts.get(bAssignment),previousB);
 await button(pb,'К списку уроков').click();const discovery=b2.getByRole('region',{name:'Совместные уроки',exact:true});
 await button(discovery,'Обновить список комнат').waitFor();
 assert.equal(await button(discovery,/^Присоединиться к уроку/).count(),1,'ended room removed from student discovery; first room remains active');
 await button(endedRegion(t2),'К урокам Studio').click();await button(t2,/^Просмотреть завершённую комнату/).click();await endedRegion(t2).waitFor();
 assert.equal(joinCount(),endedJoins,'teacher history of ended room must not join Hub');assert.equal(await button(t2,'Завершить урок').count(),0);
 assert.equal(endCount(),1,'viewing an ended room never repeats the command');
 await sa.close();await sb.close();await st.close();
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 assert.deepEqual(f.requests.filter(r=>!['GET','HEAD'].includes(r.method)&&!r.path.includes('sessions')),[],'old API must not receive writes');
 console.log('PASS Studio live canonical teacher-led + shared UI via existing SignalR SDK: graph/page sync, distinct pupils/private graph, durable ack UI, reconnect same version, personal answer HTTP only, denied seat never joins, pupil room discovery, private and shared drawing, peer-safe undo and terminal lifecycle with preserved personal attempts and readonly history, mobile; no iframe/legacy writes. Simulated journal, not backend authorization proof.');
 }}finally{await browser?.close();await f.close();}
