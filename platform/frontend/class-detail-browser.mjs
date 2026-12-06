import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage();
 await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {mountDetailTabs,mountGroupRoster,mountNearest}=await import('/platform/sa06-agenda-bundle.mjs');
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
  return {tabs,active,tabsCleared,group,rosterCleared,readonlyActions,actions,cleared:!root.childElementCount&&!root.hasAttribute('data-sa06-nearest')};
 });
 assert.deepEqual(result,{tabs:2,active:'summary',tabsCleared:true,group:{members:2,approve:1,unsafe:0,first:'<img src=x onerror=alert(1)>'},rosterCleared:true,readonlyActions:0,actions:5,cleared:true});
 console.log('PASS class tab actions, roster approval visibility, text escaping and disposal');
}finally{await browser.close();}
