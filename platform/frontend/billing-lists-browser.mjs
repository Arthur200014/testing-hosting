import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {invoiceListModel,subscriptionListModel,renderBillingList,invoicePaymentsModel,renderInvoicePayments}=await import('/platform/teacher-finance.mjs');
  const {mountBillingList,mountInvoicePayments}=await import('/platform/sa06-agenda-bundle.mjs');
  const hostile='<img src=x onerror=alert(1)>',students=Array.from({length:10},(_,i)=>({membershipId:'s'+i,studentName:i===0?hostile:'Ученик '+i,programName:'ЕГЭ'})),invoices=students.map((s,i)=>({id:'i'+i,...s,description:'Счёт '+i,amount:100,paid:20,dueOn:'2026-12-01'})),data={students,subscriptions:[{membershipId:'s0',packageSize:6,lessonPrice:1250}]};
  const opts={today:'2026-12-03',status:()=> 'partial',statuses:{partial:'Частично оплачен'},money:x=>x+' ₽',remaining:x=>x.amount-x.paid,invoiceDay:x=>x,date:x=>x,canWrite:true};
  const root=document.createElement('div'),old=document.createElement('div');document.body.append(root,old);
  const sig=el=>{const copy=el.cloneNode(true);copy.normalize();const shape=n=>[n.tagName,[...n.attributes].map(a=>[a.name,a.value]).sort(),[...n.childNodes].filter(v=>v.nodeType===1||v.nodeType===3&&v.textContent.trim()).map(v=>v.nodeType===1?shape(v):v.textContent.trim())];return JSON.stringify([...copy.childNodes].filter(v=>v.nodeType===1||v.nodeType===3&&v.textContent.trim()).map(v=>v.nodeType===1?shape(v):v.textContent.trim()));};
  let actions=0;root.addEventListener('click',e=>{if(e.target.closest('[data-open-invoice],[data-edit-sub],[data-tas-page]'))actions++;});
  const checks=[];function check(m){old.innerHTML=renderBillingList(m);const stop=mountBillingList(root,m);checks.push(sig(root)===sig(old)&&!root.querySelector('img,script'));root.querySelector('button:not(:disabled)')?.click();stop();}
  check(invoiceListModel(invoices,{query:'',membership:'',status:''},{},opts));
  check(invoiceListModel(invoices,{query:'',membership:'',status:''},{invoices:2},opts));
  check(invoiceListModel(invoices,{query:'nothing',membership:'',status:''},{},opts));
  check(subscriptionListModel(data,{query:'',status:''},{},opts));
  check(subscriptionListModel(data,{query:'',status:'set'},{},{...opts,canWrite:false}));
  for(const p of [undefined,[],[{amount:12,receivedOn:'2026-12-03',note:hostile}]]){const m=invoicePaymentsModel(p,opts);old.innerHTML=renderInvoicePayments(m);const stop=mountInvoicePayments(root,m);checks.push(sig(root)===sig(old.firstElementChild)&&!root.querySelector('img,script'));stop();}
  return {checks,actions,cleared:!root.childNodes.length};
 });
 assert.deepEqual(result,{checks:Array(8).fill(true),actions:3,cleared:true});console.log('PASS billing lists, search/pagination, payment states, escaping and permission parity');
}finally{await browser.close();}
