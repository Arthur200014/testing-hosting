
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const expected=['home','students','overview','lessons','boards','homework','library','results','report','invoices'];
export async function verifyUnifiedNavigation({teacher,student,base,auditRendered,folderWrites,seedStudentWorks}){
 const out=process.env.TAS_DESIGN_ARTIFACTS; if(out)await mkdir(out,{recursive:true});
 const shot=async n=>{if(out)await teacher.screenshot({path:out+'/'+n+'.png',animations:'disabled'});};
 const rail=teacher.locator('#teacherNav'),more=teacher.locator('#mobileMore'),toggle=teacher.locator('#teacherNavToggle'),collapse=teacher.locator('#collapseRail');
 const order=()=>rail.locator('[data-nav-primary]').evaluateAll(nodes=>nodes.map(x=>x.dataset.view||x.dataset.coming));
 const err=[];teacher.on('pageerror',e=>err.push(e.message));
 const nav=async(view,selector)=>{if(await more.isVisible()&&!await rail.isVisible())await more.click();await rail.locator('[data-view="'+view+'"]').click();await teacher.locator(selector).first().waitFor();await teacher.locator('#notice').waitFor({state:'hidden'});};
 const metrics=async()=>teacher.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('#teacherNav [data-nav-primary]')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>innerWidth+1).map(e=>[e.dataset.view,e.getBoundingClientRect().right])}));
 await teacher.setViewportSize({width:1712,height:900});assert.deepEqual(await order(),expected);assert.equal(await rail.getByText('Разделы TAS',{exact:true}).count(),0);
 assert.ok(await rail.locator('[data-nav-primary]').evaluateAll(ns=>ns.every(n=>n.getBoundingClientRect().height>=44&&n.getAttribute('aria-label'))));
 await shot('navigation-desktop');
 await collapse.click();assert.equal(await collapse.getAttribute('aria-expanded'),'false');assert.ok(await rail.locator('[data-nav-primary]').evaluateAll(ns=>ns.every(n=>n.title&&n.getAttribute('aria-label'))));await shot('navigation-collapsed');await collapse.click();
 await nav('overview','.classes-layout');await teacher.locator('#workClassKind').selectOption('group');assert.equal(await teacher.locator('.work-class-card').count(),1);await teacher.locator('#workClassKind').selectOption('all');await teacher.locator('[data-open-learning]').first().click();await teacher.locator('.learning-modal').waitFor();await teacher.keyboard.press('Escape');assert.ok(await teacher.locator('[data-open-learning]').evaluate(x=>x===document.activeElement));
 // Four redesigned pages with populated synthetic data.
 for(const [route,selector] of [['overview','.classes-layout'],['boards','[data-board-cards]'],['library','#libraryResults'],['results','#resultStudent']]){
   if(route==='results'){await rail.locator('[data-view="results"]').click();await teacher.locator('[data-retry-section]').waitFor();await teacher.locator('[data-retry-section]').click();await teacher.locator(selector).waitFor();await teacher.locator('#notice').waitFor({state:'hidden'});}else await nav(route,selector);
   assert.equal(await rail.locator('[aria-current="page"]').count(),1);assert.deepEqual(await order(),expected);
   await shot('audit-'+route+'-1712');await auditRendered(teacher,'audit-'+route+'-1712','teacher.html');
   if(route==='boards'){await teacher.locator('[data-board-search]').fill('не найдено');await teacher.getByText('Доски по этим условиям не найдены.').waitFor();await teacher.locator('[data-board-search]').fill('');assert.ok(await teacher.locator('[data-open-class-board]').count()>0);}
   if(route==='library'){await teacher.locator('[data-library-folder-create]').click();await teacher.locator('#libraryFolderForm [name=title]').fill('Тестовая папка');await teacher.locator('#libraryFolderForm button[type=submit]').click();await teacher.locator('[data-library-folder]').filter({hasText:'Тестовая папка'}).waitFor();assert.equal(folderWrites(),1);await nav('home','.reference-home');await nav('library','#libraryResults');await teacher.locator('[data-library-folder]').filter({hasText:'Тестовая папка'}).waitFor();}
   if(route==='results'){assert.equal(await teacher.locator('.work-journal-row').count(),3);await teacher.locator('#workResultKind').selectOption('mock');assert.equal(await teacher.locator('.work-journal-row').count(),1);await teacher.locator('#workResultKind').selectOption('all');await teacher.locator('#resultStudent').selectOption({index:1});await teacher.locator('.work-topic-panel').waitFor();await teacher.locator('[data-report]').click();await teacher.locator('#reportStudent').waitFor();await nav('results','#resultStudent');}
   await teacher.setViewportSize({width:390,height:844});await shot('audit-'+route+'-390');await auditRendered(teacher,'audit-'+route+'-390','teacher.html');
   const m=await metrics();assert.ok(m.scroll<=390+1,JSON.stringify(m));console.log('AUDIT PAGE',route,JSON.stringify(m));
   await teacher.setViewportSize({width:1712,height:900});
 }
 await nav('home','.reference-home');
 const contrast=await rail.locator('[data-nav-primary]').evaluateAll(nodes=>nodes.map(el=>{const lum=v=>v.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);const a=lum(getComputedStyle(el).color),b=lum(getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)'?getComputedStyle(el.parentElement).backgroundColor:getComputedStyle(el).backgroundColor);return {route:el.dataset.view,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};}));assert.ok(contrast.every(x=>x.ratio>=4.5),JSON.stringify(contrast));console.log('NAV CONTRAST',JSON.stringify(contrast));
 for(const width of [320,375,390,768,1440,1712]){
   await teacher.setViewportSize({width,height:width===320?568:844});if(width<=760){
    await more.tap();await rail.waitFor();assert.deepEqual(await order(),expected);
    const targets=await rail.locator('[data-nav-primary]').evaluateAll(ns=>ns.map(x=>({route:x.dataset.view,height:x.getBoundingClientRect().height,width:x.getBoundingClientRect().width})));assert.ok(targets.every(x=>x.height>=44&&x.width>=44),JSON.stringify(targets));
    const m=await metrics();assert.ok(m.scroll<=width+1,JSON.stringify(m));if(width===390){await shot('navigation-mobile');await auditRendered(teacher,'navigation-mobile-390','teacher.html');}
    await teacher.keyboard.press('Escape');await rail.waitFor({state:'hidden'});assert.ok(await more.evaluate(x=>x===document.activeElement));
    for(let i=0;i<3;i++){await more.tap();await rail.waitFor();await more.tap();await rail.waitFor({state:'hidden'});assert.equal(await rail.evaluate(x=>x.getAnimations().length),0);}
    await more.press('Enter');await rail.waitFor();assert.equal(await rail.evaluate(x=>x.getAnimations().length),0);await teacher.keyboard.press('Escape');
    await more.tap();await rail.waitFor();await teacher.emulateMedia({reducedMotion:'reduce'});await teacher.waitForFunction(()=>document.querySelector('#teacherNav').getAnimations().length===0);await teacher.keyboard.press('Escape');await teacher.emulateMedia({reducedMotion:'no-preference'});
    await more.tap();await rail.locator('[data-view="library"]').tap();await teacher.locator('#libraryResults').waitFor();await rail.waitFor({state:'hidden'});await nav('home','.reference-home');
   }else{assert.deepEqual(await order(),expected);assert.ok((await metrics()).scroll<=width+1);}
 }
 await student.setViewportSize({width:390,height:844});await student.goto(base+'/platform/student.html');await student.locator('#loginForm [name=workspace]').fill('synthetic');await student.locator('#loginForm [name=code]').fill('SYNTHETIC-CODE');await student.locator('#loginForm button').click();await student.locator('.student-work-summary').waitFor();assert.equal(await student.locator('.student-work-metrics strong').allTextContents().then(x=>x.join(',')),'0,0,0');seedStudentWorks();await student.locator('#refreshStudent').click();await student.locator('.student-work-next').waitFor();assert.equal(await student.locator('.student-work-metrics strong').allTextContents().then(x=>x.join(',')),'2,1,1');await student.locator('.student-work-next').click();assert.equal(new URL(student.url()).hash,'#student-work-nav-overdue');assert.equal(await student.locator('#student-work-nav-overdue').count(),1);await student.evaluate(()=>window.scrollTo(0,0));assert.ok(await student.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await auditRendered(student,'student-summary-390','student.html');if(out)await student.screenshot({path:out+'/student-summary-390.png',animations:'disabled'});
 assert.deepEqual(err,[]);if(out)await writeFile(out+'/navigation-results.json',JSON.stringify({order:expected,contrast,errors:err},null,2));console.log('PASS: unified navigation order, board gate simulated locally, routes, load retry, folder save, six widths, keyboard, rapid repetition, reduced motion and contrast');
}
