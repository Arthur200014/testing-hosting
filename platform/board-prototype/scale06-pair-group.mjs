// Functional smoke only: one individual lesson and one group lesson, NOT a capacity profile.
// With the ordinary calendar test dependencies installed:
// TAS_BOARD_TEST_ONLY=1 TAS_SIGNALR_RT02_TEST_ONLY=1 TAS_SCALE06_PAIR_GROUP_ONLY=1 bash platform/scripts/calendar-real-browser.sh
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {editorSnapshot} from './browser-probes.mjs';
import {installInkObserver,waitForInkGate} from './scale06-ink-evidence.mjs';

const local='http://127.0.0.1:18081', site='http://127.0.0.1:8768';
const selector='[data-testid=board-preview-overlay] path';
const pens=[['Чёрное перо','#242631'],['Красное перо','#dc2626']];
const guid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);

export function requireCalendarFixture(env,head=()=>execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()){
  const flags=['TAS_BOARD_TEST_ONLY','TAS_SIGNALR_RT02_TEST_ONLY','TAS_SCALE06_PAIR_GROUP_ONLY'];
  const run=env.GITHUB_RUN_ID,sha=env.TAS_PAIR_GROUP_REVIEWED_SHA;
  const localRun=!env.GITHUB_ACTIONS&&!env.CI&&!run&&!sha;
  const isolatedJob=env.GITHUB_ACTIONS==='true'&&env.CI==='true'&&env.GITHUB_EVENT_NAME==='push'&&
    env.GITHUB_REPOSITORY==='Arthur200014/testing-hosting'&&env.GITHUB_RUN_ATTEMPT==='1'&&
    /^[1-9][0-9]+$/.test(run)&&/^[0-9a-f]{40}$/.test(sha)&&
    env.GITHUB_REF==='refs/heads/ci/scale06-pair-group-'+sha&&head()===sha;
  assert.ok((localRun||isolatedJob)&&flags.every(k=>env[k]==='1')&&
    new RegExp('^tas-calendar-browser-'+(run||'local')+'-[a-f0-9]{8}$').test(env.TAS_REAL_COMPOSE_PROJECT)&&
    env.TAS_REAL_API===local&&env.TAS_REAL_SITE==='http://127.0.0.1:8767'&&
    env.POSTGRES_DB==='platform_tests'&&env.POSTGRES_USER==='platform_tests','Dedicated local calendar fixture required');
  assert.ok(!Object.entries(env).some(([k,v])=>k.startsWith('TAS_')&&!flags.includes(k)&&
    (/(_ONLY|_LOAD|_GROUP|_BUDGET)$/.test(k)||k.startsWith('TAS_R207_'))&&['1','true'].includes(v)),
    'Incompatible test mode');
}

// Never treat a two-person subset of a group as an individual lesson.
export function selectLessons({accounts:{south,north},group,beforeLessons},southLessons){
  assert.equal(south.workspace,'tas-calendar-south');assert.equal(north.workspace,'tas-calendar-north');
  const ids=a=>a.map(s=>s.membershipId).sort();
  const pupils=[...ids(south.students),...ids(north.students)];
  assert.ok(south.students.length===1&&north.students.length===2&&pupils.every(guid)&&new Set(pupils).size===3);
  assert.ok(guid(south.item.id)&&guid(group.id)&&group.members.every(m=>m.isApproved===true));
  assert.deepEqual(ids(group.members),ids(north.students));
  const groups=beforeLessons.filter(l=>l.groupClassId===group.id);
  assert.equal(southLessons.length,1);assert.equal(groups.length,1);
  const [solo]=southLessons,[shared]=groups;
  assert.ok(guid(solo.id)&&guid(shared.id)&&solo.id!==shared.id);
  assert.equal(solo.individualClassId,south.item.id);assert.equal(solo.groupClassId,null);
  assert.equal(shared.individualClassId,null);
  assert.deepEqual(ids(solo.participants),ids(south.students));
  assert.deepEqual(ids(shared.participants),ids(north.students));
  return [solo.id,shared.id];
}

export function verifyJournal(view,scope,count){
  assert.ok(!view.checkpoint&&!view.more&&view.head===count&&view.frames.length===count,'Unexpected durable revision');
  assert.ok(view.frames.every((f,i)=>f.seq===i+1&&f.board===scope.board&&f.workspace===scope.workspace&&
    f.user&&f.messageId)&&new Set(view.frames.map(f=>f.user)).size===count,'Wrong room, author or sequence');
}

export function verifyScenes(scenes,count,connected=true){
  const summary=scenes.map((members,i)=>{
    const expected=i+2-(connected?0:1);
    assert.equal(members.length,expected);
    const {hash,strokes}=members[0];
    assert.match(hash,/^[a-f0-9]{64}$/);
    for(const s of members){
      assert.ok(s.status==='Сохранено'&&s.active===count&&s.deleted===0&&s.hash===hash&&
        s.strokes.length===count&&s.strokes.every(x=>x.type==='freedraw'&&x.color===pens[i][1]&&x.id));
      assert.deepEqual(s.strokes,strokes);
    }
    return {hash,ids:strokes.map(x=>x.id)};
  });
  assert.equal(summary.length,2);
  assert.equal(new Set(summary.flatMap(s=>s.ids)).size,count*2,'A stroke crossed rooms or was duplicated');
  if(count)assert.notEqual(summary[0].hash,summary[1].hash);
  return summary;
}

async function openMember(browser,room,member,errors){
  const {role,accessToken}=member;
  const context=await browser.newContext({viewport:{width:1100,height:800}});
  await context.route('**/*',route=>{
    const u=new URL(route.request().url());
    return [site,local].includes(u.origin)||['blob:','data:'].includes(u.protocol)?route.continue():route.abort();
  });
  const page=await context.newPage();member.page=page;
  page.on('pageerror',()=>errors.push('page'));page.on('crash',()=>errors.push('crash'));
  const permit=local+'/api/v1/'+role+'/board-prototype/lessons/'+room.lesson+'/permit';
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.url()===permit&&r.request().method()==='POST'),
    (async()=>{
      await page.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},
        {url:local,transport:'signalr',session:{apiBase:local,role,accessToken,lessonId:room.lesson}});
      await page.goto(site,{timeout:60000});
    })()
  ]);
  assert.equal(response.status(),200);
  const {board,workspace}=await response.json();
  assert.ok(board==='lesson-'+room.lesson.replaceAll('-','')&&/^[0-9a-f]{32}$/i.test(workspace));
  room.scope??={board,workspace};assert.deepEqual({board,workspace},room.scope);
  await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Сохранено');
}

async function readBoth(rooms,journal,count,connected=true){
  const scenes=await Promise.all(rooms.map(async room=>{
    const present=room.members.filter(m=>m.page);
    const snapshots=await Promise.all(present.map(async({page})=>{
      await page.waitForFunction(n=>document.querySelector('#status')?.textContent==='Сохранено'&&
        window.__BOARD_EDITOR?.getSceneElements().length===n,count,{timeout:30000});
      return {...await page.evaluate(editorSnapshot),strokes:await page.evaluate(()=>
        window.__BOARD_EDITOR.getSceneElements().map(e=>({id:e.id,type:e.type,color:e.strokeColor})))};
    }));
    verifyJournal(await journal.read(room.scope,0),room.scope,count);
    return snapshots;
  }));
  return verifyScenes(scenes,count,connected);
}

async function simultaneous(rooms,journal,writerIndex){
  const writers=rooms.map(r=>r.members[writerIndex].page),peers=[];
  for(const [i,r] of rooms.entries()){
    const writer=writers[i],[name,color]=pens[i];
    await writer.getByRole('button',{name,exact:true}).click();
    await writer.waitForFunction(c=>{
      const s=window.__BOARD_EDITOR.getAppState();
      return s.activeTool.type==='freedraw'&&s.currentItemStrokeColor===c;
    },color);
    for(const m of r.members){
      await m.page.locator(selector).first().waitFor({state:'detached',timeout:10000});
      if(m.page!==writer){await m.page.evaluate(installInkObserver,{selector,color});peers.push(m);}
    }
  }
  assert.equal(peers.length,3);
  const move=n=>Promise.all(writers.map((p,i)=>p.mouse.move(320+n*7,320+i*70+writerIndex*140+(n%3)*9)));
  await move(0);
  try{
    await Promise.all(writers.map(p=>p.mouse.down()));
    const start=Date.now();
    for(let n=1;n<=16;n++){await move(n);await delay(50);}
    const {failed}=await waitForInkGate(peers);
    if(failed)throw failed.error;
    const observed=await Promise.all(peers.map(({page})=>page.evaluate(()=>{
      const s=window.__S06_INK;s.observer.disconnect();return {updates:s.updates,foreign:s.foreign,first:s.first};
    })));
    assert.ok(observed.every(o=>!o.foreign&&o.updates>=2&&o.first>=start),'Missing or mixed moving stroke');
    if(writerIndex===0){
      // Drop one pupil per room BEFORE the final edit. Reopen clean contexts after commit.
      await Promise.all(rooms.map(async r=>{
        const m=r.members[1];await m.page.context().close();m.page=null;
        verifyJournal(await journal.read(r.scope,0),r.scope,0);
      }));
    }
    return observed.map(o=>o.updates);
  }finally{await Promise.all(writers.map(p=>p.mouse.up()));}
}

export async function runPairGroup(input){
  requireCalendarFixture(process.env);
  const {api,accounts:{north,south},call}=input;
  assert.equal(api,local);
  const lessons=selectLessons(input,await call('teacher/lessons',south.token));
  const rooms=[];
  for(const [i,a] of [south,north].entries()){
    const members=[{role:'teacher',accessToken:a.token}];
    for(const s of a.students){
      const login=await call('student-sessions',null,{workspace:a.workspace,code:s.inviteCode});
      assert.ok(guid(s.studentId)&&login.student?.id===s.studentId);
      members.push({role:'student',accessToken:login.accessToken});
    }
    rooms.push({lesson:lessons[i],members});
  }
  const tokens=rooms.flatMap(r=>r.members.map(m=>m.accessToken));
  assert.ok(tokens.every(Boolean)&&new Set(tokens).size===5);
  const {openSignalRCompatibilityFixture,switchSignalRFixtureWriter}=await import('./postgres.mjs');
  const {build,preview}=await import('vite'),{chromium}=await import('@playwright/test');
  const db=process.env.BOARD_TEST_DATABASE_URL,errors=[];
  const journal=await openSignalRCompatibilityFixture(db);
  let browser,server;
  try{
    await switchSignalRFixtureWriter(db,'socketio','signalr');
    const cwd=process.cwd();
    try{
      process.chdir(new URL('.',import.meta.url).pathname);
      await build({logLevel:'warn'});
      server=await preview({logLevel:'warn',preview:{host:'127.0.0.1',port:8768,strictPort:true}});
    }finally{process.chdir(cwd);}
    browser=await chromium.launch({headless:true});
    await Promise.all(rooms.flatMap(r=>r.members.map(m=>openMember(browser,r,m,errors))));
    assert.equal(browser.contexts().length,5);
    assert.notEqual(rooms[0].scope.workspace,rooms[1].scope.workspace);
    await readBoth(rooms,journal,0);
    const forward=await simultaneous(rooms,journal,0);
    assert.equal(browser.contexts().length,3);
    const committed=await readBoth(rooms,journal,1,false);
    await Promise.all(rooms.map(r=>openMember(browser,r,r.members[1],errors)));
    assert.equal(browser.contexts().length,5);
    assert.deepEqual(await readBoth(rooms,journal,1),committed);
    const reverse=await simultaneous(rooms,journal,1);
    const final=await readBoth(rooms,journal,2);
    assert.ok(committed.every((s,i)=>final[i].ids.includes(s.ids[0])));
    assert.deepEqual(errors,[]);
    console.log('SCALE06 PAIR_GROUP_FUNCTIONAL_ONLY',JSON.stringify({contexts:5,cleanRejoins:2,
      forward,reverse,durablePerRoom:2,loadProfile:'NOT_RUN'}));
  }finally{
    try{await browser?.close();}finally{try{server?.httpServer.close();}finally{await journal.close();}}
  }
}
