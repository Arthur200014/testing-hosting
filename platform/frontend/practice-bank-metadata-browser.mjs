import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
test('owner recovery panel requires exact plan and explicit apply, no network or other writes', {timeout:90000},async()=>{
 const bundled=await build({stdin:{resolveDir:dirname(fileURLToPath(import.meta.url)),loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';
import {PracticeRoute} from './src/cabinet/shared/practice/PracticeRoute';
const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
const manifest='b'.repeat(64),changes=[{taskId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',oldRevision:1,newRevision:2,oldDigest:'c'.repeat(64),newDigest:'d'.repeat(64),removedUnknown:true,added:[{title:'ФИПИ',bankId:'fipi'}]}];
const transport={request:async()=>({tracks:[],banks:[],topics:[]}),readAsset:async()=>{throw Error('not used')}};
window.calls=[];
const sender=async(file,plan,signal,kind)=>{
 window.calls.push({name:file.name,plan,kind});
 const digest=await hash(await file.arrayBuffer());const bound=await hash(new TextEncoder().encode('tas-bank-metadata-plan-v1:'+digest).buffer);
 const bulk=file.name==='bulk.zip'||file.name==='bad-bulk.zip';
 const bulkChanges=Array.from({length:100},(_,i)=>({...changes[0],taskId:'aaaaaaaa-aaaa-4aaa-8aaa-'+String(i).padStart(12,'0'),...(file.name==='bulk.zip'?{evidence:[{type:'exact-pdf-source-attribution-v1',attribution:{corpusMode:'test'},privateContentReviewed:false}]}:{})}));
 const result={archiveSha256:digest,manifestSha256:manifest,result:{manifestDigest:manifest,alreadyCommitted:false,changes:bulk?bulkChanges:changes}};
 if(!plan)return {...result,plan:Math.floor(Date.now()/1000)+':'+bound+':'+manifest+':'+('a'.repeat(64)),expiresAt:new Date(Date.now()+300000).toISOString()};
 return file.name==='tamper.zip'?{...result,result:{...result.result,changes:[{...changes[0],newDigest:'e'.repeat(64)}]}}:result;
};
createRoot(document.getElementById('root')).render(<PracticeRoute role={location.pathname==='/student'?'student':'teacher'} transport={transport} importPackage={sender}/>);
 `},bundle:true,format:'iife',jsx:'automatic',write:false,logLevel:'silent',outdir:'fixture'});
 const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundled.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'';
 const server=createServer((req,res)=>{if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}else if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}else{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:12px;--tas-line:#ddd;--tas-ink:#111;--tas-muted:#444;--tas-accent:#285493;--tas-surface:#fff;--tas-primary:#2c487a;--tas-primary-ink:#fff;--tas-font:16px sans-serif}*{box-sizing:border-box}</style><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
  for(const width of [320,390,768,1440]){
   const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),writes=[],errors=[];
   page.on('request',req=>{if(req.method()!=='GET')writes.push(req.method())});page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+server.address().port);
   const root=page.locator('[data-practice-role=teacher]');
   const panel=root.locator('details').filter({has:root.getByText('Исправление банков задач',{exact:true})});
   await root.getByText('Исправление банков задач',{exact:true}).click();
   await page.getByLabel('Пакет подтверждённых источников').setInputFiles({name:'ok.zip',mimeType:'application/zip',buffer:Buffer.from('synthetic')});
   assert.equal(await page.getByRole('button',{name:'Применить проверенное исправление'}).count(),0);
   await page.getByRole('button',{name:'Проверить источники'}).click();await page.getByText('Проверка завершена. Ничего не изменено.').waitFor();
   assert.deepEqual(await page.evaluate(()=>window.calls.map(x=>[x.kind,x.plan===null])),[['metadata',true]]);
   await page.getByLabel('Пакет подтверждённых источников').setInputFiles({name:'ok2.zip',mimeType:'application/zip',buffer:Buffer.from('changed')});
   assert.equal(await page.getByRole('button',{name:'Применить проверенное исправление'}).count(),0);
   await page.getByRole('button',{name:'Проверить источники'}).click();await page.getByText('Проверка завершена. Ничего не изменено.').waitFor();
   await page.getByRole('button',{name:'Применить проверенное исправление'}).click();await page.getByText(/Банки исправлены/).waitFor();
   assert.deepEqual(await page.evaluate(()=>window.calls.map(x=>[x.kind,x.plan===null])),[['metadata',true],['metadata',true],['metadata',false]]);
   await page.getByLabel('Пакет подтверждённых источников').setInputFiles({name:'tamper.zip',mimeType:'application/zip',buffer:Buffer.from('tamper')});
   await page.getByRole('button',{name:'Проверить источники'}).click();await page.getByText('Проверка завершена. Ничего не изменено.').waitFor();
   await page.getByRole('button',{name:'Применить проверенное исправление'}).click();await page.getByText('Состав изменений не совпадает с подтверждённым.').waitFor();
   if(width===390){
    for(const name of ['bad-bulk.zip','bulk.zip']){
     await page.getByLabel('Пакет подтверждённых источников').setInputFiles({name,mimeType:'application/zip',buffer:Buffer.from(name)});
     await page.getByRole('button',{name:'Проверить источники'}).click();
     if(name==='bad-bulk.zip'){await page.getByText('Сервер не подтвердил точный план исправления.').waitFor();assert.equal(await page.getByRole('button',{name:'Применить проверенное исправление'}).count(),0);}
     else{await page.getByText('Будет создано новых редакций: 100').waitFor();await page.getByText('Проверен только источник. Ответы и решения не проверялись и не изменятся.').waitFor();await page.getByRole('button',{name:'Применить проверенное исправление'}).click();await page.getByText('Источники банков уточнены. Ответы и решения не проверялись и не изменены.').waitFor();}
    }
   }
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   await page.goto('http://127.0.0.1:'+server.address().port+'/student');
   await page.locator('[data-practice-role=student]').waitFor();assert.equal(await page.getByText('Исправление банков задач',{exact:true}).count(),0);
   await page.close();console.log('PASS',width,'plan / explicit apply / invalidation / receipt conflict / student hidden');
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
