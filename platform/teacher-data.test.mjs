import test from 'node:test';
import assert from 'node:assert/strict';
import { teacherNeeds, teacherResourcePath, teacherMutationKeys, invalidateTeacherData, invalidateTeacherKeys, loadTeacherKey } from './teacher-data.mjs';

const freshState = () => ({ data: {}, loadedAt: {}, inflight: {}, generation: 0 });

test('opens Meleto class overview with five reads and loads other tabs on demand', async () => {
  const state = freshState(), calls = [];
  let time = 1000;
  const request = async path => { calls.push(path); return [path]; };
  const open = view => Promise.all(teacherNeeds[view].map(key =>
    loadTeacherKey(state, key, request, () => {}, false, () => time)));
  await open('overview');
  assert.deepEqual(calls.sort(), ['classes', 'groups', 'lessons', 'schedule-rules', 'students']);
  await open('results');
  assert.equal(calls.length, 10); // students already loaded; tests/mocks/practice are fetched now.
  await open('overview');
  assert.equal(calls.length, 10); // returning to a fresh tab uses memory cache.
  await Promise.all(teacherNeeds.overview.map(key =>
    loadTeacherKey(state, key, request, () => {}, true, () => time)));
  assert.equal(calls.length, 15); // explicit refresh reads only the active tab.
  time += 30001;
  await open('overview');
  assert.equal(calls.length, 20); // stale data is refreshed on the next visit.
});

test('old responses cannot overwrite data after session change or mutation', async () => {
  const state = freshState();
  let finishOld;
  const old = loadTeacherKey(state, 'students', () => new Promise(resolve => { finishOld = resolve; }), () => {});
  await Promise.resolve();
  invalidateTeacherData(state);
  const fresh = loadTeacherKey(state, 'students', async () => ['new'], () => {});
  finishOld(['old']);
  await Promise.all([old, fresh]);
  assert.deepEqual(state.data.students, ['new']);
  assert.equal(Object.keys(state.inflight).length, 0);
});

test('stale and forced refresh keep the last successful view until new data arrives', async () => {
  const state = freshState();
  let time = 1000;
  await loadTeacherKey(state, 'students', async () => ['initial'], () => {}, false, () => time);
  assert.deepEqual(state.data.students, ['initial']);

  time += 30001;
  let complete;
  const stale = loadTeacherKey(state, 'students', () => new Promise(resolve => { complete = resolve; }),
    () => {}, false, () => time);
  await Promise.resolve();
  assert.deepEqual(state.data.students, ['initial']);
  assert.equal(state.loadedAt.students, 1000);
  complete(['fresh']);
  await stale;
  assert.deepEqual(state.data.students, ['fresh']);
  assert.equal(state.loadedAt.students, time);

  let forceComplete;
  const forced = loadTeacherKey(state, 'students', () => new Promise(resolve => { forceComplete = resolve; }),
    () => {}, true, () => time);
  await Promise.resolve();
  assert.deepEqual(state.data.students, ['fresh']);
  forceComplete(['forced']);
  await forced;
  assert.deepEqual(state.data.students, ['forced']);
});

test('failed refresh leaves existing data on screen and permits retry', async () => {
  const state = freshState();
  let time = 1000;
  await loadTeacherKey(state, 'students', async () => ['cached'], () => {}, false, () => time);
  time += 30001;
  await assert.rejects(loadTeacherKey(state, 'students', () => Promise.reject(new Error('offline')),
    () => {}, false, () => time), /offline/);
  assert.deepEqual(state.data.students, ['cached']);
  assert.equal(state.loadedAt.students, 1000);
  assert.equal(Object.keys(state.inflight).length, 0);
  await loadTeacherKey(state, 'students', async () => ['recovered'], () => {}, false, () => time);
  assert.deepEqual(state.data.students, ['recovered']);
});


test('a successful mutation refetches only its modified resource instead of the whole tab', async () => {
  const state = freshState();
  const calls = [];
  const request = async path => { calls.push(path); return [path]; };
  await Promise.all(teacherNeeds.homework.map(key =>
    loadTeacherKey(state, key, request, () => {})));
  assert.equal(calls.length, 8); // includes groups for the recipient picker
  assert.deepEqual(teacherMutationKeys.nativeAssignForm, ['nativeAssignments']);
  assert.deepEqual(teacherMutationKeys.classForm, ['classes']);
  assert.deepEqual(teacherMutationKeys.classScheduleRuleForm, ['scheduleRules']);
  assert.deepEqual(teacherMutationKeys.nativeTaskForm, ['nativeTasks']);
  assert.deepEqual(teacherMutationKeys.lessonForm, ['lessons', 'assignments']);
  assert.deepEqual(teacherMutationKeys.lessonCorrectionForm, ['lessons']);
  assert.deepEqual(teacherMutationKeys.studentEditForm, ['students','classes','groups']);
  assert.deepEqual(teacherMutationKeys.subscriptionForm, ['subscriptions']);

  const cachedStudents = state.data.students;
  const cachedCatalog = state.data.catalog;
  invalidateTeacherKeys(state, teacherMutationKeys.nativeAssignForm);
  assert.strictEqual(state.data.students, cachedStudents);
  assert.strictEqual(state.data.catalog, cachedCatalog);
  assert.equal(state.data.nativeAssignments, undefined);
  await Promise.all(teacherNeeds.homework.map(key =>
    loadTeacherKey(state, key, request, () => {})));
  assert.equal(calls.length, 9); // 8 initial reads, only 1 after native assignment
  assert.equal(calls.at(-1), 'homework/native/assignments');
});

test('an old response cannot overwrite a targeted post-write refresh, but unrelated reads survive', async () => {
  const state = freshState();
  await loadTeacherKey(state, 'students', async () => ['student'], () => {});
  let resolveOld;
  const old = loadTeacherKey(state, 'nativeAssignments',
    () => new Promise(resolve => { resolveOld = resolve; }), () => {});
  await Promise.resolve();
  invalidateTeacherKeys(state, ['nativeAssignments']);
  const current = loadTeacherKey(state, 'nativeAssignments', async () => ['new assignment'], () => {});
  resolveOld(['obsolete']);
  await Promise.all([old, current]);
  assert.deepEqual(state.data.nativeAssignments, ['new assignment']);
  assert.deepEqual(state.data.students, ['student']);
  assert.equal(Object.keys(state.inflight).length, 0);
  invalidateTeacherData(state);
  assert.equal(Object.keys(state.data).length, 0);
  assert.equal(Object.keys(state.keyVersions).length, 0);
});


test('group cache keys use scoped endpoint and reject stale post-write responses', async () => {
  const { groupHomeworkKey, teacherResourcePath } = await import('./teacher-data.mjs');
  const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', other='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const key=groupHomeworkKey(id), state=freshState();
  assert.equal(teacherResourcePath(key),'groups/'+id+'/homework');
  assert.throws(()=>teacherResourcePath('groupHomework:../students'));
  let resolveOld;
  const old=loadTeacherKey(state,key,()=>new Promise(resolve=>resolveOld=resolve),()=>{});
  await Promise.resolve();
  await loadTeacherKey(state,groupHomeworkKey(other),async()=>['other'],()=>{});
  invalidateTeacherKeys(state,[key]);
  await loadTeacherKey(state,key,async()=>['saved'],()=>{});
  resolveOld(['old']); await old;
  assert.deepEqual(state.data[key],['saved']);
  assert.deepEqual(state.data[groupHomeworkKey(other)],['other']);
  invalidateTeacherData(state);
  assert.equal(state.data[key],undefined);
});


test('individual class and lesson have separate scoped cache routes',async()=>{
 const {contextHomeworkKey,teacherResourcePath}=await import('./teacher-data.mjs');
 const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',lessonId='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 assert.equal(teacherResourcePath(contextHomeworkKey({id,kind:'individual'})),'classes/'+id+'/homework');
 assert.equal(teacherResourcePath(contextHomeworkKey({id,kind:'group'},{id:lessonId})),'lessons/'+lessonId+'/homework');
});

test('pupil work cache separates membership, page and results; invalidation rejects stale grades',async()=>{
 const {teacherResourcePath}=await import('./teacher-data.mjs');
 const id='11111111-1111-1111-1111-111111111111',key='studentHomework:'+id+':tasks:1',state=freshState();
 assert.equal(teacherResourcePath(key),'students/'+id+'/homework?page=1&results=false');
 assert.equal(teacherResourcePath('studentHomework:'+id+':results:0'),'students/'+id+'/homework?page=0&results=true');
 assert.throws(()=>teacherResourcePath('studentHomework:../students:tasks:0'));
 assert.throws(()=>teacherResourcePath('studentHomework:'+id+':tasks:-1'));
 let done;const old=loadTeacherKey(state,key,()=>new Promise(r=>{done=r}),()=>{});await Promise.resolve();
 invalidateTeacherKeys(state,[key]);await loadTeacherKey(state,key,async()=>({items:[{scorePercent:0}]}),()=>{});done({items:[]});await old;
 assert.equal(state.data[key].items[0].scorePercent,0);
});


test('initial failed board reads expose an error and a successful retry clears it', async () => {
  const state = freshState();
  const denied = Object.assign(new Error('Board workspace denied'), {status:404});
  let updates = 0;
  await assert.rejects(loadTeacherKey(state, 'classes', async () => { throw denied; },
    () => { updates++; }), /denied/);
  assert.equal(state.loadErrors.classes, denied);
  assert.equal(Object.hasOwn(state.data, 'classes'), false);
  assert.equal(updates, 1);
  await loadTeacherKey(state, 'classes', async () => [], () => { updates++; });
  assert.equal(state.loadErrors.classes, undefined);
  assert.deepEqual(state.data.classes, []);
  assert.equal(updates, 2);
});

test('late failures cannot contaminate another session or replace post-mutation results', async () => {
  const state = freshState();
  for (const reset of [() => invalidateTeacherData(state), () => invalidateTeacherKeys(state, ['classes'])]) {
    let fail;
    const pending = loadTeacherKey(state, 'classes', () => new Promise((_, reject) => { fail = reject; }),
      () => { throw new Error('Stale error update'); });
    await Promise.resolve();
    reset();
    await loadTeacherKey(state, 'classes', async () => [], () => {});
    const rejection = assert.rejects(pending, /old request/);
    fail(new Error('old request'));
    await rejection;
    assert.deepEqual(state.data.classes, []);
    assert.equal(state.loadErrors.classes, undefined);
    invalidateTeacherKeys(state, ['classes']);
  }
});


test('published cabinet entry keeps share links and uses the hosted same-origin editor', async () => {
  const {readFile} = await import('node:fs/promises');
  const {runInNewContext} = await import('node:vm');
  for (const role of ['teacher', 'student']) {
    const html = await readFile(new URL('./' + role + '.html', import.meta.url), 'utf8');
    const entry = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    for (const origin of ['https://arthur200014.github.io', 'http://127.0.0.1:8766',
      'https://arthur200014-testing-hosting-8c4e.twc1.net']) {
      let target;
      const location = {origin, pathname:'/testing-hosting/platform/' + role + '.html',
        search:'?source=lesson', hash:'#board=11111111-1111-4111-8111-111111111111',
        replace(value) { target = value; }};
      runInNewContext(entry, {location});
      assert.equal(target, origin === 'https://arthur200014.github.io'
        ? 'https://arthur200014-testing-hosting-8c4e.twc1.net/board-pilot/cabinet/' + role + '.html' + location.search + location.hash
        : undefined);
    }
  }
});

test('board catalog lists only standalone owner records with true preview and modification time', async () => {
  const {personalBoardEntries,renderBoardCards}=await import('./board-catalog-ui.mjs');
  const id=n=>`11111111-1111-4111-8111-11111111111${n}`;
  const base={individualClassId:null,groupClassId:null,lessonId:null,hasPreview:false,updatedAt:'2026-12-25T10:00:00Z'};
  const entries=personalBoardEntries([
    {...base,id:id(1),title:'Ранние заметки',updatedAt:'2026-12-24T10:00:00Z'},
    {...base,id:id(2),title:'Личная доска',hasPreview:true},
    {...base,id:id(3),title:'Доска класса',individualClassId:id(7)},
    {...base,id:id(4),title:'Доска группы',groupClassId:id(8)},
    {...base,id:id(5),title:'Доска занятия',lessonId:id(9)},
    {id:id(6),title:'Неясное назначение'},
  ]);
  assert.deepEqual(entries.map(row=>row.id),[id(2),id(1)]);
  const cards=renderBoardCards(entries,{search:''},String);
  assert.deepEqual(teacherNeeds.boards,['personalBoards']);
  assert.equal(teacherResourcePath('personalBoards'),'board-prototype/boards?personal=true');
  assert.equal((cards.match(/data-open-independent-board=/g)||[]).length,2);
  assert.equal((cards.match(/data-personal-board-preview=/g)||[]).length,1);
  assert.match(cards,/<time datetime="2026-12-25T10:00:00.000Z">Изменено /);
  assert.doesNotMatch(cards,/data-open-(?:class|lesson)-board=|Доска класса|Доска группы|Доска занятия|Неясное назначение/);
  const filtered=renderBoardCards(entries,{search:'ранние'},String);
  assert.match(filtered,/Ранние заметки/);
  assert.doesNotMatch(filtered,/Личная доска|data-personal-board-preview/);
});

test('browser session restores once and ignores a late response after logout', async () => {
  const {createBrowserSession} = await import('./browser-session.mjs');
  const originalFetch = globalThis.fetch, originalLocation = globalThis.location;
  globalThis.location = {origin:'https://session.example.invalid'};
  const session = createBrowserSession(globalThis.location.origin, 'teacher');
  let complete, calls = 0, restored = 0;
  session.watch(() => restored++, () => {});
  globalThis.fetch = async () => { calls++; return new Promise(resolve => { complete = resolve; }); };
  try {
    const first = session.restore(), same = session.restore();
    assert.equal(first, same);
    assert.equal(calls, 1);
    session.stop();
    complete({ok:true,status:200,json:async () => ({accessToken:'late',expiresAt:new Date(Date.now()+300000).toISOString()})});
    assert.equal(await first, null);
    assert.equal(restored, 0);
    globalThis.fetch = async (_, options) => {
      assert.equal(options.credentials, 'same-origin');
      return {ok:true,status:200,json:async () => ({accessToken:'fresh',expiresAt:new Date(Date.now()+300000).toISOString()})};
    };
    assert.equal((await session.restore()).accessToken, 'fresh');
    assert.equal(restored, 1);
    session.accept({teacherId:'teacher-a',workspaceId:'a',expiresAt:new Date(Date.now()+300000).toISOString()});
    let ended = false;
    session.watch(() => assert.fail('A different account cannot replace the active account'), () => { ended = true; });
    assert.equal(await session.restore(), null);
    assert.equal(ended, true);
  } finally {
    session.stop();
    globalThis.fetch = originalFetch;
    if (originalLocation === undefined) delete globalThis.location; else globalThis.location = originalLocation;
  }
});

test('cabinet keeps sign-in hidden through initialization and a retry', async () => {
  const {startCabinetSession} = await import('./browser-session.mjs');
  const loading = {hidden:false}, status = {textContent:''}, login = {hidden:true};
  const retry = {hidden:true, addEventListener(_, handler) {this.click = handler;}};
  const session = {accessToken:'test'};
  let attempt = 0;
  let fail;
  const restore = () => ++attempt === 1
    ? new Promise((_, reject) => {fail = reject;}) : Promise.resolve(session);
  const result = [];
  const startup = startCabinetSession({restore}, {loading,status,retry,login,enter:value=>result.push(value)});
  assert.equal(login.hidden,true);
  assert.equal(loading.hidden,false);
  fail(new Error('Offline'));
  await startup;
  assert.equal(login.hidden,true);
  assert.equal(retry.hidden,false);
  await retry.click();
  assert.deepEqual(result,[session]);
  assert.equal(login.hidden,true);
  assert.equal(loading.hidden,true);
  await startCabinetSession({restore:async()=>null}, {loading,status,retry,login,enter:() => assert.fail()});
  assert.equal(login.hidden,false);
});


test('calendar-only cache bounds old API responses, never substitutes full history, invalidates all ranges and rejects late navigation results',async()=>{
  const {calendarReadKeys}=await import('./teacher-calendar.mjs');
  const {teacherResourcePath,pruneCalendarReads}=await import('./teacher-data.mjs');
  const state=freshState();const [key]=calendarReadKeys('2026-11-18','2026-11-18','2026-11-18');
  const [next]=calendarReadKeys('2027-02-18','2027-02-18','2027-02-18');
  const rows=[{id:'old',lessonAt:'2020-01-01T00:00Z'},{id:'now',lessonAt:'2026-11-18T12:00Z'}];
  assert.match(teacherResourcePath(key),/^lessons\?from=.+&to=.+$/);
  await loadTeacherKey(state,key,async()=>rows,()=>{});assert.deepEqual(state.data[key],[rows[1]]);assert.equal(state.data.lessons,undefined);
  await loadTeacherKey(state,'lessons',async()=>rows,()=>{});assert.deepEqual(state.data.lessons,rows);
  let finish;const late=loadTeacherKey(state,key,()=>new Promise(r=>finish=r),()=>{},true);await Promise.resolve();
  pruneCalendarReads(state,[next]);finish(rows);await late;assert.equal(state.data[key],undefined);assert.deepEqual(state.data.lessons,rows);
  await loadTeacherKey(state,next,async()=>rows,()=>{});invalidateTeacherKeys(state,['lessons']);assert.equal(state.data[next],undefined);assert.equal(state.data.lessons,undefined);
});


test('mixed catalog falls back only to complete legacy sources, not material-only pages',async()=>{
 const state=freshState(),key='libraryCatalog::mixed:',calls=[];
 const request=async path=>{calls.push(path);return path.includes('mixed=true')?{items:[{id:'partial'}],totals:[],nextCursor:null}:path==='materials'?[{id:'full'}]:[{id:'task'}];};
 await loadTeacherKey(state,key,request,()=>{});assert.deepEqual(state.data[key],{legacyMixed:true,materials:[{id:'full'}],tasks:[{id:'task'}]});assert.equal(state.data.materials,undefined);assert.equal(calls.length,3);
 invalidateTeacherKeys(state,['nativeTasks']);assert.equal(state.data[key],undefined);
});


test('dashboard compact caches normalize legacy arrays and invalidate on writes without replacing full resources',async()=>{
 const state=freshState(),key='homeDebts:2030-06-02';
 const fullStudents=[{membershipId:'one',studentName:'A',notes:'private full row'}];
 const invoices=[{membershipId:'one',studentName:'A',amount:100,paid:20,dueOn:'2030-06-01'},{membershipId:'one',studentName:'A',amount:50,paid:0,dueOn:'2030-06-01'},{membershipId:'two',studentName:'B',amount:100,paid:0,dueOn:'2030-06-02'},{membershipId:'three',studentName:'C',amount:100,paid:0,dueOn:'2030-05-01',cancelledAt:'2030-05-02'}];
 await loadTeacherKey(state,'homeStudents',async()=>fullStudents,()=>{});
 await loadTeacherKey(state,key,async()=>invoices,()=>{});
 assert.deepEqual(state.data.homeStudents,[{membershipId:'one',studentName:'A'}]);
 assert.deepEqual(state.data[key],{day:'2030-06-02',total:1,items:[{membershipId:'one',name:'A',amount:130}]});
 assert.equal(state.data.students,undefined);assert.equal(state.data.invoices,undefined);
 invalidateTeacherKeys(state,['students']);assert.equal(state.data.homeStudents,undefined);assert.equal(state.data[key],undefined);
 await loadTeacherKey(state,key,async()=>({day:'2030-06-02',total:0,items:[]}),()=>{});
 invalidateTeacherKeys(state,['invoices']);assert.equal(state.data[key],undefined);
 await assert.rejects(loadTeacherKey(state,key,async()=>({day:'2030-06-03',total:0,items:[]}),()=>{}));
});
