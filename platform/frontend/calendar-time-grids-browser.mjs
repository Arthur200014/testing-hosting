import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch();
try{
 const page=await browser.newPage({timezoneId:'Europe/Moscow'});
 await page.goto('http://127.0.0.1:8766/platform/');
 const result=await page.evaluate(async()=>{
  const {mountDay,mountWeek}=await import('/platform/sa06-agenda-bundle.mjs');
  const {calendarEntries,calendarWeekLayout,calendarTime,calendarWeekDays}=await import('/platform/teacher-calendar.mjs');
  const day='2030-06-03',hostile='<img src=x onerror=alert(1)>',lessons=[{id:'overnight',lessonAt:'2030-06-02T23:30:00+03:00',title:hostile,participants:[{durationMinutes:90}]},{id:'overlap',lessonAt:'2030-06-03T00:15:00+03:00',title:'Пересечение',participants:[{durationMinutes:45}]}];
  const rule={id:'rule',isActive:true,classId:'group',classKind:'group',daysMask:1,startMinute:540,durationMinutes:60,timeZoneId:'Europe/Moscow'},classes=[{id:'group',kind:'group',title:'Группа',persistent:true}];
  const entries=calendarEntries(day,lessons,[rule],classes);
  const project=e=>({id:e.id,kind:e.kind,start:e.start,title:e.lesson?.title||e.item?.title,time:calendarTime(e.start)+'–'+calendarTime(e.end),weekTime:calendarTime(e.start)+' – '+calendarTime(e.end),detail:'Тест'});
  const root=document.createElement('div');document.body.append(root);
  let actions=0;root.addEventListener('click',e=>{if(e.target.closest('[data-edit-lesson],[data-plan-rule],[data-calendar-slot]'))actions++});
  const stop=mountDay(root,{day,label:'Пн',allHours:true,firstHour:0,empty:false,hours:Array.from({length:24},(_,hour)=>({hour,entries:entries.filter(e=>Number(calendarTime(e.visibleStart).slice(0,2))===hour).map(project)}))});
  root.querySelector('[data-edit-lesson="overnight"]').click();root.querySelector('[data-plan-rule="rule"]').click();
  const d={hours:root.querySelectorAll('.calendar-hour').length,slots:root.querySelectorAll('[data-calendar-slot]').length,events:root.querySelectorAll('.calendar-event').length,unsafe:root.querySelectorAll('img,script').length};
  stop();const dayCleared=!root.childElementCount&&!root.hasAttribute('data-sa06-day');
  const days=calendarWeekDays(day).map((date,i)=>({date,label:date,day:Number(date.slice(8)),weekday:['пн','вт','ср','чт','пт','сб','вс'][i],today:i===0,selected:i===0,entries:calendarWeekLayout(date,calendarEntries(date,lessons,[rule],classes)).map(e=>({...project(e),hour:e.hour,offset:e.offset,hours:e.hours,lane:e.lane,lanes:e.lanes}))}));
  const unmount=mountWeek(root,{days});
  const first=root.querySelector('[data-calendar-lesson="overnight"]'),second=root.querySelector('[data-calendar-lesson="overlap"]');
  root.querySelector('[data-calendar-slot]').click();
  const w={zone:root.querySelector('.calendar-zone-label').textContent,cells:root.querySelectorAll('[data-calendar-cell]').length,slots:root.querySelectorAll('[data-calendar-slot]').length,firstHour:first.closest('tr').dataset.calendarHour,firstDuration:first.style.getPropertyValue('--slot-hours'),lanes:[first.style.getPropertyValue('--lane'),second.style.getPropertyValue('--lane')],unsafe:root.querySelectorAll('img,script').length};
  unmount();return {d,w,actions,dayCleared,weekCleared:!root.childElementCount&&!root.hasAttribute('data-sa06-week')};
 });
 assert.deepEqual(result.d,{hours:24,slots:48,events:3,unsafe:0});
 assert.deepEqual(result.w,{zone:'Время',cells:168,slots:336,firstHour:'0',firstDuration:'1',lanes:['0','1'],unsafe:0});
 assert.equal(result.actions,3);assert.equal(result.dayCleared,true);assert.equal(result.weekCleared,true);
 console.log('PASS day/week grid slots, overnight clipping, overlap lanes, rule actions, escaping and unmount');
}finally{await browser.close();}
