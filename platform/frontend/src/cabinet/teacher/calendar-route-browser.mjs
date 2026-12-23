import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
const {chromium}=createRequire(import.meta.url)('playwright');
const cwd=dirname(fileURLToPath(import.meta.url));
const bundled=await build({stdin:{resolveDir:cwd,loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';
import {TeacherCalendarDay} from './calendar-route';
import {performTeacherMutation} from '../../../../teacher-mutation.mjs';
window.actions=[];window.sends=[];window.refreshes=0;
const state={pending:{}};let fails=true;
const model={day:'2030-06-02',status:'ready',restricted:false,
students:[{membershipId:'a',studentName:'Анна',programId:'p1',programName:'ЕГЭ'}],
classes:[{id:'one',kind:'individual',studentMembershipId:'a',title:'Класс Анны',isArchived:false,durationMinutes:90}],
lessons:[{id:'saved',lessonAt:'2030-06-02T06:00:00Z',title:'Не показывать',participants:[{membershipId:'a',durationMinutes:60}],individualClassId:'one'}],rules:[],nativeTasks:[]};
const save=command=>performTeacherMutation(state,command.kind,()=>command.candidate,async payload=>{window.sends.push({path:command.path,payload});if(fails){fails=false;throw Error('network');}return {id:'created'};},()=> 'test-idempotency-key');
createRoot(document.getElementById('root')).render(<TeacherCalendarDay model={model} onAction={a=>window.actions.push(a)} save={save} refresh={async()=>{window.refreshes++;}}/>);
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
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errs=[];page.on('pageerror',e=>errs.push(String(e)));
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.locator('[data-calendar-occurrence=saved]').click();
 assert.deepEqual(await page.evaluate(()=>window.actions),[{kind:'lesson',id:'saved'}]);
 assert.equal(await page.getByText('Не показывать',{exact:true}).count(),0);
 await page.locator('[data-slot-minute="75"]').click();
 const dialog=page.getByRole('dialog',{name:'Добавить занятие'});
 await dialog.waitFor();
 assert.equal(await dialog.getByLabel('Начало').inputValue(),'01:15');
 await dialog.getByLabel('Название').fill('Отмена');
 page.once('dialog',d=>d.accept());await dialog.getByRole('button',{name:'Отменить'}).click();
 await dialog.waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>window.sends.length),0);
 await page.locator('[data-slot-minute="945"]').click();
 await dialog.waitFor();
 assert.equal(await dialog.getByLabel('Начало').inputValue(),'15:45');
 await dialog.getByRole('button',{name:'Занятие класса',exact:true}).click();
 await dialog.getByRole('combobox').selectOption('individual:one');
 assert.equal(await dialog.getByLabel('Окончание').inputValue(),'17:15');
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
 assert.deepEqual(errs,[]);
 console.log('PASS: continuous 15-min calendar click 01:15/15:45, existing lesson delegate, cancel without mutation, actual existing performTeacherMutation request-ID retry, authoritative refresh once, 320px layout.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
