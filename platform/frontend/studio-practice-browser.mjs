import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));

test('proof + matching author and learner use the real registry renderer; practice is local, ungraded and responsive',async()=>{
 const bundled=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React,{useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createStudioBlock} from './src/cabinet/shared/studio/document';
import {StudioBlockFields} from './src/cabinet/teacher/studio/StudioBlocks';
import {studioAuthorBridge} from './src/cabinet/teacher/studio/StudioAuthorBridge';
import {StudioRenderer} from './src/cabinet/shared/studio/renderer';
const initialProof={...createStudioBlock('proof-practice','proof'),config:{given:'AB = AC',goal:'Угол B равен углу C',steps:[{id:'one',label:'Проведите высоту',hint:'Рассмотрите два прямоугольных треугольника'}]}};
const initialGame={...createStudioBlock('matching','match'),config:{prompt:'Соотнесите понятия и определения',pairs:[{id:'a',left:'Равенство',right:'Одинаковые величины'},{id:'b',left:'Неравенство',right:'Сравнение величин'},{id:'c',left:'Функция',right:'Зависимость величин'}]}};
function App(){
 const [proof,setProof]=useState(initialProof),[game,setGame]=useState(initialGame),[mode,setMode]=useState('teacher-preview'),[events,setEvents]=useState(0),[revision,setRevision]=useState(0);
 const doc=useMemo(()=>({schemaVersion:1,title:'Практика урока',pages:[{id:'proof-page',blocks:[proof]},{id:'game-page',blocks:[game]}]}),[proof,game]);
 const touched=()=>setEvents(e=>e+1);
 return <main className="tas-studio" data-tas-appearance data-ui-motion-effective="off">
 <header><button onClick={()=>setMode('teacher-preview')}>Учитель</button><button onClick={()=>setMode('student')}>Ученик</button><button onClick={()=>setRevision(n=>n+1)}>Переоткрыть урок</button><output aria-label="Вызовы внешней отправки">{events}</output></header>
 {mode==='teacher-preview'&&<section aria-label="Редактор"><section aria-label="Редактор доказательства"><StudioBlockFields shared={studioAuthorBridge} block={proof} onChange={setProof}/></section><section aria-label="Редактор сопоставления"><StudioBlockFields shared={studioAuthorBridge} block={game} onChange={setGame}/></section></section>}
 <section aria-label="Просмотр урока"><StudioRenderer key={mode+revision} document={doc} mode={mode} onAnswer={touched} onAnswerChange={touched} onParameter={touched}/></section>
 </main>;
}
createRoot(document.getElementById('root')).render(<App/>);
 `},bundle:true,format:'iife',jsx:'automatic',write:false,logLevel:'silent',outdir:'fixture'});
 const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundled.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'';
 const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{margin:12px;--tas-line:#ddd;--tas-ink:#111;--tas-muted:#444;--tas-accent:#285493;--tas-surface:#fff;--tas-dialog:#eee;--tas-primary:#2c487a;--tas-primary-ink:#fff;--tas-control-border:#bbb;--tas-radius-panel:24px;--tas-target:44px;font:16px sans-serif}*{box-sizing:border-box}main,section{display:grid;min-width:0;gap:12px}label{display:grid;gap:4px;min-width:0}input,textarea{min-width:0;max-width:100%;font:inherit;width:100%}.tas-studio-parameter{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.tas-studio-actions{display:flex;flex-wrap:wrap;gap:8px}.tas-studio-points>*{margin-bottom:8px}button{font:inherit;min-height:44px;padding:5px}</style><div id="root"></div><script src="/fixture.js"></script>';
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
  else if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
  else{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end(html);}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
  const base='http://127.0.0.1:'+server.address().port,page=await browser.newPage({viewport:{width:1200,height:900},reducedMotion:'reduce'});
  const errors=[],writes=[];page.on('pageerror',error=>errors.push(String(error)));page.on('request',req=>{if(req.method()!=='GET')writes.push(req.method());});
  await page.goto(base);
  const proofEditor=page.getByRole('region',{name:'Редактор доказательства'}),gameEditor=page.getByRole('region',{name:'Редактор сопоставления'});
  const viewer=page.getByRole('region',{name:'Просмотр урока'}),proof=viewer.locator('[data-studio-block="proof-practice"]'),game=viewer.locator('[data-studio-block="matching"]');
  await proof.getByText('Доказать:',{exact:true}).waitFor();
  await proofEditor.getByText('План доказательства · 1',{exact:true}).click();await proofEditor.getByRole('button',{name:'Добавить шаг',exact:true}).click();
  await proofEditor.getByRole('textbox',{name:'Действие · шаг 2',exact:true}).fill('Примените равенство треугольников');
  await proofEditor.getByRole('textbox',{name:'Подсказка · шаг 2',exact:true}).fill('Катет и гипотенуза');
  await proof.getByText('Примените равенство треугольников',{exact:true}).waitFor();
  await proofEditor.getByRole('button',{name:'Переместить шаг 2 раньше',exact:true}).click();
  assert.equal(await proofEditor.getByRole('textbox',{name:'Действие · шаг 1',exact:true}).inputValue(),'Примените равенство треугольников');
  await proofEditor.getByRole('button',{name:'Удалить шаг 1',exact:true}).click();assert.equal(await proof.getByRole('textbox').count(),1);
  // HTML is rejected by the real registry before rendering.
  await proofEditor.getByRole('textbox',{name:'Дано',exact:true}).fill('<img src=x>');
  await viewer.locator('[data-studio-renderer-error]').waitFor();await proofEditor.getByRole('textbox',{name:'Дано',exact:true}).fill('AB = AC');
  await proof.waitFor();
  await viewer.getByRole('button',{name:'Страница 2',exact:true}).click();await game.waitFor();
  await gameEditor.getByText('Пары · 3',{exact:true}).click();
  await gameEditor.getByRole('button',{name:'Добавить пару',exact:true}).click();
  await viewer.locator('[data-studio-renderer-error]').waitFor();
  await gameEditor.getByRole('textbox',{name:'Левая часть 4',exact:true}).fill('Пример понятия');
  await gameEditor.getByRole('textbox',{name:'Правая часть 4',exact:true}).fill('Пример определения');
  await game.waitFor();assert.equal(await game.getByRole('combobox').count(),4);
  await gameEditor.getByRole('button',{name:'Удалить пару 4',exact:true}).click();assert.equal(await game.getByRole('combobox').count(),3);
  await gameEditor.getByRole('textbox',{name:'Правая часть 2',exact:true}).fill('Одинаковые величины');
  await viewer.locator('[data-studio-renderer-error]').waitFor();
  await gameEditor.getByRole('textbox',{name:'Правая часть 2',exact:true}).fill('Сравнение величин');await game.waitFor();

  // Learner sees controls, but game/proof never call official answer/graph writers.
  await page.getByRole('button',{name:'Ученик',exact:true}).click();await proof.waitFor();
  await proof.getByRole('textbox',{name:'Обоснование шага 1'}).fill('Проведём высоту из вершины A.');
  await proof.getByText('Подсказка к шагу 1',{exact:true}).click();
  await proof.getByText('Рассмотрите два прямоугольных треугольника',{exact:true}).waitFor();
  await viewer.getByRole('button',{name:'Страница 2',exact:true}).click();await game.waitFor();
  const match=left=>game.getByRole('combobox',{name:'Соответствие: '+left,exact:true});
  async function pick(left,right,keyboard=false){
   const control=match(left);
   if(keyboard)await control.press('Enter');else await control.click();
   await page.getByRole('option',{name:right,exact:true}).click();
  }
  await match('Равенство').press('Enter');
  const reordered=(await page.getByRole('option').allTextContents()).map(text=>text.replace(/✓$/,''));
  assert.deepEqual(reordered,['Выберите пару','Сравнение величин','Зависимость величин','Одинаковые величины']);
  await page.getByRole('option',{name:'Сравнение величин',exact:true}).click();
  await pick('Неравенство','Одинаковые величины');await pick('Функция','Зависимость величин');
  await game.getByRole('button',{name:'Проверить пары',exact:true}).click();
  await game.getByRole('status').getByText(/Не все пары совпали/).waitFor();
  await game.getByRole('button',{name:'Начать заново',exact:true}).click();
  await pick('Равенство','Одинаковые величины',true);await pick('Неравенство','Сравнение величин');await pick('Функция','Зависимость величин');
  await game.getByRole('button',{name:'Проверить пары',exact:true}).click();
  await game.getByRole('status').getByText(/Все пары совпали/).waitFor();
  await viewer.getByRole('button',{name:'Страница 1',exact:true}).click();await proof.waitFor();
  assert.equal(await proof.getByRole('textbox',{name:'Обоснование шага 1'}).inputValue(),'Проведём высоту из вершины A.');
  // Practice memory survives page transitions, never a document reopen.
  await viewer.getByRole('button',{name:'Страница 2',exact:true}).click();await game.waitFor();
  assert.equal(await match('Равенство').textContent(),'Одинаковые величины');
  await page.setViewportSize({width:320,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  await page.getByRole('button',{name:'Переоткрыть урок',exact:true}).click();await proof.waitFor();
  assert.equal(await proof.getByRole('textbox',{name:'Обоснование шага 1'}).inputValue(),'');
  assert.equal(await page.getByLabel('Вызовы внешней отправки').textContent(),'0');
  assert.deepEqual(writes,[]);assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
