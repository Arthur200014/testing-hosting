import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(fileURLToPath(import.meta.url)),keyboard=process.env.TAS_STUDIO_KEYBOARD==='1';
const bundled=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {StudioRenderer} from './src/cabinet/shared/studio/renderer';
import {createStudioMaze,replayMazePreview} from './src/cabinet/shared/studio/maze-model';
import {createSafeQuest,replaySafePreview} from './src/cabinet/shared/studio/safe-quest-model';
import {createStudioDetective} from './src/cabinet/shared/studio/detective-model';
import {parseStudioNumericAnswer,matchesStudioPreviewRubric} from './src/cabinet/shared/studio/document';
const maze=createStudioMaze('maze'),safe=createSafeQuest('safe'),detective=createStudioDetective('detective'),example=detective.config.cases[0];
const {rubric:mr,...visibleMaze}=maze,{rubric:sr,...visibleSafe}=safe;
const visibleDetective={id:detective.id,type:detective.type,version:1,config:{title:detective.config.title,caseCount:1}};
const numeric=(raw,key)=>{const n=parseStudioNumericAnswer(raw);return n===null?null:matchesStudioPreviewRubric(n,key);};
let mazeHistory=[],safeHistory=[],detectiveHistory=[];
let detectiveState={title:detective.config.title,caseId:example.id,phase:'find',prompt:'Найдите неверную строку.',statement:example.statement,identifiedStep:null,diagnosedError:null,choices:example.steps,tokens:[],completedCases:[],moves:0,mistakes:0,hintsUsed:0,lastOutcome:null,feedback:null,completed:false};
// Fixture-only checker callbacks emulate validated authorized responses. They
// are deliberately not actual grading or network requests to production.
const readMaze=async()=>({history:mazeHistory,state:replayMazePreview(maze,mazeHistory,numeric)});
const checkMaze=async(_,history)=>{mazeHistory=history;return replayMazePreview(maze,history,numeric)};
const readSafe=async()=>({history:safeHistory,state:replaySafePreview(safe,safeHistory,numeric)});
const checkSafe=async(_,history)=>{safeHistory=history;return replaySafePreview(safe,history,numeric)};
const readDetective=async()=>({history:detectiveHistory,state:detectiveState});
const checkDetective=async(_,history)=>{
 const command=history.at(-1),base={...detectiveState,moves:history.length};
 detectiveHistory=history;
 if(command.kind==='hint')detectiveState={...base,hintsUsed:base.hintsUsed+1,lastOutcome:'hint',feedback:'Сравните модули.'};
 else if(command.kind==='find'&&command.choice==='three')detectiveState={...base,phase:'classify',prompt:'Назовите причину.',identifiedStep:example.steps[2].label,choices:example.errorTypes,lastOutcome:'correct',feedback:'Строка найдена.'};
 else detectiveState={...base,mistakes:base.mistakes+1,lastOutcome:'wrong',feedback:'Проверьте знак.'};
 return detectiveState;
};
const doc=(blocks)=>({schemaVersion:1,title:'Проверка звука',pages:blocks.map((block,i)=>({id:'page-'+i,blocks:[block]}))});
const learner=doc([visibleMaze,visibleSafe,visibleDetective]),teacher=doc([maze,safe,detective]);
function App(){const [mode,setMode]=useState('student'),[serial,setSerial]=useState(0);
 return <main data-tas-appearance data-ui-motion-effective="off"><div><button onClick={()=>setSerial(n=>n+1)}>Переоткрыть урок</button><button onClick={()=>setMode('teacher-preview')}>Учитель</button><button onClick={()=>setMode('student')}>Ученик</button></div>
 <StudioRenderer key={mode+serial} document={mode==='student'?learner:teacher} mode={mode} readMaze={readMaze} checkMaze={checkMaze} readSafe={readSafe} checkSafe={checkSafe} readDetective={readDetective} checkDetective={checkDetective}/></main>;
}
createRoot(document.getElementById('root')).render(<App/>);
`},write:false,bundle:true,format:'iife',jsx:'automatic',logLevel:'silent',outdir:'fixture'});
const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundled.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'';
const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{margin:12px;--tas-line:#ddd;--tas-ink:#111;--tas-muted:#444;--tas-accent:#285493;--tas-surface:#fff;--tas-dialog:#eee;--tas-primary:#2c487a;--tas-primary-ink:#fff;font:16px sans-serif}*{box-sizing:border-box}main,section{display:grid;min-width:0;gap:12px}button{font:inherit;min-height:44px;padding:5px}</style><div id="root"></div><script src="/fixture.js"></script>';
const server=createServer((req,res)=>{if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}else if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}else{res.writeHead(200,{'Content-Type':'text/html'});res.end(html);}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port;let browser;
const errors=[],button=(scope,name)=>scope.getByRole('button',{name,exact:true});
async function activate(locator){if(!keyboard)return locator.click();await locator.waitFor({state:'visible'});assert(await locator.isEnabled());await locator.press('Enter');}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const ctx=await browser.newContext({locale:'ru-RU',viewport:{width:1280,height:850},reducedMotion:'reduce'});
 await ctx.addInitScript(()=>{
  window.__feedbackAudio={created:0,tones:[]};
  const context=function(){window.__feedbackAudio.created++;this.state='running';this.currentTime=1;this.destination={};};
  context.prototype.resume=function(){this.state='running';return Promise.resolve();};
  context.prototype.createOscillator=function(){
   const values={frequency:0,type:''};
   return {get type(){return values.type;},set type(v){values.type=v;},frequency:{setValueAtTime(v){values.frequency=v;},linearRampToValueAtTime(){}},connect(){},disconnect(){},start(){window.__feedbackAudio.tones.push({...values});},stop(){}};
  };
  context.prototype.createGain=function(){return {gain:{value:0,setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){}};};
  Object.defineProperty(window,'AudioContext',{value:context,configurable:true});
 });
 const page=await ctx.newPage();page.setDefaultTimeout(7500);page.on('pageerror',e=>errors.push(String(e)));
 const audio=()=>page.evaluate(()=>window.__feedbackAudio);
 await page.goto(url);const viewer=page.locator('[data-studio-renderer=student]'),maze=viewer.locator('[data-studio-block=maze]'),toggle=viewer.getByRole('button',{name:'Звуки проверки',exact:true});await maze.waitFor();await toggle.waitFor();
 assert.equal(await toggle.getAttribute('aria-pressed'),'true');assert.deepEqual(await audio(),{created:0,tones:[]},'read/hydration does not instantiate audio');
 await maze.getByRole('textbox',{name:'Ваш ответ',exact:true}).fill('5');await activate(button(maze,'Проверить и пройти'));await maze.getByText('Неверный ответ. Пройдите разбор.',{exact:true}).waitFor();assert.deepEqual((await audio()).tones,[{frequency:245,type:'triangle'}]);
 await activate(button(maze,'Вернуться к заданию'));await maze.getByRole('textbox',{name:'Ваш ответ',exact:true}).fill('6');await activate(button(maze,'Проверить и пройти'));await maze.getByText('Верно! Путь открыт.',{exact:true}).waitFor();assert.deepEqual((await audio()).tones,[{frequency:245,type:'triangle'},{frequency:660,type:'sine'}]);
 await activate(button(page,'Переоткрыть урок'));await maze.getByRole('button',{name:'−6',exact:true}).waitFor();assert.equal((await audio()).tones.length,2,'reconnect/read with prior correct state does not play');
 await activate(toggle);assert.equal(await toggle.getAttribute('aria-pressed'),'false');await activate(button(maze,'−6'));await maze.getByText('Путь пройден!',{exact:true}).waitFor();assert.equal((await audio()).tones.length,2,'muted confirmed answer consumed');
 await activate(button(viewer,'Страница 2'));const safe=viewer.locator('[data-studio-block=safe-quest]');await safe.getByRole('textbox',{name:'Ваш ответ',exact:true}).waitFor();assert.equal(await toggle.getAttribute('aria-pressed'),'false');await activate(toggle);assert.equal(await toggle.getAttribute('aria-pressed'),'true');
 await safe.getByRole('textbox',{name:'Ваш ответ',exact:true}).fill('1');await activate(button(safe,'Проверить ход'));await safe.getByText(/Цифра получена|Получена цифра|Открыто 1 из/).first().waitFor();assert.equal((await audio()).tones.length,3);assert.equal((await audio()).tones[2].type,'sine');
 await activate(button(viewer,'Страница 3'));const detective=viewer.locator('[data-studio-block=error-detective]');await detective.locator('[data-detective-choice=one]').waitFor();await activate(detective.locator('[data-detective-choice=one]'));await detective.getByText(/Проверьте знак/).waitFor();assert.equal((await audio()).tones.length,4);assert.equal((await audio()).tones[3].type,'triangle');
 await activate(button(detective,'Подсказка'));await detective.getByText(/Сравните модули/).waitFor();assert.equal((await audio()).tones.length,4);
 await activate(detective.locator('[data-detective-choice=three]'));await detective.getByText(/Строка найдена/).waitFor();assert.equal((await audio()).tones.length,5);assert.equal((await audio()).tones[4].type,'sine');assert.equal((await audio()).created,1);
 await activate(button(page,'Учитель'));const preview=page.locator('[data-studio-renderer=teacher-preview]');await preview.locator('[data-studio-block=maze]').waitFor();assert.equal(await preview.locator('[data-studio-feedback-toggle]').count(),0);
 await preview.getByRole('textbox',{name:'Ваш ответ',exact:true}).fill('6');await activate(button(preview,'Проверить и пройти'));await preview.getByText('Верно! Путь открыт.',{exact:true}).waitFor();assert.equal((await audio()).tones.length,5,'teacher local verified rubric stays silent');
 await activate(button(page,'Ученик'));await toggle.waitFor();await activate(toggle);assert.equal(await toggle.getAttribute('aria-pressed'),'false');await page.reload();await toggle.waitFor();assert.equal(await toggle.getAttribute('aria-pressed'),'false');assert.deepEqual(await audio(),{created:0,tones:[]});
 assert.deepEqual(errors,[]);console.log('STUDIO_FEEDBACK_BROWSER_PASS '+(keyboard?'KEYBOARD ONLY':'POINTER')+': one persistent toggle, server-shaped verified Maze/Safe/Detective feedback, no replay/hint/teacher preview or muted audio. Synthetic checker and AudioContext only.');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
