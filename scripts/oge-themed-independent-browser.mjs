/** Independent browser acceptance for themed practical OGE 1–5. No live student data. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
let chromium;
try { ({chromium}=require('playwright')); }
catch { ({chromium}=createRequire('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/index.js')('playwright')); }
const root=resolve(process.argv[2]??'.');
const guideFile='OGA/1/temy.html', hwFile='OGA/homework-1-5.html';
const themes=['tyres','paper','routes','plots','stoves','apartments','tariffs'];
const expected=new Map([['routes',24],['tyres',21],['plots',8],['paper',4],['stoves',2],['apartments',8],['tariffs',6]]);
const warns=new Map([['1.6',2],['3.10',3],['3.15',5],['3.18',1],['4.7',3],['7.4',5]]);
const parse=(html,id)=>JSON.parse(html.split('<script id="'+id+'" type="application/json">')[1].split('</script>')[0]);
const load=(p,id)=>readFile(resolve(root,p),'utf8').then(s=>parse(s,id));
const guide=await load(guideFile,'ogeData');
const hw=await load(hwFile,'homeworkData');
const byId=new Map(guide.tasks.map(t=>[t.id,t]));
const tasksFor=(set)=>guide.tasks.filter(t=>String(t.contextId)===set);
const orig=new Map();
for(let n=1;n<=5;n++){
 const oldHomework=await readFile(resolve(root,'OGA/'+n+'/homework.html'),'utf8');
 const oldGuide=await readFile(resolve(root,'OGA/'+n+'/gaid.html'),'utf8');
 assert.ok(oldHomework.includes('id="ogeReplacement"')&&!oldHomework.includes('id="homeworkData"'));
 assert.ok(oldGuide.includes('id="ogeReplacement"')&&!oldGuide.includes('id="ogeData"'));
 const previous=parse(execFileSync('git',['show','788fa830:OGA/'+n+'/gaid.html'],{cwd:root,encoding:'utf8',maxBuffer:20e6}),'ogeData');
 for(const task of previous.tasks)orig.set(task.id,task);
}
assert.equal(guide.tasks.length,365);
assert.equal(byId.size,365);
const deck=new Map();
for(const task of guide.tasks){
 const k=String(task.contextId);
 if(!deck.has(k))deck.set(k,[]);
 const before=orig.get(task.id);
 assert.ok(before,'unknown source task '+task.id);
 for(const field of ['answers','statement','sourceId','contextId','sourceIssue','ungraded']){
  assert.deepEqual(task[field],before[field],task.id+' mutated '+field);
 }
 deck.get(k).push(task);
}
assert.equal(deck.size,73);
for(const [set,tasks] of deck){
 assert.deepEqual(tasks.map(t=>Number(t.examPosition)),[1,2,3,4,5],set+' wrong item progression');
 assert.equal(new Set(tasks.map(t=>t.themeSlug)).size,1,set+' mixed theme inside shared condition');
 assert.equal(tasks.filter(t=>t.ungraded).length,warns.has(set)?1:0,set+' source discrepancy changed');
 if(warns.has(set))assert.ok(tasks[warns.get(set)-1].sourceIssue);
}
for(const [slug,count] of expected){
 assert.equal([...deck.values()].filter(tasks=>tasks[0].themeSlug===slug).length,count,slug+' missing source sets');
}
const hwTasks=new Map(hw.tasks.map(t=>[t.id,t]));
assert.equal(hw.forms.length,7);
assert.equal(new Set(hw.forms.map(f=>f.id)).size,7);
for(const form of hw.forms){
 assert.ok(themes.includes(form.slug),form.slug+' unknown theme');
 assert.ok(/^HW-OGE\d{2}-/.test(form.id));
 assert.ok(!/^HW-OGE0[1-5]-GUIDE-PART\d-MONTHLY$/.test(form.id));
 assert.equal(form.taskIds.length,10,form.slug+' wrong volume');
 const seen=new Set();
 for(let i=0;i<form.taskIds.length;i+=5){
  const cards=form.taskIds.slice(i,i+5).map(id=>hwTasks.get(id));
  assert.deepEqual(cards.map(t=>Number(t.examNumber)),[1,2,3,4,5]);
  const context=String(cards[0].contextId);
  assert.ok(!seen.has(context),form.slug+' repeated context '+context);
  assert.ok(!warns.has(context),form.slug+' assigned invalid scoring context '+context);
  assert.ok(cards.every(t=>String(t.contextId)===context&&byId.get(t.id).themeSlug===form.slug));
  assert.ok(cards.every(t=>t.solution?.rule?.trim()&&t.solution?.steps?.length));
  seen.add(context);
 }
}
console.log('PASS 73 exact context chains, six labelled source issues and seven distinct homework IDs; retired URLs serve only forwarders');
const MIME={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg'};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname));
  if(!path.startsWith(root+sep)||!MIME[extname(path)])throw Error('not a local asset');
  const body=await readFile(path);
  res.writeHead(200,{'content-type':MIME[extname(path)],'cache-control':'no-store'}).end(body);
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch(process.env.OGE_CHROMIUM_PATH?{executablePath:process.env.OGE_CHROMIUM_PATH}:{});
async function openGuide(page,params,{offline=false}={}){
 await page.goto((offline?pathToFileURL(resolve(root,guideFile)).href:origin+'/'+guideFile)+params);
 const tools=page.locator('.oge-theme-tools');
 await tools.waitFor({state:'visible'});
 const theory=page.locator('dialog.oge-activity[data-kind=theory][open]');
 const skip=theory.locator('[data-theory=skip]');
 if(await skip.isVisible()){
  if(offline){
   const layout=await theory.locator('.th-head').evaluate(head=>{
    const nodes=[...head.querySelectorAll('strong,button')].filter(n=>n.getClientRects().length);
    const boxes=nodes.map(n=>n.getBoundingClientRect());const overlaps=boxes.some((a,i)=>boxes.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5));
    const undersized=nodes.filter(n=>n.matches('button')).some(n=>n.getBoundingClientRect().width<43.5||n.getBoundingClientRect().height<43.5||n.scrollWidth>n.clientWidth+2);
    return {overlaps,undersized};
   });
   assert.deepEqual(layout,{overlaps:false,undersized:false},'mobile theory header needs readable actions and hit targets');
  }
  await skip.click();
 }
 return tools;
}
function source(page,task){
 assert.ok(task);
 return page.waitForFunction(value=>document.getElementById('ogeSource')?.textContent?.trim().endsWith('· '+value),task.sourceId);
}
try{
 const ctx=await browser.newContext({offline:true,viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 try{
  const errors=[],network=[];
  await ctx.route(/^https?:/,route=>{network.push(route.request().url().split('?')[0]);return route.abort();});
  const p=await ctx.newPage();p.on('pageerror',err=>errors.push(err.message));
  const tools=await openGuide(p,'?theme=tyres',{offline:true});
  const tyres=[...deck.values()].filter(ts=>ts[0].themeSlug==='tyres');
  for(let i=0;i<5;i++){
   await source(p,tyres[0][i]);
   if(i!==4)await p.locator('#ogeNext').click();
  }
  await p.locator('#ogeNext').click();await source(p,tyres[1][0]);
  await p.locator('#ogePrev').click();await source(p,tyres[0][4]);
  const chooser=tools.getByRole('button',{name:/Темы/}).first();
  await chooser.focus();await p.keyboard.press('Enter');
  const choice=p.getByRole('button',{name:/Бумага/}).last();
  await choice.waitFor();await choice.focus();await p.keyboard.press('Enter');
  const paper=[...deck.values()].find(ts=>ts[0].themeSlug==='paper');
  await source(p,paper[0]);
  const paperTheory=p.locator('dialog.oge-activity[data-kind=theory][open] [data-theory=skip]');
  if(await paperTheory.isVisible())await paperTheory.click();
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'mobile horizontal overflow');
  await openGuide(p,'?set=3.16&task=4',{offline:true});
  await source(p,tasksFor('3.16')[3]);
  const rail=p.locator('#ogeMaterialViewport'),common=rail.locator('#ogeInlineContext'),question=rail.locator('#ogeStatement');
  await common.waitFor();
  assert.match(await common.innerText(),/Заводская маркировка/i);
  assert.ok(await common.locator('svg').count(),'wheel diagram stays inline');
  assert.ok((await question.innerText()).trim(),'question is on the same board');
  const railBox=await rail.boundingBox(),questionBox=await question.boundingBox();
  assert.ok(questionBox.y>=railBox.y&&questionBox.y<railBox.y+railBox.height,'current question visible on entry without scrolling');
  await p.getByRole('button',{name:'К условию',exact:true}).click();
  assert.ok(await rail.evaluate(node=>node.scrollTop>0),'condition shortcut moves the inline document');
  assert.equal(await p.locator('dialog[open]').count(),0,'no source popup required');
  await openGuide(p,'?set=2.1&task=2',{offline:true});
  await source(p,tasksFor('2.1')[1]);
  const graph=common.locator('svg[aria-label]').first(), materialInk=p.locator('#ogeMaterialInk path[data-ink-id]');
  await graph.waitFor();
  await rail.evaluate(e=>{
    const graph=e.querySelector('#ogeInlineContext svg[aria-label]');
    e.scrollTop+=graph.getBoundingClientRect().top-e.getBoundingClientRect().top-50;
  });
  await p.locator('[data-board-tool=pen]').click();
  const box=await graph.boundingBox(), view=await rail.boundingBox();
  const x=box.x+box.width*.38,y=Math.max(view.y+22,box.y+30);
  assert.ok(y+16<Math.min(view.y+view.height,box.y+box.height),'map point is visible for annotation');
  await p.mouse.move(x,y);await p.mouse.down();
  await p.mouse.move(x+22,y+12,{steps:6});await p.mouse.up();
  await materialInk.first().waitFor({state:'attached'});
  const before=await materialInk.first().boundingBox(), oldY=(await graph.boundingBox()).y;
  const saved=await rail.evaluate(e=>e.scrollTop);
  await rail.evaluate(e=>{e.scrollTop+=e.scrollHeight-e.clientHeight-e.scrollTop>=36?36:-36});
  await p.waitForFunction(previous=>Math.abs(document.querySelector('#ogeMaterialViewport').scrollTop-previous)>10,saved);
  const graphY=(await graph.boundingBox()).y;
  assert.ok(Math.abs(graphY-oldY)>10,'scroll actually moves the source');
  await p.waitForFunction(({before,delta})=>Math.abs(document.querySelector('#ogeMaterialInk path[data-ink-id]').getBoundingClientRect().y-before-delta)<3,
    {before:before.y,delta:graphY-oldY});
  await rail.evaluate((e,y)=>{e.scrollTop=y},saved);
  await p.waitForFunction(y=>Math.abs(document.querySelector('#ogeMaterialInk path[data-ink-id]').getBoundingClientRect().y-y)<3,before.y);
  await p.locator('[data-board-tool=cursor]').click();
  await p.locator('#ogeNext').click();await source(p,tasksFor('2.1')[2]);
  assert.equal(await materialInk.count(),0,'annotation must not leak into different question');
  await p.locator('#ogePrev').click();await source(p,tasksFor('2.1')[1]);
  await materialInk.first().waitFor({state:'attached'});
  await openGuide(p,'?set=8.2&task=1',{offline:true});
  await source(p,tasksFor('8.2')[0]);
  assert.ok(await common.locator('svg').count(),'tariff chart stays inline');
  assert.ok(await common.locator('table').count(),'tariff table stays inline');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'wide source does not overflow the full page');
  await openGuide(p,'?set=8.4&task=5',{offline:true});
  await source(p,tasksFor('8.4')[4]);
  await p.getByRole('button',{name:'К заданию',exact:true}).click();
  assert.match(await question.innerText(),/трафик действительно будет равен 700 Мб/);
  assert.equal(await question.locator('.of-expand').count(),0,'even the longest question stays expanded');
  assert.equal(await p.locator('dialog[open]').count(),0);
  await openGuide(p,'?set=3.10&task=3',{offline:true});
  await source(p,tasksFor('3.10')[2]);
  assert.match(await p.locator('.of-source-issue').first().innerText(),/47,3/);
  assert.deepEqual(errors,[]);
  const old=pathToFileURL(resolve(root,'OGA/4/gaid.html')).href+'?set=3.16&code=QA-DO-NOT-FORWARD&task=2';
  await p.goto(old,{waitUntil:'commit'});
  await source(p,tasksFor('3.16')[3]);
  assert.match(p.url(),/\/OGA\/1\/temy.html\?set=3\.16&task=4$/);
  assert.deepEqual(network,[]);
 }finally{await ctx.close();}
 console.log('PASS mobile offline exact-set navigation, keyboard theme switch, materials and disputed item note');
 const progressCtx=await browser.newContext({offline:true,viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
 try{
  const p=await progressCtx.newPage();
  const stat=async(n)=>p.waitForFunction(n=>{
   const bar=document.querySelector('#ogeProgressBar'),label=document.querySelector('#ogeProgressText');
   return bar?.value===n&&bar.max===5&&label?.textContent.trim()===n+' / 5 пройдено';
  },n,{timeout:5000});
  const show=async(set,n,done)=>{await source(p,tasksFor(set)[n-1]);await stat(done);};
  await openGuide(p,'?set=3.16&task=1',{offline:true});await show('3.16',1,0);
  const step=async(dir,set,n,done)=>{await p.locator('#oge'+dir).click();await show(set,n,done);};
  const jump=async(n,done)=>{await p.locator('#ogeIndex').selectOption(tasksFor('3.16')[n-1].id);await show('3.16',n,done);};
  await step('Next','3.16',2,1);await step('Prev','3.16',1,2);
  await step('Next','3.16',2,2);
  await jump(4,2);await jump(5,3);
  await step('Next','3.17',1,0);await step('Prev','3.16',5,4);
  await step('Prev','3.16',4,4);
  await step('Prev','3.16',3,4);await step('Next','3.16',4,5);
  await p.reload();await show('3.16',1,5);
  const graded=await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.endsWith(':solved')).flatMap(k=>JSON.parse(localStorage.getItem(k))));
  assert.deepEqual(graded,[],'navigation does not create solved answers');
  await openGuide(p,'?set=3.10&task=3',{offline:true});await show('3.10',3,0);
  await step('Next','3.10',4,1);
  const previousSolved=tasksFor('5.1')[0];
  await p.evaluate(({key,id})=>localStorage.setItem(key,JSON.stringify([id])),
    {key:guide.appId+':slideshow-v2:solved',id:previousSolved.id});
  await openGuide(p,'?set=5.1&task=1',{offline:true});await show('5.1',1,1);
  await step('Next','5.1',2,1);
 }finally{await progressCtx.close();}
 console.log('PASS independent completion by outgoing task, direct jump, previous, reload, and study-only question');
 const feedbackCtx=await browser.newContext({offline:true,viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 try{
  await feedbackCtx.addInitScript(()=>{
   window.testAnswerTones=[];
   const C=window.AudioContext||window.webkitAudioContext, oscillator=C.prototype.createOscillator;
   C.prototype.createOscillator=function(...args){
    const node=oscillator.apply(this,args),start=node.start;
    node.start=function(...args){window.testAnswerTones.push(this.frequency.value);return start.apply(this,args);};
    return node;
   };
  });
  const p=await feedbackCtx.newPage();
  await openGuide(p,'?set=3.16&task=1',{offline:true});await source(p,tasksFor('3.16')[0]);
  const answerResult=p.locator('#ogeResult'),sound=p.locator('#ogeSheetSound');
  const choice=value=>p.locator('#ogeStatement .of-options-grid button[data-of-choice="'+value+'"]');
  const answerState=kind=>p.waitForFunction(kind=>document.querySelector('#ogeResult')?.dataset.result===kind,kind,{timeout:5000});
  const tones=()=>p.evaluate(()=>window.testAnswerTones);
  const played=after=>p.waitForFunction(n=>window.testAnswerTones.length>n,after,{timeout:5000});
  assert.equal(await sound.getAttribute('aria-pressed'),'true','sound effects are on for a new visitor');
  assert.equal(await p.locator('#ogeInput').isVisible(),false,'single-choice answer needs no extra typing field');
  assert.equal(await p.locator('#ogeCheck').isVisible(),false,'single-choice answer needs no extra submit button');
  await choice('175').click();await answerState('bad');await played(0);
  assert.equal(await p.locator('#ogeInput').inputValue(),'175');
  assert.equal(await p.locator('#ogeProgressBar').evaluate(el=>el.value),0,'wrong choice is not correct progress');
  const wrong=await tones();
  await choice('195').focus();await p.keyboard.press('Enter');await answerState('good');await played(wrong.length);
  assert.equal(await p.locator('#ogeInput').inputValue(),'195');
  assert.equal(await p.locator('#ogeProgressBar').evaluate(el=>el.value),1,'correct choice counts with no extra check');
  const correct=(await tones()).slice(wrong.length);
  assert.notDeepEqual(wrong,correct,'wrong and correct cues differ');
  await sound.click();assert.equal(await sound.getAttribute('aria-pressed'),'false');
  await p.reload();await source(p,tasksFor('3.16')[0]);
  assert.equal(await sound.getAttribute('aria-pressed'),'false','explicit mute survives reload');
  await choice('175').click();await answerState('bad');assert.deepEqual(await tones(),[]);
  await openGuide(p,'?set=6&task=1',{offline:true});await source(p,tasksFor('6')[0]);
  assert.equal(await p.locator('#ogeCheck').isVisible(),true,'matching retains one complete-answer check');
  for(const [row,value] of ['3','1','2'].entries()){
   await p.locator('#ogeStatement button[data-of-row="'+row+'"][data-of-choice="'+value+'"]').click();
   assert.doesNotMatch(await answerResult.innerText(),/Верно!|Пока неверно/,'matching rows do not submit separately');
  }
  await p.locator('#ogeCheck').click();await answerState('good');
  await openGuide(p,'?set=3.16&task=2',{offline:true});await source(p,tasksFor('3.16')[1]);
  await p.locator('#ogeInput').fill('113,75');
  assert.doesNotMatch(await answerResult.innerText(),/Верно!|Пока неверно/);
  await p.locator('#ogeCheck').click();await answerState('good');
 }finally{await feedbackCtx.close();}
 console.log('PASS instant whole-option grading, strong distinct audio, saved mute and manual structured/numeric inputs');
 const ctx2=await browser.newContext({serviceWorkers:'block',viewport:{width:1000,height:800}});
 try{
  const messages=[],checks=[],posts=[];
  const id='STU-OGE-THEME-SIM',code='SYNTH-THEMED-PUPIL';
  const theme=hw.forms.find(f=>f.slug==='tyres');
  let allow=false,receipt=null;
  await ctx2.route('**/*',async r=>{
   const req=r.request(),url=new URL(req.url()),method=req.method();
   if(url.origin===origin)return r.continue();
   if(url.protocol!=='https:'||url.hostname!=='script.google.com')return r.abort();
   const headers={'access-control-allow-origin':'*'};
   if(method==='OPTIONS')return r.fulfill({status:204,headers:{...headers,'access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,OPTIONS'}});
   const packet=method==='POST'?req.postDataJSON():Object.fromEntries(url.searchParams);
   let reply;
   if(packet.action==='validateStudent'){
    messages.push(packet);
    reply=packet.code===code&&packet.programId==='OGE_MATH'?{ok:true,studentId:id,studentName:'Тестовый ученик',programId:'OGE_MATH'}:{ok:false,error:'Тестовый код ученика не найден'};
   }else if(packet.action==='checkHomeworkSubmission'){
    checks.push(packet);
    reply={ok:true,submitted:Boolean(receipt&&receipt.assignmentId===packet.assignmentId),assignmentId:packet.assignmentId,studentId:id,programId:'EGE_MATH',...(receipt?.assignmentId===packet.assignmentId?receipt:null)};
   }else if(packet.action==='submitHomework'&&method==='POST'){
    posts.push(packet);
    if(!allow)reply={ok:false,error:'Не найдено назначение этого ДЗ для ученика. Проверьте studentId и homeworkId.'};
    else{
     receipt={assignmentId:packet.assignmentId,eventId:packet.eventId,scorePercent:packet.scorePercent};
     reply={ok:true,saved:true,...receipt};
    }
   }else return r.abort();
   const cb=url.searchParams.get('callback');
   if(cb){assert.match(cb,/^[\w$]+$/);return r.fulfill({headers,contentType:'text/javascript',body:cb+'('+JSON.stringify(reply)+');'});}
   return r.fulfill({headers,contentType:'application/json',body:JSON.stringify(reply)});
  });
  const p=await ctx2.newPage();
  await p.addInitScript(saved=>{
   if(!sessionStorage.getItem('independentHarnessSeeded')){
    localStorage.setItem('egeStudentCode',saved);
    localStorage.setItem('egeStudentId','STU-OGE-THEME-SIM');
    sessionStorage.setItem('independentHarnessSeeded','1');
   }
  },code);
  await p.goto(origin+'/'+hwFile+'?theme=tyres');
  const cards=p.locator('.homework-case[data-practice-case]');
  await cards.first().waitFor();
  assert.equal(await cards.count(),2);
  for(const card of await cards.all()){
   assert.equal(await card.locator('.homework-context[open]').count(),1);
   const exam=await card.locator('.homework-question[data-exam-number]').evaluateAll(xs=>xs.map(x=>Number(x.dataset.examNumber)));
   assert.deepEqual(exam,[1,2,3,4,5]);
  }
  assert.ok(messages.some(p=>p.programId==='OGE_MATH'&&p.code===code));
  assert.equal(posts.length,0);
  const items=p.locator('.homework-question');
  const testTask=hwTasks.get(theme.taskIds[1]);
  await items.nth(1).locator('input[data-answer]').fill(String(testTask.answers[0]));
  assert.equal(await p.locator('#checkButton:visible, #homeworkParts a:visible, #returnToAnswers:visible').count(),0);
  assert.equal(await p.locator('#submitButton:visible').count(),1);
  const solutions=p.locator('details[data-homework-solution]');
  assert.equal(await solutions.count(),0);
  await p.locator('#submitButton').click();
  await p.getByText(/Не найдено назначение|попроси преподавателя|Попросите преподавателя/i).first().waitFor();
  assert.equal(await solutions.count(),0);
  assert.equal(posts.length,1);
  allow=true;
  await p.locator('#submitButton').click();
  await solutions.first().waitFor();
  assert.equal(await solutions.count(),10);
  assert.equal(posts.length,2);
  assert.equal(posts[0].eventId,posts[1].eventId);
  assert.equal(posts[1].assignmentId,theme.id);
  assert.equal(posts[1].programId,'OGE_MATH');
  assert.equal(posts[1].totalCount,10);
  assert.equal(posts[1].correctCount,1);
  await p.reload();await solutions.first().waitFor();
  assert.equal(await solutions.count(),10);
  assert.equal(posts.length,2);
  assert.ok(checks.every(p=>p.assignmentId===theme.id));
 }finally{await ctx2.close();}
 console.log('PASS themed homework exact case ordering, remembered OGE auth, unassigned denial, preserved event, confirmed and reloaded journal receipt');
}finally{
 await browser.close();
 await new Promise(r=>server.close(r));
}
