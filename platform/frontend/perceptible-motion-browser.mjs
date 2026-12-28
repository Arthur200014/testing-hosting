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
  if(Array.isArray(frames)&&frames[0]?.opacity===.70&&frames[0]?.transform==='translateY(30px)'){
   const el=this,wallStart=performance.now(),duration=Number(animation.effect.getComputedTiming().duration);
   const record={class:el.className,route:el.closest('[data-tas-react-shell]')?.getAttribute('data-cabinet-route'),start:document.timeline.currentTime??wallStart,duration,points:[],unsafe:el.matches('main,dialog,canvas,iframe,video,audio')||!!el.querySelector('dialog,canvas,iframe,video,audio,.tas-student-video-host')};
   Object.defineProperty(record,'element',{value:el});
   record.done=false;
   animation.finished.then(()=>{record.done=true},()=>{record.done=true});
   window.samples.push(record);
   // Probe the actual computed browser effect at two deterministic timeline
   // positions, then reset it to its original start and leave it playing.
   // Slow CI runners can miss the first display frame of a 640ms tween.
   const read=t=>{animation.currentTime=t;const css=getComputedStyle(el);return {t,opacity:Number(css.opacity),y:css.transform==='none'?0:new DOMMatrix(css.transform).m42};};
   const delay=Number(animation.effect.getComputedTiming().delay);record.delay=delay;
   record.points.push(read(0),read(delay+duration*.35));
   record.speed=[0,.25,.5,.75,1].map(f=>read(delay+duration*f).y);
   animation.currentTime=0;
   const sample=()=>{record.points.push({t:performance.now()-wallStart,opacity:Number(getComputedStyle(el).opacity)});if(performance.now()-wallStart<750&&el.isConnected&&animation.playState!=='idle')requestAnimationFrame(sample);};
   requestAnimationFrame(sample);
  }
  return animation;
 };
});
const nav=id=>p.locator('[data-cabinet-nav="'+id+'"]');
const clear=()=>p.evaluate(()=>{window.samples=[]});
async function samples(label){
 await p.waitForFunction(()=>window.samples.length>0&&window.samples.every(r=>r.done)&&window.samples.some(r=>r.element.isConnected)&&window.samples.filter(r=>r.element.isConnected).every(r=>Math.abs(Number(getComputedStyle(r.element).opacity)-1)<.01));
 const rows=await p.evaluate(()=>window.samples.map(r=>({...r,connected:r.element.isConnected,final:Number(getComputedStyle(r.element).opacity),finalY:getComputedStyle(r.element).transform==='none'?0:new DOMMatrix(getComputedStyle(r.element).transform).m42})));
 assert(rows.length>=1,label+' actual animation missing');assert(rows.every(r=>!r.unsafe),'engine / main / modal animated');
 const live=rows.filter(r=>r.connected&&r.duration===640&&r.points.length>=2&&r.points[0].opacity>=.69&&r.points[0].opacity<=.71&&r.points[0].y>=29.9&&r.points[0].y<=30.1&&r.delay>=0&&r.delay<=72);
 assert(live.length>0,label+' no perceivable first-frame contrast delta');
 assert(live.some(r=>r.points.some(a=>a.t>150&&a.t<330&&a.opacity>.85&&a.opacity<.90&&a.y>0&&a.y<30)),label+' no interpolated upward mid-frame');
 assert(live.every(r=>{const deltas=r.speed.slice(1).map((y,i)=>r.speed[i]-y);return deltas.every((x,i)=>x>0&&(i===0||x<deltas[i-1]));}),label+' velocity must decrease continuously');
 assert(live.every(r=>Math.abs(r.final-1)<.01&&Math.abs(r.finalY)<.01),label+' final opacity not 1');
 console.log('PASS',label,live.map(r=>({class:r.class,start:Math.min(...r.points.map(a=>a.opacity)),mid:r.points.find(a=>a.t>=180&&a.t<=320),end:r.final,quarterY:r.speed})));
 return live;
}
try{
 await p.goto(f.url+'teacher.html');const retry=p.getByText('Повторить',{exact:true});await retry.click();await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();
 await nav('overview').click();await p.getByRole('heading',{name:'Мои классы'}).waitFor();await p.waitForTimeout(300);
 await clear();await nav('home').click();await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();const home=await samples('home content');
 assert(home.some(x=>String(x.class).includes('tas-home-hero')||String(x.class).includes('tas-home-agenda-grid')||String(x.class).includes('th-panel')),'only heading animated');assert(home.length>=2,'not simultaneous content groups');
 assert(Math.max(...home.map(x=>x.start))-Math.min(...home.map(x=>x.start))<50&&home.some(x=>x.delay>0),'bounded group stagger missing');
 await clear();await nav('overview').click();await p.getByRole('heading',{name:'Мои классы'}).waitFor();await samples('classes content');
 await clear();await nav('homework').click();await p.getByRole('tab',{name:'Наборы',exact:true}).click();await p.locator('.tse-catalog-tools').waitFor();
 await p.getByRole('tab',{name:'Назначено',exact:true}).click();await p.locator('.tas-dz-stage').waitFor();await p.waitForFunction(()=>!Array.from(document.querySelectorAll('[data-tas-read-state=loading]')).some(e=>e.getClientRects().length));
 await clear();await p.getByRole('tab',{name:'Наборы',exact:true}).click();await p.locator('.tse-catalog-tools').waitFor();await samples('nested homework warm content');
 await clear();await nav('home').press('Enter');await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();await p.waitForTimeout(300);assert.equal((await p.evaluate(()=>window.samples)).length,0);
 await p.emulateMedia({reducedMotion:'reduce'});await clear();await nav('overview').click();await p.getByRole('heading',{name:'Мои классы'}).waitFor();await p.waitForTimeout(300);assert.equal((await p.evaluate(()=>window.samples)).length,0);
 await p.emulateMedia({reducedMotion:'no-preference'});await p.getByRole('button',{name:'Оформление',exact:true}).click();const dialog=p.getByRole('dialog',{name:'Оформление'});await dialog.waitFor();
 // Actual CSS transition/animation is sampled at a trusted opening, not mocked frames.
 await dialog.getByRole('button',{name:'Готово'}).click();await p.waitForTimeout(260);
 await p.waitForFunction(()=>{const el=document.querySelector('.tas-appearance-dialog');return el&&!el.open&&getComputedStyle(el).display==='none'&&el.getAnimations().every(x=>x.playState==='finished'||x.playState==='idle');});
 await p.evaluate(()=>{
  window.modalProbe=new Promise(resolve=>{
   const el=document.querySelector('.tas-appearance-dialog');
   function probe(event){
    if(event.target!==el||!el.open||event.pseudoElement||!(event.type==='transitionrun'?event.propertyName==='opacity':event.animationName==='tas-overlay-enter'))return;
    const effect=el.getAnimations().find(x=>x.transitionProperty==='opacity'||x.animationName==='tas-overlay-enter');if(!effect)return;
    document.removeEventListener('transitionrun',probe,true);document.removeEventListener('animationstart',probe,true);
    const duration=Number(effect.effect.getComputedTiming().duration),old=effect.currentTime;
    effect.currentTime=0;const start=Number(getComputedStyle(el).opacity);
    effect.currentTime=duration*.5;const mid=Number(getComputedStyle(el).opacity);
    effect.currentTime=old??0;
    effect.finished.then(()=>resolve({start,mid,end:Number(getComputedStyle(el).opacity),duration}),()=>resolve({start,mid,end:Number(getComputedStyle(el).opacity),duration,cancelled:true}));
   }
   document.addEventListener('transitionrun',probe,true);document.addEventListener('animationstart',probe,true);
  });
 });
 await p.getByRole('button',{name:'Оформление',exact:true}).click();
 const opacity=await p.evaluate(()=>Promise.race([window.modalProbe,new Promise((_,reject)=>setTimeout(()=>reject(Error('Missing modal opacity animation')),5000))]));
 assert(!opacity.cancelled,'modal motion interrupted');assert(opacity.start<.6,'modal opening imperceptible');assert(opacity.mid>.55&&opacity.mid<.98,'modal missing mid-frame');assert.equal(opacity.end,1);assert(opacity.duration>=120&&opacity.duration<=300);
 console.log('PASS modal',opacity);
 await chooseSelect(dialog.getByRole('combobox',{name:'Движение'}),'paused');await dialog.getByRole('button',{name:'Готово'}).click();await clear();await nav('home').click();await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();await p.waitForTimeout(300);assert.equal((await p.evaluate(()=>window.samples)).length,0);
 console.log('PASS reduced / paused / keyboard static, no engine transform');
}finally{await ctx.close();await b.close();await f.close()}
