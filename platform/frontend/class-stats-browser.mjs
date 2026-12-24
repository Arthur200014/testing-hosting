import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {buildClassStats,renderClassStats,archiveCardModel,renderArchiveCard}=await import('/platform/teacher-class-stats.mjs');
  const {mountClassStats,mountArchiveCards}=await import('/platform/sa06-agenda-bundle.mjs');
  const hostile='<img src=x onerror=alert(1)>',students=Array.from({length:8},(_,i)=>({membershipId:'s'+i,studentName:i===0?hostile:'Ученик '+i,programName:'ЕГЭ'})),classes=students.map((s,i)=>({id:'c'+i,title:i===0?hostile:'Класс '+i,studentMembershipId:s.membershipId,student:s})),data={students,lessons:[{id:'l',individualClassId:'c0',lessonAt:'2026-12-01T10:00:00Z',participants:[{membershipId:'s0',attendanceStatus:'Present'}]}],assignments:[],nativeAssignments:[]};
  const ui={month:'2026-12',type:'all',sort:'name',query:'',attention:false,page:1,memberPage:1,mobile:'summary'},now=new Date('2026-12-03T12:00:00Z');
  const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const root=document.createElement('div'),old=document.createElement('div');document.body.append(root,old);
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

  let actions=0;root.addEventListener('click',e=>{if(e.target.closest('[data-stat-expand],[data-restore-class]'))actions++;});
  const checks=[];function check(d,u){const rendered=renderClassStats(buildClassStats(classes,d,u,now),u,safe);old.innerHTML=rendered.html;const stop=mountClassStats(root,rendered.view);checks.push(sig(root,old.firstElementChild,[['#classStatsType','Тип класса'],['#classStatsSort','Сортировка']])===sig(old.firstElementChild)&&!root.querySelector('img,script'));root.querySelector('[data-stat-expand]')?.click();stop();}
  check(data,ui);check(data,{...ui,page:2});check({...data,nativeAssignments:undefined},{...ui,selected:'c0'});check(data,{...ui,query:'not found'});
  const model=archiveCardModel({...classes[0],createdAt:'2026-12-01'},{initials:()=> 'А',avatarColor:()=> '#fff',formatDate:()=> '01.12.2026'});old.innerHTML=renderArchiveCard(model,safe);const stop=mountArchiveCards(root,[model]);checks.push(sig(root)===sig(old)&&!root.querySelector('img,script'));root.querySelector('[data-restore-class]').click();stop();
  const outcome={checks,actions,cleared:!root.childNodes.length};
  old.remove();root.id='stats-interaction-test';const stopInteraction=mountClassStats(root,renderClassStats(buildClassStats(classes,data,ui,now),ui,safe).view);
  const changes=[];root.addEventListener('change',e=>changes.push([e.target.id,e.target.value]));
  window.__statsInteraction={changes,cleanup:stopInteraction};return outcome;
 });
 assert.deepEqual(result,{checks:Array(5).fill(true),actions:4,cleared:true});
 const type=page.locator('#stats-interaction-test #classStatsType-trigger'),sort=page.locator('#stats-interaction-test #classStatsSort-trigger');
 await type.click();const popup=page.locator('.tas-select-popup[data-visual-state="open"]');
 await popup.getByRole('option',{name:'Индивидуальные',exact:true}).click();
 assert.equal(await page.locator('#stats-interaction-test #classStatsType').inputValue(),'individual');assert.equal(await type.innerText(),'Индивидуальные');
 await sort.press('Home');await sort.press('Enter');
 assert.equal(await page.locator('#stats-interaction-test #classStatsSort').inputValue(),'attention');assert.equal(await sort.innerText(),'Сначала требуют внимания');
 assert.equal(await type.getAttribute('aria-expanded'),'false');assert.equal(await sort.getAttribute('aria-expanded'),'false');
 assert.deepEqual(await page.evaluate(()=>window.__statsInteraction.changes),[['classStatsType','individual'],['classStatsSort','attention']]);
 await page.evaluate(()=>window.__statsInteraction.cleanup());assert.equal(await page.locator('#stats-interaction-test > *,.tas-select-popup').count(),0);
 console.log('PASS class statistics and archive DOM parity, styled filters, empty/partial data, pagination and delegated actions');
}finally{await browser.close();}
