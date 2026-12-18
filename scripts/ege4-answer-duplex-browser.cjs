const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');
const {join,resolve}=require('node:path');
// The exact public entry is routed to a fixture with only its Firebase config
// swapped. Deployments and real student/result APIs are deliberately blocked.
const u='https://ege-preview.test/EGA/4/gaid.html',port=19174,base='http://127.0.0.1:'+port,
 ns='demo-ege04-answer-test',dir=resolve(process.argv[2]||process.env.RUNNER_TEMP||'.');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(check,label){for(let i=0;i<180;i++){if(await check())return;await sleep(100)}throw Error(label);}
(async()=>{
 const emulator=spawn('java',['-jar',join(dir,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'ignore'});let b;
 try{
 await until(async()=>fetch(base+'/.json?ns='+ns).then(x=>x.ok).catch(()=>false),'emulator');
 let fixture=await fs.readFile('EGA/4/gaid.html','utf8');
 fixture=fixture.replace('import { getDatabase, ref,','import { getDatabase, connectDatabaseEmulator, ref,').replace('database=getDatabase(app);','database=getDatabase(app);connectDatabaseEmulator(database,"127.0.0.1",'+port+');')
 .replace(/databaseURL:[^,]+/,'databaseURL:"https://'+ns+'-default-rtdb.firebaseio.com"').replace(/projectId:[^,]+/,'projectId:"'+ns+'"').replace(/TEACHER_CODE="[^"]+"/,'TEACHER_CODE="SYNTHETIC-EGE-TEACHER"');
 assert.ok(fixture.includes('connectDatabaseEmulator(database,'));
 assert.ok(!fixture.includes('.firebasedatabase.app'),'test must never use live database URL');
 b=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 async function page(){const c=await b.newContext({serviceWorkers:'block'});c.setDefaultTimeout(12000);
  await c.addInitScript(()=>{
    window.tones=[];const param=(isFreq=false)=>({value:0,setValueAtTime(v){this.value=v;},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){},setTargetAtTime(){}});
    window.AudioContext=class {constructor(){this.state='running';this.destination={};this.currentTime=1;}resume(){return Promise.resolve();}createOscillator(){let frequency=param();return{frequency,connect(dst){return dst},start(){tones.push(frequency.value);},stop(){},disconnect(){}};}createGain(){return{gain:param(),connect(dst){return dst},disconnect(){}}}createBiquadFilter(){return{frequency:param(),connect(dst){return dst}}}};
    HTMLMediaElement.prototype.play=()=>Promise.resolve();
});
  await c.route('**/*',async r=>{
   const x=new URL(r.request().url()),js=body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
   if(x.origin===base)return r.continue();
   if(x.href===u)return r.fulfill({contentType:'text/html',body:fixture});
   if(x.origin==='https://www.gstatic.com'&&/^\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(x.pathname))return js(await fs.readFile(join(dir,x.pathname.split('/').pop())));
   if(x.hostname==='script.google.com'&&x.searchParams.get('action')==='validateStudent'&&x.searchParams.get('code')==='SYNTHETIC-EGE-STUDENT'){
    const cb=x.searchParams.get('callback');assert.match(cb,/^\w+$/);return js(cb+'({"ok":true,"student":{"studentId":"fixture-student","studentName":"Тестовый ученик"}});')
   }
   return r.abort();
  });
  const p=await c.newPage();await p.goto(u);return p;
 }
 const [teacher,pupil]=await Promise.all([page(),page()]);
 await teacher.locator('#joinFab').click();await teacher.getByRole('button',{name:'Войти как учитель',exact:true}).click();
 await teacher.locator('#teacherCode').fill('SYNTHETIC-EGE-TEACHER');await teacher.getByRole('button',{name:'Войти',exact:true}).click();
 await teacher.getByRole('button',{name:'Начать новый урок',exact:true}).click();
 await until(()=>teacher.locator('#sessionStatus').textContent().then(s=>s.includes('активна')),'teacher online');
 await pupil.locator('#joinFab').click();await pupil.getByRole('button',{name:'Войти как ученик',exact:true}).click();
 await pupil.locator('#studentCode').fill('SYNTHETIC-EGE-STUDENT');await pupil.getByRole('button',{name:'Подключиться',exact:true}).click();
 await until(()=>pupil.locator('#sessionStatus').textContent().then(s=>s.includes('подтверждён')),'student verified');
 const f=p=>p.locator('[data-answer-input="ratio-1"]');
 await Promise.all([teacher,pupil].map(p=>p.evaluate(()=>window.tones=[])));
 await f(pupil).fill('−0,');await until(async()=>await f(teacher).inputValue()==='−0,','draft matches');
 assert.deepEqual(await teacher.evaluate(()=>tones),[]);assert.equal(await teacher.evaluate(()=>GuideApp.getResult().answered),0);
 await f(teacher).fill('');await until(async()=>await f(pupil).inputValue()==='','reverse clear');
 await f(pupil).fill('0,05');await pupil.locator('[data-check-task="ratio-1"]').click();
 for(const p of [pupil,teacher])await until(async()=>await p.evaluate(()=>tones.join(',').endsWith('330,247')),'incorrect note');
 await f(pupil).fill('0,2');await pupil.locator('[data-check-task="ratio-1"]').click();
 for(const p of [pupil,teacher])await until(async()=>await p.evaluate(()=>tones.join(',').endsWith('523,659,784')),'correct note');
 assert.equal(await teacher.evaluate(()=>GuideApp.getResult().answered),0);assert.equal(await pupil.evaluate(()=>GuideApp.getResult().correct),1);
 console.log('EGE 4 paired Chromium / isolated RTDB: drafts both ways, raw partial/clear, no grading on peer, correct and wrong distinct both ways');
 } finally {await b?.close();emulator.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
