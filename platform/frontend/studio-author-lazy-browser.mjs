import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';

// Native teacher author child only; actual role cabinets in isolated Chromium.
// This does not claim the static JS URL is a server-side entitlement boundary.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),manifest=f.manifest;
assert.equal(manifest.schema,10);assert.equal(manifest.files.length,38);
const author=manifest.roles.teacher.studioAuthor;
const teacherPlayer=manifest.roles.teacher.studioPlayer,studentPlayer=manifest.roles.student.studioPlayer;
assert.match(teacherPlayer,/^teacher-studio-player-[A-Za-z0-9_-]{8}\.mjs$/);assert.match(studentPlayer,/^student-studio-player-[A-Za-z0-9_-]{8}\.mjs$/);
assert.deepEqual(manifest.files.filter(x=>x.kind==='studio-player-script').map(x=>x.fileName).sort(),[studentPlayer,teacherPlayer].sort());
assert.ok(manifest.files.filter(x=>x.kind==='studio-player-script').every(x=>x.bytes>0&&x.bytes<=120000));
assert.match(author,/^teacher-studio-author-[A-Za-z0-9_-]{8}\.mjs$/);
assert.equal(manifest.roles.student.studioAuthor,undefined);
assert.deepEqual(manifest.files.filter(x=>x.kind==='studio-author-script').map(x=>x.fileName),[author]);
assert.ok(manifest.files.find(x=>x.fileName===author).bytes<=100000);
const button=(root,name)=>root.getByRole('button',{name,exact:true});
const id='11111111-2222-4333-8444-000000000001';
const document={schemaVersion:1,title:'QA saved draft',pages:[{id:'p',blocks:[{id:'b',type:'theory',version:1,config:{text:'Синтетическое объяснение.'}}]}]};
const row={id,title:document.title,draftRevision:1,latestVersion:null,updatedAt:'2026-12-31T00:00:00Z'};
const apiPath=u=>u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const errors=[],unexpectedWrites=[],failures=[];let browser;
async function scenario(role,fail=false){
 const ctx=await browser.newContext({locale:'ru-RU',viewport:{width:1440,height:900},timezoneId:'Europe/Moscow',reducedMotion:'reduce',serviceWorkers:'block'});
 const observed=[];let release;const hold=new Promise(resolve=>{release=resolve;});
 await ctx.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:f.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),path=apiPath(u);
  if(u.origin!==f.origin)return r.abort('blockedbyclient');
  observed.push(u.pathname);
  if(u.pathname.endsWith('/'+(fail?teacherPlayer:author))){await hold;return fail?r.fulfill({status:404,body:''}):r.continue();}
  if(path.includes('/studio/')){
   if(q.method()!=='GET'){unexpectedWrites.push([role,path,q.method()]);return r.fulfill({status:500,json:{code:'unexpected_write'}});}
   if(path==='teacher/studio/lessons')return r.fulfill({json:[row]});
   if(path==='teacher/studio/lessons/'+id)return r.fulfill({json:{...row,document}});
   if(path==='student/studio/assignments')return r.fulfill({json:{items:[],nextOffset:null}});
   if(path==='student/studio/sessions')return r.fulfill({json:[]});
   failures.push([role,path]);return r.fulfill({status:404,json:{code:'not_found'}});
  }
  return r.continue();
 });
 const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
 const childCount=()=>observed.filter(x=>x.endsWith('/'+author)).length;
 const playerCount=name=>observed.filter(x=>x.endsWith('/'+name)).length;
 try{
  await p.goto(f.url+role+'.html');const shell=p.locator('[data-tas-react-shell][data-cabinet-role="'+role+'"]'),retry=button(p,'Повторить');
  await shell.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await shell.waitFor();
  assert.equal(childCount(),0,'no author child in initial cabinet');assert.equal(playerCount(teacherPlayer)+playerCount(studentPlayer),0,'no player in initial cabinet');
  await p.locator('[data-cabinet-nav=studio]').click();
  const studio=p.locator(role==='teacher'?'[data-tas-studio]':'[data-tas-studio-student]');await studio.waitFor();
  assert.equal(childCount(),0,'no author child on plain Studio list');assert.equal(playerCount(teacherPlayer)+playerCount(studentPlayer),0,'no player on plain Studio list');
  if(role==='student'){
   assert.equal(observed.filter(x=>x.endsWith('/'+manifest.roles.teacher.studioStylesheet)).length,0);
   return;
  }
  if(fail){
   const requested=p.waitForRequest(r=>r.url().endsWith('/'+teacherPlayer));
   await button(studio,'Открыть: '+row.title).click();await button(studio,'Изменить этап').click();await requested;
   const title=studio.getByRole('textbox',{name:'Название урока',exact:true});await title.fill('QA unsaved edit retained');
   assert.equal(playerCount(teacherPlayer),1,'teacher inspector loads exact player only after opening editor');assert.equal(childCount(),0,'previews/provenance author child did not replace inspector');assert.equal(playerCount(studentPlayer),0);
   await p.getByText('Открываем инструмент Studio…',{exact:true}).waitFor();
   assert.equal(await title.inputValue(),'QA unsaved edit retained');release();
   await p.getByText(/Не удалось открыть инструмент Studio\. Черновик не изменён/).waitFor();
   assert.equal(await title.inputValue(),'QA unsaved edit retained');assert.ok(await button(studio,'Сохранить черновик').isEnabled());
   assert.equal(playerCount(teacherPlayer),1,'one failed exact inspector child; no fallback script/provider');assert.equal(playerCount(studentPlayer),0);
  }else{
   const requested=p.waitForRequest(r=>r.url().endsWith('/'+author));
   await button(studio,'Библиотека сцен').click();await requested;
   const library=p.getByRole('dialog',{name:'Библиотека сцен',exact:true});
   await library.getByText('Открываем инструмент Studio…',{exact:true}).waitFor();
   assert.equal(await library.locator('[data-studio-mechanic-preview]').count(),0,'no premature demo before child arrives');
   release();await button(library,'Посмотреть: Теория и задача').waitFor();assert.equal(await library.locator('[data-studio-mechanic-preview]').count(),0,'gallery does not initialize demo');await button(library,'Посмотреть: Теория и задача').click();await library.locator('[data-studio-mechanic-preview=guided-check] [data-studio-renderer=teacher-preview]').waitFor();
   assert.ok(await p.evaluate(name=>Array.from(document.styleSheets).some(sheet=>sheet.href?.endsWith('/'+name)&&sheet.cssRules.length>0),manifest.roles.teacher.studioStylesheet),'author CSS active before demo mounts');
   await button(library,'Закрыть').click();await library.waitFor({state:'detached'});
   await button(studio,'Библиотека сцен').click();await button(library,'Посмотреть: Теория и задача').click();await library.locator('[data-studio-mechanic-preview=guided-check]').waitFor();
   assert.equal(childCount(),1,'cached author child only once on repeated open');assert.equal(playerCount(studentPlayer),0,'teacher never loads student player');assert.ok(playerCount(teacherPlayer)<=1,'native game preview shares one exact player child');
  }
 }finally{release();await ctx.close();}
}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 await scenario('teacher');await scenario('student');await scenario('teacher',true);
 assert.deepEqual(unexpectedWrites,[]);assert.deepEqual(failures,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('STUDIO_AUTHOR_LAZY_BROWSER_PASS: exact teacher child not loaded on cabinet/Studio list or learner; delayed load, existing CSS before demo, cached reopen, failed lazy inspector preserves unsaved teacher title and no implicit writes. Synthetic fixture.');
}finally{await browser?.close();await f.close();}
