
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {homeworkCards} from './teacher-homework.mjs';
export async function verifyHomeworkReference({teacher,student,base,memberId,rosterGroups,assignments,tasks,counts,auditRendered}){
 const shot=async(name)=>{if(process.env.TAS_DESIGN_ARTIFACTS){await mkdir(process.env.TAS_DESIGN_ARTIFACTS,{recursive:true});await teacher.screenshot({path:process.env.TAS_DESIGN_ARTIFACTS+'/'+name+'.png',animations:'disabled'});}};
 const pageErrors=[];teacher.on('pageerror',e=>{pageErrors.push(e.message);console.error('HOMEWORK PAGE ERROR',e.message);});
 const dialog=teacher.locator('#hwDrawer'),open=teacher.locator('[data-hw-add]');
 const close=async()=>{await teacher.keyboard.press('Escape');await dialog.waitFor({state:'detached'});};
 await teacher.setViewportSize({width:1714,height:896});
 await teacher.locator('#teacherNav [data-view="homework"]').click();
 await teacher.locator('[data-retry-section]').waitFor();await teacher.locator('[data-retry-section]').click();
 await teacher.locator('[data-homework-queue]').waitFor();
 const expected=process.env.TAS_SA06_HOMEWORK;
 const marker=async(name)=>{if(expected)assert.equal(await teacher.locator('[data-sa06-homework-'+name+'="1"]').count(),expected==='enabled'?1:0);};
 await marker('queue');
 const composeMarker=async(name)=>{if(expected)assert.equal(await teacher.locator('[data-sa06-homework-'+name+'="1"]').count(),expected==='enabled'?1:0);};
 assert.equal(await teacher.locator('[data-hw-status]').count(),4);
 await shot('homework-reference-empty');
 await open.click();await dialog.waitFor();await composeMarker('recipients');assert.equal(await teacher.locator('[data-sa06-homework-queue]').count(),0);await teacher.locator('#hwRecipientSearch').fill('нет совпадений');await teacher.getByText('Ничего не найдено.').waitFor();await composeMarker('recipients');
 await teacher.locator('#hwRecipientSearch').fill('Борис');assert.equal(await teacher.locator('[data-hw-recipient]').count(),1);
 await shot('homework-reference-audience');
 await teacher.locator('[data-hw-recipient="'+memberId+'"]').click();
 await teacher.locator('#hwComposeForm').waitFor();await composeMarker('compose');
 await teacher.locator('[data-hw-field="title"]').fill('Тест TAS — Линейное уравнение');
 await teacher.locator('[data-hw-prompt="0"]').fill('Решите уравнение');
 await teacher.locator('[data-hw-link="0:0"]').fill('https://example.org/task');
 await teacher.locator('[data-hw-add-link="0"]').click();await teacher.locator('[data-hw-link="0:1"]').fill('https://example.org/example');
 await teacher.locator('[data-hw-remove-link="0:1"]').click();
 await teacher.locator('[data-hw-add-task]').click();await teacher.locator('[data-hw-prompt="1"]').fill('Проверьте корни');
 await shot('homework-reference-compose');
 await teacher.locator('#hwComposeForm button[type=submit]').click();
 await teacher.locator('#hwError').filter({hasText:'Не удалось подтвердить'}).waitFor();await composeMarker('compose');
 assert.deepEqual(counts(),{hwTaskWrites:1,hwAssignAttempts:1,hwAssignWrites:0,hwGradeWrites:0});
 assert.equal(await teacher.locator('[data-hw-field="title"]').inputValue(),'Тест TAS — Линейное уравнение');
 assert.equal(await teacher.locator('[data-hw-field="title"]').isDisabled(),true);
 await shot('homework-reference-retry');
 await teacher.locator('#hwComposeForm button[type=submit]').click();await dialog.waitFor({state:'detached'});
 await teacher.locator('[data-hw-status="sent"] [data-hw-card]').waitFor();await marker('queue');
 assert.deepEqual(counts(),{hwTaskWrites:1,hwAssignAttempts:2,hwAssignWrites:1,hwGradeWrites:0});
 assert.equal(await teacher.locator('[data-hw-status="sent"] [data-hw-card]').count(),1);
 await teacher.locator('.homework-tabs [data-homework-panel="catalog"]').click();await marker('templates');await teacher.locator('[data-hw-use-template="'+tasks[0].id+'"]').click();await teacher.locator('[data-hw-kind="group"]').click();await teacher.locator('[data-hw-recipient="'+rosterGroups[0].id+'"]').click();
 assert.equal(await teacher.locator('[data-hw-field="taskId"]').inputValue(),tasks[0].id);
 await teacher.locator('#hwComposeForm button[type=submit]').click();await dialog.waitFor({state:'detached'});
 await teacher.locator('[data-hw-status="sent"] [data-hw-card]').nth(1).waitFor();
 assert.equal(counts().hwAssignWrites,2);assert.equal(counts().hwTaskWrites,1);
 await shot('homework-reference-current');
 // Student receives the actual assigned prompt and a clickable HTTPS link.
 await student.goto(base+'/platform/student.html');await student.locator('#loginForm [name=workspace]').fill('synthetic');await student.locator('#loginForm [name=code]').fill('SYNTHETIC-CODE');await student.locator('#loginForm button').click();
 await student.locator('#assignments .prompt a[href="https://example.org/task"]').first().waitFor();
 const first=assignments[0];first.submittedAt=new Date().toISOString();first.answer='Решение ученика';await teacher.locator('#refresh').click();
 const card=teacher.locator('[data-hw-card="native:'+first.id+'"]');await card.waitFor();await card.locator('[data-hw-open]').last().click();
 await teacher.locator('#hwDrawer').getByText('Решение ученика').waitFor();await composeMarker('detail');
 await teacher.locator('#hwDrawer [name=scorePercent]').fill('85');await teacher.locator('#hwDrawer [name=feedback]').fill('Хорошо');
 await teacher.locator('#hwDrawer [data-native-grade] button[type=submit]').click();await teacher.locator('#hwDrawer').getByText('85%',{exact:true}).waitFor();
 await close();await teacher.locator('.homework-tabs [data-homework-panel="checked"]').click();await teacher.locator('[data-hw-status="graded"] [data-hw-card]').waitFor();await marker('queue');assert.equal(counts().hwGradeWrites,1);
 await teacher.locator('.homework-tabs [data-homework-panel="queue"]').click();
 // Focus, interruptibility, contrast and layout.
 await auditRendered(teacher,'homework-current-1714','teacher.html');
 for(const width of [390,320,375,768,1440,1714]){
  await teacher.setViewportSize({width,height:844});await open.press('Enter');await dialog.waitFor();
  assert.equal(await dialog.evaluate(el=>el.getAnimations().length),0,'keyboard opens instantly');
  const metrics=await teacher.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,rect:document.querySelector('#hwDrawer').getBoundingClientRect().toJSON(),offenders:[...document.querySelectorAll('body *')].filter(el=>el.getClientRects().length&&el.getBoundingClientRect().right>innerWidth+1).slice(0,25).map(el=>({tag:el.tagName,id:el.id,cls:String(el.className),right:Math.round(el.getBoundingClientRect().right),width:Math.round(el.getBoundingClientRect().width),scroll:el.scrollWidth}))}));if(metrics.scroll>width+1){console.log('HOMEWORK OVERFLOW',JSON.stringify(metrics));await shot('homework-overflow-'+width);}assert.ok(metrics.scroll<=width+1&&metrics.rect.left>=-1&&metrics.rect.right<=width+1,JSON.stringify(metrics));
  const controls=dialog.locator('button:not(:disabled),input:not(:disabled)');await controls.first().focus();await teacher.keyboard.press('Shift+Tab');assert.ok(await controls.last().evaluate(el=>el===document.activeElement));
  await teacher.locator('[data-hw-recipient="'+memberId+'"]').click();await teacher.locator('#hwComposeForm').waitFor();
  assert.equal(await teacher.locator('#hwComposeForm').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  if(width===390){await shot('homework-reference-mobile');await auditRendered(teacher,'homework-compose-390','teacher.html');}
  await close();assert.ok(await open.evaluate(el=>el===document.activeElement));
 }
 await teacher.setViewportSize({width:1440,height:900});
 for(let i=0;i<3;i++){await open.click();await dialog.waitFor();await close();}
 await teacher.emulateMedia({reducedMotion:'reduce'});await open.click();await dialog.waitFor();assert.equal(await dialog.evaluate(el=>el.getAnimations().length),0);await close();await teacher.emulateMedia({reducedMotion:'no-preference'});
 const contrast=await teacher.evaluate(()=>{const rgb=v=>v.match(/[\d.]+/g).slice(0,3).map(Number),lum=c=>c.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);return ['.hw-toolbar h1','.hw-count','.hw-solid','.homework-tabs button[aria-pressed=false]','.teacher-avatar'].map(sel=>{const el=document.querySelector(sel),style=getComputedStyle(el);let node=el,bg=style.backgroundColor;while(bg==='rgba(0, 0, 0, 0)'&&node.parentElement){node=node.parentElement;bg=getComputedStyle(node).backgroundColor;}const a=lum(rgb(style.color)),b=lum(rgb(bg));return {sel,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};});});assert.ok(contrast.every(x=>x.ratio>=4.5),JSON.stringify(contrast));console.log('CONTRAST',JSON.stringify(contrast));
 assert.ok(await teacher.locator('#teacherNav .home-rail-caption').evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length).every(n=>parseFloat(getComputedStyle(n).fontSize)>=11)),'rail captions at least 11px');
 await auditRendered(teacher,'homework-current-1440','teacher.html');assert.deepEqual(pageErrors,[]);
 console.log('PASS: homework read retry, recipient search, multiple tasks and links, create/send retry idempotency, group template assignment, student receipt, grade, six widths, keyboard focus, motion, contrast and no page errors');
}
