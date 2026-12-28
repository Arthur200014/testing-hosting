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
import {TeacherStudentsRoute} from './index';import {performTeacherMutation} from '../../../../../teacher-mutation.mjs';
window.calls=[];window.actions=[];let fail=true;const m={pending:{}};
const student=(membershipId,studentId,studentName,programId)=>({membershipId,studentId,studentName,programId,programName:programId,grade:'11',parentName:'Тестовый родитель',notes:'Тестовая заметка'});
const a=student('a','s1','Анна','ЕГЭ'),a2=student('a2','s1','Анна','ОГЭ'),b=student('b','s2','Борис','ЕГЭ');
const baseline={students:[a,a2,b],classes:[],groups:[],lessons:[{id:'one',title:'Занятие 1',lessonAt:'2030-06-02T10:00:00Z',participants:[{membershipId:'a',attendanceStatus:'Present',durationMinutes:60}]},{id:'unknown',title:'Занятие 2',lessonAt:'2030-06-03T10:00:00Z',participants:[{membershipId:'a2',attendanceStatus:'Unknown',durationMinutes:60}]},{id:'other',title:'Чужое занятие',lessonAt:'2030-06-03T10:00:00Z',participants:[{membershipId:'b',attendanceStatus:'Present',durationMinutes:60}]}],
 'studentHomework:a:tasks:0':{items:[{id:'hw',membershipId:'a',programId:'ЕГЭ',title:'Работа ученика',prompt:'Условие',answer:'Ответ',assignedAt:'2030-06-01',deadlineAt:'2030-06-02',submittedAt:'2030-06-02T09:00:00Z',scorePercent:null},{id:'wrong',membershipId:'b',programId:'ЕГЭ',title:'Чужая работа',scorePercent:100}],total:1,page:0,pageSize:8}};
function App(){const [data,setData]=useState(baseline),[card,setCard]=useState(null),[restricted,setRestricted]=useState(false);
 window.restrict=()=>setRestricted(true);
 const onAction=a=>{window.actions.push(a);if(a.kind==='card')setCard({membershipId:a.membershipId,restricted,tab:a.tab??'attendance',month:'2030-06',classFilter:'',workSource:'native',workPage:0});if(a.kind==='close')setCard(null);if(a.kind==='card-state')setCard(c=>({...c,...a.patch}));};
 const write=c=>performTeacherMutation(m,c.kind,()=>c.body,async payload=>{window.calls.push({path:c.path,payload});if(c.kind.startsWith('studentEdit')&&fail){fail=false;throw Error('network');}
 if(c.kind.startsWith('studentEdit'))setData(d=>({...d,students:d.students.map(s=>s.membershipId==='a'?{...s,studentName:payload.studentName,...payload.profile}:s)}));
 if(c.kind.startsWith('nativeGrade'))setData(d=>({...d,'studentHomework:a:tasks:0':{...d['studentHomework:a:tasks:0'],items:d['studentHomework:a:tasks:0'].items.map(x=>x.id==='hw'?{...x,scorePercent:payload.scorePercent}:x)}}));return {ok:true};},()=> 'synthetic-request-id');
 return <TeacherStudentsRoute data={data} card={card} restricted={restricted} financeRead={false} status="ready" workStatus="ready" feedbackStatus="ready" onAction={onAction} write={write} refresh={async()=>{}}/>;
}
createRoot(document.getElementById('root')).render(<App/>);
`},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent'});
const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text;
const css=bundled.outputFiles.find(f=>f.path.endsWith('.css')).text;
const server=createServer((req,res)=>{
 if(req.url==='/route.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
 else if(req.url==='/route.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
 else {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/route.css"><div id="root"></div><script src="/route.js"></script></html>');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(5000);const errors=[],dialogs=[];page.on('pageerror',e=>{errors.push(String(e));console.error(e.stack)});page.on('dialog',d=>{dialogs.push(d.type());void d.dismiss();});
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.getByLabel('Поиск учеников и групп').fill('Анна');
 await page.getByRole('button',{name:'Открыть карточку'}).first().click();
 await page.getByText('100% среди занятий',{exact:false}).waitFor();assert.equal(await page.getByText('Чужое занятие',{exact:true}).count(),0);
 const month=page.getByRole('button',{name:'Месяц',exact:true});assert.match(await month.innerText(),/июнь 2030/i);
 await month.click();let picker=page.getByRole('dialog',{name:'Месяц: выбрать месяц',exact:true});await picker.locator('[data-schedule-day="2030-07-01"]').click();
 await page.getByText('За выбранный период занятий нет.',{exact:true}).waitFor();assert.equal((await page.evaluate(()=>window.actions.at(-1))).patch.month,'2030-07');
 await month.click();await picker.locator('[data-schedule-day="2030-06-01"]').click();await page.getByText('100% среди занятий',{exact:false}).waitFor();

 const archived=page.getByRole('dialog',{name:'Архивировать обучение?',exact:true});
 await page.getByRole('button',{name:'В архив',exact:true}).click();await archived.waitFor();
 assert(await archived.getByRole('button',{name:'Отмена',exact:true}).evaluate(el=>el===document.activeElement));
 await archived.getByRole('button',{name:'Отмена',exact:true}).click();await archived.waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>window.actions.filter(a=>a.kind==='archive').length),0);
 await page.getByRole('button',{name:'Редактировать профиль'}).click();
 const modal=page.getByRole('dialog',{name:'Редактирование ученика'});
 await modal.getByLabel('Имя ученика').fill('Отмена');
 await modal.getByRole('button',{name:'Отмена'}).click();await modal.waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>window.calls.length),0);
 await page.getByRole('button',{name:'Редактировать профиль'}).click();
 await modal.getByLabel('Имя ученика').fill('Анна новая');
 await modal.getByRole('button',{name:'Сохранить изменения'}).click();
 await modal.getByRole('alert').waitFor();
 assert.equal(await modal.getByLabel('Имя ученика').isDisabled(),true);
 await modal.getByRole('button',{name:'Повторить'}).click();await modal.waitFor({state:'hidden'});
 await page.getByRole('heading',{name:'Анна новая'}).waitFor();
 const calls=await page.evaluate(()=>window.calls);assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].path,'students/a/edit');assert.equal(calls[0].payload.expectedStudentName,'Анна');
 await page.getByRole('button',{name:'Задания',exact:true}).click();
 await page.getByText('Работа ученика',{exact:true}).waitFor();assert.equal(await page.getByText('Чужая работа',{exact:true}).count(),0);
 const workMonth=page.getByRole('button',{name:'Месяц назначения',exact:true});assert.match(await workMonth.innerText(),/Все месяцы/);
 await workMonth.click();picker=page.getByRole('dialog',{name:'Месяц назначения: выбрать месяц',exact:true});
 const monthValue=await picker.locator(':focus').getAttribute('data-schedule-day');await page.keyboard.press('Enter');assert.equal((await page.evaluate(()=>window.actions.at(-1))).patch.workMonth,monthValue.slice(0,7));
 await workMonth.click();await page.keyboard.press('Delete');assert.equal((await page.evaluate(()=>window.actions.at(-1))).patch.workMonth,'');await page.getByText('Работа ученика',{exact:true}).waitFor();

 await page.getByRole('button',{name:'Открыть',exact:true}).click();
 await page.getByLabel('Оценка, %').fill('0');await page.getByRole('button',{name:'Оценить ответ'}).click();
 await page.getByText('Оценка: 0%',{exact:true}).waitFor();assert.equal((await page.evaluate(()=>window.calls.at(-1))).path,'homework/native/grades');
 await page.evaluate(()=>window.restrict());await page.getByRole('button',{name:'Редактировать профиль'}).waitFor({state:'hidden'});
 assert.equal(await page.getByRole('button',{name:'Обратная связь',exact:true}).count(),0);
 await page.setViewportSize({width:320,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);
 console.log('PASS: offline synthetic roster filter, scoped membership attendance with unknown excluded, profile cancel/optimistic retry same payload, native work scoped to selected membership, score 0, restricted profile/feedback gate, 320px layout. No Classes mutation or denied scenario.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
