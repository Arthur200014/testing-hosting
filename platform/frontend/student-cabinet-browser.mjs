import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {studentWorksModel,renderStudentWorks,representativeLessonsModel,renderRepresentativeLessons}=await import('/platform/student-cabinet-view.mjs');
  const {mountStudentWorks,mountRepresentativeLessons}=await import('/platform/sa06-agenda-bundle.mjs');
  const hostile='<img src=x onerror=alert(1)>',safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const root=document.createElement('div'),old=document.createElement('div');document.body.append(root,old);
  const sig=el=>{const copy=el.cloneNode(true);copy.normalize();const shape=n=>[n.tagName,[...n.attributes].map(a=>[a.name,a.value]).sort(),[...n.childNodes].filter(v=>v.nodeType===1||v.nodeType===3&&v.textContent.trim()).map(v=>v.nodeType===1?shape(v):v.textContent.trim())];return JSON.stringify([...copy.children].map(shape));};
  const items=[{id:'a',title:hostile,prompt:'Условие '+hostile+' https://example.invalid/x',deadlineAt:'2026-12-01'},{id:'b',title:'Следующее',deadlineAt:'2026-12-04'},{id:'c',title:'Проверено',deadlineAt:'2026-12-01',submittedAt:'2026-12-01',scorePercent:0,answer:hostile,teacherFeedback:hostile,gradedAt:'2026-12-02'}],opts={date:x=>String(x),deadline:()=>({label:'Статус'}),now:Date.parse('2026-12-03')};
  const checks=[];function check(m,render,mount){old.innerHTML=render(m,safe);const stop=mount(root,m);checks.push(sig(root)===sig(old)&&!root.querySelector('img,script'));stop();}
  const m=studentWorksModel(items,opts);check(m,renderStudentWorks,mountStudentWorks);check(studentWorksModel(items,{...opts,historyOpen:false}),renderStudentWorks,mountStudentWorks);check(studentWorksModel([],opts),renderStudentWorks,mountStudentWorks);
  const rep=representativeLessonsModel([{title:hostile,lessonAt:'2026-12-01',attendance:'Present'}],opts.date);check(rep,renderRepresentativeLessons,mountRepresentativeLessons);check(representativeLessonsModel([],opts.date),renderRepresentativeLessons,mountRepresentativeLessons);
  return {checks,overdue:m.overdue,graded:m.graded,zero:m.submitted[0].submittedLabel.endsWith('0%'),safeLink:m.pending[0].prompt.filter(p=>p.link).length===1,cleared:!root.childNodes.length};
 });
 assert.deepEqual(result,{checks:Array(5).fill(true),overdue:1,graded:1,zero:true,safeLink:true,cleared:true});console.log('PASS student works and representative lessons DOM parity, missing/zero states, safe links and unmount');
}finally{await browser.close();}
