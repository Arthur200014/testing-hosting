import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {billingFormModel,renderBillingFields}=await import('/platform/teacher-finance.mjs');
  const {teacherReportModel,renderTeacherReport}=await import('/platform/teacher-report.mjs');
  const {mountBillingForm,mountReportHeader,mountReportIntro,mountReportMetrics,mountReportPanels}=await import('/platform/sa06-agenda-bundle.mjs');
  const hostile='<img src=x onerror=alert(1)>',students=[{membershipId:'a',studentName:hostile,programName:'ЕГЭ'},{membershipId:'b',studentName:'Другой',programName:'ОГЭ'}],d={students,lessons:[{id:'l',lessonAt:'2026-12-01T10:00:00Z',participants:[{membershipId:'a',attendanceStatus:'Present',durationMinutes:60,topicComment:hostile}]}],nativeAssignments:[{id:'h',membershipId:'a',title:hostile,assignedAt:'2026-12-01',deadlineAt:'2026-12-02',submittedAt:'2026-12-01',scorePercent:50,teacherFeedback:hostile}],liveTests:[{membershipId:'a',testId:'x',topic:hostile,taskNumber:13,completedAt:'2026-12-01T11:00:00Z',percent:100},{membershipId:'a',testId:'x',topic:'Lower',taskNumber:13,completedAt:'2026-12-01T12:00:00Z',percent:40},{membershipId:'b',testId:'foreign',topic:'Foreign result',completedAt:'2026-12-01T12:00:00Z',percent:0}]};
  const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const root=document.createElement('form'),old=document.createElement('div');document.body.append(root,old);
  const sig=el=>{const copy=el.cloneNode(true);copy.normalize();const shape=n=>[n.tagName,[...n.attributes].filter(a=>a.name!=='selected').map(a=>[a.name,a.name==='style'?JSON.stringify([...n.style].sort().map(k=>[k,n.style.getPropertyValue(k),n.style.getPropertyPriority(k)])):a.value]).sort(),[...n.childNodes].filter(v=>v.nodeType===1||v.nodeType===3&&v.textContent.trim()).map(v=>v.nodeType===1?shape(v):v.textContent.trim())];return JSON.stringify([...copy.children].map(shape));};
  function parity(mount,m,el){const dispose=mount(root,m);const equal=sig(root)===sig(el),unsafe=root.querySelectorAll('img,script').length;dispose();return equal&&unsafe===0;}
  const checks=[];
  for(const kind of ['invoice','payment','subscription']){const m=billingFormModel(kind,{students,selected:kind==='invoice'?'a':'',balance:42.5,today:'2026-12-03'});old.innerHTML=renderBillingFields(m);checks.push(parity(mountBillingForm,m,old));}
  const empty=billingFormModel('invoice',{});const dispose=mountBillingForm(root,empty);const disabled=root.querySelector('button[type=submit]').disabled;dispose();
  const options={date:v=>String(v||'—'),deadline:()=>({label:'Сдано'}),asOf:new Date('2026-12-03T12:00:00Z')};
  const m=teacherReportModel(d,'a',options);old.innerHTML=renderTeacherReport(m,safe);
  for(const [sel,mount] of [['header',mountReportHeader],['intro',mountReportIntro],['metrics',mountReportMetrics],['panels',mountReportPanels]])checks.push(parity(mount,m,old.querySelector('[data-report-'+sel+']')));
  const progress=m.metrics[3].value,best=m.panels[2].items.length;
  const noLesson=teacherReportModel(d,'b',options);old.innerHTML=renderTeacherReport(noLesson,safe);checks.push(parity(mountReportHeader,noLesson,old.querySelector('[data-report-header]')),parity(mountReportIntro,noLesson,old.querySelector('[data-report-intro]')));
  const restricted=teacherReportModel(d,'a',{...options,restricted:true});
  return {checks,disabled,progress,best,restricted:restricted.metrics[3].value==='—'&&restricted.panels[2].items.length===0,cleared:!root.childElementCount};
 });
 assert.deepEqual(result,{checks:Array(9).fill(true),disabled:true,progress:'60%',best:1,restricted:true,cleared:true});console.log('PASS billing forms/report DOM parity, native constraints, escaping, last eight/80-20, unknown and restricted scope');
}finally{await browser.close();}
