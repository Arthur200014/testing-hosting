import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const cwd=dirname(fileURLToPath(import.meta.url));
const bundled=await build({stdin:{resolveDir:cwd,loader:'tsx',contents:`
import React from 'react'; import {createRoot} from 'react-dom/client';
import {TeacherHomeRoute,createTeacherHomeReader} from './index';
window.actions=[];window.requests=[];let failure=false;
const now=()=>new Date('2030-06-02T09:00:00Z');
const students=[{membershipId:'a',studentName:'Анна <img src=x>'},{membershipId:'b',studentName:'Борис'}];
const lesson=(id,lessonAt,member,completedAt=null)=>({id,lessonAt,participants:[{membershipId:member,durationMinutes:60}],completedAt,title:'Не показывать тему'});
const assignments=[{id:'one',membershipId:'a',title:'Тригонометрия',deadlineAt:'2030-06-02T08:00:00Z',submittedAt:'2030-06-02T07:00:00Z',scorePercent:null,groupClassId:'g',assignmentBatchId:'batch'},{id:'two',membershipId:'b',title:'Тригонометрия',deadlineAt:'2030-06-02T08:00:00Z',submittedAt:null,scorePercent:null,groupClassId:'g',assignmentBatchId:'batch'},{id:'zero',membershipId:'b',title:'Не проверять оцененный ноль',submittedAt:'2030-06-02T07:00:00Z',scorePercent:0}];
const finance=new URLSearchParams(location.search).has('finance');
const request=async path=>{window.requests.push(path);
 if(path==='students?summary=dashboard')return students;
 if(path.startsWith('lessons?'))return [lesson('first','2030-06-02T08:00:00Z','a'),lesson('past','2030-06-02T06:00:00Z','b','2030-06-02T07:00:00Z'),lesson('tomorrow','2030-06-03T08:00:00Z','a')];
 if(path==='homework/native/assignments'){if(failure)throw Error('private error');return assignments;}
 if(finance&&path.startsWith('tuition-invoices?'))return {day:new URLSearchParams(path.split('?')[1]).get('day'),total:4,items:[{membershipId:'d1',name:'Должник один',amount:1250},{membershipId:'d2',name:'Должник два',amount:500},{membershipId:'d3',name:'Должник три',amount:100}]};
 throw Error('unexpected path');};
const reader=createTeacherHomeReader({scopeId:'test:one',restricted:!finance,financeRead:finance,now,request});
window.failure=()=>{failure=true;return reader.refresh();};
window.recover=()=>{failure=false;return reader.refresh();};
window.reader=reader;
createRoot(document.getElementById('root')).render(<TeacherHomeRoute reader={reader} onAction={action=>{window.actions.push(action)}}/>);
`},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent'});
const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text;
const css=bundled.outputFiles.find(f=>f.path.endsWith('.css')).text;
const server=createServer((req,res)=>{
 if(req.url==='/route.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
 else if(req.url==='/route.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
 else {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/route.css"><div id="root"></div><script src="/route.js"></script></html>');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.locator('[data-home-select=first]').waitFor();
 await page.getByText('Тригонометрия',{exact:true}).first().waitFor();
 assert.equal(await page.locator('img').count(),0);
 assert.equal(await page.getByText('Не показывать тему',{exact:true}).count(),0);
 assert.equal(await page.getByText('Не проверять оцененный ноль').count(),0);
 assert.equal(await page.locator('[data-home-select=tomorrow]').count(),0);
 assert.match(await page.locator('[aria-label="Выбранное занятие"]').innerText(),/Анна/);
 assert.equal(await page.locator('.tas-home-focus-time').innerText(),'11:00–12:00');
 assert.equal(await page.locator('[data-home-select=first] .tas-home-time b').innerText(),'11:00');
 await page.locator('[data-home-action=lesson]').click();
 const reviewBox=await page.getByRole('button',{name:'Проверить',exact:true}).boundingBox();assert.ok(reviewBox&&reviewBox.y+reviewBox.height<900);
 await page.getByRole('button',{name:'Проверить',exact:true}).click();
 await page.getByRole('button',{name:'Назначить ДЗ'}).click();
 await page.getByRole('button',{name:'Следующий день'}).click();
 await page.locator('[data-home-select=tomorrow]').waitFor();
 assert.equal(await page.locator('[data-home-select=first]').count(),0);
 await page.getByRole('button',{name:'Запланировать урок'}).click();
 assert.deepEqual(await page.evaluate(()=>window.actions),[{kind:'lesson',id:'first',day:'2030-06-02'},{kind:'review',key:'native:g:batch',assignmentId:'one'},{kind:'add-homework'},{kind:'add-lesson',day:'2030-06-03'}]);
 await page.getByRole('button',{name:'Предыдущий день'}).click();
 await page.locator('[data-home-select=first]').waitFor();
 await page.evaluate(()=>window.failure());
 assert.ok(await page.getByRole('alert').count()>=2);
 assert.equal(await page.getByText('private error').count(),0);
 await page.evaluate(()=>window.recover());
 await page.getByRole('button',{name:'Проверить',exact:true}).waitFor();
 const requests=await page.evaluate(()=>window.requests);
 assert.ok(requests.some(p=>p.startsWith('lessons?')&&decodeURIComponent(p).includes('2030-06-01T21:00:00.000Z')));
 assert.ok(!requests.some(p=>p.startsWith('tuition-invoices')));
 for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:844});
   const geometry=await page.evaluate(()=>{
    const focus=document.querySelector('.tas-home-focus'), identity=focus.querySelector('.tas-home-focus-identity');
    const action=focus.querySelector('[data-home-action=lesson]');
    const a=action.getBoundingClientRect(), panel=focus.getBoundingClientRect(), name=identity.getBoundingClientRect();
    return {fits:document.documentElement.scrollWidth<=innerWidth,action:[a.width,a.height],panel:panel.height,identity:name.width};
   });
   assert.equal(geometry.fits,true);
   assert.ok(geometry.action.every(d=>d>=44));
   assert.ok(geometry.identity>0,'selected lesson identity must remain visible');assert.ok(geometry.panel<340,'bounded focused lesson');
 }
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'На проверку: 1'}).click(); assert.equal(await page.getByRole('heading',{name:'На проверку',exact:true}).evaluate(e=>e===document.activeElement),true);
 await page.locator('[data-home-select=past]').click();
 await page.locator('[data-home-action=lesson]').click();
 assert.deepEqual(await page.evaluate(()=>window.actions.at(-1)),{kind:'lesson',id:'past',day:'2030-06-02'});
 assert.equal(await page.locator('[data-home-select=past]').getAttribute('aria-pressed'),'true');
 assert.deepEqual(errors,[]);
 const rich=await browser.newPage({viewport:{width:320,height:844}});await rich.goto('http://127.0.0.1:'+server.address().port+'/?finance');const debts=rich.getByRole('region',{name:'Просроченные оплаты'});await debts.locator('summary').waitFor();assert.equal(await debts.getByText('Должник один',{exact:true}).isVisible(),false);await debts.locator('summary').click();assert.equal(await debts.getByRole('listitem').count(),3);assert.equal(await debts.getByText('Должник один',{exact:true}).isVisible(),true);assert.match(await debts.innerText(),/Показаны 3 из 4/);assert.match((await debts.innerText()).replace(/\s/g,''),/1250,00₽/);await debts.getByRole('button',{name:'Все просроченные',exact:true}).click();await debts.getByRole('button',{name:'Оплаты',exact:true}).click();assert.deepEqual(await rich.evaluate(()=>window.actions),[{kind:'overdue'},{kind:'invoices'}]);assert.equal(await rich.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await rich.close();
 console.log('PASS: React HOME A route in 1440/768/390/320 Chromium, bounded Moscow lesson reads, homework groups + zero grade, restricted finance read omitted, error/retry, exact delegated actions, injection escaping.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
