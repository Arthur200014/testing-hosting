import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const pack=process.env.TAS_PRINTED_OCR_ASSETS||'ocr-assets-dist';
const hash=b=>createHash('sha256').update(b).digest('hex');
const manifest=JSON.parse(await readFile(join(pack,'manifest.json'),'utf8'));
assert.equal(manifest.schema,1);assert.equal(manifest.version,'7.0.0-fast4.1.0-r2');
const files=new Map();
for(const row of manifest.files){
 assert.match(row.fileName,/^(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/);assert.ok(!row.fileName.split('/').some(v=>v==='.'||v==='..'));
 const bytes=await readFile(join(pack,row.fileName));assert.equal(row.bytes,bytes.length);assert.equal(row.sha256,hash(bytes));assert.ok(!files.has(manifest.version+'/'+row.fileName));
 files.set(manifest.version+'/'+row.fileName,bytes);
}
assert.ok(files.has(manifest.version+'/runner.js'));
let holdAsset=false,assetHeld=false,releaseAsset,holdContent=false,contentHeld=false,releaseContent;
const assetRequests=[],reads=[],writes=[],external=[],errors=[];
const printedOcr={version:manifest.version,files,enabled:false,onAsset:async(name)=>{
 assetRequests.push(name);
 if(holdAsset&&name.endsWith('.traineddata.gz')&&!assetHeld){assetHeld=true;await new Promise(resolve=>{releaseAsset=resolve;});}
}};
const f=await makeIntegrationFixture({printedOcr}),uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,args:['--no-sandbox']});
 // Original synthetic image generated locally; no fonts/network/files from pupils.
 const canvasPage=await browser.newPage();
 const urls=await canvasPage.evaluate(()=>{
  const canvas=document.createElement('canvas');canvas.width=1100;canvas.height=280;
  const c=canvas.getContext('2d');c.fillStyle='white';c.fillRect(0,0,1100,280);c.fillStyle='black';c.font='44px Arial, sans-serif';
  c.fillText('Печатный пример',60,90);c.fillText('Answer 12345',60,170);
  return [canvas.toDataURL('image/png'),canvas.toDataURL('image/jpeg',.94)];
 });
 await canvasPage.close();
 const bytes=urls.map(v=>Buffer.from(v.split(',')[1],'base64'));const oversized=Buffer.from(bytes[0]);oversized.writeUInt32BE(3000,16);oversized.writeUInt32BE(2000,20);
 const contents=[bytes[0],bytes[1],oversized,bytes[0]],names=['printed.png','printed.jpg','oversized.png','revoked.png'];
 const samples=new Map();
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addInitScript(()=>Object.defineProperty(navigator,'deviceMemory',{value:Number(sessionStorage.getItem('qa-device-memory')||8),configurable:true}));
 await ctx.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),path=u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
  if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))external.push(u.origin);return r.abort();}
  if(q.method()!=='GET'&&!path.includes('sessions'))writes.push(q.method()+' '+path);
  if(path==='teacher/homework/native/assignments'&&q.method()==='GET'){
   const response=await r.fetch(),rows=await response.json();
   for(let i=0;i<contents.length;i++){
    const row=rows.find(x=>x.title==='Fixture Assignment '+i);if(!row)continue;
    const attachment={id:uid(920+i),fileName:names[i],contentType:i===1?'image/jpeg':'image/png',sizeBytes:contents[i].length,sha256:hash(contents[i]),state:'sealed'};
    samples.set(row.id,{attachment,content:contents[i],denied:i===3});
   }
   return r.fulfill({response,json:rows});
  }
  const m=/^teacher\/homework\/native\/assignments\/([a-f0-9-]+)\/attachments(?:\/([a-f0-9-]+)\/content)?$/i.exec(path),entry=m&&samples.get(m[1]);
  if(entry){
   assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');assert.equal(q.method(),'GET');
   if(!m[2])return r.fulfill({json:{assignmentId:m[1],submissionId:uid(930),maxBytes:5242880,available:false,attachment:entry.attachment}});
   assert.equal(m[2],entry.attachment.id);reads.push(path);
   if(entry.denied)return r.fulfill({status:403});
   if(holdContent){holdContent=false;contentHeld=true;await new Promise(resolve=>{releaseContent=resolve;});}
   try{return await r.fulfill({body:entry.content,headers:{'content-type':entry.attachment.contentType,'content-length':String(entry.content.length)}});}catch(e){if(!contentHeld)throw e;return;}
  }
  return r.continue();
 });
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(20000);
 const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
 const ready=p.locator('[data-tas-react-shell][data-cabinet-role=teacher]'),stages=p.getByRole('navigation',{name:'Этапы сдачи'}),drawer=p.getByRole('dialog',{name:'Домашнее задание',exact:true});
 const ocr=button(drawer,'Распознать печатный текст'),cancel=button(drawer,'Отменить распознавание'),text=drawer.getByLabel('Распознанный текст',{exact:true}),grade=drawer.getByLabel('Оценка, %',{exact:true});
 async function start(){await p.goto(f.url+'teacher.html');await ready.or(button(p,'Повторить')).first().waitFor();if(await button(p,'Повторить').isVisible())await button(p,'Повторить').click();await ready.waitFor();await p.locator('[data-cabinet-nav=homework]').click();}
 async function open(i){await p.getByRole('tab',{name:'По этапам',exact:true}).click();await button(stages,/Сдано к проверке/).click();await p.locator('[data-tas-homework-card]').filter({hasText:'Fixture Assignment '+i}).getByRole('button').click();await drawer.getByText(names[i],{exact:true}).waitFor();}
 async function close(){await button(drawer,'Закрыть').click();await drawer.waitFor({state:'hidden'});}
 const waitFor=async(condition)=>{for(let i=0;i<200&&!condition();i++)await p.waitForTimeout(20);assert.ok(condition());};
 // No server capability: old image preview available, no OCR action/asset.
 await start();await open(0);assert.equal(await ocr.count(),0);assert.equal(reads.length,0);assert.deepEqual(assetRequests,[]);await close();
 printedOcr.enabled=true;await start();await open(0);await ocr.waitFor();
 assert.equal(reads.length,0);assert.deepEqual(assetRequests,[]);
 await button(drawer,'Показать изображение').click();await drawer.getByRole('img',{name:names[0]}).waitFor();
 assert.equal(reads.length,1);assert.deepEqual(assetRequests,[]);
 // Explicit recognition performs fresh scoped authenticated image load.
 await ocr.click();await text.waitFor().catch(async e=>{console.log('OCR_UI_FAILURE',await drawer.innerText(),assetRequests,errors,f.failures,external);throw e;});const result=await text.inputValue();
 assert.match(result,/Печатный/i);assert.match(result,/12345/);assert.equal(reads.length,2);
 assert.ok(assetRequests.some(x=>x.endsWith('/runner.js'))&&assetRequests.some(x=>x.endsWith('/worker.min.js'))&&assetRequests.some(x=>x.endsWith('rus.traineddata.gz')));
 assert.equal(await grade.inputValue(),'');assert.match(await drawer.innerText(),/Формулы и рукописный текст могут распознаваться неверно/);
 const confidence=drawer.locator('[data-tas-ocr-confidence]');assert.match(await confidence.innerText(),/не вероятность правильности ответа/);
 const index=await confidence.getAttribute('data-tas-ocr-confidence');assert.ok(index!==null&&index!=='unknown'&&Number.isFinite(Number(index))&&Number(index)>=0&&Number(index)<=100);
 await drawer.getByText('Исходный результат OCR',{exact:true}).click();const raw=drawer.getByRole('textbox',{name:'Исходный распознанный текст',exact:true});assert.equal(await raw.inputValue(),result);assert.equal(await raw.isEditable(),false);
 await text.fill('Исправленный временный текст');assert.equal(await raw.inputValue(),result);assert.equal(await confidence.getAttribute('data-tas-ocr-confidence'),index);assert.equal(await grade.inputValue(),'');assert.match(await drawer.innerText(),/Fixture reply Fixture Assignment 0/);
 await drawer.getByText('Рабочая копия изменена. Исходный результат OCR не изменён.',{exact:true}).waitFor();await button(drawer,'Вернуть исходный текст').click();assert.equal(await text.inputValue(),result);assert.equal(await raw.inputValue(),result);
 await text.fill('Исправленный временный текст');
 await p.setViewportSize({width:390,height:844});assert.equal(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
 await button(drawer,'Скрыть распознанный текст').click();assert.equal(await text.count(),0);assert.equal(await raw.count(),0);assert.equal(await confidence.count(),0);await close();await p.setViewportSize({width:1440,height:900});
 await open(1);await ocr.click();await text.waitFor();assert.match(await text.inputValue(),/Answer/i);assert.match(await text.inputValue(),/12345/);await close();
 const beforeInvalid=assetRequests.length;
 await open(2);await ocr.click();await drawer.getByText(/Поддерживаются одиночные изображения/).waitFor();assert.equal(await text.count(),0);await close();
 await open(3);await ocr.click();await drawer.getByText(/Не удалось распознать текст/).waitFor();assert.equal(await text.count(),0);await close();
 assert.equal(assetRequests.length,beforeInvalid);
 // A hung scoped read must time out before any OCR assets are requested.
 await open(0);holdContent=true;contentHeld=false;await ocr.click();await waitFor(()=>contentHeld);await drawer.getByText(/Не удалось распознать изображение за 15 секунд/).waitFor();releaseContent?.();assert.equal(await text.count(),0);assert.equal(assetRequests.length,beforeInvalid);await close();
 // Cancel before protected fetch completes; no worker or stale text.
 await open(0);holdContent=true;contentHeld=false;await ocr.click();await waitFor(()=>contentHeld);await cancel.click();releaseContent?.();await p.waitForTimeout(120);
 assert.equal(await text.count(),0);assert.equal(assetRequests.length,beforeInvalid);await close();
 // Cancellation during actual vendor model initialization must terminate both owner and child worker.
 await open(0);holdAsset=true;assetHeld=false;await ocr.click();await waitFor(()=>assetHeld);
 const cdp=await browser.newBrowserCDPSession();const active=async()=>{const {targetInfos}=await cdp.send('Target.getTargets');return targetInfos.filter(t=>t.type==='worker'&&t.url.includes('/cabinet/ocr/'));};
 assert.ok((await active()).length>=2);
 await cancel.click();holdAsset=false;releaseAsset?.();for(let i=0;i<100&&(await active()).length;i++)await p.waitForTimeout(20);
 assert.equal((await active()).length,0);assert.equal(await text.count(),0);await cdp.detach();await close();
 // Guard low-memory devices even if admitted server marker is present.
 await p.evaluate(()=>sessionStorage.setItem('qa-device-memory','2'));await start();await open(0);
 assert.equal(await ocr.count(),0);await close();
 assert.deepEqual(external,[]);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS actual teacher attachment local printed OCR: optional capability, lazy pinned assets, PNG/JPEG, engine index and immutable original vs editable local note, no grading/network uploads, dimension and scope rejection, bounded timeout, cancel read/vendor, no orphan worker, 390px, low-memory gate');
}finally{releaseContent?.();releaseAsset?.();await browser?.close();await f.close();}
