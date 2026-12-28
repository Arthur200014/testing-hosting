import assert from 'node:assert/strict';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture({classStatistics:true}),b=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined, args:['--no-sandbox']});
const errors=[];
async function role(role,reduce='no-preference'){
 const c=await b.newContext({viewport:{width:1440,height:900},locale:'ru-RU',timezoneId:'Europe/Moscow',reducedMotion:reduce,serviceWorkers:'block'});
 await c.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:f.origin}]);const p=await c.newPage();p.setDefaultTimeout(6000);p.on('pageerror',e=>errors.push(String(e)));
 let releaseAsset,releaseRead;const heldAsset=new Promise(r=>releaseAsset=r),heldRead=new Promise(r=>releaseRead=r);
 await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==f.origin)return r.abort();if(u.pathname.endsWith('/react/'+role+'-react.mjs'))await heldAsset;
  if(r.request().method()==='GET'&&(role==='teacher'?u.pathname.endsWith('/teacher/students')&&!u.searchParams.get('summary'):u.pathname.endsWith('/api/v1/files')))await heldRead;
  return r.continue();});
 await p.addInitScript(()=>{window.motion=[];window.cancelCount=0;const old=Element.prototype.animate;Element.prototype.animate=function(...args){const a=old.apply(this,args),cancel=a.cancel.bind(a);a.cancel=()=>{window.cancelCount++;cancel();};const row={class:this.className,tag:this.tagName,frames:args[0],timing:args[1]};if(args[0]?.[0]?.opacity===.8){a.currentTime=0;row.compositeOpacity=1;for(let e=this;e;e=e.parentElement)row.compositeOpacity*=Number(getComputedStyle(e).opacity);a.currentTime=0;}window.motion.push(row);return a;};});
 await p.goto(f.url+role+'.html',{waitUntil:'domcontentloaded'});await p.locator('#sessionStartup').waitFor();
 const boot=p.locator('#sessionStartup .tas-entry-boot-skeleton');await boot.waitFor();const native=await boot.evaluate(el=>({shapes:el.children.length,visible:el.getClientRects().length,w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height,still:Array.from(el.children).every(x=>getComputedStyle(x).animationName==='none'),body:getComputedStyle(document.body).backgroundColor}));
 assert.equal(native.shapes,3);assert.ok(native.visible&&native.w>0&&native.h>0&&native.still);assert.equal(await p.locator('#sessionStartup .tas-load-orbit').count(),0);assert.equal(native.body,'rgb(16, 26, 40)');console.log(role,'canonical boot skeleton PASS',native);
 releaseAsset();await p.locator('#tas-react-cabinet-root').waitFor();
 const offered=p.getByText('Повторить',{exact:true});if(await offered.isVisible())await offered.click();
 return {p,c,releaseRead};
}
const nav=(p,id)=>p.locator('[data-cabinet-nav="'+id+'"]');
const log=async p=>{await p.waitForTimeout(100);return p.evaluate(()=>window.motion.splice(0));};
const readEffect=x=>x.frames?.[0]?.opacity===.8&&x.frames?.[0]?.transform==='translateY(8px)'&&x.timing?.duration===220&&x.timing?.delay===0&&x.compositeOpacity>=.79;
const routeEffect=x=>x.frames?.[0]?.opacity===.70&&x.frames?.[0]?.transform==='translateY(30px)'&&x.timing?.duration===640;
const checkLoading=async p=>{const loc=p.locator('[data-tas-read-state=loading]:visible').first();await loc.waitFor();const css=await loc.evaluate(el=>{const shape=el.querySelector('.tas-read-shape'),label=el.querySelector('.tas-read-status');return {variant:el.getAttribute('data-tas-read-variant'),shapeCount:el.querySelectorAll('.tas-read-shape').length,w:shape?.getBoundingClientRect().width,h:shape?.getBoundingClientRect().height,bg:shape&&getComputedStyle(shape).backgroundColor,color:label&&getComputedStyle(label).color,font:getComputedStyle(el).fontFamily,marker:shape&&getComputedStyle(shape,'::before').content,theme:el.closest('[data-tas-appearance]')?.getAttribute('data-theme-id')};});
 assert.ok(await loc.evaluate(el=>{for(let node=el;node;node=node.parentElement)if(Number(getComputedStyle(node).opacity)<.95||node.getAnimations().some(a=>a.effect?.getKeyframes().some(k=>Number(k.opacity)===.70)))return false;return true;}),'loader must not fade with route');assert.ok(['cards','list'].includes(css.variant)&&css.shapeCount>=3&&css.w>0&&css.h>0&&css.marker==='""','visible honest route skeleton '+JSON.stringify(css));assert.match(css.font,/TAS/);console.log('themed read',css);
 // Exercise real compiled token rules for every palette while the same actual read
 // is pending. This is a DOM-only assertion; no account settings request/write.
 const palettes=await loc.evaluate(el=>{
  const root=el.closest('[data-tas-appearance]'),oldTheme=root.getAttribute('data-theme-id'),oldBody=root.getAttribute('data-type-body');
  const witness=document.createElement('span');witness.style.cssText='background:var(--tas-surface-soft,var(--tas-dialog));color:var(--tas-muted);font-family:var(--tas-font)';root.append(witness);
  const variants=[['mirror','plex'],['copper','manrope'],['pearl','plex'],['jade','nunito'],['rose','manrope'],['lavender','nunito'],['wine','plex'],['frost','plex'],['ocean','nunito'],['sage','manrope'],['sand','jost'],['graphite','manrope']];
  try{return variants.map(([theme,body])=>{root.setAttribute('data-theme-id',theme);root.setAttribute('data-type-body',body);const a=getComputedStyle(el.querySelector('.tas-read-shape')),label=getComputedStyle(el.querySelector('.tas-read-status')),b=getComputedStyle(witness);return {theme,bg:a.backgroundColor,canvas:getComputedStyle(root).getPropertyValue('--tas-canvas').trim(),ok:a.backgroundColor===b.backgroundColor&&label.color===b.color&&getComputedStyle(el).fontFamily===b.fontFamily};});}finally{root.setAttribute('data-theme-id',oldTheme);root.setAttribute('data-type-body',oldBody);witness.remove();}
 });assert.equal(palettes.length,12);assert.ok(palettes.every(x=>x.ok),JSON.stringify(palettes));assert.ok(new Set(palettes.map(x=>x.canvas)).size>=10);console.log('all 12 palette/font token bindings PASS');
 return loc;};
try{
 const t=await role('teacher');const p=t.p;
 await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();
 // Home is ready before the full student list, then a delayed route exercises real loading→ready.
 await nav(p,'students').click();await checkLoading(p);await p.evaluate(()=>window.motion=[]);t.releaseRead();await p.getByRole('searchbox',{name:'Поиск учеников и групп'}).waitFor();let m=await log(p);assert.ok(m.some(readEffect));console.log('teacher delayed reveal PASS',m);
 await nav(p,'overview').click();const openClass=p.getByRole('button',{name:'Открыть: Fixture Class',exact:true});await openClass.waitFor();const bounds=await openClass.boundingBox();assert(bounds);await p.evaluate(()=>window.motion=[]);const cancels=await p.evaluate(()=>window.cancelCount);await p.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await p.mouse.down();assert.equal(await p.evaluate(()=>window.cancelCount),cancels,'moving class card snapped on pointerdown');await p.mouse.up();await p.getByRole('heading',{name:'Fixture Class'}).waitFor();m=await log(p);assert.ok(m.some(x=>routeEffect(x)&&String(x.class).includes('tcd-')),'actual nested class navigation has no route entrance');console.log('nested class pointer target and transition PASS',m);
 await nav(p,'homework').click();await p.getByRole('tab',{name:'Назначено',exact:true}).click();await p.evaluate(()=>window.motion=[]);await p.getByRole('tab',{name:'Наборы',exact:true}).click();m=await log(p);assert.ok(m.some(x=>String(x.class).includes('tse-catalog')));console.log('homework tab transition PASS');
 await p.emulateMedia({reducedMotion:'reduce'});await p.evaluate(()=>window.motion=[]);await p.getByRole('tab',{name:'Назначено',exact:true}).click();m=await log(p);assert.equal(m.length,0);console.log('reduced motion PASS');
 await t.c.close();
 const s=await role('student');await s.p.getByRole('heading',{name:'Сегодня',exact:true}).waitFor();await nav(s.p,'files').click();await checkLoading(s.p);await s.p.evaluate(()=>window.motion=[]);s.releaseRead();await s.p.getByRole('heading',{name:'Файлы от преподавателя',exact:true}).waitFor();await s.p.locator('[data-tas-read-state=loading]:visible').first().waitFor({state:'hidden'});m=await log(s.p);assert.ok(m.some(readEffect));console.log('student delayed reveal PASS');
 assert.deepEqual(errors,[]);assert.deepEqual(f.requests.filter(r=>r.method!=='GET'&&!r.path.includes('sessions')),[]);console.log('PASS both roles, no writes, no page errors');
}finally{await b.close();await f.close();}
