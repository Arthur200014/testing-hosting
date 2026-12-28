import {chooseSelect,selectValue,selectOptions} from "./select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture,teacherPassword} from './react-integration-fixture.mjs';

const require=createRequire(import.meta.url),{chromium}=require(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture({classStatistics:true,legacyPupil:true});
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',hasTouch:true,serviceWorkers:'block'});
const screenshots=process.env.TAS_POLISH_SCREENSHOTS;
if(screenshots)await mkdir(screenshots,{recursive:true});
const external=[];
await ctx.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():(external.push(r.request().url()),r.abort('blockedbyclient')));
const p=await ctx.newPage();p.setDefaultTimeout(7000);
await p.addInitScript(()=>{
 window.shellEntrances=[];
 const original=Element.prototype.animate;
 Element.prototype.animate=function(frames,options){
   if(Array.isArray(frames)&&frames[0]?.opacity===.42)window.shellEntrances.push({target:this.matches('.tas-cab-main')?'main':this.tagName,cls:this.className,frames,options,route:this.closest('[data-tas-react-shell]')?.getAttribute('data-cabinet-route')});
   return original.call(this,frames,options);
 };
});
const grab=async name=>{if(screenshots)await p.screenshot({path:join(screenshots,name+'.png')});};
const aside=p.locator('.tas-cab-sidebar'),nav=p.locator('.tas-cab-nav');
const canvas=p.locator('[data-tas-liquid]'),root=p.locator('[data-tas-appearance]');
const ids=['home','overview','students','lessons','boards','homework','library','studio','results','report','invoices','subscriptions','profile','workspaceAccess'];
function contrast([a,b]) {
 const parse=x=>{const h=x.trim().slice(1);return [0,2,4,6].map((k,i)=>i===3&&h.length<8?1:parseInt(h.slice(k,k+2),16)/(i===3?255:1));};
 const mix=(fg,bg)=>fg.slice(0,3).map((v,i)=>v*fg[3]+bg[i]*(1-fg[3]));
 const lum=x=>x.map(n=>n/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
 const l1=lum(parse(a).slice(0,3)),l2=lum(b);
 return (Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
}
const geom=()=>p.locator('.tas-cab-frame').evaluate(el=>{
 const sidebar=el.querySelector('.tas-cab-sidebar'), main=el.querySelector('.tas-cab-main'),nav=el.querySelector('.tas-cab-nav'),r=e=>e.getBoundingClientRect().toJSON();
 return {viewport:innerWidth,sidebar:r(sidebar),main:r(main),nav:r(nav),navScroll:nav.scrollHeight,navClient:nav.clientHeight,overflow:document.documentElement.scrollWidth>innerWidth+1,rows:[...nav.querySelectorAll('[data-cabinet-nav]')].map(e=>({id:e.getAttribute('data-cabinet-nav'),height:r(e).height,bottom:r(e).bottom})),position:getComputedStyle(sidebar).position,background:getComputedStyle(sidebar).backgroundImage,canvas:document.querySelector('[data-tas-liquid]').dataset.engine};
});
try{
 await p.goto(fixture.url+'teacher.html');
 await p.getByRole('heading',{name:'Не удалось восстановить вход'}).waitFor();
 await p.getByRole('button',{name:'Повторить',exact:true}).click();
 await p.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.invalid');
 await p.getByLabel('Пароль',{exact:true}).fill(teacherPassword);
 await p.getByRole('button',{name:'Войти',exact:true}).click();
 await chooseSelect(p.getByRole('combobox',{name:'Выберите кабинет'}), 'north');
 await p.getByRole('button',{name:'Войти',exact:true}).click();
 await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();
 await p.getByRole('button',{name:'Оформление',exact:true}).click();
 const backgroundDialog=p.getByRole('dialog',{name:'Оформление'});
 await chooseSelect(backgroundDialog.getByRole('combobox',{name:'Фон',exact:true}),'liquid');
 await backgroundDialog.getByRole('button',{name:'Готово'}).click();
 await p.waitForFunction(()=>['webgl','fallback'].includes(document.querySelector('[data-tas-liquid]')?.dataset.engine));
 assert.equal(await canvas.getAttribute('data-running'),'false');
 assert.equal(await aside.getAttribute('data-tas-structural'),'rail');
 assert.equal(await aside.getAttribute('data-tas-surface'),null,'rail must not use a generic content panel');
 assert.equal(await aside.locator('.tas-cab-mark svg').evaluate(e=>e.getBoundingClientRect().width),26);
 for(const [width,height] of [[901,900],[1024,900],[1440,900],[2047,900],[1440,936],[1440,980]]){
  await p.setViewportSize({width,height});const g=await geom();
  assert(g.sidebar.width>=220&&g.sidebar.width<=228&&g.sidebar.right<g.main.left&&!g.overflow);
  assert.deepEqual(g.rows.map(x=>x.id),ids);
  assert(g.rows.every(row=>row.height>=44));
  assert(g.position==='sticky'&&g.background.includes('linear-gradient'));
  // Three visible groups and >=44px actions must fit at ordinary desktop heights.
  assert(g.navScroll-g.navClient<=44,'at most one navigation row of desktop rail scroll: '+width+'×'+height);
  if(height>=980){assert(g.navScroll<=g.navClient+1);assert(g.rows.every(row=>row.bottom<=g.nav.bottom+1));}
  assert.deepEqual(await nav.locator('[role="group"]').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label'))),['Обучение','Финансы','Настройки']);
  for(const id of ids){const b=nav.locator('[data-cabinet-nav="'+id+'"]');await b.scrollIntoViewIfNeeded();assert(await b.evaluate(e=>{const r=e.getBoundingClientRect(),scrollPane=e.closest('.tas-cab-nav').getBoundingClientRect();return r.top>=scrollPane.top-1&&r.bottom<=scrollPane.bottom+1&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),id+' inaccessible in desktop rail');}
  await nav.evaluate(el=>el.scrollTop=0);
  console.log('desktop '+width,JSON.stringify({sidebar:g.sidebar,main:g.main,navHeight:g.navClient,navScroll:g.navScroll,rows:g.rows.length,engine:g.canvas}));
  await grab('desktop-'+width+'-'+height);
 }
 // A short landscape viewport still requires a genuine independently scrollable menu.
 await p.setViewportSize({width:568,height:320});
 await p.getByRole('button',{name:'Открыть меню',exact:true}).tap();
 const short=await geom();assert(short.navScroll>short.navClient&&!short.overflow);
 const lastNav=nav.locator('[data-cabinet-nav=workspaceAccess]');await nav.locator('[data-cabinet-nav=home]').focus();await lastNav.focus();
 assert(await lastNav.evaluate(e=>{const r=e.getBoundingClientRect();return r.height>=44&&r.top>=0&&r.bottom<=innerHeight+1&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
 await p.keyboard.press('Escape');assert.equal(await nav.isVisible(),false);
 for(const width of [768,390,320]){
  await p.setViewportSize({width,height:844});assert.equal(await aside.locator('.tas-cab-sidebar-body').isVisible(),false);
  await p.getByRole('button',{name:'Открыть меню',exact:true}).tap();
  const g=await geom();assert(!g.overflow&&g.position==='sticky');assert.deepEqual(g.rows.map(x=>x.id),ids);
  assert(g.rows.every(row=>row.height>=44));
  for(const id of ids){const b=nav.locator('[data-cabinet-nav="'+id+'"]');await b.scrollIntoViewIfNeeded();const box=await b.boundingBox();assert(box&&box.y>=0&&box.y+box.height<=844+1,id+' inaccessible in mobile nav');}
  await nav.evaluate(el=>el.scrollTop=0);await grab('menu-'+width);
  await p.keyboard.press('Escape');assert.equal(await aside.locator('.tas-cab-sidebar-body').isVisible(),false);
  assert.equal(await p.getByRole('button',{name:'Открыть меню',exact:true}).evaluate(e=>e===document.activeElement),true);
  await p.evaluate(()=>scrollTo(0,300));const top=await aside.evaluate(e=>e.getBoundingClientRect().top);assert(top>=0&&top<=12);
  await p.evaluate(()=>scrollTo(0,0));await grab('mobile-'+width);
  console.log('mobile '+width,JSON.stringify({sidebar:g.sidebar,main:g.main,navHeight:g.navClient,navScroll:g.navScroll,rows:g.rows.length,stickyTop:top}));
 }
 await p.setViewportSize({width:1440,height:900});
 for(const [route,title] of [['homework','Домашние задания'],['library','Библиотека'],['results','Результаты'],['home',/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/]]){
   await nav.locator('[data-cabinet-nav='+route+']').click();
   await p.getByRole('heading',{name:title,exact:true}).waitFor();
   assert.equal(await nav.locator('[data-cabinet-nav='+route+']').getAttribute('aria-current'),'page');
   await p.evaluate(()=>scrollTo(0,0));await grab('depth-'+route);
 }
 const control=p.getByRole('button',{name:'Оформление',exact:true});
 await control.click();const d=p.getByRole('dialog',{name:'Оформление'});
 const theme=d.getByRole('combobox',{name:'Цветовая тема'});
 const fonts=d.getByRole('combobox',{name:'Шрифты'});assert.equal((await selectOptions(fonts)).length,13);
 const themes=await selectOptions(theme);assert.equal(themes.length,12);
 const ratios=[];
 for(const id of themes){
   await chooseSelect(theme, id);assert.equal(await root.getAttribute('data-theme-id'),id);
   const textMismatch=await aside.evaluate(el=>{
      const expected=getComputedStyle(el).color;
      return [...el.querySelectorAll('.tas-cab-brand b,.tas-cab-profile b,.tas-cab-nav [data-cabinet-nav]:not([aria-current=page])')].filter(e=>getComputedStyle(e).color!==expected).map(e=>[e.textContent,getComputedStyle(e).color,expected]);
    });assert.deepEqual(textMismatch,[],id+' incorrect nav text color');
   let [ink,muted,rail,base]=await root.evaluate(e=>['--tas-ink','--tas-muted','--tas-rail','--tas-canvas'].map(x=>getComputedStyle(e).getPropertyValue(x).trim()));
   // Conservative approximate rail composite from theme tokens over canvas (not a pixel/FPS benchmark).
   const rgb=x=>{const h=x.slice(1);return [0,2,4].map(k=>parseInt(h.slice(k,k+2),16));};
   const a=rail.length===9?parseInt(rail.slice(7,9),16)/255:1;
   const composite=rgb(rail).map((v,i)=>v*a*.91+rgb(base)[i]*(1-a*.91));
   const ratio=contrast([ink,composite]),secondary=contrast([muted,composite]);assert(ratio>=4.5,id+' rail primary contrast '+ratio);assert(secondary>=4.5,id+' rail secondary contrast '+secondary);
   const markPalette=await root.evaluate(e=>['--tas-primary-ink','--tas-primary'].map(x=>getComputedStyle(e).getPropertyValue(x).trim()));
   const logoRatio=contrast([markPalette[0],rgb(markPalette[1])]);assert(logoRatio>=4.5,id+' logo contrast '+logoRatio);
   ratios.push({id,primary:ratio.toFixed(2),muted:secondary.toFixed(2),mark:logoRatio.toFixed(2)});
 }
 console.log('approximate token contrast',JSON.stringify(ratios));
 await chooseSelect(theme, 'copper');await chooseSelect(fonts, 'tall');await chooseSelect(d.getByRole('combobox',{name:'Отделка'}), 'marble');
 await d.getByRole('button',{name:'Готово'}).click();await grab('copper-marble');
 assert.equal(await root.getAttribute('data-finish'),'marble');
 assert.equal(await root.getAttribute('data-font-pair-id'),'tall');
 assert.equal(await canvas.getAttribute('data-running'),'false');
 await p.emulateMedia({reducedMotion:'no-preference'});await p.waitForSelector('[data-motion-effective="on"]');
 if(await canvas.getAttribute('data-engine')==='webgl')await p.waitForSelector('[data-tas-liquid][data-running="true"]');
 else console.log('WebGL unavailable in this browser: only CSS fallback and effective motion state verified');
 // B6 now places real quick actions at the old coordinate; click the noninteractive greeting instead.
   await p.locator('.tas-home-hero').click();await grab('animated-copper');
 // The new content and focus are immediate. Only a pointer route selection reveals its safe content together.
 const entries=()=>p.evaluate(()=>window.shellEntrances);
 assert.equal((await entries()).length,0,'reduced-motion initial login unexpectedly animated');
 await nav.locator('[data-cabinet-nav=overview]').press('Enter');
 await p.getByRole('heading',{name:'Мои классы',exact:true}).waitFor();
 assert.equal((await entries()).length,0,'keyboard route must not animate');
 assert.equal(await p.locator('.tas-cab-main').evaluate(e=>e===document.activeElement),true,'keyboard route focus not immediate');
 await nav.locator('[data-cabinet-nav=home]').click();await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();
 const homeEntries=await entries();assert(homeEntries.length>=2,'whole content and breadcrumb must enter together');assert.equal(await p.locator('.tas-cab-main').getAttribute('aria-label'),'Главная','retain the named landmark');
 assert(homeEntries.some(x=>String(x.cls).includes('tas-home-route')||String(x.cls).includes('tas-home-agenda-grid')));
 for(const entrance of homeEntries){assert.notEqual(entrance.target,'main');assert.equal(entrance.options.duration,240);assert.deepEqual(entrance.frames,[{opacity:.42},{opacity:1}]);}
 await nav.locator('[data-cabinet-nav=overview]').click();
 await p.getByRole('heading',{name:'Мои классы',exact:true}).waitFor();
 const total=(await entries()).length;assert(total>homeEntries.length);
 await p.getByRole('button',{name:'Обновить данные',exact:true}).click();
 await p.waitForTimeout(300);assert.equal((await entries()).length,total,'data refresh replayed entrance');
 await p.emulateMedia({reducedMotion:'reduce'});
 await nav.locator('[data-cabinet-nav=home]').click();await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();
 assert.equal((await entries()).length,total,'reduced-motion route animated');
 await p.emulateMedia({reducedMotion:'no-preference'});
 await control.click();await chooseSelect(d.getByRole('combobox',{name:'Движение'}), 'paused');await d.getByRole('button',{name:'Готово'}).click();
 await nav.locator('[data-cabinet-nav=overview]').click();
 await p.getByRole('heading',{name:'Мои классы',exact:true}).waitFor();assert.equal((await entries()).length,total,'paused theme route animated');
 await p.emulateMedia({reducedMotion:'reduce'});
 await p.waitForSelector('[data-tas-liquid][data-running="false"]');
 assert.deepEqual(external,[]);
 console.log('PASS shell polish: 14 routes; desk 1024/1440/2047; sticky compact nav 320/390/768 via touch; 240ms simultaneous content / keyboard and refresh static; 44px, Escape/focus, all themes contrast tokens, marble/font, motion on/off.');
}finally{await ctx.close();await browser.close();await fixture.close();}
