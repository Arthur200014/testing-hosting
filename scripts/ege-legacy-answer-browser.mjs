import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';

const deps=process.argv[2],port=Number(process.env.LEGACY_EGE_PORT||19415);
const origin='https://legacy-guide.test',dbBase='http://127.0.0.1:'+port;
const ns='demo-legacy-answers-'+randomUUID().slice(0,8),teacherCode='T'+randomUUID().slice(0,8).toUpperCase();
const hash=createHash('sha256').update(teacherCode).digest('hex');
const failures=[];
const emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'ignore'});
let browser;
async function until(test,label){
  for(let i=0;i<100;i++){if(await test())return;await sleep(100)}
  throw Error('Timed out: '+label);
}
try{
 await until(async()=>{try{return (await fetch(dbBase+'/.json?ns='+ns)).ok}catch{return false}},'emulator');
 browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
  args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 for(const n of [1,5]){
  const url=origin+'/EGA/'+n+'/gaid.html';
  let html=await readFile('EGA/'+n+'/gaid.html','utf8');
  html=html.replace(/"https:\/\/[^"]+\.firebasedatabase\.app"/g,JSON.stringify('https://'+ns+'.firebaseio.com'))
   .replace('import { getDatabase,','import { connectDatabaseEmulator, getDatabase,')
   .replace(/(database\s*=\s*getDatabase\(\w+\);)/,'$1\nconnectDatabaseEmulator(database,"127.0.0.1",'+port+');');
  assert.match(html,/\nconnectDatabaseEmulator\(database,/);
  assert.ok(!html.includes('.firebasedatabase.app'));
  if(n===1)html=html.replace(/const TEACHER_CODE = "[^"]+";/,'const TEACHER_CODE = "'+teacherCode+'";')
   .replace('const active=serial?makePlanVariant(task.sourceNumber,serial):task;','const active=serial?makePlanVariant(task.sourceNumber,serial):task;window.__qaAnswer=active.answer;');
  else html=html.replace(/const TEACHER_CODE_HASH="[a-f0-9]+";/,'const TEACHER_CODE_HASH="'+hash+'";');
  async function visit(width=1240){
   const ctx=await browser.newContext({viewport:{width,height:800},serviceWorkers:'block'});
   await ctx.addInitScript(()=>{
    window.__qaTones=[];
    const start=OscillatorNode.prototype.start;
    OscillatorNode.prototype.start=function(...args){
     window.__qaTones.push([this.type,Math.round(this.frequency.value)]);return start.apply(this,args);
    };
   });
   await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url()),js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
    if(u.origin===dbBase)return r.continue();
    if(u.href===url)return r.fulfill({contentType:'text/html',body:html});
    if(u.hostname==='www.gstatic.com'&&/^\/firebasejs\/12.18.0\/firebase-(app|database).js$/.test(u.pathname))
     return js(await readFile(join(deps,u.pathname.split('/').pop())));
    if(u.hostname==='script.google.com'&&r.request().method()==='GET'&&u.searchParams.get('action')==='validateStudent'){
     const key=u.searchParams.get('callback'),code=u.searchParams.get('code');assert.match(key,/^[\w]+$/);assert.match(code,/^PUPIL[12]$/);
     return js(key+'('+JSON.stringify({ok:true,student:{studentId:'test-'+code,studentName:'Тест '+code}})+');');
    }
    return r.abort();
   });
   const p=await ctx.newPage();p.setDefaultTimeout(12000);p.on('pageerror',e=>failures.push(e.message));
   p.on('websocket',ws=>{assert.ok(ws.url().startsWith('ws://127.0.0.1:'+port+'/'))});
   await p.goto(url,{waitUntil:'domcontentloaded'});
   return p;
  }
  const action=(p,name)=>p.locator('#lessonActions').getByRole('button',{name,exact:true}).click();
  async function teacher(p){
   if(n===1){
    for(const id of ['cbStart','cbOpenTeacher'])await p.locator('#'+id).click();
    await p.locator('#cbTeacherCode').fill(teacherCode);
    for(const id of ['cbTeacherUnlock','cbRestoreClean'])await p.locator('#'+id).click();
    await p.locator('body.cb-connected').waitFor();
   }else{
    await p.locator('#joinFab').click();await action(p,'🖥️ Войти как учитель');
    await p.locator('#teacherCode').fill(teacherCode);await action(p,'Войти');await p.locator('#boardToolbar.connected').waitFor();
   }
  }
  async function pupil(p,code){
   if(n===1){
    for(const id of ['cbStart','cbOpenJoin'])await p.locator('#'+id).click();
    await p.locator('#cbStudentCode').fill(code);
    await p.locator('#cbStudentValidate').click();
    await p.locator('body.cb-connected').waitFor();
   }else{
    await p.locator('#joinFab').click();await action(p,'✏️ Войти как ученик');
    await p.locator('#studentCode').fill(code);await action(p,'Проверить и войти');await p.locator('#boardToolbar.connected').waitFor();
   }
  }
  const host=await visit();await teacher(host);
  const learner=await visit(390);await pupil(learner,'PUPIL1');
  const field=p=>p.locator(n===1?'#planAnswerInput':'#p1 .prob5-card[data-index="0"] .prob5-input');
  const sound=p=>p.locator(n===1?'#planSoundToggle':'#prob5Sound');
  const verdict=p=>p.locator(n===1?'#planAnswerFeedback':'#p1 .prob5-card[data-index="0"] .prob5-feedback');
  const counts=async p=>await p.evaluate(()=>window.__qaTones.length);
  const value=async(p,text)=>until(async()=>await field(p).inputValue()===text,n+' field '+JSON.stringify(text));
  for(const p of [host,learner]) assert.equal(await sound(p).getAttribute('aria-pressed'),'true');
  await sleep(350);
  await field(learner).fill('−12,');
  await value(host,'−12,');
  await field(host).fill('');
  await value(learner,'');
  assert.equal(await counts(learner),0,'typing must not start verdict audio');
  assert.equal(await verdict(host).innerText(),'');
  await field(learner).fill('999999');
  await value(host,'999999');
  await field(learner).press('Enter');
  await until(async()=>/Неверно/i.test(await verdict(host).innerText()),n+' remote wrong');
  await until(async()=>await counts(learner)>0&&await counts(host)>0,n+' wrong cue both');
  const bad=await learner.evaluate(()=>window.__qaTones.splice(0));
  const hostBadCount=await counts(host);
  const correct=await learner.evaluate(n=>String(n===1?window.__qaAnswer:window.Probability5.state[1].tasks[0].a),n);
  await field(learner).fill(correct);await value(host,correct);await field(learner).press('Enter');
  await until(async()=>/^✓/.test(await verdict(host).innerText()),n+' remote correct');
  await until(async()=>await counts(learner)>0&&await counts(host)>hostBadCount,n+' correct cue both');
  assert.notDeepEqual(await learner.evaluate(()=>window.__qaTones.splice(0)),bad);
  const late=await visit();await pupil(late,'PUPIL2');await value(late,correct);
  assert.equal(await counts(late),0,'historical verdict must not replay');
  await sound(host).click();const mutedCount=await counts(host);
  await field(learner).fill('999998');await field(learner).press('Enter');
  await until(async()=>/Неверно/i.test(await verdict(host).innerText()),n+' remote wrong after mute');
  assert.equal(await counts(host),mutedCount,'mute must be respected for peer result');
  if(n===1){await host.locator('#nextTask').click();await value(learner,'')}
  else {
   assert.equal(await host.locator('.prob5-attempts').count(),0);
   assert.equal(await host.locator('#p1 .prob5-card[data-index="1"] .prob5-input').inputValue(),'');
  }
  await Promise.all([host.context().close(),learner.context().close(),late.context().close()]);
  console.log('ЕГЭ №'+n+': teacher and students, in-field drafts, correct/wrong audio both peers, late join and mute');
 }
 assert.deepEqual(failures,[]);
}finally{
 await browser?.close();
 emulator.kill();
}
