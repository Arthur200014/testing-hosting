import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createSignalRTransport } from './editor/signalr-transport.mjs';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { openSignalRCompatibilityFixture,switchSignalRFixtureWriter } from './postgres.mjs';
import {editorSnapshot,showBoardFiles,hideBoardFiles} from './browser-probes.mjs';
import pg from 'pg';
import { startTestTransport } from './transport.mjs';
import { apiAccess } from './api-access.mjs';
import { png, jpeg, pdf } from './file-fixtures.mjs';

export async function runApiBoardBrowser({api,accounts,group,call}) {
  assert.equal(process.env.TAS_SIGNALR_RT02_TEST_ONLY,'1');
  assert.equal(process.env.TAS_BOARD_TEST_ONLY,'1');
  assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
  assert.equal(api,'http://127.0.0.1:18081');
  const north=accounts.north,south=accounts.south;
  const learners=await Promise.all(north.students.map(s=>call('student-sessions',null,{workspace:north.workspace,code:s.inviteCode})));
  const foreign=await call('student-sessions',null,{workspace:south.workspace,code:south.students[0].inviteCode});
  const permitPath=role=>role+'/board-prototype/classes/group/'+group.id+'/permit';
  const original=await call(permitPath('teacher'),north.token,{});
  const scope={workspace:original.workspace,board:original.board};
  assert.equal(scope.board,'class-group-'+group.id.replaceAll('-',''));
  await call(permitPath('student'),foreign.accessToken,{},404);
  const key=Buffer.from(process.env.TAS_BOARD_SIGNING_KEY??'','base64');assert.equal(key.length,32);
  let journal,legacy,site,browser,apiStopped=false,dbStopped=false,restoreDatabase;
  const connection=process.env.BOARD_TEST_DATABASE_URL;
  let dropAck=false,lostAck=0,lostMessageId;
  const attempts=[];
  const errors=[],pages=[];
  const project=process.env.TAS_REAL_COMPOSE_PROJECT;
  const container=execFileSync('docker',['ps','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service=api','--format','{{.ID}}'],{encoding:'utf8'}).trim();
  assert.match(container,/^[a-f0-9]{12,64}$/);
  const dbContainer=execFileSync('docker',['ps','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service=db','--format','{{.ID}}'],{encoding:'utf8'}).trim();
  assert.match(dbContainer,/^[a-f0-9]{12,64}$/);
  const cwd=process.cwd();
  const until=async(check,label,timeout=30000)=>{const end=Date.now()+timeout;while(!await check()){assert.ok(Date.now()<end,label);await new Promise(r=>setTimeout(r,150));}};
  async function readyApi(){await until(async()=>{try{return(await fetch(api+'/health/ready',{signal:AbortSignal.timeout(2000)})).ok;}catch{return false;}},'isolated API recovery',45000);}
  const saved=p=>p.locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached',timeout:30000});
  const count=(p,n)=>p.waitForFunction(n=>window.__BOARD_EDITOR?.getSceneElements().length===n,n,{timeout:30000});
  const active=p=>p.evaluate(()=>window.__BOARD_EDITOR.getSceneElements().map(e=>({id:e.id,type:e.type,x:e.x,y:e.y,fileId:e.fileId??null})).sort((a,b)=>a.id.localeCompare(b.id)));
  const full=p=>p.evaluate(()=>{
    const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
    return JSON.stringify(stable(window.__BOARD_EDITOR.getSceneElementsIncludingDeleted()));
  });
  async function converge(list,n) {
    for(const p of list){await count(p,n);await saved(p);}
    let previous;
    await until(async()=>{
      const states=await Promise.all(list.map(full));
      const same=states.every(x=>x===states[0]);
      const done=same&&previous===states[0];previous=same?states[0]:undefined;return done;
    },'Full-field Excalidraw convergence');
  }
  async function page(accessToken,role,transport,allow=true,target={classId:group.id,classKind:'group'},fault=false) {
    const context=await browser.newContext({viewport:{width:1100,height:800}});
    if(fault){
      // Drop only the actual durable SubmitLegacy completion, never fabricate a
      // server response. Keep exact bytes/IDs of the first attempt and retry.
      await context.routeWebSocket('**/hubs/board-rt01',route=>{
        const server=route.connectToServer();
        let wantedInvocation;
        route.onMessage(message=>{
          if(typeof message==='string')for(const record of message.split('\u001e').filter(Boolean)){
            const m=JSON.parse(record);
            if(m.type===1&&m.target==='SubmitLegacy'){
              attempts.push(structuredClone(m.arguments[0]));
              if(dropAck&&wantedInvocation===undefined){wantedInvocation=m.invocationId;lostMessageId=m.arguments[0].messageId;dropAck=false;}
            }
          }
          server.send(message);
        });
        server.onMessage(message=>{
          if(typeof message==='string'&&wantedInvocation!==undefined){
            const records=message.split('\u001e').filter(Boolean).map(JSON.parse);
            if(records.some(m=>m.type===3&&m.invocationId===wantedInvocation&&m.result?.ok)){
              lostAck++;wantedInvocation=undefined;route.close({code:1001,reason:'synthetic lost durable ack'});server.close({code:1001});return;
            }
          }
          route.send(message);
        });
      });
    }
    const p=await context.newPage();pages.push(p);
    p.permits=[];p.signalrSockets=0;
    await context.route('**/*',route=>{
      const u=new URL(route.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)||['data:','blob:'].includes(u.protocol)?route.continue():route.abort();
    });
    p.on('response',async r=>{if(r.url().endsWith('/permit')&&r.ok())try{p.permits.push(await r.json());}catch{}});
    p.on('pageerror',e=>errors.push(e.message));
    p.on('websocket',ws=>{
      if(transport==='signalr'){
        const u=new URL(ws.url());
        if(u.pathname==='/hubs/board-rt01'){
          p.signalrSockets++;
          if(u.search||u.hash||u.username||u.password)errors.push('Credential in SignalR URL');
        }else if(u.pathname.includes('socket.io'))errors.push('Unexpected legacy socket in SignalR mode');
      }
    });
    await p.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},{
      url:transport==='signalr'?api:legacy.url,transport,
      session:{apiBase:api,accessToken,role,...target}
    });
    await p.goto('http://127.0.0.1:8768');
    if(allow){await saved(p);if(transport==='signalr')assert.ok(p.signalrSockets>0);}
    else await p.locator('#status').filter({hasText:/Нет доступа к занятию|Доступ к занятию отозван/}).waitFor({state:'attached',timeout:15000});
    return p;
  }
  async function draw(p,x,y){
    await p.getByTitle(/^Прямоугольник/).first().click();await p.mouse.move(x,y);await p.mouse.down();
    await p.mouse.move(x+95,y+70,{steps:5});await p.mouse.up();
  }
  async function upload(p,name,mimeType,buffer){await p.getByTestId('board-file').setInputFiles({name,mimeType,buffer});}
  async function download(p,name,expected){
    await showBoardFiles(p);
    const waiting=p.waitForEvent('download');await p.getByRole('button',{name,exact:true}).click();
    const parts=[];for await(const part of await(await waiting).createReadStream())parts.push(part);
    assert.deepEqual(Buffer.concat(parts),expected);
  }
  async function checkpoint(p){
    await showBoardFiles(p);
    await p.getByTestId('board-checkpoint').click();
    await p.getByTestId('checkpoint-status').filter({hasText:/Контрольная точка: [0-9]+/}).waitFor({timeout:30000});
    await saved(p);
  }
  try{
    // One writer at a time: actual legacy Node storage and Socket.IO editor
    // first, then close both before any new SignalR client joins.
    journal=await openSignalRCompatibilityFixture(process.env.BOARD_TEST_DATABASE_URL);
    legacy=await startTestTransport({key,journal,authorize:apiAccess(api)});
    process.chdir(new URL('.',import.meta.url).pathname);
    site=await createServer({server:{host:'127.0.0.1',port:8768,strictPort:true},plugins:[{
      name:'rt02-old-link-harness',
      configureServer(server){
        server.middlewares.use((req,res,next)=>{
          if(req.url!=='/rt02-old-link.html')return next();
          res.setHeader('Content-Type','text/html; charset=utf-8');
          res.end('<!doctype html><meta charset="utf-8"><div id="teacherMain"></div><script type="module">import {createLessonBoard} from "/@fs/'+new URL('../lesson-board-ui.mjs',import.meta.url).pathname+'";const c=window.__RT02_LINK;window.__TAS_ISOLATED_BOARD_RELAY=c.api;createLessonBoard(c.api,()=>c.token,"teacher").restoreClass();</script>');
        });
      }
    }]});await site.listen();
    browser=await chromium.launch({headless:true,args:['--no-sandbox']});
    const old=await page(north.token,'teacher','socketio');
    await draw(old,300,220);await count(old,1);await saved(old);
    await upload(old,'old-image.png','image/png',png);await count(old,2);await saved(old);
    await upload(old,'old-document.pdf','application/pdf',pdf);
    await showBoardFiles(old);await old.getByRole('button',{name:'old-document.pdf',exact:true}).waitFor();await saved(old);
    await checkpoint(old);
    const oldBase=(await journal.read(scope)).checkpoint.seq;
    await draw(old,420,300);await count(old,3);await saved(old);
    const legacyView=await journal.read(scope);
    assert.equal(legacyView.checkpoint.seq,oldBase);assert.ok(legacyView.frames.length>0);
    const prior=await active(old);
    await old.context().close();await legacy.close();legacy=undefined;await journal.close();journal=undefined;
    // In Socket.IO mode the actual C# writer is denied even with a valid permit.
    const rejected=createSignalRTransport(api);
    const freshPermit=await call(permitPath('teacher'),north.token,{});
    try{
      await rejected.connect(freshPermit);
      await assert.rejects(rejected.request('submit',{messageId:randomUUID(),ciphertext:new Uint8Array(32),iv:new Uint8Array(12),fileIds:[]}),/WRITER_FENCED/);
      await assert.rejects(rejected.request('checkpoint',{base:legacyView.head,messageId:randomUUID(),ciphertext:new Uint8Array(32),iv:new Uint8Array(12),fileIds:[]}),/WRITER_FENCED/);
      await assert.rejects(rejected.request('file:put',{id:randomUUID(),name:'fenced.png',mimeType:'image/png',data:png}),/WRITER_FENCED/);
    }finally{rejected.close();}
    // Hold the exact shared lock used by a mutating transaction. UPDATE must wait.
    const locker=new pg.Client({connectionString:connection}),observer=new pg.Client({connectionString:connection});
    await locker.connect();await observer.connect();
    let transition;
    try{
      await locker.query('BEGIN');
      await locker.query('SELECT mode FROM tas_board_rt02_test.writer_fence WHERE singleton=true FOR SHARE');
      const lockerPid=(await locker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      let switched=false,transitionError;
      transition=switchSignalRFixtureWriter(connection,'socketio','signalr').then(()=>{switched=true;},e=>{transitionError=e;});
      // pg_stat_activity queried inside the lock holder transaction may cache
      // an old activity snapshot. Use a separate autocommit observer, and
      // assert the specific holder PID really blocks the switching transaction.
      await until(async()=>{
        if(transitionError)throw transitionError;
        assert.equal(switched,false,'Fence switched while writer still held its lock');
        const result=await observer.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND query LIKE 'UPDATE tas_board_rt02_test.writer_fence SET mode=%' AND $1::integer=ANY(pg_blocking_pids(pid))) AS blocked",[lockerPid]);
        return result.rows[0].blocked;
      },'Fence UPDATE waiting on exact transaction',8000);
      await locker.query('COMMIT');await transition;if(transitionError)throw transitionError;assert.equal(switched,true);
    }finally{await locker.end();await transition;await observer.end();}
    await assert.rejects(switchSignalRFixtureWriter(connection,'socketio','paused'),/transition rejected/);
    const fencedNode=await openSignalRCompatibilityFixture(connection);
    try{
      const payload={user:JSON.parse(Buffer.from(north.token.split('.')[1],'base64url')).sub.replaceAll('-',''),messageId:randomUUID(),ciphertext:Buffer.alloc(32),iv:Buffer.alloc(12),fileIds:[]};
      await assert.rejects(fencedNode.append(scope,payload),/WRITER_FENCED/);
      await assert.rejects(fencedNode.checkpoint(scope,{...payload,base:legacyView.head}),/WRITER_FENCED/);
      await assert.rejects(fencedNode.putFile(scope,{user:payload.user,id:randomUUID(),name:'fenced.png',mimeType:'image/png',data:png}),/WRITER_FENCED/);
      assert.deepEqual(await fencedNode.read(scope),legacyView);
    }finally{await fencedNode.close();}
    console.log('PASS: existing Socket.IO/Node saved real checkpoint, tail, PNG and PDF; legacy writer stopped. Both transports reject all three write types when fenced; PostgreSQL drains in-flight transactions before switch.');

    const [teacher,a,b]=await Promise.all([page(north.token,'teacher','signalr',true,{classId:group.id,classKind:'group'},true),page(learners[0].accessToken,'student','signalr'),page(learners[1].accessToken,'student','signalr')]);
    await converge([teacher,a,b],3);
    for(const p of [teacher,a,b]){
      assert.deepEqual(await active(p),prior);
      await download(p,'old-document.pdf',pdf);
      assert.equal(p.permits[0].sceneKey,original.sceneKey);
      assert.equal(p.permits[0].board,original.board);
    }
    const blocked=await page(foreign.accessToken,'student','signalr',false);await blocked.context().close();
    // Original class URL and real cabinet board controller (not a new route).
    const linkContext=await browser.newContext({viewport:{width:1100,height:800}});
    await linkContext.addInitScript(c=>{window.__RT02_LINK=c;window.__BOARD_TEST_TRANSPORT='signalr';},{api,token:north.token});
    const linkPage=await linkContext.newPage();
    await linkPage.goto('http://127.0.0.1:8768/rt02-old-link.html#class-board=group/'+group.id);
    await linkPage.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached',timeout:30000});
    const linked=linkPage.frames().find(f=>f.parentFrame()===linkPage.mainFrame());
    assert.deepEqual(await active(linked),prior);
    await linkContext.close();
    await Promise.all([draw(teacher,530,220),draw(a,630,360),draw(b,220,560)]);
    await converge([teacher,a,b],6);
    await upload(teacher,'new-image.jpg','image/jpeg',jpeg);await converge([teacher,a,b],7);
    await upload(a,'new-document.pdf','application/pdf',pdf);
    for(const p of [teacher,a,b]){await showBoardFiles(p);await p.getByRole('button',{name:'new-document.pdf',exact:true}).waitFor();await saved(p);}
    await download(b,'new-document.pdf',pdf);
    // Explicit deletion + Undo creates/updates tombstones and must converge.
    await teacher.getByTitle(/^Выделение области/).first().click();
    await teacher.mouse.move(280,200);await teacher.mouse.down();await teacher.mouse.move(410,310,{steps:5});await teacher.mouse.up();
    await teacher.waitForFunction(()=>Object.values(window.__BOARD_EDITOR.getAppState().selectedElementIds).filter(Boolean).length===1);
    await teacher.keyboard.press('Backspace');await converge([teacher,a,b],6);
    await teacher.getByRole('button',{name:'Шаг назад',exact:true}).click();await converge([teacher,a,b],7);
    await teacher.getByRole('button',{name:'Шаг вперед',exact:true}).click();await converge([teacher,a,b],6);
    await teacher.getByRole('button',{name:'Шаг назад',exact:true}).click();await converge([teacher,a,b],7);
    await until(()=>[teacher,a,b].every(p=>p.permits.length>=2),'real permit renewal',30000);
    await call('board-prototype/access',null,{token:original.token},404);
    const expired=createSignalRTransport(api);
    try{await assert.rejects(expired.connect(original),/ACCESS_DENIED/);}
    finally{expired.close();}
    const wrong=createSignalRTransport(api);
    try{await assert.rejects(wrong.connect({...original,token:'invalid'}),/ACCESS_DENIED/);}
    finally{wrong.close();}
    for(const p of [teacher,a,b])assert.equal(p.permits.at(-1).sceneKey,original.sceneKey);
    console.log('PASS: old scene/files/key/class ID, three active editors, file upload/download, undo and real permit renewal.');

    dropAck=true;await draw(teacher,360,600);
    await until(()=>lostAck===1,'actual committed SignalR acknowledgement lost');
    await converge([teacher,a,b],8);
    await until(()=>attempts.filter(x=>x.messageId===lostMessageId).length>=2,'same message retried after lost acknowledgement');
    const repeats=attempts.filter(x=>x.messageId===lostMessageId);
    for(const frame of repeats)assert.deepEqual(frame,repeats[0]);
    console.log('PASS: dropped real SignalR completion retried the same immutable message bytes and ID.');
    // Actual API outage: browser keeps the unsent edit, then reconnects to the
    // same database and uses immutable operation IDs for the retry.
    execFileSync('docker',['stop','--time','2',container],{stdio:'pipe'});apiStopped=true;
    await teacher.waitForFunction(()=>document.querySelector('#status')?.textContent!=='Сохранено');
    await draw(teacher,650,560);await count(teacher,9);
    execFileSync('docker',['start',container],{stdio:'pipe'});apiStopped=false;await readyApi();
    await converge([teacher,a,b],9);
    await checkpoint(teacher);
    await draw(b,500,480);await converge([teacher,a,b],10);
    const expected=await full(teacher);
    const reopened=await page(learners[1].accessToken,'student','signalr');
    await converge([teacher,a,b,reopened],10);
    assert.equal(await full(reopened),expected);
    await download(reopened,'old-document.pdf',pdf);await download(reopened,'new-document.pdf',pdf);
    console.log('PASS: actual API restart/offline edit, checkpoint + new tail, fresh browser full-scene recovery and original/new attachments.');
    // DB process restarts with existing named disposable volume; no reseed.
    execFileSync('docker',['stop','--time','2',dbContainer],{stdio:'pipe'});dbStopped=true;
    await teacher.waitForFunction(()=>document.querySelector('#status')?.textContent!=='Сохранено');
    execFileSync('docker',['start',dbContainer],{stdio:'pipe'});dbStopped=false;await readyApi();
    await converge([teacher,a,b,reopened],10);
    assert.equal(await full(reopened),expected);

    // Independent board grant: viewer must not write even with crafted Hub RPC;
    // after grant revocation the connected viewer cannot read the next revision.
    const boardId=randomUUID(),boardPath='teacher/board-prototype/boards/'+boardId;
    await call(boardPath,north.token,{title:'RT-02 readonly fixture'},200,'PUT');
    await call(boardPath+'/members/'+north.students[0].membershipId,north.token,{role:'viewer'},204,'PUT');
    const [ownerPage,viewer]=await Promise.all([
      page(north.token,'teacher','signalr',true,{boardId}),
      page(learners[0].accessToken,'student','signalr',true,{boardId})
    ]);
    await draw(ownerPage,300,220);await converge([ownerPage,viewer],1);
    await viewer.getByTestId('board-read-only').waitFor();
    assert.equal(await viewer.getByTestId('board-file').isDisabled(),true);
    const viewerPermit=await call('student/board-prototype/boards/'+boardId+'/permit',learners[0].accessToken,{});
    const direct=createSignalRTransport(api);
    try{
      await direct.connect(viewerPermit);
      await assert.rejects(direct.request('submit',{messageId:randomUUID(),ciphertext:new Uint8Array(32),iv:new Uint8Array(12),fileIds:[]}),/ACCESS_DENIED/);
      await call(boardPath+'/members/'+north.students[0].membershipId,north.token,undefined,204,'DELETE');
      await assert.rejects(direct.request('replay',{after:0}),/ACCESS_DENIED/);
      await viewer.locator('#status').filter({hasText:/ACCESS_DENIED|Доступ к занятию отозван/}).waitFor({state:'attached',timeout:20000});
      await draw(ownerPage,420,360);await count(ownerPage,2);await saved(ownerPage);
      assert.equal((await active(viewer)).length,1);
    }finally{direct.close();}
    assert.deepEqual(errors,[]);
    console.log('PASS: PostgreSQL restart, original scene restored, viewer write denied and active access revocation blocks further replay.');
    // Freeze the original scene and record its full serialized state, including
    // file hashes, deleted elements and exact element ordering.
    const snapshot=await teacher.evaluate(editorSnapshot);assert.ok(snapshot.hash);
    assert.equal(snapshot.active,10);
    for(const context of browser.contexts())await context.close();
    await switchSignalRFixtureWriter(connection,'signalr','paused');
    journal=await openSignalRCompatibilityFixture(connection);
    const source=await journal.read(scope);
    assert.ok(source.checkpoint&&source.frames.length>0);
    const retryFrame=attempts.find(x=>x.messageId===lostMessageId);assert.ok(retryFrame);
    const retryPayload={user:JSON.parse(Buffer.from(north.token.split('.')[1],'base64url')).sub.replaceAll('-',''),messageId:retryFrame.messageId,ciphertext:Buffer.from(retryFrame.ciphertext,'base64'),iv:Buffer.from(retryFrame.iv,'base64'),fileIds:retryFrame.fileIds};
    await assert.rejects(journal.append(scope,retryPayload),/WRITER_FENCED/);
    await assert.rejects(switchSignalRFixtureWriter(connection,'paused','socketio'),/forward only/);
    // Actual backup of the complete synthetic database, including API metadata.
    // Stop the API before the dump and the isolated DB name swap.
    // No production endpoint, no real data, no backup stored in CI artifacts.
    execFileSync('docker',['stop','--time','2',container],{stdio:'pipe'});apiStopped=true;
    await journal.close();journal=undefined;
    const suffix=randomUUID().replaceAll('-','');
    restoreDatabase='platform_tests_restore_'+suffix;
    const backup=execFileSync('docker',['exec',dbContainer,'pg_dump','-U','platform_tests','-d','platform_tests','--format=custom','--no-owner','--no-acl'],{maxBuffer:67108864});
    assert.ok(backup.length>64);
    execFileSync('docker',['exec',dbContainer,'createdb','-U','platform_tests',restoreDatabase],{stdio:'pipe'});
    assert.throws(()=>execFileSync('docker',['exec','-i',dbContainer,'pg_restore','-U','platform_tests','-d',restoreDatabase,'--exit-on-error','--no-owner','--no-acl'],{input:backup.subarray(0,64),stdio:'pipe'}));
    execFileSync('docker',['exec',dbContainer,'dropdb','-U','platform_tests',restoreDatabase],{stdio:'pipe'});
    execFileSync('docker',['exec',dbContainer,'createdb','-U','platform_tests',restoreDatabase],{stdio:'pipe'});
    execFileSync('docker',['exec','-i',dbContainer,'pg_restore','-U','platform_tests','-d',restoreDatabase,'--exit-on-error','--no-owner','--no-acl'],{input:backup,stdio:'pipe'});
    const restoredUrl=new URL(connection);restoredUrl.pathname='/'+restoreDatabase;
    const restored=await openSignalRCompatibilityFixture(restoredUrl.href,{restore:true});
    try{
      assert.deepEqual(await restored.read(scope),source);
      await assert.rejects(restored.append(scope,retryPayload),/WRITER_FENCED/);
      await assert.rejects(switchSignalRFixtureWriter(restoredUrl.href,'paused','socketio',{restore:true}),/forward only/);
      await switchSignalRFixtureWriter(restoredUrl.href,'paused','signalr',{restore:true});
    }finally{await restored.close();}
    // Keep the original synthetic database untouched under a new name. The API
    // must keep its exact guarded database name and use the fully restored copy.
    const oldDatabase='platform_tests_before_'+suffix;
    const rename=(from,to)=>execFileSync('docker',['exec',dbContainer,'psql','-U','platform_tests','-d','postgres','-v','ON_ERROR_STOP=1','-c','ALTER DATABASE '+from+' RENAME TO '+to],{stdio:'pipe'});
    rename('platform_tests',oldDatabase);
    rename(restoreDatabase,'platform_tests');
    restoreDatabase=undefined;
    execFileSync('docker',['start',container],{stdio:'pipe'});apiStopped=false;await readyApi();
    const restoredPermit=await call(permitPath('teacher'),north.token,{});
    assert.equal(restoredPermit.sceneKey,original.sceneKey);
    const retry=createSignalRTransport(api);
    try{
      await retry.connect(restoredPermit);
      const ack=await retry.request('submit',{messageId:retryPayload.messageId,ciphertext:retryPayload.ciphertext,iv:retryPayload.iv,fileIds:retryPayload.fileIds});
      assert.ok(ack.seq<=source.checkpoint.seq,'SignalR compacted receipt missing after restore');
      const view=await retry.request('replay',{after:0});
      assert.equal(view.head,source.head,'Retry duplicated a committed revision');
    }finally{retry.close();}
    const recovered=await page(north.token,'teacher','signalr');
    assert.deepEqual(await recovered.evaluate(editorSnapshot),snapshot);
    await download(recovered,'old-document.pdf',pdf);await download(recovered,'new-document.pdf',pdf);
    await draw(recovered,760,450);await count(recovered,11);await saved(recovered);
    const finalSnapshot=await recovered.evaluate(editorSnapshot);assert.notEqual(finalSnapshot.hash,snapshot.hash);
    await recovered.context().close();
    const fresh=await page(north.token,'teacher','signalr');
    assert.deepEqual(await fresh.evaluate(editorSnapshot),finalSnapshot);
    assert.deepEqual(errors,[]);
    console.log('PASS: actual full synthetic database pg_dump/restore after truncated backup rejection, compacted SignalR receipt deduplication, original/new files and full scene recovered through SignalR; fresh SignalR edit saved and reopened, Socket.IO return rejected.');
  }finally{
    if(dbStopped)execFileSync('docker',['start',dbContainer],{stdio:'pipe'});
    if(apiStopped)execFileSync('docker',['start',container],{stdio:'pipe'});
    if(browser)await browser.close();
    if(site)await site.close();
    if(legacy)await legacy.close();
    if(journal)await journal.close();
    if(restoreDatabase)execFileSync('docker',['exec',dbContainer,'dropdb','--if-exists','-U','platform_tests',restoreDatabase],{stdio:'pipe'});
    process.chdir(cwd);
  }
}
