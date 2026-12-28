// Actual TAS cabinet entrypoints and exact staged manifest, synthetic data only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture,teacherPassword,programId} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),screens=process.env.TAS_BROWSER_ARTIFACTS&&join(process.env.TAS_BROWSER_ARTIFACTS,'global-sidebar');
if(screens)await mkdir(screens,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||process.env.CHROMIUM_PATH||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const themeIds=['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite'];
const exam='ЕГЭ (профильный уровень)',subject='Математика';
const taskId='10000000-0000-4000-8000-000000000016';
const task={id:taskId,revision:1,exam,subject,sourceId:'QA-16',number:16,topic:'Финансовая грамотность',subtopic:'Базовые задачи',familyId:null,difficulty:'2',banks:[{bankId:'qa',title:'Учебный банк'}],statement:[{type:'text',text:'Вычислите 2+2'}],answerKind:'exact',choices:[]};
const sets=[{id:'10000000-0000-4000-8000-999999999999',programId,title:'Финансовая грамотность',prompt:'Набор из банка задач · 1 задание',structured:true,isCurrent:true,canEdit:true,items:[{taskId,revision:1,maxPoints:1}],policy:{allowLate:true,allowResubmission:false,reveal:'afterGrading'},createdAt:'2026-12-27T18:00:00Z'}];
let representativeAccepted=false;
const errors=[];
async function newPage(){
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),path=u.pathname;
  if(u.origin!==fixture.origin)return r.abort();
  let body;
  if(r.request().method()==='GET'&&path.endsWith('/teacher/homework/native/tasks'))body=sets;
  if(path.endsWith('/teacher/practice/catalog'))body={tracks:[{exam,subject}],banks:[{id:'qa',title:'Учебный банк'}],topics:[{exam,subject,number:16,topic:task.topic,subtopic:task.subtopic,count:1}],difficulties:['2']};
  if(path.endsWith('/teacher/practice/tasks'))body={items:[task],offset:0,limit:10,total:1};
  if(path.endsWith('/teacher/practice/tasks/'+taskId))body=task;
  if(path.endsWith('/representative/accept')){assert.equal(r.request().method(),'POST');representativeAccepted=true;return r.fulfill({status:204});}
  if(path.endsWith('/representative/session')){assert.ok(representativeAccepted);body={studentName:'Fixture Student',classTitle:'Fixture Class',lessons:[]};}
  return body===undefined?r.continue():r.fulfill({status:200,json:body});
 });
 const page=await ctx.newPage();page.setDefaultTimeout(7500);page.on('pageerror',e=>errors.push(String(e)));return {ctx,page};
}
const toggle=p=>p.locator('[data-tas-rail-toggle]');
const shell=p=>p.locator('.tas-cab-frame');
const main=p=>p.locator('.tas-cab-main');
const nav=p=>p.locator('.tas-cab-nav');
const mobileToggle=p=>p.getByRole('button',{name:'Открыть меню',exact:true});
async function state(p,collapsed){
 await p.waitForFunction(value=>document.querySelector('.tas-cab-frame')?.getAttribute('data-rail-collapsed')===String(value),collapsed);
 assert.equal(await toggle(p).getAttribute('aria-label'),collapsed?'Развернуть боковую панель':'Свернуть боковую панель');
 assert.ok(await toggle(p).isVisible());
}
async function geometry(p){
 await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
 return shell(p).evaluate(el=>{
 const sidebar=el.querySelector('.tas-cab-sidebar'),main=el.querySelector('.tas-cab-main'),scroller=el.querySelector('.tas-cab-scroll');
 const r=x=>x.getBoundingClientRect().toJSON();
 return {viewportHeight:innerHeight,rail:r(sidebar),main:r(main),scroll:r(scroller),overflow:document.documentElement.scrollWidth>innerWidth+1,rows:[...el.querySelectorAll('[data-cabinet-nav]')].map(e=>({id:e.getAttribute('data-cabinet-nav'),height:r(e).height,width:r(e).width})),inert:main.inert};
 });}
async function checkNav(p,g){
 assert.ok(!g.overflow&&!g.inert&&g.rail.bottom<=g.viewportHeight+1&&g.main.bottom<=g.viewportHeight+1,'desktop shell must be usable and fit '+JSON.stringify(g));
 assert.ok(g.rows.length>1&&g.rows.every(x=>x.height>=44&&x.width>=44),'44px nav target size');
 for(const row of g.rows){
  const item=nav(p).locator(`[data-cabinet-nav="${row.id}"]`);
  await item.scrollIntoViewIfNeeded();
  assert.ok(await item.evaluate(n=>{const r=n.getBoundingClientRect(),scrollPane=n.closest('.tas-cab-nav').getBoundingClientRect();return r.top>=scrollPane.top-1&&r.bottom<=scrollPane.bottom+1&&n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),row.id+' nav clipped');
  // Accessible names must survive visual text hiding; empty name or pure numeric badge not acceptable.
  const snapshot=await item.ariaSnapshot();
  assert.match(snapshot,/(?:link|button) "[^"\n]*[А-Яа-яЁёA-Za-z][^"\n]*"/,row.id+' missing accessible name');
 }
 await nav(p).evaluate(e=>e.scrollTop=0);
}
async function actualClick(p,collapsed){
 await toggle(p).press('Enter');await state(p,collapsed);
 assert.ok(await toggle(p).evaluate(e=>e===document.activeElement),'desktop keyboard toggle must retain focus');
}
async function shot(p,n){if(screens){await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:join(screens,n+'.png'),animations:'disabled'});}}
async function route(p,id){
 await nav(p).locator(`[data-cabinet-nav="${id}"]`).click();
 await p.waitForFunction(id=>document.querySelector('.tas-cab-frame')?.getAttribute('data-cabinet-route')===id,id);
}
async function appearance(p,all=false){
 const control=p.getByRole('button',{name:'Оформление',exact:true});
 const b=await control.boundingBox();assert.ok(b&&b.width>=44&&b.height>=44,'appearance too small');
 await control.press('Enter');const dialog=p.getByRole('dialog',{name:'Оформление'});await dialog.waitFor();
 if(all){for(const id of themeIds){
  await chooseSelect(dialog.getByRole('combobox',{name:'Цветовая тема'}),id);
  assert.equal(await p.locator('[data-tas-appearance][data-theme-id]').first().getAttribute('data-theme-id'),id);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),id+' theme layout overflow');
 }}
 await dialog.getByRole('button',{name:'Готово'}).click();await dialog.waitFor({state:'hidden'});
 assert.ok(await control.evaluate(e=>document.activeElement===e),'appearance focus restore');
}
async function desktopMobile(p,role){
 // Test desktop 901, exact 900 breakpoint, short landscape, mobile 320, restore preference.
 await p.setViewportSize({width:901,height:900});await state(p,true);await checkNav(p,await geometry(p));
 await p.setViewportSize({width:900,height:900});await mobileToggle(p).waitFor();await nav(p).waitFor({state:'hidden'});
 assert.equal(await toggle(p).isVisible(),false,'desktop toggle should not compete with mobile menu');
 assert.equal(await main(p).evaluate(e=>e.inert),false);
 for(const [width,height] of [[900,900],[568,320],[320,700]]){
  await p.setViewportSize({width,height});await mobileToggle(p).click();await nav(p).waitFor();
  assert.equal(await main(p).evaluate(e=>e.inert),true,'mobile modal menu must inert main');
  assert.equal(await p.locator('.tas-cab-sidebar').getAttribute('aria-modal'),'true');
  const last=nav(p).locator('[data-cabinet-nav]').last();await last.focus();
  assert.ok(await last.evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+1&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),'mobile last nav unavailable');
  await p.keyboard.press('Escape');await nav(p).waitFor({state:'hidden'});
  assert.equal(await main(p).evaluate(e=>e.inert),false);
  assert.ok(await mobileToggle(p).evaluate(e=>e===document.activeElement),'Escape restore mobile focus');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 }
 await shot(p,role+'-mobile');await p.setViewportSize({width:901,height:900});await state(p,true);
 assert.equal(await nav(p).isVisible(),true);assert.equal(await main(p).evaluate(e=>e.inert),false);
 await p.setViewportSize({width:1440,height:900});await state(p,true);
}
async function teacher(){
 const {ctx,page:p}=await newPage();try{
  await p.goto(fixture.url+'teacher.html');
  await p.getByRole('heading',{name:'Не удалось восстановить вход'}).waitFor();await p.getByRole('button',{name:'Повторить',exact:true}).click();
  await p.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.invalid');await p.getByLabel('Пароль',{exact:true}).fill(teacherPassword);
  await p.getByRole('button',{name:'Войти',exact:true}).click();await chooseSelect(p.getByRole('combobox',{name:'Выберите кабинет'}),'north');await p.getByRole('button',{name:'Войти',exact:true}).click();
  await p.locator('[data-cabinet-role=teacher]').waitFor();await state(p,false);
  const expanded=await geometry(p);assert.ok(expanded.rail.width>=220&&expanded.rail.width<=228);await shot(p,'teacher-expanded');
  // Approved default from #646: compact editing workspace without explicit preference.
  await route(p,'homework');await p.locator('[data-tas-saved-set]').first().waitFor();
  await p.locator('[data-tas-react-teacher-homework]').getByRole('button',{name:/Создать набор/}).first().click();
  const editor=p.locator('[data-tas-saved-set-workspace]');await editor.getByRole('heading',{name:'Выберите задания по номерам'}).waitFor();await state(p,true);
  let compact=await geometry(p);assert.ok(compact.rail.width<=84&&compact.scroll.width-expanded.scroll.width>=125,'default editor does not reclaim width');await shot(p,'teacher-editor-default-compact');
  await actualClick(p,false);assert.equal(await editor.count(),1,'toggle remounted editor');
  // An explicit expanded rail must not squeeze the editor into unreadable columns.
  for(const width of [901,1024]){
   await p.setViewportSize({width,height:820});await state(p,false);
   const bank=editor.locator('.tse-work'),basket=editor.locator('.tse-basket'),pane=editor.locator('.tse-mobile-basket');
   await pane.waitFor();assert.ok(await bank.isVisible());assert.equal(await basket.isVisible(),false);
   assert.ok(await bank.evaluate(e=>e.clientWidth>=500&&e.scrollWidth<=e.clientWidth+1),'narrow desktop editor bank should own available width');
   await pane.click();await basket.waitFor();assert.equal(await bank.isVisible(),false);
   await pane.click();await bank.waitFor();assert.equal(await basket.isVisible(),false);
   // Actual hover must not make the primary ink unreadable in any theme.
   await pane.hover();
   const ratios=await pane.evaluate((el,ids)=>{
    const root=el.closest('[data-tas-appearance][data-theme-id]'),original=root.getAttribute('data-theme-id');
    const lum=color=>color.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
    return ids.map(id=>{root.setAttribute('data-theme-id',id);const style=getComputedStyle(el),a=lum(style.color),b=lum(style.backgroundColor);return [id,(Math.max(a,b)+.05)/(Math.min(a,b)+.05)];}).map((row,i,all)=>{if(i===all.length-1)root.setAttribute('data-theme-id',original);return row;});
   },themeIds);
   for(const [id,ratio] of ratios)assert.ok(ratio>=4.5,id+' basket hover contrast '+ratio);
   await shot(p,'teacher-editor-expanded-'+width);
  }
  await p.setViewportSize({width:1440,height:900});await state(p,false);
  const name=editor.getByRole('textbox',{name:'Название набора'});await name.fill('Черновик QA');
  await actualClick(p,true);assert.equal(await name.inputValue(),'Черновик QA','lost editor draft on collapse');
  await actualClick(p,false);assert.equal(await name.inputValue(),'Черновик QA','lost editor draft on expansion');await shot(p,'teacher-editor-expanded');
  // Reload route; no writes or submits. Explicit expanded should win on any route.
  await p.reload();await p.locator('[data-cabinet-role=teacher]').waitFor();await state(p,false);
  await route(p,'home');await state(p,false);const before=await geometry(p);
  await actualClick(p,true);compact=await geometry(p);assert.ok(compact.rail.width<=84&&compact.scroll.width-before.scroll.width>=125,'desktop grid did not reclaim width');await checkNav(p,compact);await shot(p,'teacher-collapsed');
  for(const id of ['students','lessons','homework','library','results','home']){await route(p,id);await state(p,true);assert.ok(!(await geometry(p)).overflow);assert.equal(await nav(p).locator(`[data-cabinet-nav="${id}"]`).getAttribute('aria-current'),'page');}
  await p.reload();await p.locator('[data-cabinet-role=teacher]').waitFor();await state(p,true);
  await appearance(p,true);await desktopMobile(p,'teacher');await actualClick(p,false);await actualClick(p,true);
  const logout=p.getByRole('button',{name:'Выйти',exact:true});await logout.click();await p.getByLabel('Почта преподавателя',{exact:true}).waitFor();
  console.log('PASS teacher shared nav, approved editor default, editor draft, geometry, route/state/reload, 12 themes, 900/901 mobile, logout');
 }finally{await ctx.close();}
}
async function student(){
 const {ctx,page:p}=await newPage();try{
  await ctx.addCookies([{name:'qa_student',value:'1',url:fixture.origin,httpOnly:true}]);await p.goto(fixture.url+'student.html');await p.locator('[data-cabinet-role=student]').waitFor();await state(p,false);
  await route(p,'files');await p.locator('.tas-student-view[aria-label="Файлы от преподавателя"] [data-tas-read-state=empty]').waitFor();
  for(const width of [1440,1024]){
   await p.setViewportSize({width,height:900});await state(p,false);const before=await geometry(p);await actualClick(p,true);const after=await geometry(p);
   assert.ok(after.rail.width<=84&&after.scroll.width-before.scroll.width>=125,'student layout did not reclaim width '+JSON.stringify({width,before:before.scroll.width,after:after.scroll.width}));
   await checkNav(p,after);await actualClick(p,false);
  }
  await p.setViewportSize({width:1440,height:900});await actualClick(p,true);await shot(p,'student-collapsed');
  for(const id of ['recordings','announcements','works','account','files']){await route(p,id);await state(p,true);assert.ok(!(await geometry(p)).overflow);}
  await p.reload();await p.locator('[data-cabinet-role=student]').waitFor();await state(p,true);await appearance(p,false);await desktopMobile(p,'student');
  await actualClick(p,false);await p.reload();await p.locator('[data-cabinet-role=student]').waitFor();await state(p,false);
  await actualClick(p,true);await p.getByRole('button',{name:'Выйти',exact:true}).first().click();await shell(p).waitFor({state:'hidden'});
  console.log('PASS student shared nav, geometry, route/state/reload, appearance, breakpoint, logout');
 }finally{await ctx.close();}
}
async function representative(){
 const {ctx,page:p}=await newPage();try{
  // Representative is a separate single-page cabinet without a global navigation rail by design.
  await p.goto(fixture.url+'student.html?view=representative');await p.getByLabel('Код приглашения').fill('ab'.repeat(32));
  await p.getByRole('button',{name:'Открыть доступ',exact:true}).click();await p.getByRole('heading',{name:'Fixture Student',exact:true}).waitFor();
  assert.equal(await shell(p).count(),0);assert.equal(await toggle(p).count(),0);assert.ok(await p.getByRole('button',{name:'Выйти',exact:true}).isVisible());
  await p.setViewportSize({width:320,height:700});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await shot(p,'representative-mobile');
  console.log('PASS representative entry/cabinet remains fully reachable, no spurious sidebar');
 }finally{await ctx.close();}
}
try{await teacher();await student();await representative();assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);console.log('PASS global sidebar acceptance');}finally{await browser.close();await fixture.close();}
