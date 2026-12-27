import {registerPupil,loginPupil} from '../test-fixtures/student-password.mjs';
import {showBoardFiles,hideBoardFiles} from './browser-probes.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { png,pdf,jpeg } from './file-fixtures.mjs';
import { execFileSync } from 'node:child_process';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { openPostgresJournal, assertTestDatabase } from './postgres.mjs';
import { startTestTransport } from './transport.mjs';
import { apiAccess } from './api-access.mjs';

export async function runApiBoardBrowser({api,accounts,group,beforeLessons,call}) {
  const project=process.env.TAS_REAL_COMPOSE_PROJECT;
  assert.match(project,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
  assert.equal(process.env.TAS_BOARD_TEST_ONLY,'1');
  assert.ok(process.env.TAS_BOARD_SCENE_ROOT_KEY===undefined,'Scene root must not reach the harness');
  assert.ok(process.env.JWT_SIGNING_KEY===undefined,'API signing key must not reach the harness');
  const key=Buffer.from(process.env.TAS_BOARD_SIGNING_KEY??'','base64');assert.equal(key.length,32);
  const connection=process.env.BOARD_TEST_DATABASE_URL;
  const north=accounts.north,south=accounts.south;
  const lesson=beforeLessons.find(x=>x.groupClassId===group.id);assert.ok(lesson);
  const solo=beforeLessons.find(x=>x.individualClassId===north.item.id);assert.ok(solo);
  const {credentials,session}=await registerPupil(call,north.token,north.item.id);
  const second=await registerPupil(call,north.token,group.id,north.students[1].membershipId);
  const learners=[session,second.session];
  let dropAcks=false,dropped=0,dropCheckpointAck=false,checkpointAckLost=0;
  // Identity selects this isolated fault target; authorization stays server-side.
  const teacherId=JSON.parse(Buffer.from(north.token.split('.')[1],'base64url').toString()).sub.replaceAll('-','');
  let journal=await openPostgresJournal(connection),room=await startTestTransport({key,journal,authorize:apiAccess(api),
    acknowledge:({event,claims,result})=>{if(event==='checkpoint'&&result.accepted&&dropCheckpointAck){dropCheckpointAck=false;checkpointAckLost++;return false;}if(dropAcks&&event==='submit'&&claims.user===teacherId){dropped++;return false;}return true;}});
  const container=execFileSync('docker',['ps','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service=api','--format','{{.ID}}'],{encoding:'utf8'}).trim();
  assert.match(container,/^[a-f0-9]{12,64}$/);let apiStopped=false;
  const until=async(check,label,timeout=20000)=>{const end=Date.now()+timeout;while(!await check()){assert.ok(Date.now()<end,label);await new Promise(r=>setTimeout(r,100));}};
  async function apiReady(){await until(async()=>{try{return(await fetch(api+'/health/ready',{signal:AbortSignal.timeout(2000)})).ok;}catch{return false;}},'API recovery',45000);}
  const cwd=process.cwd();process.chdir(new URL('.',import.meta.url).pathname);
  const site=await createServer({server:{host:'127.0.0.1',port:8768,strictPort:true},plugins:[{
    name:'isolated-teacher-cabinet',
    configureServer(server) {
      server.middlewares.use(async (req,res,next) => {
        const match = /^\/cabinet\/(teacher\.html|student\.html|[a-z0-9-]+\.(?:mjs|css))$/.exec(req.url);
        if (req.method !== 'GET' || !match) return next();
        const name = match[1];
        try {
          let body = await readFile(new URL('../'+name,import.meta.url),'utf8');
          if (name === 'teacher.html') {
            const production = "const API = 'https://arthur200014-testing-hosting-8c4e.twc1.net';";
            assert.ok(body.includes(production));
            body = body.replace(production,'const API = '+JSON.stringify(api)+';');
          } else if (name === 'student.html') {
            const production = "const API = 'https://arthur200014-testing-hosting-8c4e.twc1.net/api/v1/';";
            assert.ok(body.includes(production));
            body = body.replace(production,'const API = '+JSON.stringify(api+'/api/v1/')+';');
          }
          const type = name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript';
          res.setHeader('Content-Type',type+'; charset=utf-8');
          res.end(body);
        } catch (error) { next(error); }
      });
    }
  }]});await site.listen();
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const errors=[];
  let stopped=false,recoveryDir,restoreDatabase,dbContainer;
  async function stop(){if(stopped)return;stopped=true;await browser.close();await site.close();await room.close();await journal.close();}
  async function page(accessToken,role,lessonId=lesson.id,allowed=true){
    const context=await browser.newContext({viewport:{width:1100,height:800}});
    await context.route('**/*',route=>{const u=new URL(route.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();});
    const p=await context.newPage();p.permits=[];p.on('response',async r=>{if(r.url().endsWith('/permit')&&r.ok()){try{p.permits.push(await r.json());}catch{}}});p.on('pageerror',e=>errors.push(e.message));
    p.on('websocket',ws=>ws.on('framesent',({payload})=>{
      if(typeof payload==='string'&&payload.startsWith('40{')){
        const fields=Object.keys(JSON.parse(payload.slice(2))).sort();
        if(JSON.stringify(fields)!==JSON.stringify(['board','token','workspace']))errors.push('Unexpected room handshake fields');
      }
    }));
    await p.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},{url:room.url,session:{apiBase:api,accessToken,role,lessonId}});
    await p.goto('http://127.0.0.1:8768');
    await p.waitForFunction(text=>document.querySelector('#status')?.textContent===text,allowed?'Сохранено':'Нет доступа к занятию');return p;
  }
  const count=async(p,n)=>{try{await p.waitForFunction(n=>window.__BOARD_EDITOR.getSceneElements().length===n,n,{timeout:15000});}
    catch(e){console.error('Scene count mismatch',JSON.stringify(await p.evaluate(()=>({status:document.querySelector('#status')?.textContent,elements:window.__BOARD_EDITOR.getSceneElementsIncludingDeleted().map(e=>({id:e.id,type:e.type,version:e.version,isDeleted:e.isDeleted})),selected:window.__BOARD_EDITOR.getAppState().selectedElementIds}))));throw e;}};
  const active=p=>p.evaluate(()=>window.__BOARD_EDITOR.getSceneElements().map(e=>({id:e.id,x:e.x,y:e.y,type:e.type})).sort((a,b)=>a.id.localeCompare(b.id)));
  const saved=p=>p.waitForFunction(()=>document.querySelector('#status')?.textContent==='Сохранено');
  async function draw(p,x,y){await p.getByTitle(/^Прямоугольник/).first().click();await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+95,y+70,{steps:5});await p.mouse.up();}
  const permitPath=(role,id=lesson.id)=>`${role}/board-prototype/lessons/${id}/permit`;
  try {
    const cabinet = await browser.newContext({viewport:{width:1200,height:900}});
    try {
      await cabinet.route('**/*',route => ['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
      await cabinet.addInitScript(url => { if (window === window.top) window.__TAS_ISOLATED_BOARD_RELAY = url; },room.url);
      const p = await cabinet.newPage();
      await p.goto('http://127.0.0.1:8768/cabinet/teacher.html');
      await p.locator('#loginForm [name="email"]').fill(north.email);
      await p.locator('#loginForm [name="password"]').fill(process.env.TAS_REAL_TEST_PASSWORD);
      await p.locator('#loginForm button[type="submit"]').click();
      await p.locator('#app:not([hidden])').waitFor();
      // Current cabinet opens Home after login; navigate using the real top nav.
      await p.locator('#teacherNav [data-view="overview"]').click();
      await p.locator('[data-open-class="'+north.item.id+'"]').click();
      await p.locator('.class-detail-tabs [data-class-detail-tab="schedule"]').click();
      const other = beforeLessons.find(x => x.id !== solo.id && x.individualClassId === north.item.id);
      assert.ok(other);
      for (const entry of [solo, other]) {
        await p.locator('[data-open-class-lesson="'+entry.id+'"]').click();
        const detail = p.locator('.class-lesson-detail');
        await detail.locator('h1').waitFor();
        const lessonBoard = detail.locator('[data-open-class-board="'+north.item.id+'"][data-class-kind="individual"]');
        assert.equal(await detail.locator('[data-open-class-board]').count(),1,'one board shortcut in saved lesson');
        await lessonBoard.waitFor({state:'visible'});
        assert.equal(await lessonBoard.textContent(),'Доска','shortcut targets the existing permanent class board');
        await p.locator('[data-back-class-lessons]').click();
      }
      const trigger = p.locator('.class-detail-banner [data-open-class-board="'+north.item.id+'"]');
      const back = p.getByRole('button', {name:'Назад к классу',exact:true});
      const frame = () => p.frames().find(f => f.parentFrame() === p.mainFrame());
      const open = async () => {
        await trigger.press('Enter');
        await p.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
        assert.ok(await back.evaluate(node => document.activeElement === node), 'board opens with focus on the return button');
        await p.keyboard.press('Tab');
        const collapse=p.getByRole('button',{name:'Свернуть верхнюю полосу',exact:true});
        assert.ok(await collapse.evaluate(node=>document.activeElement===node),'Tab reaches the new accessible header control');
        await p.keyboard.press('Space');
        const expand=p.getByRole('button',{name:'Развернуть верхнюю полосу',exact:true});
        assert.equal(await expand.getAttribute('aria-expanded'),'false');
        assert.ok(await expand.evaluate(node=>document.activeElement===node),'Header collapse preserves keyboard focus');
        await p.keyboard.press('Space');
        assert.equal(await collapse.getAttribute('aria-expanded'),'true');
        await p.keyboard.press('Tab');
        assert.equal(await p.evaluate(() => document.activeElement.tagName), 'IFRAME', 'Tab enters the board editor after header controls');
        return frame();
      };
      const editor = await open();
      await count(editor,0);
      const bounds = await p.locator('dialog iframe').boundingBox();
      await editor.getByTitle(/^Прямоугольник/).first().click();
      await p.mouse.move(bounds.x+300,bounds.y+220);
      await p.mouse.down();
      await p.mouse.move(bounds.x+390,bounds.y+290,{steps:5});
      await p.mouse.up();
      await count(editor,1);
      await saved(editor);
      const original = await active(editor);
      await editor.getByTitle(/^Прямоугольник/).first().click();
      await p.mouse.move(bounds.x+550,bounds.y+320);
      await p.mouse.down();
      await p.mouse.move(bounds.x+630,bounds.y+375,{steps:5});
      await p.mouse.up();
      await count(editor,2);
      await saved(editor);
      await editor.getByRole('button',{name:'Шаг назад',exact:true}).click();
      await count(editor,1);
      await saved(editor);
      await p.keyboard.press('Alt+Shift+ArrowUp');
      await p.locator('dialog iframe').waitFor({state:'detached'});
      await trigger.evaluate(node => { if (document.activeElement !== node) throw new Error('Class board trigger focus not restored'); });
      assert.deepEqual(await active(await open()),original);
      await back.click();
      const oldBoardId = randomUUID();
      const boardPath = 'teacher/board-prototype/boards/' + oldBoardId;
      await call(boardPath, north.token, {title:'Legacy lesson board',individualClassId:north.item.id,lessonId:solo.id},200,'PUT');
      await p.locator('.nav [data-view="boards"]').click();
      const cards = p.locator('[data-board-cards]');
      await cards.waitFor();
      assert.equal(await cards.getByText('Legacy lesson board',{exact:true}).count(),0);
      assert.equal(await cards.locator('[data-open-class-board]').count(),0);
      const create=p.getByRole('button',{name:'Создать доску',exact:true});
      await create.click();
      const form=p.getByRole('dialog',{name:'Создать доску',exact:true});
      assert.equal(await form.locator('input').count(),1);
      await form.getByLabel('Название доски',{exact:true}).fill('Синтетическая личная доска');
      const creation=p.waitForRequest(r=>r.method()==='PUT'&&/\/teacher\/board-prototype\/boards\/[0-9a-f-]{36}$/.test(r.url()));
      await form.getByRole('button',{name:'Создать',exact:true}).click();
      const request=await creation;
      const personalId=new URL(request.url()).pathname.split('/').at(-1);
      assert.deepEqual(request.postDataJSON(),{title:'Синтетическая личная доска',individualClassId:null,groupClassId:null,lessonId:null});
      await p.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
      await count(frame(),0);
      const persisted=(await call('teacher/board-prototype/boards',north.token)).find(row=>row.id===personalId);
      assert.ok(persisted&&persisted.individualClassId===null&&persisted.groupClassId===null&&persisted.lessonId===null);
      await p.getByRole('button',{name:'Назад к доскам',exact:true}).click();
      await p.locator('dialog iframe').waitFor({state:'detached'});
      const personalTrigger=cards.locator('[data-open-independent-board="'+personalId+'"]');
      await personalTrigger.locator('time').waitFor();
      // Closing waits for a bounded thumbnail flush and may refresh the catalogue.
      // Assert eventual focus on exactly the original card, not merely its appearance.
      await cards.locator('[data-open-independent-board="'+personalId+'"]:focus').waitFor({state:'attached',timeout:5000});
      await personalTrigger.evaluate(node=>{if(document.activeElement!==node)throw new Error('Personal board focus not restored');});
      await p.locator('[data-board-search]').fill('Нет совпадений 73891');
      await cards.getByText('Доски не найдены.',{exact:true}).waitFor();
      await p.locator('[data-board-search]').fill('Синтетическая личная доска');
      await personalTrigger.waitFor();
      await p.locator('.nav [data-view="overview"]').click();
      await p.locator('[data-open-class="'+north.item.id+'"]').click();
      await trigger.click();
      await p.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
      assert.deepEqual(await active(frame()),original,'Class detail must still open the same class board');
      await back.click();
      const pupil = await cabinet.newPage();
      await pupil.goto('http://127.0.0.1:8768/cabinet/student.html');
      await loginPupil(pupil,credentials,{api});
      const pupilBoards = pupil.locator('#studentBoardList');
      const pupilTrigger = pupilBoards.locator('[data-open-class-board="individual/'+north.item.id+'"]');
      await pupilTrigger.click();
      await pupil.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
      const pupilFrame = pupil.frames().find(f => f.parentFrame() === pupil.mainFrame());
      assert.deepEqual(await active(pupilFrame), original, 'Pupil and teacher open the same class scene');
      await pupil.getByRole('button', {name:'Назад к классу',exact:true}).click();
      assert.equal(await pupilBoards.getByText('Legacy lesson board', {exact:true}).count(), 0);
      const memberId = north.students[0].membershipId;
      await call(boardPath+'/members/'+memberId, north.token, {role:'viewer'},204,'PUT');
      await pupil.evaluate(id => { location.hash = 'board=' + id; }, oldBoardId);
      await pupil.frameLocator('dialog iframe').getByTestId('board-read-only').waitFor();
      await pupil.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
      await pupil.getByRole('button', {name:'Назад к доскам',exact:true}).click();
      assert.equal(await pupilBoards.getByText('Legacy lesson board', {exact:true}).count(), 0);
      console.log('PASS: independent board catalogue and title-only creation, class board save/reopen, focus and old pupil share link');
    } finally { await cabinet.close(); }
    const groupPermit=await call(permitPath('teacher'),north.token,{});
    const soloPermit=await call(permitPath('teacher',solo.id),north.token,{});
    const [southLesson]=await call('teacher/lessons',south.token);
    const southPermit=await call(permitPath('teacher',southLesson.id),south.token,{});
    assert.ok(groupPermit.sceneKey!==soloPermit.sceneKey,'Different lessons require distinct keys');
    assert.ok(groupPermit.sceneKey!==southPermit.sceneKey,'Different workspaces require distinct keys');
    assert.ok(!JSON.parse(Buffer.from(groupPermit.token.split('.')[0],'base64url')).sceneKey,'No scene key in room permit');
    const [teacher,a,b]=await Promise.all([page(north.token,'teacher'),page(learners[0].accessToken,'student'),page(learners[1].accessToken,'student')]);
    await Promise.all([draw(teacher,300,220),draw(a,420,300),draw(b,650,420)]);
    for(const p of [teacher,a,b]){await count(p,3);await saved(p);}
    const scope={workspace:groupPermit.workspace,board:groupPermit.board};
    const input=teacher.getByTestId('board-file');
    // Actual permitted editor: attachments must not cover the canvas by default on a phone.
    const boardSize=teacher.viewportSize();
    for(const width of [320,375,390,768,1440]) {
      await teacher.setViewportSize({width,height:844});
      if(width<=760) {
        const toggle=teacher.getByRole('button',{name:/^Вложения/});
        await toggle.waitFor();
        assert.equal(await teacher.locator('#files').isVisible(),false);
        await toggle.press('Enter');
        await teacher.locator('#files').waitFor();
        assert.equal(await toggle.getAttribute('aria-expanded'),'true');
        assert.equal(await teacher.evaluate(()=>document.activeElement?.textContent),'Закрыть вложения');
        await teacher.keyboard.press('Escape');
        await teacher.locator('#files').waitFor({state:'hidden'});
        assert.ok(await toggle.evaluate(el=>document.activeElement===el));
      } else assert.equal(await teacher.locator('#files').isVisible(),false);
      assert.ok(await teacher.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'board document overflow at '+width);
    }
    await teacher.setViewportSize(boardSize);
    await input.setInputFiles({name:'picture.png',mimeType:'image/png',buffer:png});
    for(const p of [teacher,a,b]){await count(p,4);await saved(p);}
    await input.setInputFiles({name:'Длинное название файла — самостоятельная работа по профильной математике.pdf',mimeType:'application/pdf',buffer:pdf});
    for(const p of [teacher,a,b]){await showBoardFiles(p);await p.getByRole('button',{name:'Длинное название файла — самостоятельная работа по профильной математике.pdf',exact:true}).waitFor();await saved(p);}
    const download=teacher.waitForEvent('download');await teacher.getByRole('button',{name:'Длинное название файла — самостоятельная работа по профильной математике.pdf',exact:true}).click();
    const stream=await(await download).createReadStream(),parts=[];for await(const part of stream)parts.push(part);
    assert.ok(Buffer.concat(parts).equals(pdf),'PDF bytes differ');
    for(const p of [teacher,a,b])await hideBoardFiles(p);
    await teacher.setViewportSize({width:390,height:844});
    const attachmentToggle=teacher.getByRole('button',{name:/^Вложения/});
    await attachmentToggle.click();
    await teacher.getByRole('button',{name:'Длинное название файла — самостоятельная работа по профильной математике.pdf',exact:true}).waitFor();
    assert.ok(await teacher.locator('#files').evaluate(el=>el.getBoundingClientRect().width<=innerWidth && el.scrollWidth<=el.clientWidth+1));
    // Simulate reduced visual viewport height while the virtual keyboard is open.
    await teacher.setViewportSize({width:390,height:430});
    const fileBounds=await teacher.locator('#files').boundingBox();
    assert.ok(fileBounds.y>=0 && fileBounds.y+fileBounds.height<=431);
    await teacher.keyboard.press('Escape');
    await teacher.setViewportSize(boardSize);
    // A failed file write must neither advance the scene revision nor claim saved.
    const beforeFailure=await journal.replay(scope),originalPut=journal.putFile;
    let outage=true,failures=0;journal.putFile=async(s,f)=>{if(outage){failures++;throw new Error('synthetic file-store outage');}return originalPut(s,f);};
    await input.setInputFiles({name:'retry.jpg',mimeType:'image/jpeg',buffer:jpeg});
    await count(teacher,5);
    for(let i=0;i<100&&!failures;i++)await new Promise(r=>setTimeout(r,50));
    assert.ok(failures>0,'Injected file-store failure must be reached');
    await teacher.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Не сохранено'));
    assert.equal((await active(b)).length,4);assert.deepEqual(await journal.replay(scope),beforeFailure);
    outage=false;journal.putFile=originalPut;
    for(const p of [teacher,a,b]){await count(p,5);await saved(p);}
    // Removing an image must retain its bytes for undo and previous revisions.
    await teacher.getByTitle(/^Выделение области/).first().click();await teacher.mouse.click(320,480);
    await teacher.waitForFunction(()=>{const x=window.__BOARD_EDITOR,e=x.getSceneElements().find(e=>e.type==='image'&&e.x===280);return e&&x.getAppState().selectedElementIds[e.id];});
    await teacher.keyboard.press('Backspace');for(const p of [teacher,a,b])await count(p,4);
    await teacher.getByRole('button',{name:'Шаг назад',exact:true}).click();for(const p of [teacher,a,b]){await count(p,5);await saved(p);}
    // Dedicated runner uses real 12-second API permits, no forged credentials.
    await until(()=>[teacher,a,b].every(p=>p.permits.length>=2),'Actual-session permit renewal');
    await until(()=>Date.now()>=groupPermit.expiresAt*1000,'Original permit expiry');
    await call('board-prototype/access',null,{token:groupPermit.token},404);
    for(const p of [teacher,a,b]){
      assert.ok(p.permits.length>=2);assert.ok(p.permits.at(-1).sceneKey===groupPermit.sceneKey,'Renewal changed scene key');
      assert.ok(p.permits[0].token!==p.permits.at(-1).token,'Renewal reused permit');await saved(p);
    }
    console.log('PASS: expired original API permit denied; same browsers renew actual sessions with stable keys.');

    // Commit succeeds but no success acknowledgement reaches this browser.
    const beforeLost=await journal.replay(scope),originalAppend=journal.append,attempts=[];
    journal.append=async(s,f)=>{if(s.workspace===scope.workspace&&s.board===scope.board&&f.user===teacherId)attempts.push({id:f.messageId,iv:Buffer.from(f.iv),ciphertext:Buffer.from(f.ciphertext),fileIds:f.fileIds});return originalAppend(s,f);};
    dropAcks=true;await draw(teacher,700,180);
    await until(()=>dropped>0,'Durable append with lost ack');
    await teacher.waitForFunction(()=>document.querySelector('#status')?.textContent!=='Сохранено');
    assert.equal((await journal.replay(scope)).length,beforeLost.length+1);
    dropAcks=false;
    for(const p of [teacher,a,b]){await count(p,6);await saved(p);}
    const retries=attempts.filter(x=>x.id===attempts[0].id);
    assert.ok(retries.length>=2,'Lost acknowledgement must cause retry');
    for(const attempt of retries)assert.deepEqual(attempt,retries[0],'Retry changed immutable frame bytes/ID');
    assert.equal((await journal.replay(scope)).length,beforeLost.length+new Set(attempts.map(x=>x.id)).size,'Retry duplicated durable frame');
    journal.append=originalAppend;
    console.log('PASS: lost commit acknowledgement reconnects and retries exact frame without duplicate revision.');

    // Stop actual disposable API: introspection and renewal fail. Keep editor open.
    const beforeOffline=await journal.replay(scope);
    execFileSync('docker',['stop','--time','2',container],{stdio:'pipe'});apiStopped=true;
    await teacher.waitForFunction(()=>document.querySelector('#status')?.textContent!=='Сохранено');
    await input.setInputFiles({name:'offline.png',mimeType:'image/png',buffer:png});await count(teacher,7);
    await until(()=>Date.now()>Math.max(...teacher.permits.map(p=>p.expiresAt))*1000,'Permit expires while API offline');
    assert.deepEqual(await journal.replay(scope),beforeOffline);assert.equal((await active(b)).length,6);
    assert.notEqual(await teacher.locator('#status').textContent(),'Сохранено');
    execFileSync('docker',['start',container],{stdio:'pipe'});apiStopped=false;await apiReady();
    for(const p of [teacher,a,b]){await count(p,7);await saved(p);}
    console.log('PASS: actual API stop/expired permits, pending PNG/scene retained, restart and automatic recovery without page reload.');
    // Preserve a deletion tombstone in the checkpoint, not only visible objects.
    await teacher.getByTitle(/^Выделение области/).first().click();
    await teacher.mouse.move(280,200);await teacher.mouse.down();await teacher.mouse.move(410,310,{steps:5});await teacher.mouse.up();
    await teacher.waitForFunction(()=>{const a=window.__BOARD_EDITOR,e=a.getSceneElements().find(e=>e.x===300&&e.y===220);return e&&a.getAppState().selectedElementIds[e.id]&&Object.values(a.getAppState().selectedElementIds).filter(Boolean).length===1;});
    await teacher.keyboard.press('Backspace');for(const p of [teacher,a,b]){await count(p,6);await saved(p);}
    const expectedDeleted=await teacher.evaluate(()=>window.__BOARD_EDITOR.getSceneElementsIncludingDeleted().filter(e=>e.isDeleted).map(e=>({id:e.id,version:e.version})));
    assert.ok(expectedDeleted.length>0);
    // A pupil appends after the teacher captured its checkpoint base. The stale
    // attempt must not prune anything; the client catches up and retries a new base.
    const compactedSample=(await journal.replay(scope))[0];
    const originalCheckpoint=journal.checkpoint;let releaseCheckpoint,attempted=0,stale=0;
    journal.checkpoint=async(s,p)=>{if(++attempted===1)await new Promise(r=>releaseCheckpoint=r);const r=await originalCheckpoint(s,p);if(!r.accepted)stale++;return r;};
    dropCheckpointAck=true;await showBoardFiles(teacher);await teacher.getByTestId('board-checkpoint').click();
    await until(()=>!!releaseCheckpoint,'Checkpoint arrival');
    try{await draw(b,800,600);await count(b,7);await saved(b);}finally{releaseCheckpoint();}
    await teacher.getByTestId('checkpoint-status').filter({hasText:/Контрольная точка: [0-9]+/}).waitFor({timeout:20000});
    for(const p of [teacher,a,b]){await count(p,7);await saved(p);}
    assert.ok(stale>0,'Concurrent append must reject old checkpoint base');assert.equal(checkpointAckLost,1);
    journal.checkpoint=originalCheckpoint;
    const checkpointView=await journal.read(scope);assert.ok(checkpointView.checkpoint);assert.equal(checkpointView.frames.length,0);
    const checkpointBase=checkpointView.checkpoint.seq;
    await draw(teacher,650,600);for(const p of [teacher,a,b]){await count(p,8);await saved(p);}
    assert.ok((await journal.read(scope)).frames.length>0,'Post-checkpoint tail must be exercised');
    console.log('PASS: teacher checkpoint retains tombstone/images/PDF, stale concurrent base rejected, lost checkpoint ack retried, tail continues.');

    // Actual pg_dump/pg_restore into another freshly created loopback test DB.
    // API metadata remains in its original isolated DB; only board storage is restored.
    dbContainer=execFileSync('docker',['ps','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service=db','--format','{{.ID}}'],{encoding:'utf8'}).trim();assert.match(dbContainer,/^[a-f0-9]{12,64}$/);
    const dbUrl=new URL(connection),dbUser=decodeURIComponent(dbUrl.username),sourceDatabase=dbUrl.pathname.slice(1);
    assert.match(dbUser,/^[a-zA-Z0-9_]+$/);assert.match(sourceDatabase,/^tas_board_test[a-z0-9_]*$/);
    restoreDatabase='tas_board_test_restore_'+randomUUID().replaceAll('-','');dbUrl.pathname='/'+restoreDatabase;
    const restoreConnection=dbUrl.toString();assertTestDatabase(restoreConnection);
    const backup=execFileSync('docker',['exec',dbContainer,'pg_dump','-U',dbUser,'-d',sourceDatabase,'--format=custom','--no-owner','--no-acl','--table=public.board_*'],{maxBuffer:67108864});
    recoveryDir=await mkdtemp(join(tmpdir(),'tas-board-recovery-'));await writeFile(join(recoveryDir,'board.dump'),backup,{mode:0o600,flag:'wx'});
    execFileSync('docker',['exec',dbContainer,'createdb','-U',dbUser,restoreDatabase],{stdio:'pipe'});
    assert.throws(()=>execFileSync('docker',['exec','-i',dbContainer,'pg_restore','-U',dbUser,'-d',restoreDatabase,'--exit-on-error','--no-owner','--no-acl'],{input:backup.subarray(0,64),stdio:'pipe'}),'Truncated backup must fail');
    execFileSync('docker',['exec',dbContainer,'dropdb','-U',dbUser,restoreDatabase],{stdio:'pipe'});execFileSync('docker',['exec',dbContainer,'createdb','-U',dbUser,restoreDatabase],{stdio:'pipe'});
    execFileSync('docker',['exec','-i',dbContainer,'pg_restore','-U',dbUser,'-d',restoreDatabase,'--exit-on-error','--no-owner','--no-acl'],{input:backup,stdio:'pipe'});
    const restoredJournal=await openPostgresJournal(restoreConnection);try{
      assert.deepEqual(await restoredJournal.read(scope),await journal.read(scope));
      const retry=await restoredJournal.append(scope,{user:compactedSample.user,messageId:compactedSample.messageId,iv:Buffer.from(compactedSample.iv,'base64'),ciphertext:Buffer.from(compactedSample.ciphertext,'base64'),fileIds:compactedSample.fileIds});
      assert.equal(retry.seq,compactedSample.seq,'Backup lost compacted retry receipt');assert.deepEqual(await restoredJournal.read(scope),await journal.read(scope));
    }finally{await restoredJournal.close();}
    const expected=await active(teacher);assert.deepEqual(await active(a),expected);assert.deepEqual(await active(b),expected);
    const expectedFiles={imageHashes:[createHash('sha256').update(png).digest('hex'),createHash('sha256').update(jpeg).digest('hex'),createHash('sha256').update(png).digest('hex')],pdfHash:createHash('sha256').update(pdf).digest('hex'),pdfName:'Длинное название файла — самостоятельная работа по профильной математике.pdf'};

    await page(south.token,'teacher',lesson.id,false);
    await page(learners[1].accessToken,'student',solo.id,false);
    const oldStudent=await call(permitPath('student'),learners[0].accessToken,{});
    await call('teacher/students/'+north.students[0].membershipId+'/archive',north.token,{});
    await call('board-prototype/access',null,{token:oldStudent.token},404);
    await a.waitForFunction(()=>document.querySelector('#status')?.textContent!=='Сохранено');
    await showBoardFiles(a);await a.getByRole('button',{name:'Длинное название файла — самостоятельная работа по профильной математике.pdf',exact:true}).click();await a.getByRole('alert').filter({hasText:'Нет доступа к файлу'}).waitFor();
    const prior=await journal.replay(scope);
    // The local UI must reach the actual read-only editor state before a
    // pointer action. A pre-transition edit may be optimistic but must never
    // survive definitive access denial or enter the durable journal.
    const readOnly=a.getByTestId('board-read-only');
    await a.waitForFunction(()=>window.__BOARD_EDITOR?.getAppState().viewModeEnabled===true);
    await readOnly.waitFor({state:'attached'});
    await until(async()=>JSON.stringify(await active(a))===JSON.stringify(expected),'Revoked canvas returns to last confirmed projection');
    await a.mouse.move(800,500);await a.mouse.down();await a.mouse.move(895,570,{steps:5});await a.mouse.up();
    assert.deepEqual(await active(a),expected,'Read-only canvas must not change');
    // A fresh authorized read establishes a barrier after the attempted unauthorized edit.
    const proof=await page(learners[1].accessToken,'student');await count(proof,expected.length);assert.deepEqual(await active(proof),expected);
    assert.deepEqual(await journal.replay(scope),prior);
    const oldTeacher=await call(permitPath('teacher'),north.token,{});
    await call('teacher-sessions/logout',north.token,{},204);
    await call('board-prototype/access',null,{token:oldTeacher.token},404);
    await teacher.waitForFunction(()=>document.querySelector('#status')?.textContent!=='Сохранено');
    await call(permitPath('teacher'),north.token,{},403);
    assert.deepEqual(errors,[]);
    await stop();
    // Existing disposable compose project only, never a production container name.
    execFileSync('docker',['restart',container],{stdio:'pipe'});
    let ready=false;for(let i=0;i<45;i++){try{if((await fetch(api+'/health/ready',{signal:AbortSignal.timeout(2000)})).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,1000));}assert.ok(ready);
    await call('board-prototype/access',null,{token:oldTeacher.token},404);
    const fixture=join(recoveryDir,'fixture.json');
    await writeFile(fixture,JSON.stringify({api,lessonId:lesson.id,activeLogin:second.credentials,archivedLogin:credentials,expected,expectedDeleted,checkpointBase,files:expectedFiles}),{mode:0o600,flag:'wx'});
    const result=execFileSync(process.execPath,[new URL('./api-browser-recovery.mjs',import.meta.url).pathname,fixture],{encoding:'utf8',timeout:60000,env:{...process.env,BOARD_TEST_DATABASE_URL:restoreConnection}});
    assert.ok(result.includes('PASS: fresh harness process'),'Recovery worker did not finish');
    console.log(result.trim());
    console.log('PASS: real .NET sessions, authorized scope-separated scene keys, connected revocation, API restart and durable PNG/PDF, file outage/no false save, image undo and full harness-process/browser/room/pool recovery. Checkpoint + tail restored from real pg_dump in a separate test DB after interrupted restore. No production data.');
  }finally{if(apiStopped)execFileSync('docker',['start',container],{stdio:'pipe'});await stop();if(restoreDatabase&&dbContainer){const user=decodeURIComponent(new URL(connection).username);execFileSync('docker',['exec',dbContainer,'dropdb','--if-exists','-U',user,restoreDatabase],{stdio:'pipe'});}if(recoveryDir)await rm(recoveryDir,{recursive:true,force:true});process.chdir(cwd);}
}
