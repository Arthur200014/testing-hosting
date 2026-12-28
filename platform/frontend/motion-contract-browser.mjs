import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {build} from 'esbuild';
const require=createRequire(import.meta.url),{chromium}=require(process.env.TAS_PLAYWRIGHT||'playwright');
const sourceDir=dirname(fileURLToPath(import.meta.url));
const bundled=await build({stdin:{resolveDir:sourceDir,loader:'tsx',contents:`
import React,{useRef,useState} from 'react';import {createRoot} from 'react-dom/client';
import {useMotionOwner,useSectionMotion} from './src/cabinet/shared/motion';
function Fixture(){
 const [scope,setScope]=useState('first'),[detail,setDetail]=useState('one'),[mode,setMode]=useState('on'),[count,setCount]=useState(0);
 const ref=useRef<HTMLElement>(null),panel=useRef<HTMLElement>(null);
 useMotionOwner(ref);useSectionMotion(scope,ref,{kind:'heading'});useSectionMotion(detail,panel);
 return <div data-tas-appearance data-motion-effective="off" data-ui-motion-effective={mode}>
 <main ref={ref} className="tas-cab-main"><h2>Banner</h2><div hidden><h1 id="hidden">Other route</h1></div><h1 id="actual">{scope}</h1>
 <button onClick={()=>setScope('first')}>First</button><button onClick={()=>setScope('second')}>Second</button>
 <button onClick={()=>setCount(x=>x+1)}>Refresh</button><button onClick={()=>setMode('off')}>Pause</button>
 <button onClick={()=>setMode('on')}>Resume</button>
 <button onClick={()=>setDetail('one')}>One</button><button onClick={()=>setDetail('two')}>Two</button>
 <section ref={panel} id="panel">{detail} · {count}</section></main></div>
}createRoot(document.getElementById('root')).render(<Fixture/>);`
},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent'});
const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text,css=await readFile(new URL('../tas-experience.css',import.meta.url),'utf8');
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
 else if(req.url==='/fixture.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
 else{res.writeHead(200,{'Content-Type':'text/html'});res.end('<html><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script></html>');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true});
 const page=await browser.newPage({reducedMotion:'no-preference',viewport:{width:390,height:844},hasTouch:true});
 await page.addInitScript(()=>{window.calls=[];window.cancelled=0;const original=Element.prototype.animate;Element.prototype.animate=function(frames,opts){window.calls.push({name:this.tagName,id:this.id,frames,opts});const result=original.call(this,frames,opts);const cancel=result.cancel.bind(result);result.cancel=()=>{window.cancelled++;cancel();};return result;};});
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.getByRole('heading',{name:'first'}).waitFor();
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 const calls=()=>page.evaluate(()=>window.calls);
 assert.equal((await calls()).length,0,'mount starts motion');
 await click('Second');await page.getByRole('heading',{name:'second'}).waitFor();
 assert.equal((await calls()).length,1);assert.equal((await calls())[0].name,'H1');assert.equal((await calls())[0].id,'actual');assert.equal((await calls())[0].opts.duration,640);assert.equal((await calls())[0].opts.easing,'cubic-bezier(.333,.667,.667,1)','monotonically decelerating ease-out');
 await click('First');await page.getByRole('heading',{name:'first'}).waitFor();
 assert.equal((await calls()).length,2);assert(await page.evaluate(()=>window.cancelled>=1),'rapid A-B-A failed to cancel previous animation');
 await page.getByRole('button',{name:'Second'}).press('Enter');await page.getByRole('heading',{name:'second'}).waitFor();
 assert.equal((await calls()).length,2,'keyboard navigation animated');
 await click('Two');assert.equal((await calls()).length,3);assert.equal((await calls())[2].id,'panel');assert.deepEqual((await calls())[2].frames,[{opacity:.70,transform:'translateY(30px)'},{opacity:1,transform:'none'}]);
 await click('Two');await click('Refresh');assert.equal((await calls()).length,3,'same selection or refresh replayed animation');
 await click('Pause');await click('One');assert.equal((await calls()).length,3,'paused UI animated');
 await click('Resume');await page.emulateMedia({reducedMotion:'reduce'});await click('Two');assert.equal((await calls()).length,3,'system reduced motion animated');
 await page.emulateMedia({reducedMotion:'no-preference'});await page.getByRole('button',{name:'One'}).tap();assert.equal((await calls()).length,4,'touch choice did not animate its panel');
 assert.equal(await page.locator('main').evaluate(e=>e.getAnimations().length),0,'main layout animated');
 console.log('PASS common motion: explicit pointer/touch, UI motion independent of decorative backdrop, 640ms heading/panel, rapid cancellation, keyboard and reduced/pause/refresh static; no main layout transform.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
