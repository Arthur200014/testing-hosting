const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {join,resolve}=require('node:path');
const {tmpdir}=require('node:os');
const {gunzipSync,gzipSync}=require('node:zlib');
const {pathToFileURL}=require('node:url');
const {createHash,randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const {setTimeout:sleep}=require('node:timers/promises');
const {createRequire}=require('node:module');
const {chromium}=createRequire(join(process.cwd(),'package.json'))('playwright');
// Run from the repository root with the pinned Firebase SDK/emulator directory.
const root=process.cwd(),sdk=resolve(process.argv[2]||'.');
let tmp;
const fixtureSource=exam=>process.env.OGE_PACKAGED_FIXTURE_DIR?
 join(process.env.OGE_PACKAGED_FIXTURE_DIR,'OGE-'+exam+'.html'):join(root,'OGA',String(exam),'gaid.html');
const ns='demo-portable-'+randomUUID().slice(0,8),teacherCode='SYNTHETIC-'+randomUUID();
const demoHash=createHash('sha256').update(teacherCode).digest('hex');
const port=Number(process.env.OGE_PACKAGED_EMULATOR_PORT)||19656,emulator='http://127.0.0.1:'+port,hosted='https://oge-preview.test';
const firebaseJs='shared/interactive/v1/oge-geometry-guide.js',platformJs='shared/interactive/v1/platform-api.js';
const exams=(process.argv[3]||'18').split(',').map(Number);
const blocked=[],flows=[];
const arc='dialog[data-kind="arcade"][open] [data-arcade]';
const sameState=async(a,b,label)=>{
 const view=t=>t.locator(arc).evaluate(n=>JSON.stringify([n.getAttribute('data-round'),n.getAttribute('data-mode'),n.innerText,
     [...n.querySelectorAll('button[data-aa=piece],button[data-aa=slot]')].map(e=>[e.className,e.disabled,e.getAttribute('aria-pressed')])]));
 await until(async()=>await view(a)===await view(b),label);
 return view(a);
};
async function arcadeBoth(a,b){
 await click(a,'#ogeArcade');
 await q(b,arc).waitFor();
 const before=await sameState(a,b,'launch game for both clients');
 const selector='button[data-aa=piece]:not(:disabled),button[data-aa=slot]:not(:disabled)';
 const first=q(b,arc).locator(selector).first();
 if(await first.count()){
    await first.click();
    await b.waitForTimeout(100);
    const after=await sameState(a,b,'peer plays first tile');
    assert.notEqual(after,before,'pupil play should be visible to teacher');
 }
 await b.keyboard.press('Escape');
 await q(a,arc).waitFor({state:'hidden'});
 await q(b,arc).waitFor({state:'hidden'});
}

async function until(fn,label){
 let last;
 for(let i=0;i<80;i++){try{const r=await fn();if(r)return r;}catch(e){last=e};await sleep(125);}
 throw Error('Wait failed: '+label+(last?': '+last.message:''));
}
const response=async(path)=>await (await fetch(emulator+'/'+path+'.json?ns='+ns,{signal:AbortSignal.timeout(2000)})).json();
let realHash,prodDb,realApi;
async function init(){
 const source=await fs.readFile(join(root,platformJs),'utf8'),guide=await fs.readFile(join(root,firebaseJs),'utf8');
 realHash=source.match(/teacherCodeHash: '([a-f0-9]{64})'/)?.[1];
 prodDb=guide.match(/databaseURL:'([^']+)'/)?.[1];
 realApi=source.match(/url: '(https:\/\/script\.google\.com\/[^']+)'/)?.[1];
 assert.ok(realHash&&prodDb&&realApi);
}
const redirectEmulator=source=>source.replaceAll(prodDb,'https://'+ns+'.firebaseio.com').replaceAll(realHash,demoHash);
function patchedPage(source){
 // Use the real packaged import graph. Replace only the endpoint and teacher
 // hash with synthetic values; a route below intercepts every request.
 const marker=/(<script id="ogeStandalonePayload" type="application\/octet-stream" data-sha256=")[a-f0-9]{64}(">)([\s\S]*?)(<\/script>)/;
 const match=marker.exec(source);assert.ok(match,'no embedded compressed payload');
 const data=JSON.parse(gunzipSync(Buffer.from(match[3],'base64')).toString('utf8'));
 for(const [key,expected] of [['oge:oge-geometry-guide.js',prodDb],['oge:platform-api.js',realHash]]){
  const value=data.imports[key],split=value.indexOf(',');
  const code=Buffer.from(value.slice(split+1),'base64').toString('utf8');
  assert.ok(code.includes(expected),key+' must retain production configuration');
  data.imports[key]=value.slice(0,split+1)+Buffer.from(redirectEmulator(code)).toString('base64');
 }
 const raw=Buffer.from(JSON.stringify(data));
 const hash=createHash('sha256').update(raw).digest('hex');
 return source.replace(marker,(_,left,sep,_payload,right)=>left+hash+sep+gzipSync(raw).toString('base64')+right);
}
async function stored(browser,exam,local){
 const ctx=await browser.newContext({serviceWorkers:'block',acceptDownloads:true,viewport:{width:1440,height:900}});
 ctx.setDefaultTimeout(11000);
 await ctx.addInitScript(port=>{globalThis.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port}},port);
 const name='OGE-'+exam+'.html',raw=fixtureSource(exam),path=join(tmp,name);
 const fixture=patchedPage(await fs.readFile(raw,'utf8'));
 if(local)await fs.writeFile(path,fixture);
 const url=local?pathToFileURL(path).href:hosted+'/OGA/'+exam+'/gaid.html';
 const seen={sdk:0,gas:0,ws:0,requests:[]};
 await ctx.routeWebSocket('**/*',ws=>{
  const u=new URL(ws.url());
  if(u.host==='127.0.0.1:'+port){seen.ws++;ws.connectToServer();}
  else{blocked.push(u.origin);ws.close();}
 });
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  seen.requests.push(u.protocol==='file:'?'file:':u.origin+u.pathname);
  if(u.href===url&&local)return r.continue();
  if(u.origin===emulator)return r.continue();
  const match= /^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/(firebase-(?:app|database)\.js)$/.exec(u.href);
  if(match){seen.sdk++;return r.fulfill({contentType:'text/javascript; charset=utf-8',headers:{'Access-Control-Allow-Origin':'*'},body:await fs.readFile(join(sdk,match[1]))});}
  if((u.origin+u.pathname)===realApi&&r.request().method()==='GET'&&u.searchParams.get('action')==='validateStudent'){
    const cb=u.searchParams.get('callback'),id=u.searchParams.get('code');
    assert.match(cb,/^egeStudentCallback_[a-z0-9_]+$/);
    assert.match(id,/^SYNTHETIC-[ABC]$/);
    seen.gas++;
    return r.fulfill({contentType:'text/javascript; charset=utf-8',body:cb+'('+JSON.stringify({ok:true,student:{studentId:id,studentName:'Fixture '+id.at(-1)}})+')'});
  }
  if(!local&&u.href===url)return r.fulfill({contentType:'text/html; charset=utf-8',body:fixture});
  blocked.push(u.protocol==='file:'?'file:NEIGHBOR':u.origin+u.pathname);return r.abort();
 });
 const p=await ctx.newPage();p.on('pageerror',e=>{flows.push('PAGE ERROR '+e);console.log(String(e));});
 p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,160));});
 await p.goto(url);
 await p.locator('#ogeStatement').filter({hasText:/\S/}).waitFor();
 const theory=p.locator('dialog.oge-activity[data-kind=theory][open]');
 await theory.locator('[data-theory=skip]').click();await theory.waitFor({state:'hidden'});
 if(local){
  const env=await p.evaluate(async()=>{
    let persisted=false;try{localStorage.setItem('__file_test','true');localStorage.removeItem('__file_test');persisted=true;}catch{}
    const dig=await globalThis.crypto?.subtle?.digest('SHA-256',new Uint8Array([0]));
    return {protocol:location.protocol,secure:isSecureContext,crypto:typeof globalThis.crypto?.randomUUID,digest:dig?.byteLength||0,persisted};
  });
  assert.deepEqual(env,{protocol:'file:',secure:true,crypto:'function',digest:32,persisted:true});
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async url=>{window.sharedRoute=url;}}}));
  await p.locator('#ogeQuest').click();
  await p.locator('dialog.oge-activity[open][data-kind=quest]').getByRole('button',{name:'Скопировать ссылку',exact:true}).click();
  await p.waitForFunction(()=>typeof window.sharedRoute==='string');
  const route=await p.evaluate(()=>window.sharedRoute), url=new URL(route);
  assert.equal(url.origin,'https://arthur200014.github.io');assert.equal(url.pathname,'/testing-hosting/OGA/'+exam+'/gaid.html');
  assert.match(url.searchParams.get('quest'),/^OGE-(?:[1-9]|1\d)\.\d+(?:\.\d+)?,OGE-(?:[1-9]|1\d)\.\d+(?:\.\d+)?,OGE-(?:[1-9]|1\d)\.\d+(?:\.\d+)?$/);
  await p.keyboard.press('Escape');
  await p.locator('dialog.oge-activity[open]').waitFor({state:'hidden'});
  assert.equal(seen.sdk+seen.gas+seen.ws,0,'online-only resources requested before joining');
 }
 return {p,ctx,seen};
}
const q=(p,id)=>p.locator(id);
const click=(p,id)=>q(p,id).click();
const action=(p,name)=>q(p,'#lessonActions').getByRole('button',{name,exact:true}).click();
async function teacher(p){
 await click(p,'#ogeRoom');await action(p,'Войти как учитель');
 await q(p,'#teacherCode').fill(teacherCode);await action(p,'Войти');
 await action(p,'Начать новое занятие');await q(p,'#ogeRoom').filter({hasText:'Учитель'}).waitFor();
}
async function pupil(p,id='A'){
 await click(p,'#ogeRoom');await action(p,'Войти как ученик');
 await q(p,'#studentCode').fill('SYNTHETIC-'+id);await action(p,'Подключиться');
 await q(p,'#ogeRoom').filter({hasText:'Урок · '+id}).waitFor();
}
const ink=(p,id='#ogePadInk')=>q(p,id+' path[data-ink-id]').count();
async function draw(p,fy,others,tally){
 await click(p,'[data-board-tool=pen]');
 const r=await q(p,'#ogePadInk').boundingBox();
 assert.ok(r.width>100&&r.height>100);
 await p.mouse.move(r.x+r.width*.22,r.y+r.height*fy);await p.mouse.down();
 try{
  await p.mouse.move(r.x+r.width*.7,r.y+r.height*(fy+.07),{steps:12});
  await until(async()=>(await Promise.all(others.map(other=>ink(other)))).every(n=>n===tally),'live stroke from '+p.url().split(':')[0]);
 }finally{await p.mouse.up();}
 await click(p,'[data-board-tool=cursor]');
}
async function test(browser,exam,fileTeacher){
 const staff=await stored(browser,exam,fileTeacher),student=await stored(browser,exam,!fileTeacher);
 const a=staff.p,b=student.p,personal=fileTeacher?staff:student,web=fileTeacher?student:staff;
 const fileOrigin=await personal.p.evaluate(()=>location.protocol);
 assert.equal(fileOrigin,'file:');
 try{
  await teacher(a);await pupil(b);
  const scope=await a.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent));
  assert.equal(await b.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent).appId),scope.appId);
  const prefix='sharedGuides/'+scope.appId+'/slideSessionV2';
  const m=await response(prefix+'/meta');assert.equal(m.collab,1);assert.equal(m.id,scope.tasks[0].id);
  await draw(a,.3,[b],1);await draw(b,.65,[a],2);
  assert.equal(await ink(a),2);assert.equal(await ink(b),2);
  const answer=exam===19?scope.tasks[0].answers[0]:'37';
  await b.locator('#ogeInput').fill(answer);
  await a.locator('#ogeSharedAnswers').getByText('Ученик A: '+answer,{exact:true}).waitFor();
  assert.equal(await a.locator('#ogeInput').inputValue(),'');
  if(exam===13){
   const opt=i=>'#ogeStatement [data-of-choice="'+i+'"]';
   await click(b,opt(2));
   await a.locator('#ogeSharedAnswers').getByText('Ученик A: 2',{exact:true}).waitFor();
   assert.equal(await b.locator(opt(2)).getAttribute('aria-pressed'),'true');
   assert.equal(await a.locator('#ogeInput').inputValue(),'');
   assert.equal(await a.locator(opt(2)).getAttribute('aria-pressed'),'false');
   await click(a,opt(1));
   await b.locator('#ogeSharedAnswers').filter({hasText:/Учитель: 1/}).waitFor();
   assert.equal(await b.locator('#ogeInput').inputValue(),'2');
   assert.equal(await b.locator(opt(2)).getAttribute('aria-pressed'),'true');
  }
  if(exam>=1&&exam<=14)await arcadeBoth(a,b);
  await b.locator('#ogeNext').click();
  const current=await until(async()=>{
    const now=await response(prefix+'/meta');
    return now?.pageRev===1&&now.id!==m.id?now:null;
  },'peer moves shared sheet');
  const next=scope.tasks.find(t=>t.id===current.id);assert.ok(next);
  await a.locator('#ogeSource').filter({hasText:'· '+next.sourceId}).waitFor();
  await click(b,'#ogeTheory');
  for(const p of [a,b])await p.locator('dialog.oge-activity[open][data-kind=theory]').waitFor();
  await click(b,'[data-theory-ink=tools]');
  const rect=await b.locator('#ogeTheoryInk').boundingBox();
  await b.mouse.move(rect.x+rect.width*.45,rect.y+rect.height*.25);await b.mouse.down();
  try{
   await b.mouse.move(rect.x+rect.width*.73,rect.y+rect.height*.38,{steps:10});
   await until(async()=>await ink(a,'#ogeTheoryInk')===1,'live theory note');
  }finally{await b.mouse.up();}
  await click(a,'[data-theory=close]');await b.locator('dialog.oge-activity[open][data-kind=theory]').waitFor({state:'hidden'});
  assert.equal(personal.seen.sdk,2);assert.ok(personal.seen.ws>0);assert.equal(personal.seen.gas,fileTeacher?0:1);
  assert.equal(web.seen.sdk,2);assert.ok(web.seen.ws>0);assert.equal(web.seen.gas,fileTeacher?1:0);
  assert.deepEqual(blocked,[]);assert.deepEqual(flows,[]);
  console.log('Packaged Chromium OGE',exam,'file '+(fileTeacher?'teacher':'pupil'),scope.appId,'no network until join; GAS JSONP; SDK CORS; shared page/answers/marks before pointerup on worksheet and theory');
 }finally{await Promise.all([staff.ctx.close(),student.ctx.close()]);}
}
(async()=>{
 await init();
 tmp=await fs.mkdtemp(join(tmpdir(),'oge-packaged-'));
 const server=spawn('java',['-jar',join(sdk,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'ignore'});
 try{
  await until(async()=>await response('startup')===null,'local emulator');
  const browser=await chromium.launch();
  try{for(const exam of exams)for(const mode of [false,true])await test(browser,exam,mode);}
  finally{await browser.close();}
 }finally{server.kill();await fs.rm(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
