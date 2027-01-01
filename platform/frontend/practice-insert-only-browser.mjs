import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const frontend=process.env.TAS_FRONTEND_DIR||dirname(fileURLToPath(import.meta.url));
const require=createRequire(resolve(frontend,'package.json'));
const {chromium}=require(process.env.TAS_PLAYWRIGHT||'playwright');
const {build}=require('esbuild');
test('owner insert-only package requires exact plan count and shape, no network writes',{timeout:90000},async()=>{
 const bundled=await build({stdin:{resolveDir:frontend,loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';
import {PracticeRoute} from './src/cabinet/shared/practice/PracticeRoute';
const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
const manifest='b'.repeat(64),transport={request:async(path,opts)=>{if(path==='practice/bank-metadata/identity/inspect'){window.inspectCalls++;return {schema:'tas-bank-identity-snapshot-v1',aliasBankId:'profimatika',canonicalBankId:'bank-zadach-profimatika',rawLabel:'Профиматика',legacyMemberships:[{sourceId:'verified'}],sourceCardUrl:'https://bank-zadach.ru/task/proof',scopeAdmissible:true,active:false,registered:false,aliasRevision:0,ambiguousRelations:0,snapshotDigest:'c'.repeat(64),canonicalScope:{latestTasks:11,membershipRows:13,verifiedLatestCards:9}};}window.catalogCalls++;return {tracks:[],banks:[],topics:[]}},readAsset:async()=>{throw Error('not used')}};
window.calls=[];window.inspectCalls=0;window.catalogCalls=0;let registered=false;
const sender=async(file,plan,signal,kind,descriptor)=>{
 if(kind==='source'){const pdfSha256=await hash(await file.arrayBuffer()),descriptorSha256=await hash(await descriptor.arrayBuffer());const official=file.name.startsWith('official'),source={pdfSha256,pdfBytes:file.size,title:'QA original',edition:'2027',exam:'ЕГЭ (профильный уровень) 2027',physicalPages:1,...(official?{sourceKind:'official-public-exam-document',sourceIndexKind:'native-official-public-task-v1',representation:'native-pdf',officialFipiPerCardIdentityVerified:false,officialPublic:{sourceDocumentUrl:'https://doc.fipi.ru/ege/demoversii-specifikacii-kodifikatory/2027/ma_11_2027.zip',sourceZipSha256:'c'.repeat(64),zipMember:'qa.pdf',documentKind:'official-demonstration-variant',year:2027}}:{sourceKind:'authorial-task-collection',sourceIndexKind:'native-authorial-task-v1'})};const result={source,descriptorSha256,bankId:(official&&file.name!=='official-wrong.pdf'?'official-public-pdf-sha256:':'user-pdf-sha256:')+pdfSha256};if(plan){window.sourceApplied=true;window.sourceAppliedBank=result.bankId;return {...result,originalBytesVerified:true};}return {...result,canApply:true,alreadyRegistered:false,plan:Math.floor(Date.now()/1000)+':'+pdfSha256+':'+descriptorSha256+':'+('a'.repeat(64)),expiresAt:new Date(Date.now()+300000).toISOString()};}

 window.calls.push({name:file.name,plan});
 const archiveSha256=await hash(await file.arrayBuffer());const exactRetry=file.name==='replay.zip';
 const summary={tasks:7,variants:file.name==='variant.zip'?1:0,skills:file.name==='skill.zip'?1:0,assets:1,assetBytes:87733,quarantined:0,manual:0,withoutSolutions:0,alreadyCommitted:exactRetry};
 const result={archiveSha256,manifestSha256:manifest,summary};
 const registration=file.name==='author.zip'&&!registered,malformed=file.name==='author-invalid.zip';
 if(plan){if(registration){registered=true;return {...result,authorReviewRegistered:true};}return result;}
 const newUniqueBytes=exactRetry?0:87733,existingBytes=100000,projectedBytes=existingBytes+newUniqueBytes,cap=1000000;
 const planResult={...result,plan:Math.floor(Date.now()/1000)+':'+archiveSha256+':'+manifest+':'+('a'.repeat(64)),expiresAt:new Date(Date.now()+300000).toISOString(),assetsWritable:true,assetBudget:{existingBytes,newUniqueBytes,projectedBytes,remainingBytes:cap-projectedBytes,fits:true},budgetAllowsApply:true,exactRetry,maxTotalPracticeAssetBytes:cap};
 if(registration)return {...planResult,insertOnly:true,insertTaskCount:7,authorReviewRegistrationRequired:true,assetsWritable:false};
 if(malformed)return {...planResult,insertOnly:false,insertTaskCount:null,authorReviewRegistrationRequired:true};
 return file.name==='normal.zip'?{...planResult,insertOnly:false,insertTaskCount:null}:{...planResult,insertOnly:true,insertTaskCount:exactRetry?0:file.name==='count.zip'?6:7};
};
createRoot(document.getElementById('root')).render(<PracticeRoute role={location.pathname==='/student'?'student':'teacher'} transport={transport} importPackage={sender}/>);
 `},bundle:true,format:'iife',jsx:'automatic',write:false,logLevel:'silent',outdir:'fixture'});
 const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundled.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'';
 const server=createServer((req,res)=>{if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}else if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}else{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:12px;--tas-line:#ddd;--tas-ink:#111;--tas-muted:#444;--tas-accent:#285493;--tas-surface:#fff;--tas-primary:#2c487a;--tas-primary-ink:#fff;--tas-font:16px sans-serif}*{box-sizing:border-box}</style><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
  for(const width of [320,1440]){
   const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),writes=[],errors=[];
   page.on('request',req=>{if(req.method()!=='GET')writes.push(req.method())});page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+server.address().port);
   const root=page.locator('[data-practice-role=teacher]');
   await root.getByText('Импорт материалов',{exact:true}).click();
   const apply=page.getByRole('button',{name:'Сохранить проверенный пакет'});
   async function load(name){await page.getByLabel('ZIP с подготовленным пакетом').setInputFiles({name,mimeType:'application/zip',buffer:Buffer.from(name)});assert.equal(await apply.count(),0);await page.getByRole('button',{name:'Проверить пакет'}).click();}
   await load('ok.zip');await page.getByText(/Только новые задачи: 7/).waitFor();assert.equal(await apply.isEnabled(),true);
   for(const name of ['count.zip','variant.zip','skill.zip']){await load(name);await page.getByText('Сервер не подтвердил режим добавления задач.').waitFor();assert.equal(await apply.count(),0);}
   await load('replay.zip');await page.getByText(/Только новые задачи: 0/).waitFor();assert.equal(await apply.isEnabled(),true);
   await load('normal.zip');await page.getByText('Пакет проверен. Изменения ещё не внесены.').waitFor();assert.equal(await apply.isEnabled(),true);assert.equal(await page.getByText(/Только новые задачи:/).count(),0);
   assert.deepEqual(await page.evaluate(()=>window.calls.map(x=>[x.name,x.plan===null])),['ok.zip','count.zip','variant.zip','skill.zip','replay.zip','normal.zip'].map(x=>[x,true]));
   await load('author-invalid.zip');await page.getByText('Сервер не подтвердил регистрацию источника.').waitFor();assert.equal(await page.getByRole('button',{name:'Подтвердить проверку источника'}).count(),0);
   await load('author.zip');const registrationButton=page.getByRole('button',{name:'Подтвердить проверку источника'});await registrationButton.waitFor();assert.equal(await registrationButton.isEnabled(),true);assert.equal(await apply.count(),0);const catalogCount=await page.evaluate(()=>window.catalogCalls);await registrationButton.click();await page.getByText('Источник зарегистрирован. Задачи ещё не добавлены. Проверьте пакет повторно.').waitFor();assert.equal(await page.evaluate(()=>window.catalogCalls),catalogCount);assert.equal(await apply.count(),0);
   await page.getByRole('button',{name:'Проверить пакет'}).click();await apply.waitFor();await apply.click();await page.getByText('Пакет сохранён.').waitFor();await page.waitForFunction(count=>window.catalogCalls>count,catalogCount);
   await root.getByText('Сверка принадлежности банка «Профиматика»',{exact:true}).click();await page.getByRole('button',{name:'Проверить идентификаторы банка'}).click();await page.getByText('Проверено. Банк не изменён.').waitFor();assert.equal(await page.evaluate(()=>window.inspectCalls),1);assert.equal(await root.getByText('Исходная карточка: https://bank-zadach.ru/task/proof').count(),1);assert.equal(await root.getByRole('button',{name:'Скачать снимок для сверки'}).count(),1);
   await root.getByText('Оригинальные источники PDF',{exact:true}).click();await page.getByLabel('Оригинальный PDF').setInputFiles({name:'source.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic %%EOF')});await page.getByLabel('Описание источника JSON').setInputFiles({name:'source.json',mimeType:'application/json',buffer:Buffer.from('{}')});assert.equal(await page.getByRole('button',{name:'Сохранить оригинал'}).count(),0);await page.getByRole('button',{name:'Проверить оригинал'}).click();await page.getByRole('button',{name:'Сохранить оригинал'}).waitFor();assert.equal(await page.evaluate(()=>window.sourceApplied),undefined);const beforeOriginal=await page.evaluate(()=>window.catalogCalls);await page.getByRole('button',{name:'Сохранить оригинал'}).click();await page.getByText('Оригинал сохранён и проверен. Задачи не добавлены.').waitFor();assert.equal(await page.evaluate(()=>window.sourceApplied),true);assert.equal(await page.evaluate(()=>window.catalogCalls),beforeOriginal);
   await page.getByLabel('Оригинальный PDF').setInputFiles({name:'official-wrong.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic official wrong %%EOF')});await page.getByRole('button',{name:'Проверить оригинал'}).click();await page.getByText('Источник не подтверждён сервером.').waitFor();assert.equal(await page.getByRole('button',{name:'Сохранить оригинал'}).count(),0);
   await page.getByLabel('Оригинальный PDF').setInputFiles({name:'official.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic official %%EOF')});await page.getByRole('button',{name:'Проверить оригинал'}).click();await page.getByRole('button',{name:'Сохранить оригинал'}).waitFor();await page.getByRole('button',{name:'Сохранить оригинал'}).click();await page.getByText('Оригинал сохранён и проверен. Задачи не добавлены.').waitFor();assert.match(await page.evaluate(()=>window.sourceAppliedBank),/^official-public-pdf-sha256:/);assert.equal(await page.evaluate(()=>window.catalogCalls),beforeOriginal);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   await page.goto('http://127.0.0.1:'+server.address().port+'/student');
   await page.locator('[data-practice-role=student]').waitFor();assert.equal(await page.getByText('Импорт материалов',{exact:true}).count(),0);assert.equal(await page.getByText('Сверка принадлежности банка «Профиматика»',{exact:true}).count(),0);assert.equal(await page.getByText('Оригинальные источники PDF',{exact:true}).count(),0);
   await page.close();console.log('PASS',width,'7 new / wrong count and mixed shape rejected / replay 0 / ordinary unchanged / student hidden');
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
