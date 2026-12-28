// Actual cabinet pages and exact manifest, synthetic data only. Chromium is
// deliberately launched without Playwright's hide-scrollbars flag so the CSS
// contract, not the harness, must remove both tracks without blocking scrolling.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),b=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||process.env.CHROMIUM_PATH||undefined,headless:true,ignoreDefaultArgs:['--hide-scrollbars'],args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const themeIds=['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite'];
const nav=p=>p.locator('.tas-cab-nav');
const main=p=>p.locator('.tas-cab-scroll');
async function open(role,mobile=false){
 const c=await b.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:mobile?{width:390,height:480}:{width:1440,height:480},hasTouch:mobile,isMobile:mobile,reducedMotion:'reduce',serviceWorkers:'block'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort('blockedbyclient'));
 await c.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:f.origin,httpOnly:true}]);
 const p=await c.newPage();p.setDefaultTimeout(7500); await p.goto(f.url+role+'.html');
 const retry=p.getByRole('button',{name:'Повторить',exact:true});
 const shell=p.locator('[data-cabinet-role='+role+']');
 await shell.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await shell.waitFor();return {c,p};
}
async function hidden(el){
 const r=await el.evaluate(e=>{const s=getComputedStyle(e),pseudo=getComputedStyle(e,'::-webkit-scrollbar'),borderW=parseFloat(s.borderLeftWidth)+parseFloat(s.borderRightWidth),borderH=parseFloat(s.borderTopWidth)+parseFloat(s.borderBottomWidth);return {
  width:s.scrollbarWidth,gutter:s.scrollbarGutter,display:pseudo.display,trackWidth:pseudo.width,trackHeight:pseudo.height,overflowX:s.overflowX,overflowY:s.overflowY,
  clientWidth:e.clientWidth,clientHeight:e.clientHeight,scrollWidth:e.scrollWidth,scrollHeight:e.scrollHeight,verticalGutter:e.offsetWidth-e.clientWidth-borderW,horizontalGutter:e.offsetHeight-e.clientHeight-borderH
 };});
 assert.equal(r.width,'none');assert.equal(r.gutter,'auto');assert.equal(r.display,'none');assert.equal(r.trackWidth,'0px');assert.equal(r.trackHeight,'0px');
 if(r.clientWidth&&r.clientHeight){assert.ok(r.verticalGutter<=1&&r.horizontalGutter<=1,'hidden tracks reserve room '+JSON.stringify(r));}return r;
}
async function allScrollOwners(p){
 const bad=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('body *')].filter(e=>{const s=getComputedStyle(e);return e===document.documentElement||/^(auto|scroll)$/.test(s.overflowX)||/^(auto|scroll)$/.test(s.overflowY)}).filter(e=>getComputedStyle(e).scrollbarWidth!=='none'||getComputedStyle(e,'::-webkit-scrollbar').display!=='none').map(e=>[e.tagName,e.id,e.className]));
 assert.deepEqual(bad,[],'visible scrollbar owner(s)');
}
async function wheel(p,el,dy,dx=0){const box=await el.boundingBox();assert.ok(box);await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.wheel(dx,dy);}
async function moveTo(p,el,position){await el.evaluate((e,value)=>{e.scrollTop=value;e.scrollLeft=value;},position);}
async function assertScrolled(p,el,axis='scrollTop'){const selector=await el.evaluate(e=>e.id?'#'+CSS.escape(e.id):'.'+CSS.escape(e.classList[0]));await p.waitForFunction(([selector,axis])=>document.querySelector(selector)?.[axis]>0,[selector,axis]);}
try{
 const {c,p}=await open('teacher');try{
  const rail=nav(p),work=main(p);const n=await hidden(rail),w=await hidden(work);
  assert.ok(n.scrollHeight>n.clientHeight&&n.overflowY==='auto','rail must remain scrollable');
  assert.ok(w.scrollHeight>w.clientHeight&&w.overflowY==='auto','work must remain scrollable');
  await moveTo(p,rail,0);await moveTo(p,work,0);await wheel(p,rail,320);await assertScrolled(p,rail);assert.equal(await work.evaluate(e=>e.scrollTop),0,'rail wheel scrolled main');
  const navPos=await rail.evaluate(e=>e.scrollTop);await wheel(p,work,320);await assertScrolled(p,work);assert.equal(await rail.evaluate(e=>e.scrollTop),navPos,'work wheel scrolled rail');
  await moveTo(p,rail,0);const first=rail.locator('[data-cabinet-nav]:not([disabled])').first(),last=rail.locator('[data-cabinet-nav]:not([disabled])').last();await first.focus();
  // Native keyboard focus must reveal the last navigation action even though there is no painted track.
  for(let i=0;i<30&&!(await last.evaluate(e=>e===document.activeElement));i++)await p.keyboard.press('Tab');
  assert.ok(await last.evaluate(e=>e===document.activeElement));await assertScrolled(p,rail);
  const box=await last.boundingBox(),rb=await rail.boundingBox();assert.ok(box.y>=rb.y-1&&box.y+box.height<=rb.y+rb.height+1);
  await p.getByRole('button',{name:'Оформление',exact:true}).click();const dialog=p.getByRole('dialog',{name:'Оформление'});await dialog.waitFor();
  for(const id of themeIds){
   await chooseSelect(dialog.getByRole('combobox',{name:'Цветовая тема'}),id);
   assert.equal(await p.locator('[data-tas-appearance][data-theme-id]').first().getAttribute('data-theme-id'),id);
   await hidden(rail);await hidden(work);await allScrollOwners(p);
  }
  await dialog.getByRole('button',{name:'Готово'}).click();await dialog.waitFor({state:'hidden'});
  assert.ok(await p.getByRole('button',{name:'Оформление',exact:true}).evaluate(e=>e===document.activeElement));
  await p.setViewportSize({width:1440,height:800});
  for(const id of ['students','lessons','homework','library','results','practice','home']){
   const link=rail.locator(`[data-cabinet-nav="${id}"]`);if(await link.count()&&!await link.isDisabled()){
    await link.click();await p.locator(`[data-cabinet-route="${id}"]`).waitFor();await allScrollOwners(p);
   }
  }
  // Document portals are covered; browser-owned popups and foreign documents remain separate.
  // Exercise an actual document portal plus horizontal reader and editable vertical region, using no real data.
  await p.evaluate(()=>{const d=document.createElement('dialog');d.id='qa-scroll-dialog';d.style.cssText='max-width:90vw;max-height:80vh';d.innerHTML='<div id="qa-scroll-horizontal" tabindex="0" style="width:220px;height:60px;overflow:auto"><pre style="width:900px;margin:0">'+('x'.repeat(100))+'</pre></div><textarea id="qa-scroll-text" style="width:220px;height:70px">'+Array.from({length:50},(_,i)=>'line '+i).join('\n')+'</textarea>';document.body.appendChild(d);d.showModal();});
  const hd=p.locator('#qa-scroll-horizontal'),ta=p.locator('#qa-scroll-text');assert.ok((await hidden(hd)).scrollWidth>220);assert.ok((await hidden(ta)).scrollHeight>70);
  await wheel(p,hd,0,180);await assertScrolled(p,hd,'scrollLeft');await ta.focus();await p.keyboard.press('Control+End');await assertScrolled(p,ta);await p.evaluate(()=>document.querySelector('#qa-scroll-dialog').remove());
  await p.emulateMedia({forcedColors:'active'});assert.equal(await rail.evaluate(e=>getComputedStyle(e).scrollbarWidth),'auto','OS accessibility preference');
  await p.emulateMedia({forcedColors:'none'});await hidden(rail);
  console.log('PASS teacher real sidebar/main independent wheel and keyboard, all accessible routes, all 12 themes, dialog focus, horizontal and textarea scrolling, forced colors');
 }finally{await c.close();}
 const {c:mc,p:mp}=await open('teacher',true);try{
  const button=mp.getByRole('button',{name:'Открыть меню',exact:true});await button.click();let mr=nav(mp);await mr.waitFor();const r=await hidden(mr);assert.ok(r.scrollHeight>r.clientHeight);
  await moveTo(mp,mr,0);const rb=await mr.boundingBox(),x=rb.x+rb.width/2,from=rb.y+rb.height*.8,to=rb.y+rb.height*.2;const session=await mc.newCDPSession(mp);
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:from}]});for(let i=1;i<=8;i++){await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:from+(to-from)*i/8}]});await mp.waitForTimeout(20);}await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await assertScrolled(mp,mr);
  await mp.keyboard.press('Escape');await mr.waitFor({state:'hidden'});assert.ok(await button.evaluate(e=>e===document.activeElement));await allScrollOwners(mp);console.log('PASS mobile touch scroll + menu focus restore');
 }finally{await mc.close();}
 const {c:sc,p:sp}=await open('student');try{await hidden(nav(sp));await hidden(main(sp));await allScrollOwners(sp);console.log('PASS student cabinet shared document/cabinet scroll policy');}finally{await sc.close();}
 const rc=await b.newContext({viewport:{width:320,height:700},serviceWorkers:'block'});try{
  let accepted=false;await rc.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==f.origin)return r.abort();if(u.pathname.endsWith('/representative/accept')){accepted=true;return r.fulfill({status:204});}if(u.pathname.endsWith('/representative/session')){assert.ok(accepted);return r.fulfill({status:200,json:{studentName:'Fixture Student',classTitle:'Fixture Class',lessons:[]}});}return r.continue();});
  const rp=await rc.newPage();await rp.goto(f.url+'student.html?view=representative');await rp.getByLabel('Код приглашения').fill('ab'.repeat(32));await rp.getByRole('button',{name:'Открыть доступ',exact:true}).click();await rp.getByRole('heading',{name:'Fixture Student',exact:true}).waitFor();await allScrollOwners(rp);assert.ok(await rp.getByRole('button',{name:'Выйти',exact:true}).isVisible());console.log('PASS representative entry shared document policy');
 }finally{await rc.close();}
 // Actual board chrome source rules, minimal panel DOM in isolation. No board
 // transport or external editor engine is needed for this CSS assertion.
 const bc=await b.newContext({viewport:{width:1100,height:480}});try{
  const bp=await bc.newPage();await bp.setContent('<div class="tas-board"><div class="excalidraw" style="width:80px;height:20px;overflow:auto"><div style="height:200px"></div></div><section class="tas-popover tas-popover-search" aria-label="Поиск по тексту">'+Array.from({length:50},(_,i)=>'<button class="tas-result">Задача '+i+'</button>').join('')+'</section><aside id="files">'+Array.from({length:50},(_,i)=>'<button class="tas-file-action">Файл '+i+'</button>').join('')+'</aside></div>');
  await bp.addStyleTag({content:await readFile(new URL('../board-prototype/editor/board-shell.css',import.meta.url),'utf8')});
  for(const item of [bp.locator('.tas-popover'),bp.locator('#files')]){const r=await hidden(item);assert.ok(r.scrollHeight>r.clientHeight&&r.overflowY==='auto');await wheel(bp,item,500);await assertScrolled(bp,item);}
  assert.notEqual(await bp.locator('.excalidraw').evaluate(e=>getComputedStyle(e).scrollbarWidth),'none','third-party board editor must not inherit TAS scrollbar override');
  console.log('PASS isolated board chrome CSS: popover and attachments wheel, third-party scope unaffected');
 }finally{await bc.close();}
}finally{await b.close();await f.close();}
