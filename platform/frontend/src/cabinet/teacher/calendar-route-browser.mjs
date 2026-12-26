import {scheduleDateValue} from '../../../schedule-field-browser-helpers.mjs';
import {chooseSelect,selectValue} from "../../../select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const cwd=dirname(fileURLToPath(import.meta.url));
const bundled=await build({stdin:{resolveDir:cwd,loader:'tsx',contents:`
import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';
import {TeacherCalendarDay} from './calendar-route';
import '../../appearance/tokens.css';
import {performTeacherMutation} from '../../../../teacher-mutation.mjs';
window.actions=[];window.sends=[];window.refreshes=0;
const state={pending:{}};let fails=true;
const model={day:'2030-06-02',status:'ready',restricted:false,
students:[{membershipId:'a',studentName:'Анна',programId:'p1',programName:'ЕГЭ'}],
classes:[{id:'one',kind:'individual',studentMembershipId:'a',title:'Класс Анны',isArchived:false,durationMinutes:90}],
lessons:[{id:'saved',lessonAt:'2030-06-02T06:00:00Z',title:'Не показывать',participants:[{membershipId:'a',durationMinutes:60}],individualClassId:'one'},{id:'overlap',lessonAt:'2030-06-02T06:15:00Z',title:'Не показывать',participants:[{membershipId:'a',durationMinutes:60}],individualClassId:'one'}],rules:[],nativeTasks:[]};
const save=command=>performTeacherMutation(state,command.kind,()=>command.candidate,async payload=>{window.sends.push({path:command.path,payload});if(fails){fails=false;throw Error('network');}return {id:'created'};},()=> 'test-idempotency-key');
function App(){const [status,setStatus]=useState('loading'),[tick,setTick]=useState(0);window.setCalendarStatus=setStatus;window.touchModel=()=>setTick(v=>v+1);useEffect(()=>setStatus('ready'),[]);return <TeacherCalendarDay model={{...model,status,tick}} onAction={a=>window.actions.push(a)} save={save} refresh={async()=>{window.refreshes++;}}/>;}
createRoot(document.getElementById('root')).render(<App/>);
`},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent'});
const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text;
const css=bundled.outputFiles.find(f=>f.path.endsWith('.css')).text;
const server=createServer((req,res)=>{
 if(req.url==='/route.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
 else if(req.url==='/route.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
 else {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/route.css"><div id="root" data-tas-appearance data-theme-id="mirror" data-finish="glass"></div><script src="/route.js"></script></html>');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
 const page=await browser.newPage({timezoneId:'Europe/Moscow',viewport:{width:1440,height:900}});
 const errs=[],dialogs=[];page.on('pageerror',e=>errs.push(String(e)));page.on('dialog',d=>{dialogs.push(d.type());void d.dismiss();});
 await page.clock.setFixedTime(new Date('2030-06-02T09:30:00+03:00'));
 await page.goto('http://127.0.0.1:'+server.address().port);
 const scroll=page.locator('.tas-day-scroll');await scroll.waitFor();
 assert.equal(await scroll.evaluate(el=>el.scrollTop),896,'V3 112px hour: first ready load starts an hour before the first lesson');
 const mini=page.getByRole('region',{name:'Дни мини-календаря'});
 assert.equal(await mini.locator('[data-calendar-mini-day]').count(),42);
 const day=mini.locator('[data-calendar-mini-day="2030-06-02"]');
 assert.equal(await day.getAttribute('aria-pressed'),'true');assert.equal(await day.locator('b').textContent(),'2');
 assert.match(await page.locator('[data-calendar-occurrence=saved]').innerText(),/Класс Анны/);
 assert.match(await page.locator('[data-calendar-occurrence=saved]').innerText(),/Анна/);
 const sideLayout=await page.locator('.tas-day-layout').evaluate(el=>{const a=el.querySelector('.tas-day-surface').getBoundingClientRect(),b=el.querySelector('.tas-day-side').getBoundingClientRect();return {ratio:a.width/b.width,side:b.left>=a.right,aligned:Math.abs(a.top-b.top)<2};});
 assert.ok(sideLayout.side&&sideLayout.aligned&&sideLayout.ratio>1.8&&sideLayout.ratio<2.6,'approved side by side calendar and mini: '+JSON.stringify(sideLayout));
 await page.getByRole('button',{name:'Следующий месяц мини-календаря'}).click();assert.deepEqual(await page.evaluate(()=>window.actions.pop()),{kind:'mini-date',day:'2030-07-02'});
 await mini.locator('[data-calendar-mini-day="2030-06-03"]').click();assert.deepEqual(await page.evaluate(()=>window.actions.pop()),{kind:'day',day:'2030-06-03'});
 await scroll.evaluate(el=>el.scrollTop=800);await page.waitForTimeout(100);
 await page.evaluate(()=>window.touchModel());await page.waitForTimeout(100);
 assert.equal(await scroll.evaluate(el=>el.scrollTop),800,'Manual position survives model refresh');
 await page.evaluate(()=>window.setCalendarStatus('loading'));await scroll.waitFor({state:'detached'});
 await page.evaluate(()=>window.setCalendarStatus('ready'));await scroll.waitFor();
 assert.equal(await scroll.evaluate(el=>el.scrollTop),800,'Manual position survives same-day loading transition');
 assert.equal(await page.locator('.tas-day-axis .tas-day-now-label').textContent(),'09:30','current-time label belongs to the hour scale');
 assert.equal(await page.locator('.tas-day-grid .tas-day-now').evaluate(line=>{
  const event=line.parentElement.querySelector('[data-calendar-occurrence=saved]'),y=line.getBoundingClientRect().top,box=event.getBoundingClientRect();
  return y>box.top&&y<box.bottom&&Number(getComputedStyle(line).zIndex)<Number(getComputedStyle(event).zIndex);
 }),true,'current-time line must be behind the overlapping lesson');
 await page.locator('[data-calendar-occurrence=saved]').click();
 assert.deepEqual(await page.evaluate(()=>window.actions),[{kind:'lesson',id:'saved'}]);
 assert.equal(await page.getByText('Не показывать',{exact:true}).count(),0);
 const savedEvent=page.locator('[data-calendar-occurrence=saved]');assert.equal(await savedEvent.getByText('Занятие сохранено',{exact:true}).count(),0);assert.match(await savedEvent.getAttribute('aria-label'),/Занятие сохранено/);
 assert.equal(await page.locator('[data-slot-minute="540"]').isDisabled(),true);
 assert.equal(await page.locator('[data-slot-minute="600"]').isDisabled(),true);
 await page.locator('[data-slot-minute="525"]').focus();await page.keyboard.press('ArrowDown');
 assert.equal(await page.locator('.tas-day-slot[tabindex="0"]').getAttribute('data-slot-minute'),'615','keyboard skips occupied quarter intervals');
 await page.keyboard.press('ArrowUp');assert.equal(await page.locator('.tas-day-slot[tabindex="0"]').getAttribute('data-slot-minute'),'525');
 await page.locator('[data-slot-minute="75"]').click();
 const dialog=page.getByRole('dialog',{name:'Добавить занятие'});
 await dialog.waitFor();
 assert.equal(await dialog.getByLabel('Начало',{exact:true}).inputValue(),'01:15');
 assert.doesNotMatch(await dialog.innerText(),/МСК|по Москве/);assert.equal(await dialog.getByRole('switch',{name:'Повторять еженедельно'}).isChecked(),true);
 assert.equal(await scheduleDateValue(dialog,'Дата'),'2030-06-02');assert.equal(await dialog.getByLabel('Окончание',{exact:true}).inputValue(),'02:15');
 assert.equal(await dialog.evaluate(el=>el.querySelector('footer').getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom),true);
 await dialog.getByRole('button',{name:'Разовое занятие',exact:true}).click();await dialog.getByLabel('Название').fill('Отмена');
 await dialog.getByRole('button',{name:'Отменить'}).click();
 await dialog.waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>window.sends.length),0);
 const quarter=page.locator('[data-slot-minute="60"]');
 await quarter.focus();await page.keyboard.press('ArrowDown');
 assert.equal(await page.locator('.tas-day-slot[tabindex="0"]').getAttribute('data-slot-minute'),'75');
 assert.equal(await page.locator('.tas-day-slot[tabindex="0"]').count(),1);
 await page.keyboard.press('Enter');await dialog.waitFor();
 assert.equal(await dialog.getByLabel('Начало',{exact:true}).inputValue(),'01:15');
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
 assert.equal(await page.locator('[data-slot-minute="75"]').evaluate(el=>el===document.activeElement),true);
 await page.locator('[data-slot-minute="945"]').click();
 await dialog.waitFor();
 assert.equal(await dialog.getByLabel('Начало',{exact:true}).inputValue(),'15:45');
 await dialog.getByRole('button',{name:'Занятие класса',exact:true}).click();
 await chooseSelect(dialog.getByRole('combobox'), 'individual:one');
 const repeat=dialog.getByRole('switch',{name:'Повторять еженедельно'});assert.equal(await repeat.isChecked(),true);assert.ok(await scheduleDateValue(dialog,'Повторять до (включительно)'));await repeat.uncheck();
 assert.equal(await dialog.getByLabel('Окончание',{exact:true}).inputValue(),'17:15');
 await dialog.getByRole('button',{name:'Запланировать'}).click();
 await dialog.getByRole('alert').waitFor();
 assert.ok(await dialog.getByLabel('Название').isDisabled());
 await dialog.getByRole('button',{name:'Повторить сохранение'}).click();
 await dialog.waitFor({state:'hidden'});
 const {sends,refreshes}=await page.evaluate(()=>({sends:window.sends,refreshes:window.refreshes}));
 assert.equal(sends.length,2);assert.deepEqual(sends[0],sends[1]);assert.equal(refreshes,1);
 assert.equal(sends[0].payload.requestId,'test-idempotency-key');
 assert.equal(sends[0].payload.individualClassId,'one');
 assert.equal(sends[0].payload.lessonAt,'2030-06-02T12:45:00.000Z');
 await page.setViewportSize({width:320,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 for(const width of [320,390,768]){
  const touch=await browser.newPage({timezoneId:'Europe/Moscow',viewport:{width,height:844},hasTouch:true,isMobile:true});
  await touch.goto('http://127.0.0.1:'+server.address().port);
  const surface=touch.locator('.tas-day-scroll');await surface.waitFor();
  const geometry=await surface.evaluate(el=>{
   const grid=el.querySelector('.tas-day-grid'),slots=[...grid.querySelectorAll('.tas-day-slot')],event=grid.querySelector('[data-calendar-occurrence=saved]');
   const slot=slots[36].getBoundingClientRect(),end=slots[39].getBoundingClientRect(),box=event.getBoundingClientRect(),other=grid.querySelector('[data-calendar-occurrence=overlap]').getBoundingClientRect();
   return {slots:slots.length,height:slots[0].getBoundingClientRect().height,alignment:Math.abs(slot.top-box.top),endAlignment:Math.abs(end.bottom-box.bottom),otherAlignment:Math.abs(slots[37].getBoundingClientRect().top-other.top),sideBySide:box.right<=other.left||other.right<=box.left,overflow:document.documentElement.scrollWidth>innerWidth};
  });
  assert.equal(geometry.slots,96);assert.ok(geometry.height>=43.9,'Quarter target too small: '+JSON.stringify(geometry));
  assert.ok(geometry.alignment<=1&&geometry.endAlignment<=1,'Lesson must stay proportional to the quarter grid: '+JSON.stringify(geometry));
  assert.ok(geometry.otherAlignment<=1&&geometry.sideBySide,'Overlap lanes must remain aligned and separate: '+JSON.stringify(geometry));
  assert.equal(geometry.overflow,false);
  await touch.locator('[data-slot-minute="75"]').tap();
  const planner=touch.getByRole('dialog',{name:'Добавить занятие'});
  assert.equal(await planner.getByLabel('Начало',{exact:true}).inputValue(),'01:15');
  assert.doesNotMatch(await planner.innerText(),/МСК|по Москве/);assert.equal(await planner.getByRole('switch',{name:'Повторять еженедельно'}).isChecked(),true);assert.equal(await planner.getByLabel('Окончание',{exact:true}).inputValue(),'02:15');
  await planner.locator('.tas-day-form-scroll').evaluate(el=>el.scrollTop=el.scrollHeight);
  assert.ok(await planner.evaluate(el=>el.querySelector('footer').getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom));
  assert.equal(await planner.getByLabel('Описание').count(),0,'weekly editor removes irrelevant one-off note');await planner.getByRole('switch',{name:'Повторять еженедельно'}).uncheck();assert.ok(await planner.getByLabel('Описание').isVisible());
  await planner.getByRole('button',{name:'Отменить'}).tap();await planner.waitFor({state:'hidden'});
  assert.equal(await touch.evaluate(()=>window.sends.length),0);await touch.close();
 }
 assert.deepEqual(dialogs,[]);assert.deepEqual(errs,[]);
 console.log('PASS: initial ready-load scroll and manual position preservation, visible planner footer, local 24h readout, weekly default and explicit single switch, continuous 15-min calendar click 01:15/15:45, existing lesson delegate, cancel without mutation, real mini-calendar counts and navigation, occupied keyboard skip, actual existing performTeacherMutation request-ID retry, authoritative refresh once, 320px layout, 320/390/768 synthetic touch: 44px quarters, precise event alignment and 01:15 tap.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
