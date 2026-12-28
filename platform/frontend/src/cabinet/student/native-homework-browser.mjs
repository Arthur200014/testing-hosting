// Real React StudentWorksRoute / synthetic isolated HTTP, never production.
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const emitted=await build({entryPoints:[fileURLToPath(new URL('./works-fixture.tsx',import.meta.url))],bundle:true,format:'esm',write:false,outdir:'out',define:{'process.env.NODE_ENV':'"production"'}});
const js=emitted.outputFiles.find(f=>f.path.endsWith('.js')).contents,css=emitted.outputFiles.find(f=>f.path.endsWith('.css')).contents;
const id='11111111-1111-4111-8111-111111111111',deadlineAt=new Date(Date.now()+3600000).toISOString();
const work={id,title:'Шины: домашняя работа',deadlineAt,policy:{allowLate:false,allowResubmission:true,reveal:'afterSubmission',timerMinutes:1},attempt:{id:'22222222-2222-4222-8222-222222222222',version:0,startedAt:null,submittedAt:null,expiresAt:null},completedCount:0,totalCount:2,items:[{itemId:'first',taskId:'a',revision:1,number:6,topic:'Шины',statement:[{type:'text',text:'Найдите значение:'},{type:'math',latex:'\\frac{3}{2}'}],sharedStatement:[{type:'text',text:'Общее условие: диаметр шины в мм.'}],answerKind:'exact',choices:null,draft:{}},{itemId:'second',taskId:'b',revision:1,number:6,topic:'Шины',statement:[{type:'text',text:'Выберите правильное значение.'}],sharedStatement:[{type:'text',text:'Общее условие: диаметр шины в мм.'}],answerKind:'choice',choices:['2','3'],draft:{}}]};
let operation=null,replayed=false,submissions=0,failFirst=true,startRequests=0,expireOnDraft=false;
const json=(res,x,status=200)=>{res.statusCode=status;res.setHeader('content-type','application/json');res.end(JSON.stringify(x));};
const body=async(req)=>{let b='';for await(const c of req)b+=c;return JSON.parse(b);};
const server=createServer(async(req,res)=>{
 if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>html{background:#102039;color:white}body{margin:12px}</style><link rel="stylesheet" href="/works.css"><div id="root"></div><script type="module" src="/works.js"></script>');}
 if(req.url==='/works.js'){res.setHeader('content-type','text/javascript');return res.end(js);}
 if(req.url==='/works.css'){res.setHeader('content-type','text/css');return res.end(css);}
 if(req.url==='/api/v1/homework/native/assignments')return json(res,[{id,title:work.title,prompt:'',deadlineAt,submittedAt:work.attempt.submittedAt,structured:true},{id:'legacy',title:'Старое задание',prompt:'Обычное',deadlineAt}]);
 if(req.url==='/api/v1/homework/native/assignments/'+id+'/work')return json(res,work);
 if(req.url==='/api/v1/homework/native/assignments/'+id+'/start'){const data=await body(req);assert(data.operationId);startRequests++;assert.equal(work.attempt.startedAt,null);work.attempt.startedAt=new Date().toISOString();work.attempt.expiresAt=new Date(Date.now()+60000).toISOString();work.attempt.version++;return json(res,{code:'attempt_unavailable'},409);}
 if(req.url==='/api/v1/homework/native/assignments/'+id+'/draft'){
  assert.equal(req.method,'PUT');const data=await body(req);
  if(operation&&data.operationId===operation.operationId){assert.deepEqual(data,operation);replayed=true;return json(res,{version:work.attempt.version});}
  assert.equal(data.version,work.attempt.version);assert.equal(work.attempt.submittedAt,null);
  if(expireOnDraft){expireOnDraft=false;work.attempt.expiresAt=new Date(Date.now()-100).toISOString();return json(res,{code:'attempt_version_or_time'},409);}
  const item=work.items.find(i=>i.itemId===data.itemId);assert(item);
  item.draft={...item.draft,...('answer'in data?{answer:data.answer}:{}),...('drawing'in data?{drawing:data.drawing}:{})};work.attempt.version++;
  work.completedCount=work.items.filter(i=>i.draft.answer||i.draft.drawing?.strokes?.length).length;operation=data;
  if(failFirst){failFirst=false;return json(res,{message:'network simulation'},503);}return json(res,{version:work.attempt.version});
 }
 if(req.url==='/api/v1/homework/native/assignments/'+id+'/submit'){
  const data=await body(req);assert.equal(data.version,work.attempt.version);assert.equal(work.items[1].draft.answer,undefined);submissions++;work.attempt.submittedAt=new Date().toISOString();work.items[0].result={correct:true,solution:[{title:'Решение',blocks:[{type:'text',text:'Разбор после сдачи'}]}]};return json(res,{submittedAt:work.attempt.submittedAt});
 }
 return json(res,[]);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1366,height:850},reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 await page.getByText('Таймер запустится после подтверждения.',{exact:false}).waitFor();
 await page.getByTestId('native-homework-open').click();
 await page.getByTestId('native-homework-workspace').waitFor();
 await page.getByRole('button',{name:'Начать работу',exact:true}).waitFor();assert.equal(startRequests,0);
 const meter=page.getByRole('progressbar',{name:'Прогресс работы'});assert.equal(await meter.getAttribute('value'),'0');assert.equal(await meter.getAttribute('max'),'2');
 await page.getByRole('button',{name:'Начать работу',exact:true}).click();
 await page.getByTestId('native-homework-answer').fill('1,5');assert.equal(startRequests,1);
 await page.getByRole('heading',{name:'Задание 1 из 2 · №6'}).waitFor();
 const first=page.getByRole('button',{name:'Задание 1 из 2, номер 6, заполнено'}),second=page.getByRole('button',{name:'Задание 2 из 2, номер 6, не заполнено'});
 assert.equal(await first.getAttribute('aria-current'),'step');assert.equal(await second.count(),1);assert.equal(await meter.getAttribute('value'),'1');
 await page.getByRole('button',{name:'Повторить сохранение'}).waitFor();
 await page.getByRole('button',{name:'Повторить сохранение'}).click();
 await page.getByTestId('native-homework-save-state').filter({hasText:'Черновик сохранён'}).waitFor();
 assert(replayed);
 assert.equal(await page.locator('math').count(),1);
 assert.equal(await page.getByText('Разбор после сдачи').count(),0);
 const svg=page.getByTestId('native-homework-board').locator('svg[tabindex]');
 await svg.focus();await page.keyboard.press('Space');await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowDown');await page.keyboard.press('Space');
 await page.waitForFunction(()=>document.querySelector('[data-testid=native-homework-save-state]')?.textContent==='Черновик сохранён');
 assert(work.items[0].draft.drawing.strokes.length===1);
 // Draw a distant second stroke. Erase by actual pointer coordinates, undo, then verify keyboard and cancel.
 for(let j=0;j<12;j++)await page.keyboard.press('ArrowDown');
 await page.keyboard.press('Space');await page.keyboard.press('ArrowRight');await page.keyboard.press('Space');
 await page.getByTestId('native-homework-save-state').filter({hasText:'Черновик сохранён'}).waitFor();
 assert.equal(work.items[0].draft.drawing.strokes.length,2);
 const original=JSON.stringify(work.items[0].draft.drawing.strokes);
 await page.getByRole('button',{name:'Ластик'}).click();assert.equal(await page.getByRole('button',{name:'Ластик'}).getAttribute('aria-pressed'),'true');
 await svg.scrollIntoViewIfNeeded();const point=await svg.evaluate(el=>{const p=new DOMPoint(515,430).matrixTransform(el.getScreenCTM());return {x:p.x,y:p.y};});
 await page.mouse.click(point.x,point.y);await page.getByTestId('native-homework-save-state').filter({hasText:'Черновик сохранён'}).waitFor();
 assert.equal(work.items[0].draft.drawing.strokes.length,1);assert.equal(await page.locator('[data-studio-ink]').count(),1);
 await page.getByRole('button',{name:'Отменить действие'}).click();await page.getByTestId('native-homework-save-state').filter({hasText:'Черновик сохранён'}).waitFor();
 assert.equal(JSON.stringify(work.items[0].draft.drawing.strokes),original);
 await svg.focus();await page.keyboard.press('Space');await page.getByTestId('native-homework-save-state').filter({hasText:'Черновик сохранён'}).waitFor();assert.equal(work.items[0].draft.drawing.strokes.length,1);
 await page.getByRole('button',{name:'Отменить действие'}).click();await page.getByTestId('native-homework-save-state').filter({hasText:'Черновик сохранён'}).waitFor();assert.equal(JSON.stringify(work.items[0].draft.drawing.strokes),original);
 await svg.scrollIntoViewIfNeeded();const p2=await svg.evaluate(el=>{const p=new DOMPoint(515,430).matrixTransform(el.getScreenCTM());return {x:p.x,y:p.y};});
 await page.mouse.move(p2.x,p2.y);await page.mouse.down();await page.waitForFunction(()=>document.querySelectorAll('[data-studio-ink]').length===1);await svg.dispatchEvent('pointercancel',{pointerId:1});await page.mouse.up();await page.waitForFunction(()=>document.querySelectorAll('[data-studio-ink]').length===2);assert.equal(JSON.stringify(work.items[0].draft.drawing.strokes),original);
 await page.getByRole('button',{name:'Очистить',exact:true}).click();await page.getByTestId('native-homework-save-state').filter({hasText:'Черновик сохранён'}).waitFor();assert.equal(work.items[0].draft.drawing.strokes.length,0);
 await page.getByRole('button',{name:'Отменить действие'}).click();await page.getByTestId('native-homework-save-state').filter({hasText:'Черновик сохранён'}).waitFor();assert.equal(JSON.stringify(work.items[0].draft.drawing.strokes),original);
 await page.getByRole('button',{name:'Карандаш'}).click();
 await page.getByRole('button',{name:'+ Лист'}).click();await page.getByText('Поле для решения · лист 2 из 2').waitFor();
 await page.getByTestId('native-homework-board').locator('svg[tabindex]').focus();await page.keyboard.press('Space');await page.keyboard.press('ArrowRight');await page.keyboard.press('Space');
 await page.waitForFunction(()=>document.querySelector('[data-testid=native-homework-save-state]')?.textContent==='Черновик сохранён');assert.equal(work.items[0].draft.drawing.pages[0].strokes.length,1);
 await page.setViewportSize({width:390,height:844});
 await page.getByTestId('native-homework-next').scrollIntoViewIfNeeded();
 await page.getByTestId('native-homework-next').click();await page.getByText('Выберите правильное значение.').waitFor();
 await page.waitForFunction(()=>{const h=document.querySelector('.native-hw-task h2');const r=h?.getBoundingClientRect();return !!r&&r.top>=0&&r.bottom<=innerHeight;});
 await page.getByRole('heading',{name:'Задание 2 из 2 · №6'}).waitFor();assert.equal(await second.getAttribute('aria-current'),'step');
 assert.equal(await page.getByText('Общее условие: диаметр шины в мм.').count(),1);
 await page.getByTestId('native-homework-board').locator('svg[tabindex]').focus();await page.keyboard.press('Space');await page.keyboard.press('ArrowRight');await page.keyboard.press('Space');
 await page.getByTestId('native-homework-save-state').filter({hasText:'Черновик сохранён'}).waitFor();
 assert.equal(work.items[1].draft.answer,undefined);assert(work.items[1].draft.drawing.strokes.length);await page.getByText('Без ответа: 1. Можно отправить работу частично.').waitFor();
 await page.getByRole('button',{name:'‹ К заданиям'}).click();
 await page.getByText('Таймер запущен до',{exact:false}).waitFor();assert.equal(await page.getByText('Таймер запустится после подтверждения.',{exact:false}).count(),0);
 work.attempt.expiresAt=new Date(Date.now()+12000).toISOString();
 await page.getByTestId('native-homework-open').click();
 await page.locator('[data-item-id="second"][aria-current="step"]').waitFor();
 await page.locator('[data-item-id="first"]').click();
 await page.getByTestId('native-homework-answer').waitFor();
 assert.equal(await page.getByTestId('native-homework-answer').inputValue(),'1,5');
 assert.equal(await page.locator('[data-studio-ink]').count(),2);assert.equal(JSON.stringify(work.items[0].draft.drawing.strokes),original);assert.equal(startRequests,1);
 expireOnDraft=true;await page.getByTestId('native-homework-answer').fill('999');
 await page.getByRole('button',{name:'Использовать сохранённые ответы'}).waitFor();
 assert.equal(await page.getByTestId('native-homework-submit').isDisabled(),true);
 await page.getByRole('button',{name:'Использовать сохранённые ответы'}).click();
 await page.waitForFunction(()=>document.querySelector('[data-testid=native-homework-answer]')?.value==='1,5');
 assert.equal(await page.getByTestId('native-homework-submit').textContent(),'Сдать сохранённые ответы');
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 await page.getByTestId('native-homework-submit').click();
 await page.getByTestId('native-homework-result').waitFor();
 await page.getByText('Разбор после сдачи').waitFor();
 assert.equal(await page.getByTestId('native-homework-answer').getAttribute('readonly'),'');
 await page.getByRole('button',{name:'Потренироваться отдельно'}).click();
 await page.getByTestId('native-homework-answer').fill('123');
 await page.getByRole('button',{name:'Вернуться к сданной работе'}).click();
 assert.equal(await page.getByTestId('native-homework-answer').inputValue(),'1,5');
 assert.equal(submissions,1);assert.equal(work.items[0].draft.answer,'1,5');assert.deepEqual(errors,[]);
 console.log('native student work PASS: exact operation replay, MathML, keyboard ink, pointer and keyboard stroke erasing/undo, cancel, clear/undo, shared condition, reload, partial official submit, reveal, immutable training, concurrent start adoption, board-only unanswered, timer frozen recovery, distinct same-exam-number navigation, honest timer card, mobile footer focus and no overflow');
}finally{await browser.close();await new Promise(r=>server.close(r));}
