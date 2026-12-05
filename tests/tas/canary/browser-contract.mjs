import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {origin,paths,running} from './isolated-runtime.mjs';
export const materialId='ege-task14-stereo-mini-v1';
const fixture='<!doctype html><meta charset="utf-8"><title>SA03 contract fixture</title><main></main><script type="module">import {createInteractiveLibrary} from "/canary-fixture/interactive-library.mjs";import {createInteractiveSignalRConnection} from "/canary-fixture/interactive-session-client.mjs";window.openLibrary=({token,role,classes})=>{const lib=createInteractiveLibrary({origin:location.origin,role,getToken:()=>token,getClasses:()=>classes,enabled:true});lib.mount(document.querySelector("main"));};window.openWire=()=>createInteractiveSignalRConnection(location.origin);</script>';
export async function open(browser,ui,a,role='teacher'){
 const context=await browser.newContext();
 const errors=[];
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin)return route.abort();
  if(u.pathname==='/canary-fixture/')return route.fulfill({contentType:'text/html',body:fixture});
  if(/^\/canary-fixture\/(interactive-library|interactive-session-client|interactive-lesson-broker)\.mjs$/.test(u.pathname))
   return route.fulfill({contentType:'text/javascript',body:readFileSync(join(paths[ui],'platform',u.pathname.split('/').pop()),'utf8')});
  return route.continue();
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/canary-fixture/');await page.waitForFunction(()=>typeof window.openLibrary==='function');
 await page.evaluate(args=>window.openLibrary(args),{token:role==='teacher'?a.token:a.student,role,classes:[a.klass]});
 return {context,page,errors,ui};
}
export function isSave(r){return r.url()===origin+'/api/v1/teacher/interactive-lessons/sessions'&&r.request().method()==='POST';}
export async function chooseAndSave(view){
 const p=view.page;
 await p.getByLabel('Учебный материал').selectOption(materialId);
 const responsePromise=p.waitForResponse(isSave);
 await p.getByRole('button',{name:'Создать назначение'}).click();
 const response=await responsePromise;assert.equal(response.status(),200);
 assert.equal(response.headers()['x-tas-commit'],running.sha);
 await p.locator('[data-interactive-status]').filter({hasText:'Назначение сохранено.'}).waitFor();
 const saved=await response.json(),request=response.request().postDataJSON();
 assert.equal(saved.classId,request.classId);assert.equal(saved.materialVersion,1);
 assert.equal(view.errors.length,0);
 return {saved,request};
}
export async function showDenied(browser,ui,a,role='teacher'){
 const v=await open(browser,ui,a,role);
 await v.page.locator('[data-interactive-status][role=alert]').filter({hasText:'Занятие недоступно.'}).waitFor();
 assert.equal(await v.page.getByRole('button',{name:'Создать назначение'}).count(),0);
 assert.equal(v.errors.length,0);
 await v.context.close();
}
export async function wire(view,token,session,operation,mode){
 return view.page.evaluate(async ({token,session,operation,mode})=>{
  const c=window.openWire();
  try{
   await c.open();const joined=await c.invoke('Join',[token,session]);
   if(mode==='deny')return {unexpected:true};
   if(mode==='read')return {joined,replay:await c.invoke('Replay',['shared',0])};
   try{
    const ack=await c.invoke('Submit',[operation]);
    return {joined,ack,replay:await c.invoke('Replay',['shared',0])};
   }catch(e){return {error:e.code};}
  }catch(e){return {error:e.code};}finally{c.close();}
 },{token,session,operation,mode});
}
