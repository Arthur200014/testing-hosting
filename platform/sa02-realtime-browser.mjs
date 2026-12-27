import {registerPupil,loginPupil} from './test-fixtures/student-password.mjs';
// Real hosted cabinet + Excalidraw + SignalR + PostgreSQL.
// Dedicated restricted fixture: no production endpoints or mocked API responses.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
const pg=createRequire(new URL('./board-prototype/package.json',import.meta.url))('pg');
import {chromium} from 'playwright';
import {openSignalRCompatibilityFixture} from './board-prototype/postgres.mjs';
import {editorSnapshot} from './board-prototype/browser-probes.mjs';
import {png} from './board-prototype/file-fixtures.mjs';

export async function runRestrictedRealtime({api,accounts,group,beforeLessons,call,password,output}){
  assert.equal(process.env.TAS_RESTRICTED_REALTIME_ONLY,'1');
  assert.equal(process.env.TAS_SIGNALR_HOSTED_TEST_ONLY,'1');
  assert.equal(api,'http://127.0.0.1:18081');
  assert.equal(process.env.POSTGRES_DB,'platform_tests');
  assert.equal(process.env.POSTGRES_USER,'platform_tests');
  assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
  const db=execFileSync('docker',['ps','--filter','label=com.docker.compose.project='+process.env.TAS_REAL_COMPOSE_PROJECT,'--filter','label=com.docker.compose.service=db','--format','{{.ID}}'],{encoding:'utf8'}).trim();
  assert.match(db,/^[a-f0-9]{12,64}$/);
  const sql=input=>execFileSync('docker',['exec','-i',db,'psql','-U','platform_tests','-d','platform_tests','-v','ON_ERROR_STOP=1','-At'],{input,encoding:'utf8',stdio:['pipe','pipe','pipe']});
  const journal=await openSignalRCompatibilityFixture(process.env.BOARD_TEST_DATABASE_URL);await journal.close();
  sql('ALTER SCHEMA tas_board_rt02_test RENAME TO tas_board_pilot; DROP TABLE tas_board_pilot.writer_fence;');
  sql(await readFile(new URL('./deploy/signalr-writer-fence.sql',import.meta.url),'utf8'));
  sql("UPDATE tas_board_pilot.writer_fence SET mode='paused'; UPDATE tas_board_pilot.writer_fence SET mode='signalr';");
  const north=accounts.north,south=accounts.south;
  const cabinet=api+'/board-pilot/cabinet/',boardBase=api+'/board-pilot/api/v1/';
  const grants='teacher/workspace-access/class-assignments';
  const assigned=north.item.id,lesson=beforeLessons.find(l=>l.individualClassId===assigned).id;
  const pupil=north.students[0],other=north.students[1];
  async function boardCall(path,token,body,expected=200,method=body?'POST':'GET'){
    const response=await fetch(boardBase+path,{method,headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
    assert.equal(response.status,expected,method+' '+path);const value=await response.text();return value?JSON.parse(value):null;
  }
  const browser=await chromium.launch({headless:true});
  const errors=[],sockets=[],nativeDialogs=[];
  async function decideWrite(page,approve){
    const pane=page.locator('#tasWriteDialog[open]');
    await pane.waitFor();
    await pane.locator(approve?'[data-tas-write-apply]':'[data-tas-write-cancel]').click();
    await pane.waitFor({state:'hidden'});
  }
  async function newPage(){
    const c=await browser.newContext({viewport:{width:1348,height:926},locale:'ru-RU'});
    // Only the checked-out, real lesson assets are served locally under the
    // normal child origin. All API and WebSocket traffic goes to the live test API.
    await c.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(u.origin===api)return route.continue();
      if(u.origin==='https://arthur200014.github.io'&&u.pathname==='/testing-hosting/EGA/17/picture.html')return route.fulfill({contentType:'text/html',body:await readFile(new URL('../EGA/17/picture.html',import.meta.url),'utf8')});
      if(u.origin==='https://arthur200014.github.io'&&u.pathname==='/testing-hosting/EGA/17/picture-consequences.js')return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(new URL('../EGA/17/picture-consequences.js',import.meta.url),'utf8')});
      if(u.origin==='https://arthur200014.github.io'&&/^\/testing-hosting\/shared\/interactive\/v1\/[a-z0-9-]+\.(js|mjs)$/.test(u.pathname)){
        return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(new URL('../shared/interactive/v1/'+u.pathname.split('/').pop(),import.meta.url),'utf8')});
      }
      return route.abort();
    });
    const p=await c.newPage();p.on('dialog',async d=>{nativeDialogs.push(d.type());await d.dismiss();});p.on('pageerror',e=>errors.push(e.message));p.on('websocket',ws=>sockets.push(new URL(ws.url()).pathname));
    return {c,p};
  }
  async function teacherLogin(x,email){
    await x.p.goto(cabinet+'teacher.html');
    await x.p.locator('#loginForm [name="email"]').fill(email);
    await x.p.locator('#loginForm [name="password"]').fill(password);
    async function submit(){
      const pending=x.p.waitForResponse(r=>r.url()===api+'/api/v1/teacher-sessions'&&r.request().method()==='POST');
      await x.p.locator('#loginForm button[type="submit"]').click();return pending;
    }
    let response=await submit();
    if((await response.json()).workspaces){await x.p.locator('#workspaceChoice select').selectOption(north.workspace);response=await submit();}
    assert.equal(response.status(),200);
    await x.p.locator('#app:not([hidden])').waitFor();
    await x.p.locator('#content .reference-home').waitFor();
    return (await response.json()).accessToken;
  }
  async function studentLogin(x,member){
    const personal=member===pupil;
    const {credentials}=await registerPupil(call,north.token,personal?assigned:group.id,personal?undefined:member.membershipId);
    x.credentials=credentials;
    await x.p.goto(cabinet+'student.html');
    const session=await loginPupil(x.p,credentials,{api});
    await x.p.locator('#dashboard:not([hidden])').waitFor();
    return session.accessToken;
  }
  async function openClassBoard(x,selector){
    await x.p.locator(selector).click();
    const frame=x.p.frameLocator('dialog[aria-label="Доска класса"] iframe');
    await frame.locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached',timeout:45000});
    return x.p.frames().find(f=>f.url()===api+'/board-pilot/board/');
  }
  async function closeBoard(x){
    await x.p.locator('dialog[aria-label="Доска класса"] header [data-board-back]').click();
    await x.p.locator('dialog[aria-label="Доска класса"]').waitFor({state:'detached'});
  }
  async function draw(x,frame,offset){
    await frame.getByTitle(/^Прямоугольник/).first().click();
    const b=await x.p.locator('dialog[aria-label="Доска класса"] iframe').boundingBox();
    await x.p.mouse.move(b.x+300+offset,b.y+220);await x.p.mouse.down();
    await x.p.mouse.move(b.x+395+offset,b.y+285,{steps:5});await x.p.mouse.up();
  }
  async function converge(frames,count){
    for(const f of frames)await f.waitForFunction(n=>window.__BOARD_EDITOR?.getSceneElements().length===n,count);
    let prior;
    for(let i=0;i<100;i++){
      const rows=await Promise.all(frames.map(f=>f.evaluate(editorSnapshot)));
      if(rows.every(s=>s.status==='Сохранено'&&s.hash&&s.hash===rows[0].hash)){
        if(prior===rows[0].hash)return rows[0];prior=rows[0].hash;
      }
      await new Promise(r=>setTimeout(r,200));
    }
    throw Error('Real hosted editor failed to converge');
  }
  async function grant(kind,id,member){
    const requestId=randomUUID();await call(grants,north.token,{requestId,teacherMembershipId:member,classKind:kind,classId:id},201);return requestId;
  }
  async function revoke(id){await call(grants+'/'+id+'/revoke',north.token,{},204);}
  async function openTeacherClass(p,id){
    await p.locator('.nav [data-view="overview"]').click();
    const back=p.locator('[data-back-classes]');if(await back.isVisible())await back.click();
    await p.locator('[data-open-class="'+id+'"]').click();
  }
  let t,a,b,o,parent;
  try{
    t=await newPage();const teacher=await teacherLogin(t,south.email);
    const identity=await call('teacher/me',teacher);
    assert.equal(identity.restrictedPilot,true);assert.equal(identity.workspaceId,process.env.TAS_RESTRICTED_WORKSPACE_ID);assert.equal(identity.workspaceRole,'teacher');
    const boardPath='teacher/board-prototype/';
    const pupilBoardPath='student/board-prototype/';
    await t.p.locator('.nav [data-view="boards"]').click();
    await t.p.locator('[data-board-cards]').waitFor();
    assert.equal(await t.p.locator('[data-open-class-board]').count(),0);
    await boardCall(boardPath+'classes/individual/'+assigned+'/permit',teacher,{},404);
    const classGrant=await grant('individual',assigned,identity.membershipId);
    await t.p.locator('#refresh').click();
    assert.equal(await t.p.locator('[data-board-cards] [data-open-class-board]').count(),0);
    await openTeacherClass(t.p,assigned);
    await t.p.locator('.class-detail-banner [data-open-class-board="'+assigned+'"]').waitFor();
    assert.equal(await t.p.locator('.class-detail-banner [data-open-class-board]').count(),1);
    await boardCall(boardPath+'classes/group/'+group.id+'/permit',teacher,{},404);
    await boardCall(boardPath+'lessons/'+lesson+'/permit',teacher,{},200);
    await boardCall(boardPath+'classes/individual/'+south.item.id+'/permit',teacher,{},404);
    a=await newPage();const pupilToken=await studentLogin(a,pupil);
    b=await newPage();const otherToken=await studentLogin(b,other);
    await a.p.locator('[data-open-class-board="individual/'+assigned+'"]').waitFor();
    await b.p.locator('[data-open-class-board="group/'+group.id+'"]').waitFor();
    assert.equal(await b.p.locator('[data-open-class-board="individual/'+assigned+'"]').count(),0);
    await boardCall(pupilBoardPath+'classes/individual/'+assigned+'/permit',otherToken,{},404);
    const tf=await openClassBoard(t,'[data-open-class-board="'+assigned+'"]');
    const af=await openClassBoard(a,'[data-open-class-board="individual/'+assigned+'"]');
    await draw(t,tf,0);await converge([tf,af],1);
    await draw(a,af,130);const saved=await converge([tf,af],2);
    await closeBoard(a);
    const reopened=await openClassBoard(a,'[data-open-class-board="individual/'+assigned+'"]');
    assert.deepEqual(await converge([tf,reopened],2),saved);
    await t.p.screenshot({path:output+'/01-two-editors.png'});
    console.log('PASS: actual restricted class-detail board, exact class permits, two editor convergence and persisted replay');
    // Independent board metadata/share scope is checked in the real hosted API.
    const personal=randomUUID(),linked=randomUUID(),folder=randomUUID();
    await boardCall(boardPath+'boards/'+personal,teacher,{title:'SA02 personal board'},200,'PUT');
    await boardCall(boardPath+'boards/'+linked,teacher,{title:'SA02 linked board',individualClassId:assigned,lessonId:lesson},200,'PUT');
    await boardCall(boardPath+'boards/folders/'+folder,teacher,{title:'SA02 folder'},200,'PUT');
    assert.ok((await boardCall(boardPath+'boards/folders',teacher)).some(x=>x.id===folder&&x.title==='SA02 folder'));
    await boardCall(boardPath+'boards/'+linked+'/folder',teacher,{folderId:folder},204,'PUT');
    await boardCall(boardPath+'boards/'+linked+'/favorite',teacher,{isFavorite:true},204,'PUT');
    const linkedMetadata=(await boardCall(boardPath+'boards',teacher)).find(x=>x.id===linked);
    assert.equal(linkedMetadata?.folderId,folder);
    assert.equal(linkedMetadata?.isFavorite,true);
    await boardCall(boardPath+'boards/'+linked,teacher,{title:'Invalid detachment'},404,'PUT');
    await boardCall(boardPath+'boards/'+linked+'/members/'+other.membershipId,teacher,{role:'viewer'},404,'PUT');
    await boardCall(boardPath+'boards/'+linked+'/members/'+pupil.membershipId,teacher,{role:'viewer'},204,'PUT');
    assert.ok((await boardCall(pupilBoardPath+'boards',pupilToken)).some(x=>x.id===linked));
    await revoke(classGrant);
    await boardCall(boardPath+'classes/individual/'+assigned+'/permit',teacher,{},404);
    await tf.locator('#status').filter({hasText:/ACCESS_DENIED|Доступ к занятию отозван|Нет доступа к занятию/}).waitFor({state:'attached',timeout:30000});
    await closeBoard(t);
    await t.p.locator('#refresh').click();
    await t.p.locator('[data-open-class-board="'+assigned+'"]').waitFor({state:'detached'});
    assert.deepEqual((await boardCall(boardPath+'boards',teacher)).map(x=>x.id),[personal]);
    await t.p.locator('.nav [data-view="boards"]').click();
    await t.p.locator('[data-board-cards]').waitFor();
    // Metadata was seeded externally after the first view read. Explicitly
    // refresh the boards view instead of relying on its 30s scoped cache.
    const freshBoards=t.p.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/board-prototype/boards')&&new URL(r.url()).searchParams.get('personal')==='true');
    await t.p.locator('#refresh').click();
    const boardResponse=await freshBoards;
    assert.equal(boardResponse.status(),200);
    assert.deepEqual((await boardResponse.json()).map(x=>x.id),[personal]);
    await t.p.locator('[data-board-cards] [data-open-independent-board="'+personal+'"]').waitFor();
    assert.equal(await t.p.locator('[data-board-cards] button[data-open-class-board],[data-board-cards] [data-open-independent-board="'+linked+'"]').count(),0);
    await boardCall(pupilBoardPath+'boards/'+linked+'/permit',pupilToken,{},404);
    await draw(a,reopened,260);await converge([reopened],3);
    await closeBoard(a);
    console.log('PASS: active restricted board loses access after revoke, pupil class board persists, linked independent board/share removed; personal board retained (metadata API)');
    const classGrant2=await grant('individual',assigned,identity.membershipId);
    const groupGrant=await grant('group',group.id,identity.membershipId);
    // Refresh the class view after the external regrant, not the boards cache.
    await t.p.locator('.nav [data-view="overview"]').click();
    const backAfterGrant=t.p.locator('[data-back-classes]');
    if(await backAfterGrant.isVisible())await backAfterGrant.click();
    await t.p.locator('#refresh').click();
    await t.p.locator('[data-open-class="'+assigned+'"]').click();
    await t.p.locator('.class-detail-tabs [data-class-detail-tab="information"]').click();
    assert.equal(await t.p.locator('[data-class-representatives],[data-edit-class],[data-archive-class]').count(),0);
    await call('teacher/class-representatives/individual/'+assigned,teacher,undefined,403);
    await call('teacher/class-announcements/individual/'+south.item.id,teacher,undefined,404);
    await t.p.locator('[data-class-announcements]').click();
    const announcements=t.p.locator('#classAnnouncementsDialog');
    await announcements.getByText('Объявлений пока нет.',{exact:true}).waitFor();
    await announcements.getByLabel('Заголовок').fill('SA02 assigned announcement');
    await announcements.getByLabel('Текст').fill('Synthetic class notice');
    await announcements.getByRole('button',{name:'Опубликовать'}).click();
    await announcements.getByText('Объявление опубликовано.',{exact:true}).waitFor();
    await a.p.locator('#refreshStudent').click();
    await a.p.locator('#studentAnnouncements summary').click();
    await a.p.getByText('Synthetic class notice',{exact:true}).waitFor();
    assert.deepEqual(await call('class-announcements',otherToken),[]);
    const withdraw=announcements.getByRole('button',{name:'Снять с публикации'});
    await withdraw.click();await decideWrite(t.p,false);
    assert.ok((await call('class-announcements',pupilToken)).some(row=>row.title==='SA02 assigned announcement'),'declining keeps the published notice');
    await withdraw.click();await decideWrite(t.p,true);
    await announcements.getByText('Объявление снято с публикации.',{exact:true}).waitFor();
    await announcements.getByRole('button',{name:'Закрыть',exact:true}).click();
    await a.p.locator('#refreshStudent').click();
    await a.p.getByText('Synthetic class notice',{exact:true}).waitFor({state:'detached'});
    console.log('PASS: scoped announcements publish to exact pupil and withdraw; representative administration remains owner-only');
    await t.p.locator('.nav [data-view="library"]').click();
    await t.p.locator('[data-library-section="interactives"]').click();
    const library=t.p.locator('[data-interactive-library]');
    await library.locator('select[data-int-focus="class"]').selectOption('group/'+group.id);
    await library.locator('select[data-int-focus="material"]').selectOption('ege-task17-geometry-freehand-v2');
    await library.locator('select[data-int-focus="mode"]').selectOption('teacher-led');
    const intSave=t.p.waitForResponse(r=>r.url()===api+'/api/v1/teacher/interactive-lessons/sessions'&&r.request().method()==='POST');
    await library.getByRole('button',{name:'Создать назначение'}).click();
    const intResponse=await intSave;assert.equal(intResponse.status(),200);const session=await intResponse.json();
    await library.getByRole('status').filter({hasText:'Назначение сохранено.'}).waitFor();
    await a.p.locator('#refreshStudent').click();
    await a.p.locator('#studentInteractives select[data-int-focus="class"]').selectOption('group/'+group.id);
    await library.getByRole('button',{name:'Открыть урок'}).click();
    await a.p.locator('#studentInteractives').getByRole('button',{name:'Открыть урок'}).click();
    const ti=t.p.frameLocator('dialog iframe'),ai=a.p.frameLocator('dialog iframe');
    await ti.locator('[data-tas-status]').filter({hasText:/TAS · Сохранено/}).waitFor({timeout:45000});
    await ai.locator('[data-tas-status]').filter({hasText:/TAS · Сохранено/}).waitFor({timeout:45000});
    await ti.locator('#next').click();
    await ai.locator('.slide.active[data-block="2"]').waitFor();
    await ti.locator('[data-tas-status]').filter({hasText:/TAS · Сохранено/}).waitFor();
    const teacherDialog=t.p.getByRole('dialog',{name:'Интерактивный урок'});
    const studentDialog=a.p.getByRole('dialog',{name:'Интерактивный урок'});
    assert.equal(await teacherDialog.isVisible(),true);
    assert.equal(await studentDialog.isVisible(),true);
    await revoke(groupGrant);
    await call('teacher/interactive-lessons/sessions/'+session.id,teacher,undefined,404);
    // Polling revalidates the existing SignalR connection. The production broker
    // intentionally removes the iframe and dialog on blocked; its transient
    // status and disabled child cannot be clicked reliably after revocation.
    await teacherDialog.waitFor({state:'detached',timeout:30000});
    assert.equal(await studentDialog.isVisible(),true);
    await ai.locator('.slide.active[data-block="2"]').waitFor();
    await call('student/interactive-lessons/sessions/'+session.id,pupilToken);
    await a.p.getByRole('button',{name:'Закрыть урок'}).click();
    console.log('PASS: real planimetry assignment in cabinet, synchronized teacher-led slide and active SignalR revoke');
    // The owner retains the separate invitation/revocation lifecycle.
    o=await newPage();const ownerToken=await teacherLogin(o,north.email);
    await openTeacherClass(o.p,assigned);
    await o.p.locator('.class-detail-tabs [data-class-detail-tab="information"]').click();
    await o.p.locator('[data-class-representatives]').click();
    const reps=o.p.locator('#classRepresentativesDialog');
    await reps.getByText('Приглашений пока нет.',{exact:true}).waitFor();
    await reps.locator('#representativePupilSelect').selectOption(pupil.membershipId);
    await reps.getByLabel('Имя представителя').fill('SA02 synthetic representative');
    await reps.getByRole('button',{name:'Создать ссылку'}).click();
    await reps.getByText('Ссылка создана.',{exact:true}).waitFor();
    const representativeUrl=await reps.locator('#representativeLinkValue').inputValue();
    assert.equal(new URL(representativeUrl).origin,api);
    const invitation=(await call('teacher/class-representatives/individual/'+assigned,ownerToken))[0];
    assert.equal(invitation.membershipId,pupil.membershipId);
    await reps.getByRole('button',{name:'Закрыть',exact:true}).click();
    parent=await newPage();await parent.p.goto(representativeUrl);
    await parent.p.getByRole('button',{name:'Открыть доступ'}).click();
    const parentCabinet=parent.p.locator('#representativeCabinet');
    await parentCabinet.getByText('Тест north ученик 1',{exact:true}).waitFor();
    assert.equal(await parentCabinet.getByText('Тест north ученик 2',{exact:true}).count(),0);
    assert.equal(await parent.p.locator('#dashboard').isVisible(),false);
    assert.equal(new URL(parent.p.url()).hash,'');
    await parent.p.reload();
    await parentCabinet.getByText('Тест north ученик 1',{exact:true}).waitFor();
    await revoke(classGrant2);
    await parent.p.locator('#refreshRepresentative').click();
    await parentCabinet.getByText('Тест north ученик 1',{exact:true}).waitFor();
    await o.p.locator('[data-class-representatives]').click();
    await reps.getByText('Доступ открыт',{exact:false}).waitFor();
    const revokeRepresentative=reps.locator('[data-revoke-representative="'+invitation.id+'"]');
    await revokeRepresentative.click();await decideWrite(o.p,false);
    assert.equal((await call('teacher/class-representatives/individual/'+assigned,ownerToken)).find(row=>row.id===invitation.id).status,'active','declining keeps the representative access');
    await revokeRepresentative.click();await decideWrite(o.p,true);
    await reps.getByText('Доступ закрыт.',{exact:true}).waitFor();
    await parent.p.locator('#refreshRepresentative').click();
    await parent.p.getByText('Доступ закрыт или срок истёк.',{exact:true}).waitFor();
    assert.equal(await parentCabinet.isVisible(),false);
    await parent.p.screenshot({path:output+'/02-representative-revoked.png'});
    assert.ok(sockets.includes('/board-pilot/hubs/board'));
    assert.ok(sockets.includes('/hubs/interactives'));
    assert.ok(sockets.every(x=>!x.includes('socket.io')));
    assert.deepEqual(errors,[]);
    assert.deepEqual(nativeDialogs,[],'no browser dialogs in scoped announcement and representative workflows');
    console.log('PASS: owner representative invitation, exact pupil history, reload, independence from teacher class grant and explicit revoke');
    // Boundary 7: real hub and PostgreSQL lock observation, not timing guesses.
    const connection=process.env.BOARD_TEST_DATABASE_URL;
    const url=new URL(connection);
    assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'15439');
    assert.equal(url.username,'platform_tests');assert.equal(url.pathname,'/platform_tests');
    const permitPath=boardPath+'classes/individual/'+assigned+'/permit';
    const locker=new pg.Client({connectionString:connection});
    const observer=new pg.Client({connectionString:connection});
    const until=async(check,label)=>{
      const deadline=Date.now()+10000;
      while(true){const result=await check();if(result)return result;
        assert.ok(Date.now()<deadline,label);await new Promise(r=>setTimeout(r,80));}
    };
    const pending=new Set();
    function track(p){
      const outcome=p.then(value=>({value}),error=>({error}));pending.add(outcome);
      void outcome.then(()=>pending.delete(outcome));return outcome;
    }
    const unwrap=async p=>{const outcome=await p;if(outcome.error)throw outcome.error;return outcome.value;};
    function invokeHub(path,joinArgs,target,payload){
      return track(t.p.evaluate(async ({path,joinArgs,target,payload})=>{
        const socket=new WebSocket(location.origin.replace(/^http/,'ws')+path);
        const sep=String.fromCharCode(30);
        return new Promise((resolve,reject)=>{
          let phase=0,buffer='',done=false;
          const timeout=setTimeout(()=>finish(null,new Error('Race hub deadline')),25000);
          function finish(value,error){if(done)return;done=true;clearTimeout(timeout);socket.close();error?reject(error):resolve(value);}
          const send=value=>socket.send(JSON.stringify(value)+sep);
          socket.onopen=()=>send({protocol:'json',version:1});
          socket.onerror=()=>finish(null,new Error('Race hub connection failed'));
          socket.onclose=()=>finish(null,new Error('Race hub closed'));
          socket.onmessage=event=>{
            buffer+=event.data;
            let index;
            while((index=buffer.indexOf(sep))>=0){
              const data=JSON.parse(buffer.slice(0,index));buffer=buffer.slice(index+1);
              if(data.type===6)continue;
              if(phase===0){
                if(data.error)return finish(null,new Error(data.error));
                phase=1;send({type:1,invocationId:'1',target:'Join',arguments:joinArgs});
              }else if(data.type===3&&data.invocationId==='1'){
                if(data.error)return finish(null,new Error(data.error));
                phase=2;send({type:1,invocationId:'2',target,arguments:[payload]});
              }else if(data.type===3&&data.invocationId==='2')return finish(data);
            }
          };
        });
      },{path,joinArgs,target,payload}));
    }
    const invoke=(permit,target,payload)=>invokeHub('/board-pilot/hubs/board',[permit.token],target,payload);
    async function blockedBy(pid,queryPattern){
      return until(async()=>{
        const result=await observer.query("SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND query LIKE $2 AND $1::integer=ANY(pg_blocking_pids(pid))",[pid,queryPattern]);
        assert.ok(result.rowCount<=1,'Ambiguous writer blocker');
        return result.rows[0]?.pid;
      },'Expected PostgreSQL blocker not observed: '+queryPattern);
    }
    const snapshot=async(ids,messageId)=>{
      const result=await observer.query(`
        SELECT h.revision,h.bytes::text AS bytes,
          (SELECT count(*)::int FROM tas_board_pilot.board_frames f WHERE f.workspace=h.workspace AND f.board=h.board AND f.message_id=$3) AS frames,
          (SELECT count(*)::int FROM tas_board_pilot.board_receipts r WHERE r.workspace=h.workspace AND r.board=h.board AND r.message_id=$3) AS receipts,
          (SELECT count(*)::int FROM tas_board_pilot.board_files f WHERE f.workspace=h.workspace AND f.board=h.board AND f.id=$3) AS files,
          (SELECT base FROM tas_board_pilot.board_checkpoints c WHERE c.workspace=h.workspace AND c.board=h.board) AS checkpoint
        FROM tas_board_pilot.board_heads h WHERE workspace=$1 AND board=$2`,[...ids,messageId]);
      assert.equal(result.rowCount,1);return result.rows[0];
    };
    const framePayload=id=>({messageId:id,ciphertext:Buffer.from('synthetic disposable frame').toString('base64'),iv:Buffer.alloc(12).toString('base64'),fileIds:[]});
    try{
      await locker.connect();await observer.connect();
      const lockerPid=(await locker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      // Interactive teacher-led stream, before the teacher logout case.
      // Same real session used by the earlier synchronized browser lesson.
      const interactiveGrant=await grant('group',group.id,identity.membershipId);
      const streamIds=[identity.workspaceId,session.id,'shared'];
      const operationId=randomUUID();
      async function interactiveSnapshot(id=operationId,scope=streamIds){
        const q=await observer.query(`
          SELECT s.revision,s.bytes,s.archived_through,
            (SELECT count(*)::int FROM platform."InteractiveEventHistory" e
             WHERE e.workspace_id=s.workspace_id AND e.session_id=s.session_id AND e.stream=s.stream AND e.operation_id=$4) AS events
          FROM platform."InteractiveStreams" s
          WHERE s.workspace_id=$1 AND s.session_id=$2 AND s.stream=$3`,[...scope,id]);
        assert.equal(q.rowCount,1);return q.rows[0];
      }
      const interactiveBefore=await interactiveSnapshot();
      await locker.query('BEGIN');
      const streamLock=await locker.query('SELECT revision FROM platform."InteractiveStreams" WHERE workspace_id=$1 AND session_id=$2 AND stream=$3 FOR UPDATE',streamIds);
      assert.equal(streamLock.rowCount,1);
      const interactiveWrite=invokeHub('/hubs/interactives',[teacher,session.id],'Submit',{
        protocolVersion:1,operationId,baseRevision:interactiveBefore.revision,stream:'shared',
        kind:'page',target:'planimetry:page',value:'3'
      });
      await blockedBy(lockerPid,'%InteractiveStreams%');
      await revoke(interactiveGrant);
      await call('teacher/interactive-lessons/sessions/'+session.id,teacher,undefined,404);
      await locker.query('COMMIT');
      const interactiveResult=await unwrap(interactiveWrite);
      assert.match(interactiveResult.error??'',/ACCESS_DENIED/);
      assert.deepEqual(await interactiveSnapshot(),interactiveBefore,'Revoked interactive write must not become durable');
      await call('student/interactive-lessons/sessions/'+session.id,pupilToken);
      console.log('PASS: revoke before interactive append, no durable event or revision');
      // Authorized write wins: observe a revoke genuinely blocked by the
      // writer holding the shared grant lock, then let that writer commit.
      const reverseInteractiveGrant=await grant('group',group.id,identity.membershipId);
      const reverseInteractiveId=randomUUID(),reverseInteractiveBefore=await interactiveSnapshot(reverseInteractiveId);
      await locker.query('BEGIN');
      await locker.query('LOCK TABLE platform."InteractiveEvents" IN SHARE MODE');
      const reverseInteractiveWrite=invokeHub('/hubs/interactives',[teacher,session.id],'Submit',{
        protocolVersion:1,operationId:reverseInteractiveId,baseRevision:reverseInteractiveBefore.revision,stream:'shared',
        kind:'page',target:'planimetry:page',value:'3'
      });
      const interactiveWriterPid=await blockedBy(lockerPid,'%INSERT INTO platform."InteractiveEvents"%');
      const reverseInteractiveRevoke=track(revoke(reverseInteractiveGrant));
      await blockedBy(interactiveWriterPid,'%UPDATE platform."TeacherClassAssignments"%');
      await locker.query('COMMIT');
      const reverseInteractiveResult=await unwrap(reverseInteractiveWrite);
      await unwrap(reverseInteractiveRevoke);
      assert.ok(reverseInteractiveResult.result?.revision===reverseInteractiveBefore.revision+1||
        /ACCESS_DENIED/.test(reverseInteractiveResult.error??''));
      const reverseInteractiveAfter=await interactiveSnapshot(reverseInteractiveId);
      assert.equal(reverseInteractiveAfter.revision,reverseInteractiveBefore.revision+1);
      assert.equal(reverseInteractiveAfter.events,1);
      await call('teacher/interactive-lessons/sessions/'+session.id,teacher,undefined,404);
      console.log('PASS: interactive append commits before waiting revoke, exactly one durable event');

      const createPayload=(id,members)=>({requestId:id,materialId:'ege-task17-geometry-freehand-v2',
        materialVersion:1,mode:'teacher-led',classKind:'group',classId:group.id,participantIds:members});
      const createSnapshot=async id=>{
        const q=await observer.query(`SELECT
          (SELECT count(*)::int FROM platform."InteractiveSessions" WHERE workspace_id=$1 AND id=$2) AS sessions,
          (SELECT count(*)::int FROM platform."InteractiveParticipants" WHERE workspace_id=$1 AND session_id=$2) AS participants`,[identity.workspaceId,id]);
        return q.rows[0];
      };
      // The request has passed HTTP authorization and is blocked on INSERT.
      // Revoke must commit first, then the whole attempted session rolls back.
      const createGrant=await grant('group',group.id,identity.membershipId),createId=randomUUID();
      await locker.query('BEGIN');
      await locker.query('LOCK TABLE platform."InteractiveSessions" IN SHARE MODE');
      const deniedCreate=track(call('teacher/interactive-lessons/sessions',teacher,createPayload(createId,[pupil.membershipId]),404));
      await blockedBy(lockerPid,'%INSERT INTO platform."InteractiveSessions"%');
      await revoke(createGrant);
      await locker.query('COMMIT');
      await unwrap(deniedCreate);
      assert.deepEqual(await createSnapshot(createId),{sessions:0,participants:0});
      console.log('PASS: revoke before interactive create, no session or participant row');

      // Conversely the authorized create holds the grant through the roster
      // insert; the owner revoke must wait, with no partially saved session.
      const reverseCreateGrant=await grant('group',group.id,identity.membershipId),reverseCreateId=randomUUID();
      await locker.query('BEGIN');
      await locker.query('LOCK TABLE platform."InteractiveParticipants" IN SHARE MODE');
      const reverseCreate=track(call('teacher/interactive-lessons/sessions',teacher,createPayload(reverseCreateId,[pupil.membershipId,other.membershipId])));
      const createWriterPid=await blockedBy(lockerPid,'%INSERT INTO platform."InteractiveParticipants"%');
      const reverseCreateRevoke=track(revoke(reverseCreateGrant));
      await blockedBy(createWriterPid,'%UPDATE platform."TeacherClassAssignments"%');
      await locker.query('COMMIT');
      assert.equal((await unwrap(reverseCreate)).id,reverseCreateId);
      await unwrap(reverseCreateRevoke);
      assert.deepEqual(await createSnapshot(reverseCreateId),{sessions:1,participants:2});
      await call('teacher/interactive-lessons/sessions/'+reverseCreateId,teacher,undefined,404);
      await call('student/interactive-lessons/sessions/'+reverseCreateId,pupilToken);
      console.log('PASS: interactive create commits complete roster before waiting revoke');

      // Remove a selected pupil through the real owner class API while the
      // creation is blocked. The new session must not retain stale roster.
      const rosterGrant=await grant('group',group.id,identity.membershipId),rosterCreateId=randomUUID();
      const originalGroup=(await call('teacher/groups',north.token)).find(x=>x.id===group.id);
      assert.ok(originalGroup);
      const groupUpdate=(g,members)=>({expectedRevision:g.revision,title:g.title,description:g.description,
        coverStyle:g.coverStyle,capacity:g.capacity,autoApproveInvites:g.autoApproveInvites,
        durationMinutes:g.durationMinutes,priceAmount:g.priceAmount,priceCurrency:g.priceCurrency,
        priceBasis:g.priceBasis,allowLessonChat:g.allowLessonChat,allowPrivateMessages:g.allowPrivateMessages,memberIds:members});
      await locker.query('BEGIN');
      await locker.query('LOCK TABLE platform."InteractiveSessions" IN SHARE MODE');
      const rosterCreate=track(call('teacher/interactive-lessons/sessions',teacher,createPayload(rosterCreateId,[other.membershipId]),404));
      await blockedBy(lockerPid,'%INSERT INTO platform."InteractiveSessions"%');
      const changedGroup=await call('teacher/groups/'+group.id,north.token,groupUpdate(originalGroup,[pupil.membershipId]),200,'PATCH');
      await locker.query('COMMIT');
      await unwrap(rosterCreate);
      assert.deepEqual(await createSnapshot(rosterCreateId),{sessions:0,participants:0});
      const restoredGroup=await call('teacher/groups/'+group.id,north.token,groupUpdate(changedGroup,[pupil.membershipId,other.membershipId]),200,'PATCH');
      assert.deepEqual(restoredGroup.members.map(m=>m.membershipId).sort(),[pupil.membershipId,other.membershipId].sort());
      assert.ok(restoredGroup.members.every(m=>m.studentName&&m.programName&&m.isApproved));
      await revoke(rosterGrant);
      console.log('PASS: interactive create revalidates exact roster after concurrent pupil removal');

      // Denied operations must leave every durable table unchanged.
      for(const scenario of ['append','file','checkpoint']){
        const raceGrant=await grant('individual',assigned,identity.membershipId);
        const permit=await boardCall(permitPath,teacher,{});
        const ids=[permit.workspace,permit.board],messageId=randomUUID();
        const before=await snapshot(ids,messageId);
        await locker.query('BEGIN');
        const locked=await locker.query('SELECT revision FROM tas_board_pilot.board_heads WHERE workspace=$1 AND board=$2 FOR UPDATE',ids);
        assert.equal(locked.rowCount,1);
        const method=scenario==='file'?'PutLegacyFile':scenario==='checkpoint'?'CheckpointLegacy':'SubmitLegacy';
        const payload=scenario==='file'?{id:messageId,name:'race.png',mimeType:'image/png',data:png.toString('base64')}:
          scenario==='checkpoint'?{...framePayload(messageId),base:before.revision}:framePayload(messageId);
        if(scenario==='checkpoint')assert.ok(before.revision>(before.checkpoint??0),'Checkpoint must be eligible to mutate');
        const submission=invoke(permit,method,payload);
        await blockedBy(lockerPid,'%tas_board_pilot.board_heads%');
        await revoke(raceGrant);
        await boardCall(permitPath,teacher,{},404);
        await locker.query('COMMIT');
        const result=await unwrap(submission);
        assert.match(result.error??'',/ACCESS_DENIED/);
        assert.deepEqual(await snapshot(ids,messageId),before,'Revoked in-flight '+scenario+' must not become durable');
        console.log('PASS: revoke before '+scenario+', no durable journal mutation');
        if(scenario==='checkpoint'){
          // Reverse ordering must run before session logout. A table SHARE
          // lock blocks the INSERT after authorization locks are acquired.
          const reverseGrant=await grant('individual',assigned,identity.membershipId);
          const reversePermit=await boardCall(permitPath,teacher,{});
          const reverseId=randomUUID(),prior=await snapshot(ids,reverseId);
          await locker.query('BEGIN');
          await locker.query('LOCK TABLE tas_board_pilot.board_frames IN SHARE MODE');
          const write=invoke(reversePermit,'SubmitLegacy',framePayload(reverseId));
          const writerPid=await blockedBy(lockerPid,'%INSERT INTO tas_board_pilot.board_frames%');
          const revocation=track(revoke(reverseGrant));
          await blockedBy(writerPid,'%UPDATE platform."TeacherClassAssignments"%');
          await locker.query('COMMIT');
          const completion=await unwrap(write);
          await unwrap(revocation);
          // The post-commit authorization check may race the legitimate
          // revoke; durable order is authoritative, not the response race.
          assert.ok(completion.result?.ok===true||/ACCESS_DENIED/.test(completion.error??''));
          const after=await snapshot(ids,reverseId);
          assert.equal(after.revision,prior.revision+1);
          assert.equal(after.frames,1);assert.equal(after.receipts,0);
          await boardCall(permitPath,teacher,{},404);
          console.log('PASS: authorized append commits before waiting revoke, exactly one durable frame');
        }
      }
      // Remaining board permission forms: one actual journal-row blocker per
      // room. Collect durable failures to reveal all affected resource types,
      // but never weaken a failed assertion or touch nonfixture data.
      const extendedFailures=[];
      async function seedRoom(permit){
        const id=randomUUID(),result=await unwrap(invoke(permit,'SubmitLegacy',framePayload(id)));
        assert.equal(result.result?.ok,true,'Synthetic room seed must be authorized');
        assert.equal((await snapshot([permit.workspace,permit.board],id)).frames,1);
      }
      async function deniedBoard(label,permit,changeAccess){
        const ids=[permit.workspace,permit.board],id=randomUUID(),before=await snapshot(ids,id);
        await locker.query('BEGIN');
        const lock=await locker.query('SELECT revision FROM tas_board_pilot.board_heads WHERE workspace=$1 AND board=$2 FOR UPDATE',ids);
        assert.equal(lock.rowCount,1);
        const write=invoke(permit,'SubmitLegacy',framePayload(id));
        await blockedBy(lockerPid,'%tas_board_pilot.board_heads%');
        await changeAccess();
        await locker.query('COMMIT');
        const response=await unwrap(write);
        assert.match(response.error??'',/ACCESS_DENIED/);
        const after=await snapshot(ids,id);
        try{assert.deepEqual(after,before);console.log('PASS: '+label+', unchanged durable journal');}
        catch{extendedFailures.push({label,before,after});console.log('FAIL: '+label+' durable state changed',JSON.stringify({before,after}));}
      }
      const lessonGrant=await grant('individual',assigned,identity.membershipId);
      const lessonPermit=await boardCall(boardPath+'lessons/'+lesson+'/permit',teacher,{});
      await seedRoom(lessonPermit);
      await deniedBoard('lesson board assignment revoke',lessonPermit,async()=>{
        await revoke(lessonGrant);
        await boardCall(boardPath+'lessons/'+lesson+'/permit',teacher,{},404);
      });

      const linkedGrant=await grant('individual',assigned,identity.membershipId);
      const linkedPermit=await boardCall(boardPath+'boards/'+linked+'/permit',teacher,{});
      await seedRoom(linkedPermit);
      await deniedBoard('linked independent board assignment revoke',linkedPermit,async()=>{
        await revoke(linkedGrant);
        await boardCall(boardPath+'boards/'+linked+'/permit',teacher,{},404);
      });

      const shareGrant=await grant('individual',assigned,identity.membershipId);
      const sharePath=boardPath+'boards/'+linked+'/members/'+pupil.membershipId;
      const studentSharePath=pupilBoardPath+'boards/'+linked+'/permit';
      await boardCall(sharePath,teacher,{role:'editor'},204,'PUT');
      const editorPermit=await boardCall(studentSharePath,pupilToken,{});
      assert.equal(editorPermit.role,'editor');
      await deniedBoard('pupil independent editor downgraded to viewer',editorPermit,async()=>{
        await boardCall(sharePath,teacher,{role:'viewer'},204,'PUT');
        assert.equal((await boardCall(studentSharePath,pupilToken,{})).role,'viewer');
      });
      const viewerPermit=await boardCall(studentSharePath,pupilToken,{});
      const viewerOp=randomUUID(),viewerIds=[viewerPermit.workspace,viewerPermit.board],viewerBefore=await snapshot(viewerIds,viewerOp);
      assert.match((await unwrap(invoke(viewerPermit,'SubmitLegacy',framePayload(viewerOp)))).error??'',/ACCESS_DENIED/);
      assert.deepEqual(await snapshot(viewerIds,viewerOp),viewerBefore);
      console.log('PASS: viewer cannot write, no durable journal mutation');

      await boardCall(sharePath,teacher,{role:'editor'},204,'PUT');
      const scopedPermit=await boardCall(studentSharePath,pupilToken,{});
      await deniedBoard('pupil scoped share source assignment revoke',scopedPermit,async()=>{
        await revoke(shareGrant);
        await boardCall(studentSharePath,pupilToken,{},404);
      });
      const freshShareGrant=await grant('individual',assigned,identity.membershipId);
      await boardCall(studentSharePath,pupilToken,{},404);
      await boardCall(sharePath,teacher,{role:'editor'},204,'PUT');
      const freshSharedPermit=await boardCall(studentSharePath,pupilToken,{});
      const grantId=p=>JSON.parse(Buffer.from(p.token.split('.')[0],'base64url')).grant;
      assert.notEqual(grantId(freshSharedPermit),grantId(scopedPermit));
      await assert.rejects(unwrap(invoke(scopedPermit,'SubmitLegacy',framePayload(randomUUID()))),/ACCESS_DENIED/);
      // Positive student editor and reverse grant downgrade: authorized
      // write holds exact board grant/source rows until its own commit.
      await seedRoom(freshSharedPermit);
      const shareReverseId=randomUUID(),shareIds=[freshSharedPermit.workspace,freshSharedPermit.board];
      const shareReverseBefore=await snapshot(shareIds,shareReverseId);
      await locker.query('BEGIN');
      await locker.query('LOCK TABLE tas_board_pilot.board_frames IN SHARE MODE');
      const shareReverseWrite=invoke(freshSharedPermit,'SubmitLegacy',framePayload(shareReverseId));
      const shareWriterPid=await blockedBy(lockerPid,'%INSERT INTO tas_board_pilot.board_frames%');
      const shareDowngrade=track(boardCall(sharePath,teacher,{role:'viewer'},204,'PUT'));
      await blockedBy(shareWriterPid,'%INSERT INTO platform."IndependentBoardGrants"%');
      await locker.query('COMMIT');
      const shareReverseResult=await unwrap(shareReverseWrite);
      await unwrap(shareDowngrade);
      assert.ok(shareReverseResult.result?.ok===true||/ACCESS_DENIED/.test(shareReverseResult.error??''));
      const shareReverseAfter=await snapshot(shareIds,shareReverseId);
      assert.equal(shareReverseAfter.revision,shareReverseBefore.revision+1);
      assert.equal(shareReverseAfter.frames,1);
      assert.equal((await boardCall(studentSharePath,pupilToken,{})).role,'viewer');
      await assert.rejects(unwrap(invoke(freshSharedPermit,'SubmitLegacy',framePayload(randomUUID()))),/ACCESS_DENIED/);
      console.log('PASS: authorized pupil editor append commits before waiting viewer downgrade');
      await revoke(freshShareGrant);
      console.log('PASS: regrant does not resurrect old scoped share incarnation');


      // Use the existing real browser session, not another login. Concurrent
      // blocked board + interactive writes prove one logout fences both.
      const pupilClaims=JSON.parse(Buffer.from(pupilToken.split('.')[1],'base64url'));
      assert.ok(pupilClaims.jti&&pupilClaims.credential_stamp,'Persistent pupil session required');
      const personalStream=[identity.workspaceId,session.id,'student/'+pupil.membershipId.replaceAll('-','').toLowerCase()];
      const existingPersonal=await observer.query('SELECT revision FROM platform."InteractiveStreams" WHERE workspace_id=$1 AND session_id=$2 AND stream=$3',personalStream);
      const seedPersonalOp=randomUUID(),seedPersonalBase=existingPersonal.rows[0]?.revision??0;
      const seedPersonal=await unwrap(invokeHub('/hubs/interactives',[pupilToken,session.id],'Submit',{
        protocolVersion:1,operationId:seedPersonalOp,baseRevision:seedPersonalBase,stream:'personal',kind:'object',target:'sa02:session-probe',value:{probe:true}
      }));
      assert.equal(seedPersonal.result?.revision,seedPersonalBase+1);
      // One real roster change invalidates all three in-flight writes:
      // pupil group board, pupil interactive, and teacher full-roster lesson.
      const rosterRaceGrant=await grant('group',group.id,identity.membershipId);
      const groupLesson=beforeLessons.find(l=>l.groupClassId===group.id).id;
      const groupLessonPermit=await boardCall(boardPath+'lessons/'+groupLesson+'/permit',teacher,{});
      const pupilGroupPermit=await boardCall(pupilBoardPath+'classes/group/'+group.id+'/permit',pupilToken,{});
      await seedRoom(groupLessonPermit);await seedRoom(pupilGroupPermit);
      const rosterRooms=[];
      for(const [label,p] of [['teacher group lesson roster',groupLessonPermit],['pupil group board membership',pupilGroupPermit]]){
        const id=randomUUID(),ids=[p.workspace,p.board];rosterRooms.push({label,p,id,ids,before:await snapshot(ids,id)});
      }
      const rosterIntOp=randomUUID(),rosterIntBefore=await interactiveSnapshot(rosterIntOp,personalStream);
      const groupNow=async()=>{const row=(await call('teacher/groups',north.token)).find(x=>x.id===group.id);assert.ok(row);return row;};
      const currentGroup=await groupNow();
      await locker.query('BEGIN');
      for(const item of rosterRooms)await locker.query('SELECT revision FROM tas_board_pilot.board_heads WHERE workspace=$1 AND board=$2 FOR UPDATE',item.ids);
      await locker.query('SELECT revision FROM platform."InteractiveStreams" WHERE workspace_id=$1 AND session_id=$2 AND stream=$3 FOR UPDATE',personalStream);
      for(const item of rosterRooms)item.write=invoke(item.p,'SubmitLegacy',framePayload(item.id));
      const rosterIntWrite=invokeHub('/hubs/interactives',[pupilToken,session.id],'Submit',{
        protocolVersion:1,operationId:rosterIntOp,baseRevision:rosterIntBefore.revision,stream:'personal',kind:'object',target:'sa02:roster-probe',value:{probe:true}
      });
      await until(async()=>{
        const q=await observer.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND query LIKE '%tas_board_pilot.board_heads%' AND $1::integer=ANY(pg_blocking_pids(pid))",[lockerPid]);
        return q.rows[0].n===2;
      },'Both group board writers blocked');
      await blockedBy(lockerPid,'%InteractiveStreams%');
      const removedPupil=await call('teacher/groups/'+group.id,north.token,groupUpdate(currentGroup,[other.membershipId]),200,'PATCH');
      await boardCall(boardPath+'lessons/'+groupLesson+'/permit',teacher,{},404);
      await boardCall(pupilBoardPath+'classes/group/'+group.id+'/permit',pupilToken,{},404);
      await call('student/interactive-lessons/sessions/'+session.id,pupilToken,undefined,404);
      await locker.query('COMMIT');
      for(const item of rosterRooms){
        assert.match((await unwrap(item.write)).error??'',/ACCESS_DENIED/);
        assert.deepEqual(await snapshot(item.ids,item.id),item.before,item.label);
      }
      assert.match((await unwrap(rosterIntWrite)).error??'',/ACCESS_DENIED/);
      assert.deepEqual(await interactiveSnapshot(rosterIntOp,personalStream),rosterIntBefore);
      const restoredPupil=await call('teacher/groups/'+group.id,north.token,groupUpdate(removedPupil,[pupil.membershipId,other.membershipId]),200,'PATCH');
      await revoke(rosterRaceGrant);
      console.log('PASS: pupil removal before group board, full lesson board and interactive writes, no durable mutations');

      // Reverse pupil enrollment order: existing authorized stream writer
      // holds class/enrollment rows and completes before owner removal.
      const reversePupilOp=randomUUID(),reversePupilBefore=await interactiveSnapshot(reversePupilOp,personalStream);
      await locker.query('BEGIN');
      await locker.query('LOCK TABLE platform."InteractiveEvents" IN SHARE MODE');
      const reversePupilWrite=invokeHub('/hubs/interactives',[pupilToken,session.id],'Submit',{
        protocolVersion:1,operationId:reversePupilOp,baseRevision:reversePupilBefore.revision,stream:'personal',kind:'object',target:'sa02:roster-probe',value:{probe:false}
      });
      const pupilWriterPid=await blockedBy(lockerPid,'%INSERT INTO platform."InteractiveEvents"%');
      const waitingRemoval=track(call('teacher/groups/'+group.id,north.token,groupUpdate(restoredPupil,[other.membershipId]),200,'PATCH'));
      await blockedBy(pupilWriterPid,'%TeacherGroup%');
      await locker.query('COMMIT');
      const reversePupilResult=await unwrap(reversePupilWrite);
      const removal=await unwrap(waitingRemoval);
      assert.ok(reversePupilResult.result?.revision===reversePupilBefore.revision+1||/ACCESS_DENIED/.test(reversePupilResult.error??''));
      const reversePupilAfter=await interactiveSnapshot(reversePupilOp,personalStream);
      assert.equal(reversePupilAfter.revision,reversePupilBefore.revision+1);assert.equal(reversePupilAfter.events,1);
      await call('student/interactive-lessons/sessions/'+session.id,pupilToken,undefined,404);
      await call('teacher/groups/'+group.id,north.token,groupUpdate(removal,[pupil.membershipId,other.membershipId]),200,'PATCH');
      console.log('PASS: authorized pupil event commits before waiting enrollment removal');

      // Owner does not need teacher assignment grants. Direct password clients
      // can also request a nonpersistent session and retain legal access.
      assert.notEqual(ownerToken,north.token);
      const ownerClassPermit=await boardCall(permitPath,ownerToken,{});
      const ownerLessonPermit=await boardCall(boardPath+'lessons/'+lesson+'/permit',ownerToken,{});
      await seedRoom(ownerClassPermit);await seedRoom(ownerLessonPermit);
      const ownerBoardId=randomUUID();
      await boardCall(boardPath+'boards/'+ownerBoardId,ownerToken,{title:'SA02 owner compatibility board'},200,'PUT');
      const ownerBoardPermit=await boardCall(boardPath+'boards/'+ownerBoardId+'/permit',ownerToken,{});
      await seedRoom(ownerBoardPermit);
      await boardCall(boardPath+'boards/'+ownerBoardId+'/members/'+other.membershipId,ownerToken,{role:'editor'},204,'PUT');
      const directPupil=(await call('student-sessions/login',null,{...b.credentials,persistent:false})).accessToken;
      const directClaims=JSON.parse(Buffer.from(directPupil.split('.')[1],'base64url'));
      assert.ok(!directClaims.jti&&!directClaims.credential_stamp,'Direct password credential must remain nonpersistent');
      const directPermit=await boardCall(pupilBoardPath+'boards/'+ownerBoardId+'/permit',directPupil,{});
      await seedRoom(directPermit);
      const ownerSessionId=randomUUID();
      await call('teacher/interactive-lessons/sessions',ownerToken,createPayload(ownerSessionId,[pupil.membershipId,other.membershipId]));
      const ownerSeedOp=randomUUID();
      assert.equal((await unwrap(invokeHub('/hubs/interactives',[ownerToken,ownerSessionId],'Submit',{
        protocolVersion:1,operationId:ownerSeedOp,baseRevision:0,stream:'shared',kind:'page',target:'planimetry:page',value:'2'
      }))).result?.revision,1);
      assert.equal((await unwrap(invokeHub('/hubs/interactives',[directPupil,ownerSessionId],'Submit',{
        protocolVersion:1,operationId:randomUUID(),baseRevision:0,stream:'personal',kind:'object',target:'sa02:legacy-probe',value:{probe:true}
      }))).result?.revision,1);
      console.log('PASS: owner class, lesson, personal board and interactive writes; nonpersistent pupil owner-share and private stream compatibility');
      const pupilPermit=await boardCall(pupilBoardPath+'classes/individual/'+assigned+'/permit',pupilToken,{});
      const pupilIds=[pupilPermit.workspace,pupilPermit.board],pupilOp=randomUUID(),pupilBefore=await snapshot(pupilIds,pupilOp);
      const pupilIntOp=randomUUID(),pupilIntBefore=await interactiveSnapshot(pupilIntOp,personalStream);
      await locker.query('BEGIN');
      await locker.query('SELECT revision FROM tas_board_pilot.board_heads WHERE workspace=$1 AND board=$2 FOR UPDATE',pupilIds);
      await locker.query('SELECT revision FROM platform."InteractiveStreams" WHERE workspace_id=$1 AND session_id=$2 AND stream=$3 FOR UPDATE',personalStream);
      const pupilBoardWrite=invoke(pupilPermit,'SubmitLegacy',framePayload(pupilOp));
      const pupilIntWrite=invokeHub('/hubs/interactives',[pupilToken,session.id],'Submit',{
        protocolVersion:1,operationId:pupilIntOp,baseRevision:pupilIntBefore.revision,stream:'personal',kind:'object',target:'sa02:session-probe',value:{probe:false}
      });
      await blockedBy(lockerPid,'%tas_board_pilot.board_heads%');
      await blockedBy(lockerPid,'%InteractiveStreams%');
      const pupilLogoutStatus=await a.p.evaluate(async()=> (await fetch('/api/v1/student-sessions/logout',{method:'POST',credentials:'same-origin'})).status);
      assert.equal(pupilLogoutStatus,204);
      const revokedPupilSession=await observer.query('SELECT "RevokedAt" IS NOT NULL AS revoked FROM platform."StudentBrowserSessions" WHERE "Id"=$1',[pupilClaims.jti]);
      assert.equal(revokedPupilSession.rows[0]?.revoked,true);
      await locker.query('COMMIT');
      assert.match((await unwrap(pupilBoardWrite)).error??'',/ACCESS_DENIED/);
      assert.match((await unwrap(pupilIntWrite)).error??'',/ACCESS_DENIED/);
      function checkDurable(label,before,after){
        try{assert.deepEqual(after,before);console.log('PASS: '+label+', unchanged durable journal');}
        catch{extendedFailures.push({label,before,after});console.log('FAIL: '+label+' durable state changed',JSON.stringify({before,after}));}
      }
      checkDurable('pupil class board browser logout',pupilBefore,await snapshot(pupilIds,pupilOp));
      checkDurable('pupil interactive browser logout',pupilIntBefore,await interactiveSnapshot(pupilIntOp,personalStream));
      await boardCall(pupilBoardPath+'classes/individual/'+assigned+'/permit',pupilToken,{},403);

      // Single teacher logout at the end: class and personal board plus the
      // shared interactive stream are blocked simultaneously. No extra login
      // or rate-limit bypass; all grants remain active until logout commits.
      const classLogoutGrant=await grant('individual',assigned,identity.membershipId);
      const interactiveLogoutGrant=await grant('group',group.id,identity.membershipId);
      const classLogoutPermit=await boardCall(permitPath,teacher,{});
      const personalPermit=await boardCall(boardPath+'boards/'+personal+'/permit',teacher,{});
      await seedRoom(personalPermit);
      const logoutRooms=[['class board session logout',classLogoutPermit],['personal independent board session logout',personalPermit]];
      const logoutCases=[];
      for(const [label,p] of logoutRooms){
        const id=randomUUID(),ids=[p.workspace,p.board];
        logoutCases.push({label,p,id,ids,before:await snapshot(ids,id)});
      }
      const logoutIntOp=randomUUID(),logoutIntBefore=await interactiveSnapshot(logoutIntOp);
      await locker.query('BEGIN');
      for(const item of logoutCases)await locker.query('SELECT revision FROM tas_board_pilot.board_heads WHERE workspace=$1 AND board=$2 FOR UPDATE',item.ids);
      await locker.query('SELECT revision FROM platform."InteractiveStreams" WHERE workspace_id=$1 AND session_id=$2 AND stream=$3 FOR UPDATE',streamIds);
      // Start board writes one at a time so each blocker can be observed,
      // then verify all remain pending before the single logout.
      for(const item of logoutCases){
        item.write=invoke(item.p,'SubmitLegacy',framePayload(item.id));
        await until(async()=>{
          const q=await observer.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND query LIKE '%tas_board_pilot.board_heads%' AND $1::integer=ANY(pg_blocking_pids(pid))",[lockerPid]);
          return q.rows[0].n===logoutCases.filter(x=>x.write).length;
        },'All started board writers blocked on exact locker');
      }
      const logoutIntWrite=invokeHub('/hubs/interactives',[teacher,session.id],'Submit',{
        protocolVersion:1,operationId:logoutIntOp,baseRevision:logoutIntBefore.revision,stream:'shared',kind:'page',target:'planimetry:page',value:'4'
      });
      await blockedBy(lockerPid,'%InteractiveStreams%');
      await call('teacher-sessions/logout',teacher,{},204);
      const activeGrants=await call(grants,north.token);
      assert.ok(activeGrants.some(x=>x.id===classLogoutGrant)&&activeGrants.some(x=>x.id===interactiveLogoutGrant));
      await locker.query('COMMIT');
      for(const item of logoutCases){
        assert.match((await unwrap(item.write)).error??'',/ACCESS_DENIED/);
        checkDurable(item.label,item.before,await snapshot(item.ids,item.id));
      }
      assert.match((await unwrap(logoutIntWrite)).error??'',/ACCESS_DENIED/);
      checkDurable('teacher interactive session logout',logoutIntBefore,await interactiveSnapshot(logoutIntOp));
      await revoke(classLogoutGrant);await revoke(interactiveLogoutGrant);
      // Revoke the already-existing owner cabinet session too, while the
      // original owner API session remains valid and can still use resources.
      const ownerIds=[ownerBoardPermit.workspace,ownerBoardPermit.board],ownerOp=randomUUID(),ownerBefore=await snapshot(ownerIds,ownerOp);
      const ownerStream=[identity.workspaceId,ownerSessionId,'shared'],ownerIntOp=randomUUID(),ownerIntBefore=await interactiveSnapshot(ownerIntOp,ownerStream);
      await locker.query('BEGIN');
      await locker.query('SELECT revision FROM tas_board_pilot.board_heads WHERE workspace=$1 AND board=$2 FOR UPDATE',ownerIds);
      await locker.query('SELECT revision FROM platform."InteractiveStreams" WHERE workspace_id=$1 AND session_id=$2 AND stream=$3 FOR UPDATE',ownerStream);
      const ownerWrite=invoke(ownerBoardPermit,'SubmitLegacy',framePayload(ownerOp));
      const ownerIntWrite=invokeHub('/hubs/interactives',[ownerToken,ownerSessionId],'Submit',{
        protocolVersion:1,operationId:ownerIntOp,baseRevision:ownerIntBefore.revision,stream:'shared',kind:'page',target:'planimetry:page',value:'3'
      });
      await blockedBy(lockerPid,'%tas_board_pilot.board_heads%');await blockedBy(lockerPid,'%InteractiveStreams%');
      await call('teacher-sessions/logout',ownerToken,{},204);
      await locker.query('COMMIT');
      assert.match((await unwrap(ownerWrite)).error??'',/ACCESS_DENIED/);
      assert.match((await unwrap(ownerIntWrite)).error??'',/ACCESS_DENIED/);
      assert.deepEqual(await snapshot(ownerIds,ownerOp),ownerBefore);
      assert.deepEqual(await interactiveSnapshot(ownerIntOp,ownerStream),ownerIntBefore);
      await boardCall(boardPath+'boards/'+ownerBoardId+'/permit',north.token,{});
      await call('teacher/interactive-lessons/sessions/'+ownerSessionId,north.token);
      console.log('PASS: owner session logout fences board and interactive, other owner session remains valid');
      assert.deepEqual(extendedFailures,[],'Remaining board and pupil interactive permission forms must not commit after revoke');
    }finally{
      await locker.end();await Promise.all([...pending]);await observer.end();
    }

  }catch(error){
    if(t)await t.p.screenshot({path:output+'/99-realtime-failed.png'}).catch(()=>{});
    throw error;
  }finally{await browser.close();}
}
