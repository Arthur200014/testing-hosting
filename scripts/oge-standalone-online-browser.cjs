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
const thematic=process.env.OGE_THEMATIC_CLASSROOM==='1';
const fixtureSource=exam=>thematic?join(root,'OGA','1','temy.html'):process.env.OGE_PACKAGED_FIXTURE_DIR?
 join(process.env.OGE_PACKAGED_FIXTURE_DIR,'OGE-'+exam+'.html'):join(root,'OGA',String(exam),'gaid.html');
const ns='demo-portable-'+randomUUID().slice(0,8),teacherCode='SYNTHETIC-'+randomUUID();
const demoHash=createHash('sha256').update(teacherCode).digest('hex');
const port=Number(process.env.OGE_PACKAGED_EMULATOR_PORT)||19656,emulator='http://127.0.0.1:'+port,hosted='https://oge-preview.test';
const firebaseJs='shared/interactive/v1/oge-geometry-guide.js',platformJs='shared/interactive/v1/platform-api.js';
const exams=thematic?[1]:(process.argv[3]||'18').split(',').map(Number);
const blocked=[],flows=[];
const uiLegacy=process.env.QA_BASELINE==='1',skipArcade=thematic||process.env.OGE_QA_UI_ONLY==='1';
const fakeApi='https://oge-fake-script.invalid/validate';
const selector='dialog[data-kind="mission"][open] [data-omg]';
const sameState=async(a,b,label)=>{
 const view=p=>p.locator(selector).evaluate(node=>JSON.stringify({
  round:node.dataset.round,phase:node.dataset.phase,diagnosis:node.dataset.diagnosis,progress:node.querySelector('.omg-meter')?.textContent,
  source:node.querySelector('details.omg-source')?.open,path:node.querySelector('.omg-path')?.textContent,
  board:[...node.querySelectorAll('.omg-board button[data-omg-act]')].map(e=>[e.dataset.omgAct,e.dataset.id,e.dataset.placed,e.dataset.point,
   e.dataset.omgAct==='item'&&node.dataset.mechanic!=='route'?null:e.getAttribute('aria-pressed'),
   e.closest('[data-drop]')?.dataset.drop,e.dataset.link])
 }));
 await until(async()=>await view(a)===await view(b),label);
 return view(a);
};
async function missionBoth(a,b,exam,scope){
 const view=p=>p.locator(selector);
 const field=(p,k,id)=>view(p).locator('[data-omg-act="'+k+'"]'+(id==null?'':'[data-id='+JSON.stringify(id)+']')).first();
 const act=(p,k,id)=>field(p,k,id).click();
 const verdict=(p,name)=>p.locator(selector+'[data-phase="'+name+'"]').waitFor();
 const beforeA=await q(a,'#ogeSource').textContent(),beforeB=await q(b,'#ogeSource').textContent();
 await click(a,'#ogeArcade');
 await view(b).waitFor();
 await sameState(a,b,'launch math activity for both clients');
 const origId=await view(a).getAttribute('data-round');
 const {games}=await import(pathToFileURL(join(root,'shared/interactive/v1/oge-math-games.js')).href);
 const card=games[exam]?.find(c=>c.id===origId);
 assert.ok(card,'initial game has authored content');
 for(const id of card.sourceIds)assert.ok(scope.tasks.some(t=>t.id===id&&!t.ungraded));
 if(exam===2){
  assert.equal(card.id,'p02-highway-mas');
  assert.deepEqual(card.order,['p1','p2','p3','p4']);
  for(const p of [a,b])assert.ok(await view(p).locator('[data-omg-route=true] svg').count());
  const materials=p=>view(p).locator('details.omg-source');
  await materials(a).locator(':scope > summary').click();
  await until(async()=>await materials(b).evaluate(e=>e.open),'teacher disclosure remote state');
  await materials(b).locator(':scope > summary').click();
  await until(async()=>!await materials(a).evaluate(e=>e.open),'pupil disclosure remote state');
  const toggle=view(a).locator('[data-theory-ink=tools]');
  if(await toggle.count()){
   await toggle.click();
   const r=await q(a,'#ogeMissionInk').boundingBox();
   assert.ok(r.width>100&&r.height>50,'visible ink overlay in game');
   try{
    await a.mouse.move(r.x+r.width*.5,r.y+r.height*.33);await a.mouse.down();
    await a.mouse.move(r.x+r.width*.75,r.y+r.height*.5,{steps:10});
    await until(async()=>await ink(b,'#ogeMissionInk')===1,'live game ink before pointerup');
   }finally{await a.mouse.up();}
   await toggle.click();
  }
 }
 const firstMeter=await view(a).locator('.omg-meter').innerText();
 await act(b,'check');await verdict(a,'incomplete');
 const diagnose=async()=>{
  if(!card.diagnosis)return;
  for(const [j,id] of card.diagnosis.wrong.entries()){
   await act(j%2?a:b,'diagnose',id);
   await sameState(a,b,'error identified '+id);
  }
  await act(a,'check');
  await b.locator(selector+'[data-diagnosis=identified]').waitFor();
  await sameState(a,b,'diagnosis phase shared');
  assert.equal(await view(a).locator('.omg-meter').innerText(),firstMeter,'diagnosis counted as repair');
 };
 const move=async(wrong)=>{
  if(card.mechanic==='route'){
   const order=[...card.order];if(wrong)[order[0],order[1]]=[order[1],order[0]];
   for(const [i,id] of order.entries()){
    await act(i%2?a:b,'item',id);
    await sameState(a,b,'route move '+id);
   }
  }else if(card.mechanic==='axis'){
   for(const [i,[id,mark]] of Object.entries(card.axis.expected.points).entries()){
    const k=wrong&&i===0?(mark==='open'?'closed':'open'):mark;
    for(let j=0;j<(k==='closed'?2:1);j++){
     await act(j?a:b,'point',id);
     await sameState(a,b,'axis point '+id);
    }
   }
   for(const segment of card.axis.expected.segments){
    await act(a,'segment',segment);await sameState(a,b,'axis segment '+segment);
   }
  }else{
   const moves=Object.entries(card.solutions);
   if(wrong){
    const different=moves.findIndex((it,i)=>i>0&&it[1]!==moves[0][1]);
    if(different>0)[moves[0][1],moves[different][1]]=[moves[different][1],moves[0][1]];
    else moves[0][1]=card.targets.find(t=>t.id!==moves[0][1]).id;
   }
   for(const [j,[piece,target]] of moves.entries()){
    const actor=j%2?a:b;
    await act(actor,'item',piece);await act(actor,'target',target);
    await sameState(a,b,'placement '+piece);
   }
  }
 };
 await diagnose();await move(true);
 await act(b,'check');await verdict(a,'wrong');await verdict(b,'wrong');
 assert.equal(await view(a).getAttribute('data-round'),origId);
 assert.equal(await view(a).locator('.omg-meter').innerText(),firstMeter,'wrong answer progressed');
 await act(a,'reset');await verdict(b,'ready');await sameState(a,b,'reset');
 await diagnose();await move(false);
 await act(a,'check');await verdict(a,'correct');await verdict(b,'correct');
 await sameState(a,b,'correct action and progress');
 if(games[exam].length>1){
  await act(b,'next');
  await until(async()=>await view(a).getAttribute('data-round')!==origId,'advance');
  await sameState(a,b,'next matching round');
 }
 await act(b,'close');await view(a).waitFor({state:'hidden'});await view(b).waitFor({state:'hidden'});
 for(const [p,source] of [[a,beforeA],[b,beforeB]])assert.equal(await q(p,'#ogeSource').textContent(),source);
 console.log('Math game peer✓',exam,card.id,card.mechanic,'wrong, reset, shared operations, advance, close');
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
  data.imports[key]=value.slice(0,split+1)+Buffer.from(redirectEmulator(code).replaceAll(realApi,fakeApi)).toString('base64');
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
 const url=local?pathToFileURL(path).href:hosted+(thematic?'/OGA/1/temy.html':'/OGA/'+exam+'/gaid.html');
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
  if((u.origin+u.pathname)===fakeApi&&r.request().method()==='GET'&&u.searchParams.get('action')==='validateStudent'){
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
 if(thematic)await p.getByRole('button',{name:/^Маршруты/}).click();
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
  assert.equal(url.origin,'https://arthur200014.github.io');assert.equal(url.pathname,thematic?'/testing-hosting/OGA/1/temy.html':'/testing-hosting/OGA/'+exam+'/gaid.html');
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
const learned=(p,n)=>p.waitForFunction(n=>{
 const bar=document.querySelector('#ogeProgressBar');
 return bar?.max===5&&bar.value===n;
},n,{timeout:6000});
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
async function drawMaterial(p,other,tally){
 await click(p,'[data-board-tool=cursor]');
 for(const page of [p,other])await q(page,'#ogeMaterialViewport').evaluate(rail=>{
  const graphic=rail.querySelector('#ogeInlineContext svg[aria-label]');
  if(!graphic)throw new Error('shared route map is not inline');
  rail.scrollTop+=graphic.getBoundingClientRect().top-rail.getBoundingClientRect().top-55;
 });
 await click(p,'[data-board-tool=pen]');
 const graphic=await q(p,'#ogeInlineContext svg[aria-label]').first().boundingBox();
 const rail=await q(p,'#ogeMaterialViewport').boundingBox();
 const x=graphic.x+graphic.width*(tally===1?.36:.52),y=Math.max(rail.y+25,graphic.y+35);
 assert.ok(y+16<Math.min(rail.y+rail.height,graphic.y+graphic.height));
 await p.mouse.move(x,y);await p.mouse.down();
 try{
  await p.mouse.move(x+24,y+13,{steps:10});
  await until(async()=>await ink(other,'#ogeMaterialInk')===tally,'live annotation on common condition before release');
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
  if(thematic)for(const p of [a,b])await learned(p,0);
  await draw(a,.3,[b],1);await draw(b,.65,[a],2);
  assert.equal(await ink(a),2);assert.equal(await ink(b),2);
  if(thematic){
   await b.setViewportSize({width:1060,height:800});
   await drawMaterial(a,b,1);await drawMaterial(b,a,2);
   assert.equal(await ink(a),2);assert.equal(await ink(b),2);
   for(const p of [a,b])assert.equal(await ink(p,'#ogeMaterialInk'),2);
  }
  const field=p=>p.locator('#ogeInput');
  const expectValue=(p,value)=>p.waitForFunction(value=>document.getElementById('ogeInput')?.value===value,value);
  assert.equal(await a.locator('#ogeSharedAnswers').count(),0,'an old, separate draft list remains');
  if(thematic){
   const match=p=>p.locator('#ogeStatement select[data-of-match]').first();
   const option=await match(b).locator('option[value]:not([value=""])').first().getAttribute('value');
   await match(b).selectOption(option);
   await expectValue(a,await field(b).inputValue());
   assert.equal(await match(a).inputValue(),option,'native matching did not mirror the selected slot');
   await match(a).selectOption('');await expectValue(b,'');
   assert.equal(await match(b).inputValue(),'','native matching did not mirror an emptied slot');
  }
  const answer=exam===19?scope.tasks[0].answers[0]:'-37,';
  await field(b).fill(answer);
  await field(b).evaluate(input=>input.setSelectionRange(1,1));
  await expectValue(a,answer);
  assert.equal(await field(b).evaluate(input=>input.selectionStart),1,'writer caret jumped on its own echo');
  if(exam!==19){
   const interval='(-∞;2^3]';
   await field(a).fill(interval);
   await expectValue(b,interval);
   // Arbitrary unrelated text isn't shared; the last valid answer stays.
   await field(b).fill('<b>текст</b>');
   await sleep(180);
   assert.equal(await field(a).inputValue(),interval);
  }
  await field(b).fill('');
  await expectValue(a,'');
  if(!uiLegacy&&exam===13){
   const opt=i=>'#ogeStatement [data-of-choice="'+i+'"]';
   await click(b,opt(2));
   await expectValue(a,'2');
   assert.equal(await b.locator(opt(2)).getAttribute('aria-pressed'),'true');
   assert.equal(await a.locator(opt(2)).getAttribute('aria-pressed'),'true');
   await click(a,opt(1));
   await expectValue(b,'1');
   assert.equal(await b.locator(opt(1)).getAttribute('aria-pressed'),'true');
   assert.equal(await b.locator(opt(2)).getAttribute('aria-pressed'),'false');
   for(const p of [a,b])assert.equal(await p.locator('#ogeResult[data-result]').count(),0,'passive selection was graded');
  }
  await field(a).fill(exam===19?'2':'15,5');
  await expectValue(b,exam===19?'2':'15,5');
  if(!uiLegacy&&!skipArcade&&exam>=1&&exam<=14)await missionBoth(a,b,exam,scope);
  await b.locator('#ogeNext').click();
  const current=await until(async()=>{
    const now=await response(prefix+'/meta');
    return now?.pageRev===1&&now.id!==m.id?now:null;
  },'peer moves shared sheet');
  const next=scope.tasks.find(t=>t.id===current.id);assert.ok(next);
  for(const p of [a,b])await expectValue(p,'');
  if(thematic){
   assert.equal(next.contextId,scope.tasks[0].contextId);assert.equal(next.examPosition,2);
   for(const p of [a,b]){
    await p.locator('#ogeSource').filter({hasText:'· '+next.sourceId}).waitFor();
    assert.equal(await ink(p,'#ogeMaterialInk'),0);
    await learned(p,1);
   }
   await b.locator('#ogePrev').click();
   for(const p of [a,b])await expectValue(p,'');
   await until(async()=>(await ink(a,'#ogeMaterialInk'))===2&&(await ink(b,'#ogeMaterialInk'))===2,'inline annotations restored on original question');
   for(const p of [a,b])await learned(p,2);
   await b.getByRole('button',{name:'Темы №1–5'}).click();
   await b.getByRole('button',{name:/^Шины/}).click();
   const chosen=await until(async()=>{const row=await response(prefix+'/meta');return scope.tasks.find(t=>t.id===row?.id&&t.themeSlug==='tyres')},'pupil chooses tyre theme');
   assert.equal(chosen.examPosition,1);
   await a.locator('#ogeSource').filter({hasText:'· '+chosen.sourceId}).waitFor();
   await b.locator('#ogeSource').filter({hasText:'· '+chosen.sourceId}).waitFor();
   for(const p of [a,b])await learned(p,0);
   const anythingWrong=chosen.choiceValues?.map(String)??chosen.choices.map((_,i)=>String(i+1));
   const wrong=anythingWrong.find(value=>!chosen.answers.includes(value));
   const option=p=>p.locator('#ogeStatement button[data-of-choice='+JSON.stringify(wrong)+']');
   await option(b).click();
   await expectValue(a,wrong);
   assert.equal(await option(a).getAttribute('aria-pressed'),'true');
   assert.equal(await b.locator('#ogeResult').getAttribute('data-result'),'bad','own choice was not checked immediately');
   assert.equal(await a.locator('#ogeResult').getAttribute('data-result'),null,'receiving a choice rechecked another participant’s answer');
  }else await a.locator('#ogeSource').filter({hasText:'· '+next.sourceId}).waitFor();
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
  const browser=await chromium.launch(process.env.OGE_CHROMIUM_PATH?{executablePath:process.env.OGE_CHROMIUM_PATH}:{});
  try{for(const exam of exams)for(const mode of [false,true])await test(browser,exam,mode);}
  finally{await browser.close();}
 }finally{server.kill();await fs.rm(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
