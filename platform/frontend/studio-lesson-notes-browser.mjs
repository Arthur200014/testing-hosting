import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(fileURLToPath(import.meta.url));
test('native recap uses explicit protected media callback, downloads inert print-ready HTML and renders actual PDF',async()=>{
 const compiled=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
import {createRoot} from 'react-dom/client';import {LessonReferenceTools} from './src/cabinet/shared/studio/LessonReferenceTools';
const doc={schemaVersion:1,title:'TAS notes fixture',pages:[{id:'p0',blocks:[{id:'theory',type:'theory',version:1,config:{text:'Formula: a + b'}},{id:'media',type:'media',version:1,config:{label:'Protected PDF',contentType:'application/pdf'}},{id:'q',type:'numeric-question',version:1,config:{prompt:'2 + 2'},rubric:{correctAnswer:99999,tolerance:0}}]}]};
const snap={status:'ready',page:'p0',sharedParameters:{},personalParameters:{},notice:'',sharedInk:{},personalInk:{},annotationAvailable:true,sharedAnnotations:{'p0.b2':{own:[[[1,1],[2,2]]],peers:[]}},personalAnnotations:{'p0.b2':{own:[[[3,3],[4,4]]],peers:[[[[98,98],[99,99]]]]}}};
window.mediaReads=[];
createRoot(document.getElementById('root')).render(<LessonReferenceTools room={{document:doc,version:3}} role="student" snapshot={snap} canExport={()=>true} readMedia={async(id,type)=>{window.mediaReads.push([id,type]);return new Blob(['%PDF-1.4 fixture'],{type});}}/>);`},bundle:true,format:'esm',jsx:'automatic',write:false,logLevel:'silent',loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'}});
 const server=createServer((req,res)=>{if(req.url==='/entry.mjs'){res.setHeader('content-type','text/javascript');res.end(compiled.outputFiles[0].contents);}else{res.setHeader('content-type','text/html');res.end('<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="/entry.mjs"></script>');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});const page=await browser.newPage({acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.goto(origin);
  const refs=page.locator('details[aria-label="Формулы и материалы"]'),recap=page.locator('details[aria-label="Конспект урока"]');
  await refs.locator('summary').press('Enter');await refs.getByText('Formula: a + b',{exact:true}).waitFor();assert.deepEqual(await page.evaluate(()=>window.mediaReads),[]);
  const media=page.waitForEvent('download');await refs.getByRole('button',{name:'Скачать PDF'}).press('Enter');const mediaFile=await media;assert.equal(mediaFile.suggestedFilename(),'Protected PDF.pdf');assert.deepEqual(await page.evaluate(()=>window.mediaReads),[['media','application/pdf']]);
  await recap.locator('summary').press('Enter');const pending=page.waitForEvent('download');await recap.getByRole('button',{name:'Скачать конспект для печати/PDF'}).press('Enter');const download=await pending;
  assert(download.suggestedFilename().endsWith('.html'));const stream=await download.createReadStream(),parts=[];for await(const chunk of stream)parts.push(chunk);const html=Buffer.concat(parts).toString('utf8');
  assert(html.includes('Formula: a + b')&&html.includes('1,1 2,2')&&html.includes('3,3 4,4'));assert(!html.includes('99999')&&!html.includes('98,98')&&!html.includes('blob:')&&!html.includes('<script'));
  const print=await browser.newPage();await print.route('**/*',route=>route.abort());await print.setContent(html);assert.equal(await print.locator('figure svg').count(),2);assert.equal(await print.locator('h1').textContent(),'TAS notes fixture');
  await print.emulateMedia({media:'print'});const pdf=await print.pdf({format:'A4',printBackground:true});assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert(pdf.length>1000);assert.deepEqual(errors,[]);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
