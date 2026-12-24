import {build} from 'esbuild';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const {outputFiles}=await build({entryPoints:['recording-capability-fixture.tsx'],bundle:true,format:'esm',write:false,outdir:'out',define:{'process.env.NODE_ENV':'"production"'}});
const js=outputFiles.find(x=>x.path.endsWith('.js')).contents,css=outputFiles.find(x=>x.path.endsWith('.css')).contents;
const paths=[],lesson='00000000-0000-4000-8000-000000000001';let state='unavailable',release,held=false;
const server=createServer(async(req,res)=>{
 if(req.url==='/'){res.writeHead(200,{'content-type':'text/html'});return res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/fixture.css"><div id="host" data-tas-appearance data-theme-id="mirror"></div><script type="module" src="/fixture.js"></script>');}
 if(req.url==='/fixture.js'){res.writeHead(200,{'content-type':'text/javascript'});return res.end(js);}
 if(req.url==='/fixture.css'){res.writeHead(200,{'content-type':'text/css'});return res.end(css);}
 const match=new RegExp('^/api/v1/(teacher/)?lessons/'+lesson+'/recording-capability$').exec(req.url);
 assert.ok(match,'unexpected path');assert.equal(req.method,'GET');assert.equal(req.headers.authorization,'Bearer synthetic-'+(match[1]?'teacher':'student'));paths.push(req.url);
 if(state==='hold'){await new Promise(resolve=>{held=true;release=resolve;});}
 res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(state==='future'?{available:true,reason:null,state:'ready',policyVersion:'new'}:{available:false,reason:'recording_provider_unavailable',state:'unavailable',policyVersion:'recording-consent-v1'}));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,args:['--no-sandbox']});
 const p=await browser.newPage({viewport:{width:390,height:844}});p.setDefaultTimeout(7500);const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 await p.goto('http://127.0.0.1:'+server.address().port);
 for(const role of ['teacher','student']){
  const count=paths.length;await p.evaluate(role=>window.mountFixture(role),role);assert.equal(paths.length,count);assert.equal(await p.locator('[data-tas-recording-capability]').count(),0);
  await p.evaluate(()=>window.admitFixture());await p.getByText('Запись урока пока недоступна.',{exact:true}).waitFor();assert.equal(paths.length,count+1);
  assert.equal(await p.getByRole('button',{name:/запис|согласие/i}).count(),0);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await p.evaluate(()=>window.closeFixture());
 }
 state='future';await p.evaluate(()=>{window.mountFixture('teacher');window.admitFixture();});await p.getByText('Возможность записи не подтверждена.',{exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:/запис|согласие/i}).count(),0);
 state='hold';await p.evaluate(()=>{window.mountFixture('teacher');window.admitFixture();});for(let i=0;i<80&&!held;i++)await p.waitForTimeout(20);assert.ok(held);
 await p.evaluate(()=>window.closeFixture());release();await p.waitForTimeout(100);assert.equal(await p.locator('[data-tas-recording-capability]').count(),0);
 assert.deepEqual(errors,[]);assert.equal(paths.length,4);console.log('PASS actual React media status ports: teacher/student exact scoped read after admission, no recording/consent action, fail closed future state and abort disposal, 390px.');
}finally{release?.();await browser?.close();await new Promise(resolve=>server.close(resolve));}
