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
  const sig=el=>{const copy=el.cloneNode(true);copy.normalize();const shape=n=>[n.tagName,[...n.attributes].filter(a=>a.name!=='selected').map(a=>[a.name,a.name==='style'?JSON.stringify([...n.style].sort().map(k=>[k,n.style.getPropertyValue(k),n.style.getPropertyPriority(k)])):a.value]).sort(),[...n.childNodes].filter(v=>v.nodeType===1||v.nodeType===3&&v.textContent.trim()).map(v=>v.nodeType===1?shape(v):v.textContent.trim())];return JSON.stringify([...copy.children].map(shape));};
  let actions=0;root.addEventListener('click',e=>{if(e.target.closest('[data-stat-expand],[data-restore-class]'))actions++;});
  const checks=[];function check(d,u){const rendered=renderClassStats(buildClassStats(classes,d,u,now),u,safe);old.innerHTML=rendered.html;const stop=mountClassStats(root,rendered.view);checks.push(sig(root)===sig(old.firstElementChild)&&!root.querySelector('img,script'));root.querySelector('[data-stat-expand]')?.click();stop();}
  check(data,ui);check(data,{...ui,page:2});check({...data,nativeAssignments:undefined},{...ui,selected:'c0'});check(data,{...ui,query:'not found'});
  const model=archiveCardModel({...classes[0],createdAt:'2026-12-01'},{initials:()=> 'А',avatarColor:()=> '#fff',formatDate:()=> '01.12.2026'});old.innerHTML=renderArchiveCard(model,safe);const stop=mountArchiveCards(root,[model]);checks.push(sig(root)===sig(old)&&!root.querySelector('img,script'));root.querySelector('[data-restore-class]').click();stop();
  return {checks,actions,cleared:!root.childNodes.length};
 });
 assert.deepEqual(result,{checks:Array(5).fill(true),actions:4,cleared:true});console.log('PASS class statistics and archive DOM parity, empty/partial data, pagination and delegated actions');
}finally{await browser.close();}
