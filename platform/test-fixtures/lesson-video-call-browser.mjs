import assert from 'node:assert/strict';
import https from 'node:https';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {studentVideoLessonId,videoAvailability,readMediaPreferences} from '../lesson-video-call.mjs';

const here=createRequire(import.meta.url);
const {chromium}=here(process.env.TAS_TEST_PLAYWRIGHT_MODULE||'playwright');
const chromiumPath=process.env.TAS_TEST_CHROMIUM||undefined;
const lesson='532a23e2-68e9-4eb8-a0e3-44c19810f082';
const lessonOther='ab2b4d34-cf44-41d1-8839-23ba752cac4d';
const room='c96951cd-d1c3-448e-ba18-9ef08f92e173';
for(const role of ['teacher','student']){
  const stock=await readFile(new URL('../'+role+'.html',import.meta.url),'utf8');
  assert.match(stock,new RegExp('location[.]replace[(]\'https://[^/]+/board-pilot/cabinet/'+role+'[.]html'));
}
assert.equal(studentVideoLessonId('#lesson-call='+lesson),lesson);
for(const hash of ['', '#board='+lesson,'#lesson-call='+lesson+'&anything=1','#lesson-call=00000000-0000-0000-0000-000000000000'])
  assert.equal(studentVideoLessonId(hash),null);
assert.equal(videoAvailability({available:true,canStart:true},'teacher'),null);
assert.deepEqual(videoAvailability({available:true,canStart:true,session:{id:room,generation:1}},'student'),
  {canStart:false,session:{id:room,generation:1}});
assert.deepEqual(readMediaPreferences({getItem:()=>'{broken'},'fixture'),{mic:false,camera:false,micId:'',cameraId:''});
assert.deepEqual(readMediaPreferences({getItem:()=>JSON.stringify({mic:'true',camera:true,token:'ignored',cameraId:'fixture'})},'fixture'),
  {mic:false,camera:true,micId:'',cameraId:'fixture'});
const observed=state=>({available:true,canStart:false,session:{id:room,generation:1},state,canEnd:true,canJoin:true});
assert.equal(videoAvailability({...observed('active'),canEnd:'true'},'teacher'),null);
assert.equal(videoAvailability(observed('active'),'student').canEnd,false);
assert.equal(videoAvailability(observed('ended'),'teacher').canJoin,false);
assert.equal(videoAvailability(observed('ending'),'teacher').canEnd,false);

const pageSource=(marker,board,guarded,role)=>`<!doctype html><html><head><meta charset="utf-8">${marker?'<meta name="tas-video-call-preview" content="1">':''}${guarded?'<meta name="tas-video-private-access" content="1">':''}${board?'<meta name="tas-board-hosted" content="'+origin+'"><link rel="stylesheet" href="./design-tokens.css"><link rel="stylesheet" href="./cabinet.css">':''}</head><body class="${board?role+'-cabinet':''}"><h1>Занятие</h1><div id="board"><textarea>Неизменная доска</textarea></div><div id="slot" hidden></div><script type="module">
import {createLessonVideoMount} from './lesson-video-call.mjs';
import {createLessonBoard} from './lesson-board-ui.mjs';
import {createLessonWorkspaceContent} from './lesson-workspace-content.mjs';
import {saveProtectedFile} from './material-file.mjs';
window.initTestUi=(auth,mediaToken)=>{
delete window.initTestUi;
const role=location.pathname.endsWith('/student.html')?'student':'teacher';
let authReads=0, loads=0, connects=0, leaves=0, stopped=0, transitions=[],deviceOptions=[],currentRoom,failNextDisconnect=false;
let holdDisconnect=false,rejectDisconnect=null,holdNextCameraOff=false,settleCameraOff=null;
class FakeRoom {
  constructor(){currentRoom=this;this.state='new';this.listeners=new Map();this.localParticipant={
    setMicrophoneEnabled:async (value,options)=>{transitions.push(['mic',value]);deviceOptions.push(['mic',options?.deviceId||'']);},
    setCameraEnabled:async (value,options)=>{
      transitions.push(['camera',value]);deviceOptions.push(['camera',options?.deviceId||'']);
      if(!value&&holdNextCameraOff){
        holdNextCameraOff=false;
        await new Promise((resolve,reject)=>{settleCameraOff=success=>success?resolve():reject(new Error());});
      }
    },
    connectionQuality:'unknown',
    trackPublications:new Map([['fake-local',{track:{stop(){stopped++;}}}]])
  };}
  on(type,fn){this.listeners.set(type,fn);}
  async connect(url,token){if(url!=='wss://synthetic.invalid/'||token!==mediaToken)throw Error();connects++;this.state='connected';}
  async disconnect(){
    if(failNextDisconnect){failNextDisconnect=false;throw Error();}
    if(holdDisconnect){holdDisconnect=false;await new Promise((_,reject)=>{rejectDisconnect=reject;});}
    leaves++;this.state='disconnected';this.listeners.get('dc')?.();
  }
}
const sdkLoader=async()=>{loads++;return {Room:FakeRoom,DisconnectReason:{ROOM_DELETED:52},
  ConnectionQuality:{Poor:'poor',Lost:'lost',Good:'good',Excellent:'excellent',Unknown:'unknown'},
  RoomEvent:{TrackSubscribed:'sub',TrackUnsubscribed:'unsub',Disconnected:'dc',Reconnecting:'reconnecting',Reconnected:'reconnected',ConnectionQualityChanged:'quality'}};};
const usePinnedSdk=new URL(location.href).searchParams.get('sdk')==='native';
const panelFile='c0c5ab12-0ad9-4cca-9898-249074a4cbee',panelTask='e1d23bcd-9793-4cac-b29d-c61969d9d335';
const privateHeaders={Authorization:'Bearer '+auth};
const withContent=createLessonWorkspaceContent({
  load:async(lessonId,signal)=>{
    if(role==='teacher')return {lessonId,materials:[{fileId:panelFile,title:'Рабочий лист учителя',fileName:'worksheet.txt'}],
      assignments:[{id:panelTask,title:'Задание занятия',deadlineAt:'2099-12-24T11:00:00Z',submitted:false,graded:false}]};
    const reply=await fetch('/api/v1/student/lessons/'+lessonId+'/workspace-content',
      {headers:privateHeaders,credentials:'same-origin',signal});
    if(!reply.ok)throw Error();return reply.json();
  },
  download:(_lesson,file)=>saveProtectedFile(location.origin,auth,file.fileId,file.fileName,role==='student'),
  manage:role==='teacher'?(_lesson,_kind,close)=>close():undefined,
  submit:role==='student'?async(_lesson,assignmentId,answer)=>{
    const reply=await fetch('/api/v1/homework/native/submissions',{method:'POST',
      headers:{...privateHeaders,'Content-Type':'application/json'},body:JSON.stringify({assignmentId,answer,submissionId:crypto.randomUUID()})});
    if(!reply.ok)throw Error();
  }:undefined
});
const board=createLessonBoard(location.origin,()=>auth,role,()=>null,
  new URL(location.href).searchParams.has('contents')?withContent:null);
const mount=createLessonVideoMount({role,getToken:()=>{authReads++;return auth;},sdkLoader:usePinnedSdk?undefined:sdkLoader,
  openBoard:board.callEnabled?board.openCallBoard:undefined});
window.testUi={
  sync:(lesson,key=1)=>mount.sync(document.getElementById('slot'),lesson,key), clear:()=>mount.clear(),
  reset:()=>mount.reset(),
  failLeave:()=>{failNextDisconnect=true;},
  holdLeave:()=>{holdDisconnect=true;},
  rejectLeave:()=>{const reject=rejectDisconnect;rejectDisconnect=null;reject(new Error());},
  holdCameraOff:()=>{holdNextCameraOff=true;},
  settleCameraOff:(success)=>{const settle=settleCameraOff;settleCameraOff=null;settle(success);},
  network:(event,reason)=>currentRoom.listeners.get(event)?.(reason),
  quality:(value,local=true)=>{
    const participant=local?currentRoom.localParticipant:{};
    if(local)participant.connectionQuality=value;
    currentRoom.listeners.get('quality')?.(value,participant);
  },
  auditBoardFlags:()=>({ordinary:board.enabled,combined:board.callEnabled}),
  liveRemote:()=>currentRoom.listeners.get('sub')?.({kind:'video',attach(){
    const node=document.createElement('video');node.muted=true;
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    ctx.fillRect(0,0,50,50);
    node.srcObject=canvas.captureStream(10);
    node.stopFixture=()=>{clearInterval(timer);node.srcObject.getTracks().forEach(track=>track.stop());};
    let frame=0;const timer=setInterval(()=>{ctx.fillStyle=frame++%2?'magenta':'lime';ctx.fillRect(0,0,50,50);},90);
    return node;
  },detach(node){node.stopFixture();}},{trackSid:'combined-media-fixture'}),
  liveAudio:()=>currentRoom.listeners.get('sub')?.({kind:'audio',attach(){
    // Native Chromium playback clock; muted synthetic PCM only, no live microphone/device.
    const node=document.createElement('audio');node.muted=true;node.loop=true;
    const rate=8000,pcm=rate*30*2,bytes=new Uint8Array(44+pcm),view=new DataView(bytes.buffer);
    for(const [offset,label] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']])
      for(let i=0;i<4;i++)bytes[offset+i]=label.charCodeAt(i);
    view.setUint32(4,36+pcm,true);view.setUint32(16,16,true);view.setUint16(20,1,true);
    view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);
    view.setUint16(32,2,true);view.setUint16(34,16,true);view.setUint32(40,pcm,true);
    node.src=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
    return node;
  },detach(node){node.pause();URL.revokeObjectURL(node.src);node.removeAttribute('src');}},{trackSid:'combined-audio-fixture'}),
  fakeRemote:()=>currentRoom.listeners.get('sub')?.({kind:'video',attach(){
    const node=document.createElement('video');node.play=()=>Promise.resolve();return node;
  },detach(){}},{trackSid:'remote-fixture'}),
  remount:(lesson)=>{const old=document.getElementById('slot');const fresh=old.cloneNode(false);old.replaceWith(fresh);mount.sync(fresh,lesson,1);},
  audit:()=>({authReads,loads,connects,leaves,stopped,disconnectPending:!!rejectDisconnect,transitions,deviceOptions,local:localStorage.length,session:sessionStorage.length,
    hidden:document.getElementById('slot').hidden,board:document.querySelector('#board textarea').value,
    exposed:document.documentElement.outerHTML.includes(auth)||location.href.includes(auth)||
     document.documentElement.outerHTML.includes(mediaToken)||location.href.includes(mediaToken)})
};
};
</script></body></html>`;
const pilot='/video-pilot/cabinet/';
const admissionCookie='__Host-tas-pilot=local-admitted-fixture';
const gateProbes=[];

const pem=await mkdtemp(join(tmpdir(),'tas-video-ui-test-'));
let tls;
try {
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1',
    '-keyout',join(pem,'key.pem'),'-out',join(pem,'cert.pem')],{stdio:'ignore'});
  tls={key:await readFile(join(pem,'key.pem')),cert:await readFile(join(pem,'cert.pem'))};
} finally {await rm(pem,{recursive:true,force:true});}
const pending=[];
let mode='off', activeSession=false, joinFailure=false, joinDenied=false, api=[];
let observedState='active',observedGeneration=1,endResult='accepted',finishWait=null,permissionEnd=true;
const workspaceEvents=[];
let pendingPanelSubmission=null;
const panelFile='c0c5ab12-0ad9-4cca-9898-249074a4cbee',panelTask='e1d23bcd-9793-4cac-b29d-c61969d9d335';
async function serve(req,res){
  const url=new URL(req.url,'https://127.0.0.1');
  const path=url.pathname;
  const guarded=req.headers.host===new URL(protectedOrigin).host;
  if(guarded){
    if(path==='/pilot-access'){
      if(req.method==='GET')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'same-origin'})
        .end('<form action="/pilot-access" method="post"><input name="access"><button>Войти</button></form>');
      assert.equal(req.method,'POST');
      assert.equal(req.headers.origin,protectedOrigin);
      const body=[];for await(const chunk of req)body.push(chunk);
      assert.equal(Buffer.concat(body).toString(),'access=fixture');
      return res.writeHead(303,{'Location':pilot+'teacher.html?pilot=1',
        'Set-Cookie':admissionCookie+'; Secure; HttpOnly; SameSite=Strict; Path=/'}).end();
    }
    const admitted=req.headers.cookie?.split('; ').includes(admissionCookie)===true;
    if(path.startsWith('/api/v1/'))gateProbes.push({method:req.method,admitted,bearer:!!req.headers.authorization,
      ...(req.method==='POST'?{origin:req.headers.origin}:{})});
    if(!admitted)return res.writeHead(403).end();
  }
  const cabinetAsset=path.startsWith(pilot)?path.slice(pilot.length):'';
  if(['teacher.html','student.html'].includes(cabinetAsset)&&!url.searchParams.has('actual'))
    return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(pageSource(url.searchParams.get('pilot')==='1',url.searchParams.get('board')==='1',guarded,cabinetAsset.startsWith('student')?'student':'teacher'));
  if(path==='/board-pilot/board/')
    return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(`<!doctype html><meta charset="utf-8"><textarea aria-label="Лист доски">Сцена сохранена</textarea><script>
      window.__TAS_BOARD_HAS_PENDING=()=>!!window.pendingDraw;
      window.addEventListener('message',e=>{
        if(e.origin===location.origin&&e.source===parent&&e.data.type==='tas:open-lesson-board')
          document.body.dataset.lesson=e.data.session.lessonId;
      });
    </script>`);
  if(/^[a-z0-9-]+\.(?:mjs|css|html)$/.test(cabinetAsset)){
    let data;
    try{data=await readFile(new URL('../'+cabinetAsset,import.meta.url));}
    catch{return res.writeHead(404).end();}
    const type=cabinetAsset.endsWith('.mjs')?'text/javascript':cabinetAsset.endsWith('.css')?'text/css':'text/html; charset=utf-8';
    return res.writeHead(200,{'Content-Type':type}).end(data);
  }
  if(path==='/api/v1/student/lessons/'+lesson+'/workspace-content'||
     path==='/api/v1/files/'+panelFile+'/content'||path==='/api/v1/teacher/files/'+panelFile+'/content'||
     path==='/api/v1/homework/native/submissions'){
    const admitted=req.headers.authorization==='Bearer synthetic-cabinet-test-bearer';
    workspaceEvents.push({path,method:req.method,admitted});
    if(!admitted)return res.writeHead(401).end();
    if(path.endsWith('/workspace-content')){
      return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({
        lessonId:lesson,materials:[{fileId:panelFile,title:'Рабочий лист ученика',fileName:'worksheet.txt'}],
        assignments:[{id:panelTask,title:'Задание занятия',prompt:'Сформулируйте доказательство.',deadlineAt:'2099-12-24T11:00:00Z',submitted:false,graded:false}]
      }));
    }
    if(path.endsWith('/submissions')){
      assert.equal(req.method,'POST');
      let raw='';for await(const chunk of req)raw+=chunk;
      const body=JSON.parse(raw);
      assert.equal(body.assignmentId,panelTask);assert.equal(body.answer,'Тестовое решение');
      assert.match(body.submissionId,/^[0-9a-f-]{36}$/i);
      if(pendingPanelSubmission)await pendingPanelSubmission;
      return res.writeHead(201,{'Content-Type':'application/json'}).end('{}');
    }
    return res.writeHead(200,{'Content-Type':'text/plain'}).end('Synthetic current lesson worksheet');
  }
  if(!/^\/api\/v1\/(teacher|student)\/lessons\/[0-9a-f-]+\/video-call(\/(?:join|end))?$/.test(path))
    return res.writeHead(404).end();
  const authorized=req.headers.authorization==='Bearer synthetic-cabinet-test-bearer';
  const role=path.split('/')[3];
  const record={path,method:req.method,authorized,cookiePresent:!!req.headers.cookie};api.push(record);
  const send=(status,response)=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(response));
  if(!authorized)return send(401,{});
  if(req.method==='GET'){
    if(mode==='slow'){pending.push(()=>{if(!res.destroyed)send(200,{available:true,canStart:true,session:null});});return;}
    if(mode==='legacy')return send(404,{});
    if(mode==='failure')return send(503,{});
    if(mode==='off')return send(200,{available:false,canStart:false,session:null});
    if(mode==='observed-unavailable')return send(200,{available:false,canStart:false,session:{id:room,generation:observedGeneration},
      state:'unavailable',canEnd:false,canJoin:false});
    if(mode==='observed')return send(200,{available:true,canStart:role==='teacher'&&observedState==='idle',
      state:observedState,canEnd:role==='teacher'&&permissionEnd&&observedState==='active',canJoin:observedState==='active',
      session:observedState==='idle'?null:{id:room,generation:observedGeneration}});
    return send(200,{available:true,canStart:role==='teacher',session:activeSession?{id:room,generation:1}:null});
  }
  if(req.method==='POST'&&path.endsWith('/join')){
    let body='';for await(const chunk of req)body+=chunk;
    record.data=JSON.parse(body);
    if(joinDenied)return send(403,{});
    if(joinFailure)return send(503,{});
    return send(200,{url:'wss://synthetic.invalid/',token:'aaa.bbb.ccc',expiresAt:new Date(Date.now()+20000).toISOString()});
  }
  if(req.method==='POST'&&path.endsWith('/end')){
    if(role!=='teacher'||mode!=='observed')return send(404,{});
    let body='';for await(const chunk of req)body+=chunk;
    record.data=JSON.parse(body);
    const session={id:room,generation:observedGeneration};
    if(endResult==='unknown')return send(503,{state:'unknown'});
    if(endResult==='stale')return send(409,{});
    if(endResult==='wait'){finishWait=()=>{if(!res.destroyed)send(200,{state:'ended',session});};return;}
    if(endResult==='ended'){observedState='ended';return send(200,{state:'ended',session});}
    observedState='ending';
    return send(202,{state:'ending',session});
  }
  if(req.method==='POST'&&role==='teacher'){
    activeSession=true;if(mode==='observed')observedState='active';
    return send(200,{id:room,generation:observedGeneration});
  }
  return send(404,{});
}
const server=https.createServer(tls,serve), privateServer=https.createServer(tls,serve);
for(const s of [server,privateServer]){s.listen(0,'127.0.0.1');await once(s,'listening');}
const origin='https://127.0.0.1:'+server.address().port;
const protectedOrigin='https://127.0.0.1:'+privateServer.address().port;
let browser;
const errors=[];
const report=[];
const panel=page=>page.locator('.tas-lesson-video');
const audit=page=>page.evaluate(()=>window.testUi.audit());
const sync=(page,id,key=1)=>page.evaluate(([lesson,instance])=>window.testUi.sync(lesson,instance),[id,key]);
const noPanel=async page=>{
  assert.equal(await panel(page).count(),0);
  assert.equal((await audit(page)).hidden,true);
};
try{
  browser=await chromium.launch({executablePath:chromiumPath,args:['--no-sandbox','--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const ctx=await browser.newContext({ignoreHTTPSErrors:true}),ctx2=await browser.newContext({ignoreHTTPSErrors:true});
  for(const c of [ctx,ctx2])await c.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  async function open(context,role,pilotEnabled=true,pinnedSdk=false,board=false,contents=false) {
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+pilot+role+'.html'+(pilotEnabled?'?pilot=1'+(pinnedSdk?'&sdk=native':'')+(board?'&board=1':'')+(contents?'&contents=1':''):''));
    await page.waitForFunction(()=>typeof window.initTestUi==='function');
    await page.evaluate(([auth,media])=>window.initTestUi(auth,media),['synthetic-cabinet-test-bearer','aaa.bbb.ccc']);
    return page;
  }
  async function checkCombinedBoard(){
    mode='observed';observedState='active';permissionEnd=true;activeSession=true;
    for(const [role,context,width] of [['teacher',ctx,1280],['student',ctx2,390]]){
      const combined=await open(context,role,true,false,true,true);
      await combined.setViewportSize({width,height:760});
      await combined.emulateMedia({reducedMotion:'reduce'});
      if(role==='student')await combined.evaluate(()=>{Element.prototype.moveBefore=undefined;});
      assert.deepEqual(await combined.evaluate(()=>window.testUi.auditBoardFlags()),{ordinary:false,combined:true});
      await sync(combined,lesson);
      await combined.getByRole('button',{name:'Подключиться',exact:true}).click();
      await combined.locator('[data-call-state=connected]').waitFor();
      await combined.getByRole('button',{name:'Микрофон',exact:true}).click();
      await combined.getByRole('button',{name:'Камера',exact:true}).click();
      await combined.waitForFunction(()=>window.testUi.audit().transitions.length===2);
      await combined.evaluate(()=>{window.testUi.liveRemote();window.testUi.liveAudio();});
      await combined.waitForFunction(()=>['video','audio'].every(kind=>document.querySelector('[data-lesson-call-track='+kind+']')?.currentTime>0));
      await combined.evaluate(()=>{
        window.originalRoomVideo=document.querySelector('[data-lesson-call-track=video]');
        window.originalRoomAudio=document.querySelector('[data-lesson-call-track=audio]');
        window.originalAudioSrc=window.originalRoomAudio.src;
      });
      const waitAudio=async()=>{
        await combined.evaluate(()=>{window.beforeBoardAudio=window.originalRoomAudio.currentTime;});
        await combined.waitForFunction(()=>!window.originalRoomAudio.paused&&window.originalRoomAudio.currentTime>window.beforeBoardAudio+0.12);
      };
      for(let repeat=0;repeat<2;repeat++){
        await combined.getByRole('button',{name:'Открыть доску',exact:true}).click();
        const modal=combined.locator('dialog[open]');
        await modal.waitFor();
        const editor=modal.frameLocator('iframe');
        await editor.locator('body[data-lesson="'+lesson+'"]').waitFor();
        const panelInBoard=modal.locator('.tas-lesson-video');
        const workspace=modal.locator('.tas-board-work-area');
        const footer=modal.locator('.tas-board-workspace-footer');
        const dock=footer.locator('.tas-lesson-video-dock');
        await footer.waitFor();
        assert.equal(await combined.locator('.tas-lesson-video').count(),1);
        assert.equal(await modal.locator('.tas-lesson-video-dock').count(),1);
        assert.equal(await panelInBoard.locator('[data-lesson-call-track=video]').evaluate(node=>node===window.originalRoomVideo),true);
        assert.equal(await panelInBoard.locator('[data-lesson-call-track=audio]').evaluate(node=>
          node===window.originalRoomAudio&&node.src===window.originalAudioSrc),true);
        const mic=dock.getByRole('button',{name:'Микрофон',exact:true});
        const camera=dock.getByRole('button',{name:'Камера',exact:true});
        const end=dock.getByRole('button',{name:'Завершить для всех',exact:true});
        const leave=dock.getByRole('button',{name:'Выйти из звонка',exact:true});
        const share=dock.getByRole('button',{name:'Ссылка ученику',exact:true});
        assert.equal(await mic.getAttribute('aria-pressed'),'true');
        assert.equal(await camera.getAttribute('aria-pressed'),'true');
        assert.equal(await end.count(),role==='teacher'?1:0);
        const iconButtons=role==='teacher'?[mic,camera,leave,end]:[mic,camera,leave];
        if(role==='teacher'){
          assert.equal(await share.count(),1);
          iconButtons.push(share);
          assert.equal(await end.evaluate(el=>{
            const style=getComputedStyle(el);
            return [style.color,style.backgroundColor,style.borderColor].some(value=>{
              const [r,g,b]=(value.match(/[\d.]+/g)??[]).map(Number);
              return r>g+28&&r>b+18;
            });
          }),true);
        }else assert.equal(await share.count(),0);
        for(const button of iconButtons){
          assert.equal(await button.isVisible(),true);
          assert.equal(await button.locator('svg').count(),1);
          const hit=await button.boundingBox();
          assert.ok(hit.width>=44&&hit.height>=44,'icon hit target must be at least 44×44 CSS px');
          assert.ok(hit.y>=0&&hit.y+hit.height<=760,'dock buttons stay in viewport');
          const showEndLabel=width>=650&&await button.getAttribute('data-call-control')==='end';
          assert.equal(await button.evaluate(el=>[...el.childNodes].every(node=>{
            if(node.nodeType===Node.TEXT_NODE)return !node.textContent.trim();
            if(node.matches('svg')||!node.textContent.trim())return true;
            const style=getComputedStyle(node),{width,height}=node.getBoundingClientRect();
            return style.display==='none'||style.visibility==='hidden'||(width<=1&&height<=1&&style.overflow==='hidden');
          })),!showEndLabel,'compact controls hide labels except the wide red end action');
        }
        const roomView=modal.getByRole('button',{name:'Комната',exact:true});
        const boardView=modal.getByRole('button',{name:'Доска',exact:true});
        const views=modal.getByRole('group',{name:'Вид занятия',exact:true});
        const assertViewsFit=async(viewportWidth)=>{
          const geometry=await views.evaluate(nav=>{
            const navBox=nav.getBoundingClientRect();
            const top=nav.closest('header').getBoundingClientRect();
            return Array.from(nav.querySelectorAll('button'),button=>{
              const rect=button.getBoundingClientRect();
              const range=document.createRange();range.selectNodeContents(button);
              const label=range.getBoundingClientRect();
              const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
              return {title:button.textContent,left:rect.left,right:rect.right,
                width:rect.width,height:rect.height,labelLeft:label.left,labelRight:label.right,
                navLeft:navBox.left,navRight:navBox.right,bottom:rect.bottom,headerBottom:top.bottom,
                hit:!!hit&&button.contains(hit),active:button.getAttribute('aria-pressed')==='true'};
            });
          });
          assert.deepEqual(geometry.map(x=>x.title),['Комната','Доска','Материалы','Задания']);
          for(const tab of geometry)
            assert.ok(tab.left>=0&&tab.right<=viewportWidth&&tab.left>=tab.navLeft&&tab.right<=tab.navRight&&
              tab.width>=44&&tab.height>=44&&tab.labelLeft>=tab.left&&tab.labelRight<=tab.right&&
              tab.bottom<=tab.headerBottom&&tab.hit,viewportWidth+'px: fully visible tab '+tab.title);
          assert.equal(geometry.filter(x=>x.active).length,1);
          assert.equal(await modal.evaluate(node=>node.scrollWidth),viewportWidth);
        };
        assert.equal(await workspace.getAttribute('data-workspace-view'),'board');
        assert.equal(await boardView.getAttribute('aria-pressed'),'true');
        const chipColors=locator=>locator.evaluate(el=>{const style=getComputedStyle(el);return [style.backgroundColor,style.borderColor,style.color];});
        assert.deepEqual(await chipColors(boardView),['rgb(255, 255, 255)','rgb(205, 189, 233)','rgb(81, 54, 138)']);
        assert.deepEqual(await chipColors(roomView),['rgba(0, 0, 0, 0)','rgba(0, 0, 0, 0)','rgb(73, 66, 85)']);
        const boardCoversAll=async()=>{
          assert.equal(await modal.locator('video:visible').count(),0);
          assert.equal(await modal.evaluate(node=>node.scrollWidth),width);
          const area=await modal.locator('iframe').boundingBox();
          const bar=await footer.boundingBox();
          const viewport=await modal.boundingBox();
          assert.ok(area.width>=width-2&&Math.abs(area.x-viewport.x)<=1&&area.height>400);
          assert.ok(area.y+area.height<=bar.y+1,'workspace footer must not overlay the writable frame');
        };
        await boardCoversAll();
        await assertViewsFit(width);
        if(width===390&&repeat===0){
          await combined.setViewportSize({width:376,height:760});
          await assertViewsFit(376);
          await combined.setViewportSize({width:320,height:760});
          await assertViewsFit(320);
          await modal.getByRole('button',{name:'Задания',exact:true}).press('Enter');
          await modal.getByText('Задание занятия',{exact:true}).waitFor();
          await assertViewsFit(320);
          if(process.env.TAS_COMBINED_ARTIFACTS)
            await modal.screenshot({path:join(process.env.TAS_COMBINED_ARTIFACTS,'student-320-lesson-tabs.png')});
          await roomView.press('Space');
          assert.equal(await workspace.getAttribute('data-workspace-view'),'room');
          await assertViewsFit(320);
          await boardView.press('Enter');
          assert.equal(await workspace.getAttribute('data-workspace-view'),'board');
          await assertViewsFit(320);
          await combined.setViewportSize({width,height:760});
          await boardCoversAll();
          await assertViewsFit(width);
        }
        await waitAudio();
        await modal.evaluate(dialog=>{
          const frame=dialog.querySelector('iframe');
          const sheet=frame.contentDocument.querySelector('textarea');
          sheet.value='Решение на доске';
          window.__fixtureBeforeViewChange={frame,childWindow:frame.contentWindow,sheet,media:dialog.querySelector('video'),
            audio:dialog.querySelector('audio'),dock:dialog.querySelector('.tas-lesson-video-dock')};
        });
        if(repeat===0){
          const materialView=modal.getByRole('button',{name:'Материалы',exact:true});
          const taskView=modal.getByRole('button',{name:'Задания',exact:true});
          await materialView.click();
          await assertViewsFit(width);
          await modal.getByText('Рабочий лист '+(role==='student'?'ученика':'учителя'),{exact:true}).waitFor();
          assert.equal(await modal.locator('iframe').isVisible(),false);
          assert.equal(await modal.locator('video:visible').count(),0);
          await waitAudio();
          const downloading=combined.waitForEvent('download');
          await modal.getByRole('button',{name:'Скачать',exact:true}).click();
          const saved=await downloading;
          assert.equal(saved.suggestedFilename(),'worksheet.txt');
          assert.equal(await saved.failure(),null);
          if(process.env.TAS_COMBINED_ARTIFACTS&&role==='teacher')
            await modal.screenshot({path:join(process.env.TAS_COMBINED_ARTIFACTS,'teacher-lesson-materials.png')});
          await taskView.click();
          await assertViewsFit(width);
          await modal.getByText('Задание занятия',{exact:true}).waitFor();
          assert.equal(await modal.locator('video:visible').count(),0);
          assert.equal(await modal.locator('iframe').isVisible(),false);
          if(role==='student'){
            await modal.getByText('Открыть задание',{exact:true}).click();
            await modal.getByLabel('Ваш ответ',{exact:true}).fill('Тестовое решение');
            if(process.env.TAS_COMBINED_ARTIFACTS)
              await modal.screenshot({path:join(process.env.TAS_COMBINED_ARTIFACTS,'student-lesson-tasks.png')});
            let release;
            pendingPanelSubmission=new Promise(resolve=>{release=resolve;});
            const submitButton=modal.getByRole('button',{name:'Отправить ответ',exact:true});
            try{
              await submitButton.evaluate(button=>{
                button.form.requestSubmit();
                button.form.requestSubmit();
              });
              assert.equal(await submitButton.isDisabled(),true);
              await modal.getByText('Отправляем ответ…',{exact:true}).waitFor();
            }finally{
              release();pendingPanelSubmission=null;
            }
            await modal.getByText('Сдано',{exact:true}).waitFor();
          }else assert.equal(await modal.getByRole('button',{name:'Отправить ответ',exact:true}).count(),0);
          await waitAudio();
          assert.equal(await modal.evaluate(node=>node.scrollWidth),width);
        }
        if(repeat===0)await roomView.click();
        else await roomView.press('Enter');
        assert.equal(await workspace.getAttribute('data-workspace-view'),'room');
        await assertViewsFit(width);
        assert.equal(await roomView.getAttribute('aria-pressed'),'true');
        assert.equal(await boardView.getAttribute('aria-pressed'),'false');
        assert.deepEqual(await chipColors(roomView),['rgb(255, 255, 255)','rgb(205, 189, 233)','rgb(81, 54, 138)']);
        assert.deepEqual(await chipColors(boardView),['rgba(0, 0, 0, 0)','rgba(0, 0, 0, 0)','rgb(73, 66, 85)']);
        assert.equal(await modal.locator('iframe').isVisible(),false);
        assert.equal(await panelInBoard.locator('video').isVisible(),true);
        assert.equal(await mic.getAttribute('aria-pressed'),'true');
        assert.equal(await camera.getAttribute('aria-pressed'),'true');
        assert.equal(await modal.evaluate(node=>node.scrollWidth),width);
        await combined.waitForFunction(()=>!window.originalRoomVideo.paused);
        if(repeat===0&&process.env.TAS_COMBINED_ARTIFACTS)
          await modal.screenshot({path:join(process.env.TAS_COMBINED_ARTIFACTS,role+'-call-room.png')});
        await boardView.press('Space');
        assert.equal(await workspace.getAttribute('data-workspace-view'),'board');
        assert.equal(await boardView.getAttribute('aria-pressed'),'true');
        assert.equal(await roomView.getAttribute('aria-pressed'),'false');
        assert.equal(await boardView.evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineWidth==='2px'),true);
        assert.equal(await editor.getByRole('textbox').inputValue(),'Решение на доске');
        await boardCoversAll();
        assert.equal(await modal.evaluate(dialog=>{
          const ref=window.__fixtureBeforeViewChange;
          const frame=dialog.querySelector('iframe');
          return ref.frame===frame&&ref.childWindow===frame.contentWindow&&ref.sheet===frame.contentDocument.querySelector('textarea')&&
            ref.media===dialog.querySelector('video')&&ref.audio===dialog.querySelector('audio')&&ref.dock===dialog.querySelector('.tas-lesson-video-dock');
        }),true);
        await waitAudio();
        if(repeat===0){
          await boardView.focus();
          await mic.press('Tab');
          assert.equal(await camera.evaluate(el=>el===document.activeElement&&el.matches(':focus-visible')),true);
          await mic.press('Space');
          assert.equal(await mic.getAttribute('aria-pressed'),'false');
          await mic.press('Space');
          assert.equal(await mic.getAttribute('aria-pressed'),'true');
          await camera.press('Enter');
          assert.equal(await camera.getAttribute('aria-pressed'),'false');
          await camera.press('Enter');
          assert.equal(await camera.getAttribute('aria-pressed'),'true');
        }
        assert.deepEqual((await audit(combined)).transitions,
          [['mic',true],['camera',true],['mic',false],['mic',true],['camera',false],['camera',true]]);
        assert.equal((await audit(combined)).connects,1);
        assert.equal((await audit(combined)).leaves,0);
        if(repeat===0&&process.env.TAS_COMBINED_ARTIFACTS)
          await modal.screenshot({path:join(process.env.TAS_COMBINED_ARTIFACTS,role+'-call-board.png')});
        await combined.evaluate(id=>window.testUi.remount(id),lesson);
        assert.equal(await panelInBoard.locator('video').count(),1);
        if(repeat===0){
          await editor.locator('textarea').evaluate(node=>{node.value='Незаконченная правка';node.ownerDocument.defaultView.pendingDraw=true;});
          const systemDialogs=[];
          const onSystemDialog=async prompt=>{systemDialogs.push(prompt.type());await prompt.dismiss();};
          combined.on('dialog',onSystemDialog);
          await combined.keyboard.press('Escape');
          const pendingExit=modal.locator('[data-board-pending-exit][open]');
          await pendingExit.waitFor();
          await pendingExit.getByRole('button',{name:'Остаться на доске'}).click();
          await pendingExit.waitFor({state:'detached'});
          assert.deepEqual(systemDialogs,[],'pending board changes never use a browser dialog');
          combined.off('dialog',onSystemDialog);
          assert.equal(await editor.getByRole('textbox').inputValue(),'Незаконченная правка');
          assert.equal(await panelInBoard.count(),1);
          await editor.locator('body').evaluate(node=>{node.ownerDocument.defaultView.pendingDraw=false;});
          await combined.keyboard.press('Escape');
        }else await modal.getByRole('button',{name:'Назад к занятию',exact:true}).click();
        await modal.waitFor({state:'detached'});
        assert.deepEqual(await combined.evaluate(()=>({focus:document.activeElement?.textContent,
          same:document.querySelector('#slot [data-lesson-call-track=video]')===window.originalRoomVideo,
          running:!window.originalRoomAudio.paused})),{focus:'Открыть доску',same:true,running:true});
        const state=await audit(combined);
        assert.equal(state.connects,1);assert.equal(state.leaves,0);
      }
      assert.equal(api.filter(hit=>hit.path.includes('/'+role+'/')&&hit.method==='POST'&&hit.path.endsWith('/join')).length,1);
      await combined.evaluate(()=>window.testUi.clear());
      await combined.close();
    }
    const withoutMarker=await open(ctx,'teacher');
    await sync(withoutMarker,lesson);
    await panel(withoutMarker).waitFor();
    assert.equal(await withoutMarker.getByRole('button',{name:'Открыть доску',exact:true}).count(),0);
    await withoutMarker.close();
    assert.equal(workspaceEvents.filter(x=>x.path.endsWith('/workspace-content')&&x.admitted).length,1);
    assert.equal(workspaceEvents.filter(x=>x.path.endsWith('/submissions')&&x.admitted).length,1);
    assert.equal(workspaceEvents.filter(x=>x.path.endsWith('/content')&&x.admitted).length,2);
    report.push('1280/390/376/320 px: four fully visible, unclipped lesson tabs without horizontal scroll, >=44 px hit targets and intact keyboard selection');
    report.push('1280/390 px lesson materials and tasks: exact admitted student read, existing protected download helper and native submit contract with duplicate UI click suppressed, same audio, video/control and board nodes across all four tabs');
    report.push('1280/390 px both roles: full-width board with no visible video or overlay, compact keyboard icon dock, playing audio on Board and same video restored in Room, editable board and single room; teacher-only end, Escape/focus and active view retained');
    api=[];activeSession=false;mode='off';
  }
  async function checkWeakLinkHint(t){
    await t.setViewportSize({width:390,height:760});
    await t.emulateMedia({reducedMotion:'reduce'});
    const mic=t.getByRole('button',{name:'Микрофон',exact:true});
    const camera=t.getByRole('button',{name:'Камера',exact:true});
    const hint=t.locator('.tas-lesson-video-network-hint');
    const action=t.getByRole('button',{name:'Выключить камеру',exact:true});
    const quality=(value,local=true)=>t.evaluate(([v,l])=>window.testUi.quality(v,l),[value,local]);
    const noHint=async()=>{
      assert.equal(await hint.textContent(),'');
      assert.equal(await action.count(),0);
    };
    const keys=async key=>{
      await key.focus();await t.keyboard.press('Space');
    };
    const hintContains=async()=>{
      assert.match(await hint.textContent(),/Связь нестабильна.*выключить камеру/);
    };
    assert.equal(await hint.getAttribute('aria-live'),'polite');
    await t.clock.install();
    await t.clock.pauseAt(new Date(Date.now()+500));
    await quality('poor');
    await t.clock.runFor(4500);await noHint(); // no advice without an enabled local camera
    await quality('unknown');
    await keys(mic);await keys(camera);
    assert.equal(await camera.getAttribute('aria-pressed'),'true');
    await camera.focus(); // the existing async device toggle briefly disables the button
    assert.equal(await camera.evaluate(n=>document.activeElement===n),true);
    await quality('poor',false);
    await t.clock.runFor(4500);await noHint(); // do not advise when only the other side is graded poor
    await quality('poor');await t.clock.runFor(3900);await noHint();
    await quality('good');await t.clock.runFor(4500);await noHint(); // transient jitter
    await quality('poor');await t.clock.runFor(4100);await hintContains();
    assert.equal(await camera.getAttribute('aria-describedby'),await hint.getAttribute('id'));
    assert.equal(await t.locator('.tas-lesson-video').evaluate(n=>n.scrollWidth<=n.clientWidth),true);
    assert.equal(await camera.evaluate(n=>document.activeElement===n),true);
    await t.evaluate(()=>{
      window.testHintMutations=0;
      const node=document.querySelector('.tas-lesson-video-network-hint');
      new MutationObserver(()=>{window.testHintMutations++;}).observe(node,{childList:true});
    });
    await quality('lost');await quality('poor');await t.clock.runFor(4500);
    await quality('good');await t.clock.runFor(2000);await hintContains();
    await quality('poor');await t.clock.runFor(8100);await hintContains();
    assert.equal(await t.evaluate(()=>window.testHintMutations),0); // no repeated live-region announcement
    assert.deepEqual((await audit(t)).transitions,[['mic',true],['camera',true]]); // nothing automatic
    await t.evaluate(()=>{
      window.testUi.fakeRemote();
      window.retainedWeakLinkVideo=document.querySelector('[data-lesson-call-track=video]');
      window.testUi.holdCameraOff();
    });
    await keys(action);
    assert.equal(await action.getAttribute('aria-disabled'),'true');
    assert.equal(await action.evaluate(n=>document.activeElement===n),true);
    await t.evaluate(()=>document.querySelector('.tas-lesson-video-network-action').click());
    assert.deepEqual((await audit(t)).transitions,[['mic',true],['camera',true],['camera',false]]); // pending double click cannot toggle on
    await t.evaluate(()=>window.testUi.settleCameraOff(false));
    await hintContains();
    assert.equal(await action.getAttribute('aria-disabled'),'false');
    assert.equal(await camera.getAttribute('aria-pressed'),'true'); // SDK failure permits a retry
    await t.evaluate(()=>window.testUi.holdCameraOff());
    await keys(action);
    await quality('excellent');
    await t.clock.runFor(7900);await hintContains();
    await t.clock.runFor(200);
    assert.equal(await hint.textContent(),'');
    assert.equal(await action.getAttribute('aria-disabled'),'true');
    assert.equal(await action.evaluate(n=>document.activeElement===n),true); // recovery during the pending action
    await t.evaluate(()=>window.testUi.settleCameraOff(true));
    await noHint();
    assert.equal(await camera.getAttribute('aria-pressed'),'false');
    assert.equal(await mic.getAttribute('aria-pressed'),'true');
    assert.equal(await camera.getAttribute('aria-describedby'),null);
    assert.equal(await camera.evaluate(n=>document.activeElement===n),true);
    assert.equal(await t.evaluate(()=>{
      const video=document.querySelector('[data-lesson-call-track=video]');
      return !!video&&video===window.retainedWeakLinkVideo;
    }),true);
    await keys(camera);await noHint(); // the existing camera control intentionally restores outgoing video
    await quality('poor');await t.clock.runFor(2500);
    await t.evaluate(()=>window.testUi.network('reconnecting'));
    await t.evaluate(()=>window.testUi.network('reconnected'));
    await t.clock.runFor(4500);await noHint(); // old room-state evidence is stale
    const a=await audit(t);
    assert.equal(a.connects,1);assert.equal(a.leaves,0);
    assert.equal(a.board,'Неизменная доска');
    assert.deepEqual(a.transitions,[['mic',true],['camera',true],['camera',false],['camera',false],['camera',true]]);
    report.push('protected weak-link action: explicit camera-off, duplicate and failed request, focus on camera after success, manual restore; incoming video, microphone, room and board retained at 390 px');
    await t.clock.resume();
  }
  async function checkProtectedCabinet(){
    mode='on';activeSession=false;api=[];gateProbes.length=0;
    const c=await browser.newContext({ignoreHTTPSErrors:true});
    await c.route('**/*',route=>new URL(route.request().url()).origin===protectedOrigin?route.continue():route.abort());
    try {
      const t=await c.newPage();
      t.setDefaultTimeout(5000);
      assert.equal((await t.goto(protectedOrigin+pilot+'teacher.html?pilot=1')).status(),403);
      await t.goto(protectedOrigin+'/pilot-access');
      assert.equal(await t.evaluate(async path=>(await fetch(path,{headers:{Authorization:'Bearer synthetic-cabinet-test-bearer'}})).status,
        '/api/v1/teacher/lessons/'+lesson+'/video-call'),403);
      await t.locator('input[name=access]').fill('fixture');
      await Promise.all([t.waitForURL(protectedOrigin+pilot+'teacher.html?pilot=1'),
        t.getByRole('button',{name:'Войти'}).click()]);
      assert.equal(await t.evaluate(async path=>(await fetch(path)).status,'/api/v1/teacher/lessons/'+lesson+'/video-call'),401);
      assert.equal(await t.evaluate(()=>document.cookie.includes('__Host-tas-pilot')),false);
      await t.evaluate(()=>window.initTestUi('synthetic-cabinet-test-bearer','aaa.bbb.ccc'));
      const discovery=t.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/video-call')&&r.request().method()==='GET');
      await sync(t,lesson);
      assert.equal((await discovery).status(),200);
      await t.getByRole('button',{name:'Начать звонок',exact:true}).click();
      await t.locator('[data-call-state=connected]').waitFor();
      // Send no referrer while preserving the native same-origin POST wire.
      assert.deepEqual(gateProbes,[
        {method:'GET',admitted:false,bearer:true},
        {method:'GET',admitted:true,bearer:false},
        {method:'GET',admitted:true,bearer:true},
        {method:'POST',admitted:true,bearer:true,origin:protectedOrigin},
        {method:'POST',admitted:true,bearer:true,origin:protectedOrigin}
      ]);
      await checkWeakLinkHint(t);
      await t.evaluate(()=>window.testUi.clear());

      // A non-protected preview may have an existing same-origin cookie
      // but must still send only its explicit video-call bearer.
      await ctx.addCookies([{name:'fixture-unprotected',value:'present',url:origin,secure:true,httpOnly:true}]);
      const unprotected=await open(ctx,'teacher');
      const first=api.length;
      await sync(unprotected,lesson);
      await panel(unprotected).waitFor();
      assert.equal(api[first].cookiePresent,false);
      assert.equal(await unprotected.locator('.tas-lesson-video-network-hint').count(),0);
      assert.equal(await unprotected.locator('.tas-lesson-video-network-action').count(),0);
      await unprotected.close();
      await ctx.clearCookies();
      report.push('protected cabinet: admission cookie and explicit bearer are both required; native Chromium GET, start and join keep the gate cookie; other preview sends no cookies');
    } finally {await c.close();}
    api=[];activeSession=false;mode='off';
  }
  const gateOnly=process.argv.includes('--protected-gate-only');
  if(gateOnly){
    await checkProtectedCabinet();
    assert.deepEqual(errors,[]);
    // A new document must restore the remembered state only after explicit join and granted permissions.
  const prefCtx=await browser.newContext({ignoreHTTPSErrors:true});
  await prefCtx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await prefCtx.addInitScript(()=>{
    Object.defineProperty(navigator.permissions,'query',{value:async({name})=>({state:name==='microphone'?'granted':'prompt'})});
    Object.defineProperty(navigator.mediaDevices,'enumerateDevices',{value:async()=>[
      {kind:'audioinput',deviceId:'fixture-mic',label:'Тестовый микрофон'},
      {kind:'videoinput',deviceId:'fixture-camera',label:'Тестовая камера'}]});
  });
  const cleanPrefs=await open(prefCtx,'teacher');
  mode='observed';observedState='active';permissionEnd=true;joinDenied=false;joinFailure=false;observedGeneration=1;
  await sync(cleanPrefs,lesson);
  await cleanPrefs.getByText('Настройки камеры и микрофона',{exact:true}).click();
  await cleanPrefs.getByLabel('Микрофон устройства').selectOption('fixture-mic');
  await cleanPrefs.getByLabel('Включать микрофон при входе').check();
  await cleanPrefs.getByLabel('Включать камеру при входе').check();
  assert.deepEqual((await audit(cleanPrefs)).transitions,[]);
  await cleanPrefs.close();
  const restored=await open(prefCtx,'teacher');await sync(restored,lesson);
  assert.deepEqual((await audit(restored)).transitions,[]);
  await restored.getByRole('button',{name:'Подключиться',exact:true}).click();
  await restored.locator('[data-call-state=connected]').waitFor();
  assert.deepEqual((await audit(restored)).transitions,[['mic',true]]);
  assert.deepEqual((await audit(restored)).deviceOptions,[['mic','fixture-mic']]);
  assert.equal(await restored.getByRole('button',{name:'Камера',exact:true}).getAttribute('aria-pressed'),'false');
  await restored.getByText('Настройки камеры и микрофона',{exact:true}).click();
  assert.equal(await restored.getByLabel('Микрофон устройства').inputValue(),'fixture-mic');
  await restored.getByRole('button',{name:'Микрофон',exact:true}).click();
  await restored.waitForFunction(()=>window.testUi.audit().transitions.length===2);
  assert.equal(await restored.evaluate(()=>JSON.parse(localStorage.getItem('tas.lesson.media.v1.teacher')).mic),false);
  await prefCtx.close();
  report.push('browser-local call preferences survive page reload; only previously granted microphone starts after explicit join; ungranted camera remains off');
  console.log(JSON.stringify({status:'PASS',chromium:browser.version(),syntheticApiAndMedia:true,scenarios:report},null,2));
  } else {
  const combinedOnly=process.argv.includes('--combined-board-only');
  if(combinedOnly) {
    await checkCombinedBoard();
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({status:'PASS',chromium:browser.version(),syntheticApiAndMedia:true,scenarios:report},null,2));
  } else {
  const recoveryOnly=process.argv.includes('--recovery-only');
  if(!recoveryOnly&&!combinedOnly){
  await checkCombinedBoard();
  for(const [role,context] of [['teacher',ctx],['student',ctx2]]){
    const ordinary=await context.newPage();
    const videoRequests=[];
    ordinary.on('request',r=>{if(/lesson-video|video-call/.test(new URL(r.url()).pathname))videoRequests.push(true);});
    await ordinary.goto(origin+pilot+role+'.html?actual=1'+(role==='student'?'#lesson-call='+lesson:''));
    await ordinary.waitForLoadState('networkidle');
    assert.deepEqual(videoRequests,[]);
    assert.equal(await ordinary.locator('[data-lesson-video-call-slot],.tas-lesson-video').count(),0);
    await ordinary.close();
    const closedModule=await open(context,role,false);
    await sync(closedModule,lesson);
    await noPanel(closedModule);
    const off=await audit(closedModule);
    assert.equal(off.authReads,0);assert.equal(off.loads,0);assert.equal(api.length,0);
    assert.equal(off.board,'Неизменная доска');
    await closedModule.close();
  }
  report.push('actual teacher/pupil shells without server opt-in request no video assets or API even from an explicit pupil link; directly loaded module reads no auth');
  const teacher=await open(ctx,'teacher'),pupil=await open(ctx2,'student');
  await sync(teacher,null);
  assert.equal(api.length,0);
  assert.equal(await teacher.locator('#tas-lesson-video-css').count(),0);
  for(const [state,key] of [['off',1],['legacy',2],['failure',3]]){
    mode=state;const response=teacher.waitForResponse(r=>r.url().endsWith('/video-call'));
    await sync(teacher,lesson,key);await response;
    await noPanel(teacher);assert.equal((await audit(teacher)).loads,0);
    assert.equal(await teacher.locator('#tas-lesson-video-css').count(),0);
  }
  report.push('no explicit lesson / disabled / older 404 / unavailable 503 do not mount, load SDK, or touch board');

  mode='slow';const request=teacher.waitForRequest(r=>r.url().endsWith('/video-call'));
  await sync(teacher,lesson,4);await request;
  await teacher.evaluate(()=>window.testUi.clear());
  await new Promise(r=>setTimeout(r,30));pending.forEach(r=>r());await noPanel(teacher);
  report.push('stale lesson response cannot re-add panel after leaving');

  mode='on';await sync(pupil,lesson);await panel(pupil).waitFor();
  assert.match(await panel(pupil).getByRole('status').textContent(),/ещё не начал звонок/);
  assert.equal(await pupil.getByRole('button',{name:'Начать звонок',exact:true}).count(),0);
  await sync(teacher,lesson);await panel(teacher).waitFor();
  assert.equal((await audit(teacher)).loads,0);
  await teacher.getByRole('button',{name:'Начать звонок',exact:true}).click();
  await teacher.locator('[data-call-state=connected]').waitFor();
  assert.equal(await teacher.getByRole('button',{name:'Завершить для всех',exact:true}).count(),0);
  assert.deepEqual((await audit(teacher)).transitions,[]);
  await teacher.getByRole('button',{name:'Микрофон',exact:true}).click();
  await teacher.waitForFunction(()=>window.testUi.audit().transitions.length===1);
  assert.deepEqual((await audit(teacher)).transitions,[['mic',true]]);
  await teacher.getByRole('button',{name:'Ссылка ученику',exact:true}).click();
  const share=await teacher.getByRole('textbox',{name:'Ссылка ученику на звонок'}).inputValue();
  assert.equal(new URL(share).hash,'#lesson-call='+lesson);
  assert.equal(new URL(share).pathname,pilot+'student.html');
  await teacher.evaluate(id=>window.testUi.remount(id),lesson);
  assert.equal((await audit(teacher)).connects,1);assert.equal((await audit(teacher)).leaves,0);
  await teacher.evaluate(()=>window.testUi.network('reconnecting'));
  await teacher.locator('[data-call-state=reconnecting]').waitFor();
  assert.equal(await teacher.getByRole('button',{name:'Микрофон',exact:true}).count(),0);
  await teacher.evaluate(()=>window.testUi.network('reconnected'));
  await teacher.locator('[data-call-state=connected]').waitFor();
  assert.equal(await teacher.getByRole('button',{name:'Микрофон',exact:true}).getAttribute('aria-pressed'),'true');
  report.push('teacher starts scoped room; no automatic devices; share is only lesson ID; re-render and SDK reconnect preserve active call');

  await pupil.getByRole('button',{name:'Проверить звонок',exact:true}).click();
  await pupil.getByRole('button',{name:'Подключиться',exact:true}).waitFor();
  assert.equal(await pupil.getByRole('button',{name:'Начать звонок',exact:true}).count(),0);
  assert.equal(await pupil.getByRole('button',{name:'Ссылка ученику',exact:true}).count(),0);
  await pupil.getByRole('button',{name:'Подключиться',exact:true}).click();
  await pupil.locator('[data-call-state=connected]').waitFor();
  await pupil.setViewportSize({width:390,height:760});
  assert.equal(await pupil.evaluate(()=>document.documentElement.scrollWidth),390);
  await pupil.evaluate(()=>window.testUi.failLeave());
  await pupil.getByRole('button',{name:'Выйти из звонка',exact:true}).click();
  await pupil.locator('[data-call-state=leaveFailed]').waitFor();
  assert.equal((await audit(pupil)).leaves,0);
  await pupil.getByRole('button',{name:'Повторить выход',exact:true}).click();
  await pupil.locator('[data-call-state=ready]').waitFor();
  assert.equal((await audit(pupil)).leaves,1);assert.equal((await audit(teacher)).leaves,0);
  for(const a of [teacher,pupil]){
    const evidence=await audit(a);
    assert.equal(evidence.board,'Неизменная доска');assert.equal(evidence.exposed,false);
    assert.ok(evidence.local<=1);assert.equal(evidence.session,0);
    const saved=await a.evaluate(()=>Object.keys(localStorage).map(key=>({key,data:JSON.parse(localStorage.getItem(key))})));
    for(const entry of saved){
      assert.match(entry.key,/^tas\.lesson\.media\.v1\.(teacher|student)$/);
      assert.deepEqual(Object.keys(entry.data).sort(),['camera','cameraId','mic','micId']);
    }
  }
  assert.equal(api.filter(x=>x.method==='POST'&&!x.path.endsWith('/join')).length,1);
  assert.ok(api.filter(x=>x.path.endsWith('/join')).every(x=>x.authorized&&x.data.sessionId===room&&x.data.expectedGeneration===1));
  report.push('pupil joins but cannot start or invite; 390px controls fit, failed leave can retry, board remains, no auth/media secrets persisted');

  joinFailure=true;
  await pupil.getByRole('button',{name:'Подключиться',exact:true}).click();
  await pupil.waitForFunction(()=>window.testUi.audit().hidden);await noPanel(pupil);
  assert.equal((await audit(pupil)).connects,1);
  await sync(teacher,lessonOther,2);
  await teacher.waitForFunction(()=>window.testUi.audit().leaves===1);
  assert.equal((await audit(teacher)).board,'Неизменная доска');
  report.push('join 503 hides panel without starting new media; switching explicit lesson disconnects own call');

  const pinned=await open(ctx2,'student',true,true);
  const sdkPath=pilot+'lesson-video-livekit-2-18-6.mjs';
  const sdkRequests=[];
  pinned.on('request',r=>{if(new URL(r.url()).pathname===sdkPath)sdkRequests.push(r.url());});
  await sync(pinned,lesson);await panel(pinned).waitFor();
  assert.deepEqual(sdkRequests,[]);
  const sdkResponse=pinned.waitForResponse(r=>new URL(r.url()).pathname===sdkPath);
  await pinned.getByRole('button',{name:'Подключиться',exact:true}).click();
  assert.equal((await sdkResponse).status(),200);
  await pinned.waitForFunction(()=>typeof window.LivekitClient?.Room==='function'&&
    typeof window.LivekitClient?.DisconnectReason?.ROOM_DELETED==='number');
  await pinned.waitForFunction(()=>window.testUi.audit().hidden); // test API returns 503, hence no provider connection
  assert.deepEqual(sdkRequests,[origin+sdkPath]);
  report.push('pinned real LiveKit SDK loads same origin with browser-enforced SRI only after explicit join; no provider calls');

  await Promise.all([teacher.close(),pupil.close(),pinned.close()]);
  mode='on';joinFailure=false;observedState='idle';
  const legacyDrop=await open(ctx2,'student');
  await sync(legacyDrop,lesson);
  await legacyDrop.getByRole('button',{name:'Подключиться',exact:true}).click();
  await legacyDrop.locator('[data-call-state=connected]').waitFor();
  const beforeLegacyDrop=api.length;
  await legacyDrop.evaluate(()=>window.testUi.network('dc',52));
  await legacyDrop.locator('[data-call-state=ready]').waitFor();
  assert.match(await panel(legacyDrop).getByRole('status').textContent(),/Связь прервалась/);
  assert.equal(api.length,beforeLegacyDrop);
  await legacyDrop.getByRole('button',{name:'Подключиться',exact:true}).click();
  await legacyDrop.locator('[data-call-state=connected]').waitFor();
  assert.equal((await audit(legacyDrop)).connects,2);
  await legacyDrop.close();
  report.push('legacy availability treats even ROOM_DELETED as a regular disconnect: no new read, existing reconnect available');

  mode='observed';
  const teacherEnd=await open(ctx,'teacher'),pupilEnd=await open(ctx2,'student');
  const endButton=page=>page.getByRole('button',{name:'Завершить для всех',exact:true});
  const readButton=page=>page.getByRole('button',{name:'Проверить состояние',exact:true});
  const countWrites=()=>api.filter(x=>x.method==='POST'&&x.path.endsWith('/end')).length;
  const freshRead=page=>page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/video-call'));
  const checkNoJoin=async page=>{
    assert.equal(await page.getByRole('button',{name:'Подключиться',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Ссылка ученику',exact:true}).count(),0);
  };
  await sync(teacherEnd,lesson);await panel(teacherEnd).waitFor();
  assert.equal(await endButton(teacherEnd).count(),0);
  await teacherEnd.getByRole('button',{name:'Начать звонок',exact:true}).click();
  await endButton(teacherEnd).waitFor();
  await sync(pupilEnd,lesson);await panel(pupilEnd).waitFor();
  await pupilEnd.getByRole('button',{name:'Подключиться',exact:true}).click();
  await pupilEnd.locator('[data-call-state=connected]').waitFor();
  assert.equal(await pupilEnd.locator('button').filter({hasText:'Завершить для всех'}).count(),0);
  await pupilEnd.locator('#board textarea').fill('Работа ученика не исчезла');
  await teacherEnd.locator('#board textarea').fill('Работа учителя не исчезла');
  for(const page of [teacherEnd,pupilEnd]){
    await page.evaluate(()=>window.testUi.fakeRemote());assert.equal(await page.locator('[data-lesson-call-track]').count(),1);
  }
  const teacherRead=freshRead(teacherEnd);
  await endButton(teacherEnd).click();
  await teacherEnd.locator('[data-call-state=ending]').waitFor();await teacherRead;
  await readButton(teacherEnd).waitFor();
  assert.equal(countWrites(),1);await checkNoJoin(teacherEnd);
  assert.equal(await teacherEnd.getByRole('button',{name:'Выйти из звонка',exact:true}).count(),1);
  const write=api.find(x=>x.path.endsWith('/end'));
  assert.equal(write.path,'/api/v1/teacher/lessons/'+lesson+'/video-call/end');assert.equal(write.authorized,true);
  assert.deepEqual(write.data,{sessionId:room,expectedGeneration:1});
  const pupilRead=freshRead(pupilEnd);
  await pupilEnd.evaluate(()=>window.testUi.network('dc',52));await pupilRead;
  await pupilEnd.locator('[data-call-state=ending]').waitFor();
  assert.equal(await pupilEnd.locator('[data-lesson-call-track]').count(),0);await checkNoJoin(pupilEnd);
  observedState='ended';
  for(const [page,notes] of [[teacherEnd,'Работа учителя не исчезла'],[pupilEnd,'Работа ученика не исчезла']]){
    await readButton(page).click();await page.locator('[data-call-state=ended]').waitFor();
    assert.equal(await page.locator('[data-lesson-call-track]').count(),0);
    assert.equal(await endButton(page).count(),0);await checkNoJoin(page);
    assert.equal((await audit(page)).board,notes);
  }
  assert.equal((await audit(teacherEnd)).stopped,1);
  assert.equal(countWrites(),1);
  report.push('observed private role-gated POST 202, typed ROOM_DELETED removes media, read-only 200 end for matching session, both boards kept');

  observedState='active';endResult='unknown';permissionEnd=false;
  await sync(teacherEnd,lesson,2);await panel(teacherEnd).waitFor();
  assert.equal(await endButton(teacherEnd).count(),0);
  assert.equal(await teacherEnd.getByRole('button',{name:'Подключиться',exact:true}).count(),1);
  permissionEnd=true;
  await sync(teacherEnd,lesson,3);await endButton(teacherEnd).waitFor();
  const unknownRead=freshRead(teacherEnd);
  await endButton(teacherEnd).click();await unknownRead;
  await teacherEnd.locator('[data-call-state=endUnknown]').waitFor();
  await checkNoJoin(teacherEnd);assert.equal(countWrites(),2);
  assert.match(await panel(teacherEnd).getByRole('status').textContent(),/Не удалось подтвердить/);
  // Same authenticated cabinet, different lesson, then reopen the same UUID in upper case.
  await sync(teacherEnd,lessonOther,3);await endButton(teacherEnd).waitFor();
  await teacherEnd.evaluate(()=>window.testUi.clear());
  await sync(teacherEnd,lesson.toUpperCase(),3);
  await teacherEnd.locator('[data-call-state=endUnknown]').waitFor();
  await checkNoJoin(teacherEnd);assert.equal(await endButton(teacherEnd).count(),0);
  assert.equal(countWrites(),2);
  observedGeneration=2;observedState='ended';
  const differentGeneration=freshRead(teacherEnd);
  await readButton(teacherEnd).click();await differentGeneration;await readButton(teacherEnd).waitFor();
  assert.equal(await teacherEnd.locator('[data-call-state=endUnknown]').count(),1);assert.equal(countWrites(),2);
  observedGeneration=1;
  await readButton(teacherEnd).click();await teacherEnd.locator('[data-call-state=ended]').waitFor();
  assert.equal(countWrites(),2);
  observedState='active';observedGeneration=2;
  await sync(teacherEnd,lessonOther,3);await endButton(teacherEnd).waitFor();
  await sync(teacherEnd,lesson,3);await endButton(teacherEnd).waitFor(); // different session generation
  assert.equal(countWrites(),2);
  await teacherEnd.evaluate(()=>window.testUi.reset());
  observedGeneration=1;
  await sync(teacherEnd,lesson,4);await endButton(teacherEnd).waitFor(); // a new auth epoch
  report.push('one 503 write across same-auth navigation, case-normalized lesson and matching generation; another generation/new auth are independent');

  endResult='stale';
  await sync(teacherEnd,lesson,4);await endButton(teacherEnd).waitFor();
  const staleRead=freshRead(teacherEnd);
  await endButton(teacherEnd).click();await staleRead;
  await teacherEnd.locator('[data-call-state=endUnknown]').waitFor();
  await checkNoJoin(teacherEnd);assert.equal(countWrites(),3);
  endResult='wait';
  await sync(teacherEnd,lesson,5);await endButton(teacherEnd).waitFor();
  await endButton(teacherEnd).click();
  await teacherEnd.locator('[data-call-state=ending]').waitFor();
  assert.equal(await endButton(teacherEnd).count(),0);
  await sync(teacherEnd,lessonOther,6);
  await endButton(teacherEnd).waitFor();
  finishWait?.();
  assert.equal(await teacherEnd.locator('[data-call-state=ended]').count(),0);
  assert.equal(countWrites(),4);
  assert.ok(api.filter(x=>x.path.endsWith('/end')).every(x=>x.path.includes('/'+lesson+'/')));
  report.push('409 reconciles read-only; a pending end for the old lesson cannot affect the newly selected lesson');

  endResult='ended';
  const readsBefore=api.filter(x=>x.method==='GET').length;
  await endButton(teacherEnd).click();await teacherEnd.locator('[data-call-state=ended]').waitFor();
  assert.equal(countWrites(),5);assert.equal(readsBefore,api.filter(x=>x.method==='GET').length);
  assert.equal(await readButton(teacherEnd).count(),0);
  assert.equal((await audit(teacherEnd)).board,'Работа учителя не исчезла');
  report.push('direct authoritative matching HTTP 200 ends without an extra write or read; board remains editable');

  observedState='active';
  const pupilRace=await open(ctx2,'student');
  await sync(pupilRace,lesson);await pupilRace.getByRole('button',{name:'Подключиться',exact:true}).click();
  await pupilRace.locator('[data-call-state=connected]').waitFor();
  await pupilRace.locator('#board textarea').fill('Работа сохранена при гонке');
  await pupilRace.evaluate(()=>window.testUi.holdLeave());
  await pupilRace.getByRole('button',{name:'Выйти из звонка',exact:true}).click();
  await pupilRace.waitForFunction(()=>window.testUi.audit().disconnectPending);
  observedState='ended';
  await pupilRace.evaluate(()=>window.testUi.network('dc',52));
  await pupilRace.locator('[data-call-state=ended]').waitFor();
  await pupilRace.evaluate(async()=>{window.testUi.rejectLeave();await new Promise(r=>setTimeout(r,0));});
  assert.equal(await pupilRace.locator('[data-call-state=ended]').count(),1);
  assert.equal(await pupilRace.getByRole('button',{name:'Повторить выход',exact:true}).count(),0);
  assert.equal((await audit(pupilRace)).board,'Работа сохранена при гонке');
  assert.equal(countWrites(),5);
  report.push('confirmed matching end survives a racing rejected local leave without a false retry or lost board');
  }

  // One scoped scenario; run with --recovery-only to avoid repeating unrelated tests.
  const callsBefore=api.length;
  mode='observed-unavailable';observedState='active';observedGeneration=1;joinFailure=false;
  const recovering=await open(ctx2,'student');
  const joinCall=()=>recovering.getByRole('button',{name:'Подключиться',exact:true});
  const checkLink=()=>recovering.getByRole('button',{name:'Проверить связь',exact:true});
  const expectRead=()=>recovering.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/video-call'));
  const initialRead=expectRead();
  await sync(recovering,lesson);await initialRead;await noPanel(recovering);
  assert.equal((await audit(recovering)).loads,0);

  mode='observed';
  await sync(recovering,lesson,2);await joinCall().click();
  await recovering.locator('[data-call-state=connected]').waitFor();
  await recovering.locator('#board textarea').fill('Работа на той же доске');
  await recovering.evaluate(()=>window.testUi.network('dc',57)); // test SDK: ordinary connection loss, not ROOM_DELETED
  await recovering.locator('[data-call-state=ready]').waitFor();
  joinFailure=true;
  await joinCall().click();
  await recovering.locator('[data-call-state=recovery]').waitFor();
  assert.equal(await joinCall().count(),0);
  assert.equal((await audit(recovering)).connects,1);

  for(const unavailable of ['failure','observed-unavailable']){
    mode=unavailable;
    const reread=expectRead();await checkLink().click();await reread;
    await recovering.locator('[data-call-state=recovery]').waitFor();
    assert.equal(await joinCall().count(),0);
  }
  mode='observed';joinFailure=false;
  const freshRead=expectRead();await checkLink().click();await freshRead;
  await joinCall().waitFor();
  assert.equal((await audit(recovering)).connects,1);
  assert.deepEqual(api.slice(callsBefore).map(x=>x.method),['GET','GET','POST','POST','GET','GET','GET']);
  await joinCall().click();
  await recovering.locator('[data-call-state=connected]').waitFor();
  assert.equal((await audit(recovering)).connects,2);
  assert.equal((await audit(recovering)).board,'Работа на той же доске');
  assert.equal((await audit(recovering)).exposed,false);

  await recovering.evaluate(()=>window.testUi.network('dc',57));
  await recovering.locator('[data-call-state=ready]').waitFor();
  joinDenied=true;
  await joinCall().click();
  await recovering.waitForFunction(()=>window.testUi.audit().hidden);
  assert.equal(await checkLink().count(),0); // revoked access never produces a recovery button
  const recoveryCalls=api.slice(callsBefore);
  assert.deepEqual(recoveryCalls.map(x=>x.method),['GET','GET','POST','POST','GET','GET','GET','POST','POST']);
  for(const x of recoveryCalls){
    assert.equal(x.path,'/api/v1/student/lessons/'+lesson+'/video-call'+(x.method==='POST'?'/join':''));
    assert.equal(x.authorized,true);
    if(x.method==='POST')assert.deepEqual(x.data,{sessionId:room,expectedGeneration:1});
  }
  assert.equal((await audit(recovering)).board,'Работа на той же доске');
  assert.deepEqual(errors,[]);
  report.push('same lesson and board: interrupted call → failed join → explicit read-only checks → explicit fresh-credential rejoin; initial unavailable and revoked access remain hidden');
  console.log(JSON.stringify({status:'PASS',chromium:browser.version(),syntheticApiAndMedia:true,
    pinnedSdkLoading:!recoveryOnly,scenarios:report},null,2));
  }
  }
}finally{
  if(browser)await browser.close();
  await Promise.all([server,privateServer].map(s=>new Promise(resolve=>s.close(resolve))));
}
