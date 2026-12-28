import {openOneOff} from './saved-set-browser-helpers.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture({classStatistics:true,legacyPupil:true});
const b=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const ctx=await b.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'no-preference',serviceWorkers:'block'});
await ctx.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());
await ctx.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
const p=await ctx.newPage();p.setDefaultTimeout(7500);
const faults=[],dialogs=[];p.on('pageerror',err=>faults.push(err.message));p.on('dialog',d=>{dialogs.push(d.type());void d.dismiss();});
const nextFrame=()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>r())));
const openApp=async()=>{
 await p.getByRole('button',{name:'Оформление',exact:true}).click();
 await p.getByRole('dialog',{name:'Оформление',exact:true}).waitFor();
};
const motionFrame=p.locator('[data-tas-appearance]');
const opener=p.getByRole('button',{name:'Оформление',exact:true});
try{
 await p.goto(f.url+'teacher.html');
 await p.getByRole('button',{name:'Повторить',exact:true}).click();
 await p.locator('[data-tas-react-shell][data-cabinet-role=teacher]').waitFor();
 assert.equal(await motionFrame.evaluate(e=>e.getAttribute('data-ui-motion-effective')??e.getAttribute('data-motion-effective')),'on');
 // Use library/main rather than a menu when small. Open mobile navigation first if necessary.
 for(const width of [320,390,768,1440]){
   await p.setViewportSize({width,height:844});
   if(width<=900){const menu=p.locator('.tas-cab-menu');await menu.waitFor({state:'visible'});if(await menu.getAttribute('aria-expanded')!=='true')await menu.click();await p.locator('.tas-cab-frame[data-menu-open=true]').waitFor();}
   await opener.waitFor({state:'visible'});
   await openApp();
   const dialog=p.locator('.tas-appearance-dialog'),select=p.getByRole('combobox',{name:'Цветовая тема',exact:true});
   const support=await dialog.evaluate(e=>CSS.supports('transition-behavior','allow-discrete')&&CSS.supports('overlay','auto'));
   await p.waitForTimeout(200);
   await select.click();
   const popup=p.locator('.tas-select-popup[data-visual-state=open]');
   await popup.waitFor();assert.equal(await popup.evaluate(e=>getComputedStyle(e).animationName),'tas-popup-enter');
   const geometry=await popup.evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight}});
   assert(geometry.left>=-1&&geometry.top>=-1&&geometry.right<=geometry.width+1&&geometry.bottom<=geometry.height+1);
   // Direct native keyboard event: semantics change synchronously, the inert
   // visual layer may remain for 90ms. Its options immediately disappear from AX.
   await select.press('Escape');
   assert.equal(await select.getAttribute('aria-expanded'),'false');assert(await select.evaluate(e=>document.activeElement===e));
   assert.equal(await p.getByRole('listbox').count(),0);assert(await dialog.evaluate(e=>e.open));
   const closing=await p.locator('.tas-select-popup[data-visual-state=closing]').evaluateAll(els=>els.map(e=>({inert:e.inert,hidden:e.getAttribute('aria-hidden'),pointer:getComputedStyle(e).pointerEvents})));
   assert(closing.every(x=>x.inert&&x.hidden==='true'&&x.pointer==='none'));
   await select.press('Enter');assert.equal(await select.getAttribute('aria-expanded'),'true');
   assert.equal(await p.locator('.tas-select-popup[data-visual-state=open]').count(),1);
   await select.press('Escape');await p.locator('.tas-select-popup').waitFor({state:'detached'});
   await p.getByRole('button',{name:'Готово',exact:true}).click();
   assert.equal(await dialog.evaluate(e=>e.open),false);
   await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Оформление');
   if(support){const state=await dialog.evaluate(e=>({pointer:getComputedStyle(e).pointerEvents,display:getComputedStyle(e).display,inert:e.inert,hidden:e.getAttribute('aria-hidden')}));assert.equal(state.pointer,'none');assert.equal(state.inert,true);assert.equal(state.hidden,'true');assert.equal(await p.getByRole('dialog',{name:'Оформление'}).count(),0);}
   await p.waitForTimeout(150);
   assert.equal(await p.getByRole('dialog',{name:'Оформление'}).count(),0);
   console.log('PASS overlay',width,{support,visualClosingRows:closing.length});
 }
 // Native form drawers slide by inset without creating a transformed popup containing block.
 await p.getByRole('button',{name:'Оформление',exact:true}).click();await p.getByRole('dialog',{name:'Оформление'}).waitFor();
 await p.emulateMedia({reducedMotion:'reduce'});await p.waitForFunction(()=>{const e=document.querySelector('[data-tas-appearance]');return (e?.getAttribute('data-ui-motion-effective')??e?.getAttribute('data-motion-effective'))==='off'&&matchMedia('(prefers-reduced-motion: reduce)').matches;});
 const theme=p.getByRole('combobox',{name:'Цветовая тема',exact:true});await theme.click();
 assert.equal(await p.locator('.tas-select-popup').evaluate(e=>getComputedStyle(e).animationName),'none');
 await theme.press('Escape');assert.equal(await p.locator('.tas-select-popup').count(),0);
 await p.keyboard.press('Escape');await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Оформление');
 await p.emulateMedia({reducedMotion:'no-preference'});await p.waitForFunction(()=>{const e=document.querySelector('[data-tas-appearance]');return (e?.getAttribute('data-ui-motion-effective')??e?.getAttribute('data-motion-effective'))==='on';});
 await p.locator('[data-cabinet-nav=homework]').click();
 await openOneOff(p);
 const form=p.getByRole('dialog',{name:'Назначить ДЗ',exact:true});await form.waitFor();
 assert.equal(await form.evaluate(e=>getComputedStyle(e).animationName),'tas-form-drawer-enter');
 assert.notEqual(await form.getAttribute('data-tas-form-drawer'),null);
 assert.equal(await form.evaluate(e=>getComputedStyle(e).transform),'none');
 await p.keyboard.press('Escape');await form.waitFor({state:'detached'});
 const backdrops=await p.locator('.tas-dialog-backdrop-exit').evaluateAll(nodes=>nodes.map(e=>({inert:e.inert,hidden:e.getAttribute('aria-hidden'),pointer:getComputedStyle(e).pointerEvents})));assert(backdrops.every(x=>x.inert&&x.hidden==='true'&&x.pointer==='none'));await p.locator('.tas-dialog-backdrop-exit').waitFor({state:'detached'});
 assert.equal(await p.getByRole('button',{name:'Назначить разовое задание',exact:true}).evaluate(e=>document.activeElement===e),true);
 // Actual editable forms share sliding native entry (no CSS transform, preserving fixed popup geometry)
 // and immediate semantic close. Read-only and destructive dialogs keep old positioning.
 const families=[['overview','+ Создать класс','tas-class-sheet'],
  ['lessons','Добавить занятие','tas-day-dialog'],['library','Загрузить файл','tas-lib-dialog'],
  ['invoices','Новый счёт','tas-fin-dialog'],['subscriptions','Настроить абонемент','tas-fin-dialog']];
 for(const [route,title,cls] of families){
   await p.locator('[data-cabinet-nav="'+route+'"]').click();
   const trigger=p.getByRole('button',{name:title,exact:true});await trigger.click();
   const dialog=p.locator('dialog[open].'+cls);await dialog.waitFor();
   const style=await dialog.evaluate(e=>({animation:getComputedStyle(e).animationName,transform:getComputedStyle(e).transform,focus:e.contains(document.activeElement)}));
   assert.deepEqual(style,{animation:'tas-form-drawer-enter',transform:'none',focus:true});
   await p.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
   assert(await trigger.evaluate(e=>document.activeElement===e),title+' focus');
 }
 await p.locator('[data-cabinet-nav=students]').click();
 await p.getByRole('button',{name:'Открыть карточку',exact:true}).first().click();
 const editPupil=p.getByRole('button',{name:'Редактировать профиль',exact:true});await editPupil.click();
 const pupilDialog=p.locator('dialog[open].tas-stu-dialog');await pupilDialog.waitFor();
 assert.deepEqual(await pupilDialog.evaluate(e=>({animation:getComputedStyle(e).animationName,transform:getComputedStyle(e).transform,focus:e.contains(document.activeElement)})),{animation:'tas-form-drawer-enter',transform:'none',focus:true});
 await p.keyboard.press('Escape');await pupilDialog.waitFor({state:'detached'});
 assert(await editPupil.evaluate(e=>document.activeElement===e),'edit pupil focus');
 await p.locator('[data-cabinet-nav=results]').click();
 await p.getByRole('button',{name:/Арифметика/}).first().click();
 let detail=p.locator('dialog[open].tas-results-sheet');await detail.waitFor();
 assert.equal(await detail.evaluate(e=>getComputedStyle(e).animationName),'tas-overlay-enter');await p.keyboard.press('Escape');await detail.waitFor({state:'detached'});
 await p.locator('[data-cabinet-nav=home]').click();await p.locator('[data-home-action=mark-lesson]').click();
 await p.getByRole('button',{name:/Посещаемость|Исправить занятие/}).first().click();
 detail=p.locator('dialog[open].tas-lj-dialog');await detail.waitFor();
 assert.equal(await detail.evaluate(e=>getComputedStyle(e).animationName),await motionFrame.evaluate(e=>(e.getAttribute('data-ui-motion-effective')??e.getAttribute('data-motion-effective'))==='on')?(await detail.getAttribute('data-tas-form-drawer')!==null?'tas-form-drawer-enter':'tas-overlay-enter'):'none');await p.keyboard.press('Escape');await detail.waitFor({state:'detached'});
 await p.locator('[data-cabinet-nav=profile]').click();
 await p.getByLabel('Имя в кабинете',{exact:true}).fill('Синтетический черновик');
 await p.getByRole('button',{name:'Уведомления',exact:true}).click();
 await p.getByRole('heading',{name:'Встроенные напоминания',exact:true}).waitFor();assert.equal(await p.locator('dialog[open]').count(),0);
 await p.getByRole('button',{name:'Личные данные',exact:true}).click();
 await p.getByLabel('Имя в кабинете',{exact:true}).waitFor();assert.notEqual(await p.getByLabel('Имя в кабинете',{exact:true}).inputValue(),'Синтетический черновик');
 console.log('PASS transient TAS dialog families and profile navigation without a browser prompt');
 assert.deepEqual(dialogs,[]);assert.deepEqual(faults,[]);assert.deepEqual(f.failures,[]);
 assert.equal(f.requests.filter(r=>r.path.startsWith('teacher/homework')&&r.method==='POST').length,0);
 console.log('PASS reduced motion, native drawer entry and immediate close/focus, no homework writes');
}finally{await ctx.close();await b.close();await f.close();}
