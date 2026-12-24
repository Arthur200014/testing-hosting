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
  // The styled combobox preserves the exact native form/filter contract. Only
  // the expected wrappers are removed after validating their live semantics.
  function sig(el,legacy=null,expected=[]){const copy=el.cloneNode(true);
   if(legacy){
    const wrappers=[...el.querySelectorAll('.tas-select')];
    if(wrappers.length!==expected.length)throw Error('Unexpected styled select count');
    for(const [i,[selector,label]] of expected.entries()){
     const w=wrappers[i],select=w.querySelector(':scope > select'),trigger=w.querySelector(':scope > button'),oldSelect=legacy.querySelector(selector);
     if(w.children.length!==2||!select?.matches(selector)||!oldSelect||select.className!=='tas-select-proxy'||select.getAttribute('tabindex')!=='-1'||select.getAttribute('aria-hidden')!=='true'||trigger?.className!=='tas-select-trigger'||trigger.getAttribute('role')!=='combobox'||trigger.getAttribute('type')!=='button'||trigger.getAttribute('aria-haspopup')!=='listbox'||trigger.getAttribute('aria-expanded')!=='false'||trigger.getAttribute('aria-label')!==label||!trigger.id||(select.id&&trigger.id!==select.id+'-trigger')||trigger.disabled!==(oldSelect.disabled||oldSelect.options.length===0)||trigger.hasAttribute('aria-required')!==oldSelect.required||select.value!==oldSelect.value||select.validity.valid!==oldSelect.validity.valid||trigger.querySelector('.tas-select-value')?.textContent!==select.selectedOptions[0]?.textContent)throw Error('Invalid styled select: '+selector);
     const native=copy.querySelector(selector);native.removeAttribute('class');native.removeAttribute('tabindex');native.removeAttribute('aria-hidden');native.parentElement.replaceWith(native);
    }
   }
   copy.normalize();const shape=n=>[n.tagName,[...n.attributes].filter(a=>a.name!=='selected').map(a=>[a.name,a.name==='style'?JSON.stringify([...n.style].sort().map(k=>[k,n.style.getPropertyValue(k),n.style.getPropertyPriority(k)])):a.value]).sort(),[...n.childNodes].filter(v=>v.nodeType===1||v.nodeType===3&&v.textContent.trim()).map(v=>v.nodeType===1?shape(v):v.textContent.trim())];return JSON.stringify([...copy.children].map(shape));}

  function parity(mount,m,el,expected=[]){const dispose=mount(root,m);const equal=sig(root,el,expected)===sig(el),unsafe=root.querySelectorAll('img,script').length;dispose();return equal&&unsafe===0;}
  const checks=[];
  for(const kind of ['invoice','payment','subscription']){const m=billingFormModel(kind,{students,selected:kind==='invoice'?'a':'',balance:42.5,today:'2026-12-03'});old.innerHTML=renderBillingFields(m);checks.push(parity(mountBillingForm,m,old,kind==='payment'?[]:[['select[name="membershipId"]','Ученик']]));}
  const empty=billingFormModel('invoice',{});const dispose=mountBillingForm(root,empty);const disabled=root.querySelector('button[type=submit]').disabled;dispose();
  const options={date:v=>String(v||'—'),deadline:()=>({label:'Сдано'}),asOf:new Date('2026-12-03T12:00:00Z')};
  const m=teacherReportModel(d,'a',options);old.innerHTML=renderTeacherReport(m,safe);
  for(const [sel,mount] of [['header',mountReportHeader],['intro',mountReportIntro],['metrics',mountReportMetrics],['panels',mountReportPanels]])checks.push(parity(mount,m,old.querySelector('[data-report-'+sel+']'),sel==='header'?[['#reportStudent','Ученик']]:[]));
  const progress=m.metrics[3].value,best=m.panels[2].items.length;
  const noLesson=teacherReportModel(d,'b',options);old.innerHTML=renderTeacherReport(noLesson,safe);checks.push(parity(mountReportHeader,noLesson,old.querySelector('[data-report-header]'),[['#reportStudent','Ученик']]),parity(mountReportIntro,noLesson,old.querySelector('[data-report-intro]')));
  const restricted=teacherReportModel(d,'a',{...options,restricted:true});
  const outcome={checks,disabled,progress,best,restricted:restricted.metrics[3].value==='—'&&restricted.panels[2].items.length===0,cleared:!root.childElementCount};
  old.remove();root.id='billing-interaction-test';const stop=mountBillingForm(root,billingFormModel('subscription',{students}));
  const changes=[];root.addEventListener('change',e=>changes.push([e.target.name,e.target.value]));
  window.__billingInteraction={changes,cleanup:stop};return outcome;
 });
 assert.deepEqual(result,{checks:Array(9).fill(true),disabled:true,progress:'60%',best:1,restricted:true,cleared:true});
 const proxy=page.locator('#billing-interaction-test select[name="membershipId"]'),trigger=page.locator('#billing-interaction-test .tas-select-trigger');
 assert.equal(await proxy.evaluate(el=>el.validity.valueMissing),true);
 await trigger.click();const popup=page.locator('.tas-select-popup[data-visual-state="open"]');
 assert.equal(await popup.locator('[role="option"][data-value="a"]').innerText(),'<img src=x onerror=alert(1)>');
 assert.equal(await popup.locator('img,script').count(),0);
 await popup.locator('[role="option"][data-value="a"]').click();
 assert.equal(await proxy.inputValue(),'a');assert.equal(await trigger.innerText(),'<img src=x onerror=alert(1)>');
 await trigger.press('End');await trigger.press('Enter');
 assert.equal(await proxy.inputValue(),'b');assert.equal(await trigger.innerText(),'Другой');
 assert.equal(await page.locator('#billing-interaction-test').evaluate(el=>new FormData(el).get('membershipId')),'b');
 assert.equal(await proxy.evaluate(el=>el.validity.valid),true);assert.equal(await trigger.getAttribute('aria-expanded'),'false');
 assert.deepEqual(await page.evaluate(()=>window.__billingInteraction.changes),[['membershipId','a'],['membershipId','b']]);
 await page.evaluate(()=>window.__billingInteraction.cleanup());assert.equal(await page.locator('#billing-interaction-test > *,.tas-select-popup').count(),0);
 console.log('PASS billing forms/report DOM parity, styled selection, native constraints, escaping, last eight/80-20, unknown and restricted scope');
}finally{await browser.close();}
