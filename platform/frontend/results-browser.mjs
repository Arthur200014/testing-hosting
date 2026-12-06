import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {renderResultJournal}=await import('/platform/teacher-result-journal.mjs');
  const {mountResults}=await import('/platform/sa06-agenda-bundle.mjs');
  const hostile='<img src=x onerror=alert(1)>',data={students:[{membershipId:'a',studentName:hostile,programName:'ЕГЭ'}],tests:Array.from({length:12},(_,i)=>({membershipId:'a',topicName:hostile,taskNumber:13,testDate:'2026-12-01',scorePercent:i===0?0:80})),liveTests:[],mocks:[{membershipId:'a',variantName:'Пробник',mockDate:'2026-12-02',scorePercent:null}],mockSessions:[],practiceResults:{enabled:true,rows:[{sessionId:'s',roundId:'r',membershipId:'a',sessionCreatedAt:'2026-12-03',percent:0,correctCount:0,answeredCount:1,completedCount:1,attemptCount:1}]}};
  const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const root=document.createElement('section'),old=document.createElement('div');document.body.append(root,old);
  const sig=el=>{const copy=el.cloneNode(true);copy.normalize();const shape=n=>[n.tagName,[...n.attributes].filter(a=>a.name!=='selected').map(a=>[a.name,a.name==='style'?JSON.stringify([...n.style].sort().map(k=>[k,n.style.getPropertyValue(k),n.style.getPropertyPriority(k)])):a.value]).sort(),[...n.childNodes].filter(v=>v.nodeType===1||v.nodeType===3&&v.textContent.trim()).map(v=>v.nodeType===1?shape(v):v.textContent.trim())];return JSON.stringify([...copy.children].map(shape));};
  let clicks=0;root.addEventListener('click',e=>{if(e.target.closest('[data-report],[data-tas-page]'))clicks++;});
  function check(d,f,p){let model;old.innerHTML=renderResultJournal(d,f,safe,p,m=>model=m);const stop=mountResults(root,model);const parity=sig(root)===sig(old.firstElementChild),count=root.querySelectorAll('.work-journal-row').length,unsafe=root.querySelectorAll('img,script').length,kind=root.querySelector('#workResultKind').value,student=root.querySelector('#resultStudent').value;
   if(root.querySelector('[data-report]'))root.querySelector('[data-report]').click();if(root.querySelector('[data-direction="1"]:not(:disabled)'))root.querySelector('[data-direction="1"]').click();
   stop();return {parity,count,unsafe,kind,student};}
  const first=check(data,{student:'a',kind:'all'},{}),second=check(data,{student:'a',kind:'all'},{results:2}),practice=check(data,{student:'a',kind:'practice'},{}),missing=check({students:[]},{student:'',kind:'practice'},{});
  return {first,second,practice,missing,clicks,cleared:!root.childElementCount};
 });
 assert.deepEqual(result,{first:{parity:true,count:10,unsafe:0,kind:'all',student:'a'},second:{parity:true,count:4,unsafe:0,kind:'all',student:'a'},practice:{parity:true,count:1,unsafe:0,kind:'practice',student:'a'},missing:{parity:true,count:0,unsafe:0,kind:'practice',student:''},clicks:4,cleared:true});
 console.log('PASS results journal DOM parity, missing/practice data, pagination and escaped text');
}finally{await browser.close();}
