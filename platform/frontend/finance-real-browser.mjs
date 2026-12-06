import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {calendarDay,shiftCalendarDay} from '../teacher-calendar.mjs';
export async function prepareFinance({accounts,call,output}){
 const today=calendarDay(),invoices={};
 for(const [side,a] of Object.entries(accounts)){
  const invoice=await call('teacher/tuition-invoices',a.token,{requestId:randomUUID(),membershipId:a.students[0].membershipId,description:'SA06 '+side+' invoice',amount:1000,dueOn:today},201);
  await call('teacher/tuition-invoices/'+invoice.id+'/payments',a.token,{requestId:randomUUID(),amount:side==='north'?400:123,receivedOn:today,note:'SA06 initial payment'},201);
  invoices[side]=invoice;
 }
 return page=>{
  const history=page.locator('[data-sa06-finance-history]'),chart=page.locator('[data-sa06-finance-chart-panel]'),income=page.locator('[data-finance-income]'),modal=page.locator('#financeDialog');
  async function open(){await page.locator('#teacherNav [data-view="report"]').click();await page.locator('[data-finance-tab="analytics"]').click();await chart.waitFor();await page.locator('[data-sa06-finance-toolbar]').waitFor();await page.locator('[data-sa06-finance-summary]').waitFor();await page.locator('[data-sa06-finance-middle]').waitFor();}
  async function verifyNorth(){
   await open();await page.waitForFunction(()=>document.querySelector('[data-finance-income]')?.textContent.includes('400'));
   await page.locator('[data-sa06-finance-summary] [data-finance-period="all"]').click();assert.equal(await page.locator('[data-finance-shift="-1"]').isDisabled(),true);await page.locator('[data-finance-period="month"]').click();assert.equal(await page.locator('[data-finance-period="month"]').getAttribute('aria-pressed'),'true');
   await page.locator('[data-sa06-finance-heat] [data-finance-week="-1"]').click();await chart.locator('[data-finance-year="-1"]').click();await chart.locator('[data-finance-year="1"]').click();
   await page.locator('[data-finance-graphs]').click();await modal.locator('[data-sa06-finance-dialog-chart]').waitFor();await page.keyboard.press('Escape');await modal.waitFor({state:'detached'});
   await page.locator('[data-finance-tab="transactions"]').click();await history.waitFor();await page.locator('[data-sa06-finance-actions]').waitFor();const form=history.locator('#financeHistoryForm');
   await form.locator('[name=from]').fill(today);await form.locator('[name=to]').fill(shiftCalendarDay(today,-1));await form.locator('button').click();await form.getByRole('alert').waitFor();
   await form.locator('[name=to]').fill(today);await form.locator('button').click();await history.getByText('SA06 north invoice',{exact:false}).waitFor();assert.equal(await history.locator('article').count(),1);
   await page.locator('[data-finance-add-income]').click();await modal.locator('[data-sa06-finance-income] [data-finance-pay="'+invoices.north.id+'"]').click();const payment=page.locator('#invoicePaymentForm');await payment.waitFor();await payment.locator('[name=amount]').fill('200');await payment.locator('[name=note]').fill('SA06 browser payment');await payment.getByRole('button',{name:'Записать оплату'}).click();await page.locator('[data-invoice-detail]').getByText('Остаток 400 ₽',{exact:true}).waitFor();
   const persisted=await call('teacher/tuition-invoices/'+invoices.north.id+'/payments',accounts.north.token);assert.equal(persisted.length,2);
   await open();await page.waitForFunction(()=>document.querySelector('[data-finance-income]')?.textContent.includes('600'));
   await page.locator('[data-finance-tab="wallets"]').click();await page.locator('[data-sa06-finance-wallet]').waitFor();assert.match(await page.locator('.fin-wallet-card').innerText(),/400/);await page.locator('[data-finance-tab="analytics"]').click();await chart.waitFor();
   await page.reload();await page.waitForFunction(()=>document.querySelector('[data-finance-income]')?.textContent.includes('600'));await chart.waitFor();
   await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:output+'/sa06-finance-mobile.png'});await page.setViewportSize({width:1348,height:926});
  }
  async function verifySouth(){await open();await page.waitForFunction(()=>document.querySelector('[data-finance-income]')?.textContent.includes('123'));await page.locator('[data-finance-tab="transactions"]').click();await history.getByText('SA06 south invoice',{exact:false}).waitFor();assert.equal(await history.getByText('SA06 north invoice',{exact:false}).count(),0);await call('teacher/tuition-invoices/'+invoices.north.id+'/payments',accounts.south.token,undefined,404);console.log('PASS SA06 real finance history, dates, graph modal, payment persistence, mobile and workspace isolation');}
  async function verifyLogout(){assert.equal(await page.locator('[data-sa06-finance-history],[data-sa06-finance-chart-panel],[data-sa06-finance-heat],[data-sa06-finance-toolbar],[data-sa06-finance-summary]').count(),0);}
  return {verifyNorth,verifySouth,verifyLogout};
 };
}
