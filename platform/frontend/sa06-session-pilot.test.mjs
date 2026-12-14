import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSa06SessionPilot} from '../sa06-session-pilot.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const expires=()=>new Date(Date.now()+60_000).toISOString();
const module={mount:()=>{}};

test('no bundle request without an explicit unexpired session grant',async()=>{
 let calls=0,changes=0;
 const pilot=createSa06SessionPilot(async()=>{calls++;return module;},()=>{changes++;});
 for(const value of [false,null,undefined,'true',1])pilot.accept(value,expires());
 pilot.accept(true,'not-a-date');pilot.accept(true,new Date(1).toISOString());
 await tick();assert.equal(calls,0);assert.equal(pilot.bundle,null);assert.equal(changes,0);
 pilot.accept(true,expires());pilot.accept(true,expires());
 await tick();assert.equal(calls,1);assert.equal(pilot.bundle,module);assert.equal(changes,1);
 pilot.accept(false,expires());assert.equal(pilot.bundle,null);assert.equal(changes,2);
});

test('an in-flight bundle cannot mount after session clear; new grant owns its import',async()=>{
 const completions=[];let changes=0;
 const pilot=createSa06SessionPilot(()=>new Promise(resolve=>completions.push(resolve)),()=>{changes++;});
 pilot.accept(true,expires());await tick();assert.equal(completions.length,1);
 pilot.clear(false);assert.equal(pilot.bundle,null);
 pilot.accept(true,expires());await tick();assert.equal(completions.length,2);
 completions[0](module);await tick();assert.equal(pilot.bundle,null);assert.equal(changes,0);
 const currentModule={};completions[1](currentModule);await tick();assert.equal(pilot.bundle,currentModule);
 pilot.clear();assert.equal(pilot.bundle,null);assert.equal(changes,2);
});

test('failed or cancelled bundle leaves the native renderer',async()=>{
 let calls=0,changes=0;
 const pilot=createSa06SessionPilot(async()=>{calls++;throw new Error('module missing');},()=>{changes++;});
 pilot.accept(true,expires());pilot.clear();await tick();assert.equal(calls,0);
 pilot.accept(true,expires());await tick();assert.equal(calls,1);assert.equal(pilot.bundle,null);assert.equal(changes,0);
 pilot.clear();
});

test('optional browser capability check preserves login without a cookie and ignores a replaced session',async()=>{
 const {createBrowserSession}=await import('../browser-session.mjs');
 const prevLocation=globalThis.location,prevFetch=globalThis.fetch;
 globalThis.location={origin:'https://synthetic.invalid'};
 const browser=createBrowserSession(location.origin,'teacher');
 let onEnd=0,onRenew=0;
 browser.watch(()=>{onRenew++;},()=>{onEnd++;});
 const first={teacherId:'first',workspaceId:'workspace',workspaceRole:'owner',expiresAt:expires()};
 const second={...first,workspaceId:'another-workspace'};
 try {
  browser.accept(first);
  globalThis.fetch=async()=>new Response(null,{status:204});
  assert.equal(await browser.previewCurrent(),null);
  assert.equal(onEnd,0);
  let complete;
  globalThis.fetch=()=>new Promise(resolve=>{complete=resolve;});
  const pending=browser.previewCurrent();
  browser.accept(second);
  complete(Response.json({...first,sa06HomeworkPilot:true}));
  assert.equal(await pending,null);
  assert.equal(onRenew,0);
  globalThis.fetch=async()=>Response.json({...second,sa06HomeworkPilot:true});
  assert.equal((await browser.previewCurrent()).sa06HomeworkPilot,true);
  assert.equal(onRenew,0);
 } finally {
  browser.stop();globalThis.location=prevLocation;globalThis.fetch=prevFetch;
 }
});
