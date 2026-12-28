import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));
const out=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';
import {TeacherAuthEntry} from './src/cabinet/teacher/auth-entry/teacher-auth-entry';
import {StudentEntry} from './src/cabinet/student/entry';
import {StudentRepresentative} from './src/cabinet/student/representative';
import {AppearanceProvider} from './src/appearance';
import '../tas-experience.css';
const wait=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
const actions={signIn:async fields=>{await wait(1050);return fields.workspace?{kind:'error',message:'Демонстрационный результат: вход не выполняется'}:{kind:'workspace-choices',rows:[{slug:'учебная-группа',role:'owner'},{slug:'демонстрация',role:'teacher'}]};},register:async fields=>{await wait(1050);return {kind:'show-login',email:fields.email,message:'Демонстрация: возврат к форме входа'};},claim:async()=>({kind:'cancelled'}),acceptInvitation:async()=>({kind:'cancelled'})};
const studentAdapter={preview:async()=>{await wait(150);return {kind:'group',title:'Демонстрационный класс',teacherDisplayName:'Преподаватель',personal:false,canRegister:true};},restore:async()=>null,login:async()=>{await wait(1050);return {id:'sample',workspaceId:'synthetic',displayName:'Ученица'};},register:async()=>{await wait(1050);return {kind:'group',classId:'sample',status:'approved'};},accept:async()=>({kind:'group',classId:'sample',status:'approved'}),complete:async()=>{},signOut:async()=>{},reset:()=>{}};
const representativeAdapter={hasSession:()=>false,accept:async()=>{await wait(1050);},read:async()=>{await wait(150);return {classTitle:'Демонстрационный класс',studentName:'Ученик',lessons:[{title:'Пробное занятие',lessonAt:'2026-12-20T14:00:00Z',attendance:'Present'}]};},logout:async()=>{await wait(1050);},reset:()=>{}};
const role=new URLSearchParams(location.search).get('role');
const content=role==='student'?<StudentEntry adapter={studentAdapter} initialHash={'#invite='+'a'.repeat(64)} scrubInviteHash={()=>{}} openRepresentative={()=>{}}/>:
 role==='representative'?<StudentRepresentative adapter={representativeAdapter} initialHash="" scrubHash={()=>{}} openStudentEntry={()=>{}}/>:
 <TeacherAuthEntry scopeKey="synthetic" phase="sign-in" actions={actions} onRestoreRetry={()=>{}} canCommit={()=>true}/>;
createRoot(document.getElementById('root')).render(<AppearanceProvider accountId={null} backgroundActive={false}>{content}</AppearanceProvider>);
`},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent',loader:{'.woff2':'dataurl'},define:{'process.env.NODE_ENV':'"production"'}});
const js=out.outputFiles.find(x=>x.path.endsWith('.js')).contents,css=out.outputFiles.find(x=>x.path.endsWith('.css')).contents;
const paths=new Map([['/','index.html'],['/landing.css','landing.css'],['/landing.mjs','landing.mjs'],['/ui-motion.mjs','ui-motion.mjs'],['/design-tokens.css','design-tokens.css']]);
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://fixture.invalid').pathname;
  if(path==='/auth.js'){res.writeHead(200,{'content-type':'application/javascript'});res.end(js);return;}
  if(path==='/auth.css'){res.writeHead(200,{'content-type':'text/css'});res.end(css);return;}
  if(path==='/auth'){res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:0}</style><link rel="stylesheet" href="/auth.css"><div id="root"></div><script src="/auth.js"></script>');return;}
  const file=paths.get(path);if(!file){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'content-type':file.endsWith('.css')?'text/css':file.endsWith('.mjs')?'application/javascript':'text/html'});res.end(await readFile(new URL('../'+file,import.meta.url)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
const record=process.env.TAS_ENTRY_RECORD_DIR;
if(record)await mkdir(record,{recursive:true});
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
 const base='http://127.0.0.1:'+server.address().port;
 async function scenario(width,name,body){
  const capture=record&&width===1000;
  const context=await browser.newContext({viewport:{width,height:800},reducedMotion:'no-preference',...(capture?{recordVideo:{dir:record,size:{width,height:800}}}:{})});
  const page=await context.newPage();const faults=[];page.on('pageerror',e=>faults.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  await page.addInitScript(()=>{
   window.motionSamples=[];const original=Element.prototype.animate;
   Element.prototype.animate=function(frames,opts){
    const sample={tag:this.tagName,id:this.id,frames,opts,matrices:[]};window.motionSamples.push(sample);
    const animation=original.call(this,frames,opts),node=this;
    const tick=()=>{const t=getComputedStyle(node).transform; if(t.startsWith('matrix('))sample.matrices.push(Number(t.slice(7,-1).split(',')[5]));if(animation.playState==='running'||animation.playState==='pending')requestAnimationFrame(tick);};
    requestAnimationFrame(tick);return animation;
   };
  });
  const callCount=()=>page.evaluate(()=>window.motionSamples.length);
  const pause=()=>capture?page.waitForTimeout(650):Promise.resolve(); // recording readability only
  const noOverflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
  const rise=async(tag,min=5)=>{
   await page.waitForFunction(({tag,min})=>window.motionSamples.some(x=>x.tag===tag&&x.matrices.some(y=>y>=min)),{tag,min});
   await page.waitForFunction(tag=>!Array.from(document.querySelectorAll(tag)).some(e=>e.getAnimations().length),tag.toLowerCase());
  };
  await body({page,pause,rise,callCount,noOverflow});assert(await noOverflow(),name+' overflow at '+width);assert.deepEqual(faults,[]);
  await context.close();
  if(capture)await page.video().saveAs(join(record,name+'.webm'));
 }
 // Test the ordinary form/navigation flow at mobile and desktop. The recorded
 // pass uses identical production component code and synthetic, local data.
 for(const width of (process.env.TAS_ENTRY_WIDTHS?.split(',').map(Number)??[320,390,768,1000,1440])){
  await scenario(width,'teacher-entry',async({page,pause,rise,callCount,noOverflow})=>{
   await page.goto(base+'/auth?role=teacher');await page.getByLabel('Почта преподавателя',{exact:true}).waitFor();await pause();
   assert.equal(await callCount(),0);
   await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
   await page.getByRole('heading',{name:'Создайте аккаунт преподавателя'}).waitFor();
   await rise('H1');await rise('FORM');assert(await noOverflow());assert(await page.getByLabel('Ваша почта').evaluate(e=>e===document.activeElement));await pause();
   // An action can wait on a real request lifecycle longer than 800ms and
   // still animate the next semantic form, not the loading state.
   await page.getByLabel('Ваша почта').fill('demo@example.invalid');
   await page.getByLabel('Новый пароль, от 16 символов').fill('synthetic-only-password');
   await page.getByLabel('Повторите пароль').fill('synthetic-only-password');
   const old=await callCount();
   await page.getByRole('button',{name:'Создать аккаунт',exact:true}).click();
   const pendingSignup=page.getByRole('button',{name:'Создаём аккаунт…',exact:true});await pendingSignup.waitFor();assert(await pendingSignup.isDisabled());
   await page.getByText('Демонстрация: возврат к форме входа').waitFor();
   assert((await callCount())>old);await pause();
   await page.getByLabel('Пароль',{exact:true}).fill('synthetic-only-password');
   await page.getByRole('button',{name:'Войти',exact:true}).click();
   const pendingLogin=page.getByRole('button',{name:'Входим…',exact:true});await pendingLogin.waitFor();assert(await pendingLogin.isDisabled());
   const select=page.getByRole('combobox',{name:'Выберите кабинет'});await select.waitFor();await pause();
   assert.equal(await page.locator('select[name=workspace]').evaluate(e=>getComputedStyle(e).pointerEvents),'none');
   await page.waitForFunction(()=>!document.querySelector('form')?.getAnimations().length);
   const start=await select.boundingBox();await select.click();
   const popup=page.locator('.tas-select-popup[data-visual-state=open]');await popup.waitFor();
   assert.equal(await popup.evaluate(e=>getComputedStyle(e).animationName),'tas-entry-select-rise');
   await pause();
   await page.waitForFunction(()=>document.querySelector('.tas-select-popup')?.getAnimations().every(a=>a.playState!=='running'&&a.playState!=='pending'));
   const bounds=await popup.boundingBox(),fixed=await select.boundingBox();
   assert(Math.abs(fixed.x-start.x)<1&&Math.abs(fixed.y-start.y)<1);
   assert(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=width+1);
   const side=await popup.getAttribute('data-side');
   assert(Math.abs(side==='above'?fixed.y-(bounds.y+bounds.height):bounds.y-(fixed.y+fixed.height))<=6,'popup did not retain trigger anchor');
   await page.getByRole('option',{name:'демонстрация · преподаватель'}).click();await pause();
   assert.equal(await select.getAttribute('aria-expanded'),'false');assert(await select.evaluate(e=>e===document.activeElement));
   assert((await select.textContent()).includes('демонстрация'));
   await page.getByRole('button',{name:'Войти по приглашению',exact:true}).click();await pause();
   const n=await callCount();await page.getByRole('button',{name:'Вернуться ко входу',exact:true}).focus();await page.keyboard.press('Enter');
   assert.equal(await callCount(),n);
   await page.emulateMedia({reducedMotion:'reduce'});await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();assert.equal(await callCount(),n);
  });
  await scenario(width,'student-entry',async({page,pause,rise,callCount})=>{
   await page.goto(base+'/auth?role=student');await page.getByRole('button',{name:'Принять приглашение',exact:true}).waitFor();await pause();
   const cold=await page.evaluate(()=>window.motionSamples);assert(cold.length>0&&cold.every(x=>x.frames[0].opacity===.82&&x.frames.every(f=>!f.transform)),'cold read must settle opacity only');
   await page.getByRole('button',{name:'Принять приглашение',exact:true}).click();await page.getByRole('heading',{name:'Регистрация ученика'}).waitFor();await rise('H1');await rise('FORM');await pause();
   await page.getByRole('button',{name:'У меня уже есть аккаунт'}).click();await page.getByRole('heading',{name:'Вход ученика'}).waitFor();await pause();
   await page.getByRole('button',{name:'Создать аккаунт'}).click();await page.getByRole('heading',{name:'Регистрация ученика'}).waitFor();await pause();
   await page.getByLabel('Имя ученика').fill('Демо');await page.getByLabel('Логин',{exact:true}).fill('sample.student');await page.getByLabel('Пароль',{exact:true}).fill('synthetic-only-password');
   const n=await callCount();await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();const pending=page.getByRole('button',{name:'Создаём аккаунт…',exact:true});await pending.waitFor();assert(await pending.isDisabled());await page.getByRole('heading',{name:'Вход подтверждён'}).waitFor();
   assert((await callCount())>n,'async pupil completion did not animate');await pause();
  });
  await scenario(width,'representative-entry',async({page,pause,rise,callCount})=>{
   await page.goto(base+'/auth?role=representative');await page.getByRole('button',{name:'Открыть доступ',exact:true}).waitFor();await pause();
   await page.getByLabel('Код приглашения').fill('b'.repeat(64));const n=await callCount();
   await page.getByRole('button',{name:'Открыть доступ',exact:true}).click();const pending=page.getByRole('button',{name:'Проверяем приглашение…',exact:true});await pending.waitFor();assert(await pending.isDisabled());
   await page.getByText('Пробное занятие',{exact:true}).waitFor();
   assert((await callCount())>n);await rise('H1');await pause();
   const next=await callCount();await page.getByRole('button',{name:'Выйти',exact:true}).click();
   await page.getByRole('button',{name:'Открыть доступ',exact:true}).waitFor();assert((await callCount())>next);await pause();
  });
  await scenario(width,'landing',async({page,pause,rise,callCount})=>{
   await page.goto(base+'/');await page.locator('.event').first().waitFor();await pause();
   await page.locator('.event').first().click();await rise('DIV');await pause();
   await page.locator('.event').last().click();await pause();
   await page.getByRole('button',{name:'Показать высоту'}).click();await pause();
   const summary=page.locator('.question-list summary').first();await summary.click();await rise('P');await pause();await summary.click();await pause();
   const n=await callCount();await summary.focus();await page.keyboard.press('Enter');assert.equal(await callCount(),n);await pause();
  });
  console.log('PASS real motion + entry contracts at '+width+'px');
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
