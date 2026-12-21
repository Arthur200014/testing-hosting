import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {openSignalRCompatibilityFixture} from './postgres.mjs';
import {editorSnapshot,showBoardFiles,hideBoardFiles} from './browser-probes.mjs';
import {png,pdf} from './file-fixtures.mjs';
import {execFileSync} from 'node:child_process';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';

export async function runApiBoardBrowser({api,accounts,group,call}){
  assert.equal(process.env.TAS_SIGNALR_HOSTED_TEST_ONLY,'1');
  assert.equal(process.env.TAS_SIGNALR_RT02_TEST_ONLY,'1');
  assert.equal(api,'http://127.0.0.1:18081');
  assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
  const connection=process.env.BOARD_TEST_DATABASE_URL;
  const u=new URL(connection);assert.equal(u.hostname,'127.0.0.1');assert.equal(u.port,'15439');assert.equal(u.username,'platform_tests');assert.equal(u.pathname,'/platform_tests');
  // Exercise the exact operator SQL, not an independently invented test schema.
  const db=execFileSync('docker',['ps','--filter','label=com.docker.compose.project='+process.env.TAS_REAL_COMPOSE_PROJECT,'--filter','label=com.docker.compose.service=db','--format','{{.ID}}'],{encoding:'utf8'}).trim();assert.match(db,/^[a-f0-9]{12,64}$/);
  const sql=(input)=>execFileSync('docker',['exec','-i',db,'psql','-U','platform_tests','-d','platform_tests','-v','ON_ERROR_STOP=1','-At'],{input,encoding:'utf8',stdio:['pipe','pipe','pipe']});
  // Create the legacy table layout with the existing Node adapter, then
  // rename ONLY the disposable fixture schema to the actual hosted name.
  const journal=await openSignalRCompatibilityFixture(connection);await journal.close();
  sql('ALTER SCHEMA tas_board_rt02_test RENAME TO tas_board_pilot; DROP TABLE tas_board_pilot.writer_fence;');
  sql(await readFile(new URL('../deploy/signalr-writer-fence.sql',import.meta.url),'utf8'));
  assert.equal(sql('SELECT mode FROM tas_board_pilot.writer_fence;').trim(),'socketio');
  assert.throws(()=>sql("UPDATE tas_board_pilot.writer_fence SET mode='signalr';"));
  sql("UPDATE tas_board_pilot.writer_fence SET mode='paused'; UPDATE tas_board_pilot.writer_fence SET mode='signalr';");
  assert.equal(sql("SELECT mode||':'||migrated FROM tas_board_pilot.writer_fence;").trim(),'signalr:true');
  assert.throws(()=>sql("UPDATE tas_board_pilot.writer_fence SET mode='socketio';"));
  sql("UPDATE tas_board_pilot.writer_fence SET mode='paused';");
  assert.throws(()=>sql("UPDATE tas_board_pilot.writer_fence SET mode='socketio',migrated=false;"));
  assert.throws(()=>sql('DELETE FROM tas_board_pilot.writer_fence;'));
  sql("UPDATE tas_board_pilot.writer_fence SET mode='signalr';");
  console.log('PASS: exact operator SQL in disposable DB enforces forward-only transition, pause/resume and rejects legacy return/deletion.');
  const north=accounts.north,base=api+'/board-pilot',classPath='/board-prototype/classes/group/'+group.id+'/permit';
  const tokens=await Promise.all(north.students.map(s=>call('student-sessions',null,{workspace:north.workspace,code:s.inviteCode})));
  const teacherHtml=await fetch(base+'/cabinet/teacher.html');
  assert.equal(teacherHtml.status,200);assert.match(await teacherHtml.text(),/name="tas-board-transport" content="signalr-test"/);
  assert.equal((await fetch(base+'/cabinet/package.json')).status,404);
  assert.equal((await fetch(base+'/board/../cabinet/package.json')).status,404);
  assert.equal((await fetch(base+'/socket.io/?EIO=4&transport=polling')).status,404);
  const permit=await fetch(base+'/api/v1/teacher'+classPath,{method:'POST',headers:{Authorization:'Bearer '+north.token}});
  assert.equal(permit.status,200);
  const room=await permit.json();assert.equal(room.board,'class-group-'+group.id.replaceAll('-',''));
  const foreign=await fetch(base+'/api/v1/teacher'+classPath,{method:'POST',headers:{Authorization:'Bearer '+accounts.south.token}});
  assert.equal(foreign.status,404);
  const badOrigin=await fetch(base+'/hubs/board/negotiate?negotiateVersion=1',{method:'POST',headers:{Origin:'https://foreign.invalid'}});
  assert.equal(badOrigin.status,403);
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const sockets=[],errors=[];
  // Fault injection is restricted to this disposable loopback browser context.
  const pupilNetwork={blocked:false,connections:[],opened:0};
  async function open(role,token,withReconnectFault=false){
    const c=await browser.newContext({viewport:{width:1348,height:926}});
    await c.route('**/*',route=>new URL(route.request().url()).origin===api||['data:','blob:'].includes(new URL(route.request().url()).protocol)?route.continue():route.abort());
    if(withReconnectFault)await c.routeWebSocket('**/board-pilot/hubs/board',route=>{
      if(pupilNetwork.blocked){route.close({code:1001,reason:'synthetic network outage'});return;}
      const server=route.connectToServer();
      pupilNetwork.connections.push({route,server});pupilNetwork.opened++;
    });
    // Test-only passive browser-clock trace. Never log tokens, ciphertext or payloads.
    await c.addInitScript(()=>{
      const Native=window.WebSocket, stamp=()=>Date.now();
      const record=row=>{const trace=window.__TAS_INK_TRACE;if(trace&&trace.length<3000)trace.push({at:stamp(),...row});};
      const read=data=>typeof data==='string'?data.split('\u001e').filter(Boolean).flatMap(raw=>{try{return [JSON.parse(raw)];}catch{return [];}}):[];
      window.WebSocket=class extends Native{
        constructor(...args){
          super(...args);this.previewPending=new Map();
          this.addEventListener('message',e=>{
            for(const msg of read(e.data)){
              if(msg.type!==3)continue;
              if(this.previewJoinInvocation===msg.invocationId){
                this.previewJoinInvocation=undefined;
                if(!msg.error&&msg.result?.previewVersion===1)window.__TAS_PREVIEW_JOINS=(window.__TAS_PREVIEW_JOINS??0)+1;
              }
              const request=this.previewPending.get(msg.invocationId);
              if(!request)continue;
              this.previewPending.delete(msg.invocationId);
              if(request.target==='PublishPreview'&&request.id&&!msg.error&&!this.published){
                this.published=true;window.__TAS_PUBLISH_CONNECTIONS=(window.__TAS_PUBLISH_CONNECTIONS??0)+1;
              }
              const frames=Array.isArray(msg.result?.previews)?msg.result.previews.map(f=>({id:f.strokeId,seq:f.sequence})):[];
              record({kind:'reply',target:request.target,requestAt:request.at,id:request.id,seq:request.seq,frames,error:!!msg.error});
            }
          });
          this.addEventListener('close',()=>{record({kind:'close',channel:this.channel??'unjoined'});this.previewPending.clear();});
        }
        send(data){
          for(const msg of read(data)){
            if(msg.type===1&&(msg.target==='JoinPreview'||msg.target==='Join')){
              this.channel=msg.target==='JoinPreview'?'preview':'durable';
              record({kind:'join',channel:this.channel});
              if(this.channel==='preview'){
                this.previewJoinInvocation=msg.invocationId;
                window.__TAS_DROP_PREVIEW_SOCKET=()=>new Promise(resolve=>{
                  this.addEventListener('close',()=>resolve(true),{once:true});
                  this.close(1000,'synthetic preview interruption');
                });
              }
            }
            if(msg.type===1&&['ExchangePreview','WaitPreview','PublishPreview'].includes(msg.target)){
              const frame=msg.target==='WaitPreview'?null:msg.arguments?.[0];
              const entry={at:stamp(),target:msg.target,id:frame?.strokeId??null,seq:frame?.sequence??null};
              this.previewPending.set(msg.invocationId,entry);
              record({kind:'send',target:msg.target,id:entry.id,seq:entry.seq});
              if(msg.target==='PublishPreview'&&frame)window.__TAS_DROP_PUBLISHER=()=>new Promise(resolve=>{
                this.addEventListener('close',()=>resolve(true),{once:true});
                this.close(1000,'synthetic preview publisher interruption');
              });
            }
          }
          return super.send(data);
        }
      };
      for(const type of ['pointerdown','pointermove','pointerup','pointercancel','blur'])window.addEventListener(type,()=>record({kind:type}),true);
    });
    const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
    p.on('websocket',ws=>sockets.push(ws.url()));
    await p.goto(base+'/cabinet/'+role+'.html');
    // Exercise the real cabinet controller and old class URL; authorization
    // remains the genuine API session. No mock scene or relay.
    await p.evaluate(async ({api,token,role,id,title,roster})=>{
      const {createLessonBoard}=await import('/board-pilot/cabinet/lesson-board-ui.mjs');
      history.replaceState(null,'','#class-board=group/'+id);
      const controller=createLessonBoard(api,()=>token,role,()=>({title,roster}));
      if(!controller.enabled)throw new Error('Hosted board controller disabled');
      controller.restoreClass();
      if(!document.querySelector('dialog iframe'))throw new Error('Class link did not open');
    },{api,token,role,id:group.id,title:group.title,roster:(group.members||[]).filter(x=>x.isApproved).map(x=>x.studentName)});
    const frame=p.frameLocator('dialog iframe');
    await frame.locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached',timeout:45000});
    return {p,c,f:p.frames().find(f=>f.url()===base+'/board/')};
  }
  async function draw(x,offset){
    await x.f.getByTitle(/^Прямоугольник/).first().click();
    const bounds=await x.p.locator('dialog iframe').boundingBox();
    await x.p.mouse.move(bounds.x+300+offset,bounds.y+220);await x.p.mouse.down();
    await x.p.mouse.move(bounds.x+395+offset,bounds.y+285,{steps:5});await x.p.mouse.up();
  }
  async function converge(list,count){
    for(const x of list)await x.f.waitForFunction(n=>window.__BOARD_EDITOR?.getSceneElements().length===n,count);
    let prior;
    for(let i=0;i<100;i++){
      const snapshots=await Promise.all(list.map(x=>x.f.evaluate(editorSnapshot)));
      if(snapshots.every(s=>s.status==='Сохранено'&&s.hash&&s.hash===snapshots[0].hash)){
        if(prior===snapshots[0].hash)return snapshots[0];
        prior=snapshots[0].hash;
      }
      await new Promise(r=>setTimeout(r,200));
    }
    throw new Error('Hosted scene failed to converge');
  }
  try{
    const teacher=await open('teacher',north.token);
    const touchOnly=process.env.TAS_SCALE08_TOUCH_RESUME_ONLY==='1';
    const pupil=await open('student',tokens[0].accessToken,!touchOnly);
    const selector='[data-testid=board-preview-overlay] path';
    const dbHead=()=>Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim());
    let participants,count;
    // Synthetic Chromium input only, never a physical touchscreen. Reuse the
    // real SCALE-04 gesture assertions without running the unrelated suite.
    if(touchOnly){
      assert.notEqual(process.env.TAS_SCALE08_MOBILE_REPLAY_ONLY,'1');
      const observer=await open('student',tokens[1].accessToken);
      participants=[teacher,pupil,observer];count=1;
      await draw(teacher,0);const baseline=await converge(participants,count);
      const rectangles=()=>window.__BOARD_EDITOR.getSceneElements().filter(e=>e.type==='rectangle')
        .map(({id,x,y,width,height,angle})=>({id,x,y,width,height,angle}));
      const original=await teacher.f.evaluate(rectangles);
      assert.equal(original.length,1);
      const initial=dbHead();assert.ok(initial>0);
      const cancelled=await inputGesture(pupil,'touch',true);
      if(!cancelled.saved)assert.deepEqual(await converge(participants,count),baseline,'Discarded touch altered the baseline');
      for(const peer of participants)assert.deepEqual(await peer.f.evaluate(rectangles),original,'Cancel changed the initial rectangle');
      const geometry=()=>window.__BOARD_EDITOR.getSceneElements().filter(e=>e.type==='freedraw')
        .map(({id,x,y,points})=>({id,x,y,points}));
      const prior=await pupil.f.evaluate(geometry);
      assert.equal(prior.length,cancelled.saved);
      const next=await inputGesture(pupil,'touch');
      for(const peer of participants){
        assert.deepEqual(await peer.f.evaluate(rectangles),original,'Next stroke changed the initial rectangle');
        const current=await peer.f.evaluate(geometry);
        assert.equal(current.length,prior.length+1);
        assert.deepEqual(current.filter(e=>prior.some(p=>p.id===e.id)),prior,'Next gesture altered the previous line');
      }
      assert.equal(dbHead(),initial+cancelled.saved+1);
      assert.equal(count,1+cancelled.saved+1);
      assert.ok(sockets.length>=3&&sockets.every(url=>url==='ws://127.0.0.1:18081/board-pilot/hubs/board'));
      assert.deepEqual(errors,[]);
      console.log('SCALE08_TOUCH_RESUME_OBSERVED '+JSON.stringify({cancelled,next}));
      return;
    }
    for(const x of [teacher,pupil]){assert.equal(await x.p.getByTestId('board-context-title').textContent(),group.title);assert.equal(await x.f.getByTestId('board-active-title').textContent(),group.title);}
    await draw(teacher,0);await converge([teacher,pupil],1);
    await draw(pupil,130);await converge([teacher,pupil],2);
    await teacher.f.getByTestId('board-file').setInputFiles({name:'hosted.png',mimeType:'image/png',buffer:png});
    await converge([teacher,pupil],3);
    await pupil.f.getByTestId('board-file').setInputFiles({name:'hosted.pdf',mimeType:'application/pdf',buffer:pdf});
    for(const x of [teacher,pupil]){await showBoardFiles(x.f);await x.f.getByRole('button',{name:'hosted.pdf',exact:true}).waitFor();}
    await teacher.f.getByTestId('board-checkpoint').click();
    await teacher.f.getByTestId('checkpoint-status').filter({hasText:/Контрольная точка: [0-9]+/}).waitFor();
    for(const x of [teacher,pupil])await hideBoardFiles(x.f);
    // New chrome must remain quiet after durable convergence and not reset the real scene.
    assert.equal(await teacher.f.getByTestId('board-sync-notice').count(),0);
    assert.equal(await teacher.f.locator('#status').isVisible(),false);
    assert.equal(await teacher.f.locator('#files').isVisible(),false);
    await teacher.f.getByRole('button',{name:'Синее перо',exact:true}).click();
    await teacher.f.waitForFunction(()=>{const s=window.__BOARD_EDITOR.getAppState();return s.activeTool.type==='freedraw'&&s.currentItemStrokeColor==='#2563eb'&&s.currentItemOpacity===100;});
    await teacher.f.getByRole('button',{name:'Жёлтый маркер',exact:true}).click();
    await teacher.f.waitForFunction(()=>{const s=window.__BOARD_EDITOR.getAppState();return s.activeTool.type==='freedraw'&&s.currentItemStrokeColor==='#eab308'&&s.currentItemOpacity===35;});
    await teacher.f.getByRole('button',{name:'Запустить таймер',exact:true}).click();
    await teacher.f.waitForFunction(()=>document.querySelector('[data-testid=board-timer]').textContent!=='00:00');
    await teacher.f.getByRole('button',{name:'Пауза таймера',exact:true}).click();
    await teacher.f.getByRole('button',{name:'Сбросить таймер',exact:true}).click();
    assert.equal(await teacher.f.getByTestId('board-timer').textContent(),'00:00');
    await teacher.f.getByRole('button',{name:'Поиск по тексту',exact:true}).click();
    const search=teacher.f.getByRole('textbox',{name:'Текст для поиска'});
    const sharedText='Live search regression';
    const emptyResult=teacher.f.getByText('Ничего не найдено',{exact:true});
    const matchingResult=teacher.f.getByRole('button',{name:sharedText,exact:true});
    await search.fill(sharedText.toLowerCase());
    await emptyResult.waitFor();
    // An open search must react to the pupil's genuine scene updates without retyping.
    await pupil.f.getByTitle(/^Текст/).first().click();
    await pupil.f.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='text');
    const textBounds=await pupil.p.locator('dialog iframe').boundingBox();
    await pupil.p.mouse.click(textBounds.x+300,textBounds.y+Math.min(600,textBounds.height-160));
    await pupil.p.keyboard.type(sharedText);
    await pupil.p.keyboard.press('Escape');
    await converge([teacher,pupil],4);
    await matchingResult.waitFor({timeout:5000});
    assert.equal(await search.inputValue(),sharedText.toLowerCase());
    await pupil.f.getByRole('button',{name:'Шаг назад',exact:true}).click();
    await converge([teacher,pupil],3);
    await matchingResult.waitFor({state:'detached',timeout:5000});
    await emptyResult.waitFor({timeout:5000});
    assert.equal(await search.inputValue(),sharedText.toLowerCase());
    await teacher.f.getByRole('button',{name:'Закрыть панель',exact:true}).click();
    console.log('PASS: open board search reflects a pupil’s added and undone text without retyping.');
    await teacher.f.waitForFunction(()=>document.querySelector('[data-testid=board-presence-count]')?.textContent==='2');
    await pupil.f.waitForFunction(()=>document.querySelector('[data-testid=board-presence-count]')?.textContent==='2');
    await teacher.f.getByRole('button',{name:'Участники',exact:true}).click();
    await teacher.f.getByText('Недавно активные участники нового редактора. Без дублирования вкладок.',{exact:true}).waitFor();
    await teacher.f.getByText('Состав класса',{exact:true}).waitFor();
    await pupil.f.getByRole('button',{name:'Участники',exact:true}).click();
    assert.equal(await pupil.f.getByText('Состав класса',{exact:true}).count(),0);
    await pupil.f.getByRole('button',{name:'Закрыть панель',exact:true}).click();
    await teacher.f.getByRole('button',{name:'Закрыть панель',exact:true}).click();
    await teacher.f.getByRole('button',{name:'Чёрное перо',exact:true}).click();
    const beforeStroke=Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim());
    const bounds=await teacher.p.locator('dialog iframe').boundingBox();
    await teacher.p.mouse.move(bounds.x+370,bounds.y+400);
    await teacher.p.mouse.down();
    const previewStarted=performance.now();
    let connectionsBeforeOutage;
    try{
      await teacher.p.mouse.move(bounds.x+510,bounds.y+460,{steps:10});
      await pupil.f.locator('[data-testid=board-preview-overlay] path').first().waitFor({state:'attached',timeout:3000});
      const previewMs=performance.now()-previewStarted;
      assert.ok(await pupil.f.evaluate(()=>document.querySelector('[data-testid=board-preview-overlay] path').getAttribute('d').includes('L')));
      assert.equal(Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim()),beforeStroke,'Transient preview must not write a durable revision');
      assert.equal(await pupil.f.evaluate(()=>window.__BOARD_EDITOR.getSceneElements().length),3,'Preview is not a durable scene element');
      console.log('PREVIEW_FIRST_VISIBLE_MS '+previewMs.toFixed(2));
      // Both the preview and durable socket belong to the pupil only. Drop
      // the connection after observing the actual path and before mouseup.
      connectionsBeforeOutage=pupilNetwork.opened;
      assert.ok(connectionsBeforeOutage>0,'Expected a real pupil SignalR connection');
      pupilNetwork.blocked=true;
      for(const {route,server} of pupilNetwork.connections.splice(0)){
        route.close({code:1001,reason:'synthetic network outage'});
        server.close({code:1001});
      }
      await pupil.f.waitForFunction(()=>document.querySelector('#status')?.textContent!=='Сохранено',null,{timeout:10000});
    }finally{await teacher.p.mouse.up();}
    const committed=await converge([teacher],4);
    assert.ok(Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim())>beforeStroke);
    assert.equal(await pupil.f.evaluate(()=>window.__BOARD_EDITOR.getSceneElements().length),3,'Disconnected pupil must not receive the final durable stroke');
    pupilNetwork.blocked=false;
    const deadline=Date.now()+30000;
    while(pupilNetwork.opened<=connectionsBeforeOutage&&Date.now()<deadline)await new Promise(r=>setTimeout(r,100));
    assert.ok(pupilNetwork.opened>connectionsBeforeOutage,'Pupil did not establish a new SignalR connection');
    assert.deepEqual(await converge([teacher,pupil],4),committed,'Reconnect must replay the same committed scene');
    const beforeReload=Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim());
    const navigated=pupil.p.waitForEvent('framenavigated',f=>f===pupil.f);
    await pupil.f.evaluate(()=>location.reload());
    await navigated;
    await pupil.f.locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached',timeout:45000});
    assert.deepEqual(await converge([teacher,pupil],4),committed,'Reload must recover the same stroke and scene');
    assert.equal(Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim()),beforeReload,'Reconnect/reload must not add durable revisions');
    console.log('PASS: two real Chromium participants, stroke visible before pointerup; pupil disconnected before final commit, reconnected and replayed the same scene; same-frame reload preserves scene without extra revisions.');
    await pupil.f.locator('[data-testid=board-preview-overlay] path').first().waitFor({state:'detached',timeout:3000});
    assert.ok(Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim())>beforeStroke);
    // Dedicated disposable SCALE-08 check. The default complete hosted suite stays unchanged.
    if(process.env.TAS_SCALE08_MOBILE_REPLAY_ONLY==='1'){
      const out=process.env.TAS_BOARD_VISUAL_DIR;
      assert.ok(out);await mkdir(out,{recursive:true});
      const capture=(x,name)=>x.p.screenshot({path:join(out,name+'.png'),animations:'disabled'});
      const strokeIds=()=>window.__BOARD_EDITOR.getSceneElements().filter(e=>e.type==='freedraw').map(e=>e.id);
      const ids=await teacher.f.evaluate(strokeIds);
      assert.equal(ids.length,1,'Expected one freehand stroke after the two shapes and image');
      assert.deepEqual(await pupil.f.evaluate(strokeIds),ids,'Pupil recovered the same stroke');
      assert.equal(beforeReload,beforeStroke+1,'One durable revision for the stroke, including reconnect');
      await capture(pupil,'pupil-restored');
      for(const width of [320,390])for(const [role,x] of [['teacher',teacher],['pupil',pupil]]){
        await x.p.setViewportSize({width,height:844});
        assert.equal(await x.p.evaluate(()=>innerWidth),width,role+' viewport width');
        await x.f.waitForFunction(()=>Math.abs(window.__BOARD_EDITOR.getAppState().width-innerWidth)<=2);
        const lock=x.f.locator('label.ToolIcon__lock.is-mobile');
        const files=x.f.getByRole('button',{name:/^Вложения/});
        await lock.waitFor({state:'visible'});await files.waitFor({state:'visible'});
        const [a,b]=await Promise.all([lock.boundingBox(),files.boundingBox()]);
        assert.ok(a&&b&&[a,b].every(r=>r.x>=0&&r.y>=0&&r.x+r.width<=width+1&&r.y+r.height<=845),'Mobile controls must fit '+role+' '+width);
        const gap=Math.max(b.x-a.x-a.width,a.x-b.x-b.width,b.y-a.y-a.height,a.y-b.y-b.height);
        assert.ok(gap>0,'Attachments and lock intersect: '+role+' '+width);
        const locked=await lock.getByTestId('toolbar-lock').isChecked({timeout:3000});
        for(const expected of [!locked,locked]){
          await lock.click({timeout:3000});
          await x.f.waitForFunction(v=>window.__BOARD_EDITOR.getAppState().activeTool.locked===v,expected,{timeout:3000});
        }
        assert.equal(await x.f.locator('#files').isVisible(),false);
        await showBoardFiles(x.f);await hideBoardFiles(x.f); // real pointer clicks
        const focusVisible=async selector=>{
          const el=x.f.locator(selector+':focus-visible');
          await el.waitFor({state:'visible',timeout:3000});
          assert.ok(await el.evaluate(e=>{
            const style=getComputedStyle(e);
            return document.activeElement===e&&style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>0;
          }),'Expected visible focus on '+selector+' for '+role+' at '+width);
        };
        await files.press('Enter');
        await focusVisible('#files button[aria-label="Закрыть вложения"]');
        await x.f.getByRole('button',{name:'hosted.pdf',exact:true}).waitFor();
        await capture(x,role+'-attachments-'+width);
        await x.p.keyboard.press('Escape');
        await x.f.locator('#files').waitFor({state:'hidden',timeout:3000});
        await focusVisible('button.tas-file-toggle[aria-controls="files"]');
        await capture(x,role+'-lock-'+width);
        console.log('SCALE08_MOBILE',role,width,'gap_px',gap,'focus_returned');
      }
      assert.deepEqual(await converge([teacher,pupil],4),committed,'Mobile controls must not change the scene');
      assert.equal(Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim()),beforeReload);
      assert.ok(sockets.length>=3&&sockets.every(url=>url==='ws://127.0.0.1:18081/board-pilot/hubs/board'));
      assert.deepEqual(errors,[]);
      console.log('SCALE08_MOBILE_REPLAY_OBSERVED: one stroke, one revision, reconnect + reload, 4 role/width checks');
      return;
    }
    await teacher.f.getByRole('button',{name:'Добавить страницу',exact:true}).click();
    await converge([teacher,pupil],5);
    for(const x of [teacher,pupil])await x.f.waitForFunction(()=>document.querySelector('[data-testid=board-page-count]').textContent.endsWith('/ 2'));
    await teacher.f.getByRole('button',{name:'Предыдущая страница',exact:true}).click();
    assert.equal(await teacher.f.getByTestId('board-page-count').textContent(),'1 / 2');
    await teacher.f.getByRole('button',{name:'Следующая страница',exact:true}).click();
    assert.equal(await teacher.f.getByTestId('board-page-count').textContent(),'2 / 2');
    await teacher.f.getByRole('button',{name:'Предыдущая страница',exact:true}).click();
    assert.equal(await teacher.f.getByTestId('board-page-count').textContent(),'1 / 2');
    const visualDir=process.env.TAS_BOARD_VISUAL_DIR;if(visualDir)await mkdir(visualDir,{recursive:true});
    for(const width of [320,390,768,1348]){
      for(const x of [teacher,pupil]){
        await x.p.setViewportSize({width,height:844});
        await x.f.waitForFunction(()=>Math.abs(window.__BOARD_EDITOR.getAppState().width-innerWidth)<=2);
      }
      await teacher.f.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.ok(await teacher.f.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.documentElement.scrollHeight<=innerHeight+1));
      // Pinned vendor chrome must be absent at every responsive breakpoint,
      // including from keyboard navigation, without removing real drawing tools.
      for(const x of [teacher.f,pupil.f]){
        assert.equal(await x.locator('.excalidraw .main-menu-trigger:visible,.excalidraw .default-sidebar-trigger:visible,.excalidraw .layer-ui__wrapper__footer-right:visible').count(),0,'Vendor system controls exposed');
        const compact=width<=400;
        const entry=x.getByRole('button',{name:compact?'Мини-карта и масштаб':'Горячие клавиши',exact:true});
        await entry.waitFor({state:'visible'});
        await entry.press('Enter');
        if(compact){
          await x.getByTestId('board-minimap').waitFor();
          const nested=x.getByRole('button',{name:'Горячие клавиши',exact:true});
          await nested.waitFor({state:'visible'});
          await nested.press('Enter');
        }
        const help=x.getByRole('region',{name:'Горячие клавиши',exact:true});
        await help.waitFor({state:'visible'});
        assert.ok(await help.getByText('Отменить действие',{exact:true}).isVisible(),'TAS shortcuts help missing');
        assert.ok(await help.evaluate(el=>el.ownerDocument.activeElement===el),'Help panel receives focus');
        if(visualDir&&x===teacher.f)await teacher.p.screenshot({path:join(visualDir,'board-help-'+width+'.png'),animations:'disabled'});
        await help.press('Escape');
        await help.waitFor({state:'detached'});
        assert.ok(await entry.evaluate(el=>el.ownerDocument.activeElement===el),'Help returns focus to visible entry at '+width);
        assert.ok(await x.getByTitle(/^Прямоугольник/).first().isVisible(),'Native drawing tool missing');
      }
      await teacher.f.getByRole('button',{name:/^Вложения/}).waitFor();
      assert.equal(await teacher.f.locator('#files').isVisible(),false);
      if(width===320){
        const searchButton=teacher.f.getByRole('button',{name:'Поиск по тексту',exact:true});
        const search=teacher.f.getByRole('region',{name:'Поиск по тексту',exact:true});
        const filesButton=teacher.f.getByRole('button',{name:/^Вложения/});
        const files=teacher.f.locator('#files');
        await searchButton.click();
        await search.waitFor();
        await filesButton.click();
        await files.waitFor();
        await search.waitFor({state:'detached',timeout:3000});
        await files.getByRole('button',{name:'Закрыть вложения',exact:true}).press('Escape');
        await files.waitFor({state:'hidden',timeout:3000});
        assert.ok(await filesButton.evaluate(el=>document.activeElement===el),'One Escape closes attachments and restores its own trigger');
        await filesButton.click();
        await files.waitFor();
        await searchButton.click();
        await search.waitFor();
        await files.waitFor({state:'hidden',timeout:3000});
        await search.getByRole('textbox').press('Escape');
        await search.waitFor({state:'detached',timeout:3000});
        assert.ok(await searchButton.evaluate(el=>document.activeElement===el),'One Escape closes search and restores its own trigger');
        console.log('PASS: board attachments and search are exclusive in both directions and restore keyboard focus');
      }
      const collision=await teacher.f.evaluate(()=>{const a=document.querySelector('.tas-pages').getBoundingClientRect(),b=document.querySelector('.tas-viewport').getBoundingClientRect();return a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;});
      assert.equal(collision,false,'Page and viewport controls overlap at '+width);
      const toolbarCollision=await teacher.f.evaluate(()=>{
        const rects=selector=>[...document.querySelectorAll(selector)].filter(e=>e.getClientRects().length).map(e=>e.getBoundingClientRect());
        const native=rects('.App-top-bar .App-toolbar,.App-menu_top .App-toolbar,.App-menu_top .default-sidebar-trigger');
        const chrome=rects('.tas-board-top-left,.tas-board-top-right');
        return native.some(a=>chrome.some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2));
      });
      assert.equal(toolbarCollision,false,'Native and TAS toolbar controls overlap at '+width);
      const titleWidth=await teacher.p.getByTestId('board-context-title').evaluate(e=>e.getBoundingClientRect().width);assert.ok(titleWidth>36,'Board title hidden at '+width);

      // Use the real native Russian toolbar, not a cosmetic translation of its label.
      await teacher.f.getByTitle(/^Прямоугольник/).first().click();
      await teacher.f.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='rectangle');
      await teacher.f.getByTitle(/^Выделение области/).first().click();
      await teacher.f.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='selection');
      assert.equal(await teacher.f.locator('.default-sidebar-trigger:visible,.main-menu-trigger:visible').count(),0,'Vendor library/menu must remain hidden');
      assert.equal(await teacher.f.getByRole('button',{name:/^(Library|Библиотека)$/}).count(),0);
      // Actual keyboard actions, not just help labels. Give the canvas focus
      // via a native selection tool, then use the real editor keyboard handler.
      await teacher.p.keyboard.press('r');
      await teacher.f.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='rectangle');
      await teacher.p.keyboard.press('v');
      await teacher.f.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='selection');
      if(width<=400){
        // The mobile tool lock sits outside .App-toolbar; the file button must not intercept it.
        const lock=teacher.f.locator('label.ToolIcon__lock.is-mobile');
        const locked=await lock.getByTestId('toolbar-lock').isChecked({timeout:3000});
        for(const expected of [!locked,locked]){
          await lock.click({timeout:3000});
          assert.equal(await teacher.f.evaluate(()=>window.__BOARD_EDITOR.getAppState().activeTool.locked),expected,'Mobile tool lock at '+width);
        }
        const pens=teacher.f.getByRole('button',{name:'Перья и маркеры',exact:true});
        await pens.waitFor({state:'visible'});
        assert.equal(await teacher.f.locator('#tas-quick-pens').isVisible(),false);
        await pens.click();await teacher.f.getByRole('button',{name:'Синее перо',exact:true}).click();
        await teacher.f.waitForFunction(()=>{const a=window.__BOARD_EDITOR.getAppState();return a.activeTool.type==='freedraw'&&a.currentItemStrokeColor==='#2563eb';});
        assert.equal(await teacher.f.locator('#tas-quick-pens').isVisible(),false);
        await pens.click();await teacher.f.getByRole('button',{name:'Жёлтый маркер',exact:true}).click();
        await teacher.f.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().currentItemOpacity===35);
        await pens.click();await teacher.p.keyboard.press('Escape');
        assert.equal(await teacher.f.locator('#tas-quick-pens').isVisible(),false);
        assert.ok(await pens.evaluate(el=>el.ownerDocument.activeElement===el),'Compact pen menu returns focus');
        await teacher.f.getByRole('button',{name:'Следующая страница',exact:true}).click();
        assert.equal(await teacher.f.getByTestId('board-page-count').textContent(),'2 / 2');
        await teacher.f.getByRole('button',{name:'Предыдущая страница',exact:true}).click();
        await teacher.f.getByRole('button',{name:'Мини-карта и масштаб',exact:true}).click();
        await teacher.f.getByTestId('board-minimap').waitFor();
        await teacher.f.getByRole('button',{name:'Вернуть масштаб 100 процентов'}).click();
        await teacher.f.getByRole('button',{name:'Увеличить масштаб карты'}).click();
        await teacher.f.getByTestId('board-zoom-value').filter({hasText:'110%'}).waitFor();
        if(visualDir)await teacher.p.screenshot({path:join(visualDir,'board-phone-navigation-'+width+'.png'),animations:'disabled'});
        await teacher.f.getByRole('button',{name:'Показать весь холст',exact:true}).click();
        await teacher.f.getByTestId('board-minimap').waitFor({state:'detached'});
        assert.ok(await teacher.f.evaluate(()=>{const a=document.querySelector('.tas-pages').getBoundingClientRect(),b=document.querySelector('.tas-pen-toggle').getBoundingClientRect(),c=document.querySelector('.tas-viewport').getBoundingClientRect();return a.right<=b.left&&b.right<=c.left;}),'Compact action lanes overlap');
      }
      if(visualDir)await teacher.p.screenshot({path:join(visualDir,'board-teacher-'+width+'.png'),animations:'disabled'});

    }
    await teacher.f.getByRole('button',{name:'Горячие клавиши',exact:true}).click();
    await teacher.f.getByRole('region',{name:'Горячие клавиши',exact:true}).waitFor();
    await teacher.f.getByRole('button',{name:'Закрыть панель',exact:true}).click();
    // Camera navigation is genuinely local; no new durable scene revision.
    const beforeCamera=Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim());
    const pupilCamera=await pupil.f.evaluate(()=>{const a=window.__BOARD_EDITOR.getAppState();return [a.scrollX,a.scrollY,a.zoom.value];});
    await teacher.p.getByRole('button',{name:'Свернуть верхнюю полосу',exact:true}).click();
    assert.equal(await teacher.p.getByRole('button',{name:'Развернуть верхнюю полосу',exact:true}).getAttribute('aria-expanded'),'false');
    await teacher.p.getByRole('button',{name:'Развернуть верхнюю полосу',exact:true}).click();
    await teacher.f.getByRole('button',{name:'Мини-карта и масштаб',exact:true}).click();
    await teacher.f.getByTestId('board-minimap').waitFor();
    if(visualDir)await teacher.p.screenshot({path:join(visualDir,'board-teacher-minimap.png'),animations:'disabled'});
    await teacher.f.getByRole('button',{name:'Вернуть масштаб 100 процентов'}).click();
    await teacher.f.getByTestId('board-zoom-value').filter({hasText:'100%'}).waitFor();
    await teacher.f.getByRole('button',{name:'Увеличить масштаб карты'}).click();
    await teacher.f.getByTestId('board-zoom-value').filter({hasText:'110%'}).waitFor();
    const beforeMove=await teacher.f.evaluate(()=>window.__BOARD_EDITOR.getAppState().scrollX);
    await teacher.f.getByRole('button',{name:'Переместить камеру по мини-карте'}).press('ArrowRight');
    await teacher.f.waitForFunction(x=>Math.abs(window.__BOARD_EDITOR.getAppState().scrollX-x)>1,beforeMove);
    await teacher.f.getByRole('button',{name:'Переместить камеру по мини-карте'}).press('Escape');
    await teacher.f.getByTestId('board-minimap').waitFor({state:'detached'});
    assert.deepEqual(await pupil.f.evaluate(()=>{const a=window.__BOARD_EDITOR.getAppState();return [a.scrollX,a.scrollY,a.zoom.value];}),pupilCamera);
    const saved=await converge([teacher,pupil],5);
    assert.equal(Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim()),beforeCamera);
    await pupil.c.close();const fresh=await open('student',tokens[0].accessToken);
    assert.deepEqual(await converge([teacher,fresh],5),saved);
    await fresh.f.waitForFunction(()=>document.querySelector('[data-testid=board-page-count]').textContent==='1 / 2');
    assert.ok(sockets.length>=3);
    assert.ok(sockets.every(url=>url==='ws://127.0.0.1:18081/board-pilot/hubs/board'),'Unexpected or credential-bearing socket');
    const head=Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim());
    assert.ok(head>=4,'Hosted scene did not write the actual hosted table layout');
    assert.equal(sql('SELECT count(*) FROM tas_board_pilot.board_files;').trim(),'2');
    assert.equal(sql("SELECT to_regnamespace('tas_board_rt02_test') IS NULL;").trim(),'t');
    // Measure real moving ink separately from the durable replay metric.
    // Both Chromium processes share the disposable runner clock.
    const previewFirst=[],previewGaps=[],previewCounts=[],sendGaps=[],sendToReply=[],deliveryGaps=[],receiveToDom=[];
    const pct=(rows,p=.95)=>rows.length?[...rows].sort((a,b)=>a-b)[Math.ceil(rows.length*p)-1]:null;
    for(let i=0;i<20;i++){
      const writer=i%2?fresh:teacher,peer=i%2?teacher:fresh;
      const name='Чёрное перо';
      await writer.f.getByRole('button',{name,exact:true}).click();
      await writer.f.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
      await peer.f.locator(selector).first().waitFor({state:'detached',timeout:5000});
      await writer.f.evaluate(()=>{window.__TAS_INK_TRACE=[];});
      await peer.f.evaluate(selector=>{
        window.__TAS_INK_TRACE=[];
        const state={first:null,last:null,d:null,gaps:[],updates:0,observer:null,paintAt:[]};
        state.observer=new MutationObserver(()=>{
          const path=document.querySelector(selector),d=path?.getAttribute('d');
          if(!d||!d.includes('L')||state.d===d)return;
          const now=Date.now();
          if(state.first===null)state.first=now;
          if(state.last!==null)state.gaps.push(now-state.last);
          state.last=now;state.d=d;state.updates++;state.paintAt.push(now);
        });
        state.observer.observe(document.querySelector('[data-testid=board-preview-overlay]'),{childList:true,subtree:true,attributes:true,attributeFilter:['d']});
        window.__TAS_PREVIEW_PROBE=state;
      },selector);
      const rect=await writer.p.locator('dialog iframe').boundingBox();
      await writer.p.mouse.move(rect.x+360,rect.y+340);
      await writer.p.mouse.down();
      try{
        await writer.f.evaluate(()=>{window.__TAS_INK_START=null;window.addEventListener('pointermove',()=>{window.__TAS_INK_START=Date.now();},{once:true,capture:true});});
        for(let j=1;j<=24;j++){
          await writer.p.mouse.move(rect.x+360+j*6,rect.y+340+Math.sin(j/4)*24);
          await new Promise(resolve=>setTimeout(resolve,16));
        }
        await peer.f.waitForFunction(()=>Number.isFinite(window.__TAS_PREVIEW_PROBE?.first),null,{timeout:5000});
        const started=await writer.f.evaluate(()=>window.__TAS_INK_START);
        const observed=await peer.f.evaluate(()=>{const q=window.__TAS_PREVIEW_PROBE;return {first:q.first,gaps:q.gaps,updates:q.updates,paintAt:q.paintAt,trace:window.__TAS_INK_TRACE};});
        const writerTrace=await writer.f.evaluate(()=>window.__TAS_INK_TRACE);
        const sent=writerTrace.filter(x=>x.kind==='send'&&x.id&&x.seq>0);
        assert.ok(sent.length&&sent.every(x=>x.target==='PublishPreview'),'New hosted server must use event-driven publish');
        assert.ok(observed.trace.some(x=>x.kind==='reply'&&x.target==='WaitPreview'),'Peer must receive through event-driven wait');
        const stroke=sent[0]?.id;
        const sends=sent.filter(x=>x.id===stroke),unique=sends.filter((x,i)=>!i||x.seq!==sends[i-1].seq);
        const received=observed.trace.filter(x=>x.kind==='reply'&&x.frames.some(f=>f.id===stroke));
        const firstReceived=new Map();
        for(const x of received)for(const f of x.frames)if(f.id===stroke&&!firstReceived.has(f.seq))firstReceived.set(f.seq,x.at);
        const accepted=writerTrace.filter(x=>x.kind==='reply'&&x.id===stroke&&!x.error);
        const relative=x=>x-started;
        const diagnostic={round:i+1,pointerMoves:writerTrace.filter(x=>x.kind==='pointermove'&&x.at>=started).length,
          cancellations:writerTrace.filter(x=>['blur','pointercancel','pointerup','close'].includes(x.kind)).map(x=>[x.kind,relative(x.at)]),
          send:sends.map(x=>[x.seq,relative(x.at)]),ack:accepted.map(x=>[x.seq,relative(x.at)]),
          receive:[...firstReceived].map(([seq,at])=>[seq,relative(at)]),
          dom:observed.paintAt.map(relative),errors:writerTrace.filter(x=>x.error).length};
        console.log('R207_INK_STAGES '+JSON.stringify(diagnostic));
        for(let j=1;j<sends.length;j++)sendGaps.push(sends[j].at-sends[j-1].at);
        for(const x of accepted)sendToReply.push(x.at-x.requestAt);
        for(const x of unique){const at=firstReceived.get(x.seq);if(at!==undefined&&at>=x.at)deliveryGaps.push(at-x.at);}
        // This is a conservative render-proxy: last received matching frame to
        // the next observed changed SVG path, not physical monitor paint.
        for(const at of observed.paintAt){const prior=received.filter(x=>x.at<=at).at(-1);if(prior)receiveToDom.push(at-prior.at);}
        assert.ok(Number.isFinite(started)&&observed.first>=started,'Invalid preview clock');
        assert.ok(observed.updates>=2,'Moving ink must visibly update during one held stroke');
        previewFirst.push(observed.first-started);previewGaps.push(...observed.gaps);previewCounts.push(observed.updates);
      }finally{
        await writer.p.mouse.up();
        await writer.f.evaluate(()=>{delete window.__TAS_INK_TRACE;});
        await peer.f.evaluate(()=>{window.__TAS_PREVIEW_PROBE?.observer.disconnect();delete window.__TAS_PREVIEW_PROBE;delete window.__TAS_INK_TRACE;});
      }
      await converge([teacher,fresh],6+i);
    }
    const measurement={samples:previewFirst.length,firstP50Ms:pct(previewFirst,.5),firstP95Ms:pct(previewFirst),firstP99Ms:pct(previewFirst,.99),updateGapP95Ms:pct(previewGaps),updateGapP50Ms:pct(previewGaps,.5),updates:previewCounts.reduce((a,b)=>a+b,0),minUpdates:Math.min(...previewCounts),sendIntervalP95Ms:pct(sendGaps),sendToServerReplyP95Ms:pct(sendToReply),senderToPeerReceiptP95Ms:pct(deliveryGaps),peerReceiptToDomP95Ms:pct(receiveToDom)};
    console.log('R207_TWO_EDITOR_INK '+JSON.stringify(measurement));
    assert.equal(previewFirst.length,20);
    assert.ok(measurement.firstP95Ms<=150,'Two-editor remote ink first-visible p95 exceeds 150ms target');
    assert.ok(measurement.sendIntervalP95Ms>=30&&measurement.sendIntervalP95Ms<=50,'Measured active send interval outside 30–50ms');
    // Reproduce a transient preview-only disconnect during one real held pen
    // gesture. No durable socket or database is altered by the test.
    await teacher.f.getByRole('button',{name:'Чёрное перо',exact:true}).click();
    await fresh.f.locator(selector).first().waitFor({state:'detached',timeout:5000});
    const interruptedBase=Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim());
    const beforeHeldIds=await teacher.f.evaluate(()=>window.__BOARD_EDITOR.getSceneElements().map(e=>e.id));
    const heldBounds=await teacher.p.locator('dialog iframe').boundingBox();
    await teacher.p.mouse.move(heldBounds.x+370,heldBounds.y+410);
    await teacher.p.mouse.down();
    try{
      await teacher.p.mouse.move(heldBounds.x+460,heldBounds.y+420,{steps:10});
      await fresh.f.waitForFunction(()=>document.querySelector('[data-testid=board-preview-overlay] path')?.getAttribute('d')?.includes('L'),null,{timeout:5000});
      assert.equal(await teacher.f.locator(selector).count(),0,'Author must not render own transient echo');
      const joinsBefore=await teacher.f.evaluate(()=>window.__TAS_PUBLISH_CONNECTIONS??0);
      assert.ok(joinsBefore>0,'Expected authenticated active publisher connection');
      const beforePath=await fresh.f.locator(selector).first().getAttribute('d');
      assert.ok(await teacher.f.evaluate(()=>window.__TAS_DROP_PUBLISHER()),'Original publisher socket must close');
      // Fast reconnect may keep the peer path visible. Do not require a flash
      // or disappearance; require a newly authenticated connection and genuine
      // changes to the same held gesture after that connection is established.
      await teacher.f.waitForFunction(n=>(window.__TAS_PUBLISH_CONNECTIONS??0)>n,joinsBefore,{timeout:5000});
      await fresh.f.evaluate(beforePath=>{
        window.__TAS_RECOVERED_INK=[];
        const target=document.querySelector('[data-testid=board-preview-overlay]');
        let last=target.querySelector('path')?.getAttribute('d')??beforePath;
        window.__TAS_RECOVERED_OBSERVER=new MutationObserver(()=>{
          const d=target.querySelector('path')?.getAttribute('d');
          if(d?.includes('L')&&d!==last&&d!==beforePath){last=d;window.__TAS_RECOVERED_INK.push(d);}
        });
        window.__TAS_RECOVERED_OBSERVER.observe(target,{childList:true,subtree:true,attributes:true,attributeFilter:['d']});
      },beforePath);
      for(let j=1;j<=75;j++){
        await teacher.p.mouse.move(heldBounds.x+460+j*3,heldBounds.y+420+Math.sin(j/5)*18);
        if(await fresh.f.evaluate(()=>window.__TAS_RECOVERED_INK.length>=2))break;
        await new Promise(resolve=>setTimeout(resolve,16));
      }
      assert.ok(await fresh.f.evaluate(()=>window.__TAS_RECOVERED_INK.length>=2),'Same held stroke must resume multiple visible updates after preview reconnect');
      assert.equal(Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim()),interruptedBase,'Preview interruption must not persist a partial stroke');
    }finally{
      await teacher.p.mouse.up();
      await fresh.f.evaluate(()=>{window.__TAS_RECOVERED_OBSERVER?.disconnect();});
    }
    const recovered=await converge([teacher,fresh],26);
    assert.ok(Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim())>interruptedBase);
    console.log('PASS: active held ink resumes after preview-only socket interruption; no partial durable revision; final scene converges.');
    // SCALE-04: the final durable stroke must replace its transient projection,
    // and native history must change that same element, not resurrect a ghost.
    const finalStroke=await teacher.f.evaluate(previous=>{
      const added=window.__BOARD_EDITOR.getSceneElements().filter(e=>!previous.includes(e.id));
      if(added.length!==1||added[0].type!=='freedraw')throw new Error('Expected exactly one new durable freehand element');
      const e=added[0];return {id:e.id,x:e.x,y:e.y,points:e.points};
    },beforeHeldIds);
    for(const x of [teacher,fresh]){
      await x.f.locator(selector).first().waitFor({state:'detached',timeout:5000});
      assert.deepEqual(await x.f.evaluate(id=>{
        const e=window.__BOARD_EDITOR.getSceneElements().find(e=>e.id===id);
        return e?{id:e.id,x:e.x,y:e.y,points:e.points}:null;
      },finalStroke.id),finalStroke);
    }
    const beforeUndo=Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim());
    await teacher.f.getByRole('button',{name:'Шаг назад',exact:true}).click();
    await converge([teacher,fresh],25);
    for(const x of [teacher,fresh]){
      assert.ok(await x.f.evaluate(id=>!window.__BOARD_EDITOR.getSceneElements().some(e=>e.id===id),finalStroke.id),'Undo must remove the exact final stroke');
      await x.f.locator(selector).first().waitFor({state:'detached',timeout:5000});
    }
    const afterUndo=Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim());
    assert.ok(afterUndo>beforeUndo,'Undo must be durable');
    await teacher.p.keyboard.press('Control+Shift+Z');
    await converge([teacher,fresh],26);
    for(const x of [teacher,fresh]){
      assert.deepEqual(await x.f.evaluate(id=>{
        const e=window.__BOARD_EDITOR.getSceneElements().find(e=>e.id===id);
        return e?{id:e.id,x:e.x,y:e.y,points:e.points}:null;
      },finalStroke.id),finalStroke,'Redo must restore exact geometry');
      await x.f.locator(selector).first().waitFor({state:'detached',timeout:5000});
    }
    const afterRedo=Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim());
    assert.ok(afterRedo>afterUndo,'Redo must be durable');
    const redoScene=await converge([teacher,fresh],26);
    const reopened=await open('student',tokens[0].accessToken);
    try{
      assert.deepEqual(await converge([teacher,reopened],26),redoScene);
      await reopened.f.locator(selector).first().waitFor({state:'detached',timeout:5000});
      assert.equal(Number(sql('SELECT revision FROM tas_board_pilot.board_heads;').trim()),afterRedo,'Recovery must not add revisions');
    }finally{await reopened.c.close();}
    console.log('PASS SCALE-04: own echo absent, final stroke replaces preview, native undo/redo persists exact geometry and fresh session recovers without ghost or extra revision.');


    // SCALE-04: exercise actual Chromium input routing, including primary
    // touch cancellation and pressure-capable pen input, with two other
    // independently authenticated editors. CDP is test-only; no DOM events
    // or scene elements are manufactured by the test.
    const secondPupil=await open('student',tokens[1].accessToken);
    participants=[teacher,fresh,secondPupil];count=26;
    await converge(participants,count);
    async function inputGesture(writer,kind,cancel=false){
      const peers=participants.filter(x=>x!==writer);
      await writer.f.getByRole('button',{name:'Чёрное перо',exact:true}).click();
      await writer.f.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw');
      for(const x of participants)await x.f.locator(selector).first().waitFor({state:'detached',timeout:5000});
      const prior=await writer.f.evaluate(()=>window.__BOARD_EDITOR.getSceneElements().map(e=>e.id));
      const before=dbHead();
      await writer.f.evaluate(()=>{
        window.__TAS_DEVICE_INPUT=[];
        const handler=e=>window.__TAS_DEVICE_INPUT.push({type:e.type,device:e.pointerType,trusted:e.isTrusted,x:e.clientX,y:e.clientY});
        for(const name of ['pointerdown','pointermove','pointerup','pointercancel'])window.addEventListener(name,handler,true);
        window.__TAS_DEVICE_CLEANUP=()=>{for(const name of ['pointerdown','pointermove','pointerup','pointercancel'])window.removeEventListener(name,handler,true);};
      });
      // Two disjoint scene regions distinguish the next gesture from old packets.
      const yOffset=touchOnly?(cancel?350:560):510;
      const band=touchOnly?await writer.f.evaluate(y=>{
        const a=window.__BOARD_EDITOR.getAppState(),z=a.zoom.value;
        return {center:(y-(a.offsetTop??0))/z-a.scrollY,radius:32/z};
      },yOffset):null;
      for(const peer of peers)await peer.f.evaluate(({selector,band})=>{
        const paths=new Set();
        const observer=new MutationObserver(()=>{
          const d=document.querySelector(selector)?.getAttribute('d');
          if(band){
            const visible=document.querySelectorAll(selector);
            const box=visible[0]?.getBBox();
            if(visible.length>1||box&&(box.y<band.center-band.radius||box.y+box.height>band.center+band.radius))
              window.__TAS_DEVICE_PREVIEW.stale=true;
          }
          if(d?.includes('L'))paths.add(d);
        });
        observer.observe(document.querySelector('[data-testid=board-preview-overlay]'),{childList:true,subtree:true,attributes:true,attributeFilter:['d']});
        window.__TAS_DEVICE_PREVIEW={paths,observer,stale:false};
      },{selector,band});
      const cdp=await writer.c.newCDPSession(writer.p);
      const rect=await writer.p.locator('dialog iframe').boundingBox();
      let ended=false;
      async function dispatch(phase,x,y){
        if(kind==='touch'){
          await cdp.send('Input.dispatchTouchEvent',{type:{down:'touchStart',move:'touchMove',up:'touchEnd',cancel:'touchCancel'}[phase],
            touchPoints:phase==='up'||phase==='cancel'?[]:[{x,y,id:1,radiusX:2,radiusY:2,force:.5}]});
        }else{
          await cdp.send('Input.dispatchMouseEvent',{type:{down:'mousePressed',move:'mouseMoved',up:'mouseReleased'}[phase],
            x,y,pointerType:'pen',button:phase==='move'?'none':'left',buttons:phase==='up'?0:1,clickCount:phase==='move'?0:1,force:phase==='up'?0:.5});
        }
      }
      const x=rect.x+410,y=rect.y+yOffset;
      try{
        await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:kind==='touch',maxTouchPoints:1});
        await dispatch('down',x,y);
        let lastX=x,lastY=y;
        for(let j=1;j<=36;j++){
          lastX=x+j*6;lastY=y+Math.sin(j/4)*20;
          await dispatch('move',lastX,lastY);
          await new Promise(resolve=>setTimeout(resolve,20));
          if(j>=12&&(await Promise.all(peers.map(peer=>peer.f.evaluate(()=>window.__TAS_DEVICE_PREVIEW.paths.size)))).every(n=>n>=2))break;
        }
        for(const peer of peers)assert.ok(await peer.f.evaluate(()=>window.__TAS_DEVICE_PREVIEW.paths.size>=2),kind+': each peer must see two distinct moving geometries before terminal event');
        assert.equal(await writer.f.locator(selector).count(),0,kind+': no own preview echo');
        // Excalidraw 0.18.1 App.tsx:8803 flushes a pending move on up.
        // Wait for that last real sample now so the exact pre-up prefix is known.
        if(touchOnly)await writer.f.waitForFunction(()=>{
          const a=window.__BOARD_EDITOR.getAppState(),e=a.newElement,z=a.zoom.value;
          const m=window.__TAS_DEVICE_INPUT.findLast(v=>v.type==='pointermove'&&v.device==='touch'&&v.trusted);
          return m&&e?.type==='freedraw'&&e.points.length>=2&&
            e.points.at(-1)[0]===(m.x-a.offsetLeft)/z-a.scrollX-e.x&&
            e.points.at(-1)[1]===(m.y-a.offsetTop)/z-a.scrollY-e.y;
        },null,{timeout:3000});
        const held=touchOnly?await writer.f.evaluate(()=>{
          const a=window.__BOARD_EDITOR.getAppState(),{id,x,y,points}=a.newElement;
          return {id,x,y,points,ox:a.offsetLeft,oy:a.offsetTop,sx:a.scrollX,sy:a.scrollY,z:a.zoom.value};
        }):null;
        const observations=touchOnly?await Promise.all(peers.map(p=>p.f.evaluate(()=>window.__TAS_DEVICE_PREVIEW.paths.size))):null;
        assert.equal(dbHead(),before,kind+': held stroke must not create a partial durable revision');
        await dispatch(cancel?'cancel':'up',lastX,lastY);ended=true;
        const events=await writer.f.evaluate(()=>window.__TAS_DEVICE_INPUT);
        for(const type of ['pointerdown','pointermove',cancel?'pointercancel':'pointerup'])
          assert.ok(events.some(e=>e.type===type&&e.device===kind&&e.trusted),kind+': missing trusted '+type);
        await writer.f.waitForFunction(()=>!window.__BOARD_EDITOR.getAppState().newElement);
        const active=await writer.f.evaluate(()=>window.__BOARD_EDITOR.getSceneElements().map(e=>({id:e.id,type:e.type})));
        assert.ok(prior.every(id=>active.some(e=>e.id===id)),kind+': no pre-existing element may disappear');
        const newRows=active.filter(e=>!prior.includes(e.id));
        // Native Excalidraw decides whether a canceled gesture is kept or
        // discarded. Regardless, it must terminate and converge, not leave
        // extra or orphaned geometry. Normal release always commits one.
        assert.ok(cancel?newRows.length<=1:newRows.length===1,kind+': unexpected final element count');
        assert.ok(newRows.every(e=>e.type==='freedraw'),kind+': unexpected final element type');
        count+=newRows.length;
        const saved=await converge(participants,count);
        for(const peer of participants)await peer.f.locator(selector).first().waitFor({state:'detached',timeout:5000});
        if(newRows.length)assert.ok(dbHead()>before,kind+': final element must be saved');
        const finalHead=dbHead();
        if(touchOnly){
          // Native cancel may discard the gesture or finalize its observed
          // segment. The durable delta must exactly match that decision.
          assert.equal(finalHead-before,newRows.length,'Unexpected revision on '+(cancel?'cancel':'release'));
          if(newRows.length){
            // App.tsx:8966–8993 appends precisely one up sample to a non-dot.
            // On cancel transient-preview.mjs must use the last actual move.
            const up=events.findLast(v=>v.type==='pointerup'&&v.device===kind);
            assert.ok(up,'Saved stroke without native finalization');
            const move=events.findLast(v=>v.type==='pointermove'&&v.device===kind&&v.trusted);
            if(cancel)assert.deepEqual([up.x,up.y],[move.x,move.y],'Cancel changed the endpoint');
            const {id,x,y,points,ox,oy,sx,sy,z}=held;
            const end=[(up.x-ox)/z-sx-x,(up.y-oy)/z-sy-y];
            const expected={id,x,y,points:[...points,end]};
            assert.ok(expected.points.every(p=>Math.abs(y+p[1]-band.center)<=band.radius),'Wrong gesture region');
            for(const peer of participants){
              const stroke=await peer.f.evaluate(id=>{
                const e=window.__BOARD_EDITOR.getSceneElements().find(r=>r.id===id);
                return e?{id:e.id,x:e.x,y:e.y,points:e.points}:null;
              },newRows[0].id);
              assert.deepEqual(stroke,expected,'Saved stroke must match the complete held geometry plus its up point');
            }
          }
          for(const peer of peers)assert.equal(await peer.f.evaluate(()=>window.__TAS_DEVICE_PREVIEW.stale),false,'Stale or overlapping preview');
          if(cancel)return {saved:newRows.length,observations};
        }
        const verify=await open('student',tokens[1].accessToken);
        try{
          assert.deepEqual(await converge([writer,verify],count),saved);
          assert.equal(dbHead(),finalHead,kind+': fresh recovery must not create another revision');
          await verify.f.locator(selector).first().waitFor({state:'detached',timeout:5000});
        }finally{await verify.c.close();}
        if(touchOnly)return {saved:newRows.length,observations};
        console.log('PASS SCALE-04 input '+kind+' '+(cancel?'cancel':'release')+': trusted input, both peers changed before terminal, no partial durable revision, final scene/recovery and no ghost.');
      }finally{
        if(!ended)await dispatch(kind==='touch'?'cancel':'up',x,y).catch(()=>{});
        await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false}).catch(()=>{});
        await cdp.detach();
        await writer.f.evaluate(()=>{window.__TAS_DEVICE_CLEANUP?.();delete window.__TAS_DEVICE_CLEANUP;delete window.__TAS_DEVICE_INPUT;});
        for(const peer of peers)await peer.f.evaluate(()=>{window.__TAS_DEVICE_PREVIEW?.observer.disconnect();delete window.__TAS_DEVICE_PREVIEW;});
      }
    }
    try{
      await inputGesture(teacher,'pen');
      await inputGesture(fresh,'touch');
      await inputGesture(fresh,'touch',true);
      // A new gesture after cancel proves that no stale pointer blocks input.
      await inputGesture(fresh,'touch');
    }finally{await secondPupil.c.close();}

    assert.deepEqual(errors,[]);
    console.log('PASS: C# hosted cabinet and original class link; direct same-origin SignalR Hub, genuine teacher/pupil sessions, draw, PNG/PDF, checkpoint, fresh recovery, foreign access/origin denied; no Socket.IO endpoint or socket.');
  }finally{await browser.close();}
}
