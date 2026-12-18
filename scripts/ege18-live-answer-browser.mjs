import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
const deps=process.argv[2], port=19018, base='http://127.0.0.1:'+port, origin='http://127.0.0.1:8718';
const root=origin+'/testing-hosting/', url=root+'EGA/18/gaid.html';
const ns='demo-parameters-'+randomUUID().slice(0,8),teacherCode='SYNTHETIC-'+randomUUID();
const hash=createHash('sha256').update(teacherCode).digest('hex');
const original=await readFile('EGA/18/gaid.html','utf8');
const fixture=original.replace(/const config=\{[^;]*\};/,'const config='+JSON.stringify({
  projectId:ns,apiKey:'demo',appId:'demo',databaseURL:'https://'+ns+'.firebaseio.com'
})+';');
assert.ok(fixture!==original&&!fixture.includes('.firebasedatabase.app'));
const api=(await readFile('shared/interactive/v1/platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/, "teacherCodeHash: '"+hash+"'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '"+origin+"/validate'");
assert.ok(api.includes(hash)&&api.includes(origin+'/validate'));
const blocked=[], pageErrors=[];
const em=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'inherit'});
let browser;
try{
 let healthy=false;
 for(let i=0;i<100;i++){try{healthy=(await fetch(base+'/.json?ns='+ns,{signal:AbortSignal.timeout(600)})).ok;if(healthy)break;}catch{}await delay(100);}
 assert.ok(healthy,'RTDB emulator must be available');
 browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
  args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 async function visit(){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:840}});
  await context.addInitScript(port=>{
   window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};
   window.tones=[];
   window.AudioContext=class{
    state='running';currentTime=1;destination={};
    resume(){this.state='running';return Promise.resolve()}
    createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}}}
    createOscillator(){return {frequency:{setValueAtTime(f){window.tones.push(f)},exponentialRampToValueAtTime(){}},connect(){},start(){},stop(){}}}
   };
  },port);
  const page=await context.newPage();page.setDefaultTimeout(14000);page.on('pageerror',e=>pageErrors.push(e.message));
  await context.route('**/*',async r=>{
   const u=new URL(r.request().url()),path=u.pathname.slice('/testing-hosting/'.length);
   const js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
   if(u.origin===base)return r.continue();
   if(u.href===url)return r.fulfill({contentType:'text/html',body:fixture});
   if(u.href.startsWith(root)&&/^shared\/interactive\/v1\/[a-z0-9-]+\.m?js$/.test(path))
    return js(path.endsWith('/platform-api.js')?api:await readFile(path));
   const lib=u.href.match(/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/);
   if(lib)return js(await readFile(join(deps,'firebase-'+lib[1]+'.js')));
   if(u.origin===origin&&u.pathname==='/validate'&&r.request().method()==='GET'){
    const cb=u.searchParams.get('callback'),code=u.searchParams.get('code');
    assert.match(cb,/^[\w$]+$/);
    return js(cb+'('+JSON.stringify(code==='PUPIL1'?{ok:true,student:{studentId:'synthetic-1',studentName:'Тест Первый'}}:{ok:false,error:'Неверный код'})+');');
   }
   if(u.hostname.includes('google.com')||u.hostname.includes('firebasedatabase.app'))blocked.push(u.origin);
   return r.fulfill({status:404,body:''});
  });
  await page.goto(url,{waitUntil:'domcontentloaded'});return page;
 }
 async function login(page,role,code){
  await page.locator('#roomMenuBtn').click();
  await page.getByRole('button',{name:role==='teacher'?'Войти как учитель':'Войти как ученик',exact:true}).click();
  await page.locator(role==='teacher'?'#teacherCode':'#studentCode').fill(code);
  await page.getByRole('button',{name:role==='teacher'?'Войти':'Подключиться',exact:true}).click();
  await page.locator('#liveStatus.connected').waitFor();
 }
 const t=await visit(),a=await visit();
 for(const p of [t,a])assert.equal(await p.locator('#toggleSound').getAttribute('aria-pressed'),'true');
 await login(t,'teacher',teacherCode);await login(a,'student','PUPIL1');
 await t.locator('[data-lesson="5"]').evaluate(button=>button.click());
 for(const p of [t,a])await p.locator('#challengeAnswer').waitFor({state:'attached'});
 const fill=(p,id,value)=>p.locator(id).evaluate((node,value)=>{node.value=value;node.dispatchEvent(new Event('input',{bubbles:true}));},value);
 const expect=(p,id,value)=>p.waitForFunction(([id,value])=>document.querySelector(id)?.value===value,[id,value]);
 await fill(a,'#challengeAnswer','4');await expect(t,'#challengeAnswer','4');
 await fill(t,'#challengeAnswer','');await expect(a,'#challengeAnswer','');
 await fill(a,'#challengeAnswer','999');await expect(t,'#challengeAnswer','999');
 await t.locator('#checkChallenge').evaluate(button=>button.click());
 await a.waitForFunction(()=>window.tones.includes(220));
 assert.ok((await t.evaluate(()=>window.tones)).includes(220));
 await t.locator('#toggleSound').click();assert.equal(await t.locator('#toggleSound').getAttribute('aria-pressed'),'false');
 const tones=await t.evaluate(()=>window.tones.length);
 await a.locator('#checkChallenge').evaluate(button=>button.click());
 await delay(240);assert.equal(await t.evaluate(()=>window.tones.length),tones);
 await t.locator('[data-lesson="0"]').evaluate(button=>button.click());
 for(const p of [t,a])await p.locator('#trDraft').waitFor({state:'attached'});
 await fill(t,'#trDraft','x^2 + 3 = a');await expect(a,'#trDraft','x^2 + 3 = a');
 await fill(a,'#trDraft','');await expect(t,'#trDraft','');
 assert.deepEqual(blocked,[]);assert.deepEqual(pageErrors,[]);
 console.log('PASS EGE №18: two isolated browsers, exact native challenge and translator fields before check, bidirectional clear, wrong tone on both, independent mute; no production traffic');
}finally{await browser?.close();em.kill();}
