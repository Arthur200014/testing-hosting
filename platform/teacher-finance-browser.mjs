
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {calendarDay,shiftCalendarDay} from './teacher-calendar.mjs';
import {financeRange,financeStats,financePaymentData} from './teacher-finance.mjs';
export async function verifyFinanceReference({teacher,invoice,counts,auditRendered}){
 const today=calendarDay(),shot=async name=>{if(process.env.TAS_DESIGN_ARTIFACTS){await mkdir(process.env.TAS_DESIGN_ARTIFACTS,{recursive:true});await teacher.screenshot({path:process.env.TAS_DESIGN_ARTIFACTS+'/'+name+'.png',animations:'disabled'});}};
 const errors=[];teacher.on('pageerror',e=>errors.push(e.message));
 const data={students:[{membershipId:'a'}],groups:[],lessons:[{lessonAt:'2026-12-02T12:00:00Z',participants:[{membershipId:'a',attendanceStatus:'Present',durationMinutes:60},{membershipId:'b',attendanceStatus:'Present',durationMinutes:60}]}],invoices:[{id:'a',paid:400,amount:1000}],'invoicePayments:a':[{amount:400,receivedOn:'2026-12-02'}]};
 const stats=financeStats(data,financeRange('month','2026-12-03'),Date.parse('2026-12-03T12:00:00Z'));assert.equal(stats.done.length,1);assert.equal(stats.minutes,60);assert.equal(stats.groupCount,1);assert.equal(stats.income,40000);assert.equal(stats.receivable,60000);
 assert.equal(financePaymentData({...data,'invoicePayments:a':[]}).complete,false);
 assert.equal(financeStats({...data,'invoicePayments:a':[]},financeRange('month','2026-12-03')).income,null);
 assert.equal(financeRange('week','2026-12-03').from,'2026-11-30');
 const nav=()=>teacher.locator('#teacherNav [data-view="report"]').click();
 const tab=k=>teacher.locator('[data-finance-tab="'+k+'"]').click();
 const income=teacher.locator('[data-finance-income]'),modal=teacher.locator('#financeDialog'),graph=teacher.locator('[data-finance-graphs]');
 await teacher.setViewportSize({width:1645,height:896});await nav();await teacher.locator('[data-finance-retry]').waitFor();await teacher.locator('#notice').waitFor({state:'hidden',timeout:15000}).catch(()=>{});
 assert.equal(await income.innerText(),'—');await teacher.locator('[data-finance-retry]').click();await teacher.waitForFunction(()=>document.querySelector('[data-finance-income]')?.textContent.includes('400'));
 await shot('finance-reference-analytics');await auditRendered(teacher,'finance-analytics-1645','teacher.html');
 await teacher.locator('[data-finance-period="week"]').click();assert.equal(await teacher.locator('[data-finance-period="week"]').getAttribute('aria-pressed'),'true');
 await teacher.locator('[data-finance-shift="-1"]').click();assert.match(await income.innerText(),/0\s*₽/);
 await teacher.locator('[data-finance-shift="1"]').click();assert.match(await income.innerText(),/400/);
 await teacher.locator('[data-finance-period="month"]').click();
 // Interruptible drawer, keyboard activation, return focus and reduced motion.
 for(let i=0;i<3;i++){await graph.click();await modal.waitFor();await teacher.keyboard.press('Escape');await modal.waitFor({state:'detached'});assert.equal(await graph.evaluate(x=>x===document.activeElement),true);}
 await graph.press('Enter');await modal.waitFor();assert.equal(await modal.evaluate(x=>x.getAnimations().length),0);await teacher.keyboard.press('Escape');
 await graph.click();await modal.waitFor();await teacher.emulateMedia({reducedMotion:'reduce'});await teacher.waitForFunction(()=>document.querySelector('#financeDialog')?.getAnimations().length===0);await teacher.keyboard.press('Escape');await teacher.emulateMedia({reducedMotion:'no-preference'});
 await tab('transactions');const form=teacher.locator('#financeHistoryForm');
 await form.locator('[name=from]').fill(today);await form.locator('[name=to]').fill(shiftCalendarDay(today,-1));await form.locator('button').click();await form.getByRole('alert').waitFor();
 await form.locator('[name=from]').fill(today);await form.locator('[name=to]').fill(today);await form.locator('button').click();await teacher.locator('.fin-history-list article').waitFor();assert.equal(await teacher.locator('.fin-history-list article').count(),1);
 await shot('finance-reference-transactions');await auditRendered(teacher,'finance-transactions-1645','teacher.html');
 assert.equal(await teacher.getByRole('button',{name:'Добавить расход'}).isDisabled(),true);
 const add=teacher.locator('[data-finance-add-income]');await add.click();await modal.waitFor();await shot('finance-reference-income');
 const fields=modal.locator('button:not(:disabled)');await fields.first().focus();await teacher.keyboard.press('Shift+Tab');assert.equal(await fields.last().evaluate(x=>x===document.activeElement),true);
 await modal.locator('[data-finance-pay="'+invoice.id+'"]').click();
 const payment=teacher.locator('#invoicePaymentForm');await payment.waitFor();
  // Wait for the ledger's navigation/read lifecycle to finish before entering a payment.
  // Otherwise its final render can replace the active form and clear the mutation notice.
  await teacher.locator('#refresh:not(:disabled)').waitFor();await teacher.locator('#notice').waitFor({state:'hidden'});
  await payment.locator('button[type=submit]:not(:disabled)').waitFor();
 await payment.locator('[name=amount]').fill('200');await payment.locator('[name=receivedOn]').fill(today);await payment.locator('[name=note]').fill('Тест оплаты');
 const rejected=teacher.waitForResponse(r=>r.url().endsWith('/tuition-invoices/'+invoice.id+'/payments')&&r.request().method()==='POST');
  await payment.locator('button[type=submit]').click();assert.equal((await rejected).status(),503);await teacher.locator('#notice').filter({hasText:'Не удалось подтвердить'}).waitFor();assert.deepEqual(counts(),{financeWrites:0,financeWriteAttempts:1});
  await payment.getByRole('button',{name:'Повторить сохранение'}).waitFor();
 await payment.locator('button[type=submit]').click();
  // The initial outstanding balance is already 600 ₽; wait for the committed receipt and new balance, not an ambiguous substring.
  await teacher.locator('[data-invoice-detail]').getByText('Остаток 400 ₽',{exact:true}).waitFor();await teacher.locator('[data-invoice-detail]').getByText(/Тест оплаты/).waitFor();
  await teacher.waitForFunction(()=>!document.getElementById('refresh')?.disabled&&document.getElementById('invoicePaymentForm')?.dataset.dirty!=='1');
 assert.deepEqual(counts(),{financeWrites:1,financeWriteAttempts:2});
 await nav();await teacher.locator('.reference-finance').waitFor();await teacher.waitForFunction(()=>document.querySelectorAll('.fin-history-list article').length===2);await tab('analytics');assert.match(await income.innerText(),/600/);
 await tab('wallets');assert.match(await teacher.locator('.fin-wallet-card').innerText(),/400/);await tab('pupil');await teacher.locator('#reportStudent').waitFor();assert.ok(await teacher.locator('#printReport').isEnabled());await tab('analytics');
 for(const width of [320,375,390,768,1440,1645,1694]){await teacher.setViewportSize({width,height:896});for(const name of ['analytics','transactions','wallets']){await tab(name);const metrics=await teacher.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('.reference-finance *')].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(e=>[e.className,e.getBoundingClientRect().right])}));assert.ok(metrics.scroll<=width+1,JSON.stringify(metrics));}
 await tab('transactions');await add.press('Enter');await modal.waitFor();assert.equal(await modal.evaluate(x=>x.getAnimations().length),0);const r=await modal.boundingBox();assert.ok(r.x>=-1&&r.x+r.width<=width+1);await teacher.keyboard.press('Escape');assert.equal(await add.evaluate(x=>x===document.activeElement),true);await tab('analytics');if(width===390){await shot('finance-reference-mobile');await auditRendered(teacher,'finance-mobile-390','teacher.html');}}
 await teacher.setViewportSize({width:1645,height:896});assert.ok(await teacher.locator('.fin-heat-day,.fin-chart-col,.fin-legend').evaluateAll(nodes=>nodes.every(x=>parseFloat(getComputedStyle(x).fontSize)>=11)),'chart labels at least 11px');const contrast=await teacher.evaluate(()=>{const lum=v=>v.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0);return ['.fin-metric.purple','.fin-metric.pink','.fin-metric.lime','.fin-metric.lavender','.fin-tabs .fin-button[aria-pressed=false]','.fin-tabs .fin-button[aria-pressed=true]'].map(sel=>{const el=document.querySelector(sel);let p=el,bg=getComputedStyle(p).backgroundColor;while(bg==='rgba(0, 0, 0, 0)'&&p.parentElement){p=p.parentElement;bg=getComputedStyle(p).backgroundColor;}const a=lum(getComputedStyle(el).color),b=lum(bg);return {sel,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};});});assert.ok(contrast.every(x=>x.ratio>=4.5),JSON.stringify(contrast));console.log('FINANCE CONTRAST',JSON.stringify(contrast));assert.deepEqual(errors,[]);
 console.log('PASS: finance arithmetic, partial history read error/retry, date navigation, payment save and retry, group lesson counted once, pupil report, seven widths, keyboard, motion, contrast and no page errors');
}
