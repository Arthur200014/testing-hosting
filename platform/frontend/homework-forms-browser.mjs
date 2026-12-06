import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {mountContextTaskForm,mountContextAssignForm,mountHomeworkDetail}=await import('/platform/sa06-agenda-bundle.mjs');
  const {updateGroupAssignmentChoices}=await import('/platform/class-native-homework.mjs');
  const {homeworkDetailModel}=await import('/platform/teacher-homework.mjs');
  const hostile='<img src=x onerror=alert(1)>',form=document.createElement('form'),root=document.createElement('div');document.body.append(form,root);
  form.id='groupNativeAssignForm';form.dataset.groupId='g';
  const m={group:true,lesson:true,members:[{id:'a',program:'p',name:hostile},{id:'b',program:'q',name:'Борис'}],programs:[{id:'p',label:'Программа'}],tasks:[{id:'t',label:'Из темы занятия · '+hostile}]};
  const d={nativeTasks:[{id:'t',programId:'p'}],students:[{membershipId:'a',studentName:hostile}],nativeAssignments:[{id:'a',membershipId:'a',title:hostile,prompt:'2+2',answer:hostile,submittedAt:'2026-01-01',deadlineAt:'2099-01-01'}]};
  const stop=mountContextAssignForm(form,m);
  const initially=form.querySelector('button[type=submit]').disabled;
  form.elements.taskId.value='t';updateGroupAssignmentChoices(form,d);form.querySelector('input[value=a]').checked=true;updateGroupAssignmentChoices(form,d);
  const selected=[form.querySelector('input[value=a]').disabled,form.querySelector('input[value=b]').disabled,form.querySelector('button[type=submit]').disabled];let submits=0;form.addEventListener('submit',e=>{e.preventDefault();submits++;});form.requestSubmit();stop();
  const task=mountContextTaskForm(form,m);const required=form.elements.title.required;task();
  const detail=mountHomeworkDetail(root,homeworkDetailModel(d,{detailKey:'native:a'}));
  const grade=root.querySelector('form');grade.elements.scorePercent.value='80';root.addEventListener('submit',e=>{e.preventDefault();submits++;});grade.requestSubmit();
  const safe=root.querySelectorAll('img,script').length===0&&root.textContent.includes(hostile);detail();
  return {initially,selected,submits,required,safe,cleared:!root.childElementCount&&!form.childElementCount};
 });
 assert.deepEqual(result,{initially:true,selected:[false,true,false],submits:2,required:true,safe:true,cleared:true});
 console.log('PASS homework context form program scope, delegated native submit, grading and escaped detail');
}finally{await browser.close();}
