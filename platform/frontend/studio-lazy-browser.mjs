import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),manifest=fixture.manifest;
// Schema 4 was the exact pre-homework package; schema 5 adds one role-local
// JS/CSS pair per role. No unknown schema or extra assets are admitted here.
assert.ok([4,5,6,7,8,9,10,11].includes(manifest.schema),'known exact role package');
assert.equal(manifest.files.length,manifest.schema>=10?38:manifest.schema===9?37:manifest.schema===8?35:manifest.schema===7?33:manifest.schema===6?32:manifest.schema===5?31:27);
const expectedSiblings=['lesson-board-ui.mjs','lesson-video-call.css','lesson-video-call.mjs','lesson-video-livekit-2-18-6.mjs','lesson-video-livekit-license.mjs',...(manifest.schema>=11?['browser-session.mjs']:[])].sort();
assert.deepEqual(manifest.dependencies.map(row=>row.fileName).sort(),expectedSiblings);
for(const dependency of manifest.dependencies){assert.ok(dependency.bytes>0&&dependency.bytes<=2000000);assert.match(dependency.sha256,/^[a-f0-9]{64}$/);}
for(const role of ['teacher','student'])assert.equal(manifest.roles[role].imports.includes('../browser-session.mjs'),manifest.schema>=11);
const hasHomework=manifest.schema>=5;
const owner=manifest.roles.teacher.practiceOwner;assert.equal(manifest.roles.student.practiceOwner,undefined);if(manifest.schema>=10){assert.match(owner,/^teacher-practice-owner-[A-Za-z0-9_-]{8}\.mjs$/);const rows=manifest.files.filter(x=>x.kind==='practice-owner-script');assert.equal(rows.length,1);assert.equal(rows[0].fileName,owner);assert.ok(rows[0].bytes>0&&rows[0].bytes<=30000);}else assert.equal(owner,undefined);
const trainers=['teacher','student'].map(role=>manifest.roles[role].practiceTrainer);if(manifest.schema>=9){for(const [i,role] of ['teacher','student'].entries()){assert.match(trainers[i],new RegExp('^'+role+'-practice-trainer-[A-Za-z0-9_-]{8}\\.mjs$'));const row=manifest.files.find(x=>x.fileName===trainers[i]);assert.equal(row.kind,'practice-trainer-script');assert.ok(row.bytes>0&&row.bytes<=120000);}assert.equal(manifest.files.filter(x=>x.kind==='practice-trainer-script').length,2);}else assert.ok(trainers.every(x=>x===undefined));
const studioCss=manifest.roles.teacher.studioStylesheet,studioAuthor=manifest.roles.teacher.studioAuthor;
assert.equal(manifest.roles.student.studioAuthor,undefined);
if(manifest.schema>=7){assert.match(studioAuthor,/^teacher-studio-author-[A-Za-z0-9_-]{8}\.mjs$/);const rows=manifest.files.filter(row=>row.kind==='studio-author-script');assert.equal(rows.length,1);assert.equal(rows[0].fileName,studioAuthor);assert.ok(rows[0].bytes>0&&rows[0].bytes<=100000);}else assert.equal(studioAuthor,undefined);
assert.equal(manifest.roles.student.studioStylesheet,undefined);
if(manifest.schema>=6){assert.match(studioCss,/^teacher-studio-[A-Za-z0-9_-]{8}\.css$/);const rows=manifest.files.filter(row=>row.kind==='studio-css');assert.equal(rows.length,1);assert.equal(rows[0].fileName,studioCss);assert.ok(rows[0].bytes>0&&rows[0].bytes<=25000);}else assert.equal(studioCss,undefined);
assert.equal(manifest.files.filter(row=>row.kind==='homework-script'||row.kind==='homework-css').length,hasHomework?4:0);
for(const role of ['teacher','student']){
 const row=manifest.files.find(row=>row.fileName===manifest.roles[role].studio);
 assert.match(row.fileName,new RegExp('^'+role+'-studio-[A-Za-z0-9_-]{8}\\.mjs$'));
 assert.equal(row.kind,'studio-script');assert.ok(row.bytes>0&&row.bytes<=240000);
 assert.ok(manifest.files.find(row=>row.fileName===manifest.roles[role].script).bytes<=1000000);
 if(manifest.schema>=8){const player=manifest.roles[role].studioPlayer;assert.match(player,new RegExp('^'+role+'-studio-player-[A-Za-z0-9_-]{8}\\.mjs$'));const entry=manifest.files.find(row=>row.fileName===player);assert.equal(entry.kind,'studio-player-script');assert.ok(entry.bytes>0&&entry.bytes<=120000);}else assert.equal(manifest.roles[role].studioPlayer,undefined);
 if(hasHomework){
  for(const [field,kind,extension,cap] of [['homework','homework-script','mjs',240000],['homeworkStylesheet','homework-css','css',55000]]){
   const file=manifest.roles[role][field];
   assert.match(file,new RegExp('^'+role+'-homework-[A-Za-z0-9_-]{8}\\.'+extension+'$'));
   const rows=manifest.files.filter(row=>row.fileName===file);
   assert.equal(rows.length,1);assert.equal(rows[0].kind,kind);
   assert.ok(rows[0].bytes>0&&rows[0].bytes<=(role==='teacher'&&kind==='homework-css'?75000:cap),role+' '+kind+' within cap');
  }
 }else{
  assert.equal(manifest.roles[role].homework,undefined);
  assert.equal(manifest.roles[role].homeworkStylesheet,undefined);
 }
}
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[];
async function run(role,fail=false,cssGate=false){
 const ctx=await browser.newContext({locale:'ru-RU',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 const requested=[];let release;
 const held=new Promise(resolve=>{release=resolve;});let releaseCss;
 const cssHeld=new Promise(resolve=>{releaseCss=resolve;});
 const urlForRole=manifest.roles[role].studio;
 await ctx.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==fixture.origin)return r.abort('blockedbyclient');
  requested.push(u.pathname);
  if(u.pathname.endsWith('/'+urlForRole)){
   await held;
   return fail&&!cssGate?r.fulfill({status:404,body:''}):r.continue();
  }
  if(cssGate&&u.pathname.endsWith('/'+studioCss)){await cssHeld;return fail?r.fulfill({status:404,body:''}):r.continue();}
  if(u.pathname.endsWith('/api/v1/teacher/studio/lessons'))return r.fulfill({json:[]});
  if(u.pathname.endsWith('/api/v1/student/studio/assignments'))return r.fulfill({json:{items:[],nextOffset:null}});
  if(u.pathname.endsWith('/api/v1/student/studio/sessions'))return r.fulfill({json:[]});
  return r.continue();
 });
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 p.on('pageerror',error=>errors.push(String(error)));
 try{
  await p.goto(fixture.url+role+'.html');
  const shell=p.locator('[data-tas-react-shell][data-cabinet-role="'+role+'"]');
  const retry=p.getByRole('button',{name:'Повторить',exact:true});await shell.or(retry).first().waitFor();
  if(await retry.isVisible())await retry.click();await shell.waitFor();
  const nav=p.locator('[data-cabinet-nav=studio]');
  assert.equal(requested.filter(path=>/\/(?:teacher|student)-studio-/.test(path)).length,0,'Studio must not be fetched in initial cabinet');
  assert.equal(requested.filter(path=>/\/(?:teacher|student)-homework-/.test(path)).length,0,'Homework must not be fetched in initial cabinet');
  await nav.click();await p.getByText('Открываем Studio…',{exact:true}).waitFor();release();
  if(cssGate){
   // Hold CSS independently from JS: never show unstyled editor while its lazy
   // stylesheet is in flight. If it fails, keep the same cabinet fallback.
   await p.waitForFunction(name=>Array.from(document.querySelectorAll('link[rel=stylesheet]')).some(x=>x.href.endsWith('/'+name)),studioCss);
   assert.equal(await p.locator('[data-tas-studio]').count(),0,'teacher Studio rendered before CSS receipt');
   assert.equal(await p.getByText('Открываем Studio…',{exact:true}).isVisible(),true);
   releaseCss();
  }
  if(fail){
   await p.getByText('Не удалось открыть Studio.',{exact:false}).waitFor();
   await p.getByRole('button',{name:'Обновить страницу',exact:true}).waitFor();
   await p.locator('[data-cabinet-nav=overview]').click();
   await p.locator('[data-tas-react-shell][data-cabinet-route=overview]').waitFor();
   assert.equal(await p.getByText('Не удалось открыть Studio.',{exact:false}).count(),0);
  }else{
   await p.locator(role==='teacher'?'[data-tas-studio]':'[data-tas-studio-student]').waitFor();
   if(cssGate)assert.ok(await p.evaluate(name=>Array.from(document.styleSheets).some(sheet=>sheet.href?.endsWith('/'+name)&&sheet.cssRules.length>0),studioCss),'lazy teacher rules active when editor mounts');
   const home=p.locator('[data-cabinet-nav='+(role==='teacher'?'overview':'works')+']');
   await home.click();await nav.click();
   await p.locator(role==='teacher'?'[data-tas-studio]':'[data-tas-studio-student]').waitFor();
  }
  assert.equal(await p.locator('#tas-react-cabinet-root').count(),1);
  assert.equal(await shell.count(),1);
  const chunks=requested.filter(path=>/\/(?:teacher|student)-studio-/.test(path));
  // Vite deliberately rejects the preloaded stylesheet before requesting the
  // dynamic JS import. A failed CSS must therefore not fetch or mount Studio.
  const expectedJs=cssGate&&fail?0:1,expectedCss=role==='teacher'&&studioCss?1:0;
  assert.equal(chunks.length,expectedJs+expectedCss,'Only the exact admitted role assets are fetched');
  assert.equal(chunks.filter(path=>path.endsWith('/'+urlForRole)).length,expectedJs,'CSS failure prevents Studio module loading');
  assert.equal(chunks.filter(path=>studioCss&&path.endsWith('/'+studioCss)).length,expectedCss);
  if(studioAuthor)assert.equal(requested.filter(path=>path.endsWith('/'+studioAuthor)).length,0,'Author child is not fetched by catalogue or student');
  for(const name of [manifest.roles.teacher.studioPlayer,manifest.roles.student.studioPlayer].filter(Boolean))assert.equal(requested.filter(path=>path.endsWith('/'+name)).length,0,'Native player child is not fetched by empty catalogue');
  assert.equal(requested.filter(path=>/\/(?:teacher|student)-homework-/.test(path)).length,0,'Opening Studio must not fetch role homework JS/CSS');
 }finally{release();releaseCss();await ctx.close();}
}
try{
 await run('teacher');await run('student');await run('teacher',true);
 if(studioCss){await run('teacher',false,true);await run('teacher',true,true);}
 assert.deepEqual(errors,[]);
 console.log('STUDIO_LAZY_BROWSER_PASS: initial teacher/student cabinet, delayed own Studio, single React owner, cached return, failure stays in cabinet.');
}finally{await browser.close();await fixture.close();}
