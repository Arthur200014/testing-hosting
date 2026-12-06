import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {homeworkComposeModel,homeworkRecipientModel}=await import('/platform/teacher-homework.mjs');
  const {mountHomeworkRecipients,mountHomeworkCompose}=await import('/platform/sa06-agenda-bundle.mjs');
  const hostile='<img src=x onerror=alert(1)>',d={students:[{membershipId:'a',studentName:hostile,programId:'p'},{membershipId:'b',studentName:'Без программы'}],nativeTasks:[{id:'t',programId:'p',title:hostile,prompt:'2+2'},{id:'foreign',programId:'q',title:'Другой'}]};
  const draft={kind:'student',query:'',recipientId:'a',mode:'new',title:hostile,tasks:[{prompt:hostile,links:['https://example.org/a']}],deadlineHours:48,taskId:'t',catalogItemId:'',error:'',busy:false};
  const root=document.createElement('div'),form=document.createElement('form');document.body.append(root,form);
  let clicked=0,submitted=0;root.addEventListener('click',e=>{if(e.target.closest('[data-hw-recipient]'))clicked++;});form.addEventListener('submit',e=>{e.preventDefault();submitted++;});
  const stop=mountHomeworkRecipients(root,homeworkRecipientModel(d,draft));root.querySelector('[data-hw-recipient="a"]').click();
  const recipients=[root.querySelectorAll('button').length,root.querySelector('[data-hw-recipient="b"]').disabled,root.querySelectorAll('img').length];stop();
  const unmount=mountHomeworkCompose(form,homeworkComposeModel(d,draft));
  const values=[form.querySelector('[data-hw-field="title"]').value,form.querySelector('[data-hw-prompt]').value,form.querySelector('[data-hw-field="deadlineHours"]').value];
  form.requestSubmit();const unsafe=form.querySelectorAll('img,script').length;unmount();
  const retry=mountHomeworkCompose(form,homeworkComposeModel(d,{...draft,retryLocked:true,error:'Повторите'}));const locks=[form.querySelector('fieldset').disabled,form.querySelector('[data-hw-field="deadlineHours"]').closest('fieldset').disabled,form.querySelector('[type="submit"]').disabled,form.querySelector('[type="submit"]').textContent];retry();
  const template=mountHomeworkCompose(form,homeworkComposeModel(d,{...draft,mode:'template'}));const options=[...form.querySelector('[data-hw-field="taskId"]').options].map(x=>x.value),prompt=form.querySelector('.hw-prompt').textContent;template();
  return {recipients,clicked,submitted,values,unsafe,locks,options,prompt,cleared:!form.childElementCount&&!form.hasAttribute('data-sa06-homework-compose')};
 });
 assert.deepEqual(result,{recipients:[2,true,0],clicked:1,submitted:1,values:['<img src=x onerror=alert(1)>','<img src=x onerror=alert(1)>','48'],unsafe:0,locks:[true,true,false,'Повторить отправку'],options:['','t'],prompt:'2+2',cleared:true});
 console.log('PASS homework compose native submit, escaped text, program scope, retry lock and disposal');
}finally{await browser.close();}
