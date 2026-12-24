import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(fileURLToPath(import.meta.url));
test('real student media renderer lazily loads PNG, disposes blobs, fails closed',async()=>{
 const out=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {StudioRenderer} from './src/cabinet/shared/studio/renderer';
import {readStudioMediaResponse} from './src/cabinet/shared/studio/media-binary';
const doc={schemaVersion:1,title:'Наглядный материал',pages:[{id:'one',blocks:[{id:'a',type:'media',version:1,config:{label:'Рисунок',contentType:'image/png'}}]},{id:'two',blocks:[{id:'b',type:'theory',version:1,config:{text:'Следующая страница'}}]}]};
const oldCreate=URL.createObjectURL,oldRevoke=URL.revokeObjectURL;
window.mediaUrls={created:[],revoked:[]};
URL.createObjectURL=blob=>{const url=oldCreate.call(URL,blob);window.mediaUrls.created.push(url);return url;};
URL.revokeObjectURL=url=>{window.mediaUrls.revoked.push(url);oldRevoke.call(URL,url);};
function App(){
 const [mounted,setMounted]=useState(true),[deny,setDeny]=useState(false);
 const reader=async(id,type,signal)=>readStudioMediaResponse(await fetch('/image'+(deny?'?deny=1':''),{signal,headers:{Authorization:'Bearer synthetic'}}),type,signal);
 return <><button onClick={()=>setDeny(x=>!x)}>Запретить</button><button onClick={()=>setMounted(x=>!x)}>Закрыть урок</button>{mounted&&<StudioRenderer document={doc} mode="student" readMedia={reader}/>}</>;
}
createRoot(document.getElementById('root')).render(<App/>);
`},write:false,bundle:true,format:'iife',jsx:'automatic',outdir:'fixture',logLevel:'silent'});
 const js=out.outputFiles.find(x=>x.path.endsWith('.js')).text,css=out.outputFiles.find(x=>x.path.endsWith('.css'))?.text??'';
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5sAAAAASUVORK5CYII=','base64');
 let requests=0;
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.writeHead(200,{'content-type':'text/javascript'});res.end(js);}
  else if(req.url==='/fixture.css'){res.writeHead(200,{'content-type':'text/css'});res.end(css);}
  else if(req.url.startsWith('/image')){
   requests++;assert.equal(req.headers.authorization,'Bearer synthetic');
   if(req.url.includes('deny=1')){res.writeHead(404);res.end();}
   else {res.writeHead(200,{'content-type':'image/png','content-length':png.length});res.end(png);}
  }else{res.writeHead(200,{'content-type':'text/html;charset=utf-8'});res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>');}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:320,height:780},reducedMotion:'reduce'}),errors=[];
  page.on('pageerror',err=>errors.push(String(err)));
  await page.goto('http://127.0.0.1:'+server.address().port);
  const open=()=>page.getByRole('button',{name:'Показать изображение'}),image=()=>page.getByRole('img',{name:'Рисунок'});
  await open().waitFor();assert.equal(requests,0);
  await open().click();await image().waitFor();await page.waitForFunction(()=>document.querySelector('img')?.naturalWidth===1);
  assert.equal(requests,1);assert.match(await image().getAttribute('src'),/^blob:/);
  await page.getByRole('button',{name:'Скрыть изображение'}).click();await image().waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(()=>window.mediaUrls.revoked),await page.evaluate(()=>window.mediaUrls.created));
  await open().click();await image().waitFor();await page.getByRole('button',{name:'Страница 2'}).click();
  await image().waitFor({state:'detached'});assert.deepEqual(await page.evaluate(()=>window.mediaUrls.revoked),await page.evaluate(()=>window.mediaUrls.created));
  await page.getByRole('button',{name:'Страница 1'}).click();await page.getByRole('button',{name:'Запретить'}).click();await open().click();
  await page.getByRole('alert').getByText(/Материал недоступен/).waitFor();
  assert.equal(await image().count(),0);assert.equal(requests,3);
  assert.equal(await page.locator('iframe,embed,object').count(),0);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
