import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { openJournal } from './journal.mjs';
import { openPostgresJournal } from './postgres.mjs';
import { startTestTransport } from './transport.mjs';
import { issuePermit } from './access.mjs';
const pg = !!process.env.BOARD_TEST_DATABASE_URL;
const dir = await mkdtemp(join(tmpdir(),'tas-editor-'));
const open = () => pg ? openPostgresJournal(process.env.BOARD_TEST_DATABASE_URL) : openJournal(dir);
let journal = await open(), room = await startTestTransport({key:Buffer.alloc(32,17),journal});
const site = await createServer({server:{host:'127.0.0.1',port:0}});
await site.listen();
const origin = `http://127.0.0.1:${site.httpServer.address().port}`;
const browser = await chromium.launch({headless:true,args:['--no-sandbox']});
const scope = {workspace:'synthetic-'+randomUUID(),board:'lesson-1'}, sceneKey = randomBytes(32).toString('base64');
const errors = [];
async function page(user, role='editor', expectedScope=scope) {
  const context = await browser.newContext({viewport:{width:1100,height:800}});
  // Fail any accidental vendor/CDN dependency; this entire scenario is loopback only.
  await context.route('**/*',route => {
    const u = new URL(route.request().url());
    return ['127.0.0.1','localhost'].includes(u.hostname) || ['data:','blob:'].includes(u.protocol) ? route.continue() : route.abort();
  });
  const p = await context.newPage();
  p.on('pageerror',e=>errors.push(e.message));
  const permit = {...expectedScope,token:issuePermit(Buffer.alloc(32,17),{...expectedScope,user,role,exp:Math.floor(Date.now()/1000)+120})};
  await p.addInitScript(config=>{window.__BOARD_TEST_CONFIG=config;},{url:room.url,permit,sceneKey});
  await p.goto(origin);
  await p.waitForFunction(()=>window.__BOARD_EDITOR && document.querySelector('#status')?.dataset.syncState==='synced',{timeout:30000});
  return p;
}
async function draw(p,x,y) {
  await p.getByTitle(/Rectangle/).first().click(); await p.mouse.move(x,y); await p.mouse.down();
  await p.mouse.move(x+95,y+70,{steps:5}); await p.mouse.up();
}
const active = p => p.evaluate(()=>window.__BOARD_EDITOR.getSceneElements().map(e=>({id:e.id,type:e.type,x:e.x,y:e.y})).sort((a,b)=>a.id.localeCompare(b.id)));
async function count(p,n) { await p.waitForFunction(n=>window.__BOARD_EDITOR.getSceneElements().length===n,n,{timeout:15000}); }
const full=p=>p.evaluate(()=>{
  const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
  return JSON.stringify(stable(window.__BOARD_EDITOR.getSceneElementsIncludingDeleted()));
});
async function fullConvergence(list){
  let last;
  for(let i=0;i<40;i++){
    const states=await Promise.all(list.map(full));
    if(states.every(x=>x===states[0])&&last===states[0])return;
    last=states.every(x=>x===states[0])?states[0]:undefined;await new Promise(r=>setTimeout(r,250));
  }
  const states=(await Promise.all(list.map(full))).map(JSON.parse),base=new Map(states[0].map(e=>[e.id,e]));
  console.error('Editor full-field differences',JSON.stringify(states.slice(1).map(rows=>rows.flatMap(e=>{const a=base.get(e.id);return a?[{id:e.id,fields:Object.keys(e).filter(k=>JSON.stringify(e[k])!==JSON.stringify(a[k]))}]:[{missing:true}];}).filter(e=>e.missing||e.fields.length))));
  throw new Error('Real editor full-field convergence failed');
}

try {
  // Check real editor controls in a separate synthetic scene.
  const chrome=await page('chrome-editor','editor',{...scope,board:'chrome-regression'});
  assert.equal(await chrome.locator('#status').textContent(),'');
  await chrome.getByRole('button',{name:'Синее перо',exact:true}).click();
  await chrome.waitForFunction(()=>window.__BOARD_EDITOR.getAppState().activeTool.type==='freedraw'&&window.__BOARD_EDITOR.getAppState().currentItemStrokeColor==='#345ecf');
  await chrome.mouse.move(350,350);await chrome.mouse.down();await chrome.mouse.move(440,390,{steps:10});await chrome.mouse.up();
  await count(chrome,1);
  assert.equal(await chrome.evaluate(()=>window.__BOARD_EDITOR.getSceneElements()[0].strokeColor),'#345ecf');
  await chrome.getByRole('button',{name:'Запустить таймер'}).click();
  await chrome.waitForFunction(()=>document.querySelector('[data-testid=board-timer]').textContent!=='00:00:00');
  await chrome.getByRole('button',{name:'Приостановить таймер'}).click();
  await chrome.getByRole('button',{name:'Сбросить таймер'}).click();
  assert.equal(await chrome.getByTestId('board-timer').textContent(),'00:00:00');
  await chrome.waitForFunction(()=>document.querySelector('#status')?.dataset.syncState==='synced');
  assert.equal(await chrome.locator('#status').textContent(),'');
  await chrome.context().close();
  // Exercise the text path used by prolonged load before the long API runner.
  const textScope={...scope,board:'text-regression'},textPages=await Promise.all([page('text-teacher','editor',textScope),page('text-pupil','editor',textScope)]);
  const writer=textPages[0];await writer.getByTitle(/^Text/).first().click();await writer.mouse.click(260,600);await writer.keyboard.type('Room 0');await writer.keyboard.press('Escape');
  for(const p of textPages)await count(p,1);await fullConvergence(textPages);
  await writer.getByTitle(/Selection/).first().click();await writer.mouse.dblclick(265,610);await writer.keyboard.press('ControlOrMeta+A');await writer.keyboard.type('Room 0 cycle 2');await writer.keyboard.press('Escape');
  await writer.waitForFunction(()=>window.__BOARD_EDITOR.getSceneElements().some(e=>(e.originalText??e.text)==='Room 0 cycle 2'));await fullConvergence(textPages);
  for(const p of textPages)await p.context().close();
  const [teacher,a,b] = await Promise.all([page('teacher'),page('pupil-a'),page('pupil-b')]);
  await Promise.all([draw(teacher,300,220),draw(a,420,300),draw(b,650,420)]);
  for(const p of [teacher,a,b]) await count(p,3);
  await fullConvergence([teacher,a,b]);
  assert.deepEqual(await active(a),await active(teacher)); assert.deepEqual(await active(b),await active(teacher));
  await teacher.getByTitle(/Selection/).first().click();
  // Select by an enclosing marquee, independent of randomized rough-stroke hit testing.
  await teacher.mouse.move(280,200); await teacher.mouse.down();
  await teacher.mouse.move(410,310,{steps:5}); await teacher.mouse.up();
  await teacher.waitForFunction(()=>{
    const api=window.__BOARD_EDITOR, own=api.getSceneElements().find(e=>e.x===300&&e.y===220);
    const selected=api.getAppState().selectedElementIds;
    return own&&selected[own.id]&&Object.values(selected).filter(Boolean).length===1;
  });
  await teacher.keyboard.press('Backspace');
  for(const p of [teacher,a,b]) await count(p,2);
  await teacher.getByRole('button',{name:'Undo',exact:true}).click();
  for(const p of [teacher,a,b]) await count(p,3);
  await fullConvergence([teacher,a,b]);
  const expected = await active(teacher);
  // Wait for durable ack and catch-up before stopping both the transport and storage pool.
  for(const p of [teacher,a,b]) await p.waitForFunction(()=>document.querySelector('#status')?.dataset.syncState==='synced');
  await browser.contexts().reduce(async(prev,c)=>{await prev;await c.close();},Promise.resolve());
  await room.close(); await journal.close(); journal=await open();
  room=await startTestTransport({key:Buffer.alloc(32,17),journal});
  const fresh=await page('fresh-pupil'); await count(fresh,3);
  assert.deepEqual(await active(fresh),expected);
  const viewer=await page('viewer','viewer'); await count(viewer,3);
  await draw(viewer,800,500);
  await viewer.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Не сохранено'));
  const foreign=await page('foreign','editor',{...scope,workspace:'foreign-'+randomUUID()});
  assert.equal((await active(foreign)).length,0);
  const proof=await page('proof'); await count(proof,3); assert.deepEqual(await active(proof),expected);
  assert.deepEqual(errors,[]);
  console.log(`PASS: real Excalidraw, 3 distinct synthetic permit browsers, parallel draw/delete/undo, fresh browser after room/storage restart, viewer/foreign isolation; ${pg?'PostgreSQL':'FILESYSTEM TEST ADAPTER'}. .NET login/permits and P3/P4 acceptance NOT_RUN.`);
} finally {
  await browser.close(); await site.close(); await room.close(); await journal.close(); await rm(dir,{recursive:true,force:true});
}
