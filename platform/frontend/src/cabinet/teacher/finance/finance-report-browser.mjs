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
import {TeacherFinanceRoute} from './index';import {TeacherReportRoute} from '../report/report-route';
import {performTeacherMutation} from '../../../../../teacher-mutation.mjs';
window.calls=[];window.prints=[];window.refreshes=0;let fail=true;const m={pending:{}};
const today='2030-06-02',now=new Date(today+'T12:00:00+03:00');
const student={membershipId:'a',studentName:'Анна',programName:'ЕГЭ'}, pupil={membershipId:'b',studentName:'Борис',programName:'ОГЭ'};
const invoice={id:'i',membershipId:'a',studentName:'Анна',description:'Урок',amount:1000,paid:299.99,dueOn:'2030-06-01',cancelledAt:null};
const baseline={students:[student,pupil],invoices:[invoice],subscriptions:[],lessons:[{id:'l',lessonAt:'2030-06-01T10:00:00Z',participants:[{membershipId:'a',attendanceStatus:'Present',durationMinutes:60}]}],groups:[],nativeAssignments:[{id:'hw',membershipId:'a',title:'ДЗ ноль',assignedAt:'2030-06-01T10:00:00Z',deadlineAt:'2030-06-02T10:00:00Z',submittedAt:'2030-06-01T11:00:00Z',scorePercent:0}],tests:[{membershipId:'a',testId:'test',taskNumber:1,scorePercent:100,topicName:'Тест',testDate:'2030-06-01T11:00:00Z'}]};
function App(){const [route,setRoute]=useState('analytics'),[data,setData]=useState(baseline),[read,setRead]=useState(true),[writeAllowed,setWrite]=useState(true),[restricted,setRestricted]=useState(false),[selected,setSelected]=useState('a');
 const [state,setState]=useState({tab:'analytics',period:'month',date:today,weekDate:today,chartYear:'2030',from:'2030-06-01',to:today,historyFrom:'2030-06-01',historyTo:today});
 window.readOnly=()=>setWrite(false); window.selectReport=id=>setSelected(id); window.deny=()=>setRead(false);window.restrictReport=()=>setRestricted(true);
 if(route==='pupil-report')return <TeacherReportRoute data={data} student={selected} restricted={restricted} status="ready" asOf={now} onStudent={setSelected} retry={()=>{}} print={id=>window.prints.push(id)}/>;
 const write=c=>performTeacherMutation(m,c.kind,()=>c.body,async payload=>{window.calls.push({path:c.path,payload});if(fail){fail=false;throw Error('network');}return {id:'new'};},()=> 'synthetic-request-id');
 return <TeacherFinanceRoute data={data} route={route} state={state} today={today} now={now} read={read} writeAllowed={writeAllowed} restricted={restricted} status="ready" paymentsLoading={false} paymentsError={false} onAction={a=>{if(a.kind==='route')setRoute(a.route);if(a.kind==='period')setState(s=>({...s,...a.patch}));if(a.kind==='invoice'||a.kind==='retry-payments')setData(d=>({...d,'invoicePayments:i':[{amount:299.99,receivedOn:'2030-06-02',note:null}]}));}} write={write} refresh={async()=>{window.refreshes++;}}/>;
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
 const page=await browser.newPage({viewport:{width:1440,height:900}});const errors=[],dialogs=[];page.on('pageerror',e=>errors.push(String(e)));page.on('dialog',d=>{dialogs.push(d.type());void d.dismiss();});
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.locator('[data-finance-income]').waitFor();assert.equal(await page.locator('[data-finance-income]').innerText(),'—');
 await page.getByRole('button',{name:'Обновить',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[data-finance-income]')?.textContent?.includes('299,99'));
 await page.getByRole('button',{name:'Счета',exact:true}).click();
 await page.getByRole('button',{name:'Открыть',exact:true}).click();
 await page.getByRole('button',{name:'Записать полученную оплату'}).click();
 const modal=page.getByRole('dialog',{name:'Записать полученную оплату'});
 await modal.getByLabel('Сумма, ₽').fill('100');
 await modal.getByRole('button',{name:'Отмена'}).click();await modal.waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>window.calls.length),0);
 await page.getByRole('button',{name:'Записать полученную оплату'}).click();
 await modal.getByLabel('Сумма, ₽').fill('100');await modal.getByRole('button',{name:'Записать оплату'}).click();
 await modal.getByRole('alert').waitFor();
 assert.equal(await modal.getByLabel('Сумма, ₽').isDisabled(),true);
 await modal.getByRole('button',{name:'Повторить'}).click();await modal.waitFor({state:'hidden'});
 const calls=await page.evaluate(()=>window.calls);
 assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].path,'tuition-invoices/i/payments');
 assert.equal(calls[0].payload.requestId,'synthetic-request-id');assert.equal(await page.evaluate(()=>window.refreshes),1);
 await page.evaluate(()=>window.readOnly());await page.getByRole('button',{name:'Записать полученную оплату'}).waitFor({state:'hidden'});assert.equal(await page.getByRole('button',{name:'Записать полученную оплату'}).count(),0);
 await page.getByRole('button',{name:'Отчёт ученика'}).click();
 await page.getByText('20%',{exact:true}).waitFor();assert.ok(await page.getByText('0%',{exact:true}).count()>0);
 await page.getByRole('button',{name:'Печать / PDF'}).click();assert.deepEqual(await page.evaluate(()=>window.prints),['a']);
 await page.getByRole('button',{name:'Изменить ученика'}).click();await chooseSelect(page.getByRole('combobox'), 'b');await page.getByText('Занятий пока нет.',{exact:false}).waitFor();assert.equal(await page.getByRole('button',{name:'Печать / PDF'}).isDisabled(),true);
 await page.getByRole('button',{name:'Изменить ученика'}).click();await chooseSelect(page.getByRole('combobox'), 'a');await page.evaluate(()=>window.restrictReport());await page.getByText('итог 80/20 не рассчитывается.',{exact:false}).waitFor();assert.equal(await page.getByText('20%',{exact:true}).count(),0);
 await page.evaluate(()=>window.selectReport('stale'));await page.getByText('Выбранный ученик недоступен.',{exact:false}).waitFor();assert.equal(await page.getByRole('button',{name:'Печать / PDF'}).count(),0);assert.equal(await page.getByText('20%',{exact:true}).count(),0);
 await page.setViewportSize({width:320,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);
 console.log('PASS: incomplete-to-complete analytics, real invoice detail, cancel zero sends, synthetic received-payment ambiguous retry same request ID, read-only finance, report 0% and 80/20, empty pupil, restricted report hides global tests, print delegation, mobile.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
