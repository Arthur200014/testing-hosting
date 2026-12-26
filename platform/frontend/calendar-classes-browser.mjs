import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {mountClasses,mountMonth}=await import('/platform/sa06-agenda-bundle.mjs');
  const root=document.createElement('div');document.body.append(root);
  const hostile='<img src=x onerror=alert(1)>';
  const dispose=mountClasses(root,[{id:'one',group:false,title:hostile,initial:'A',student:'Иван · Математика',label:'Индивидуальное',next:'Не запланировано',scheduled:false,board:true},{id:'two',group:true,title:'Группа',initial:'Г',student:'2 ученика',label:'Групповое',next:'12:00',scheduled:true,board:false}]);
  let actions=0;root.addEventListener('click',e=>{if(e.target.closest('[data-open-class],[data-calendar-select-day]'))actions++});
  root.querySelector('[data-open-class="one"]').click();
  const classes={count:root.querySelectorAll('.work-class-card').length,boards:root.querySelectorAll('[data-open-class-board]').length,unsafe:root.querySelectorAll('img,script').length,text:root.querySelector('h2').textContent,label:root.querySelector('.work-class-next small').textContent};
  dispose();const classCleared=!root.childElementCount&&!root.hasAttribute('data-sa06-classes');
  const days=Array.from({length:42},(_,i)=>({date:'2030-06-'+String(i+1).padStart(2,'0'),day:i+1,label:'день '+i,classes:'',today:i===1,selected:i===2,count:i===2?3:0,previews:i===2?[{id:'lesson',kind:'lesson',time:'10:00',title:hostile},{id:'rule',kind:'rule',time:'12:00',title:'Слот'}]:[]}));
  const unmount=mountMonth(root,{days,weekdays:['Пн','Вт','Ср','Чт','Пт','Сб','Вс']});
  root.querySelector('[aria-pressed="true"]').click();
  const month={days:root.querySelectorAll('td').length,saved:root.querySelectorAll('.is-saved').length,rules:root.querySelectorAll('.is-rule').length,more:root.querySelector('.calendar-more').textContent,unsafe:root.querySelectorAll('img,script').length,current:root.querySelectorAll('[aria-current="date"]').length};
  unmount();return {classes,classCleared,month,actions,cleared:!root.childElementCount&&!root.hasAttribute('data-sa06-month')};
 });
 assert.deepEqual(result.classes,{count:2,boards:1,unsafe:0,text:'<img src=x onerror=alert(1)>',label:'Следующее занятие'});
 assert.deepEqual(result.month,{days:42,saved:1,rules:1,more:'ещё 1',unsafe:0,current:1});
 assert.equal(result.actions,2);assert.equal(result.classCleared,true);assert.equal(result.cleared,true);
 console.log('PASS class actions, month grid saved/rule/more, escaped text and disposal');
}finally{await browser.close();}
