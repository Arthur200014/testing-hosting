import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const {chromium}=createRequire(import.meta.url)('playwright');
const deps=process.argv[2];
const origin='http://127.0.0.1:8769';
const port=19019, base='http://127.0.0.1:'+port, project='demo-ega9-guide-'+randomUUID().slice(0,8);
const file='EGA/9/gaid.html', subpath='/testing-hosting/', room='sharedGuides/ege9-spongebob-guide-current-v1/currentSession';
const teacherCode='SYNTHETIC-EGE9-'+randomUUID(), hash=createHash('sha256').update(teacherCode).digest('hex');
const original=await readFile(file);
const bridge=original.indexOf(Buffer.from('<script type="module">\r\n'));
assert(bridge>0);
assert.equal(createHash('sha256').update(original.subarray(0,bridge)).digest('hex'),
  '389c82f399f516654bf7f1266c5e4a74c71ed3e38d7d143ac0c7b92372241c3b');
const raw=original.toString('utf8');
assert.match(raw,/realtime\.createDrawing\(\{path:'state\/strokes'\}\)/);
assert(!raw.slice(bridge).includes('www.gstatic.com/firebasejs'));
const fixture=raw.replace(/const firebaseConfig=\{[^;]*\};/,'const firebaseConfig='+JSON.stringify({
  projectId:project,apiKey:'demo',appId:'demo',databaseURL:'https://'+project+'.firebaseio.com'
})+';');
assert.notEqual(fixture,raw);
assert(!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/,"url: '"+origin+"/result'");
assert(api.includes(hash) && api.includes(origin+'/result'));
const temp=await mkdtemp(join(tmpdir(),'ega9-guide-'));
const standalone=join(temp,'solo-guide.html');
await writeFile(standalone,fixture);
const posts=[], requests=[], auth=[], errors=[], unexpected=[];
let failDiskModule=false;
async function db(path=''){
  const res=await fetch(base+'/'+path+'.json?ns='+project,{signal:AbortSignal.timeout(3000)});
  assert.equal(res.status,200);
  return res.json();
}
async function until(fn,label){
  for(let i=0;i<100;i++){if(await fn())return;await sleep(100)}
  throw Error('Timed out: '+label);
}
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db()===null}catch{return false}},'start emulator');
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  async function visit({disk=false}={}){
    const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840},offline:disk});
    c.setDefaultTimeout(10000);
    await c.addInitScript(port=>{window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port}},port);
    await c.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.slice(subpath.length));
      const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
      if(u.protocol==='file:'||u.origin===base)return r.continue();
      if(u.origin===origin&&name===file)return r.fulfill({contentType:'text/html',body:fixture});
      const ownModule=(u.origin===origin||(disk&&u.hostname==='arthur200014.github.io'))&&
        /^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(name);
      if(ownModule){
        requests.push({disk,name,hostname:u.hostname});
        if(disk&&failDiskModule&&name==='shared/interactive/v1/interactive-lesson-runtime.js')return r.abort();
        if(name==='shared/interactive/v1/platform-api.js')return js(api);
        return js(await readFile(name));
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='GET'){
        const callback=u.searchParams.get('callback'),code=u.searchParams.get('code');
        assert.equal(u.searchParams.get('action'),'validateStudent');
        assert.match(callback,/^egeStudentCallback_\w+$/);
        assert.equal(u.searchParams.has('_'),false);
        auth.push(code);
        const responses={PUPIL1:{ok:true,student:{studentId:'fixture-1',studentName:'Ученик Альфа'}},
          PUPIL2:{ok:true,data:{student:{student_id:'fixture-2',student_name:'Ученик Бета'}}}};
        return js(callback+'('+JSON.stringify(responses[code]||{ok:false,error:'Тестовый отказ'})+');');
      }
      if(u.origin===origin&&u.pathname==='/result'&&req.method()==='POST'){
        posts.push(req.postDataJSON());return r.fulfill({json:{ok:true}});
      }
      if(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
        return js(await readFile(join(deps,u.pathname.split('/').pop())));
      if(u.hostname==='fonts.googleapis.com')return r.fulfill({contentType:'text/css',body:''});
      if(u.hostname==='fonts.gstatic.com'||req.resourceType()==='image'||req.resourceType()==='media')return r.abort();
      unexpected.push(u.hostname+u.pathname);return r.abort();
    });
    const page=await c.newPage();
    page.on('pageerror',err=>errors.push(err.message));
    page.on('websocket',ws=>{if(!ws.url().startsWith('ws://127.0.0.1:'+port+'/'))unexpected.push('non-emulator websocket')});
    await page.goto(disk?pathToFileURL(standalone).href:origin+subpath+file);
    return page;
  }
  async function openRole(page,role){
    await page.locator('#collabLauncher').click();
    await page.locator(role==='teacher'?'#chooseTeacher':'#chooseStudent').click();
  }
  async function loginTeacher(page,{restore=false,invalid=false}={}){
    await openRole(page,'teacher');
    if(invalid){
      await page.locator('#teacherCodeInput').fill('WRONG-FIXTURE');
      await page.locator('#teacherLoginBtn').click();
      await page.getByText('Неверный код учителя.').waitFor();
      assert.equal(await db(room+'/meta'),null);
    }
    await page.locator('#teacherCodeInput').fill(teacherCode);
    await page.locator('#teacherLoginBtn').click();
    await page.locator(restore?'#teacherContinue':'#teacherNew').click();
    await page.locator('#boardToolbar.show').waitFor();
    await page.locator('#collabModalBack:not(.open)').waitFor({state:'attached'});
  }
  async function enterPupil(page,code){
    await openRole(page,'student');
    await page.locator('#studentCodeInput').fill(code);
    await page.locator('#studentLoginBtn').click();
  }
  const teacher=await visit(), pupil=await visit(), second=await visit();
  await teacher.getByRole('link',{name:'Степени',exact:true}).click();
  await teacher.waitForURL(/#stepen$/);
  assert.equal(await teacher.locator('#practice-stepen .practice-condition').count(),4);
  assert.deepEqual(requests,[],'solo navigation does not fetch the lesson SDK');
  assert.equal(await db(room),null);
  await enterPupil(pupil,'PUPIL1');
  await pupil.getByText('Ждём начало занятия').waitFor();
  await pupil.locator('#sessionName').getByText('Ученик Альфа',{exact:true}).waitFor();
  await loginTeacher(teacher,{invalid:true});
  await pupil.locator('#boardToolbar.show').waitFor();
  await enterPupil(second,'PUPIL2');
  await second.locator('#boardToolbar.show').waitFor();
  await second.locator('#sessionName').getByText('Ученик Бета',{exact:true}).waitFor();
  const meta=await db(room+'/meta');
  assert.equal(meta.schemaVersion,2);
  await until(async()=>{
    const students=await db(room+'/state/guide/students');
    return students?.PUPIL1?.studentId==='fixture-1'&&students?.PUPIL2?.studentId==='fixture-2';
  },'verified legacy registry seats');
  await teacher.mouse.move(350,310);
  await second.locator('#teacherCursor.show').waitFor();
  await teacher.locator('[data-board-tool="pencil"]').click();
  await teacher.mouse.move(300,375);await teacher.mouse.down();
  await teacher.mouse.move(510,393,{steps:10});await teacher.mouse.up();
  await until(async()=>Object.values((await db(room+'/state/strokes'))||{}).some(s=>s.done&&s.points.length>2),'final legacy stroke');
  for(const other of [pupil,second]){
    const stroke=other.locator('#globalBoard polyline[data-stroke-id]').first();
    await stroke.waitFor();
    assert.equal(await stroke.getAttribute('stroke'),'#e53935');
    assert.equal(await stroke.getAttribute('stroke-width'),'6');
  }
  await teacher.reload();
  await loginTeacher(teacher,{restore:true});
  await teacher.locator('#globalBoard polyline[data-stroke-id]').first().waitFor();
  assert.equal((await db(room+'/meta')).sessionId,meta.sessionId);
  await teacher.locator('#boardClear').click();
  for(const p of [teacher,pupil,second])await p.locator('#globalBoard [data-stroke-id]').first().waitFor({state:'detached'});
  assert.equal(await db(room+'/state/boardEpoch'),1);
  assert.equal(await db(room+'/state/strokes'),null);
  await second.locator('#leaveSessionBtn').click();
  await second.locator('#collabLauncher').waitFor();
  await until(async()=>Object.values((await db(room+'/members'))||{}).some(x=>x.studentId==='fixture-2'&&x.online===false),'normal leave presence');
  assert.deepEqual(auth,['PUPIL1','PUPIL2']);

  const disk=await visit({disk:true}), ctx=disk.context();
  await disk.getByRole('link',{name:'Логарифмы',exact:true}).click();
  await disk.waitForURL(/#log$/);
  assert.equal(await disk.locator('#practice-log .practice-condition').count(),4);
  assert(requests.every(x=>!x.disk),'offline file does not look for adjacent runtime');
  await ctx.setOffline(false);
  failDiskModule=true;
  await disk.locator('#collabLauncher').click();
  await disk.getByText('Для совместного урока нужен интернет.',{exact:false}).waitFor();
  failDiskModule=false;
  await Promise.all([disk.waitForEvent('load'),disk.locator('#reloadSharedLesson').click()]);
  await disk.waitForURL(/#log$/);
  await openRole(disk,'teacher');
  assert(requests.some(r=>r.disk&&r.hostname==='arthur200014.github.io'&&r.name==='shared/interactive/v1/interactive-lesson-runtime.js'));
  assert.equal((await db(room+'/meta')).sessionId,meta.sessionId);
  assert.deepEqual(posts,[],'guide must not send grades');
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  console.log('ЕГЭ №9: теория и упражнения офлайн, 2 ученика, прежняя комната и восстановление, курсор, штрихи/очистка, присутствие и отсутствие результатов подтверждены.');
}finally{
  await browser?.close();
  emulator.kill('SIGTERM');
  await rm(temp,{recursive:true,force:true});
}
