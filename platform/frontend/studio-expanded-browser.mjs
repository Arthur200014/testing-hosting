import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {makeIntegrationFixture,dimensions} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';

// One cross-mechanic cabinet lifecycle, with manifest-pinned product assets.
// This synthetic HTTP fixture proves browser/contract wiring and private-state
// boundaries, not independent PostgreSQL immutability or grading correctness.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
// A narrow benign PDF fixture: no embedded script, links or external source.
const mediaTitle='QA материал Studio',fileId='00008100-0000-4000-8000-000000008100';
const stream='0 0 0 RG 2 w 70 500 m 170 400 l 260 500 l S\n';
const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'endstream'];
let pdf='%PDF-1.7\n',offsets=[0];for(const [i,obj] of objs.entries()){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}
const xref=Buffer.byteLength(pdf);pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
const bytes=Buffer.from(pdf),sha256=createHash('sha256').update(bytes).digest('hex');
const f=await makeIntegrationFixture({pdfSamples:[{title:mediaTitle,bytes}]}), date='2026-12-24T00:00:00Z';
const oldTitle='QA Studio: первая версия', newTitle='QA Studio: геометрия и практика';
const privateNote='Синтетическое личное обоснование, не отправлять';
const geometryTitle='QA плоский чертёж', spatialTitle='QA пирамида', proofGiven='AB = AC в треугольнике ABC', proofGoal='Докажите равенство углов B и C.';
const pairPrompt='QA: сопоставьте термины', firstTerm='Медиана QA';
const lessonRoot='teacher/studio/lessons', deliveryRoot='teacher/studio/assignments', pupilRoot='student/studio/assignments';
const clone=x=>structuredClone(x), relative=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const uuid=value=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const attempts=new Map(),assignments=new Map(),versions=new Map(),writes=[],reads=[],bad=[],errors=[];
let draft=null, lessonId=null, browser, mediaAllowed=true, mediaClassAttached=false;
const rejectedAssignments=[];
const mediaReads=[];
const metadata=()=>({id:lessonId,title:draft.document.title,draftRevision:draft.revision,latestVersion:versions.size||null,updatedAt:date});
// Matching pairs intentionally provide a public self-check, not an official
// hidden rubric. Only numeric questions have a teacher-only grading payload.
function learnerDocument(doc){return {schemaVersion:doc.schemaVersion,title:doc.title,pages:doc.pages.map(page=>({id:page.id,blocks:page.blocks.map(({id,type,version,config})=>({id,type,version,config:type==='media'?{label:config.label,contentType:config.contentType}:clone(config)}))}))};}
const assertPupilSafe=json=>assert.doesNotMatch(JSON.stringify(json),/"(?:rubric|correctAnswer|tolerance|fileId|sha256)"/);
async function dispatch(route){
 const q=route.request(),u=new URL(q.url()),path=relative(u),method=q.method();
 if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))bad.push('Unexpected request origin '+u.hostname);return route.abort('blockedbyclient');}
 if(path==='teacher/materials'&&method==='GET'&&u.searchParams.get('pageSize')==='30'){
  assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');
  return route.fulfill({status:200,json:{items:[{id:'00008000-0000-4000-8000-000000008000',fileId,title:mediaTitle,fileName:mediaTitle+'.pdf',sizeBytes:bytes.length,contentType:'application/pdf',url:'',createdAt:date,revision:1,folderId:null,canManage:true,canReuse:true}],nextCursor:null}});
 }
 if(!path.includes('/studio/'))return route.continue();
 try{
  const auth=q.headers().authorization,teacher=auth==='Bearer synthetic-qa-north',learner=auth==='Bearer synthetic-qa-pupil';
  const reply=(status,json)=>{if(learner)assertPupilSafe(json);return route.fulfill({status,json,headers:{'cache-control':'no-store'}});};
  if(path.startsWith('teacher/')&&!teacher||path.startsWith('student/')&&!learner)return reply(403,{code:'forbidden'});
  if(method==='GET'&&/^(?:teacher|student)\/studio\/assignments\/[a-f0-9-]{36}\/bank-assessment$/.test(path))return reply(404,{code:'bank_assessment_unavailable'});
  if(method==='GET')reads.push({path,side:learner?'student':'teacher'});
  if(path==='teacher/studio/media/'+fileId+'/reference'&&method==='GET'){
   mediaReads.push({side:'teacher',path});return reply(200,{fileId,sha256,contentType:'application/pdf',label:mediaTitle,sizeBytes:bytes.length});
  }
  if(path===lessonRoot&&method==='GET')return reply(200,draft?[metadata()]:[]);
  if(path.startsWith(lessonRoot+'/')){
   const [id,resource,part,...spare]=path.slice(lessonRoot.length+1).split('/');assert.ok(uuid(id));assert.deepEqual(spare,[]);
   if(lessonId&&id!==lessonId)return reply(404,{code:'not_found'});
   if(method==='GET'&&!resource)return draft?reply(200,{...metadata(),document:clone(draft.document)}):reply(404,{code:'not_found'});
   if(method==='PUT'&&resource==='draft'){
    const body=q.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['document','expectedRevision']);
    assert.equal(body.expectedRevision,draft?.revision??0);assert.equal(body.document.schemaVersion,1);
    lessonId=id;draft={document:clone(body.document),revision:(draft?.revision??0)+1};
    writes.push({method,path,body});return reply(200,{...metadata(),document:clone(draft.document)});
   }
   if(method==='POST'&&resource==='publish'){
    const body=q.postDataJSON();assert.deepEqual(Object.keys(body),['expectedRevision']);assert.equal(body.expectedRevision,draft.revision);
    const version=versions.size+1,row={id,version,sourceDraftRevision:draft.revision,publishedAt:date,document:clone(draft.document)};
    versions.set(version,row);writes.push({method,path,body});return reply(200,clone(row));
   }
   if(method==='GET'&&resource==='versions'){
    const row=versions.get(Number(part));return row?reply(200,clone(row)):reply(404,{code:'not_found'});
   }
  }
  if(path.startsWith(deliveryRoot+'/')&&method==='PUT'){
   const id=path.slice(deliveryRoot.length+1),body=q.postDataJSON();assert.ok(uuid(id));
   assert.deepEqual(Object.keys(body).filter(k=>k!=='lessonId').sort(),['classId','classKind','recipientMembershipId','studioLessonId','version']);
   assert.deepEqual({studioLessonId:body.studioLessonId,classId:body.classId,classKind:body.classKind,recipientMembershipId:body.recipientMembershipId},{studioLessonId:lessonId,classId:dimensions.classId,classKind:'individual',recipientMembershipId:dimensions.memberId});
   assert.equal(body.lessonId??null,null);assert.ok(versions.has(body.version));assert.ok(!assignments.has(id));
   if(body.version===2&&!mediaClassAttached){rejectedAssignments.push({id,body});return reply(409,{code:'attach_class_materials_first'});}
   const a={id,...body,lessonId:null,createdAt:date};assignments.set(id,a);writes.push({method,path,body});return reply(201,a);
  }
  if(path==='student/studio/sessions'&&method==='GET')return reply(200,[]);
  if(path===pupilRoot&&method==='GET')return reply(200,{items:[...assignments.values()].map(row=>({id:row.id,title:versions.get(row.version).document.title,version:row.version,createdAt:row.createdAt,status:attempts.get(row.id)?.status??'assigned'})),nextOffset:null});
  if(path.startsWith(pupilRoot+'/')){
   const [id,operation,...rest]=path.slice(pupilRoot.length+1).split('/');
   const row=assignments.get(id);if(!row)return reply(404,{code:'not_found'});
   const doc=versions.get(row.version).document,attempt=attempts.get(id)??null;
   if(method==='GET'&&operation==='blocks'){
    const [blockId,resource,...spare]=rest;assert.deepEqual(spare,[]);assert.equal(resource,'content');
    const media=doc.pages.flatMap(p=>p.blocks).find(b=>b.id===blockId&&b.type==='media');
    assert.ok(media&&row.version===2);assert.equal(media.config.fileId,fileId);assert.equal(media.config.sha256,sha256);
    assert.equal(u.search,'');assert(!path.includes(fileId));assert(!path.includes(sha256));
    mediaReads.push({side:'student',path});if(!mediaAllowed)return reply(404,{code:'not_found'});
    return route.fulfill({status:200,body:bytes,headers:{'content-type':'application/pdf','cache-control':'no-store','x-content-type-options':'nosniff'}});
   }
   assert.deepEqual(rest,[]);
   if(method==='GET'&&!operation)return reply(200,{id,title:doc.title,version:row.version,document:learnerDocument(doc),attempt:clone(attempt)});
   if(method==='POST'&&operation==='attempt'){
    const body=q.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['answers','expectedRevision','operationId','submit']);assert.ok(uuid(body.operationId));
    assert.equal(row.version,2);assert.equal(body.expectedRevision,attempt?.revision??0);assert.notEqual(attempt?.status,'submitted');
    const numeric=doc.pages.flatMap(p=>p.blocks).filter(b=>b.type==='numeric-question');
    assert.equal(numeric.length,1);assert.deepEqual(body.answers,[{blockId:numeric[0].id,value:1}]);
    assert.doesNotMatch(JSON.stringify(body),/геометрия|обоснование|matching|proof-practice|geometry-3d/);
    const next={id:'00009991-0000-4000-8000-000000009991',revision:(attempt?.revision??0)+1,status:body.submit?'submitted':'draft',answers:clone(body.answers),submittedAt:body.submit?date:null,points:body.submit?1:null,maxPoints:body.submit?1:null};
    attempts.set(id,next);writes.push({method,path,body});return reply(200,next);
   }
  }
  assert.fail('Unexpected Studio request '+method+' '+path);
 }catch(error){bad.push(String(error));return route.fulfill({status:500,json:{code:'test_contract_error'}});}
}
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const role=(root,r,name)=>root.getByRole(r,{name,exact:typeof name==='string'});
const box=(root,name)=>role(root,'textbox',name);
const nav=p=>p.locator('[data-cabinet-nav="studio"]');
const block=(root,type)=>root.locator('[data-studio-block="'+type+'"]');
async function context(teacher,viewport){
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport,reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.route('**/*',dispatch);await ctx.addCookies([{name:teacher?'qa_teacher':'qa_student',value:teacher?'north':'1',url:f.origin,httpOnly:true}]);return ctx;
}
async function cabinet(ctx,kind){
 const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(f.url+kind+'.html');const ready=p.locator('[data-tas-react-shell][data-cabinet-role="'+kind+'"]'),retry=button(p,'Повторить');
 await ready.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await ready.waitFor();return p;
}
async function write(p,method,path,fn){
 const [r]=await Promise.all([p.waitForResponse(r=>r.request().method()===method&&path(relative(new URL(r.url())))),fn()]);
 assert.ok(r.ok(),method+' '+r.url()+' → '+r.status());return r.json();
}
const equalNoWrites=(n,label)=>assert.equal(writes.length,n,label);
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const teacher=await context(true,{width:1440,height:900}),t=await cabinet(teacher,'teacher');
 await nav(t).click();const studio=t.locator('[data-tas-studio]');
 await studio.getByText('Другие способы',{exact:true}).click();await button(studio,'Урок с параметром').click();await box(studio,'Название урока').fill(oldTitle);
 const save=async()=>{const r=await write(t,'PUT',x=>x.startsWith(lessonRoot+'/')&&x.endsWith('/draft'),()=>button(studio,'Сохранить черновик').click());await studio.getByText('Черновик сохранён.',{exact:true}).waitFor();return r;};
 const publish=async(version)=>{
  await button(studio,'Опубликовать').click();const confirm=role(t,'dialog','Публикация урока');
  const r=await write(t,'POST',x=>x===lessonRoot+'/'+lessonId+'/publish',()=>button(confirm,'Опубликовать версию').click());
  assert.equal(r.version,version);await studio.getByText('Опубликована версия '+version+'.',{exact:true}).waitFor();return r;
 };
 const assign=async(version)=>{
  await button(studio,'Назначить ученику').click();const form=role(t,'dialog','Назначить урок ученику');
  await chooseSelect(role(form,'combobox','Опубликованная версия'),String(version));
  await chooseSelect(role(form,'combobox','Класс'),'individual:'+dimensions.classId);
  await chooseSelect(role(form,'combobox','Ученик'),dimensions.memberId);
  if(version===2){
   const [reject]=await Promise.all([t.waitForResponse(r=>r.request().method()==='PUT'&&relative(new URL(r.url())).startsWith(deliveryRoot+'/')),button(form,'Назначить урок').click()]);
   assert.equal(reject.status(),409);assert.equal((await reject.json()).code,'attach_class_materials_first');
   await form.getByRole('alert').filter({hasText:'Сначала прикрепите материалы урока к выбранному классу в библиотеке.'}).waitFor();
   assert.equal(assignments.size,1,'assignment must not grant materials implicitly');
   // Fixture models the teacher subsequently granting access in the existing
   // library workflow. Actual grant/role checks are exercised by .NET tests.
   mediaClassAttached=true;
  }
  const a=await write(t,'PUT',x=>x.startsWith(deliveryRoot+'/'),()=>button(form,'Назначить урок').click());
  assert.equal(a.version,version);await studio.getByText('Урок назначен. Версия '+version+'.',{exact:true}).waitFor();return a;
 };
 await save();const v1=await publish(1),a1=await assign(1);
 assert.deepEqual(v1.document.pages[0].blocks.map(b=>b.type),['theory','graph','numeric-question']);
 assert.equal(v1.document.pages.length,1);
 await box(studio,'Название урока').fill(newTitle);await button(studio,'Добавить страницу').click();
 await box(studio,'Текст объяснения').fill('Сравните плоские и пространственные объекты и отработайте термины.');
 async function add(type,label,n){
  await chooseSelect(role(studio,'combobox','Тип нового блока'),type);await button(studio,'Добавить блок').click();
  const s=role(studio,'region',label+' · блок '+n);await s.waitFor();return s;
 }
 const d2=await add('geometry','Геометрический чертёж',2);await box(d2,'Подпись чертежа').fill(geometryTitle);
 const d3=await add('geometry-3d','Стереометрия',3);
 await chooseSelect(role(d3,'combobox','Готовая фигура'),{label:'Четырёхугольная пирамида'});
 await button(d3,'Использовать фигуру').click();await box(d3,'Подпись пространственной фигуры').fill(spatialTitle);
 const pEditor=await add('proof-practice','Практика доказательства',4);await box(pEditor,'Дано').fill(proofGiven);await box(pEditor,'Доказать').fill(proofGoal);
 const mEditor=await add('matching','Сопоставление',5);await box(mEditor,'Инструкция').fill(pairPrompt);
 await mEditor.getByText('Пары · 3',{exact:true}).click();await box(mEditor,'Левая часть 1').fill(firstTerm);
 const mediaEditor=await add('media','Материал из библиотеки',6);
 await button(mediaEditor,'Выбрать материал').click();
 await chooseSelect(role(mediaEditor,'combobox','Файл из библиотеки'),fileId);await button(mediaEditor,'Подключить').click();
 await box(mediaEditor,'Подпись материала').waitFor();assert.equal(await box(mediaEditor,'Подпись материала').inputValue(),mediaTitle);
 assert.deepEqual(mediaReads.map(r=>r.side),['teacher'],'only explicit metadata pin, no binary load');
 await button(studio,'Предпросмотр').click();const preview=role(t,'dialog','Предпросмотр урока');
 await preview.getByLabel('Этапы урока').selectOption({index:1});
 async function verifyFigures(root){
  const planar=block(root,'geometry');await planar.getByText(geometryTitle,{exact:true}).waitFor();
  assert.equal(await planar.locator('[data-studio-geometry-point]').count(),4);assert.equal(await planar.locator('[data-studio-geometry-line]').count(),3);assert.equal(await planar.locator('[data-studio-geometry-circle]').count(),1);
  const spatial=block(root,'geometry-3d');await spatial.getByText(spatialTitle,{exact:true}).waitFor();
  assert.equal(await spatial.locator('[data-studio-geometry-edge]').count(),8);const svg=spatial.locator('[data-studio-geometry]');
  const before=await svg.getAttribute('data-studio-geometry-azimuth');await role(spatial,'slider','Поворот вокруг оси Z').press('ArrowRight');
  assert.notEqual(await svg.getAttribute('data-studio-geometry-azimuth'),before);
  await block(root,'proof-practice').getByText(proofGoal,{exact:false}).waitFor();await block(root,'matching').getByText(pairPrompt,{exact:true}).waitFor();
 }
 await verifyFigures(preview);await block(preview,'media').getByText(mediaTitle,{exact:true}).waitFor();
 assert.equal(f.requests.filter(r=>r.path.includes('/files/')&&r.path.endsWith('/content')).length,0,'teacher preview does not automatically fetch material');
 equalNoWrites(3,'expansion preview must be local');await button(preview,'Закрыть').click();
 const saved=await save();assert.equal(saved.draftRevision,2);assert.deepEqual(saved.document.pages[0],v1.document.pages[0]);
 const expandedPage=saved.document.pages[1];assert.deepEqual(expandedPage.blocks.map(b=>b.type),['theory','geometry','geometry-3d','proof-practice','matching','media']);
 assert.equal(expandedPage.blocks[2].config.vertices.length,5);assert.equal(expandedPage.blocks[2].config.edges.length,8);assert.equal(expandedPage.blocks[4].config.pairs[0].left,firstTerm);assert.deepEqual(expandedPage.blocks[5].config,{fileId,sha256,contentType:'application/pdf',label:mediaTitle});
 // Reopen only through canonical routes; verify the saved fields (not the old
 // in-memory editor), then publish the second immutable version.
 await button(studio,'К списку уроков').click();await t.reload();await studio.waitFor();await button(studio,'Открыть: '+newTitle).click();
 await studio.locator('[data-studio-author-page]').nth(1).click();await button(studio,'Изменить этап').click();
 await button(studio,'Настроить блок 2').click();assert.equal(await box(studio,'Подпись чертежа').inputValue(),geometryTitle);
 await button(studio,'Настроить блок 3').click();assert.equal(await box(studio,'Подпись пространственной фигуры').inputValue(),spatialTitle);
 await button(studio,'Настроить блок 4').click();assert.equal(await box(studio,'Доказать').inputValue(),proofGoal);
 await button(studio,'Настроить блок 6').click();assert.equal(await box(studio,'Подпись материала').inputValue(),mediaTitle);
 const v2=await publish(2);assert.deepEqual(v2.document,saved.document);
 await button(studio,'Версия 1').click();const old=role(t,'dialog','Опубликованная версия 1');
 await old.getByRole('heading',{name:oldTitle,exact:true}).waitFor();assert.equal(await old.locator('[data-studio-block=geometry],[data-studio-block=geometry-3d],[data-studio-block=proof-practice],[data-studio-block=matching],[data-studio-block=media]').count(),0);
 assert.equal(await old.getByLabel('Этапы урока').locator('option').count(),1);assert.deepEqual(versions.get(1),v1);await button(old,'Закрыть').click();
 const a2=await assign(2);assert.equal(rejectedAssignments.length,1);equalNoWrites(6,'two versions: two saves, two publications, two explicit assignments');await teacher.close();

 const pupil=await context(false,{width:390,height:844}),p=await cabinet(pupil,'student');
 if(!await nav(p).isVisible())await button(p,'Открыть меню').click();await nav(p).click();
 const openAssignment=async(a,title)=>{await button(p,'Открыть: '+title).click();const d=p.locator('[data-tas-studio-assignment-id="'+a.id+'"]');await d.waitFor();return d;};
 let detail=await openAssignment(a1,oldTitle);await detail.locator('[data-studio-renderer=student]').waitFor();
 assert.equal(await button(detail,'Страница 2').count(),0);assert.equal(await detail.getByRole('slider').count(),1);await button(detail,'К списку уроков').click();
 detail=await openAssignment(a2,newTitle);await detail.locator('[data-studio-renderer=student]').waitFor();
 await button(detail,'Страница 2').click();await verifyFigures(detail);
 const proof=block(detail,'proof-practice'),game=block(detail,'matching');await box(proof,'Обоснование шага 1').fill(privateNote);
 for(const pair of expandedPage.blocks[4].config.pairs)await chooseSelect(role(game,'combobox','Соответствие: '+pair.left),{label:pair.right});
 await button(game,'Проверить пары').click();await game.getByRole('status').getByText(/Все пары совпали.*только самопроверка/).waitFor();
 equalNoWrites(6,'3D rotation, proof notes and matching never call an attempt API');
 assert.equal(await detail.getByText(/правильный ответ|допуск|проверить ответ/i).count(),0,'no official rubric UI');
 assert.equal(await detail.locator('iframe').count(),0,'new mechanics are declarative renderer blocks, not embeddings');
 const media=block(detail,'media');await media.getByText(mediaTitle,{exact:true}).waitFor();
 assert.deepEqual(mediaReads.map(r=>r.side),['teacher'],'student opening a lesson does not auto-fetch binary material');
 assert(!((await media.innerHTML()).includes(fileId)||(await media.innerHTML()).includes(sha256)),'student must not carry teacher file ID or digest in markup');
 const downloads=[];p.on('download',d=>downloads.push(d));
 const [download]=await Promise.all([p.waitForEvent('download'),button(media,'Скачать PDF').click()]);
 assert.equal(download.suggestedFilename(),mediaTitle+'.pdf');assert.deepEqual(await readFile(await download.path()),bytes,'download returns exact authorized fixture bytes');
 assert.deepEqual(mediaReads.map(r=>r.side),['teacher','student']);
 mediaAllowed=false;await button(media,'Скачать PDF').click();await media.getByRole('alert').filter({hasText:'Материал недоступен. Проверьте доступ и повторите попытку.'}).waitFor();
 assert.equal(downloads.length,1,'revocation must not mint another download');assert.deepEqual(mediaReads.map(r=>r.side),['teacher','student','student']);
 assert.equal(await media.locator('iframe,object,embed').count(),0,'PDF is explicitly downloaded, not embedded');
 const viewport=await detail.evaluate(el=>({page:document.documentElement.clientWidth,body:document.body.scrollWidth,detail:el.scrollWidth}));assert(viewport.body<=viewport.page+1,JSON.stringify(viewport));
 // Only the original numeric question may affect the authoritative result.
 await button(detail,'Страница 1').click();const numeric=box(detail,/Сколько решений уравнения/);await numeric.fill('1');
 const receipt=await write(p,'POST',x=>x===pupilRoot+'/'+a2.id+'/attempt',()=>button(detail,'Сохранить ответы').click());assert.equal(receipt.status,'draft');
 await detail.getByText('Ответы сохранены.',{exact:true}).waitFor();
 // Private state is preserved across pages within this renderer, but not a reload.
 await button(detail,'Страница 2').click();assert.equal(await box(proof,'Обоснование шага 1').inputValue(),privateNote);
 await p.goto(f.url+'student.html#studio-assignment='+a2.id);await p.reload();detail=p.locator('[data-tas-studio-assignment-id="'+a2.id+'"]');await detail.locator('[data-studio-renderer=student]').waitFor();
 await button(detail,'Страница 2').click();assert.equal(await box(block(detail,'proof-practice'),'Обоснование шага 1').inputValue(),'');
 assert.equal(await role(block(detail,'matching'),'combobox','Соответствие: '+firstTerm).textContent(),'Выберите пару');
 equalNoWrites(7,'reopen must not automatically send private practice');
 await button(detail,'Страница 1').click();assert.equal(await box(detail,/Сколько решений уравнения/).inputValue(),'1');
 await button(detail,'Сдать урок').click();const submitted=await write(p,'POST',x=>x===pupilRoot+'/'+a2.id+'/attempt',()=>button(p,'Подтвердить сдачу').click());
 assert.deepEqual({status:submitted.status,points:submitted.points,max:submitted.maxPoints},{status:'submitted',points:1,max:1});
 await detail.getByRole('heading',{name:'Результат: 1 из 1',exact:true}).waitFor();
 equalNoWrites(8,'official score includes only the original numeric block');
 assert.equal(attempts.has(a1.id),false,'viewing the previous version never mutates its attempt');
 assert(!writes.some(x=>JSON.stringify(x).includes(privateNote)),'private proof text must never leave the viewer');
 assert(!reads.some(x=>x.side==='student'&&x.path.startsWith('teacher/')),'student never requests teacher-only stored lesson/rubric');
 assert.deepEqual(f.requests.filter(r=>!['GET','HEAD'].includes(r.method)&&!r.path.includes('sessions')),[],'no legacy/gradebook mutations');
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS Studio expanded canonical flow: geometry/3D/proof/matching/media editor, explicit metadata pin and protected PDF (byte compare/revocation/class attach), common preview, saved reopen, immutable pre-expansion V1 and expanded V2 assignments, private student practice, numeric-only official attempt, mobile 390px. Synthetic HTTP fixture.');
}finally{await browser?.close();await f.close();}
