// Real React Today workspace, synthetic read-only HTTP responses. No production.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const compiled=await build({entryPoints:[fileURLToPath(new URL('./works-fixture.tsx',import.meta.url))],bundle:true,format:'esm',write:false,outdir:'out',define:{'process.env.NODE_ENV':'"production"'}});
const js=compiled.outputFiles.find(f=>f.path.endsWith('.js')).contents,css=compiled.outputFiles.find(f=>f.path.endsWith('.css')).contents;
const epoch=Date.now(),h=3600000,at=n=>new Date(epoch+n*h).toISOString();
let rows=[
 {id:'late',title:'Просроченная работа',assignedAt:at(-72),deadlineAt:at(-1)},
 {id:'recent',title:'Новая работа',assignedAt:at(-2),deadlineAt:at(48)},
 {id:'hidden',title:'Сданная работа без открытого результата',assignedAt:at(-48),deadlineAt:at(-1),submittedAt:at(-2),scorePercent:null,gradedAt:null},
 {id:'zero',title:'Проверенная работа',assignedAt:at(-72),deadlineAt:at(-24),submittedAt:at(-3),scorePercent:0,gradedAt:at(-1)},
].map(r=>({...r,structured:true,prompt:'Синтетическое условие'}));
let reads=0,unexpectedWrites=0;
const json=(res,x,status=200)=>{res.statusCode=status;res.setHeader('content-type','application/json');res.end(JSON.stringify(x));};
const server=createServer((req,res)=>{
 if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>html{background:#102039;color:white}body{margin:12px}</style><link rel="stylesheet" href="/works.css"><div id="root"></div><script type="module" src="/works.js"></script>');}
 if(req.url==='/works.js'){res.setHeader('content-type','text/javascript');return res.end(js);}
 if(req.url==='/works.css'){res.setHeader('content-type','text/css');return res.end(css);}
 if(req.method!=='GET'){unexpectedWrites++;return json(res,{},409);}
 if(req.url==='/api/v1/homework/native/assignments'){assert.equal(req.headers.authorization,'Bearer synthetic-only');reads++;return json(res,rows);}
 const match=/^\/api\/v1\/homework\/native\/assignments\/([^/]+)\/work$/.exec(req.url);
 if(match){assert.equal(req.headers.authorization,'Bearer synthetic-only');const row=rows.find(r=>r.id===match[1]);if(!row)return json(res,{},404);
 return json(res,{...row,policy:{allowLate:false,allowResubmission:false,reveal:'afterGrading'},attempt:{id:'attempt-'+row.id,version:0,submittedAt:row.submittedAt??null},items:[{itemId:'first',taskId:'task',revision:1,number:6,topic:'Числа',answerKind:'exact',statement:[{type:'text',text:'Вычислите 2+2'}],choices:[],draft:{}}],totalCount:1,completedCount:0});}
 return json(res,{},404);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);
 const summary=page.locator('.tas-student-summary'),latest=page.locator('.tas-student-latest');
 const recent=summary.locator('[data-homework-attention="recent"]'),waiting=latest.locator('[data-homework-attention="result-unavailable"]');
 await recent.waitFor();await waiting.waitFor();
 assert.equal(await summary.count(),1);assert.equal(await latest.count(),1);
 assert.match(await summary.locator('.tas-student-priority').innerText(),/Просрочено/);
 assert.match(await recent.innerText(),/Назначено за последние сутки: Новая работа/);
 assert.match(await waiting.innerText(),/итог пока недоступен/);
 assert.doesNotMatch(await waiting.innerText(),/На проверке/);
 assert.match(await latest.innerText(),/0%/);
 await recent.press('Enter');await page.waitForFunction(()=>document.activeElement?.id==='student-work-recent');
 await latest.getByRole('button',{name:'Открыть сданную работу Сданная работа без открытого результата'}).click();
 await page.waitForFunction(()=>document.activeElement?.id==='student-work-hidden');
 for(const width of [320,375,390,768,1440]){
  await page.setViewportSize({width,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'horizontal overflow '+width);
  assert.ok((await recent.boundingBox()).height>=44,'touch size '+width);
 }
 // Existing authenticated refresh is authoritative. The old pending result is
 // now visibly graded, and the recent assignment has aged out of the window.
 rows=rows.map(row=>row.id==='hidden'?{...row,scorePercent:100,gradedAt:at(0)}:row.id==='recent'?{...row,assignedAt:at(-48)}:row);
 await page.getByRole('button',{name:'Обновить',exact:true}).click();
 await recent.waitFor({state:'detached'});await waiting.waitFor({state:'detached'});
 assert.match(await latest.innerText(),/100%/);
 assert.equal(unexpectedWrites,0);assert.ok(reads>=2);assert.deepEqual(errors,[]);
 console.log('PASS homework Today attention: priority, recent, hidden result, zero/visible grade, exact focus, five viewports, read-only refresh');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
