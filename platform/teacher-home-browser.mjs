import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
export async function verifyTeacherHome({teacher}) {
 const out=process.env.TAS_DESIGN_ARTIFACTS;
 if(out)await mkdir(out,{recursive:true});
 const shot=async(name,fullPage=false)=>{if(out)await teacher.screenshot({path:out+'/'+name+'.png',fullPage,animations:'disabled'});};
 const home=teacher.locator('.reference-home');
 const waitHome=async()=>{await home.waitFor();await teacher.locator('#notice').waitFor({state:'hidden'});};
 const go=async(view,selector)=>{await teacher.locator('#teacherNav [data-view="'+view+'"]').click();await teacher.locator(selector).first().waitFor();await teacher.locator('#notice').waitFor({state:'hidden'});};
 await waitHome();
 const pilot=process.env.TAS_SA06_AGENDA;
 if(pilot){
   const column=teacher.locator('.home-agenda > .home-agenda-column').first();
   assert.equal(await column.getAttribute('data-sa06-agenda'),pilot==='enabled'?'1':null);
   if(pilot==='enabled'){
     const lesson=column.locator('[data-home-action="lesson"]').first();
     await lesson.focus();
     assert.equal(await lesson.evaluate(el=>document.activeElement===el),true);
     await teacher.keyboard.press('Enter');
     await teacher.locator('#lessonCorrectionForm').waitFor();
     await go('home','.reference-home');
     assert.equal(await column.getAttribute('data-sa06-agenda'),'1');
   }
 }
 await teacher.setViewportSize({width:1712,height:863});
 await teacher.evaluate(()=>document.fonts.ready);
 await teacher.locator('.reference-home img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
 assert.equal(await teacher.locator('.reference-home img').evaluateAll(imgs=>imgs.filter(img=>img.naturalWidth>0).length),3);
 const measure=async selector=>teacher.locator(selector).first().boundingBox();
 const card=await measure('.home-journey-card'), rail=await measure('#app > aside'), agenda=await measure('.home-agenda');
 const geometry={card,rail,agenda,lessonButton:await measure('[data-home-card="lessons"] .home-button'),chat:await measure('.home-chat-shortcut'),header:await measure('.home-page-title'),secondCard:await measure('[data-home-card="lessons"]'),thirdCard:await measure('[data-home-card="pay"]'),inner:await measure('.home-journey'),body:await teacher.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,font:getComputedStyle(document.querySelector('.reference-home')).fontFamily}))};
 console.log('REFERENCE GEOMETRY',JSON.stringify(geometry));
 if(out)await writeFile(out+'/home-geometry.json',JSON.stringify(geometry,null,2));
 await shot('home-1712-top');await shot('home-1712-full',true);
 await teacher.evaluate(()=>window.scrollTo(0,document.querySelector('.home-agenda').getBoundingClientRect().top+window.scrollY-6));
 await shot('home-1712-lower');
 await teacher.evaluate(()=>window.scrollTo(0,0));
 for(const [name,actual,expected,tol] of [['rail width',rail.width,250,3],['rail y',rail.y,40,4],['card x',card.x,280,4],['card y',card.y,147,8],['card width',card.width,446,6],['card height',card.height,477,5],['second card x',geometry.secondCard.x,754,6],['third card x',geometry.thirdCard.x,1228,8],['agenda y',agenda.y,685,10],['lesson action y',geometry.lessonButton.y,374,6],['chat y',geometry.chat.y,801,8]])assert.ok(Math.abs(actual-expected)<=tol,name+' actual '+actual+' expected '+expected);
 assert.equal(geometry.body.scroll,geometry.body.w);
 assert.equal(await teacher.locator('.home-journey-card').count(),3);
 assert.ok(await teacher.locator('[data-home-card="social"] .home-button').isDisabled());
 assert.ok(await teacher.locator('[data-home-card="pay"] .home-button').first().isDisabled());
 assert.match(await teacher.locator('.home-debts').innerText(),/Тест TAS — Анна/);
 assert.match(await teacher.locator('.home-debts').innerText(),/1\s?000/);
 assert.match(await teacher.locator('.home-event-list').first().innerText(),/Тест TAS — Алгебра/);
 assert.equal(await teacher.locator('#teacherNav #refresh').count(),1);
 assert.equal(await teacher.locator('#teacherNav #logout').count(),1);
 await teacher.locator('#collapseRail').click();
 assert.ok((await measure('#app > aside')).width<=80);
 await teacher.locator('#collapseRail').click();
 assert.ok(Math.abs((await measure('#app > aside')).width-250)<=3);
 await teacher.locator('[data-home-card="lessons"] [data-home-action="add-lesson"]').click();
 await teacher.locator('#calendarLessonDialog').waitFor();
 await teacher.keyboard.press('Escape');
 await teacher.locator('#calendarLessonDialog').waitFor({state:'detached'});
 await go('home','.reference-home');
 await teacher.locator('[data-home-action="lesson"]').first().click();
 await teacher.locator('#lessonCorrectionForm').waitFor();
 await go('home','.reference-home');
 await teacher.locator('[data-home-action="overdue"]').click();
 await teacher.locator('#invoiceRows').waitFor();
 assert.equal(await teacher.locator('[data-invoice-filter="status"]').inputValue(),'overdue');
 await go('home','.reference-home');
 await teacher.locator('[data-home-action="students"]').click();
 await teacher.locator('#studentRows').waitFor();
 await go('overview','.classes-layout');
 await go('home','.reference-home');
 // All existing routes keep the same reference rail, not a legacy copy.
 const signature=()=>teacher.locator('#teacherNav').evaluate(nav=>{
   const style=getComputedStyle(nav), aside=nav.closest('aside'), b=aside.getBoundingClientRect();
   return {background:style.backgroundColor,display:style.display,width:b.width,top:getComputedStyle(aside).top,buttonRadius:getComputedStyle(nav.querySelector('[data-view="home"]')).borderTopRightRadius};
 });
 const expectedRail=await signature();
 assert.equal(expectedRail.background,'rgb(229, 226, 239)');
 assert.equal(expectedRail.display,'flex');
 const routes=await teacher.locator('#teacherNav button[data-view]:not(:disabled)').evaluateAll(nodes=>nodes.map(n=>n.dataset.view));
 for(const route of routes){
   await go(route,'#content > *');
   assert.equal(await teacher.locator('#teacherNav [data-view="'+route+'"]').getAttribute('aria-current'),'page');
   assert.deepEqual(await signature(),expectedRail,'shared sidebar on '+route);
   assert.equal(await teacher.locator('#teacherNav #refresh').count(),1);
   assert.equal(await teacher.locator('#teacherNav #logout').count(),1);
   await shot('shared-rail-'+route);
 }
 assert.equal(await teacher.locator('#teacherNav button[data-coming="Доски"], #teacherNav button[data-view="boards"]').count(),1);
 await teacher.locator('#openTeacherProfile').click();
 await teacher.locator('#teacherProfileForm').waitFor();
 await teacher.locator('#notice').waitFor({state:'hidden'});
 assert.deepEqual(await signature(),expectedRail,'shared sidebar on profile');
 await go('home','.reference-home');
 await teacher.locator('#collapseRail').click();
 await go('overview','.classes-layout');
 assert.ok((await measure('#app > aside')).width<=80,'collapsed rail persists on route change');
 await teacher.locator('#collapseRail').click();
 assert.deepEqual(await signature(),expectedRail);
 await teacher.locator('#teacherNav').evaluate(n=>n.scrollTop=n.scrollHeight);
 assert.ok(await teacher.locator('#teacherNav [data-view="home"]').evaluate(el=>{const r=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();return r.top>=p.top-1&&r.bottom<=p.bottom+1}));
 await go('home','.reference-home');
 assert.equal(await teacher.evaluate(()=>window.scrollY),0);
 for(const width of [1440,768,390,320]){
   await teacher.setViewportSize({width,height:844});
   const info=await teacher.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth}));
   assert.ok(info.scroll<=width+1,'home overflow '+JSON.stringify(info));
   await shot('home-'+width,true);
 }
 console.log('PASS: screenshot geometry at 1712px, genuine dashboard data, unavailable actions, collapse, calendar/planner/invoice/student/class navigation and responsive home');
}
