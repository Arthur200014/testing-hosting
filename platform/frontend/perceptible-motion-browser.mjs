import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture({classStatistics:true}),b=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const ctx=await b.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'no-preference',serviceWorkers:'block'});
await ctx.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());
await ctx.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
const p=await ctx.newPage();p.setDefaultTimeout(9000);
await p.addInitScript(()=>{
 window.samples=[];const original=Element.prototype.animate;
 Element.prototype.animate=function(frames,options){
  const animation=original.call(this,frames,options);
  if(Array.isArray(frames)&&frames[0]?.opacity===.42&&!this.hasAttribute("data-tas-selection-indicator")){
   const el=this,wallStart=performance.now(),duration=Number(animation.effect.getComputedTiming().duration);
   const record={class:el.className,route:el.closest('[data-tas-react-shell]')?.getAttribute('data-cabinet-route'),start:document.timeline.currentTime??wallStart,duration,points:[],unsafe:el.matches('main,dialog,canvas,iframe,video,audio')||!!el.querySelector('dialog,canvas,iframe,video,audio,.tas-student-video-host')};
   Object.defineProperty(record,'element',{value:el});
   window.samples.push(record);
   // Probe the actual computed browser effect at two deterministic timeline
   // positions, then reset it to its original start and leave it playing.
   // Slow CI runners can miss the first display frame of a 240ms tween.
   const read=t=>{animation.currentTime=t;return Number(getComputedStyle(el).opacity);};
   record.points.push({t:0,opacity:read(0)},{t:duration*.35,opacity:read(duration*.35)});
   animation.currentTime=0;
   const sample=()=>{record.points.push({t:performance.now()-wallStart,opacity:Number(getComputedStyle(el).opacity)});if(performance.now()-wallStart<300&&el.isConnected&&animation.playState!=='idle')requestAnimationFrame(sample);};
   requestAnimationFrame(sample);
  }
  return animation;
 };
});
const nav=id=>p.locator('[data-cabinet-nav="'+id+'"]');
const clear=()=>p.evaluate(()=>{window.samples=[]});
async function samples(label){
 await p.waitForTimeout(330);const rows=await p.evaluate(()=>window.samples.map(r=>({...r,connected:r.element.isConnected,final:Number(getComputedStyle(r.element).opacity)})));
 assert(rows.length>=1,label+' actual animation missing');assert(rows.every(r=>!r.unsafe),'engine / main / modal animated');
 const live=rows.filter(r=>r.connected&&r.duration>=120&&r.duration<=300&&r.points.length>=2&&r.points[0].opacity<.6);
 assert(live.length>0,label+' no perceivable first-frame contrast delta');
 assert(live.some(r=>r.points.some(a=>a.t>30&&a.t<230&&a.opacity>.54&&a.opacity<.97)),label+' no interpolated mid-frame');
 assert(live.every(r=>Math.abs(r.final-1)<.01),label+' final opacity not 1');
 console.log('PASS',label,live.map(r=>({class:r.class,start:Math.min(...r.points.map(a=>a.opacity)),mid:r.points.find(a=>a.t>=90&&a.t<=180),end:r.final})));
 return live;
}
try{
 await p.goto(f.url+'teacher.html');const retry=p.getByText('Повторить',{exact:true});await retry.click();await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();
 await nav('overview').click();await p.getByRole('heading',{name:'Мои классы'}).waitFor();await p.waitForTimeout(300);
 await clear();await nav('home').click();await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();const home=await samples('home content');
 assert(home.some(x=>String(x.class).includes('tas-home-route')||String(x.class).includes('tas-home-agenda-grid')),'only heading animated');assert(home.length>=2,'not simultaneous content groups');
 assert(Math.max(...home.map(x=>x.start))-Math.min(...home.map(x=>x.start))<50,'groups staggered');
 await clear();await nav('overview').click();await p.getByRole('heading',{name:'Мои классы'}).waitFor();await samples('classes content');
 await clear();await nav('homework').click();await p.getByRole('tab',{name:'Назначено',exact:true}).click();await p.waitForTimeout(300);await clear();await p.getByRole('tab',{name:'Наборы',exact:true}).click();await samples('nested homework');
 await clear();await nav('home').press('Enter');await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();await p.waitForTimeout(300);assert.equal((await p.evaluate(()=>window.samples)).length,0);
 await p.emulateMedia({reducedMotion:'reduce'});await clear();await nav('overview').click();await p.getByRole('heading',{name:'Мои классы'}).waitFor();await p.waitForTimeout(300);assert.equal((await p.evaluate(()=>window.samples)).length,0);
 await p.emulateMedia({reducedMotion:'no-preference'});await p.getByRole('button',{name:'Оформление',exact:true}).click();const dialog=p.getByRole('dialog',{name:'Оформление'});await dialog.waitFor();
 // Actual CSS transition/animation is sampled at a trusted opening, not mocked frames.
 await dialog.getByRole('button',{name:'Готово'}).click();await p.waitForTimeout(260);
 const opacity=await p.evaluate(async()=>{
  const trigger=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Оформление');trigger.click();
  const el=document.querySelector('.tas-appearance-dialog');const values=[];const t=performance.now();
  do{await new Promise(r=>requestAnimationFrame(r));values.push({t:performance.now()-t,v:Number(getComputedStyle(el).opacity)});}while(performance.now()-t<310);
  return values;
 });
 assert(Math.min(...opacity.map(x=>x.v))<.6,'modal opening imperceptible');assert(opacity.some(x=>x.v>.55&&x.v<.98),'modal missing mid-frame');assert.equal(opacity.at(-1).v,1);
 console.log('PASS modal',opacity[0],opacity.find(x=>x.t>=100),opacity.at(-1));
 await chooseSelect(dialog.getByRole('combobox',{name:'Движение'}),'paused');await dialog.getByRole('button',{name:'Готово'}).click();await clear();await nav('home').click();await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();await p.waitForTimeout(300);assert.equal((await p.evaluate(()=>window.samples)).length,0);
 console.log('PASS reduced / paused / keyboard static, no engine transform');
}finally{await ctx.close();await b.close();await f.close()}
