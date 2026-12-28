import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));
const out=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';
import {TeacherAuthEntry} from './src/cabinet/teacher/auth-entry/teacher-auth-entry';
const actions={signIn:async()=>({kind:'error',message:'Синтетическая ошибка входа'}),register:async()=>({kind:'cancelled'}),claim:async()=>({kind:'cancelled'}),acceptInvitation:async()=>({kind:'cancelled'})};
createRoot(document.getElementById('root')).render(<TeacherAuthEntry scopeKey="synthetic" phase="sign-in" actions={actions} onRestoreRetry={()=>{}} canCommit={()=>true}/>);
`},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'}});
const js=out.outputFiles.find(x=>x.path.endsWith('.js')).contents,css=out.outputFiles.find(x=>x.path.endsWith('.css')).contents;
const paths=new Map([['/','index.html'],['/landing.css','landing.css'],['/landing.mjs','landing.mjs'],['/ui-motion.mjs','ui-motion.mjs'],['/design-tokens.css','design-tokens.css']]);
const server=createServer(async(req,res)=>{
  if(req.url==='/auth.js'){res.writeHead(200,{'content-type':'application/javascript'});res.end(js);return;}
  if(req.url==='/auth.css'){res.writeHead(200,{'content-type':'text/css'});res.end(css);return;}
  if(req.url==='/auth'){res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:0}</style><link rel="stylesheet" href="/auth.css"><div id="root"></div><script src="/auth.js"></script>');return;}
  const path=paths.get(req.url);
  if(!path){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'content-type':path.endsWith('.css')?'text/css':path.endsWith('.mjs')?'application/javascript':'text/html'});
  res.end(await readFile(new URL('../'+path,import.meta.url)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
 const base='http://127.0.0.1:'+server.address().port;
 for(const width of [320,390,768,1440]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'no-preference'});
  const faults=[];page.on('pageerror',e=>faults.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  await page.addInitScript(()=>{window.motionCalls=[];const original=Element.prototype.animate;Element.prototype.animate=function(frames,opts){window.motionCalls.push({tag:this.tagName,id:this.id,frames,opts});return original.call(this,frames,opts);};});
  const calls=()=>page.evaluate(()=>window.motionCalls);
  const noOverflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
  await page.goto(base+'/auth');
  assert(await noOverflow(),'auth overflow at '+width);
  if(process.env.TAS_ENTRY_SCREEN_DIR&&(width===390||width===1440))await page.screenshot({path:process.env.TAS_ENTRY_SCREEN_DIR+'/auth-'+width+'.png',fullPage:true});
  assert.equal((await calls()).length,0,'auth initial render animation');
  await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
  await page.getByRole('heading',{name:'Создайте аккаунт преподавателя'}).waitFor();
  assert.equal((await calls()).filter(x=>x.tag==='H1').length,1);
  assert.equal(await page.getByLabel('Ваша почта').evaluate(e=>e===document.activeElement),true);
  await page.getByRole('button',{name:'Вернуться ко входу',exact:true}).click();
  await page.getByRole('button',{name:'Войти по приглашению',exact:true}).click();
  assert(await noOverflow(),'invite overflow at '+width);
  assert.equal((await calls()).filter(x=>x.tag==='H1').length,3);
  assert.equal(await page.locator('h1').evaluate(e=>e.getAnimations().length)<=1,true);
  await page.getByRole('button',{name:'Вернуться ко входу',exact:true}).focus();
  await page.keyboard.press('Enter');
  assert.equal((await calls()).filter(x=>x.tag==='H1').length,3,'keyboard animation');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
  assert.equal((await calls()).filter(x=>x.tag==='H1').length,3,'reduced motion animation');
  await page.getByRole('button',{name:'Вернуться ко входу',exact:true}).click();
  await page.getByLabel('Почта преподавателя',{exact:true}).fill('test@example.invalid');
  await page.getByLabel('Пароль',{exact:true}).fill('synthetic-only-password');
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  await page.getByRole('alert').waitFor();
  assert.equal(await page.getByLabel('Пароль',{exact:true}).inputValue(),'');
  assert.equal(await page.getByRole('alert').evaluate(e=>e===document.activeElement),true);
  await page.goto(base+'/');
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert(await noOverflow(),'landing overflow at '+width);
  await page.locator('.event').first().click();
  assert.equal(await page.locator('.event[aria-pressed=true]').count(),1);
  assert.equal(await page.locator('#lesson-detail strong').textContent(),'Подготовка к ОГЭ');
  const summary=page.locator('.question-list summary').first();
  await summary.click();
  await summary.locator('..').evaluate(e=>e.open).then(v=>assert(v));
  await summary.click();
  await summary.locator('..').evaluate(e=>e.open).then(v=>assert(!v));
  await summary.focus();await page.keyboard.press('Enter');
  assert.equal(await summary.locator('..').evaluate(e=>e.open),true);
  assert.equal(await summary.locator('..').locator('p').evaluate(e=>e.getAnimations().length),0);
  await page.emulateMedia({reducedMotion:'reduce'});await summary.click();await summary.click();
  assert.equal(await summary.locator('..').locator('p').evaluate(e=>e.getAnimations().length),0);
  assert(await noOverflow(),'landing post-interaction overflow at '+width);
  assert.deepEqual(faults,[]);
  if(process.env.TAS_ENTRY_SCREEN_DIR&&(width===390||width===1440))await page.screenshot({path:process.env.TAS_ENTRY_SCREEN_DIR+'/landing-'+width+'.png',fullPage:true});
  await page.close();
 }
 console.log('PASS public entry motion: actual teacher form steps, pointer-only heading motion and cancellation, keyboard and reduced static, preserved focus and validation, landing calendar and FAQ native disclosure, no overflow at 320/390/768/1440.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
