import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
const {chromium}=createRequire(import.meta.url)('playwright');
const cwd=dirname(fileURLToPath(import.meta.url));
const bundled=await build({stdin:{resolveDir:cwd,loader:'tsx',contents:`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {TeacherCalendarPeriod} from './calendar-period-route';
import {TeacherCalendarDay} from './calendar-route';
import '../../appearance/tokens.css';
window.actions=[];window.sends=[];
const student={membershipId:'a',studentName:'Анна',programId:'p1',programName:'ЕГЭ'};
const lesson=(id,date,durationMinutes=60)=>({id,lessonAt:date,title:'Не показывать',participants:[{membershipId:'a',durationMinutes}],individualClassId:'one'});
const baseline={status:'ready',restricted:false,students:[student],classes:[{id:'one',kind:'individual',studentMembershipId:'a',title:'Класс Анны',isArchived:false,durationMinutes:60}],lessons:[lesson('saved','2030-06-02T06:00:00Z'),lesson('same','2030-06-02T06:15:00Z'),lesson('third','2030-06-02T07:15:00Z'),lesson('short','2030-05-29T06:00:00Z',30)],rules:[],nativeTasks:[]};
function App(){const [day,setDay]=useState('2030-06-02'),[mode,setMode]=useState('week'),[miniDay,setMiniDay]=useState('2030-06-02');
window.fixtureSetDay=setDay;
const onAction=a=>{window.actions.push(a);if(a.kind==='day')setDay(a.day);if(a.kind==='mode'){setMode(a.mode);setDay(a.day);}if(a.kind==='mini-date')setMiniDay(a.day);};
const common={model:{...baseline,day},onAction,save:async c=>window.sends.push(c),refresh:async()=>{}};
return mode==='day'?<TeacherCalendarDay {...common} today="2030-06-02" miniDay={miniDay} miniStatus="ready"/>:<TeacherCalendarPeriod {...common} mode={mode} today="2030-06-02" miniDay={miniDay} miniStatus="ready"/>;}
createRoot(document.getElementById('root')).render(<App/>);
`},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent'});
const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text;
const css=bundled.outputFiles.find(f=>f.path.endsWith('.css')).text;
const server=createServer((req,res)=>{
 if(req.url==='/route.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
 else if(req.url==='/route.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
 else {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/route.css"><style>@media(min-width:1200px){#root{width:calc(100vw - 296px);margin-inline-start:264px}}</style><div id="root" data-tas-appearance data-theme-id="mirror" data-finish="glass"></div><script src="/route.js"></script></html>');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
 const page=await browser.newPage({viewport:{width:1440,height:900}});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.clock.setFixedTime(new Date('2030-06-02T09:30:00+03:00'));
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.locator('[data-period-event=saved]').click();
 assert.deepEqual(await page.evaluate(()=>window.actions[0]),{kind:'lesson',id:'saved'});
 assert.equal(await page.getByText('Не показывать',{exact:true}).count(),0);
 assert.match(await page.locator('[data-period-event=saved]').innerText(),/Класс Анны/);
 assert.match(await page.locator('[data-period-event=saved]').innerText(),/Анна/);
 assert.equal(await page.locator('[data-calendar-mini-day="2030-06-02"] b').textContent(),'3');
 assert.equal(await page.locator('[data-week-day="2030-06-02"] .tas-period-now').evaluate(line=>{const e=line.parentElement.querySelector('[data-period-event=saved]');return Number(getComputedStyle(line).zIndex)<Number(getComputedStyle(e).zIndex);}),true,'weekly time line is behind lesson');
 const left=await page.locator('[data-period-event=saved]').evaluate(el=>el.getBoundingClientRect().left);
 const right=await page.locator('[data-period-event=same]').evaluate(el=>el.getBoundingClientRect().left);
 assert.notEqual(left,right);
 // Monday column starts 2030-05-27. Focus an unoccupied cell, move 30 minutes and enter.
 await page.locator('[data-period-cell="18"]').focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
 const dialog=page.getByRole('dialog',{name:'Добавить занятие'});
 await dialog.waitFor();
 assert.equal(await dialog.getByLabel('Дата',{exact:true}).inputValue(),'2030-05-27');
 assert.equal(await dialog.getByLabel('Начало',{exact:true}).inputValue(),'09:30');
 await dialog.getByRole('button',{name:'Отменить'}).click();await dialog.waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>window.sends.length),0);
 await page.getByRole('button',{name:'Следующий месяц мини-календаря'}).click();
 assert.equal((await page.evaluate(()=>window.actions.at(-1))).kind,'mini-date');
 await page.getByRole('button',{name:'Месяц',exact:true}).click();
 await page.locator('[data-tas-react-calendar-period=month]').waitFor();
 assert.equal(await page.locator('[data-month-day]').count(),42);
 const selected=page.locator('[data-month-day="2030-06-02"]');
 assert.equal(await selected.locator('.tas-period-month-add').evaluate(e=>getComputedStyle(e).opacity),'1');
 const other=page.locator('[data-month-day="2030-06-03"] .tas-period-month-add');
 assert.equal(await other.evaluate(e=>getComputedStyle(e).opacity),'0');
 await selected.locator('.tas-period-month-add').click();await dialog.waitFor();
 assert.equal(await dialog.getByLabel('Дата',{exact:true}).inputValue(),'2030-06-02');
 await dialog.getByRole('button',{name:'Отменить'}).click();await dialog.waitFor({state:'hidden'});
 await page.locator('[data-month-day="2030-06-02"]').getByRole('button',{name:'Ещё 1'}).click();
 assert.deepEqual(await page.evaluate(()=>window.actions.at(-1)),{kind:'mode',mode:'day',day:'2030-06-02'});
 await page.getByRole('button',{name:'Месяц',exact:true}).click();
 await page.getByRole('button',{name:'Следующий период'}).click();
 assert.deepEqual(await page.evaluate(()=>window.actions.at(-1)),{kind:'day',day:'2030-07-02'});
 // The live cabinet consumes roughly 296px for its navigation and page gutters.
 // Reproduce the actual day → focused 01:15 → cancel → week transition at the
 // affected 1363px viewport as well as the wider 1440px viewport.
 for(const width of [1363,1440]){
  await page.setViewportSize({width,height:936});
  await page.getByRole('button',{name:'День',exact:true}).click();
  const slot=page.locator('[data-slot-minute="75"]');await slot.focus();await slot.click();
  await dialog.waitFor();
  assert.equal(await dialog.getByLabel('Начало',{exact:true}).inputValue(),'01:15');
  await dialog.getByRole('button',{name:'Отменить'}).click();await dialog.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Неделя',exact:true}).click();
  const week=page.locator('.tas-period-week-scroll');await week.waitFor();
  const dimensions=await week.evaluate(el=>{
   const box=el.getBoundingClientRect(),axis=el.querySelector('.tas-period-week-head>span').getBoundingClientRect();
   const headers=[...el.querySelectorAll('.tas-period-week-head>div')].map(e=>e.getBoundingClientRect());
   return {scrollLeft:el.scrollLeft,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,axisRight:axis.right,left:headers[0].left,right:headers.at(-1).right,viewportRight:box.left+el.clientWidth,count:headers.length};
  });
  assert.equal(dimensions.count,7);
  assert.equal(dimensions.scrollLeft,0,'Desktop week must not scroll horizontally: '+JSON.stringify(dimensions));
  assert.ok(dimensions.scrollWidth<=dimensions.clientWidth+1,'Every weekday must fit: '+JSON.stringify(dimensions));
  assert.ok(dimensions.left>=dimensions.axisRight-1,'Monday must not hide behind sticky hours: '+JSON.stringify(dimensions));
  assert.ok(dimensions.right<=dimensions.viewportRight+1,'Sunday must not clip: '+JSON.stringify(dimensions));
  const side=await week.evaluate(el=>{const panel=el.closest('[aria-label=Неделя]').getBoundingClientRect(),mini=document.querySelector('[aria-label="Быстрый выбор даты"]').getBoundingClientRect();return {right:mini.left>=panel.right,lower:mini.top>=panel.bottom,align:Math.abs(mini.top-panel.top)<20};});
  assert.ok(width===1440?side.right&&side.align:side.lower,'V3 mini-calendar fits beside 1440 week and stacks at 1363: '+JSON.stringify(side));
  assert.equal(await page.evaluate(()=>window.sends.length),0);
 }
 for(const width of [320,390,768]){
  const phone=await browser.newPage({viewport:{width,height:844},hasTouch:true,isMobile:true});
  await phone.goto('http://127.0.0.1:'+server.address().port);
  const week=phone.locator('.tas-period-week-scroll');await week.waitFor();
  const visibleDay=day=>week.evaluate((el,day)=>{
   const bounds=el.getBoundingClientRect(),axis=el.querySelector('.tas-period-axis').getBoundingClientRect(),col=el.querySelector('[data-week-day="'+day+'"]').getBoundingClientRect();
   return col.left>=axis.right-1&&col.right<=bounds.left+el.clientWidth+1;
  },day);
  assert.ok(await visibleDay('2030-06-02'),'Fresh load must show selected/current Sunday: '+width);
  const nav=phone.getByRole('group',{name:'Прокрутить неделю к дню'});
  await nav.getByRole('button',{name:'Показать среда, 29 мая'}).tap();
  assert.ok(await visibleDay('2030-05-29'),'Quick jump must fully show Wednesday: '+width);
  const short=phone.locator('[data-period-event=short]');
  const event=await short.evaluate(el=>({height:el.getBoundingClientRect().height,clip:[...el.children].some(child=>child.getBoundingClientRect().bottom>el.getBoundingClientRect().bottom)}));
  assert.ok(event.height>=46.9&&!event.clip,'30-minute event text should fit: '+JSON.stringify(event));
  await week.evaluate(el=>el.scrollLeft=0);assert.ok(await visibleDay('2030-05-27'));
  await week.evaluate(el=>el.scrollLeft=el.scrollWidth);assert.ok(await visibleDay('2030-06-02'));
  await phone.getByRole('button',{name:'среда, 29 мая',exact:true}).tap();
  assert.ok(await visibleDay('2030-05-29'),'Changing selected day within same week must reposition: '+width);
  assert.ok(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Week cannot overflow page');
  await phone.getByRole('button',{name:'Месяц',exact:true}).tap();
  const month=phone.locator('.tas-period-month-scroll');
  const visibleMonthDay=day=>month.evaluate((el,day)=>{
   const bounds=el.getBoundingClientRect(),cell=el.querySelector('[data-month-day="'+day+'"]').getBoundingClientRect(),head=el.querySelector('.tas-period-weekday').getBoundingClientRect();
   return cell.left>=bounds.left-1&&cell.right<=bounds.left+el.clientWidth+1&&cell.top>=head.bottom-1&&cell.bottom<=bounds.top+el.clientHeight+1;
  },day);
  assert.ok(await visibleMonthDay('2030-05-29'),'Month opens to selected weekday on narrow screens: '+width);
  await phone.evaluate(()=>window.fixtureSetDay('2030-06-28'));
  await month.locator('[data-month-day="2030-06-28"].is-selected').waitFor();
  assert.ok(await visibleMonthDay('2030-06-28'),'Month scrolls to the selected late-month row: '+width);
  await phone.getByRole('button',{name:'Сегодня',exact:true}).tap();
  assert.ok(await visibleMonthDay('2030-06-02'),'Today reveals its own day in month, without opening Day mode: '+width);
  assert.equal(await month.locator('[data-month-day="2030-06-02"] button[aria-current=date]').getAttribute('aria-pressed'),'true');
  await month.evaluate(el=>{el.scrollLeft=0;el.scrollTop=0;});
  await phone.getByRole('button',{name:'Сегодня',exact:true}).tap();
  assert.ok(await visibleMonthDay('2030-06-02'),'Today restores a manually scrolled selected date: '+width);
  await phone.close();
 }
 await page.setViewportSize({width:320,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);
 console.log('PASS: Week overlap lanes, lesson delegate, keyboard 30-min planner prefill and cancel zero writes, independent mini month, Month 42 days & more opens exact Day, period shift, 1363/1440 full-week fit, 320/390/768px mobile Week and Month track selected/today, month-end rows and Today after manual scroll, 30-min text geometry and page containment.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
