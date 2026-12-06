import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {mountContextAssignments,mountContextTemplates}=await import('/platform/sa06-agenda-bundle.mjs');
  const {renderContextHomework}=await import('/platform/class-native-homework.mjs');
  const id='00000000-0000-4000-8000-000000000001',hostile='<img src=x onerror=alert(1)>',future='2099-01-01T10:00:00Z';
  const item={id,kind:'group',persistent:true,members:[{membershipId:'a',isApproved:true}]};
  const data={students:[{membershipId:'a',programId:'p',studentName:'Анна'},{membershipId:'b',programId:'q',studentName:'Борис'}],nativeTasks:[{id:'t',programId:'p',title:hostile,prompt:'Условие'},{id:'foreign',programId:'q',title:'Другой'}],['groupHomework:'+id]:[{id:'a',membershipId:'a',title:hostile,prompt:'2+2',answer:hostile,deadlineAt:future,submittedAt:'2026-01-01',scorePercent:null}]};
  const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const list=(rows,empty,render)=>rows.length?'<div class="list">'+rows.map(render).join('')+'</div>':'<div class="empty">'+safe(empty)+'</div>';
  let model;renderContextHomework(item,data,safe,String,list,()=>'',null,m=>model=m);
  const root=document.createElement('div');document.body.append(root);
  let submits=0;root.addEventListener('submit',e=>{e.preventDefault();submits++;});
  const stop=mountContextAssignments(root,model.assignments);
  const row=root.querySelector('[data-group-assignment]');row.querySelector('summary').click();
  const form=row.querySelector('form');form.elements.scorePercent.value='80';form.requestSubmit();
  const status=row.dataset.homeworkStatus,unsafe=root.querySelectorAll('img,script').length,answer=row.querySelectorAll('p')[2].textContent;
  stop();const stopped=!root.childElementCount&&!root.hasAttribute('data-sa06-context-assignments');
  const templates=mountContextTemplates(root,model.tasks);const tasks=root.querySelectorAll('.item').length,title=root.querySelector('strong').textContent;templates();
  const archive=mountContextAssignments(root,[{...model.assignments[0],archived:true,feedback:'Архив'}]);const archiveForm=root.querySelectorAll('form').length,archiveText=root.textContent.includes('Архив');archive();
  return {status,unsafe,answer,submits,stopped,tasks,title,archiveForm,archiveText};
 });
 assert.deepEqual(result,{status:'submitted',unsafe:0,answer:'<img src=x onerror=alert(1)>',submits:1,stopped:true,tasks:1,title:'<img src=x onerror=alert(1)>',archiveForm:0,archiveText:true});
 console.log('PASS scoped context homework projection, escaping, delegated grade and archive read-only');
}finally{await browser.close();}
