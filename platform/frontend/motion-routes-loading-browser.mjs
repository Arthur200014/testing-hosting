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
 await p.addInitScript(()=>{window.motion=[];const old=Element.prototype.animate;Element.prototype.animate=function(...args){window.motion.push({class:this.className,tag:this.tagName,frames:args[0],timing:args[1]});return old.apply(this,args)};});
 await p.goto(f.url+role+'.html',{waitUntil:'domcontentloaded'});await p.locator('#sessionStartup').waitFor();
 const native=await p.locator('#sessionStartup .tas-load-orbit').evaluate(el=>({bg:getComputedStyle(el).backgroundImage,name:getComputedStyle(el).animationName,body:getComputedStyle(document.body).backgroundColor,visible:el.getClientRects().length}));
 assert.ok(native.bg.includes('linear-gradient'));assert.equal(native.name,'none');assert.equal(native.body,'rgb(16, 26, 40)');console.log(role,'canonical bootstrap PASS',native.body);
 releaseAsset();await p.locator('#tas-react-cabinet-root').waitFor();
 const offered=p.getByText('Повторить',{exact:true});if(await offered.isVisible())await offered.click();
 return {p,c,releaseRead};
}
const nav=(p,id)=>p.locator('[data-cabinet-nav="'+id+'"]');
const log=async p=>{await p.waitForTimeout(100);return p.evaluate(()=>window.motion.splice(0));};
const checkLoading=async p=>{const loc=p.locator('[data-tas-read-state=loading]:visible').first();await loc.waitFor();const css=await loc.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color,font:getComputedStyle(el).fontFamily,marker:getComputedStyle(el,'::before').backgroundImage,theme:el.closest('[data-tas-appearance]')?.getAttribute('data-theme-id')}));
 assert.ok(css.marker.includes('linear-gradient'));assert.match(css.font,/TAS/);assert.notEqual(css.color,'rgb(85, 85, 85)');console.log('themed read',css);
 // Exercise real compiled token rules for every palette while the same actual read
 // is pending. This is a DOM-only assertion; no account settings request/write.
 const palettes=await loc.evaluate(el=>{
  const root=el.closest('[data-tas-appearance]'),oldTheme=root.getAttribute('data-theme-id'),oldBody=root.getAttribute('data-type-body');
  const witness=document.createElement('span');witness.style.cssText='background:var(--tas-dialog);color:var(--tas-ink);font-family:var(--tas-font)';root.append(witness);
  const variants=[['mirror','plex'],['copper','manrope'],['pearl','plex'],['jade','nunito'],['rose','manrope'],['lavender','nunito'],['wine','plex'],['frost','plex'],['ocean','nunito'],['sage','manrope'],['sand','jost'],['graphite','manrope']];
  try{return variants.map(([theme,body])=>{root.setAttribute('data-theme-id',theme);root.setAttribute('data-type-body',body);const a=getComputedStyle(el),b=getComputedStyle(witness);return {theme,bg:a.backgroundColor,canvas:getComputedStyle(root).getPropertyValue('--tas-canvas').trim(),ok:a.backgroundColor===b.backgroundColor&&a.color===b.color&&a.fontFamily===b.fontFamily};});}finally{root.setAttribute('data-theme-id',oldTheme);root.setAttribute('data-type-body',oldBody);witness.remove();}
 });assert.equal(palettes.length,12);assert.ok(palettes.every(x=>x.ok),JSON.stringify(palettes));assert.ok(new Set(palettes.map(x=>x.canvas)).size>=10);console.log('all 12 palette/font token bindings PASS');
 return loc;};
try{
 const t=await role('teacher');const p=t.p;
 await p.getByRole('heading',{name:/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/,level:1}).waitFor();
 // Home is ready before the full student list, then a delayed route exercises real loading→ready.
 await nav(p,'students').click();await checkLoading(p);await p.evaluate(()=>window.motion=[]);t.releaseRead();await p.getByRole('searchbox',{name:'Поиск учеников и групп'}).waitFor();let m=await log(p);assert.ok(m.some(x=>x.frames?.[0]?.opacity===.20&&x.frames?.[0]?.transform==='translateY(18px)'&&x.timing?.duration===460));console.log('teacher delayed reveal PASS',m);
 await nav(p,'overview').click();await p.getByRole('button',{name:'Открыть: Fixture Class',exact:true}).waitFor();await p.evaluate(()=>window.motion=[]);await p.getByRole('button',{name:'Открыть: Fixture Class',exact:true}).click();await p.getByRole('heading',{name:'Fixture Class'}).waitFor();m=await log(p);assert.ok(m.some(x=>x.frames?.[0]?.opacity===.20&&x.frames?.[0]?.transform==='translateY(18px)'&&x.timing?.duration===460));console.log('nested class transition PASS');
 await nav(p,'homework').click();await p.getByRole('tab',{name:'Назначено',exact:true}).click();await p.evaluate(()=>window.motion=[]);await p.getByRole('tab',{name:'Наборы',exact:true}).click();m=await log(p);assert.ok(m.some(x=>String(x.class).includes('tse-catalog')));console.log('homework tab transition PASS');
 await p.emulateMedia({reducedMotion:'reduce'});await p.evaluate(()=>window.motion=[]);await p.getByRole('tab',{name:'Назначено',exact:true}).click();m=await log(p);assert.equal(m.length,0);console.log('reduced motion PASS');
 await t.c.close();
 const s=await role('student');await s.p.getByRole('heading',{name:'Сегодня',exact:true}).waitFor();await nav(s.p,'files').click();await checkLoading(s.p);await s.p.evaluate(()=>window.motion=[]);s.releaseRead();await s.p.getByRole('heading',{name:'Файлы от преподавателя',exact:true}).waitFor();await s.p.locator('[data-tas-read-state=loading]:visible').first().waitFor({state:'hidden'});m=await log(s.p);assert.ok(m.some(x=>x.frames?.[0]?.opacity===.20&&x.frames?.[0]?.transform==='translateY(18px)'&&x.timing?.duration===460));console.log('student delayed reveal PASS');
 assert.deepEqual(errors,[]);assert.deepEqual(f.requests.filter(r=>r.method!=='GET'&&!r.path.includes('sessions')),[]);console.log('PASS both roles, no writes, no page errors');
}finally{await b.close();await f.close();}
