import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {makeIntegrationFixture,dimensions,teacherPassword} from './react-integration-fixture.mjs';
import {buildTeacherReport} from '../teacher-report.mjs';

// Real manifest-pinned canonical React cabinets. The request journal is fully
// synthetic, isolated, local and strict; DB, provider/role and race guarantees
// are witnessed by separate .NET tests. No real S3/student/grade/provider I/O.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(), date='2026-12-24T08:00:00Z', assigned='2026-12-23T09:00:00Z', due='2026-12-26T09:00:00Z';
const uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
const clone=x=>structuredClone(x);
const studentRoot='homework/native', teacherRoot='teacher/'+studentRoot;
const studentToken='Bearer synthetic-qa-pupil',teacherToken='Bearer synthetic-qa-north';
const apiPath=u=>u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const attachmentPath=(r,teacher=false)=>(teacher?teacherRoot:studentRoot)+'/assignments/'+r.id+'/attachments';
const row=(n,title,{pin=1,answer=null,score=null}={})=>({id:uid(10700+n),taskId:uid(10800+n),membershipId:dimensions.memberId,programId:dimensions.programId,title,prompt:'Решите задание и отправьте ответ.',assignedAt:assigned,deadlineAt:due,answer,submittedAt:answer==null?null:date,scorePercent:score,teacherFeedback:score==null?null:'Старая проверка',gradedAt:score==null?null:date,individualClassId:dimensions.classId,groupClassId:null,lessonId:null,assignmentBatchId:null,revision:'B'.repeat(64),submissionId:answer==null?null:uid(10900+n),rubricVersion:pin});
const a=row(1,'QA Файл: только PDF'),b=row(2,'QA Файл: число и фото'),c=row(3,'QA Текст: хранилище недоступно',{pin:null}),old=row(4,'QA История: нулевая оценка',{pin:null,answer:'0',score:0});
const rows=[a,b,c,old];
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5sAAAAASUVORK5CYII=','base64');
function makePdf(){const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>','<< /Length 4 >>\nstream\nq Q\nendstream'];let data='%PDF-1.4\n',offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(data));data+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';}const start=Buffer.byteLength(data);data+='xref\n0 5\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';return Buffer.from(data);}
const pdf=makePdf();
const pdfFile={name:'qa-proof.pdf',mimeType:'application/pdf',buffer:pdf};
const draftPhoto={name:'qa-before-removal.png',mimeType:'image/png',buffer:png};
const finalPhoto={name:'qa-solution.png',mimeType:'image/png',buffer:png};
const files=new Map([pdfFile,draftPhoto,finalPhoto].map(x=>[x.name,x]));
const expectedRubric={schemaVersion:1,kind:'numeric',expectedAnswer:'4',tolerance:'0'};
const records=new Map(),receipts=new Map(),removed=new Set(),writes=[],reads=[],bad=[],errors=[],rejections=[];
let browser,loseUploadA=true,loseUploadB=true,loseSubmitA=true,allowARead=true,allowBRead=true;
let evaluation=null,holdBRead=false,enteredBRead,releaseBRead;
const sealed=r=>records.get(r.id)?.meta.state==='sealed';
const metadata=(r,teacher)=>{const entry=records.get(r.id);return entry&&(!teacher||sealed(r))?clone(entry.meta):null;};
const envelope=(r,teacher)=>({assignmentId:r.id,submissionId:r.submissionId,available:!teacher&&!r.submittedAt&&r!==c,maxBytes:5242880,attachment:metadata(r,teacher)});
function pupilRows(){return rows.map(({rubricVersion,revision,...r})=>clone(r));}
function status(r){return {assignmentId:r.id,submissionId:r.submissionId,rubricVersion:r.rubricVersion,rubric:r.rubricVersion?expectedRubric:null,status:r.scorePercent!==null?'graded':!r.submittedAt?'unsubmitted':!r.rubricVersion||!r.answer?'manual_only':evaluation&&r===b?'evaluated':'ready',available:true,request:r===b&&evaluation?clone(evaluation):null,decision:null};}
function report(){return buildTeacherReport({nativeAssignments:clone(rows),assignments:[],lessons:[{id:uid(11000),lessonAt:assigned,participants:[{membershipId:dimensions.memberId,attendanceStatus:'Present'}]}],liveTests:[{membershipId:dimensions.memberId,testId:'fixture',taskNumber:1,completedAt:date,topic:'Числа',percent:80}]},dimensions.memberId,new Date('2026-12-24T10:00:00Z'));}
function expectReport(hw,progress){const r=report();assert.equal(r.homeworkAveragePercent,hw);assert.equal(r.testAveragePercent,80);assert.equal(r.progressPercent,progress);}
async function dispatch(route){
 const q=route.request(),u=new URL(q.url()),path=apiPath(u),method=q.method();
 if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))bad.push('Unexpected request origin '+u.hostname);return route.abort('blockedbyclient');}
 if(!path.startsWith(teacherRoot+'/')&&!path.startsWith(studentRoot+'/'))return route.continue();
 const auth=q.headers().authorization,teacher=auth===teacherToken,pupil=auth===studentToken,role=teacher?'teacher':pupil?'pupil':'other';
 const out=(status,json)=>route.fulfill({status,json,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
 try{
  if(method==='GET')reads.push({path,role});
  if(path===studentRoot+'/assignments'&&method==='GET')return pupil?out(200,pupilRows()):out(403,{code:'forbidden'});
  if(path===teacherRoot+'/assignments'&&method==='GET')return out(200,teacher?clone(rows):[]);
  if(path===teacherRoot+'/tasks'&&method==='GET')return out(200,[]);
  const match=/^(teacher\/)?homework\/native\/assignments\/([a-f0-9-]+)\/attachments(?:\/([a-f0-9-]+)(?:\/(remove|content))?)?$/i.exec(path);
  if(match){
   assert.equal(u.search,'');const [,prefix,assignmentId,attachmentId,action]=match,r=rows.find(x=>x.id===assignmentId),staff=!!prefix;
   if(!r||(staff?!teacher:!pupil))return out(404,{code:'not_found'});
   const previous=records.get(r.id);
   if(method==='GET'&&!attachmentId)return out(200,envelope(r,staff));
   if(method==='GET'&&attachmentId&&action==='content'){
    if(attachmentId!==previous?.meta.id||(staff&&!sealed(r))||(r===a&&!allowARead)||(r===b&&!allowBRead))return out(404,{code:'not_found'});
    const result={status:200,body:previous.file.buffer,headers:{'content-type':previous.meta.contentType,'content-length':String(previous.file.buffer.length),'content-disposition':'attachment; filename="'+previous.meta.fileName+'"','cache-control':'no-store','x-content-type-options':'nosniff'}};
    if(staff&&r===b&&holdBRead){holdBRead=false;await new Promise(resolve=>{releaseBRead=resolve;enteredBRead=true;});try{return await route.fulfill(result);}catch(error){if(/aborted|cancelled|closed|already handled|interception/i.test(String(error)))return;throw error;}}
    return route.fulfill(result);
   }
   if(staff)return out(404,{code:'not_found'});
   if(method==='PUT'&&uuid(attachmentId)&&!action){
    assert.ok(!r.submittedAt&&r!==c);
    assert.ok(q.headers()['content-type'].startsWith('multipart/form-data; boundary='));
    const form=await new Response(q.postDataBuffer(),{headers:{'content-type':q.headers()['content-type']}}).formData();
    assert.deepEqual([...form.keys()],['file']);const part=form.get('file'),file=files.get(part.name);assert.ok(file,'Only locally generated fixture files allowed');const bytes=Buffer.from(await part.arrayBuffer());assert.equal(part.type,file.mimeType);assert.deepEqual(bytes,file.buffer);
    writes.push({path,method,assignmentId,attachmentId,name:part.name,digest:hash(bytes)});
    if(removed.has(attachmentId)||previous&&(previous.meta.id!==attachmentId||previous.meta.fileName!==part.name||previous.meta.sha256!==hash(bytes)))return out(409,{code:'attachment_conflict'});
    if(r===b&&loseUploadB){loseUploadB=false;return route.abort('failed');} // before durable reservation, same op retry
    if(!previous)records.set(r.id,{file,meta:{id:attachmentId,fileName:part.name,contentType:part.type,sizeBytes:bytes.length,sha256:hash(bytes),state:'staged'}});
    if(r===a&&loseUploadA){loseUploadA=false;return route.abort('failed');} // lost receipt after verified staged state
    return out(previous?200:201,envelope(r,false));
   }
   if(method==='POST'&&attachmentId&&action==='remove'){
    assert.equal(q.postData(),null);assert.ok(!r.submittedAt&&previous?.meta.id===attachmentId);
    writes.push({path,method,assignmentId,attachmentId});removed.add(attachmentId);records.delete(r.id);return out(200,envelope(r,false));
   }
   assert.fail('Unexpected attachment operation '+method+' '+path);
  }
  if(path===studentRoot+'/submissions'&&method==='POST'){
   assert.ok(pupil);const body=q.postDataJSON(),r=rows.find(x=>x.id===body.assignmentId);assert.ok(r);assert.ok(uuid(body.submissionId));
   writes.push({path,method,assignmentId:r.id,body:clone(body)});
   const previous=receipts.get(r.id);
   if(previous){assert.deepEqual(previous,body,'uncertain submission retry must retain exact ID/answer/attachmentIds');return out(200,{id:r.id,submittedAt:r.submittedAt});}
   if(r!==c){
    assert.deepEqual(body.attachmentIds,[records.get(r.id)?.meta.id]);assert.equal(records.get(r.id)?.meta.state,'staged');
    assert.equal(r===a?body.answer??'':body.answer,r===a?'':'4');
    records.get(r.id).meta.state='sealed';
   }else{assert.ok(!body.attachmentIds||body.attachmentIds.length===0);assert.equal(body.answer,'Только текст');}
   r.submittedAt=date;r.submissionId=body.submissionId;r.answer=body.answer||null;receipts.set(r.id,clone(body));
   if(r===a&&loseSubmitA){loseSubmitA=false;return route.abort('failed');}
   return out(201,{id:r.id,submittedAt:r.submittedAt});
  }
  const review=/^teacher\/homework\/native\/assignments\/([a-f0-9-]+)\/(review|evaluation)$/.exec(path);
  if(review&&teacher){
   const r=rows.find(x=>x.id===review[1]);assert.ok(r);
   if(review[2]==='review'&&method==='GET')return out(200,status(r));
   if(review[2]==='evaluation'&&method==='POST'){
    assert.equal(r,b,'file-only answer must not enqueue numeric evaluation');assert.equal(r.answer,'4');assert.ok(sealed(r));
    const body=q.postDataJSON();assert.deepEqual(Object.keys(body),['operationId']);assert.ok(uuid(body.operationId));writes.push({path,method,body});
    evaluation={id:uid(11100),state:'ready',submissionId:r.submissionId,rubricVersion:1,promptVersion:'homework-numeric-evidence-v1',evaluatorVersion:'numeric-v1',provider:'local-deterministic',model:'numeric-v1',inputSha256:hash(r.answer),rubricSha256:hash(JSON.stringify(expectedRubric)),evidence:{evaluatorVersion:'numeric-v1',outcome:'match',normalizedAnswer:'4',suggestedScorePercent:100,messageCode:'within_tolerance'},createdAt:date,completedAt:date};
    return out(202,{requestId:evaluation.id,code:null});
   }
  }
  if(path===teacherRoot+'/grades'&&method==='POST'){
   assert.ok(teacher);const body=q.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['assignmentId','feedback','requestId','scorePercent']);
   assert.equal(body.assignmentId,a.id);assert.equal(body.scorePercent,70);assert.ok(uuid(body.requestId));assert.ok(sealed(a));
   assert.equal(a.scorePercent,null);writes.push({path,method,body});a.scorePercent=70;a.teacherFeedback=body.feedback;a.gradedAt=date;
   return out(201,{id:a.id,scorePercent:a.scorePercent,teacherFeedback:a.teacherFeedback,gradedAt:date});
  }
  assert.fail('Unexpected homework operation '+method+' '+path);
 }catch(error){bad.push(String(error));return out(500,{code:'fixture_contract_error'});}
}
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'}),card=(p,r)=>p.locator('[data-work-card="'+r.id+'"]');
const submit=x=>button(x,'Отправить ответ'),picker=x=>x.locator('input[type=file]'),upload=x=>button(x,'Загрузить файл'),retry=x=>button(x,'Повторить загрузку'),refreshAttachment=x=>button(x,'Обновить вложение');
const fileWrites=(r,method='PUT')=>writes.filter(w=>w.assignmentId===r.id&&w.method===method&&w.path.includes('/attachments/'));
const submissions=r=>writes.filter(w=>w.path===studentRoot+'/submissions'&&w.assignmentId===r.id);
const counts=(r,teacher=false)=>reads.filter(x=>x.role===(teacher?'teacher':'pupil')&&x.path.startsWith(attachmentPath(r,teacher)+'/')&&x.path.endsWith('/content')).length;
const grades=()=>writes.filter(w=>w.path===teacherRoot+'/grades').length;
async function waitFor(fn,label){for(let i=0;i<80;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100));}assert.fail(label);}
async function context(teacher=true,viewport={width:1440,height:900}){const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport,reducedMotion:'reduce',serviceWorkers:'block',acceptDownloads:true});await ctx.route('**/*',dispatch);await ctx.addCookies([{name:teacher?'qa_teacher':'qa_student',value:teacher?'north':'1',url:f.origin,httpOnly:true}]);return ctx;}
async function cabinet(ctx,kind='teacher'){const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));await p.goto(f.url+kind+'.html');const ready=p.locator('[data-tas-react-shell][data-cabinet-role="'+kind+'"]'),retry=button(p,'Повторить');await ready.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await ready.waitFor();return p;}
async function response(p,method,path,act){const [r]=await Promise.all([p.waitForResponse(r=>r.request().method()===method&&apiPath(new URL(r.url()))===path),act()]);return r;}
async function download(p,scope,r,teacher=false){const prev=counts(r,teacher),[d]=await Promise.all([p.waitForEvent('download'),button(scope,'Скачать PDF').click()]);assert.equal(d.suggestedFilename(),records.get(r.id).meta.fileName);assert.deepEqual(await readFile(await d.path()),records.get(r.id).file.buffer);assert.equal(counts(r,teacher),prev+1);assert.equal(await d.failure(),null);}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const learner=await context(false,{width:1440,height:900}),p=await cabinet(learner,'student');
 const aCard=card(p,a),bCard=card(p,b),cCard=card(p,c);
 await aCard.getByRole('heading',{name:a.title,exact:true}).waitFor();await picker(aCard).waitFor({state:'attached'});
 assert.ok(await submit(aCard).isDisabled(),'file or typed answer required');expectReport(0,16);assert.equal(grades(),0);
 await picker(aCard).setInputFiles(pdfFile);await upload(aCard).click();
 await waitFor(()=>records.has(a.id),'fixture verified stage missing after lost upload receipt');
 assert.equal(fileWrites(a).length,1);assert.equal(submissions(a).length,0);assert.equal(grades(),0);assert.equal(counts(a),0);
 // A committed stage can be recovered by received metadata, not another object.
 if(await refreshAttachment(aCard).count()&&await refreshAttachment(aCard).isEnabled())await refreshAttachment(aCard).click();
 await waitFor(async()=>!(await submit(aCard).isDisabled()),'staged server receipt must enable file-only submit');
 await aCard.locator('[data-tas-homework-attachment-content]').getByText(pdfFile.name,{exact:true}).waitFor();
 assert.equal(fileWrites(a).length,1,'confirmed upload must not be sent twice');
 // Keep the existing canonical route owner; leave and return without selecting file again.
 await p.locator('[data-cabinet-nav=files]').click();await p.locator('[data-cabinet-nav=works]').click();
 await aCard.locator('[data-tas-homework-attachment-content]').getByText(pdfFile.name,{exact:true}).waitFor();assert.equal(fileWrites(a).length,1);assert.equal(submissions(a).length,0);
 // PDF staged bytes available only through explicit authenticated request.
 await download(p,aCard,a);
 // Lost final submit acknowledgement. Reconcile or retry exactly; never attach
 // twice, invent score or permit mutation of the uncertain exact fingerprint.
 await submit(aCard).click();await waitFor(()=>receipts.has(a.id),'fixture submission not sealed');
 await waitFor(async()=>await aCard.locator('form').count()===0||await aCard.getByRole('alert').count()>0||await aCard.getByRole('status').count()>0,'submission reconciliation state');
 if(await aCard.locator('form').count()){
  const answer=aCard.getByRole('textbox',{name:'Ваш ответ'});assert.equal(await answer.evaluate(e=>e.readOnly),true);
  if(await submit(aCard).isEnabled())await submit(aCard).click();
 }
 // Server reads the already sealed submission after refresh. No synthetic grade.
 await button(p,'Обновить').click();await waitFor(async()=>await aCard.locator('form').count()===0,'sealed file-only work must become read-only');
 assert.ok(submissions(a).length<=2);assert.equal(receipts.size,1);assert.equal(a.answer,null);assert.equal(a.scorePercent,null);assert.ok(sealed(a));expectReport(0,16);
 await aCard.locator('[data-tas-homework-attachment-content]').getByText(pdfFile.name,{exact:true}).waitFor();assert.equal(await picker(aCard).count(),0);
 // B: loss before commit. Retry same upload ID and bytes, then deliberately
 // remove it; the new file must get a new ID, never silently reuse old object.
 await picker(bCard).setInputFiles(draftPhoto);await upload(bCard).click();await retry(bCard).waitFor();
 assert.equal(records.has(b.id),false);assert.equal(fileWrites(b).length,1);await retry(bCard).click();
 await waitFor(()=>records.has(b.id),'retry lacked verified stage');await bCard.locator('[data-tas-homework-attachment-content]').getByText(draftPhoto.name,{exact:true}).waitFor();
 assert.equal(fileWrites(b).length,2);assert.equal(fileWrites(b)[0].attachmentId,fileWrites(b)[1].attachmentId);assert.equal(fileWrites(b)[0].digest,fileWrites(b)[1].digest);
 const removalId=records.get(b.id).meta.id;await button(bCard,'Убрать вложение').click();await waitFor(()=>!records.has(b.id),'explicit removal not committed');
 assert.equal(removed.has(removalId),true);await picker(bCard).setInputFiles(finalPhoto);await upload(bCard).click();await waitFor(()=>records.has(b.id),'replacement not verified');
 await bCard.locator('[data-tas-homework-attachment-content]').getByText(finalPhoto.name,{exact:true}).waitFor();assert.notEqual(records.get(b.id).meta.id,removalId);
 await bCard.getByRole('textbox',{name:'Ваш ответ'}).fill('4');await submit(bCard).click();await waitFor(()=>sealed(b),'typed+file not atomically submitted');
 await waitFor(async()=>await bCard.locator('form').count()===0,'typed+file remains pending');assert.equal(b.answer,'4');assert.equal(b.scorePercent,null);assert.equal(submissions(b).length,1);
 // C: unavailable private storage must not disable ordinary legacy text.
 assert.equal(await picker(cCard).count()===0||await picker(cCard).isDisabled(),true);
 await cCard.getByRole('textbox',{name:'Ваш ответ'}).fill('Только текст');await submit(cCard).click();await waitFor(()=>receipts.has(c.id),'ordinary text submission missing');assert.equal(submissions(c).length,1);assert.equal(fileWrites(c).length,0);
 await p.setViewportSize({width:320,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 assert.equal(grades(),0);expectReport(0,16);
 // Existing teacher review sees only exact sealed attachment, never uploads or
 // storage URL/credentials. A file-only numeric rubric stays manual-only.
 const staff=await context(true),t=await cabinet(staff);await t.locator('[data-cabinet-nav=homework]').click();await t.getByRole('heading',{name:'Домашние задания',exact:true}).waitFor();
 const stages=t.getByRole('navigation',{name:'Этапы сдачи'}),drawer=t.getByRole('dialog',{name:'Домашнее задание',exact:true});
 async function open(r){await t.getByRole('tab',{name:'По этапам',exact:true}).click();await button(stages,/Сдано к проверке/).click();await t.locator('[data-tas-homework-card]').filter({hasText:r.title}).getByRole('button').click();await drawer.getByRole('heading',{name:r.title,exact:true}).waitFor();}
 async function close(){await button(drawer,'Закрыть').click();await drawer.waitFor({state:'hidden'});}
 const score=()=>drawer.getByLabel('Оценка, %',{exact:true}),recommend=()=>button(drawer,'Получить рекомендацию');
 await open(a);await drawer.getByText(pdfFile.name,{exact:true}).waitFor();
 await drawer.getByText('Нет текстового ответа для числовой рекомендации. Проверьте работу вручную.',{exact:true}).waitFor();
 assert.ok(reads.some(r=>r.role==='teacher'&&r.path===teacherRoot+'/assignments/'+a.id+'/review'));
 assert.equal(counts(a,true),0);assert.equal(await recommend().count(),0);assert.equal(await score().inputValue(),'');
 await download(t,drawer,a,true);allowARead=false;
 const da=await response(t,'GET',attachmentPath(a,true)+'/'+records.get(a.id).meta.id+'/content',()=>button(drawer,'Скачать PDF').click());assert.equal(da.status(),404);
 await drawer.getByRole('alert').waitFor();assert.equal(grades(),0);assert.equal(a.scorePercent,null);
 // Explicit manual grade remains single old official writer. No numeric
 // suggestion merely because photo/PDF had marks or a pinned rubric.
 await score().fill('70');const grade=await response(t,'POST',teacherRoot+'/grades',()=>button(drawer,'Сохранить оценку').click());assert.ok(grade.ok());await drawer.getByText('Оценка сохранена.',{exact:true}).waitFor();expectReport(35,44);await close();
 // Typed+file numeric recommendation uses only explicit typed answer. Image
 // is lazy and protected, and its temporary Blob URL is not persisted.
 await open(b);await drawer.getByText(finalPhoto.name,{exact:true}).waitFor();assert.equal(counts(b,true),0);
 await button(drawer,'Показать изображение').click();const img=drawer.locator('img[src^="blob:"]');await img.waitFor();await waitFor(async()=>await img.evaluate(el=>el.complete&&el.naturalWidth===1),'valid 1px image did not decode');
 const blob=await img.getAttribute('src');assert.ok(blob?.startsWith('blob:'));assert.equal(counts(b,true),1);
 await button(drawer,'Скрыть изображение').click();await img.waitFor({state:'detached'});
 assert.equal(await t.evaluate(async url=>{try{await fetch(url);return true;}catch{return false;}},blob),false,'temporary image URL still readable after hide');
 await recommend().click();await waitFor(()=>evaluation!==null,'typed numeric request absent');await button(drawer,'Использовать в оценке').waitFor();
 assert.equal(await score().inputValue(),'');assert.equal(b.scorePercent,null);assert.equal(grades(),1);expectReport(35,44);
 allowBRead=false;await button(drawer,'Показать изображение').click();await drawer.getByRole('alert').waitFor();assert.equal(await img.count(),0);assert.equal(counts(b,true),2);
 await t.setViewportSize({width:390,height:844});assert.equal(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
 // Hold a valid binary response past drawer close and same-tab account
 // switch. It cannot create an orphan preview or restore prior tenant data.
 allowBRead=true;holdBRead=true;await button(drawer,'Показать изображение').click();await waitFor(()=>enteredBRead,'held teacher binary request did not begin');
 try{
  await close();await t.setViewportSize({width:1440,height:900});await button(t,'Выйти').click();await t.getByLabel('Почта преподавателя',{exact:true}).fill('south@example.invalid');await t.getByLabel('Пароль',{exact:true}).fill(teacherPassword);await button(t,'Войти').click();await t.locator('[data-cabinet-nav=homework]').click();await t.getByRole('heading',{name:'Домашние задания',exact:true}).waitFor();
 }finally{releaseBRead?.();}
 await t.waitForTimeout(100);
 assert.equal(await t.getByText(finalPhoto.name,{exact:true}).count(),0);assert.equal(await t.locator('[data-tas-homework-card]').filter({hasText:b.title}).count(),0);assert.equal(await t.locator('img[src^="blob:"]').count(),0);
 assert.equal(reads.filter(r=>r.role==='pupil'&&r.path.startsWith('teacher/')).length,0);
 assert.equal(grades(),1);assert.equal(receipts.size,3);assert.equal(old.scorePercent,0);
 assert.deepEqual(f.requests.filter(r=>!['GET','HEAD'].includes(r.method)&&!r.path.includes('sessions')),[],'no legacy/gradebook mutations');
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS native homework attachments canonical browser: file-only PDF, exact upload retry/removal, sealed receipt and text+file, ordinary text, protected download/photo lifecycle, file-only manual review, typed-only recommendation, sole explicit grade, 80/20, mobile and role scope. Synthetic HTTP journal.');
}finally{await browser?.close();await f.close();}
