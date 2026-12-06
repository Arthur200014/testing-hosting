import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();
 await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {mountDetailTabs,mountGroupRoster,mountNearest,mountRules,mountClassLessons,mountLessonHero,mountLessonParticipants}=await import('/platform/sa06-agenda-bundle.mjs');
  const root=document.createElement('div');document.body.append(root);
  let actions=0;root.addEventListener('click',e=>{if(e.target.closest('[data-class-detail-tab],[data-open-student],[data-approve-group],[data-edit-group],[data-schedule-class]'))actions++});
  const t=mountDetailTabs(root,[{id:'summary',label:'Сводка',active:true,current:'page'},{id:'schedule',label:'Расписание',active:false,current:'false'}]);
  root.querySelector('[data-class-detail-tab="schedule"]').click();
  const tabs=root.querySelectorAll('button').length,active=root.querySelector('[aria-current="page"]').dataset.classDetailTab;
  t();const tabsCleared=!root.childElementCount&&!root.hasAttribute('data-sa06-detail-tabs');
  const hostile='<img src=x onerror=alert(1)>',members=[{id:'one',initial:'И',color:'#245848',name:hostile,program:'Математика',approved:true},{id:'two',initial:'В',color:'#315779',name:'Вера',program:'Алгебра',approved:false}];
  const roster=mountGroupRoster(root,{groupId:'g',count:2,capacity:4,editable:true,members});
  root.querySelector('[data-open-student="one"]').click();root.querySelector('[data-approve-group="two"]').click();root.querySelector('[data-edit-group="g"]').click();
  const group={members:root.querySelectorAll('.group-roster-member').length,approve:root.querySelectorAll('[data-approve-group]').length,unsafe:root.querySelectorAll('img,script').length,first:root.querySelector('[data-open-student]').textContent};
  roster();const rosterCleared=!root.childElementCount&&!root.hasAttribute('data-sa06-group-roster');
  const readonly=mountGroupRoster(root,{groupId:'g',count:2,capacity:4,editable:false,members});const readonlyActions=root.querySelectorAll('[data-approve-group],[data-edit-group]').length;readonly();
  const nearest=mountNearest(root,{id:'c',title:'Занятие не запланировано',detail:'Откройте календарь',action:'Запланировать'});root.querySelector('[data-schedule-class]').click();nearest();
  const cleared=!root.childElementCount&&!root.hasAttribute('data-sa06-nearest');
  const rules=mountRules(root,{writable:true,rows:[{id:'one',active:true,title:'Пн · 10:00–11:00',detail:'60 мин'},{id:'two',active:false,title:'Вт',detail:'Отключено'}]});
  const ruleActions=[root.querySelectorAll('[data-edit-schedule-rule]').length,root.querySelectorAll('[data-disable-schedule-rule]').length];rules();
  const list=mountClassLessons(root,{empty:'Нет занятий',rows:[{id:'l',title:hostile,detail:'Тема',status:'Завершено'}]});const lessonText=root.querySelector('strong').textContent;const unsafe=root.querySelectorAll('img,script').length;list();
  const empty=mountClassLessons(root,{empty:'Нет занятий',rows:[]});const emptyText=root.textContent;empty();
  const hero=mountLessonHero(root,{date:'Дата · 60 мин',title:hostile,status:'Запланировано'});const heroText=root.querySelector('h1').textContent;hero();
  const participants=mountLessonParticipants(root,{lessonId:'l',completed:false,rows:[{id:'one',name:'Иван',detail:'Присутствовал · 60 мин',reaction:'😊',feedback:hostile}]});const participant={feedback:root.querySelector('[data-student-feedback]').textContent,result:root.querySelector('[data-open-lesson-result]').dataset.lessonId,unsafe:root.querySelectorAll('img,script').length};participants();
  return {tabs,active,tabsCleared,group,rosterCleared,readonlyActions,actions,cleared,ruleActions,lessonText,unsafe,emptyText,heroText,participant,finalCleared:!root.childElementCount&&!root.hasAttribute('data-sa06-lesson-participants')};
 });
 assert.deepEqual(result,{tabs:2,active:'summary',tabsCleared:true,group:{members:2,approve:1,unsafe:0,first:'<img src=x onerror=alert(1)>'},rosterCleared:true,readonlyActions:0,actions:5,cleared:true,ruleActions:[2,1],lessonText:'<img src=x onerror=alert(1)>',unsafe:0,emptyText:'Нет занятий',heroText:'<img src=x onerror=alert(1)>',participant:{feedback:'<img src=x onerror=alert(1)>',result:'l',unsafe:0},finalCleared:true});
 console.log('PASS class tab actions, roster approval visibility, text escaping and disposal');
}finally{await browser.close();}
