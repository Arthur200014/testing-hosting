import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {dirname,join} from 'node:path';
import{readFile}from'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
test('contextual Practice renders no redundant track/number filters; exact Bank request and local retained tab, unknown programme explicit', {timeout:60000},async()=>{
 const sourceDir=dirname(fileURLToPath(import.meta.url));
 const bundle=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
 import React,{useState} from 'react';import{createRoot}from'react-dom/client';
 import{PracticeRoute}from'./src/cabinet/shared/practice/PracticeRoute';
 const oge={exam:'ОГЭ',subject:'Математика'},ege={exam:'ЕГЭ (профильный уровень)',subject:'Математика'};
 const catalog={tracks:[ege,oge],topics:[{...oge,number:8,topic:'Степени',subtopic:'Показатель',count:3},{...oge,number:9,topic:'Уравнения',subtopic:null,count:2},{...ege,number:1,topic:'Другая тема',subtopic:null,count:2}],banks:[],difficulties:[],variantCollections:[],skillCategories:[]};
 const task={...oge,id:'aabbccdd-1111-2222-3333-444455556666',revision:1,sourceId:'synthetic-context',number:8,topic:'Степени',subtopic:'Показатель',banks:[],statement:[{type:'text',text:'Найдите значение выражения'},{type:'math',latex:'2^{-3}+2^5',display:true}],answerKind:'exact',choices:[]};
 const requests=[];window.requests=requests;
 const transport={request:async(path)=>{requests.push(path);return path.endsWith('/catalog')?catalog:path.includes('/tasks?')?{items:[task],total:1,offset:0,limit:10}:{items:[],total:0,offset:0,limit:10}},readAsset:async()=>{throw Error('not used')}};
 function App(){const[shown,setShown]=useState(true),[mode,setMode]=useState('lesson');
 const context=mode==='lesson'?{origin:'lesson',classId:'actual',lessonId:'lesson',programCode:'OGE_MATH',number:8,topic:'Степени',subtopic:'Показатель',label:'Занятие: степени'}:mode==='unknown'?{programCode:'GENERAL'}:null;
 return <><button onClick={()=>setShown(v=>!v)}>Toggle fixture</button><button onClick={()=>setMode('unknown')}>Unknown fixture</button>{shown&&<PracticeRoute role="teacher" transport={transport} context={context} contextScope="fixture-session"/>}</>;}
 createRoot(document.getElementById('root')).render(<App/>);
 `},bundle:true,format:'iife',jsx:'automatic',write:false,logLevel:'silent',outdir:'fixture'});
 const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text,css=await readFile(join(sourceDir,'react-cabinets-dist','teacher-react.css'),'utf8')+(bundle.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'');
 const server=createServer((req,res)=>{if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}else if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}else{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:12px;--tas-line:#ddd;--tas-ink:#111;--tas-muted:#444;--tas-accent:#285493;--tas-surface:#fff;--tas-primary:#2c487a;--tas-primary-ink:#fff;--tas-font:Arial,sans-serif;--tas-font-heading:Arial,sans-serif;--tas-surface-strong:#f8fafc;--tas-surface-soft:#eef2f6;--tas-field:#fff;--tas-selected:#e1ebf9;--tas-selected-ink:#193955;--tas-focus:#285493;--tas-target:44px;background:#f4f6fb}*{box-sizing:border-box}</style><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});await page.goto('http://127.0.0.1:'+server.address().port);
 const root=page.locator('[data-practice-role=teacher]');
 await root.locator('[data-practice-context]').waitFor();await root.locator('[data-practice-number-context]').waitFor();
 assert.equal(await root.getByLabel('Предмет и экзамен',{exact:true}).count(),0);
 assert.equal(await root.getByLabel('Номер задачи',{exact:true}).count(),0);
 await page.waitForFunction(()=>window.requests.some(s=>s.includes('number=8')&&new URL(s,'http://fixture').searchParams.get('topic')==='Степени'));
 await root.locator('[data-practice-task]').waitFor();
 assert.equal(await root.locator('.practice-context-topics button[aria-pressed=true]').textContent(),'Степени · Показатель');
 assert.equal(await root.locator('.practice-context-topics').evaluate(el=>el.open),true);
 if(process.env.TAS_CONTEXT_TOOLS_SCREENSHOTS){await page.locator('[data-practice-role]').screenshot({path:process.env.TAS_CONTEXT_TOOLS_SCREENSHOTS+'/practice-inherited.png'});await page.setViewportSize({width:390,height:900});await page.waitForFunction(()=>!document.querySelector('.practice-context-topics').open);await page.locator('[data-practice-role]').screenshot({path:process.env.TAS_CONTEXT_TOOLS_SCREENSHOTS+'/practice-inherited-mobile.png'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);await page.setViewportSize({width:1440,height:900});}
 await root.getByRole('button',{name:'Изменить номер'}).click();await root.getByLabel('Номер задачи').click();await page.getByRole('option',{name:'№ 9 · Уравнения',exact:true}).click();
 await page.waitForFunction(()=>window.requests.some(s=>s.includes('number=9')));
 await page.getByRole('button',{name:'Toggle fixture'}).click();await page.getByRole('button',{name:'Toggle fixture'}).click();
 await root.locator('[data-practice-number-context]').getByText('№ 9 · Уравнения',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Unknown fixture'}).click();await root.getByLabel('Предмет и экзамен').waitFor();
 await root.getByText('Выберите экзамен, чтобы открыть его задания.',{exact:true}).waitFor();
 assert.equal(await root.locator('[data-practice-number-context]').count(),0);
 await page.close();
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
