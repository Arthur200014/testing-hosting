import test from 'node:test';
import assert from 'node:assert/strict';
import {createStereoTasAdapter} from './stereo-tas-adapter.mjs';
const scope='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
function fixture(history=[]){
 const listeners=new Set(),sent=[];
 const channel={session:{id:scope,materialId:'ege-task14-stereo-mini-v1',mode:'personal'},role:'student',subscribe(stream,fn){assert.equal(stream,'personal');listeners.add(fn);for(const e of history)fn(e);return()=>listeners.delete(fn);},onStatus(fn){fn({state:'ready'});return()=>{};},async send(stream,kind,target,value){sent.push({stream,kind,target,value});return {revision:sent.length};}};
 return {channel,sent,receive:e=>{for(const fn of listeners)fn(e);}};
}
test('real stereo adapter keeps navigation and learner work in personal stream; rejects other paths',async()=>{
 const f=fixture(),a=createStereoTasAdapter({channel:f.channel,initialPage:1});
 await a.transport.update('state',{page:2,section:0});
 await a.transport.set('state/cameras/2A',{angle:33,tilt:0});
 await assert.rejects(a.transport.set('state/players/a',{}));
 assert.deepEqual(f.sent.map(x=>[x.stream,x.kind,x.target]),[['personal','page','stereo:navigation'],['personal','camera','stereo:camera:2A']]);
 f.receive({kind:'page',target:'stereo:navigation',value:'task:2:section:0'});
 assert.equal(a.initialState().page,2);a.dispose();
});
test('cold replay delivers ink and navigation before existing drawing engine subscribes',()=>{
 const f=fixture([{kind:'page',target:'stereo:navigation',value:'task:2:section:0'},
 {kind:'ink',target:'stroke:'+id,value:{id,scope,surface:'task-2-A-sheet',author:'student-A',color:'#123456',width:4,at:1,rev:1,done:false,count:1,'points/0':[12,13]}},
 {kind:'ink',target:'stroke:'+id,value:{rev:2,done:true,count:2,'points/1':[20,30]}}]);
 const a=createStereoTasAdapter({channel:f.channel,initialPage:1});
 const received=[];a.transport.subscribeChildAdded('ink-v2/'+scope,s=>received.push(s.val()));
 assert.equal(a.initialState().page,2);assert.equal(received.length,1);assert.equal(received[0].done,true);assert.deepEqual(received[0].points['1'],[20,30]);
 f.receive({kind:'ink',target:'stroke:'+id,value:{rev:3,id,scope,surface:'task-2-A-sheet',deleted:true}});
 const after=[];a.transport.subscribeChildAdded('ink-v2/'+scope,s=>after.push(s.val()));assert.equal(after[0].deleted,true);a.dispose();
});


test('shared paired stereo uses server slots; navigation and reveal are teacher controlled, learner work private',async()=>{
 const sent=[],listeners=new Map();
 const channel={session:{id:scope,materialId:'ege-task14-stereo-mini-v1',mode:'shared',participantCount:2,participantSlot:2},role:'student',
  subscribe(stream,fn){listeners.set(stream,fn);return()=>listeners.delete(stream);},
  onStatus(fn){fn({state:'ready'});return()=>{};},
  async send(stream,kind,target,value){sent.push({stream,kind,target,value});return {revision:sent.length};}};
 const a=createStereoTasAdapter({channel,initialPage:1});
 assert.equal(a.slot,2);assert.equal(a.member,'student-B');assert.equal(a.initialState().limit,2);
 await assert.rejects(a.transport.update('state',{page:2}),/Teacher controls/);
 await assert.rejects(a.transport.update('state/reveals',{'1B':true}));
 await a.transport.set('state/work/1B',{task:1,revision:'r',selected:0,chain:[],points:{}});
 assert.equal(sent[0].stream,'personal');
 await a.transport.set('state/cameras/1B',{angle:17,tilt:2});assert.equal(sent[1].stream,'shared');
 listeners.get('shared')({kind:'page',target:'stereo:navigation',value:'task:2:section:all'});
 listeners.get('shared')({kind:'reveal',target:'stereo:reveal:2B',value:true});
 assert.equal(a.initialState().page,2);assert.equal(a.initialState().reveals['2B'],true);
 listeners.get('shared')({kind:'object',target:'stereo:work:2A',value:{task:2,revision:'r',selected:0,chain:[],points:{}}});
 assert.deepEqual(a.initialState().work,{});
 a.dispose();
});

test('teacher-led stereo routes own drawings privately and teacher demonstrations to shared stream',async()=>{
 const sent=[],listeners=new Map();
 const channel={session:{id:scope,materialId:'ege-task14-stereo-mini-v1',mode:'teacher-led',participantCount:1,participantSlot:1},role:'student',
  subscribe(stream,fn){listeners.set(stream,fn);return()=>listeners.delete(stream);},onStatus(){return()=>{};},
  async send(stream,kind,target,value){sent.push({stream,kind,target,value});return {revision:1};}};
 const student=createStereoTasAdapter({channel,initialPage:1});
 await student.transport.set('state/cameras/1A',{angle:17,tilt:2});assert.equal(sent[0].stream,'personal');
 await assert.rejects(student.transport.set('state/method',{page:1,open:true,phase:0,height:.5}));student.dispose();
 const teacher=createStereoTasAdapter({channel:{...channel,role:'teacher',session:{...channel.session,participantSlot:0}},initialPage:1});
 await teacher.transport.update('state',{page:2});await teacher.transport.update('state/reveals',{'2A':true});
 assert.deepEqual(sent.slice(1).map(x=>[x.stream,x.kind]),[['shared','page'],['shared','reveal']]);
 teacher.dispose();
});


test('teacher live paired projection attributes private work to the correct seat',()=>{
 const listeners=new Map(),channel={role:'teacher',session:{id:scope,materialId:'ege-task14-stereo-mini-v1',mode:'shared',participantCount:2,participantSlot:0},
  capabilities:{streams:['shared','participant:1','participant:2']},subscribe(stream,fn){listeners.set(stream,fn);return()=>listeners.delete(stream);},onStatus(){return()=>{};}};
 const a=createStereoTasAdapter({channel,initialPage:1});
 const event={kind:'object',target:'stereo:work:1B',value:{task:2,revision:'r',selected:0,chain:[],points:{}}};
 listeners.get('participant:1')(event);assert.deepEqual(a.initialState().work,{});
 listeners.get('participant:2')(event);assert.equal(a.initialState().work['1B'].actor,'student-B');a.dispose();
});

test('one-to-one shared stereo draft projects without resending or exposing graded work',async()=>{
 const clients=[],sent=[];
 function make(role,mode){
  const listeners=new Map();
  const channel={role,session:{id:scope,materialId:'ege-task14-stereo-mini-v1',mode,participantCount:1,participantSlot:1},
   subscribe(stream,fn){listeners.set(stream,fn);return()=>listeners.delete(stream);},onStatus(){return()=>{};},
   async send(stream,kind,target,value){sent.push({stream,kind,target,value});
    if(stream==='shared')for(const client of clients)client.get(stream)?.({kind,target,value});
    return {revision:sent.length};
   }};
  clients.push(listeners);return createStereoTasAdapter({channel,initialPage:1});
 }
 const teacher=make('teacher','shared'),student=make('student','shared'),solo=make('student','personal');
 const draft={task:1,step:0,text:'3√2/',revision:'draft-first'};
 await student.transport.set('state/drafts/1A',draft);
 assert.deepEqual(teacher.initialState().drafts['1A'],draft);
 assert.deepEqual(solo.initialState().drafts,{});
 await teacher.transport.set('state/drafts/1A',{...draft,text:'',revision:'clear'});
 assert.equal(student.initialState().drafts['1A'].text,'');
 await assert.rejects(solo.transport.set('state/drafts/1A',draft));
 await assert.rejects(student.transport.set('state/drafts/1A',{...draft,text:'0'.repeat(129)}));
 await student.transport.set('state/work/1A',{task:1,revision:'graded',selected:0,chain:[],points:{},feedback:{ok:false}});
 assert.equal(sent.at(-1).stream,'personal');
 assert.deepEqual(teacher.initialState().work,{});
 assert.equal(sent.length,3);
 for(const a of [teacher,student,solo])a.dispose();
});

// Opt in only in the isolated guide job, which provides the pinned SDK, JAR and
// Chromium. The adapter unit suite above must still work without those tools.
if (process.env.STEREO_EMULATOR_DIR) test('standalone #14: shared solo and lesson controls, paired work and overlays', {timeout: 260000}, async t => {
  const {spawn} = await import('node:child_process');
  const {randomUUID} = await import('node:crypto');
  const {readFile} = await import('node:fs/promises');
  const {join} = await import('node:path');
  const {setTimeout: sleep} = await import('node:timers/promises');
  const {chromium} = await import('playwright');
  const deps = process.env.STEREO_EMULATOR_DIR, port = 19014;
  const origin = 'http://127.0.0.1:8714', root = origin + '/testing-hosting/';
  const url = root + 'EGA/14/stereo-mini.html', base = 'http://127.0.0.1:' + port;
  const ns = 'demo-stereo-' + randomUUID().slice(0, 8);
  const html = await readFile('EGA/14/stereo-mini.html', 'utf8');
  assert.equal(html.match(/interactive-lesson-runtime\.js/g)?.length, 1, 'Expected one shared import');
  const fixture = html.replace(/CONFIG=\{[^;]*\};/, 'CONFIG=' + JSON.stringify({
    projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com'
  }) + ';');
  assert.ok(fixture !== html && !fixture.includes('.firebasedatabase.app'), 'No live DB config allowed');
  const api = (await readFile('shared/interactive/v1/platform-api.js', 'utf8'))
    .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '" + origin + "/validate'");
  assert.ok(api.includes(origin + '/validate'));
  const emulator = spawn('java', ['-jar', join(deps, 'firebase-database-emulator-v4.11.2.jar'),
    '--host', '127.0.0.1', '--port', String(port)], {stdio:'inherit'});
  let browser;
  t.after(async () => { try { await browser?.close(); } finally { emulator.kill(); } });
  async function db(path) {
    const response = await fetch(base + '/sharedInteractives/ege-task14-stereo-mini-v1/' + path + '.json?ns=' + ns,
      {signal:AbortSignal.timeout(3000)});
    assert.equal(response.status, 200);
    return response.json();
  }
  async function until(query, label) {
    for (let i=0; i<(label==="RTDB startup"?350:100); i++) {
      if (await query()) return;
      await sleep(100);
    }
    throw Error('Timed out: ' + label);
  }
  const pointer = 'active-lesson/state/id';
  await until(async () => {
    assert.equal(emulator.exitCode, null);
    try { return await db(pointer) === null; } catch { return false; }
  }, 'RTDB startup');
  browser = await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM || undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const errors = [], remoteRequests = [], verified = [], names = {PUPIL1:'Тест Первый', PUPIL2:'Тест Второй', PUPIL3:'Тест Третий'};
  async function visit(tas = false) {
    const context = await browser.newContext({
      // The Playwright service-worker blocker itself throws in an opaque sandbox.
      // TAS gets a clean context and allow-scripts only, matching the real frame.
      serviceWorkers:tas ? 'allow' : 'block', viewport:{width:1440,height:900}, reducedMotion:'reduce'
    });
    context.setDefaultTimeout(9000);
    await context.addInitScript(port => { window.__INTERACTIVE_RTDB_EMULATOR__ = {host:'127.0.0.1', port}; }, port);
    await context.route('**/*', async r => {
      const u = new URL(r.request().url()), name = u.pathname.slice('/testing-hosting/'.length);
      const js = body => r.fulfill({contentType:'text/javascript', headers:{'Access-Control-Allow-Origin':'*'}, body});
      if (u.origin===base && !tas) { remoteRequests.push('RTDB'); return r.continue(); }
      if (u.origin==='https://www.gstatic.com') remoteRequests.push('Firebase SDK');
      if (tas && name.endsWith('/interactive-lesson-runtime.js')) errors.push('TAS loaded legacy runtime');
      if (u.origin+u.pathname===url) return r.fulfill({contentType:'text/html', body:fixture});
      if (u.href.startsWith(root) && /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name))
        return js(name.endsWith('/platform-api.js') ? api : await readFile(name));
      if (!tas && /^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps, u.pathname.split('/').pop())));
      if (!tas && u.origin===origin && u.pathname==='/validate' && r.request().method()==='GET') {
        const callback = u.searchParams.get('callback'), code = u.searchParams.get('code');
        if (/^[A-Za-z_]\w*$/.test(callback) && u.searchParams.get('action')==='validateStudent') {
          if (code==='INVALID') return js(callback + '({"ok":false,"error":"Код не найден"});');
          if (Object.hasOwn(names,code)) {
            verified.push(code);
            return js(callback + '(' + JSON.stringify({ok:true,student:{studentId:'id-'+code,studentName:names[code]}}) + ');');
          }
        }
      }
      errors.push(u.origin === origin ? u.pathname : u.hostname);
      return r.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.name));
    page.on('websocket', ws => {
      remoteRequests.push('WebSocket');
      if (tas || !ws.url().startsWith('ws://127.0.0.1:' + port + '/')) errors.push('websocket');
    });
    await page.goto(url + (tas ? '?tas=1' : ''));
    return page;
  }
  const action = (p,name) => p.locator('#lessonActions').getByRole('button', {name,exact:true}).click();
  const ready = p => p.locator('#sessionPanel').waitFor();
  const taskWidth = p => p.locator('#task').evaluate(n => n.getBoundingClientRect().width);
  async function joinLesson(page, code) {
    await page.locator('#joinFab').click();
    await action(page, 'Войти как ученик');
    assert.equal(await page.locator('#studentCode').getAttribute('type'), 'password');
    await page.locator('#studentCode').fill(code);
    await action(page, 'Подключиться');
  }
  async function host(limit) {
    await teacher.locator('#joinFab').click();
    await action(teacher, 'Войти как учитель');
    if (limit) await teacher.locator('#lessonModal[open] #roomLimit').selectOption(String(limit));
    if (limit===2) assert.deepEqual(remoteRequests, [], 'Solo and teacher setup must not require Firebase');
    await action(teacher, limit ? 'Создать урок' : 'Восстановить урок');
    await ready(teacher);
  }
  async function stroke(p) {
    await p.locator('[data-board-tool="pen"]').click();
    const box = await p.locator('#inkA').boundingBox();
    const x = box.x + box.width/2, y = box.y + 100;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x+100, y+80, {steps:10});
    await p.mouse.up();
    await p.locator('#inkA path').first().waitFor({state:'attached'});
  }
  const teacher = await visit(), a = await visit(), b = await visit();
  await a.setViewportSize({width:320,height:568});
  await a.reload();
  await a.locator('#boardCollapse').waitFor();
  assert.equal(await a.locator('#boardCollapse').getAttribute('aria-expanded'), 'false');
  await a.locator('#boardCollapse').click();
  await a.locator('#boardTools').waitFor();
  await a.locator('#joinFab').click();
  await a.locator('#lessonModal[open]').waitFor();
  await a.keyboard.press('Escape');
  await a.setViewportSize({width:1440,height:900});
  await teacher.locator('#boardToolbar').waitFor();
  assert.equal(await teacher.locator('#room-dialog,#shared-launch,.ink-tools').count(), 0, 'Legacy controls remain');
  assert.equal(await teacher.locator('#sessionPanel').isVisible(), false);
  const soloWidth = await taskWidth(teacher);
  const collapse = teacher.locator('#boardCollapse');
  await collapse.click();
  assert.equal(await teacher.locator('#boardTools').isVisible(), false);
  await collapse.press('Enter');
  await teacher.locator('#boardTools').waitFor();
  assert.equal(await taskWidth(teacher), soloWidth);
  await teacher.locator('#boardColor').fill('#126752');
  await teacher.locator('#boardWidth').fill('8');
  await stroke(teacher);
  await stroke(teacher);
  const marks = teacher.locator('#inkA path[stroke="#126752"][stroke-width="8"]');
  assert.equal(await marks.count(), 2);
  await teacher.keyboard.press('Control+z');
  assert.equal(await marks.count(), 1, 'One shortcut must undo exactly one stroke');
  await teacher.locator('#boardUndo').click();
  await teacher.locator('#inkA path').first().waitFor({state:'detached'});
  await stroke(teacher);
  teacher.once('dialog', d=>d.accept());
  await teacher.locator('#boardClear').click();
  await teacher.locator('#inkA path').first().waitFor({state:'detached'});
  await teacher.locator('[data-board-tool="cursor"]').click();
  assert.equal(await db(pointer), null);
  assert.deepEqual(verified, []);
  assert.deepEqual(remoteRequests, [], 'Solo must not open a Firebase connection or require its SDK');
  await host(2);
  await teacher.locator('#variantB').waitFor();
  const room = await db(pointer), state = () => db(room + '/state');
  assert.equal((await state()).limit, 2);
  await joinLesson(a, 'INVALID');
  await a.locator('#lessonMessage.bad').filter({hasText:/код/i}).waitFor();
  assert.equal((await state()).players, undefined);
  await a.locator('#studentCode').fill('PUPIL1');
  await a.locator('#studentCode').press('Enter');
  await ready(a);
  await joinLesson(b, 'PUPIL2');
  await ready(b);
  await teacher.locator('#sessionCount').filter({hasText:'2/2'}).waitFor();
  const seats = async () => Object.values(await db(room + '/members')).map(m=>m.seat).sort();
  assert.deepEqual(await seats(), ['A','B','teacher']);
  await teacher.locator('#sessionMembers').filter({hasText:/Ученик А.*Ученик Б/}).waitFor();
  const third = await visit();
  await joinLesson(third, 'PUPIL3');
  await third.locator('#lessonMessage.bad').filter({hasText:/мест|занят|заполн/i}).waitFor();
  assert.equal(await third.locator('#sessionPanel').isVisible(), false);
  assert.deepEqual(verified, ['PUPIL1','PUPIL2','PUPIL3']);
  assert.deepEqual(Object.values((await state()).players).map(p=>p.slot).sort(), [1,2]);
  assert.equal(await taskWidth(a), soloWidth);
  for (const p of [teacher,a,b]) {
    assert.equal(await p.locator('#joinFab').isVisible(), false);
    assert.equal(await p.locator('#boardToolbar').count(), 1);
    assert.equal(await p.locator('#lessonModal').count(), 1);
    await p.locator('#boardToolbar').waitFor();
    assert.equal(await p.locator('#boardClear').isVisible(), p===teacher);
    assert.equal(await p.locator('#next').isEnabled(), p===teacher);
  }
  // Distinct A/B answers, projected on the teacher's two panels.
  await a.locator('#answers [data-o="0"]').click();
  await b.locator('#answers [data-o="1"]').click();
  await teacher.locator('#feedback.ok').waitFor();
  await teacher.locator('#variantProgress').filter({hasText:/выбрано/}).waitFor();
  await until(async () => Object.values((await state()).players).every(p=>!p.claim), 'confirm occupied seats');
  const {work, players} = await state();
  for (const [key,slot] of [['1A',1],['1B',2]]) {
    assert.equal(players[work[key].actor].slot, slot);
    assert.equal(typeof work[key].feedback.ok, 'boolean');
  }
  assert.notEqual(work['1A'].task, work['1B'].task);

  // Number input must share partial text and a clear, before an answer can
  // be graded. Keep both editors in their actual native input controls.
  const goToTask=async n=>{
    const jump=teacher.locator('#jumper'),option=jump.locator('option').filter({hasText:new RegExp('^Задача '+n+'(?:$|\\s)')});
    await jump.selectOption(await option.getAttribute('value'));
    await a.locator('#tasknum').filter({hasText:new RegExp('задача '+n+'$')}).waitFor();
  };
  await goToTask(123);
  await a.locator('[data-step-choice="0"]').click();
  await teacher.locator('#step-next').click();
  await a.locator('#step-number').waitFor();
  await teacher.locator('#step-number').focus();
  await a.locator('#step-number').fill('3√2/');
  await teacher.waitForFunction(()=>document.querySelector('#step-number')?.value==='3√2/');
  await teacher.locator('#step-number').fill('');
  await a.waitForFunction(()=>document.querySelector('#step-number')?.value==='');
  await goToTask(1);
  const workAfterDraft=(await state()).work;

  // On pupil B's single sheet, ink must go to the teacher's second panel only.
  // A clean export is teacher-only. The ordinary notes export must
  // keep the two pupils' written work separate, even in a paired lesson.
  const menu=async(page,id)=>{
    await page.locator('#lesson-menu summary').click();
    await page.locator(id).click();
  };
  async function pdf(page,id,count) {
    const [download]=await Promise.all([
      page.waitForEvent('download',{timeout:100000}),menu(page,id)
    ]);
    const bytes=await readFile(await download.path());
    const body=bytes.toString('latin1');
    assert.ok(body.startsWith('%PDF-1.') && body.endsWith('%%EOF\n'));
    assert.equal(Number(body.match(/\/Count (\d+) /)?.[1]),count);
    assert.equal(body.match(/\/DCTDecode /g)?.length,count);
    if(process.env.GUIDE_PDF_QA_DIR)await download.saveAs(join(process.env.GUIDE_PDF_QA_DIR,"stereo-"+(page===teacher?"teacher-":"student-")+id+".pdf"));
    await download.delete();
  }
  assert.equal(await b.locator('#pdfAll').evaluate(el=>el.hidden),true);
  await b.locator('#pdfAll').evaluate(el=>el.click());
  await stroke(b);
  await teacher.locator('#inkB path').first().waitFor({state:'attached'});
  assert.equal(await teacher.locator('#inkA path').count(), 0);
  assert.equal(await a.locator('#inkA path').count(), 0);
  await menu(a,'#pdfNotes');
  await a.locator('#lesson-notice').filter({hasText:'Нет листов с записями'}).waitFor();
  await pdf(b,'#pdfNotes',1);
  await pdf(teacher,'#pdfNotes',1);
  await pdf(teacher,'#pdfAll',338);
  assert.equal((await state()).page,1);
  assert.deepEqual((await state()).work,workAfterDraft);
  assert.equal(await teacher.locator('#inkB path').count(),1);
  assert.equal(await teacher.locator('#inkA path').count(),0);
  await b.locator('#boardUndo').click();
  await teacher.locator('#inkB path').first().waitFor({state:'detached'});
  await teacher.locator('#next').click();
  await a.locator('#tasknum').filter({hasText:/задача 2$/}).waitFor();
  await teacher.locator('#prev').click();
  await a.locator('#answers .correct').waitFor();
  await b.reload();
  await ready(b);
  await b.locator('#answers .selected').waitFor();
  await teacher.locator('#sessionCount').filter({hasText:'2/2'}).waitFor();
  assert.equal(await db(pointer), room);

  for (const [width,height] of [[1440,900],[844,390],[390,810],[320,568]]) {
    await a.setViewportSize({width,height});
    await a.waitForFunction(() => ['boardToolbar','sessionPanel'].every(id => {
      const n = document.getElementById(id), box = n.getBoundingClientRect();
      return getComputedStyle(n).position==='fixed' && box.width>0 && box.left>=-1 &&
        box.top>=-1 && box.bottom<=innerHeight+1 && box.right<=innerWidth+1;
    }));
    const before = await taskWidth(a);
    await a.locator('#boardCollapse').click();
    assert.equal(await taskWidth(a), before, 'Toolbar must not resize the sheet');
    assert.equal(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1), true);
  }
  const network = action => b.evaluate(async method => {
    const sdk = await import('https://www.gstatic.com/firebasejs/12.18.0/firebase-database.js');
    sdk[method](sdk.getDatabase());
  }, action);
  await network('goOffline');
  await teacher.locator('#sessionCount').filter({hasText:'1/2'}).waitFor();
  await network('goOnline');
  await teacher.locator('#sessionCount').filter({hasText:'2/2'}).waitFor();
  assert.deepEqual(await seats(), ['A','B','teacher']);
  await b.locator('#changeStudentBtn').click();
  await teacher.locator('#sessionCount').filter({hasText:'1/2'}).waitFor();
  assert.deepEqual(await seats(), ['A','teacher'], 'An occupied seat is not online presence');
  await b.locator('#studentCode').fill('PUPIL2');
  await b.locator('#studentCode').press('Enter');
  await ready(b);
  await b.locator('#answers .selected').waitFor();
  await teacher.locator('#sessionCount').filter({hasText:'2/2'}).waitFor();
  await teacher.locator('#sharedLessonLeaveBtn').click();
  await teacher.locator('#boardToolbar').waitFor();
  assert.equal(await teacher.locator('#sessionPanel').isVisible(), false);
  await host();
  assert.equal(await db(pointer), room);
  await teacher.locator('#variantProgress').filter({hasText:/выбрано/}).waitFor();
  // Hold only the reply to a real committed transaction. Escape must not admit
  // a pupil afterwards or release a seat previously confirmed in another tab.
  const source = await readFile('shared/interactive/v1/firebase-transport.js', 'utf8');
  const delayed = source.replace('runTransaction(at(path), change, options)', `$&.then(async result => {
    if (path === 'state' && result.committed) await new Promise(resolve => { window.resumeClaim = resolve; });
    return result;
  })`);
  assert.notEqual(source, delayed);
  await third.route(root + 'shared/interactive/v1/firebase-transport.js',
    r => r.fulfill({contentType:'text/javascript', body:delayed}));
  async function cancelCommittedJoin(code) {
    await third.reload();
    await joinLesson(third, code);
    await third.waitForFunction(() => !!window.resumeClaim);
    await third.keyboard.press('Escape');
    await third.locator('#lessonModal').waitFor({state:'hidden'});
    await third.evaluate(() => window.resumeClaim());
    assert.equal(await third.locator('#sessionPanel').isVisible(), false);
  }
  await cancelCommittedJoin('PUPIL1');
  assert.deepEqual((await state()).players, players);
  await teacher.locator('#sharedLessonLeaveBtn').click();
  await host(1);
  assert.notEqual(await db(pointer), room);
  assert.equal(await teacher.locator('#variantB').isVisible(), false);
  await teacher.locator('#sessionCount').filter({hasText:'0/1'}).waitFor();
  await cancelCommittedJoin('PUPIL3');
  const next = await db(pointer);
  await until(async () => await db(next + '/state/players') === null, 'release cancelled fresh seat');
  const tas = await visit(true);
  await tas.locator('[data-tas-status]').filter({hasText:'TAS parent required'}).waitFor();
  assert.equal(await tas.evaluate(() => document.body.inert), true);
  // A local, sandboxed TAS parent supplies the channel, not Firebase or GAS.
  const parent = 'http://127.0.0.1:18081/';
  await tas.route(parent, r => r.fulfill({contentType:'text/html',body:'<!doctype html><body style="margin:0">'}));
  await tas.goto(parent);
  await tas.evaluate(({url,scope}) => {
    const frame = document.createElement('iframe');
    frame.sandbox = 'allow-scripts';
    frame.style.cssText = 'width:1400px;height:850px;border:0';
    frame.src = url + '?tas=1';
    window.received = [];
    frame.onload = () => {
      const {port1, port2} = new MessageChannel();
      frame.contentWindow.postMessage({type:'tas:interactive-channel', protocolVersion:1}, '*', [port2]);
      port1.onmessage = async ({data}) => {
        if (data.type === 'pdf') {
          window.pdfReceipt = {mode:data.mode, mime:data.blob.type, signature:await data.blob.slice(0,5).text()};
          port1.postMessage({type:'pdf-result',id:data.id,ok:true});
          return;
        }
        if (data.type !== 'send') return;
        const {id,stream,kind,target,value} = data;
        const revision = window.received.push({stream,kind,target});
        port1.postMessage({type:'event',stream,event:{revision,kind,target,value}});
        port1.postMessage({type:'result',id,ok:true,revision});
      };
      port1.postMessage({type:'init',protocolVersion:1,role:'student',
        session:{id:scope,materialId:'ege-task14-stereo-mini-v1',materialVersion:1,mode:'personal',participantCount:1,participantSlot:1},
        capabilities:{streams:['personal'],writable:{personal:['object','page','ink']},readOnly:false,pdf:true}});
      port1.postMessage({type:'status',state:'ready',pending:0});
    };
    document.body.append(frame);
  }, {url,scope});
  const sheet = tas.frameLocator('iframe');
  await sheet.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  await sheet.locator('#boardToolbar').waitFor();
  assert.equal(await sheet.locator('#joinFab').isVisible(), false);
  assert.equal(await sheet.locator('#boardClear').isVisible(), false);
  await sheet.locator('#answers [data-o="0"]').click();
  await tas.waitForFunction(() => window.received.some(r=>r.target==='stereo:work:1A'));
  await sheet.locator('#next').click();
  await sheet.locator('#tasknum').filter({hasText:/задача 2$/}).waitFor();
  await sheet.locator('[data-board-tool="pen"]').click();
  const box=await sheet.locator('#inkA').boundingBox();
  await tas.mouse.move(box.x+box.width/2,box.y+100);
  await tas.mouse.down();
  await tas.mouse.move(box.x+box.width/2+100,box.y+180,{steps:10});
  await tas.mouse.up();
  await sheet.locator('#inkA path').first().waitFor({state:'attached'});
  await sheet.locator('[data-board-tool="cursor"]').click();
  await menu(sheet,'#pdfNotes');
  await tas.waitForFunction(()=>!!window.pdfReceipt);
  assert.deepEqual(await tas.evaluate(()=>window.pdfReceipt),
    {mode:'notes',mime:'application/pdf',signature:'%PDF-'});
  assert.equal(await sheet.locator('#pdfAll').evaluate(el=>el.hidden),true);
  assert.ok(await tas.evaluate(() => window.received.every(r=>r.stream==='personal')));
  assert.deepEqual(errors, [], 'Browser errors or disallowed requests');
});
