import {chooseSelect,selectValue} from "../../../../select-browser-helpers.mjs";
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
const learner={membershipId:'a',studentId:'s',studentName:'Учебный пример',programId:'p1',programName:'ЕГЭ'};
const lesson={id:'lesson',lessonAt:'2030-06-01T10:00:00Z',participants:[{membershipId:'a',attendanceStatus:'Present',durationMinutes:60}]};
const feedback={current:{membershipId:'a',studentName:'Учебный пример',programName:'ЕГЭ',generatedAt:'2030-06-02T10:00:00Z',data:{lessons:[lesson],nativeAssignments:[],assignments:[],tests:[],liveTests:[],mocks:[]}},draft:null};
const imported={id:'imp',membershipId:'a',programId:'p1',source:'imported',title:'Импортная работа',date:'2030-06-01',scorePercent:0,details:{taskNumber:1,url:'https://example.com/test',assignedAt:'2030-06-01',deadlineAt:'2030-06-02',status:'submitted'},attempts:[{scorePercent:0,completedAt:'2030-06-01T12:00:00Z',durationSeconds:10,isLate:false}]};
const mock={id:'mock-record',membershipId:'a',programId:'p1',source:'mocks',title:'Пробник №1',date:'2030-06-01',scorePercent:80,details:{mockId:'mock',primaryScore:20,maxPrimaryScore:25}};
const task={id:'mock-task',membershipId:'a',programId:'p1',source:'mockTasks',title:'Задание пробника',date:'2030-06-01',scorePercent:0,details:{mockId:'mock',taskNumber:5,answered:true,isCorrect:false,earnedPoints:0,maxPoints:1}};
const page=items=>({items,total:items.length,page:0,pageSize:8});
const baseline={students:[learner],programs:[{id:'p1',displayName:'ЕГЭ'}],classes:[],groups:[],lessons:[lesson],'pupilFeedback:a':feedback,'studentHomework:a:tasks:0':page([]),'studentHomework:a:results:0':page([]),'studentHistory:a:imported:tasks:0:all::all':page([imported]),'studentHistory:a:mocks:results:0:all::all':page([mock]),'studentHistory:a:mockTasks:results:0:all:mock:2030-06-01':page([task])};
function App(){const [data,setData]=useState(baseline),[card,setCard]=useState(null);
 const onAction=a=>{window.actions.push(a);if(a.kind==='card')setCard({membershipId:a.membershipId,restricted:false,tab:a.tab??'attendance',month:'2030-06',classFilter:'',workSource:'native',workPage:0});if(a.kind==='card-state')setCard(c=>({...c,...a.patch}));if(a.kind==='work-mock')setCard(c=>({...c,workSource:'mockTasks',workId:'',workMock:{id:'mock',date:'2030-06-01'}}));if(a.kind==='work-back')setCard(c=>({...c,workSource:'mocks',workId:'mock-record',workMock:undefined}));};
 const write=c=>performTeacherMutation(m,c.kind,()=>c.body,async payload=>{window.calls.push({path:c.path,payload});if(c.kind==='student'&&fail){fail=false;throw Error('network');}
 if(c.kind==='student')return {membershipId:'created-synthetic'};
 if(c.kind.startsWith('pupilFeedback'))setData(d=>({...d,'pupilFeedback:a':{...feedback,draft:{title:payload.title,body:payload.body,revision:1,updatedAt:payload.generatedAt,snapshot:feedback.current}}}));
 return {ok:true};},()=> 'synthetic-request-id');
 return <TeacherStudentsRoute data={data} card={card} restricted={false} financeRead={false} status="ready" workStatus="ready" feedbackStatus="ready" onAction={onAction} write={write} refresh={async()=>{}}/>;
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
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.getByRole('button',{name:'Добавить ученика',exact:true}).click();
 const create=page.getByRole('dialog',{name:'Добавить ученика'});
 const optional=create.getByRole('button',{name:/Дополнительные данные/});
 assert.equal(await optional.getAttribute('aria-expanded'),'false');assert.equal(await create.getByLabel('Телефон').isVisible(),false);
 await create.getByLabel('Имя ученика').fill('Новый учебный пример');await chooseSelect(create.getByRole('combobox').first(), 'p1');
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 await optional.click();await create.getByLabel('Телефон').fill('000');await create.getByLabel('Стоимость (необязательно)').fill('1250');await create.getByLabel('Минут на занятие').fill('16');await optional.click();assert.equal(await optional.getAttribute('aria-expanded'),'true','invalid optional field cannot be hidden');
 await create.getByLabel('Минут на занятие').fill('75');await create.getByLabel('Дополнительная информация').fill('synthetic notes');
 await optional.click();assert.equal(await optional.getAttribute('aria-expanded'),'false');assert.equal(await create.getByLabel('Телефон').isVisible(),false);
 await optional.click();assert.equal(await create.getByLabel('Телефон').inputValue(),'000');assert.equal(await create.getByLabel('Стоимость (необязательно)').inputValue(),'1250');assert.equal(await create.getByLabel('Минут на занятие').inputValue(),'75');await optional.click();
 await page.setViewportSize({width:1440,height:900});
 await create.getByRole('button',{name:'Добавить ученика'}).click();await create.getByRole('alert').waitFor();
 await create.getByRole('button',{name:'Повторить'}).click();await create.getByText('Ученик создан',{exact:true}).waitFor();
 const calls=await page.evaluate(()=>window.calls);assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].path,'students');assert.equal(calls[0].payload.profile.notes,'Телефон: 000\nУсловия для настройки обучения: 1250 RUB за 75 мин.\nsynthetic notes');assert.equal(calls[0].payload.studentName,'Новый учебный пример');assert.equal(calls[0].payload.programId,'p1');
 // Finish after learner creation. Do NOT activate class creation or invite workflow.
 await create.getByRole('button',{name:'Готово'}).click();
 assert.ok(!(await page.evaluate(()=>window.actions)).some(a=>a.kind.startsWith('create-class')));
 await page.getByRole('button',{name:'Открыть карточку'}).click();
 await page.getByRole('button',{name:'Задания',exact:true}).click();
 await chooseSelect(page.getByLabel('Источник'), 'imported');await page.getByText('Импортная работа',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Открыть',exact:true}).click();
 assert.equal(await page.getByRole('link',{name:/Открыть исходное задание/}).getAttribute('href'),'https://example.com/test');
 assert.ok(await page.getByText('0%',{exact:true}).count()>0);
 await page.getByRole('button',{name:'Результаты',exact:true}).click();
 await chooseSelect(page.getByLabel('Источник'), 'mocks');await page.getByText('Пробник №1',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Открыть',exact:true}).click();
 await page.getByRole('button',{name:'Разбор по заданиям'}).click();await page.getByText('Задание пробника',{exact:true}).waitFor();
 await page.getByRole('button',{name:'К итогу пробника'}).click();await page.getByRole('heading',{name:'Пробник №1'}).waitFor();
 await page.getByRole('button',{name:'Обратная связь',exact:true}).click();
 await page.getByRole('button',{name:'Сформировать обратную связь'}).click();
 await page.getByLabel('Текст отчёта').fill('Тестовый черновик');
 await page.getByRole('button',{name:'Предпросмотр'}).click();await page.getByText('Тестовый черновик',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Сохранить черновик'}).click();
 await page.getByRole('button',{name:'Редактировать',exact:true}).waitFor();
 assert.equal((await page.evaluate(()=>window.calls.at(-1))).path,'students/a/feedback');
 assert.deepEqual(errors,[]);
 console.log('PASS: synthetic learner-only create exact retry/contact notes (no class/invite activation), imported result source/zero, mock detail→task breakdown→back, real feedback draft generator/preview/save, all without external writes.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
