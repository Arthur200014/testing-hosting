import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {accountFormModel,renderAccountFields,accountRowsModel,renderAccountRows}=await import('/platform/teacher-account-view.mjs');
  const {mountAccountForm,mountAccountRows}=await import('/platform/sa06-agenda-bundle.mjs');
  const hostile='<img src=x onerror=alert(1)>',safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const root=document.createElement('form'),old=document.createElement('div');document.body.append(root,old);
  const sig=el=>{const copy=el.cloneNode(true);copy.normalize();const shape=n=>[n.tagName,[...n.attributes].map(a=>[a.name,a.value]).sort(),[...n.childNodes].filter(v=>v.nodeType===1||v.nodeType===3&&v.textContent.trim()).map(v=>v.nodeType===1?shape(v):v.textContent.trim())];return JSON.stringify([...copy.children].map(shape));};
  const checks=[];function check(m,render,mount){old.innerHTML=render(m,safe);const stop=mount(root,m);checks.push(sig(root)===sig(old)&&!root.querySelector('img,script'));stop();}
  for(const [kind,d] of [['profile',{displayName:hostile,email:'teacher@example.invalid'}],['reminders',{lessonReminders:true}],['payment',{paymentRecipient:hostile,paymentBank:'Банк',paymentUrl:'https://example.invalid'}],['payment',{}],['invite',{}]])check(accountFormModel(kind,d),renderAccountFields,mountAccountForm);
  const opts={roleLabel:x=>x,date:x=>x};
  const members=accountRowsModel('members',[{id:'o',email:hostile,role:'owner',isActive:true},{id:'t',email:'teacher@example.invalid',role:'teacher',isActive:true},{id:'r',email:'revoked@example.invalid',role:'teacher',isActive:false}],opts);check(members,renderAccountRows,mountAccountRows);
  check(accountRowsModel('invitations',[{id:'i',email:hostile,expiresAt:'2026-12-30',code:'DO NOT COPY'}],opts),renderAccountRows,mountAccountRows);
  check(accountRowsModel('members',[],opts),renderAccountRows,mountAccountRows);
  return {checks,ownerCannotRevoke:!members.rows[0].action,revokedCannotRevoke:!members.rows[2].action,cleared:!root.childNodes.length};
 });
 assert.deepEqual(result,{checks:Array(8).fill(true),ownerCannotRevoke:true,revokedCannotRevoke:true,cleared:true});console.log('PASS account forms and access rows DOM parity, constraints, escaping and role actions');
}finally{await browser.close();}
