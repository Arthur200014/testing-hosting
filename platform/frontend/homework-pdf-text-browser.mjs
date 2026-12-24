import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
function pdf(pages,blank=false){
 const objects=['<< /Type /Catalog /Pages 2 0 R /OpenAction 4 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /S /JavaScript /JS (app.alert\\(must never run\\)) >>','<< /Type /Annot /Subtype /Link /Rect [20 600 400 750] /A << /S /URI /URI (https://invalid.example/should-not-fetch) >> >>'];
 const kids=[];
 for(let i=1;i<=pages;i++){const page=objects.length+1,content=page+1; kids.push(page+' 0 R');const stream=blank?'q Q\n':'BT /F1 14 Tf 40 700 Td (Synthetic page '+i+' <img src=evil>) Tj ET\n';
  objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents '+content+' 0 R /Annots [5 0 R] >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'endstream');
 }
 objects[1]='<< /Type /Pages /Count '+pages+' /Kids ['+kids.join(' ')+'] >>';
 let body='%PDF-1.7\n',offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(body));body+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}
 const xref=Buffer.byteLength(body);body+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return Buffer.from(body);
}
const uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
// IDs must match fixture's native assignment records exactly (lookup below).
const f=await makeIntegrationFixture(),hash=b=>createHash('sha256').update(b).digest('hex');
const bytes=[pdf(10),pdf(2,true),Buffer.from('%PDF-invalid')],sampleNames=['embedded-text.pdf','blank.pdf','broken.pdf'];
const samples=new Map(),reads=[],writes=[],external=[],errors=[],dialogs=[];let hold=false,release,held=false;
let browser;try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,args:['--no-sandbox']});
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),path=u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
  if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))external.push(u.origin);return r.abort();}
  if(q.method()!=='GET'&&!path.includes('sessions'))writes.push(q.method()+' '+path);
  if(path==='teacher/homework/native/assignments'&&q.method()==='GET'){
   const response=await r.fetch(),rows=await response.json();
   for(let i=0;i<bytes.length;i++){const row=rows.find(x=>x.title==='Fixture Assignment '+i);if(!row)continue;const attachment={id:uid(920+i),fileName:sampleNames[i],contentType:'application/pdf',sizeBytes:bytes[i].length,sha256:hash(bytes[i]),state:'sealed'};samples.set(row.id,{attachment,content:bytes[i]});}
   return r.fulfill({response,json:rows});
  }
  const m=/^teacher\/homework\/native\/assignments\/([a-f0-9-]+)\/attachments(?:\/([a-f0-9-]+)\/content)?$/i.exec(path),entry=m&&samples.get(m[1]);
  if(entry){
   assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');
   if(!m[2])return r.fulfill({json:{assignmentId:m[1],submissionId:uid(930),maxBytes:5242880,available:false,attachment:entry.attachment}});
   assert.equal(m[2],entry.attachment.id);reads.push(path);
   if(hold){hold=false;await new Promise(resolve=>{held=true;release=resolve;});}
   try{return await r.fulfill({body:entry.content,headers:{'content-type':'application/pdf','content-length':String(entry.content.length)}});}catch(e){if(!held)throw e;return;}
  }return r.continue();
 });
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));p.on('dialog',d=>{dialogs.push(d.message());void d.dismiss();});p.setDefaultTimeout(10000);
 const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
 await p.goto(f.url+'teacher.html');
 const ready=p.locator('[data-tas-react-shell][data-cabinet-role=teacher]');await ready.or(button(p,'Повторить')).first().waitFor();if(await button(p,'Повторить').isVisible())await button(p,'Повторить').click();await ready.waitFor();
 await p.locator('[data-cabinet-nav=homework]').click();
 const stages=p.getByRole('navigation',{name:'Этапы сдачи'}),drawer=p.getByRole('dialog',{name:'Домашнее задание',exact:true});
 async function open(i){await p.getByRole('tab',{name:'По этапам',exact:true}).click();await button(stages,/Сдано к проверке/).click();await p.locator('[data-tas-homework-card]').filter({hasText:'Fixture Assignment '+i}).getByRole('button').click();await drawer.getByText(sampleNames[i],{exact:true}).waitFor();}
 async function close(){await button(drawer,'Закрыть').click();await drawer.waitFor({state:'hidden'});}
 await open(0);assert.equal(reads.length,0);assert.equal(await drawer.getByLabel('Оценка, %',{exact:true}).inputValue(),'');
 await button(drawer,'Извлечь текст PDF').click();
 const text=drawer.getByLabel('Извлечённый текст PDF');await text.waitFor();
 const value=await text.inputValue();assert.match(value,/Synthetic page 1 <img src=evil>/);assert.match(value,/Synthetic page 8 /);assert.doesNotMatch(value,/Synthetic page 9 /);
 await drawer.getByText(/Прочитано страниц: 8 из 10. Достигнут предел/).waitFor();assert.equal(await drawer.locator('iframe,script,img[src=evil]').count(),0);
 assert.equal(await drawer.getByLabel('Оценка, %',{exact:true}).inputValue(),'');assert.equal(reads.length,1);
 await p.setViewportSize({width:390,height:844});assert.equal(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
 await button(drawer,'Скрыть текст PDF').click();assert.equal(await text.count(),0);await p.setViewportSize({width:1440,height:900});await close();
 await open(1);await button(drawer,'Извлечь текст PDF').click();await drawer.getByText(/встроенного текста не найдено/).waitFor();assert.equal(await text.count(),0);await close();
 await open(2);await button(drawer,'Извлечь текст PDF').click();await drawer.getByText(/Не удалось извлечь текст/).waitFor();await close();
 await open(0);hold=true;await button(drawer,'Извлечь текст PDF').click();for(let i=0;i<80&&!held;i++)await p.waitForTimeout(20);assert.ok(held);
 await button(drawer,'Отменить извлечение').click();release();await p.waitForTimeout(100);assert.equal(await text.count(),0);
 await close();assert.deepEqual(external,[]);assert.deepEqual(writes,[]);assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS explicit teacher embedded PDF text: pinned worker, first eight/ten pages, inert text, no grading/network or external action, scan absence, malformed fallback, cancel, mobile');
}finally{await browser?.close();await f.close();}
