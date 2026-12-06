import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {homeworkQueueModel,renderHomeworkQueue}=await import('/platform/teacher-homework.mjs');
  const {mountHomeworkQueue,mountHomeworkTemplates}=await import('/platform/sa06-agenda-bundle.mjs');
  const future='2099-01-01T10:00:00Z',past='2000-01-01T10:00:00Z',hostile='<img src=x onerror=alert(1)>',base={membershipId:'a',deadlineAt:future,title:hostile};
  const d={students:[{membershipId:'a',studentName:'Анна'},{membershipId:'b',studentName:'Борис'}],groups:[{id:'g',title:'Группа'}],nativeAssignments:[...Array.from({length:7},(_,i)=>({...base,id:'a'+i})),{...base,id:'late',deadlineAt:past},{...base,id:'done',submittedAt:past},{...base,id:'grade',submittedAt:past,scorePercent:85},{...base,id:'g1',groupClassId:'g',assignmentBatchId:'batch',submittedAt:past},{...base,id:'g2',membershipId:'b',groupClassId:'g',assignmentBatchId:'batch'}],assignments:[{id:'external',name:'Внешнее',membershipId:'a',deadlineAt:future}]};
  const root=document.createElement('section');document.body.append(root);
  const legacy=document.createElement('div');legacy.innerHTML=renderHomeworkQueue(d,'queue',{});
  const signature=el=>[el.tagName,[...el.attributes].map(a=>[a.name,a.value]).sort(),[...el.childNodes].filter(n=>n.nodeType===1||n.nodeType===3&&n.textContent.trim()).map(n=>n.nodeType===1?signature(n):n.textContent.trim())];
  const sig=el=>{const copy=el.cloneNode(true);copy.normalize();return [...copy.children].map(signature);};
  let clicks=0;root.addEventListener('click',e=>{if(e.target.closest('[data-hw-open],[data-hw-use-template]'))clicks++;});
  const unmount=mountHomeworkQueue(root,homeworkQueueModel(d,'queue',{}));
  const actual=sig(root),expected=sig(legacy.firstElementChild);
  const parity=JSON.stringify(actual)===JSON.stringify(expected);
  function difference(a,b,path='root'){
   if(JSON.stringify(a)===JSON.stringify(b))return null;
   if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return {path,actual:a,expected:b};
   for(let i=0;i<a.length;i++){const diff=difference(a[i],b[i],path+'/'+i);if(diff)return diff;}
   return null;
  }
  const mismatch=parity?null:difference(actual,expected);
  const state={counts:[...root.querySelectorAll('.hw-status-summary strong')].map(e=>Number(e.textContent)),sent:root.querySelectorAll('[data-hw-status="sent"] [data-hw-card]').length,unsafe:root.querySelectorAll('img,script').length,batch:root.querySelector('[data-hw-card="native:g:batch"] .hw-avatar-stack')?.children.length};
  root.querySelector('[data-hw-open]').click();unmount();
  const page2=mountHomeworkQueue(root,homeworkQueueModel(d,'queue',{'hw-sent':2}));const second=root.querySelectorAll('[data-hw-status="sent"] [data-hw-card]').length;page2();
  const checked=mountHomeworkQueue(root,homeworkQueueModel(d,'checked',{}));const score=root.querySelector('[data-hw-card="native:grade"] footer small').textContent;checked();
  const template=mountHomeworkTemplates(root,{cards:[{id:'task',title:hostile,prompt:'Условие'}],page:{key:'templates',total:1,pages:1,page:1,start:0,size:6}});root.querySelector('[data-hw-use-template]').click();const title=root.querySelector('strong').textContent;template();
  return {parity,mismatch,state,second,score,title,clicks,cleared:!root.childElementCount&&!root.hasAttribute('data-sa06-homework-templates')};
 });
 assert.deepEqual(result,{parity:true,mismatch:null,state:{counts:[1,1,1,8],sent:6,unsafe:0,batch:2},second:2,score:'85%',title:'<img src=x onerror=alert(1)>',clicks:2,cleared:true});
 console.log('PASS homework queue DOM parity, real batch grouping, status and paging, checked score, escaped text, delegated actions');
}finally{await browser.close();}
