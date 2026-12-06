import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();
 await page.goto('http://127.0.0.1:8766/platform/');
 const results=await page.evaluate(async()=>{
  const {rosterRows}=await import('/platform/teacher-students.mjs');
  const {studentProfileModel,renderStudentCard}=await import('/platform/student-card.mjs');
  const {mountRoster,mountProfile}=await import('/platform/sa06-agenda-bundle.mjs');
  const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const signature=el=>Array.from(el.children).map(n=>[n.tagName,Array.from(n.attributes).map(a=>[a.name,a.value]).sort((a,b)=>a[0].localeCompare(b[0])),Array.from(n.childNodes).filter(x=>x.nodeType===3).map(x=>x.textContent).join('').replace(/\s+/g,' ').trim(),signature(n)]);
  const students=Array.from({length:8},(_,i)=>({membershipId:'member-'+i,studentId:'student-'+i,studentName:i===0?'<img src=x onerror=alert(1)>':'Ученик '+i,programName:'Математика',grade:'11',notes:'<script>test</script>'}));
  const data={students,classes:[{id:'class-0',studentMembershipId:students[0].membershipId,invitationStatus:'pending'}],groups:[],lessons:[],invoices:[{membershipId:students[0].membershipId,amount:1500,paid:500}],subscriptions:[{membershipId:students[0].membershipId,packageSize:8}]};
  const result=[];
  for(const [query,pages] of [['',{}],['',{students:2}],['не найдено',{}],['ученик 2',{}]]){
   const rows=rosterRows(data,query,false,pages),root=document.createElement('div');
   root.innerHTML=rows.students;document.body.append(root);
   const before=signature(root),p=rows.studentPage;
   const dispose=mountRoster(root,{cards:rows.studentCards,page:{page:p.page,pages:p.pages,start:p.start,size:p.size,total:p.total}});
   const after=signature(root),escaped=root.querySelectorAll('img,script').length===0;
   let actions=0;root.addEventListener('click',e=>{if(e.target.closest('[data-open-student]'))actions++});
   root.querySelector('[data-open-student]')?.click();dispose();
   result.push({before,after,escaped,actions,expected:rows.studentCards.length?1:0,cleared:!root.childElementCount&&!root.hasAttribute('data-sa06-roster')});root.remove();
  }
  const shell=document.createElement('div');
  shell.innerHTML=renderStudentCard(data,{membershipId:students[0].membershipId,tab:'profile',month:''},safe);
  const root=shell.querySelector('[data-sa06-profile-root]');document.body.append(root);
  const before=signature(root),dispose=mountProfile(root,studentProfileModel(students[0])),after=signature(root),escaped=root.querySelectorAll('img,script').length===0;
  dispose();result.push({before,after,escaped,actions:0,expected:0,cleared:!root.childElementCount&&!root.hasAttribute('data-sa06-profile')});root.remove();
  return result;
 });
 for(const x of results){assert.deepEqual(x.after,x.before);assert.equal(x.escaped,true);assert.equal(x.actions,x.expected);assert.equal(x.cleared,true);}
 console.log('PASS pupil DOM parity, paging, search, empty state, financial labels, profile escaping and unmount');
}finally{await browser.close();}
