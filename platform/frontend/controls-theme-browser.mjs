import {chooseSelect,selectValue} from "./select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,teacherPassword,pupilPassword,invite,pupilAssignmentId} from './react-integration-fixture.mjs';
const require=createRequire(import.meta.url),{chromium}=require(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),fallback=await makeIntegrationFixture({react:false});
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[],checks=[];let min=Infinity,nonTextMin=Infinity;
const themeIds=['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite'];
const approved={
 mirror:{next:'#dcf684',nextInk:'#212126',button:'#222226',buttonInk:'#ffffff'},
 frost:{next:'#2049cb',nextInk:'#ffffff',button:'#ffffff',buttonInk:'#193bb0'},
 copper:{next:'#f3d9c6',nextInk:'#2b251e',button:'#ae382d',buttonInk:'#ffffff'},
};
const fieldSelector=':is(input:not(:where([type=checkbox],[type=radio],[type=range],[type=color],[type=file],[type=hidden],[type=button],[type=submit],[type=reset],[type=image])),select,textarea):visible';
const rgb=value=>{let c=value.match(/^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ 1)?\)$/);if(c)return c.slice(1,4).map(x=>Number(x)*255);let m=value.match(/^#([0-9a-f]{6})$/i);if(m)return m[1].match(/../g).map(x=>parseInt(x,16));m=value.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*1(?:\.0+)?)?\)$/);assert.ok(m,'expected opaque rgb/hex: '+value);return m.slice(1,4).map(Number);};
const lum=v=>rgb(v).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((x,y)=>x-y);return (y+.05)/(x+.05);};
const same=(a,b,n)=>assert.deepEqual(rgb(a),rgb(b),n);
function accessible(fg,bg,n){const ratio=contrast(fg,bg);min=Math.min(min,ratio);assert.ok(ratio>=4.5,`${n}: contrast ${ratio.toFixed(2)} (${fg} on ${bg})`);}
function functional(fg,bg,n){const ratio=contrast(fg,bg);nonTextMin=Math.min(nonTextMin,ratio);assert.ok(ratio>=3,`${n}: non-text contrast ${ratio.toFixed(2)} (${fg} on ${bg})`);}
async function palette(p,id){
 const roles=['ink','muted','accent','canvas','surface','surface-soft','surface-strong','surface-subtle','rail','dialog','selected','selected-ink','selected-muted','primary','primary-active','primary-ink','focus','emphasis-edge','control-border','ok','ok-bg','wait','wait-bg','late','late-bg','review','review-bg','chart-review','chart-submitted','rail-current-ink','review-surface','review-accent','wait-surface','wait-accent','home-plan-surface','home-plan-ink'];
 const colors=await p.locator('[data-tas-appearance]').evaluate((frame,roles)=>{const probe=document.createElement('span');frame.append(probe);const samples={};for(const role of roles){probe.style.color='var(--tas-'+role+')';samples[role]=getComputedStyle(probe).color;}probe.remove();return samples;},roles);
 const test=(fg,bg)=>accessible(colors[fg],colors[bg],id+' '+fg+'/'+bg);
 const mark=(fg,bg)=>functional(colors[fg],colors[bg],id+' '+fg+'/'+bg);
 for(const bg of ['canvas','surface','surface-soft','surface-strong','surface-subtle','rail','dialog','selected'])for(const fg of ['ink','muted','accent','ok','wait','late','review'])test(fg,bg);
 for(const status of ['ok','wait','late','review'])test(status,status+'-bg');
 test('rail-current-ink','selected');
 test('home-plan-ink','home-plan-surface');
 for(const status of ['review','wait']){
   same(colors[status+'-surface'],colors[status+'-bg'],id+' '+status+' stable semantic surface');
   same(colors[status+'-accent'],colors[status],id+' '+status+' stable semantic foreground');
 }
 for(const bg of ['primary','primary-active'])test('primary-ink',bg);
 for(const fg of ['selected-ink','selected-muted'])test(fg,'selected');
 for(const bg of ['dialog','surface','rail','selected']){mark('focus',bg);mark('emphasis-edge',bg);mark('chart-review',bg);mark('chart-submitted',bg);}
 mark('control-border','dialog');
 // The page, reader cards and navigation use distinct, quiet surfaces.
 // This rejects both a paper-white page and a saturated full-screen tint.
 const canvas=rgb(colors.canvas);
 assert(Math.min(...canvas)>=235&&Math.max(...canvas)-Math.min(...canvas)<=24,id+' neutral light canvas: '+colors.canvas);
 assert(lum(colors.surface)>=.82&&lum(colors.dialog)>=.82,id+' light content / modal surfaces');
 assert.notEqual(colors.rail,colors.surface,id+' rail/surface separation');
 assert.notEqual(colors.canvas,colors.surface,id+' canvas/surface separation');
 assert.notEqual(colors.canvas,colors.rail,id+' canvas/rail separation');
 assert.notEqual(colors['surface-strong'],colors['surface-subtle'],id+' strong/subtle separation');
 checks.push(id+' palette: foreground, semantic, chart, selected and control contrast');
}
async function tab(app=fixture){const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});await ctx.route('**/*',r=>new URL(r.request().url()).origin===app.origin?r.continue():r.abort('blockedbyclient'));const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));return p;}
async function styles(locator){return locator.evaluate(el=>{const s=getComputedStyle(el);return {bg:s.backgroundColor,fg:s.color,placeholder:getComputedStyle(el,'::placeholder').color,dialog:s.getPropertyValue('--tas-dialog').trim(),ink:s.getPropertyValue('--tas-ink').trim(),muted:s.getPropertyValue('--tas-muted').trim(),primary:s.getPropertyValue('--tas-primary').trim(),primaryInk:s.getPropertyValue('--tas-primary-ink').trim(),outline:s.outlineColor,outlineStyle:s.outlineStyle,border:s.borderTopColor,focus:s.getPropertyValue('--tas-focus').trim(),invalid:s.getPropertyValue('--tas-late').trim()};});}
async function fields(root,name){const all=root.locator(fieldSelector);await all.first().waitFor();assert.ok(await all.count()>0,name+' has no fields');for(const field of await all.all()){const s=await styles(field);same(s.bg,s.dialog,name+' field bg');same(s.fg,s.ink,name+' field text');accessible(s.fg,s.bg,name+' field');functional(s.border,s.bg,name+' field boundary');if(await field.getAttribute('placeholder'))accessible(s.placeholder,s.bg,name+' placeholder');}checks.push(name+' fields='+await all.count());}
async function modal(root,name){await root.waitFor();const s=await styles(root);same(s.bg,s.dialog,name+' dialog bg');same(s.fg,s.ink,name+' dialog fg');accessible(s.fg,s.bg,name+' dialog body');for(const el of await root.locator('label:visible').all()){const label=await styles(el);accessible(label.fg,s.bg,name+' label');}for(const el of await root.locator('button[aria-pressed=true]:visible,[role=tab][aria-selected=true]:visible').all()){const v=await styles(el);same(v.bg,v.primary,name+' selected bg');same(v.fg,v.primaryInk,name+' selected fg');accessible(v.fg,v.bg,name+' selected');}await fields(root,name);for(const checkbox of await root.locator('input:is([type=checkbox],[type=radio]):visible').all()){const r=await checkbox.boundingBox();assert.ok(r.width<=24&&r.height<=24,name+' native checkbox oversized '+JSON.stringify(r));}}
async function go(p,id){await p.locator('[data-cabinet-nav="'+id+'"]').click();await p.locator('[data-cabinet-route="'+id+'"]').waitFor();}
async function close(p,dialog){await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});}
async function theme(p,id){await p.getByRole('button',{name:'Оформление',exact:true}).click();const d=p.getByRole('dialog',{name:'Оформление'});await chooseSelect(d.getByRole('combobox',{name:'Цветовая тема'}), id);assert.equal(await p.locator('[data-tas-appearance]').getAttribute('data-theme-id'),id);await modal(d,'appearance:'+id);await palette(p,id);await d.getByRole('button',{name:'Готово'}).click();
 await p.setViewportSize({width:390,height:844});
 const menu=p.locator('.tas-cab-menu');await menu.waitFor();if(await menu.getAttribute('aria-expanded')==='false')await menu.click();
 await p.getByRole('button',{name:'Оформление',exact:true}).click();
 await modal(d,'mobile appearance:'+id);
 const rect=await d.boundingBox();assert.ok(rect.x>=0&&rect.x+rect.width<=390,id+' mobile dialog overflows');
 await d.getByRole('button',{name:'Готово'}).click();await p.setViewportSize({width:1440,height:900});}
async function homeAccents(p,id){
 const expected=approved[id],hero=p.locator('.tas-home-focus[data-tas-surface][data-tas-tone=lesson]');
 await hero.waitFor();
 const h=await styles(hero);
 same(h.bg,expected.next,id+' local next lesson bg');
 same(h.fg,expected.nextInk,id+' local next lesson text');
 accessible(h.fg,h.bg,id+' next lesson');
 const cta=hero.locator('.tas-home-primary').first();await cta.waitFor();
 const c=await styles(cta);
 same(c.bg,expected.button,id+' local next lesson CTA');
 same(c.fg,expected.buttonInk,id+' local next lesson CTA text');
 accessible(c.fg,c.bg,id+' next lesson CTA');
 const canvas=await p.locator('[data-tas-appearance]').evaluate(e=>getComputedStyle(e).backgroundImage);
 assert.equal(canvas,'none',id+' cabinet background image');
 const headings=p.locator('.tas-home-review>header,.tas-home-pending>header');
 assert.equal(await headings.count(),2,id+' homework group headers');
 for(const heading of await headings.all()){
  const tone=await heading.evaluate(e=>{
   const style=getComputedStyle(e),probe=document.createElement('span');e.append(probe);
   const v={color:style.color,background:style.backgroundColor,pseudo:getComputedStyle(e,'::before').backgroundColor};
   probe.style.color='var(--tas-tone-surface)';
   v.expected=getComputedStyle(probe).color;
   probe.remove();return v;
  });
  assert(tone.background===tone.expected||tone.pseudo===tone.expected,id+' missing local homework header fill '+JSON.stringify(tone));
  accessible(tone.color,tone.expected,id+' homework header');
 }
 checks.push(id+' approved local lesson CTA and homework group colors');
}
async function dialogMotion(p){
 // The canonical appearance dialog is a persistent native <dialog>. Verify
 // first and repeat opening from its real keyboard trigger, not fake fixtures.
 const trigger=p.getByRole('button',{name:'Оформление',exact:true});
 const d=p.getByRole('dialog',{name:'Оформление'});
 const animation=()=>d.evaluate(e=>({name:getComputedStyle(e).animationName,duration:getComputedStyle(e).animationDuration,transition:getComputedStyle(e).transitionDuration,focused:e.contains(document.activeElement),discrete:CSS.supports('transition-behavior','allow-discrete')&&CSS.supports('overlay','auto')}));
 await p.emulateMedia({reducedMotion:'no-preference'});
 await p.waitForFunction(()=>document.querySelector('[data-tas-appearance]').dataset.uiMotionEffective==='on');
 await p.evaluate(()=>{window.__tasDialogStarts=0;document.addEventListener('animationstart',e=>{if(e.animationName==='tas-overlay-enter'&&e.target.matches('.tas-appearance-dialog[open]'))window.__tasDialogStarts++},true);document.addEventListener('transitionrun',e=>{if(e.propertyName==='opacity'&&!e.pseudoElement&&e.target.matches('.tas-appearance-dialog[open]'))window.__tasDialogStarts++},true);});
 for(let i=1;i<=2;i++){
  await trigger.press('Enter');await d.waitFor();const a=await animation();const token=await d.evaluate(e=>getComputedStyle(e).getPropertyValue('--tas-motion-dialog').trim()||'180ms');const seconds=token.endsWith('ms')?parseFloat(token)/1000:parseFloat(token);assert.equal(seconds,.24,'current shared TAS dialog duration');if(a.discrete){assert.equal(a.name,'none');assert.equal(parseFloat(a.transition),seconds);}else{assert.equal(a.name,'tas-overlay-enter');assert.equal(parseFloat(a.duration),seconds);}assert.ok(a.focused,'focus must enter modal immediately');
  await p.waitForFunction(i=>window.__tasDialogStarts>=i,i);await close(p,d);assert.ok(await trigger.evaluate(e=>e===document.activeElement),'Escape must return focus to appearance trigger');
 }
 await p.emulateMedia({reducedMotion:'reduce'});await p.waitForFunction(()=>document.querySelector('[data-tas-appearance]').dataset.uiMotionEffective==='off');
 await trigger.press('Enter');await d.waitFor();assert.equal((await animation()).name,'none','reduced motion must not animate modal');assert((await animation()).transition.split(',').every(v=>parseFloat(v)===0));await close(p,d);
 await p.emulateMedia({reducedMotion:'no-preference'});await p.waitForFunction(()=>document.querySelector('[data-tas-appearance]').dataset.uiMotionEffective==='on');
 await trigger.press('Enter');await d.waitFor();await chooseSelect(d.getByRole('combobox',{name:'Анимация интерфейса'}), 'paused');await close(p,d);
 await p.waitForFunction(()=>document.querySelector('[data-tas-appearance]').dataset.uiMotionEffective==='off');await trigger.press('Enter');await d.waitFor();assert.equal((await animation()).name,'none','paused motion must not animate modal');assert((await animation()).transition.split(',').every(v=>parseFloat(v)===0));await close(p,d);
 await p.emulateMedia({reducedMotion:'reduce'});await trigger.press('Enter');await d.waitFor();await chooseSelect(d.getByRole('combobox',{name:'Анимация интерфейса'}), 'system');await close(p,d);
 checks.push('native dialog keyboard open/reopen (shared duration, immediate focus), Escape restore, reduced and paused motion no animation');
}
try{
 const p=await tab();await p.goto(fixture.url+'teacher.html');await p.getByRole('heading',{name:'Не удалось восстановить вход'}).waitFor();await p.getByRole('button',{name:'Повторить',exact:true}).click();await p.getByLabel('Почта преподавателя',{exact:true}).waitFor();await fields(p.locator('[data-tas-appearance]'),'teacher entry');await p.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.invalid');await p.getByLabel('Пароль',{exact:true}).fill(teacherPassword);await p.getByRole('button',{name:'Войти',exact:true}).click();const pick=p.getByRole('combobox',{name:'Выберите кабинет'});await pick.waitFor();await chooseSelect(pick, 'north');await p.getByRole('button',{name:'Войти',exact:true}).click();await p.locator('[data-cabinet-role=teacher]').waitFor();
 for(const id of themeIds){await theme(p,id);}
 for(const id of Object.keys(approved)){await theme(p,id);await go(p,'home');await homeAccents(p,id);await go(p,'overview');await fields(p.locator('.tas-classes-filter'),id+' class filters');await p.getByRole('button',{name:'+ Создать класс',exact:true}).click();await p.getByRole('button',{name:'Индивидуальный Один ученик'}).click();let d=p.locator('dialog[open]');await modal(d,id+' class editor');await close(p,d);
 await go(p,'homework');await fields(p.locator('.tas-dz'),id+' homework');await p.getByRole('button',{name:'Назначить ДЗ',exact:true}).click();d=p.getByRole('dialog',{name:'Назначить ДЗ'});await modal(d,id+' homework editor');await close(p,d);
 await go(p,'library');await fields(p.locator('.tas-lib-tools'),id+' library');await p.getByRole('button',{name:'Загрузить файл',exact:true}).click();d=p.getByRole('dialog',{name:'Загрузить файл'});await modal(d,id+' library editor');await close(p,d);
 await go(p,'results');await fields(p.locator('.tas-results'),id+' results');
 await go(p,'home');await p.getByRole('button',{name:'Запланировать урок'}).click();d=p.getByRole('dialog',{name:'Добавить занятие'});await modal(d,id+' planner');if(process.env.TAS_CONTROL_SCREENSHOTS)await p.screenshot({path:process.env.TAS_CONTROL_SCREENSHOTS+'/planner-'+id+'.png'});const title=d.getByLabel('Название',{exact:true});await title.press('Tab');await title.press('Shift+Tab');await title.focus();await title.evaluate(el=>el.setAttribute('aria-invalid','true'));let v=await styles(title);same(v.border,v.invalid,id+' invalid border');same(v.outline,v.focus,id+' focus ring');assert.equal(v.outlineStyle,'solid');await title.evaluate(el=>el.removeAttribute('aria-invalid'));await close(p,d);
 }
 await dialogMotion(p);
 await p.context().close();
 const s=await tab();await s.goto(fixture.url+'student.html#invite='+invite);await s.getByRole('heading',{name:'Fixture Student Invite'}).waitFor();await s.getByRole('button',{name:'Принять приглашение',exact:true}).click();await fields(s.locator('[data-tas-appearance]'),'student entry');await s.getByLabel('Логин',{exact:true}).fill('synthetic.student');await s.getByLabel('Пароль',{exact:true}).fill(pupilPassword);await s.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();await s.locator('[data-cabinet-role=student]').waitFor();const card=s.locator('[data-work-card="'+pupilAssignmentId+'"]'),response=card.getByRole('textbox',{name:'Ваш ответ'});await response.waitFor();await response.fill('Синтетический черновик');for(const id of Object.keys(approved)){await theme(s,id);await fields(card,id+' pupil answer');assert.equal(await response.inputValue(),'Синтетический черновик');const primary=await styles(card.getByRole('button',{name:'Отправить ответ'}));same(primary.bg,primary.primary,id+' pupil primary');same(primary.fg,primary.primaryInk,id+' pupil primary fg');accessible(primary.fg,primary.bg,id+' pupil primary');if(process.env.TAS_CONTROL_SCREENSHOTS)await s.screenshot({path:process.env.TAS_CONTROL_SCREENSHOTS+'/student-'+id+'.png'});}
 await s.context().close();
 const f=await tab(fallback);await f.goto(fallback.url+'teacher.html');await f.getByLabel('Почта преподавателя',{exact:true}).waitFor();assert.equal(await f.locator('[data-tas-appearance]').count(),0);const legacy=await styles(f.getByLabel('Почта преподавателя',{exact:true}));same(legacy.bg,'#ffffff','legacy login unchanged');await f.context().close();
 assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);assert.deepEqual(fallback.failures,[]);console.log('PASS '+checks.join('\nPASS '));console.log('PASS normal text minimum contrast '+min.toFixed(2)+':1; functional contrast '+nonTextMin.toFixed(2)+':1; native fallback unchanged; no browser/fixture errors');
}finally{await browser.close();await fixture.close();await fallback.close();}
