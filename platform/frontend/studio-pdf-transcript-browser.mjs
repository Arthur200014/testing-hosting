import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {chooseSelect as pointerSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const keyboard=process.env.TAS_STUDIO_KEYBOARD==='1';
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
async function activate(locator,key='Enter'){
 if(!keyboard)return key==='Space'?locator.check():locator.click();
 await locator.waitFor({state:'visible'});assert(await locator.isEnabled());await locator.press(key);
}
async function select(locator,value){
 if(!keyboard)return pointerSelect(locator,value);
 await locator.first().waitFor({state:'attached'});const page=locator.page(),visible=locator.and(page.locator('.tas-select-trigger')),proxy=locator.and(page.locator('.tas-select-proxy'));
 const trigger=await visible.count()?visible:proxy.locator('xpath=following-sibling::button');
 await activate(trigger);const id=await trigger.getAttribute('aria-controls'),list=page.getByRole('listbox').and(page.locator('[id='+JSON.stringify(id)+']'));await list.waitFor();
 const values=await list.getByRole('option').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('data-value'))),pos=values.indexOf(value);assert(pos>=0);
 await trigger.press('Home');for(let i=0;i<pos;i++)await trigger.press('ArrowDown');await trigger.press('Enter');
}
function syntheticPdf(){
 const stream='BT /F1 14 Tf 40 700 Td (Synthetic source text.) Tj ET\n';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [4 0 R] >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'endstream'];
 let body='%PDF-1.7\n';const offsets=[0];for(const [i,obj] of objects.entries()){offsets.push(Buffer.byteLength(body));body+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}
 const xref=Buffer.byteLength(body);body+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';return Buffer.from(body);
}
const f=await makeIntegrationFixture(),hash=value=>createHash('sha256').update(value).digest('hex');
const original=syntheticPdf(),tampered=Buffer.from(original);tampered[15]^=1;
const materialId='11111111-2222-4333-8444-555555555555',fileId='22222222-2222-4333-8444-555555555555',fileSha256=hash(original),stamp='2026-12-31T00:00:00Z',type='teacher-pdf-transcript',reviewStatus='teacher-transcript-unverified',text='Сверенный учителем текст: площадь равна 12.';
const prefix='teacher/studio/compositions',calls=[],reads=[],writes=[],bad=[],errors=[],external=[];
let browser,tamper=true,planResult=null,reviewReceipt=null;
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),path=u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,''),method=q.method();
  if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))external.push(u.origin);return r.abort();}
  if(path==='teacher/materials'&&method==='GET'&&u.searchParams.get('pageSize')==='30')return r.fulfill({json:{items:[{id:materialId,fileId,title:'Мой PDF',fileName:'source.pdf',sizeBytes:original.length,contentType:'application/pdf',url:'',createdAt:stamp,revision:1,folderId:null,canManage:true,canReuse:true}],nextCursor:null}});
  if(path==='teacher/files/'+fileId+'/content'&&method==='GET'){assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');reads.push(path);return r.fulfill({body:tamper?tampered:original,headers:{'content-type':'application/pdf'}});}
  if(!path.startsWith('teacher/studio/'))return r.continue();
  try{
   assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');
   if(path==='teacher/studio/lessons'&&method==='GET')return r.fulfill({json:[]});
   if(path===prefix+'/source-preview'&&method==='POST'){
    const body=q.postDataJSON();calls.push({path,body});assert.deepEqual(body,{materialId,revision:1,mode:type});
    return r.fulfill({json:{materialId,revision:1,fileSha256,contentType:'application/pdf',sizeBytes:original.length,reviewStatus,requiresTeacherReview:true}});
   }
   if(path===prefix+'/preview'&&method==='POST'){
    const plan=q.postDataJSON();calls.push({path,body:plan});
    assert.equal(plan.title,'QA PDF транскрипция');assert.equal(plan.schemaVersion,1);assert.equal(plan.minutes,5);assert.equal(plan.steps.length,1);
    const step=plan.steps[0];assert.deepEqual(step,{id:step.id,minutes:5,kind:type,materialId,revision:1,fileSha256,text,transcriptSha256:hash(text),declaredPages:1});
    const document={schemaVersion:1,title:plan.title,pages:[{id:'p',blocks:[{id:'b',type:'theory',version:1,config:{text}}]}]},sourcePins=[{stepId:step.id,kind:type,sourceId:materialId,revision:1,sha256:fileSha256,contentType:'application/pdf',transcriptSha256:hash(text),declaredPages:1,reviewStatus}];
    planResult={plan,document,definitionSha256:hash(JSON.stringify(plan)),documentSha256:hash(JSON.stringify(document)),minutes:5,sourcePins};const {plan:_,...reply}=planResult;return r.fulfill({json:reply});
   }
   if(path.startsWith(prefix+'/')&&path.endsWith('/draft')&&method==='PUT'){
    const body=q.postDataJSON(),lessonId=path.split('/')[3];writes.push(body);assert.deepEqual(body,{expectedRevision:0,definition:planResult.plan,expectedDocumentSha256:planResult.documentSha256,reviewed:true});
    reviewReceipt={lessonId,draftRevision:1,version:null,definition:planResult.plan,definitionSha256:planResult.definitionSha256,documentSha256:planResult.documentSha256,sourcePins:planResult.sourcePins,reviewedAt:stamp,reviewedByMembershipId:'33333333-2222-4333-8444-555555555555'};
    return r.fulfill({json:{id:lessonId,title:planResult.document.title,document:planResult.document,draftRevision:1,latestVersion:null,updatedAt:stamp}});
   }
   if(path.startsWith(prefix+'/')&&path.endsWith('/draft/1')&&method==='GET')return r.fulfill({json:reviewReceipt});
   assert.fail('Unexpected Studio request '+method+' '+path);
  }catch(e){bad.push(String(e));return r.fulfill({status:500,json:{code:'fixture_contract'}});}
 });
 const p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(f.url+'teacher.html');const shell=p.locator('[data-tas-react-shell][data-cabinet-role=teacher]'),retry=button(p,'Повторить');await shell.or(retry).first().waitFor();if(await retry.isVisible())await activate(retry);await shell.waitFor();
 await activate(p.locator('[data-cabinet-nav=studio]'));const studio=p.locator('[data-tas-studio]');await studio.getByRole('heading',{name:'Ваши уроки',exact:true}).waitFor();await activate(button(studio,'Собрать по плану'));
 const form=p.getByRole('dialog',{name:'Сборка по плану',exact:true});await form.getByLabel('Тема урока',{exact:true}).fill('QA PDF транскрипция');
 await select(form.getByLabel('Новый этап',{exact:true}),type);await activate(button(form,'Добавить этап'));await activate(button(form,'1. Теория · 5 мин'));await activate(button(form,'Убрать этап'));
 await form.getByLabel('Личный PDF',{exact:true}).waitFor();await select(form.getByLabel('Личный PDF',{exact:true}),materialId);await activate(button(form,'Подтвердить выбор PDF'));
 await form.getByText('Пока подтверждены только метаданные PDF.',{exact:false}).waitFor();assert.equal(reads.length,0,'metadata does not fetch bytes');
 assert.equal(await button(form,'Использовать транскрипцию').isEnabled(),false);await activate(button(form,'Проверить оригинал'));await form.getByText('Не удалось подтвердить оригинал PDF.',{exact:false}).waitFor();assert.equal(reads.length,1);
 tamper=false;await activate(button(form,'Предложить встроенный текст'));await form.getByText('Необработанный текстовый черновик',{exact:true}).waitFor();
 assert.equal(reads.length,2,'verified Blob passed into existing bounded worker after SHA check');assert.match(await form.getByLabel('Текст транскрипции',{exact:true}).inputValue(),/Synthetic source text/);
 assert.equal(await button(form,'Использовать транскрипцию').isEnabled(),false,'proposal cannot be committed without teacher review');
 await form.getByLabel('Текст транскрипции',{exact:true}).fill(text);
 await activate(form.getByRole('checkbox',{name:'Я сверил текст с оригиналом и понимаю, что совпадение не подтверждено сервером'}),'Space');await activate(button(form,'Использовать транскрипцию'));
 await form.getByText('Транскрипция проверена учителем, эквивалентность оригиналу не установлена.',{exact:true}).waitFor();assert.equal(writes.length,0);
 const screenshotDir=process.env.TAS_STUDIO_QA_ARTIFACTS;if(screenshotDir){await mkdir(screenshotDir,{recursive:true});await p.screenshot({path:join(screenshotDir,'teacher-pdf-transcript.png'),animations:'disabled'});}
 await activate(button(form,'Предпросмотр структуры'));await form.locator('[data-studio-renderer=teacher-preview]').waitFor();assert.equal(writes.length,0);
 await activate(button(form,'Открыть черновик'));await studio.getByLabel('Название урока',{exact:true}).waitFor();await activate(studio.getByRole('checkbox',{name:'Я проверил содержание и выбранные материалы'}),'Space');await activate(button(studio,'Проверено, сохранить'));
 await studio.getByText('Квитанция плана подтверждена сервером',{exact:true}).waitFor();assert.equal(writes.length,1);assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('STUDIO_PDF_TRANSCRIPT_BROWSER_PASS '+(keyboard?'KEYBOARD ONLY':'POINTER')+': exact authorized PDF hash, no byte fetch for metadata, existing dedicated text worker proposal, explicit edited transcript review, reviewed pin receipt, no implicit writes. Synthetic PDF and API.');
}finally{await browser?.close();await f.close();}
