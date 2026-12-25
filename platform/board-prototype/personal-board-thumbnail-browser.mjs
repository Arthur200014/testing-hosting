import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build } from 'vite';

const root=fileURLToPath(new URL('.',import.meta.url));
const origin='http://127.0.0.1:18081', boardId='ada7b2f6-06ec-49d5-8834-84762d19c4f6';
const bundle=await build({configFile:false,root,logLevel:'error',resolve:{preserveSymlinks:true},
  build:{write:false,rollupOptions:{input:join(root,'thumbnail-fixture.js'),output:{entryFileNames:'fixture.js'}}},
  plugins:[{name:'synthetic-board-thumbnail',resolveId(id){
    if(id===join(root,'thumbnail-fixture.js'))return id;
  },load(id){
    if(id!==join(root,'thumbnail-fixture.js'))return null;
    return `
    import { exportToCanvas, convertToExcalidrawElements } from '@excalidraw/excalidraw';
    import { renderPersonalThumbnail, createPersonalThumbnailPublisher } from './editor/personal-board-thumbnail.mjs';
    window.EXCALIDRAW_ASSET_PATH = '/excalidraw-assets/';
    window.fixture={renderPersonalThumbnail,createPersonalThumbnailPublisher,exportToCanvas,convertToExcalidrawElements};
    `;
  }}]});
const assets=new Map((Array.isArray(bundle)?bundle.flatMap(b=>b.output):bundle.output)
  .map(asset=>['/'+asset.fileName,asset.type==='chunk'?asset.code:asset.source]));
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,
  headless:true,args:['--no-sandbox']});
const page=await browser.newPage(), requests=[], errors=[];
let completeFastClose;const fastCloseHold=new Promise(resolve=>{completeFastClose=resolve;});
page.on('pageerror',error=>errors.push(String(error)));
await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),path=url.pathname;
  if(url.origin!==origin)return route.abort();
  if(path==='/board-pilot/board/')return route.fulfill({contentType:'text/html',body:`<!doctype html>
    <meta name="tas-board-transport" content="signalr-test"><meta name="tas-board-hosted" content="${origin}">
    <script type="module" src="/fixture.js"></script>`});
  if(path===`/board-pilot/api/v1/teacher/board-prototype/boards/${boardId}/preview`){
    const req=route.request(),body=req.postDataBuffer();
    requests.push({method:req.method(),headers:req.headers(),revision:url.searchParams.get('revision'),size:body?.length||0});
    if(url.searchParams.get('revision')==='6')await fastCloseHold;
    return route.fulfill({status:204});
  }
  if(assets.has(path))return route.fulfill({body:assets.get(path),contentType:'application/javascript'});
  if(/^\/excalidraw-assets\/fonts\/[\w/.-]+\.woff2$/.test(path)){
    const bytes=await readFile(join(root,'node_modules/@excalidraw/excalidraw/dist/prod',path.replace('/excalidraw-assets/','')));
    return route.fulfill({body:bytes,contentType:'font/woff2'});
  }
  return route.abort();
});
try{
  await page.goto(origin+'/board-pilot/board/');
  await page.waitForFunction(()=>window.fixture);
  const proof=await page.evaluate(async({boardId,origin})=>{
    const {renderPersonalThumbnail,createPersonalThumbnailPublisher,exportToCanvas,convertToExcalidrawElements}=window.fixture;
    const source=document.createElement('canvas');source.width=40;source.height=40;
    const sourceCtx=source.getContext('2d');sourceCtx.fillStyle='#ff2018';sourceCtx.fillRect(0,0,40,40);
    const original=await new Promise(resolve=>source.toBlob(resolve,'image/png'));
    const image={data:new Uint8Array(await original.arrayBuffer()),mimeType:'image/png'};
    const files=id=>id==='trusted'?image:undefined;
    const scene=convertToExcalidrawElements([
      {type:'rectangle',x:0,y:0,width:76,height:52,strokeColor:'#2255dd',backgroundColor:'#2255dd',fillStyle:'solid'},
      {type:'text',x:105,y:5,text:'Доска',strokeColor:'#202020',fontFamily:2,fontSize:30},
      {type:'image',fileId:'trusted',status:'saved',x:250,y:0,width:76,height:52},
      {type:'rectangle',x:0,y:100,width:90,height:66,strokeColor:'#11dd11',backgroundColor:'#11dd11',fillStyle:'solid'}
    ]);
    const active=scene.map((e,i)=>i===3?{...e,isDeleted:true}:e);
    const statistics=async blob=>{
      const img=await createImageBitmap(blob),canvas=document.createElement('canvas');
      canvas.width=img.width;canvas.height=img.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
      const data=ctx.getImageData(0,0,img.width,img.height).data;
      const bands={red:0,blue:0,black:0,green:0};
      for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++){
        const i=(y*img.width+x)*4,r=data[i],g=data[i+1],b=data[i+2];
        if(r>175&&g<85&&b<85)bands.red++;
        if(b>150&&r<100&&g<115)bands.blue++;
        if(x>95&&x<210&&r<80&&g<80&&b<80)bands.black++;
        if(g>175&&r<85&&b<85)bands.green++;
      }
      img.close();
      return {width:canvas.width,height:canvas.height,size:blob.size,type:blob.type,...bands};
    };
    const before=JSON.stringify(active);
    const exact=await statistics(await renderPersonalThumbnail(active,files,exportToCanvas));
    const blank=await statistics(await renderPersonalThumbnail([],files,exportToCanvas));
    const missing=await renderPersonalThumbnail(active,()=>undefined,exportToCanvas);
    const base={personalPreview:true,role:'teacher',boardId,apiBase:origin,accessToken:'synthetic-owner'};
    const denied=[{role:'student'},{classId:'class'},{lessonId:'lesson'},{personalPreview:false},
      {apiBase:'https://example.invalid'}].every(patch=>createPersonalThumbnailPublisher({...base,...patch},exportToCanvas)===null);
    const publisher=createPersonalThumbnailPublisher(base,exportToCanvas);
    publisher.offer(0,[],files);
    publisher.offer(4,active,files);
    publisher.offer(3,[],files);
    publisher.offer(5,active,files);
    window.testThumbnailPublisher=publisher;window.testThumbnailScene=active;window.testThumbnailFiles=files;
    return {exact,blank,missing,denied,unchanged:JSON.stringify(active)===before};
  },{boardId,origin});
  assert.equal(proof.exact.width,320);assert.equal(proof.exact.height,180);
  assert.equal(proof.exact.type,'image/jpeg');assert.ok(proof.exact.size<=49152);
  assert.ok(proof.exact.red>800,'trusted durable raster image');assert.ok(proof.exact.blue>800,'durable figure');
  assert.ok(proof.exact.black>15,'durable Cyrillic text rendered locally');assert.equal(proof.exact.green,0,'tombstone hidden');
  assert.deepEqual([proof.blank.red,proof.blank.blue,proof.blank.black,proof.blank.green],[0,0,0,0]);
  assert.equal(proof.missing,null,'never publish incomplete image data');assert.ok(proof.denied,'personal teacher scope only');
  assert.ok(proof.unchanged,'export does not mutate the durable projection');
  assert.equal(await page.evaluate(()=>window.testThumbnailPublisher.flush(5)),true);
  // User closes the editor just after the journal acknowledgement. The
  // requested revision has not replayed yet, and therefore has no raster.
  const fastRequest=page.waitForRequest(request=>request.url().endsWith('/preview?revision=6'));
  await page.evaluate(()=>{
    const publisher=window.testThumbnailPublisher;
    window.testFlushFinished=false;
    void publisher.flush(6).then(ok=>{window.testFlushFinished=true;window.testFlushResult=ok;});
    setTimeout(()=>publisher.offer(6,window.testThumbnailScene,window.testThumbnailFiles),10);
  });
  await fastRequest;
  assert.equal(await page.evaluate(()=>window.testFlushFinished),false,'Back waits for preview acknowledgement');
  completeFastClose();
  await page.waitForFunction(()=>window.testFlushFinished);
  assert.equal(await page.evaluate(()=>window.testFlushResult),true);
  assert.equal(await page.evaluate(()=>window.testThumbnailPublisher.flush(7)),false,'Back timeout is not a successful upload');
  await page.evaluate(()=>window.testThumbnailPublisher.close());
  assert.deepEqual(requests.map(r=>[r.method,r.revision,r.headers.authorization,r.headers['content-type']]),
    ['5','6'].map(revision=>['PUT',revision,'Bearer synthetic-owner','image/jpeg']));
  assert.ok(requests[0].size>0&&requests[0].size<=49152);
  assert.deepEqual(errors,[]);
  console.log('PASS actual Excalidraw thumbnail: local writing, drawing and image pixels, erase/tombstone, strict scope, bounded bytes, newest revision and immediate-close handoff');
}finally{await browser.close();}
