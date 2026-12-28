import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const cwd=dirname(fileURLToPath(import.meta.url));
const bundle=await build({stdin:{resolveDir:cwd,loader:'tsx',contents:`
import React,{useEffect,useRef,useState} from 'react';import {createRoot} from 'react-dom/client';
import {ScheduleDateField} from './ScheduleDateTime';
import {HomeworkDateTimeField} from '../teacher/homework/HomeworkDateTimeField';
import '../teacher/homework/homework-route.css';import '../../appearance/tokens.css';
function App(){const r=useRef(null);const [m,setM]=useState('2030-06'),[d,setD]=useState('2030-06-02T09:00'),[o,setO]=useState(undefined);
useEffect(()=>r.current.showModal(),[]);window.current=[m,d,o];return <dialog ref={r} style={{width:'min(600px,calc(100% - 32px))',padding:12,border:'1px solid',maxHeight:'90vh',background:'var(--tas-dialog)',color:'var(--tas-ink)'}}>
<form className="tas-dz-form" onSubmit={e=>{e.preventDefault();window.saved=[m,d,o];window.submits=(window.submits||0)+1}}>
<ScheduleDateField label="Месяц назначения" monthOnly value={m} onChange={setM}/>
<HomeworkDateTimeField label="Срок сдачи" value={d} required min="2030-06-01T10:00" onChange={setD}/>
<HomeworkDateTimeField label="Дополнительный срок" value={o} min="2030-06-01T10:00" onChange={setO}/>
<button type="button" onClick={()=>setO(undefined)}>Обычный срок</button><button type="submit">Сохранить</button>
</form></dialog>;}
createRoot(document.querySelector('#root')).render(<App/>);
`},bundle:true,format:'iife',jsx:'automatic',write:false,outdir:'fixture',logLevel:'silent'});
const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).text;
const server=createServer((req,res)=>{if(req.url==='/js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}else if(req.url==='/css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}else{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end('<html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/css"><div id="root" data-tas-appearance data-theme-id="mirror" data-finish="glass"></div><script src="/js"></script></html>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try {
 for(const width of [390,1440]){
  const page=await browser.newPage({locale:'en-US',timezoneId:'Europe/Berlin',viewport:{width,height:width<500?844:900},reducedMotion:'reduce'});const errors=[],dialogs=[];page.on('pageerror',e=>errors.push(String(e)));page.on('dialog',d=>{dialogs.push(d.type());void d.dismiss()});
  await page.goto('http://127.0.0.1:'+server.address().port);
  const month=page.getByRole('button',{name:'Месяц назначения',exact:true});assert.match(await month.innerText(),/июнь 2030/i);
  await month.click();let picker=page.getByRole('dialog',{name:'Месяц назначения: выбрать месяц'});await picker.waitFor();assert.equal(await picker.locator(':focus').getAttribute('data-schedule-day'),'2030-06-01');
  let box=await picker.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=(width<500?844:900)+1);
  await page.keyboard.press('ArrowRight');assert.equal(await picker.locator(':focus').getAttribute('data-schedule-day'),'2030-07-01');await page.keyboard.press('Enter');await picker.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>window.current[0]),'2030-07');assert.equal(await month.evaluate(e=>document.activeElement===e),true);
  await month.click();await picker.getByRole('button',{name:'Предыдущий год'}).click();await picker.locator('[data-schedule-day="2029-12-01"]').click();assert.equal(await page.evaluate(()=>window.current[0]),'2029-12');
  await month.click();await page.keyboard.press('Delete');assert.equal(await page.evaluate(()=>window.current[0]),'');assert.match(await month.innerText(),/Все месяцы/);
  const required=page.getByRole('group',{name:'Срок сдачи',exact:true}),optional=page.getByRole('group',{name:'Дополнительный срок',exact:true});
  await required.getByRole('button',{name:'Дата',exact:true}).click();
  picker=page.getByRole('dialog',{name:'Дата: выбрать дату',exact:true});await picker.locator('[data-schedule-day="2030-06-01"]').click();
  assert.equal(await page.evaluate(()=>window.current[1]),'2030-06-01T09:00');
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();assert.equal(await page.evaluate(()=>window.submits),undefined);await required.getByRole('alert').waitFor();
  await required.getByLabel('Время',{exact:true}).fill('1425');assert.equal(await required.getByLabel('Время',{exact:true}).inputValue(),'14:25');
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();assert.deepEqual(await page.evaluate(()=>window.saved),['','2030-06-01T14:25',undefined]);assert.equal(await page.evaluate(()=>window.submits),1);
  await optional.getByRole('button',{name:'Дата',exact:true}).click();
  picker=page.getByRole('dialog',{name:'Дата: выбрать дату',exact:true});
  // Blank optional field starts clamped to minimum date, not system locale.
  await picker.locator('[data-schedule-day="2030-06-02"]').click();
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();assert.equal(await page.evaluate(()=>window.submits),1);
  await optional.getByLabel('Время',{exact:true}).fill('1530');await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>window.saved),['','2030-06-01T14:25','2030-06-02T15:30']);
  await optional.getByRole('button',{name:'Очистить дату',exact:true}).click();await page.getByRole('button',{name:'Сохранить',exact:true}).click();assert.equal((await page.evaluate(()=>window.saved))[2],'');
  await optional.getByRole('button',{name:'Дата',exact:true}).click();await picker.locator('[data-schedule-day="2030-06-03"]').click();await page.getByRole('button',{name:'Обычный срок',exact:true}).click();assert.match(await optional.getByRole('button',{name:'Дата',exact:true}).innerText(),/Выберите дату/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[]);
  console.log('PASS',width,'RU month/year/clear keyboard, date focus, exact local values, native min/required, partial blocked, optional reset, no overflow');await page.close();
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
