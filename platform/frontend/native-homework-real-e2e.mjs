import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {registerPupil} from '../test-fixtures/student-password.mjs';
import {chooseSelect,selectValue} from './select-browser-helpers.mjs';
import {auditPracticeUx,assertHomeworkDensity} from './practice-homework-ux-audit.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const api=process.env.TAS_REAL_API;
assert.equal(api,'http://127.0.0.1:18081');
const local=process.env.TAS_QA_LOCAL_DISPOSABLE==='1';
if(local){
 assert.notEqual(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.PGHOST,'127.0.0.1');assert.match(process.env.PGPORT,/^[0-9]{4,5}$/);
 assert.match(process.env.POSTGRES_DB,/^tas_homework_qa_[0-9a-f]{12}$/);
 assert.equal(process.env.PGDATABASE,process.env.POSTGRES_DB);assert.equal(process.env.PGUSER,process.env.POSTGRES_USER);
 assert.match(process.env.TAS_QA_LOCAL_PGDATA,/^\/tmp\/tas-[A-Za-z0-9._/-]+$/);
 assert.match(process.env.TAS_QA_LOCAL_PSQL,/^\/tmp\/tas-[A-Za-z0-9._/-]+\/psql$/);
 assert.equal(process.env.TAS_IMPECCABLE,undefined,'local detector not run');
 const identity=execFileSync(process.env.TAS_QA_LOCAL_PSQL,['-X','-At','-v','ON_ERROR_STOP=1','-c',"SELECT current_database() || '|' || current_setting('data_directory') || '|' || host(inet_server_addr()) || '|' || inet_server_port()"],{encoding:'utf8'}).trim();
 assert.equal(identity,[process.env.POSTGRES_DB,process.env.TAS_QA_LOCAL_PGDATA,'127.0.0.1',process.env.PGPORT].join('|'));
}else{
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.POSTGRES_DB,'platform_tests');
 assert.equal(process.env.POSTGRES_USER,'platform_tests');
 assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-homework-qa-[0-9]+-[0-9a-f]{8}$/);
}
function runSql(input){
 if(local)return execFileSync(process.env.TAS_QA_LOCAL_PSQL,['-X','-v','ON_ERROR_STOP=1'],{input,stdio:['pipe','ignore','pipe']});
  const db=execFileSync('docker',['ps','--filter','label=com.docker.compose.project='+process.env.TAS_REAL_COMPOSE_PROJECT,'--filter','label=com.docker.compose.service=db','--format','{{.ID}}'],{encoding:'utf8'}).trim();assert.match(db,/^[a-f0-9]{12,64}$/);
 return execFileSync('docker',['exec','-i',db,'psql','-U','platform_tests','-d','platform_tests','-v','ON_ERROR_STOP=1'],{input,stdio:['pipe','ignore','pipe']});
}
assert.ok(process.env.TAS_REAL_TEST_PASSWORD?.length>=16);
const output=process.env.TAS_SCREENSHOT_DIR;
assert.ok(output);await mkdir(output,{recursive:true});
const canonical='/board-pilot/cabinet/';
const dist=new URL('./react-cabinets-dist/',import.meta.url);
const manifest=JSON.parse(await readFile(new URL('react-cabinets.manifest.json',dist),'utf8'));
const assets=new Map();
for(const entry of manifest.files){
 assert.match(entry.fileName,/^[a-zA-Z0-9._-]+$/);
 const bytes=await readFile(new URL(entry.fileName,dist));
 assert.equal(bytes.length,entry.bytes);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256);
 assets.set(entry.fileName,bytes);
}
assert.ok(assets.has('teacher-react.mjs')&&assets.has('student-react.mjs'));
const mime={mjs:'text/javascript',js:'text/javascript',css:'text/css',woff2:'font/woff2',woff:'font/woff',svg:'image/svg+xml',webp:'image/webp',png:'image/png',txt:'text/plain'};
async function call(path,token,body,expected=200,method=body?'POST':'GET'){
 const r=await fetch(api+'/api/v1/'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'manual'});
 const accepted=Array.isArray(expected)?expected:[expected];
 assert.ok(accepted.includes(r.status),method+' '+path+' status '+r.status+' expected '+accepted.join('/'));
 const text=await r.text();return text?JSON.parse(text):null;
}
async function loginBound(credentials){
 // Keep the normal auth limiter. A transient 429 waits for server retry time,
 // never changes limiter configuration or fabricates a credential claim.
 for(let attempt=0;attempt<2;attempt++){
  const r=await fetch(api+'/api/v1/student-sessions/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...credentials,persistent:true}),redirect:'manual'});
  if(r.status===429&&attempt===0){const retry=Number(r.headers.get('retry-after'));await new Promise(resolve=>setTimeout(resolve,(Number.isFinite(retry)&&retry>0?Math.min(retry,60):60)*1000+1000));continue;}
  assert.equal(r.status,200,'persistent pupil password login');
  const session=await r.json();assert.ok(typeof session.accessToken==='string'&&session.accessToken.length>32);return session.accessToken;
 }
 throw new Error('Persistent pupil login rate limited');
}
const study={};
for(const side of ['north','south']){
 const workspace='tas-homework-qa-'+side,email='homework-qa-'+side+'@example.invalid';
 const {accessToken:token}=await call('teacher-sessions',null,{workspace,email,password:process.env.TAS_REAL_TEST_PASSWORD});
 const [program]=await call('teacher/programs',token);assert.ok(program);
 const pupils=[];
 for(let i=1;i<=(side==='north'?2:1);i++){
  const pupil=await call('teacher/students',token,{requestId:randomUUID(),programId:program.id,studentName:'QA '+side+' ученик '+i},201);
  const individual=await call('teacher/classes',token,{requestId:randomUUID(),studentMembershipId:pupil.membershipId,title:'QA '+side+' class '+i,durationMinutes:60},201);
  const registered=await registerPupil(call,token,individual.id);
  pupils.push({...pupil,individual,credentials:registered.credentials,legacyToken:registered.session.accessToken,token:await loginBound(registered.credentials)});
 }
 const group=side==='north'?await call('teacher/groups',token,{requestId:randomUUID(),title:'QA группа',memberIds:pupils.map(p=>p.membershipId),durationMinutes:60},201):null;
 study[side]={workspace,email,token,program,pupils,group};
}
const {north,south}=study;
const [alice,bob]=north.pupils;const [outsider]=south.pupils;
const progressPath='student/progress?from='+new Date(Date.now()-2*86400000).toISOString().slice(0,10)+'&to='+new Date(Date.now()+2*86400000).toISOString().slice(0,10);
const path='homework/native/assignments';
const teacher='teacher/'+path;
const tasks='teacher/homework/native/tasks';
const bank=await call('teacher/practice/tasks?'+new URLSearchParams({exam:'ОГЭ',subject:'Математика',limit:'100'}),north.token);
assert.equal(bank.items.length,23,'all synthetic bank tasks present');
// Pin one family deterministically using its source identifiers, not random order.
const pin=(f,n)=>{const t=bank.items.find(t=>t.sourceId==='fixture-'+f+'-'+n);assert.ok(t);return {taskId:t.id,revision:t.revision};};
const p6=pin(1,6),p7=pin(1,7),p8=pin(1,8);
const denied=[403,404];
const privateMarker=/QA_PRIVATE_SOLUTION_|"accepted"\s*:|"acceptedTables"\s*:/;
const noLeak=x=>assert.doesNotMatch(JSON.stringify(x),privateMarker,'no private answer or rubric before policy allows reveal');
const work=(id,token)=>call(path+'/'+id+'/work',token);
const tWork=(id,token=north.token)=>call(teacher+'/'+id+'/work',token);
const policy={timerMinutes:null,allowLate:false,allowResubmission:true,reveal:'afterSubmission'};
const start=(id,token,operationId=randomUUID())=>call(path+'/'+id+'/start',token,{operationId},[200,201]);
const draft=(id,token,version,itemId,values,operationId=randomUUID(),expected=[200,201])=>call(path+'/'+id+'/draft',token,{operationId,version,itemId,...values},expected,'PUT');
const submit=(id,token,version,submissionId=randomUUID(),expected=[200,201])=>call(path+'/'+id+'/submit',token,{submissionId,version},expected);
async function makeTask(title,items,p=policy){
 return call(tasks,north.token,{requestId:randomUUID(),programId:north.program.id,title,prompt:'QA synthetic native homework',items,policy:p},201);
}
async function assign(task,pupil,deadlineAt=new Date(Date.now()+3600000).toISOString()){
 const body={requestId:randomUUID(),taskId:task.id,membershipIds:[pupil.membershipId],deadlineHours:24,deadlineAt,individualClassId:pupil.individual.id};
 const route='teacher/homework/native/context-assignments';
 const ids=await call(route,north.token,body,201);
 const again=await call(route,north.token,body,200);assert.deepEqual(again,ids);
 assert.equal(ids.length,1);return ids[0];
}
function attemptVersion(w){assert.ok(Number.isInteger(w.attempt.version));return w.attempt.version;}
async function afterServer(timestamp){const ms=Date.parse(timestamp)-Date.now();assert.ok(Number.isFinite(ms)&&ms<=120000,'bounded fixture server timestamp');if(ms>=0)await new Promise(r=>setTimeout(r,ms+1000));}
async function poll(fn,predicate,label){
 const deadline=Date.now()+15000;let value;
 do{value=await fn();if(predicate(value))return value;await new Promise(r=>setTimeout(r,150));}while(Date.now()<deadline);
 throw new Error('Timed out: '+label);
}
const browser=await chromium.launch({headless:true,executablePath:process.env.TAS_CHROMIUM||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader',...(process.env.TAS_IMPECCABLE?['--remote-debugging-port=9222','--remote-debugging-address=127.0.0.1']:[])]});
const errors=[],failures=[];
async function phase(name,fn){try{await fn();}catch(e){failures.push(name);console.error('FAIL '+name+': '+e.message);}}
async function tab(role){
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 // Canonical candidate entry and exact manifest bytes; only React static assets
 // are locally fulfilled because the production-only admission is not enabled
 // in IntegrationTests. Every API call, login and write reaches true ASP.NET.
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==api)return r.abort('blockedbyclient');
  if(u.pathname===canonical+role+'.html'&&r.request().method()==='GET'){
   const marker='<meta charset="utf-8">';
   if(local){
    const raw=await readFile(new URL('../'+role+'.html',import.meta.url),'utf8'),published='https://arthur200014-testing-hosting-8c4e.twc1.net';
    assert.ok(raw.includes(marker)&&raw.includes(published));
    const tags='<meta name="tas-board-hosted" content="'+api+'"><meta name="tas-board-transport" content="signalr-test"><meta name="tas-react-'+role+'" content="1">';
    return r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:raw.replaceAll(published,api).replace(marker,marker+tags)});
   }
   const res=await r.fetch();assert.equal(res.status(),200);
   const html=await res.text();assert.ok(html.includes(marker));
   return r.fulfill({response:res,body:html.replace(marker,marker+'<meta name="tas-react-'+role+'" content="1">')});
  }
  if(u.pathname.startsWith(canonical+'react/')){
   const name=u.pathname.slice((canonical+'react/').length);
   const bytes=assets.get(name);assert.ok(bytes,'only exact candidate manifest assets');
   return r.fulfill({status:200,body:bytes,contentType:mime[name.split('.').at(-1)],headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
  }
  // Random-named local DB cannot enable the existing hosted SignalR contract
  // (its guard requires exact platform_tests). For cabinet read-only metadata
  // only, use the actual non-hosted IntegrationTests board API, not a mock.
  if(local&&r.request().method()==='GET'&&/^\/board-pilot\/api\/v1\/(?:student|teacher)\/board-prototype\/(?:classes|boards)$/.test(u.pathname)){
   return r.continue({url:api+u.pathname.slice('/board-pilot'.length)+u.search});
  }
  if(local&&u.pathname.startsWith(canonical)){
   const name=u.pathname.slice(canonical.length);assert.match(name,/^[a-zA-Z0-9_-]+\.(?:mjs|css)$/);
   const bytes=await readFile(new URL('../'+name,import.meta.url));return r.fulfill({status:200,body:bytes,contentType:mime[name.split('.').at(-1)]});
  }
  return r.continue();
 });
 const page=await ctx.newPage();page.setDefaultTimeout(20000);
 page.on('pageerror',e=>errors.push(e.name));
 return {ctx,page};
}
async function loginTeacher(page,t){
 await page.goto(api+canonical+'teacher.html?tas-view=homework');
 await page.getByLabel('Почта преподавателя',{exact:true}).fill(t.email);
 await page.getByLabel('Пароль',{exact:true}).fill(process.env.TAS_REAL_TEST_PASSWORD);
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.locator('[data-tas-react-shell][data-cabinet-role="teacher"]').waitFor();
}
async function loginStudent(page,p){
 await page.goto(api+canonical+'student.html');
 await page.getByLabel('Логин',{exact:true}).fill(p.credentials.login);
 await page.getByLabel('Пароль',{exact:true}).fill(p.credentials.password);
 const [response]=await Promise.all([page.waitForResponse(r=>r.url()===api+'/api/v1/student-sessions/login'&&r.request().method()==='POST'),
  page.getByRole('button',{name:'Войти',exact:true}).click()]);
 assert.equal(response.status(),200);assert.equal(response.request().postDataJSON().persistent,true,'actual cabinet login must bind session');
 const body=await response.json();assert.ok(typeof body.accessToken==='string'&&body.accessToken.length>32);
 await page.locator('[data-tas-react-shell][data-cabinet-role="student"]').waitFor();
 return body.accessToken;
}
async function go(page,route){
 const row=page.locator('[data-cabinet-nav="'+route+'"]');
 if(!await row.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
 await row.click();
 await page.locator('[data-tas-react-shell][data-cabinet-route="'+route+'"]').waitFor();
}
const audits=process.env.TAS_NATIVE_HOMEWORK_DESIGN_AUDIT==='1'?await import('./native-homework-design-audit.mjs'):null;
const impeccable=process.env.TAS_NATIVE_HOMEWORK_DESIGN_AUDIT==='1'?await import('./native-homework-impeccable-audit.mjs'):null;
async function assertSelectionSurface(page){
 const panel=page.locator('.tdz-native-selection');await panel.waitFor();
 const samples=await page.locator('.tdz-native-selection,.tdz-native-results,[data-tas-linked-kit-preview] article').evaluateAll(nodes=>nodes.map(el=>{
  const style=getComputedStyle(el),color=style.backgroundColor,kind=el.className;
  // Rows deliberately have no nested card fill. Follow the *effective* surface
  // through only the result-panel ancestry and reject any intervening texture.
  const boundary=el.closest('.tdz-native-results,.tdz-native-selection');
  const images=[];let surface=el,actual=color;
  while(surface){
   const current=getComputedStyle(surface);images.push(current.backgroundImage);actual=current.backgroundColor;
   if(actual!=='rgba(0, 0, 0, 0)'&&actual!=='transparent')break;
   if(surface===boundary){surface=null;break;}
   surface=surface.parentElement;
  }
  const probe=document.createElement('span');probe.style.cssText='position:absolute;visibility:hidden;pointer-events:none';el.append(probe);
  try{probe.style.backgroundColor=boundary?.classList.contains('tdz-native-selection')?'var(--tas-surface-soft)':'var(--tas-surface)';return {tag:el.tagName,kind,color,actual,images,withinPanel:!!surface&&!!boundary&&(surface===el||surface===boundary||boundary.contains(surface)),expected:getComputedStyle(probe).backgroundColor};}
  finally{probe.remove();}
 }));
 assert.ok(samples.length>=2,'selection and results surfaces must be present');
 assert.equal(samples.find(s=>s.kind.includes('tdz-native-selection'))?.tag,'SECTION','native selection is not global legacy ASIDE');
 for(const sample of samples){
  assert.ok(sample.withinPanel,'native task/selection must have a solid surface within result panel');
  assert.ok(sample.images.every(image=>image==='none'),'native task/selection must not inherit decorative gradient: '+sample.kind+' '+sample.images.join('|'));
  assert.equal(sample.actual,sample.expected,'effective native task/selection must use actual theme surface: '+sample.kind);
  if(sample.kind.includes('tdz-native-results')||sample.kind.includes('tdz-native-selection'))assert.equal(sample.color,sample.expected,'panel must own opaque surface');
 }
 console.log('PASS homework selection and result surfaces flat, effective theme surface, no legacy gradient');
}
async function audit(page,label,root,themes=false){
 if(audits){try{await audits.auditHomeworkScreen(page,{label,artifactDir:output,root});if(themes)await audits.auditHomeworkThemes(page,{label,artifactDir:output,root});}catch(e){failures.push('design '+label);console.error('FAIL design '+label+': '+e.message);}}
 await page.screenshot({path:output+'/'+label+'.png'});
 if(impeccable&&['teacher-queue','teacher-builder','student-player'].includes(label))try{await impeccable.auditHomeworkImpeccable(page,{label,artifactDir:output});}catch(e){failures.push('Impeccable '+label);console.error('FAIL Impeccable '+label+': '+e.message);}
}

async function openLegacyComposer(page){
 await page.getByRole('tab',{name:'Наборы',exact:true}).click();
 const disclosure=page.locator('.tse-catalog-history:is(details)');if(await disclosure.getAttribute('open')===null)await disclosure.locator('summary').click();
 await page.getByRole('button',{name:'Назначить разовое из банка',exact:true}).click();
}
try{
 await phase('legacy unstructured compatibility',async()=>{
  const legacy=await call(tasks,north.token,{requestId:randomUUID(),programId:north.program.id,title:'QA legacy unstructured',prompt:'Вычислите 2+2'},201);
  const [id]=await call('teacher/homework/native/context-assignments',north.token,{requestId:randomUUID(),taskId:legacy.id,membershipIds:[alice.membershipId],individualClassId:alice.individual.id,deadlineHours:24},201);
  const row=(await call(path,alice.legacyToken)).find(x=>x.id===id);assert.ok(row&&!row.structured);
  await call('homework/native/submissions',alice.legacyToken,{submissionId:randomUUID(),assignmentId:id,answer:'4'},201);
  assert.equal((await call(teacher,north.token)).find(x=>x.id===id).answer,'4');
  console.log('PASS existing unstructured compatibility token and submission still work');
 });
 await phase('reusable saved set editor and exact version assignment',async()=>{
 const t=await tab('teacher');await loginTeacher(t.page,north);await go(t.page,'homework');
 const editor=t.page.locator('[data-tas-saved-set-workspace]');
 await t.page.getByRole('tab',{name:'Наборы',exact:true}).waitFor();
 await t.page.getByRole('button',{name:/Создать набор/}).first().click();
 await editor.getByRole('heading',{name:'Выберите задания по номерам'}).waitFor();
 await editor.getByRole('textbox',{name:'Название набора'}).fill('QA reusable native set');
 const program=editor.locator('.tse-program .tas-select-trigger');
 if(await program.count())await chooseSelect(program,north.program.id);
 await editor.getByRole('button',{name:'ОГЭ',exact:true}).click();
 await editor.getByRole('button',{name:'Выбрать вручную',exact:true}).click();
 await editor.locator('[data-tas-set-manual-number="6"]').click();
 const row=editor.locator('[data-tas-set-bank-task="'+p6.taskId+'"]');
 await row.waitFor();await row.getByRole('button',{name:'Добавить задачу',exact:true}).click();
 const [saved]=await Promise.all([t.page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/teacher/homework/native/tasks')),editor.getByRole('button',{name:'Сохранить набор',exact:true}).click()]);
 assert.ok(saved.ok());const first=await saved.json();assert.ok(first.id);const exact=saved.request().postDataJSON().items;assert.equal(exact.length,1);
 const firstRow=t.page.locator('[data-tas-saved-set="'+first.id+'"]');await firstRow.waitFor();
 assert.equal((await call(teacher,north.token)).some(x=>x.title==='QA reusable native set'),false,'save-only must not issue homework');
 await firstRow.getByRole('button',{name:'Редактировать QA reusable native set'}).click();
 const name=editor.getByRole('textbox',{name:'Название набора'});await name.fill('QA reusable native revision');
 const [revised]=await Promise.all([t.page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/teacher/homework/native/tasks')),editor.getByRole('button',{name:'Сохранить новую версию',exact:true}).click()]);
 assert.ok(revised.ok());const revision=await revised.json();assert.equal(revised.request().postDataJSON().supersedesTaskId,first.id);assert.deepEqual(revised.request().postDataJSON().items,exact.map(i=>({...i,maxPoints:i.maxPoints??1})));
 const current=t.page.locator('[data-tas-saved-set="'+revision.id+'"]');await current.waitFor();assert.equal(await firstRow.count(),0);
 await current.getByRole('button',{name:'Назначить',exact:true}).click();
 const assignDialog=t.page.getByRole('dialog',{name:'Назначить ДЗ',exact:true});
 await assignDialog.getByRole('button',{name:/QA north ученик 1/}).first().click();
 const [issued]=await Promise.all([t.page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/teacher/homework/native/assignments')),assignDialog.getByRole('button',{name:'Назначить ДЗ',exact:true}).click()]);
 assert.ok(issued.ok());assert.equal(issued.request().postDataJSON().taskId,revision.id);
 await assignDialog.waitFor({state:'hidden'});const assigned=(await call(teacher,north.token)).find(x=>x.title==='QA reusable native revision'&&x.membershipId===alice.membershipId);assert.ok(assigned);
 assert.deepEqual((await tWork(assigned.id)).items.map(i=>({taskId:i.taskId,revision:i.revision})),exact.map(i=>({taskId:i.taskId,revision:i.revision})));
 console.log('PASS real saved-only set, immutable exact revision, latest catalog and direct assignment');
 });
 await phase('teacher and student browser',async()=>{
 // Require the real teacher composer to create a bank-backed assignment.
 const t=await tab('teacher');await loginTeacher(t.page,north);
 await go(t.page,'homework');await t.page.getByRole('tab',{name:'На проверку',exact:true}).click();
 await audit(t.page,'teacher-queue','[data-tas-react-shell]',true);
 if(audits){
  await go(t.page,'practice');await auditPracticeUx(t.page,'teacher',output);await go(t.page,'homework');
  const dialog=t.page.getByRole('dialog',{name:'Назначить ДЗ',exact:true});
  await audits.auditHomeworkThemes(t.page,{label:'teacher-builder',artifactDir:output,root:'[data-tas-native-bank-builder]',
   open:async()=>{
    await openLegacyComposer(t.page);
    await dialog.waitFor();
    await chooseSelect(dialog.getByLabel('Получатель',{exact:true}),alice.membershipId);
    await dialog.getByRole('button',{name:'Далее: задание',exact:true}).click();
    const bank=dialog.locator('[data-tas-native-bank-builder]');
    await bank.getByRole('button',{name:'Расширенный конструктор',exact:true}).click();
    await chooseSelect(bank.getByLabel('Экзамен',{exact:true}),'ОГЭ');
    await chooseSelect(bank.getByLabel('Номер',{exact:true}),'6');
    await bank.locator('[data-tas-bank-task="'+p6.taskId+'"]').getByRole('button',{name:'Добавить',exact:true}).click();
    await bank.locator('[data-tas-selected-pins] article').waitFor();
   },close:async()=>{await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();await dialog.waitFor({state:'hidden'});}
  });
 }

 await openLegacyComposer(t.page);
 const compose=t.page.getByRole('dialog',{name:'Назначить ДЗ'});
 await compose.waitFor();
 await chooseSelect(compose.getByLabel('Получатель',{exact:true}),alice.membershipId);
 await compose.getByRole('button',{name:'Далее: задание',exact:true}).click();
 await compose.getByLabel('Название задания',{exact:true}).fill('QA native bank homework');
 const builder=compose.locator('[data-tas-native-bank-builder]');
 await builder.waitFor();
 if(audits){
  // Short-screen quick stress: the entire queue may need inner scrolling, but
  // the generation control and wizard navigation must remain available together.
  await chooseSelect(builder.getByLabel('Экзамен',{exact:true}),'ОГЭ');
  await t.page.setViewportSize({width:320,height:640});
  for(const n of [1,6,7,8,9]){
   await chooseSelect(builder.getByLabel('Номер',{exact:true}),String(n));
   await builder.getByRole('button',{name:'Добавить номер в подбор',exact:true}).click();
  }
  assert.equal(await builder.locator('.tdz-native-quick-list span').count(),9);
  const generate=builder.locator('.tdz-native-generate'),footer=compose.locator('.tdz-wizard-actions');
  const g=await generate.boundingBox(),f=await footer.boundingBox();
  assert.ok(g&&f&&g.y+g.height<=f.y+1&&f.y+f.height<=640,'quick generation and navigation stay inside 320×640');
  assert.ok(await generate.evaluate(el=>{const b=el.getBoundingClientRect();const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return hit===el||el.contains(hit);}), 'generation control physically reachable');
  assert.equal(await builder.locator('.tdz-native-bank-controls').evaluate(el=>getComputedStyle(el).overflowY),'auto');
  await t.page.screenshot({path:output+'/teacher-builder-quick-stress-320.png',animations:'disabled'});
  await builder.getByRole('button',{name:'Очистить подбор',exact:true}).click();
  await t.page.setViewportSize({width:1440,height:900});
  await chooseSelect(builder.getByLabel('Номер',{exact:true}),'0');
 }
 await builder.getByRole('button',{name:'Расширенный конструктор',exact:true}).click();
 await assertSelectionSurface(t.page);
 await chooseSelect(builder.getByLabel('Экзамен',{exact:true}),'ОГЭ');
 // Actual paginated OGE bank with linked common conditions: the first screen
 // never mounts eight massive repeated maps/statements, and the pager is reachable.
 if(audits){
  const first=builder.locator('[data-tas-bank-task]').first();await first.waitFor();
  await t.page.setViewportSize({width:1280,height:720});
  await t.page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const viewport=await compose.boundingBox(),action=await first.locator('.tdz-native-add').boundingBox(),pager=await builder.locator('.tdz-native-results nav').boundingBox();
  assert.ok(viewport&&action&&pager&&action.y+action.height<=pager.y,'first OGE add/preview and pager visible at 1280×720');
  assert.equal(await builder.locator('[data-tas-bank-task] img,[data-tas-bank-task] .tdz-native-statement').count(),0);
  await t.page.screenshot({path:output+'/teacher-builder-oge-page-1280.png',animations:'disabled'});
  await t.page.setViewportSize({width:1440,height:900});
 }
 await chooseSelect(builder.getByLabel('Номер',{exact:true}),'6');
 await builder.locator('[data-tas-bank-task="'+p6.taskId+'"]').waitFor();
 const filters=builder.locator('.tdz-native-filter-disclosure');
 assert.equal(await filters.getAttribute('open'),null,'advanced homework filters collapsed initially');
 await filters.locator('summary').click();
 await chooseSelect(filters.getByLabel('Банк',{exact:true}),'qa-partial-bank');
 await builder.getByText('По этим фильтрам задач нет.',{exact:true}).waitFor();
 await filters.getByRole('button',{name:'Сбросить фильтры',exact:true}).click();
 await builder.locator('[data-tas-bank-task="'+p6.taskId+'"]').waitFor();
 await chooseSelect(filters.getByLabel('Сложность',{exact:true}),'easy');
 await filters.locator('summary').click();
 assert.equal(await filters.getAttribute('open'),null);
 for(const [number,pin] of [[6,p6],[7,p7],[8,p8]]){
  await chooseSelect(builder.getByLabel('Номер',{exact:true}),String(number));
  await builder.locator('[data-tas-bank-task="'+pin.taskId+'"]').getByRole('button',{name:'Добавить',exact:true}).click();
 }
 if(audits)await assertHomeworkDensity(t.page,compose,builder,output);
 await audit(t.page,'teacher-builder','[data-tas-native-bank-builder]');
 const title='QA native bank homework';
 await compose.getByRole('button',{name:'Далее: срок',exact:true}).click();
 const extras=compose.locator('.tdz-compose-extras');
 assert.equal(await extras.getAttribute('open'),null,'advanced deadline settings collapsed initially');
 await extras.locator('summary').click();
 assert.ok(await extras.getByLabel('Таймер, минут (необязательно)').isVisible());
 await extras.locator('summary').click();
 await compose.getByRole('button',{name:'Назад',exact:true}).click();
 assert.equal(await builder.getByRole('button',{name:'Расширенный конструктор',exact:true}).getAttribute('aria-pressed'),'true');
 assert.equal(await builder.locator('[data-tas-selected-pins] article').count(),3,'going back keeps selected task pins');
 assert.equal(await selectValue(builder.getByLabel('Номер',{exact:true})),'8','going back keeps number');
 await filters.locator('summary').click();
 assert.equal(await selectValue(filters.getByLabel('Сложность',{exact:true})),'easy','going back keeps advanced filters');
 await filters.locator('summary').click();
 await compose.getByRole('button',{name:'Далее: срок',exact:true}).click();
 await chooseSelect(compose.getByLabel('Когда показать решения',{exact:true}),'afterSubmission');
 console.log('PASS homework filters/reset, pinned basket and advanced mode survive step navigation');
 await audit(t.page,'teacher-settings','dialog[open]');
 const [assigned]=await Promise.all([t.page.waitForResponse(r=>r.request().method()==='POST'&&/homework\/native\/(?:context-)?assignments$/.test(r.url())),
  compose.getByRole('button',{name:'Создать и назначить',exact:true}).click()]);assert.ok(assigned.ok());
 await compose.waitFor({state:'hidden'});
 const row=(await call(teacher,north.token)).find(x=>x.title===title&&x.membershipId===alice.membershipId);
 assert.ok(row,'teacher UI must create the exact persisted assignment');
 const id=row.id;
 const before=await work(id,alice.token);assert.equal(before.items.length,3);noLeak(before);
 assert.equal(before.items[0].taskId??p6.taskId,p6.taskId);
 await call(path+'/'+id+'/work',null,undefined,401);
 await call(path+'/'+id+'/work',alice.legacyToken,undefined,401);
 assert.equal((await call(path,alice.legacyToken)).some(x=>x.id===id),false,'unbound list cannot show structured summary');
 await call(path+'/'+id+'/start',alice.legacyToken,{operationId:randomUUID()},401);
 await call(path+'/'+id+'/draft',alice.legacyToken,{operationId:randomUUID(),version:attemptVersion(before),itemId:before.items[0].itemId,answer:'8'},401,'PUT');
 await call(path+'/'+id+'/submit',alice.legacyToken,{submissionId:randomUUID(),version:attemptVersion(before)},401);
 await call(path+'/'+id+'/work',bob.token,undefined,denied);
 await call(path+'/'+id+'/work',outsider.token,undefined,denied);
 await call(teacher+'/'+id+'/work',south.token,undefined,denied);
 await call(teacher+'/'+id+'/work',alice.token,undefined,denied);
 assert.equal((await call(path,bob.token)).some(x=>x.id===id),false);
 assert.equal((await call(path,outsider.token)).some(x=>x.id===id),false);
 assert.equal((await call(teacher,south.token)).some(x=>x.id===id),false);
 await call('student/practice/tasks/'+p6.taskId+'/solution?revision=1',alice.token,undefined,denied);
 await call('student/practice/tasks/'+p6.taskId+'/solution',alice.token,undefined,denied);
 await call('student/practice/tasks/'+p6.taskId+'/check',alice.token,{revision:1,answer:'8'},denied);
 console.log('PASS teacher bank assignment, two-tenant and peer IDOR, private solution/check denied');

 // Edit actual answer and drawing, wait for persisted API state, and reload.
 const s=await tab('student');const browserToken=await loginStudent(s.page,alice);
 if(audits){await go(s.page,'practice');await auditPracticeUx(s.page,'student',output);}
 await go(s.page,'works');
 const cardById=s.page.locator('[data-testid="native-homework-card"][data-assignment-id="'+id+'"]');
 await cardById.getByTestId('native-homework-open').click();
 const player=s.page.getByTestId('native-homework-workspace');await player.waitFor();
 const answer=player.getByTestId('native-homework-answer');
 await answer.fill('8');
 await poll(()=>work(id,alice.token),w=>w.items[0].draft?.answer==='8','answer autosave');
 const board=player.getByTestId('native-homework-board');
 const svg=board.locator('svg[tabindex]').first();await svg.waitFor();await svg.scrollIntoViewIfNeeded();const bounds=await svg.boundingBox();assert.ok(bounds);
 await s.page.mouse.move(bounds.x+bounds.width*.25,bounds.y+bounds.height*.25);
 await s.page.mouse.down();await s.page.mouse.move(bounds.x+bounds.width*.50,bounds.y+bounds.height*.55,{steps:10});await s.page.mouse.up();
 const firstInk=await poll(()=>work(id,alice.token),w=>w.items[0].draft?.drawing?.strokes?.length>0,'drawing autosave');
 await board.getByRole('button',{name:'Ластик',exact:true}).click();
 await svg.scrollIntoViewIfNeeded();const eraseBounds=await svg.boundingBox();assert.ok(eraseBounds);
 await s.page.mouse.move(eraseBounds.x+eraseBounds.width*.25,eraseBounds.y+eraseBounds.height*.25);await s.page.mouse.down();await s.page.mouse.up();
 const erased=await poll(()=>work(id,alice.token),w=>w.items[0].draft?.drawing?.strokes?.length===0,'eraser persisted');
 assert.equal(erased.items[0].draft.answer,'8','eraser does not erase the answer');
 await board.getByRole('button',{name:'Отменить действие',exact:true}).click();
 const restoredInk=await poll(()=>work(id,alice.token),w=>w.items[0].draft?.drawing?.strokes?.length>0,'undo eraser persisted');
 assert.deepEqual(restoredInk.items[0].draft.drawing,firstInk.items[0].draft.drawing);
 await board.getByRole('button',{name:'Карандаш',exact:true}).click();
 await board.getByRole('button',{name:'+ Лист',exact:true}).click();
 const sheet=board.locator('svg[tabindex]').first();await sheet.waitFor();await sheet.scrollIntoViewIfNeeded();const secondBounds=await sheet.boundingBox();assert.ok(secondBounds);
 await s.page.mouse.move(secondBounds.x+secondBounds.width*.2,secondBounds.y+secondBounds.height*.2);await s.page.mouse.down();await s.page.mouse.move(secondBounds.x+secondBounds.width*.6,secondBounds.y+secondBounds.height*.5,{steps:10});await s.page.mouse.up();
 const bothSheets=await poll(()=>work(id,alice.token),w=>w.items[0].draft?.drawing?.pages?.[0]?.strokes?.length>0,'second drawing sheet autosave');
 await board.getByRole('button',{name:'Очистить',exact:true}).click();
 const cleared=await poll(()=>work(id,alice.token),w=>w.items[0].draft?.drawing?.pages?.[0]?.strokes?.length===0,'clear active sheet persisted');
 assert.deepEqual(cleared.items[0].draft.drawing.strokes,bothSheets.items[0].draft.drawing.strokes,'clearing page two preserves page one');
 await board.getByRole('button',{name:'Отменить действие',exact:true}).click();
 const saved=await poll(()=>work(id,alice.token),w=>w.items[0].draft?.drawing?.pages?.[0]?.strokes?.length>0,'undo clear persisted');
 assert.deepEqual(saved.items[0].draft.drawing,bothSheets.items[0].draft.drawing);
 noLeak(saved);
 await audit(s.page,'student-player','[data-testid="native-homework-workspace"]',true);
 await s.page.reload();await s.page.locator('[data-tas-react-shell][data-cabinet-role="student"]').waitFor();
 await go(s.page,'works');if(!await player.isVisible())await cardById.getByTestId('native-homework-open').click();
 await player.locator('[data-item-id="'+saved.items[1].itemId+'"][aria-current="step"]').waitFor();
 await player.locator('[data-item-id="'+saved.items[0].itemId+'"]').click();
 await answer.waitFor();assert.equal(await answer.inputValue(),'8');
 const reloaded=await work(id,alice.token);assert.deepEqual(reloaded.items[0].draft,saved.items[0].draft);
 await player.getByTestId('native-homework-next').click();
 await player.locator('[data-native-choice][value="10"]').check();
 await poll(()=>work(id,alice.token),w=>w.items[1].draft?.answer==='10','choice autosave');
 await player.getByTestId('native-homework-submit').click();
 const submitted=await poll(()=>work(id,alice.token),w=>!!w.attempt.submittedAt,'partial submit');
 assert.ok(submitted.items[0].result?.correct===true,'auto correct');
 assert.equal(submitted.items[1].result.correct,false,'wrong choice is incorrect');
 assert.ok(!submitted.items[2].draft?.answer,'partial submission with manual item blank allowed');
 await player.getByTestId('native-homework-result').getByText('Развёрнутые задания, ожидающие проверки: 1',{exact:true}).waitFor();
 await player.getByTestId('native-homework-item-result').getByText('Неверно',{exact:true}).waitFor();
 await player.locator('[data-item-id="'+submitted.items[0].itemId+'"]').click();
 await player.getByTestId('native-homework-item-result').getByText('Верно',{exact:true}).waitFor();
 await player.getByTestId('native-homework-item-result').getByText('QA_PRIVATE_SOLUTION_1_6',{exact:true}).first().waitFor();
 await audit(s.page,'student-results','[data-testid="native-homework-workspace"]');
 await call(path+'/'+id+'/draft',bob.token,{operationId:randomUUID(),version:attemptVersion(saved),itemId:saved.items[0].itemId,answer:'attacker'},denied,'PUT');
 await call('homework/native/submissions',alice.token,{submissionId:randomUUID(),assignmentId:id,answer:'legacy bypass'},[400,409]);
 assert.deepEqual((await work(id,alice.token)).items[0].draft,saved.items[0].draft);
 // Review exact assignment in teacher queue, preserve pupil ink, add a distinct overlay.
 await t.page.reload();await t.page.locator('[data-tas-react-shell][data-cabinet-role="teacher"]').waitFor();await go(t.page,'homework');await t.page.getByRole('tab',{name:'На проверку',exact:true}).click();
 const reviewCard=t.page.locator('li[data-tas-homework-card]').filter({hasText:title});
 await reviewCard.locator('button.tas-dz-card').click();
 const review=t.page.locator('[data-tas-structured-review]');await review.waitFor();
 await review.getByRole('navigation',{name:'Задания работы'}).getByRole('button',{name:/№ 6/}).click();
 const overlay=review.getByRole('application',{name:/^Рукописное решение и замечания/});await overlay.scrollIntoViewIfNeeded();const tb=await overlay.boundingBox();assert.ok(tb);
 await t.page.mouse.move(tb.x+tb.width*.18,tb.y+tb.height*.15);await t.page.mouse.down();await t.page.mouse.move(tb.x+tb.width*.62,tb.y+tb.height*.2,{steps:10});await t.page.mouse.up();
 await overlay.focus();await overlay.press('Space');await overlay.press('ArrowRight');await overlay.press('ArrowDown');await overlay.press('Space');
 await review.getByLabel('Комментарий учителя').fill('QA annotation');
 await review.getByRole('button',{name:'Сохранить проверку'}).click();
 const annotated=await poll(()=>tWork(id),w=>w.items[0].result?.teacherDrawing?.strokes?.length>=2,'pointer and keyboard teacher annotations');
 assert.deepEqual(annotated.items[0].draft.drawing,saved.items[0].draft.drawing,'teacher overlay must not replace student ink');
 await review.getByRole('navigation',{name:'Задания работы'}).getByRole('button',{name:/№ 8/}).click();
 await review.getByRole('button',{name:'Неверно',exact:true}).click();
 await review.getByLabel('Комментарий учителя').fill('QA manual blank');
 await review.getByRole('button',{name:'Сохранить проверку'}).click();
 const graded=await poll(()=>tWork(id),w=>w.scorePercent===33,'final score after teacher review');
 assert.equal(graded.items[2].result.correct,false);
 await audit(t.page,'teacher-review','[data-tas-structured-review]');
 assert.equal((await work(id,alice.token)).scorePercent,33);
 await s.page.reload();await s.page.locator('[data-tas-react-shell][data-cabinet-role="student"]').waitFor();await go(s.page,'works');if(!await player.isVisible())await cardById.getByTestId('native-homework-open').click();
 await player.getByTestId('native-homework-result').getByText(/33%/).waitFor();
 assert.equal(await player.getByTestId('native-homework-result').getByText(/Развёрнутые задания, ожидающие проверки/).count(),0,'completed manual review clears pending count');
 await player.locator('[data-item-id="'+graded.items[2].itemId+'"]').click();
 await player.getByTestId('native-homework-item-result').getByText('QA manual blank',{exact:true}).waitFor();
 // Actual UI logout revokes this browser's session, not the independent bound
 // API token. Even a previously authorized token cannot replay work afterward.
 await go(s.page,'account');
 const [logout]=await Promise.all([
  s.page.waitForResponse(r=>r.url()===api+'/api/v1/student-sessions/logout'&&r.request().method()==='POST'),
  s.page.getByRole('region',{name:'Аккаунт',exact:true}).getByRole('button',{name:'Выйти',exact:true}).click(),
 ]);assert.equal(logout.status(),204);
 await s.page.getByLabel('Логин',{exact:true}).waitFor();
 const revokedRead=await call(path+'/'+id+'/work',browserToken,undefined,[401,403]);
 assert.ok(!revokedRead?.items&&revokedRead?.scorePercent==null,'revoked session returns no work or grade');noLeak(revokedRead);
 const revokedWrite=await call(path+'/'+id+'/draft',browserToken,{operationId:randomUUID(),version:attemptVersion(graded),itemId:graded.items[0].itemId,answer:'revoked'},[401,403],'PUT');noLeak(revokedWrite);
 assert.equal((await work(id,alice.token)).scorePercent,33,'separate active session remains valid and durable grade unchanged');
 console.log('PASS actual browser logout revokes structured work read/write without revoking independent bound session');
 console.log('PASS real teacher review, immutable pupil ink, separate teacher overlay and final persisted grade');
 console.log('PASS persisted answer/board, reload, partial submission, legacy bypass denied');
 });
 await phase('advanced exact OGE family and all exam sources',async()=>{
 const q=(provider,stimulusId,extra={})=>new URLSearchParams({exam:'ОГЭ',subject:'Математика',provider,stimulusId,offset:'0',limit:'5',...extra});
 const exactPath=(provider,stimulus,extra={})=>'teacher/practice/tasks?'+q(provider,stimulus,extra);
 const families=[[1,'qa-homework-a','qa-stimulus-shared'],[2,'qa-homework-b','qa-stimulus-shared'],[3,'qa-homework-a','qa-stimulus-alt']];
 const groups=[];
 for(const [f,provider,stimulus] of families){
  const r=await call(exactPath(provider,stimulus,{bankId:'qa-homework-bank'}),north.token);
  assert.equal(r.total,5);assert.equal(r.offset,0);assert.equal(r.limit,5);assert.deepEqual(r.items.map(t=>t.number),[1,2,3,4,5]);
  assert.deepEqual(r.items.map(t=>({taskId:t.id,revision:t.revision})),[1,2,3,4,5].map(n=>pin(f,n)));
  assert.ok(r.items.every(t=>t.provider===provider&&t.stimulusId===stimulus));noLeak(r);groups.push(r.items);
 }
 assert.equal(new Set(groups.flatMap(g=>g.map(t=>t.id))).size,15,'provider-qualified families never silently mix');
 for(const [provider,stimulus,extra] of [
   ['qa-homework-b','qa-stimulus-alt',{}],
   ['qa-other-provider','qa-stimulus-shared',{}],
   ['qa-homework-b','qa-stimulus-shared',{bankId:'qa-does-not-exist'}],
   ['qa-homework-b','qa-stimulus-shared',{bankId:'qa-partial-bank'}],
 ])assert.equal((await call(exactPath(provider,stimulus,extra),north.token,undefined,409)).code,'linked_group_unavailable');
 await call(exactPath('qa-homework-b','qa-stimulus-shared',{number:'1'}),north.token,undefined,400);
 await call('student/practice/tasks?'+q('qa-homework-b','qa-stimulus-shared'),bob.token,undefined,403);
 console.log('PASS three exact provider/stimulus families, wrong bank/provider/partial rejected, student exact query denied');
 const t=await tab('teacher');await loginTeacher(t.page,north);await go(t.page,'homework');
 let variantPosts=0;t.page.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/practice/variants'))variantPosts++;});
 await openLegacyComposer(t.page);
 const compose=t.page.getByRole('dialog',{name:'Назначить ДЗ',exact:true});await compose.waitFor();
 await chooseSelect(compose.getByLabel('Получатель',{exact:true}),bob.membershipId);
 await compose.getByRole('button',{name:'Далее: задание',exact:true}).click();
 const title='QA exact selected OGE kit';await compose.getByLabel('Название задания',{exact:true}).fill(title);
 const builder=compose.locator('[data-tas-native-bank-builder]');await builder.waitFor();
 await builder.getByRole('button',{name:'Расширенный конструктор',exact:true}).click();
 // Real catalog and visible builder support all three canonical EGE sources.
 for(const exam of ['ЕГЭ (базовый уровень)','ЕГЭ (профильный уровень)','ЕГЭ (профильный уровень, сборник Ященко 2027)']){
  const page=await call('teacher/practice/tasks?'+new URLSearchParams({exam,subject:'Математика',limit:'100'}),north.token);
  assert.equal(page.items.length,1);await chooseSelect(builder.getByLabel('Экзамен',{exact:true}),exam);
  await builder.locator('[data-tas-bank-task="'+page.items[0].id+'"]').waitFor();
 }
 await chooseSelect(builder.getByLabel('Экзамен',{exact:true}),'ОГЭ');
 await chooseSelect(builder.getByLabel('Номер',{exact:true}),'1');
 const picked=pin(2,1);
 const selectedCard=builder.locator('[data-tas-bank-task="'+picked.taskId+'"]');
 const [previewResponse]=await Promise.all([
  t.page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/teacher/practice/tasks')&&new URL(r.url()).searchParams.get('provider')==='qa-homework-b'&&new URL(r.url()).searchParams.get('stimulusId')==='qa-stimulus-shared'),
  selectedCard.getByRole('button',{name:'Просмотреть этот комплект 1–5',exact:true}).click(),
 ]);
 assert.equal(previewResponse.status(),200);
 const preview=builder.locator('[data-tas-linked-kit-preview]');await preview.waitFor();
 assert.equal(await preview.locator('article').count(),5);
 const visual=await preview.innerText();assert.match(visual,/QA общее условие: комплект 2/);assert.doesNotMatch(visual,/QA общее условие: комплект [13]/);
 for(let n=1;n<=5;n++)assert.match(visual,new RegExp('QA номер '+n+':'));
 await assertSelectionSurface(t.page);
 await audit(t.page,'teacher-exact-kit','[data-tas-linked-kit-preview]');
 await preview.getByRole('button',{name:'Добавить этот комплект',exact:true}).click();
 await compose.getByRole('button',{name:'Далее: срок',exact:true}).click();
 const [created,assigned]=await Promise.all([
  t.page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/teacher/homework/native/tasks')),
  t.page.waitForResponse(r=>r.request().method()==='POST'&&/homework\/native\/(?:context-)?assignments$/.test(r.url())),
  compose.getByRole('button',{name:'Создать и назначить',exact:true}).click(),
 ]);
 assert.ok(created.ok()&&assigned.ok());
 const pins=created.request().postDataJSON().items.map(i=>({taskId:i.taskId,revision:i.revision}));
 assert.deepEqual(pins,[1,2,3,4,5].map(n=>pin(2,n)));
 await compose.waitFor({state:'hidden'});
 const row=(await call(teacher,north.token)).find(x=>x.title===title&&x.membershipId===bob.membershipId);assert.ok(row);
 assert.deepEqual((await tWork(row.id)).items.map(i=>({taskId:i.taskId,revision:i.revision})),pins);
 assert.equal(variantPosts,0,'advanced exact selection must never generate a random variant');
 console.log('PASS all EGE sources selectable; exact selected OGE card previews and assigns same five persisted pins without generation');
 });
 await phase('manual review, idempotency, privacy, revision and peer isolation',async()=>{
 // Independent exact backend exercises for operations which cannot be inferred
 // from UI success. A fresh task includes one auto and one manual item.
 const manualTask=await makeTask('QA manual review',[p6,{...p8,maxPoints:2}],{...policy,reveal:'afterGrading'});
 const mid=await assign(manualTask,bob);
 const startOp=randomUUID();await start(mid,bob.token,startOp);
 let m=await work(mid,bob.token);noLeak(m);
 await start(mid,bob.token,startOp);assert.equal(attemptVersion(await work(mid,bob.token)),attemptVersion(m));
 await call(path+'/'+mid+'/start',bob.token,{operationId:randomUUID()},409);
 await draft(mid,bob.token,attemptVersion(m),randomUUID(),{answer:'outside item'},randomUUID(),404);
 await draft(mid,bob.token,attemptVersion(m),m.items[0].itemId,{answer:'8',drawing:{strokes:[{color:'#222222',width:2,points:[{x:2,y:0}]}]}},randomUUID(),400);
 assert.equal(attemptVersion(await work(mid,bob.token)),attemptVersion(m),'invalid input must not mutate state');
 const op=randomUUID(),version=attemptVersion(m),item=m.items[0].itemId;
 await draft(mid,bob.token,version,item,{answer:'8'},op);
 const first=await work(mid,bob.token);
 await draft(mid,bob.token,version,item,{answer:'8'},op);
 assert.equal(attemptVersion(await work(mid,bob.token)),attemptVersion(first),'idempotent draft must not increment twice');
 await draft(mid,bob.token,version,item,{answer:'7'},randomUUID(),[409]);
 await draft(mid,bob.token,version,item,{answer:'999'},op,[409]);
 m=await work(mid,bob.token);
 const second=m.items[1].itemId;
 await draft(mid,bob.token,attemptVersion(m),second,{answer:'QA manual reasoning'});
 m=await work(mid,bob.token);const sid=randomUUID(),sv=attemptVersion(m);
 await submit(mid,bob.token,sv,sid);await submit(mid,bob.token,sv,sid);
 const done=await work(mid,bob.token);noLeak(done);
 assert.ok(done.attempt.submittedAt);const reviewed=await tWork(mid);
 const hiddenList=(await call(path,bob.token)).find(x=>x.id===mid);assert.equal(hiddenList.scorePercent,null);assert.equal(hiddenList.teacherFeedback,null);
 await call('teacher/homework/native/grades',north.token,{requestId:randomUUID(),assignmentId:mid,scorePercent:100,feedback:'legacy bypass'},409);
 await call(teacher+'/'+mid+'/review-item',south.token,{operationId:randomUUID(),version:attemptVersion(reviewed),itemId:second,correct:true,feedback:'foreign'},denied);
 const partialReview={operationId:randomUUID(),version:attemptVersion(reviewed),itemId:second,correct:false,points:1.5,feedback:'QA partial'};
 await call(teacher+'/'+mid+'/review-item',north.token,partialReview,[200,201]);
 const halfway=await work(mid,bob.token);assert.equal(halfway.items[1].result.points,1.5);assert.equal(halfway.scorePercent,83);
 await call(teacher+'/'+mid+'/review-item',north.token,partialReview,200);
 assert.equal(attemptVersion(await tWork(mid)),attemptVersion(halfway));
 await call(teacher+'/'+mid+'/review-item',north.token,{operationId:randomUUID(),version:attemptVersion(halfway),itemId:second,correct:true,points:2,feedback:'QA reviewed'},[200,201]);
 const final=await work(mid,bob.token);assert.equal(final.items[1].result.correct,true);assert.equal(final.scorePercent,100);
 assert.match(JSON.stringify(final),/QA reviewed/);
 const reopenOp=randomUUID();await call(teacher+'/'+mid+'/reopen',north.token,{operationId:reopenOp},[200,201]);const reopened=await work(mid,bob.token);
 assert.notEqual(reopened.attempt.id,done.attempt.id);assert.equal(reopened.attempt.submittedAt,null);
 await call(teacher+'/'+mid+'/reopen',north.token,{operationId:reopenOp},[200,201]);
 assert.equal((await work(mid,bob.token)).attempt.id,reopened.attempt.id);
 const auditHistory=(await tWork(mid)).history;assert.equal(auditHistory.length,1);assert.equal(auditHistory[0].reviews.length,2,'manual partial and correction independently audited');
 console.log('PASS idempotent and stale versions, manual review, policy reveal and reopen');

 // Real OГЭ linked 1–5 preserve the stimulus family, and two independent
 // assignments preserve different pins. Revision changes are isolated DB data.
 const aPins=[1,2,3,4,5].map(n=>pin(1,n)),bPins=[1,2,3,4,5].map(n=>pin(2,n));
 const aTask=await makeTask('QA OGE family A',aPins,{...policy,reveal:'never'});
 const bTask=await makeTask('QA OGE family B',bPins,{...policy,reveal:'never'});
 const groupRoute='teacher/homework/native/group-assignments';
 const groupAssign=async(task,pupil)=>(await call(groupRoute,north.token,{requestId:randomUUID(),taskId:task.id,membershipIds:[pupil.membershipId],groupClassId:north.group.id,deadlineHours:24},201))[0];
 const a=await groupAssign(aTask,alice),b=await groupAssign(bTask,bob);
 const wa=await tWork(a),wb=await tWork(b);
 assert.deepEqual(wa.items.map(i=>i.taskId),aPins.map(p=>p.taskId));
 assert.deepEqual(wb.items.map(i=>i.taskId),bPins.map(p=>p.taskId));
 assert.deepEqual(wa.items.map(i=>i.number),[1,2,3,4,5]);
 assert.deepEqual(wb.items.map(i=>i.number),[1,2,3,4,5]);
 for(const w of [wa,wb]){assert.equal(new Set(w.items.map(i=>i.stimulusId)).size,1);for(const i of w.items){assert.match(JSON.stringify(i.statement),/QA общее условие/);assert.match(JSON.stringify(i.statement),new RegExp('QA номер '+i.number+':'));}}
 const badMix=await call(tasks,north.token,{requestId:randomUUID(),programId:north.program.id,title:'QA invalid mixture',prompt:'QA',items:[aPins[0],bPins[1],aPins[2],aPins[3],aPins[4]],policy},400);assert.equal(badMix.code,'structured_pins_invalid');
 const linkedRequest={requestId:randomUUID(),taskId:aTask.id,membershipIds:[alice.membershipId,bob.membershipId],groupClassId:north.group.id,deadlineHours:24,variantMode:'equivalent'};
 const linkedIds=await call(groupRoute,north.token,linkedRequest,201);const linkedWorks=await Promise.all(linkedIds.map(i=>tWork(i)));
 assert.equal(linkedWorks.length,2);assert.equal(new Set(linkedWorks.flatMap(w=>w.items.map(i=>i.taskId))).size,10);
 assert.equal(new Set(linkedWorks.map(w=>w.items[0].sourceId.split('-')[1])).size,2,'two coherent provider families share a stimulus string');
 for(const w of linkedWorks){assert.deepEqual(w.items.map(i=>i.number),[1,2,3,4,5]);assert.equal(new Set(w.items.map(i=>i.stimulusId)).size,1);assert.equal(new Set(w.items.map(i=>i.sourceId.split('-')[1])).size,1,'never mix providers with identical stimulus IDs');}
 const eqTask=await makeTask('QA equivalent parallel group',[p6,p7],{...policy,reveal:'never'});
 const variantRequest={requestId:randomUUID(),taskId:eqTask.id,membershipIds:[alice.membershipId,bob.membershipId],groupClassId:north.group.id,deadlineHours:24,variantMode:'equivalent'};
 const ids=await call(groupRoute,north.token,variantRequest,201);assert.equal(ids.length,2);
 assert.deepEqual((await call(groupRoute,north.token,variantRequest,200)).sort(),ids.slice().sort());
 const equiv=await Promise.all(ids.map(i=>tWork(i)));assert.deepEqual(equiv.map(w=>w.items.map(i=>i.number)),[[6,7],[6,7]]);
 assert.equal(new Set(equiv.flatMap(w=>w.items.map(i=>i.taskId))).size,4,'group variants must use distinct pins');

 assert.match(p6.taskId,/^[0-9a-f-]{36}$/);
 runSql(`
 BEGIN;
 INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,content_digest)
 SELECT workspace_id,task_id,2,source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,'[{"type":"text","text":"QA updated revision"}]'::jsonb,answer_kind,choices,answer_spec,repeat('b',64)
 FROM platform."PracticeTaskRevisions" WHERE task_id='${p6.taskId}' AND revision=1;
 INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
 SELECT workspace_id,task_id,2,'{"kind":"exact","accepted":["999"]}'::jsonb,solutions FROM platform."PracticeTaskAnswers" WHERE task_id='${p6.taskId}' AND revision=1;
 UPDATE platform."PracticeTasks" SET latest_revision=2 WHERE id='${p6.taskId}';
 COMMIT;`);
 const pinned=await tWork(mid);
 assert.equal(pinned.items[0].revision,1);
 assert.equal(pinned.items[0].taskId,p6.taskId);
 assert.doesNotMatch(JSON.stringify(pinned.items[0].statement),/QA updated revision/);
 const newer=await call('teacher/practice/tasks/'+p6.taskId+'/solution?revision=2',north.token);assert.deepEqual(newer.answer.accepted,['999'],'new revision independently exists and is queryable by teacher');
 await call('student/practice/tasks/'+p6.taskId+'/solution?revision=2',bob.token,undefined,denied);
 await call('student/practice/tasks/'+p6.taskId+'/check',bob.token,{revision:2,answer:'999'},denied);
 const countBefore=(await call(teacher,north.token)).length;
 await call(groupRoute,north.token,{...variantRequest,requestId:randomUUID()},409);
 assert.equal((await call(teacher,north.token)).length,countBefore,'insufficient equivalent supply must roll back entire batch');
 console.log('PASS OGE linked group families and immutable pinned revision');
 });
 await phase('blank and drawing-only automatic grading',async()=>{
 const pins=[6,7,9,8].map(n=>pin(2,n));
 const blankTask=await makeTask('QA evidence and blank grading',pins,{...policy,reveal:'afterSubmission'});
 const id=await assign(blankTask,alice);await start(id,alice.token);let w=await work(id,alice.token);
 await draft(id,alice.token,attemptVersion(w),w.items[0].itemId,{drawing:{strokes:[{color:'#222222',width:2,points:[{x:0.1,y:0.1},{x:0.4,y:0.4}]}]}});
 w=await work(id,alice.token);await draft(id,alice.token,attemptVersion(w),w.items[2].itemId,{rows:[]});
 w=await work(id,alice.token);await submit(id,alice.token,attemptVersion(w));
 const complete=await tWork(id);assert.deepEqual(complete.items.map(i=>i.result.correct),[false,false,false,null]);
 assert.equal(complete.scorePercent,null,'manual item pending until review');
 await call(teacher+'/'+id+'/review-item',north.token,{operationId:randomUUID(),version:attemptVersion(complete),itemId:complete.items[3].itemId,correct:false,feedback:'QA blank'},[200,201]);
 assert.equal((await work(id,alice.token)).scorePercent,0);
 const otherBank=await call('teacher/practice/tasks?'+new URLSearchParams({exam:'ОГЭ',subject:'Математика',limit:'100'}),south.token);assert.ok(otherBank.items[0]);
 await call(tasks,north.token,{requestId:randomUUID(),programId:north.program.id,title:'QA foreign pin',prompt:'QA',items:[{taskId:otherBank.items[0].id,revision:1}],policy},400);
 console.log('PASS blank exact/choice/table, drawing-only incorrect, manual pending, zero grade and foreign bank pin rejected');
 });
 await phase('deadline, late and timer',async()=>{
 // Actual server deadline/timer. No clock mocking or client time manipulation.
 const lateTask=await makeTask('QA late denied',[p7],{...policy,allowLate:false,reveal:'never'});
 const deadlineId=await assign(lateTask,alice,new Date(Date.now()+12000).toISOString());
 await start(deadlineId,alice.token);const deadline=await work(deadlineId,alice.token);
 await afterServer(deadline.deadlineAt);
 await draft(deadlineId,alice.token,attemptVersion(deadline),deadline.items[0].itemId,{answer:'9'},randomUUID(),[400,403,409,410,422]);
 assert.equal((await work(deadlineId,alice.token)).items[0].draft?.answer??'', '');
 const timedTask=await makeTask('QA server timer',[p7],{...policy,timerMinutes:1,reveal:'never',allowResubmission:false});
 const timerId=await assign(timedTask,bob);await start(timerId,bob.token);
 const started=await work(timerId,bob.token);
 assert.ok(started.attempt.expiresAt);
 const remain=Date.parse(started.attempt.expiresAt)-Date.now();assert.ok(remain>0&&remain<=60000);
 await afterServer(started.attempt.expiresAt);
 await draft(timerId,bob.token,attemptVersion(started),started.items[0].itemId,{answer:'9'},randomUUID(),[400,403,409,410,422]);
 assert.equal((await work(timerId,bob.token)).items[0].draft?.answer??'', '');
 await submit(timerId,bob.token,attemptVersion(started));const frozen=await work(timerId,bob.token);assert.ok(frozen.attempt.submittedAt);noLeak(frozen);
 assert.equal((await tWork(timerId)).items[0].result.correct,false);
 const allowTask=await makeTask('QA late permitted',[p7],{...policy,allowLate:true,reveal:'afterDeadline',allowResubmission:false});
 const lateId=await assign(allowTask,alice,new Date(Date.now()+12000).toISOString());
 await start(lateId,alice.token);let late=await work(lateId,alice.token);
 await draft(lateId,alice.token,attemptVersion(late),late.items[0].itemId,{answer:'9'});
 late=await work(lateId,alice.token);await submit(lateId,alice.token,attemptVersion(late));
 noLeak(await work(lateId,alice.token));
 await call(progressPath,alice.legacyToken,undefined,401); // compatibility JWT cannot read bound cabinet progress
 assert.ok(!(await call(progressPath,alice.token)).homework.items.some(i=>i.id===lateId),'hidden result excluded from student progress');
 await afterServer(late.deadlineAt);
 const revealed=await work(lateId,alice.token);assert.equal(revealed.items[0].result.correct,true);
 const progressResult=(await call(progressPath,alice.token)).homework.items.find(i=>i.id===lateId);assert.equal(progressResult?.scorePercent,100,'released grade visible through progress');
 await call(teacher+'/'+lateId+'/reopen',north.token,{operationId:randomUUID()},[400,403,409,422]);
 const allowedLateId=await assign(allowTask,bob,new Date(Date.now()+12000).toISOString());
 await start(allowedLateId,bob.token);const allowedStart=await work(allowedLateId,bob.token);await afterServer(allowedStart.deadlineAt);
 const allowedLate=await work(allowedLateId,bob.token);
 await draft(allowedLateId,bob.token,attemptVersion(allowedLate),allowedLate.items[0].itemId,{answer:'9'});
 const allowedDraft=await work(allowedLateId,bob.token);await submit(allowedLateId,bob.token,attemptVersion(allowedDraft));
 assert.ok((await work(allowedLateId,bob.token)).attempt.submittedAt);
 console.log('PASS deadline, server-clock timer, afterDeadline and late allowed; all writes isolated real PostgreSQL');
 });
 await phase('reusable native template versions and assignment immutability',async()=>{
 const originalPins=[1,2,3,4,5].map(n=>({...pin(1,n),maxPoints:n}));
 const replacementPins=[1,2,3,4,5].map(n=>({...pin(2,n),maxPoints:6-n}));
 const originalPolicy={...policy,reveal:'afterGrading',timerMinutes:90};
 const originalRequest={requestId:randomUUID(),programId:north.program.id,title:'QA reusable set original',prompt:'QA original prompt',items:originalPins,policy:originalPolicy};
 const assignmentCount=(await call(teacher,north.token)).length;
 const original=await call(tasks,north.token,originalRequest,201);
 assert.equal(original.structured,true);assert.equal(original.isCurrent,true);assert.equal(original.canEdit,true);assert.equal(original.supersedesTaskId,null);
 assert.deepEqual(original.items,originalPins);assert.deepEqual(original.policy,originalPolicy);
 assert.equal((await call(teacher,north.token)).length,assignmentCount,'saving a set alone does not assign it');
 assert.equal((await call(tasks,north.token,originalRequest,200)).id,original.id);
 const oldA=await assign(original,alice),oldB=await assign(original,bob);
 await start(oldA,alice.token);
 let workBefore=await work(oldA,alice.token);
 await draft(oldA,alice.token,attemptVersion(workBefore),workBefore.items[0].itemId,{answer:'QA old draft'});
 workBefore=await work(oldA,alice.token);
 const revisedRequest={requestId:randomUUID(),programId:north.program.id,title:'QA reusable set revised',prompt:'QA revised prompt',items:replacementPins,policy:{...policy,reveal:'never'},supersedesTaskId:original.id};
 const revision=await call(tasks,north.token,revisedRequest,201);
 assert.notEqual(revision.id,original.id);assert.equal(revision.supersedesTaskId,original.id);
 assert.equal(revision.isCurrent,true);assert.equal(revision.canEdit,true);
 assert.deepEqual(revision.items,replacementPins);
 const replay=await call(tasks,north.token,revisedRequest,200);assert.equal(replay.id,revision.id);
 await call(tasks,north.token,{...revisedRequest,supersedesTaskId:null},409);
 let visible=await call(tasks,north.token),oldRow=visible.find(t=>t.id===original.id);
 assert.equal(oldRow.isCurrent,false);assert.equal(oldRow.canEdit,false);assert.deepEqual(oldRow.items,originalPins);
 assert.deepEqual(oldRow.policy,originalPolicy);assert.equal(oldRow.title,original.title);
 assert.deepEqual(await work(oldA,alice.token),workBefore,'already started same variant retains original title, prompt, pins, policy, and draft');
 assert.equal((await tWork(oldB)).title,original.title);
 const nextAssignment=await assign(revision,alice);
 const nextWork=await tWork(nextAssignment);assert.equal(nextWork.title,revision.title);
 assert.deepEqual(nextWork.items.map(x=>({taskId:x.taskId,revision:x.revision,maxPoints:x.maxPoints})),replacementPins);
 const copy=await call(tasks,north.token,{...revisedRequest,requestId:randomUUID(),supersedesTaskId:null},201);
 assert.notEqual(copy.id,revision.id);assert.equal(copy.supersedesTaskId,null);assert.equal(copy.isCurrent,true);assert.deepEqual(copy.items,replacementPins);
 // Owner can reuse the same saved set for several independent pupils in
 // one all-or-nothing transaction (without fabricating a group/class ID).
 const direct={requestId:randomUUID(),taskId:copy.id,membershipIds:[alice.membershipId,bob.membershipId],deadlineHours:24,variantMode:'same'};
 const directIds=await call(teacher,north.token,direct,201);
 assert.equal(directIds.length,2);
 assert.deepEqual((await call(teacher,north.token,direct,200)).slice().sort(),directIds.slice().sort());
 const directRows=(await call(teacher,north.token)).filter(a=>directIds.includes(a.id));
 assert.equal(directRows.length,2);assert.ok(directRows.every(a=>a.taskId===copy.id&&a.lessonId==null&&a.groupClassId==null&&a.individualClassId==null));
 const beforeForeign=(await call(teacher,north.token)).length;
 await call(teacher,north.token,{...direct,requestId:randomUUID(),membershipIds:[alice.membershipId,outsider.membershipId]},404);
 assert.equal((await call(teacher,north.token)).length,beforeForeign,'foreign direct batch rolls back all recipients');

 const stale=await call(tasks,north.token,{...revisedRequest,requestId:randomUUID()},409);assert.equal(stale.code,'template_superseded');
 const raceRequests=['QA race left','QA race right'].map(title=>({...revisedRequest,requestId:randomUUID(),title,supersedesTaskId:revision.id}));
 const race=await Promise.all(raceRequests.map(body=>call(tasks,north.token,body,[201,409])));
 assert.equal(race.filter(row=>row.code==='template_superseded').length,1);const winner=race.find(row=>row.id);assert.ok(winner);
 assert.equal(winner.supersedesTaskId,revision.id);
 assert.equal((await call(tasks,north.token,raceRequests.find(req=>req.title===winner.title),200)).id,winner.id);
 visible=await call(tasks,north.token);
 assert.equal(visible.filter(t=>t.supersedesTaskId===revision.id).length,1);
 assert.equal(visible.find(t=>t.id===revision.id).isCurrent,false);assert.equal(visible.find(t=>t.id===copy.id).isCurrent,true);
 assert.equal((await call(tasks,north.token,originalRequest,200)).isCurrent,false,'initial create replay returns current metadata even after edit');
 // A second valid program in the same workspace is still the wrong predecessor scope.
 const otherProgramId=randomUUID();
 runSql(`INSERT INTO platform."Programs" ("Id","WorkspaceId","Code","DisplayName","IsActive","CreatedAt")
 SELECT '${otherProgramId}',"Id",'QA-OTHER-PROGRAM','QA другое направление',true,now()
 FROM platform."Workspaces" WHERE "Slug"='tas-homework-qa-north';`);
 const invalidProgram=await call(tasks,north.token,{...revisedRequest,requestId:randomUUID(),programId:otherProgramId,supersedesTaskId:copy.id},404);
 assert.ok(!invalidProgram?.id);

 const crossBank=await call('teacher/practice/tasks?'+new URLSearchParams({exam:'ОГЭ',subject:'Математика',number:'6'}),south.token);
 const crossPin=crossBank.items[0];assert.ok(crossPin);
 await call(tasks,south.token,{...revisedRequest,requestId:randomUUID(),programId:south.program.id,items:[{taskId:crossPin.id,revision:crossPin.revision}],supersedesTaskId:copy.id},404);
 await call(tasks,north.token,{requestId:randomUUID(),programId:north.program.id,title:'Invalid manual edit',prompt:'Manual',supersedesTaskId:copy.id},400);
 const manual=await call(tasks,north.token,{requestId:randomUUID(),programId:north.program.id,title:'QA manual legacy template',prompt:'Manual'},201);
 assert.equal(manual.structured,false);assert.equal(manual.canEdit,false);assert.equal(manual.isCurrent,true);
 await call(tasks,north.token,{...revisedRequest,requestId:randomUUID(),supersedesTaskId:manual.id},404);
 const linkedRequest={requestId:randomUUID(),taskId:copy.id,membershipIds:[alice.membershipId,bob.membershipId],groupClassId:north.group.id,deadlineHours:24,variantMode:'equivalent'};
 const variants=await call('teacher/homework/native/group-assignments',north.token,linkedRequest,201);
 const copies=await Promise.all(variants.map(id=>tWork(id)));
 for(const row of copies)assert.deepEqual(row.items.map(x=>x.number),[1,2,3,4,5]);
 assert.equal(new Set(copies.flatMap(row=>row.items.map(i=>i.taskId))).size,10);
 console.log('PASS saved sets, immutable old attempts and exact linked family, repeat assign/edit/duplication/thread race/tenant');
 });
 await phase('restricted same-workspace teacher grants and revocation',async()=>{
 const spec=await makeTask('QA restricted teacher',[pin(2,7)],{...policy,reveal:'afterSubmission'});
 const id=await assign(spec,alice);await start(id,alice.token);
 let w=await work(id,alice.token);await draft(id,alice.token,attemptVersion(w),w.items[0].itemId,{answer:'9'});
 w=await work(id,alice.token);await submit(id,alice.token,attemptVersion(w));

 runSql(`
 BEGIN;
 DO $$ BEGIN IF (current_database()<>'platform_tests' AND current_database() !~ '^tas_homework_qa_[0-9a-f]{12}$') OR (SELECT count(*) FROM platform."Workspaces")<>2 THEN RAISE EXCEPTION 'fixture refused'; END IF; END $$;
 INSERT INTO platform."WorkspaceMemberships" ("Id","WorkspaceId","TeacherUserId","Role","IsActive","CreatedAt")
 SELECT gen_random_uuid(),w."Id",t."Id",'teacher',true,now()
 FROM platform."Workspaces" w CROSS JOIN platform."TeacherUsers" t
 WHERE w."Slug"='tas-homework-qa-north' AND t."Email"='homework-qa-south@example.invalid';
 COMMIT;`);
 const legacyStaff=(await call('teacher-sessions',null,{workspace:north.workspace,email:south.email,password:process.env.TAS_REAL_TEST_PASSWORD})).accessToken;
 const legacyIdentity=await call('teacher/me',legacyStaff);assert.equal(legacyIdentity.workspaceRole,'teacher');assert.equal(legacyIdentity.restrictedPilot,false);
 await call(teacher+'/'+id+'/work',legacyStaff,undefined,denied);
 assert.equal((await call(teacher,legacyStaff)).some(x=>x.id===id),false,'legacy unrelated staff must not receive new structured work');
 const feedbackPath='teacher/students/'+alice.membershipId+'/feedback';
 await call('teacher/lessons',north.token,{requestId:randomUUID(),title:'QA lesson for report',lessonAt:new Date(Date.now()-60000).toISOString(),individualClassId:alice.individual.id,participants:[{membershipId:alice.membershipId,durationMinutes:60,attendanceStatus:'Unknown'}]},201);
 const feedback=await call(feedbackPath,north.token);assert.ok(feedback.current.generatedAt);
 assert.equal(feedback.current.data.nativeAssignments.find(x=>x.id===id)?.scorePercent,100);
 const report=await call(feedbackPath,north.token,{requestId:randomUUID(),expectedRevision:0,generatedAt:feedback.current.generatedAt,title:'QA owner report',body:'QA structured grade 100%'},201);
 assert.equal(report.snapshot.data.nativeAssignments.find(x=>x.id===id)?.scorePercent,100);
 await call(feedbackPath,legacyStaff,undefined,denied);
 await call(feedbackPath,legacyStaff,{requestId:randomUUID(),expectedRevision:report.revision,generatedAt:report.snapshot.generatedAt,title:'QA unauthorized overwrite',body:'QA denied'},denied);
 assert.equal((await call(feedbackPath,north.token)).draft.body,report.body,'unauthorized feedback update must preserve owner snapshot');
 const historyPath='teacher/students/'+alice.membershipId+'/homework';
 const historical=await call(historyPath,legacyStaff,undefined,[200,403,404]);assert.equal((historical?.items??[]).some(x=>x.id===id),false);
 const legacyBefore=await tWork(id);
 await call(teacher+'/'+id+'/review-item',legacyStaff,{operationId:randomUUID(),version:attemptVersion(legacyBefore),itemId:legacyBefore.items[0].itemId,correct:true,feedback:'QA denied legacy teacher'},denied);
 runSql(`
 BEGIN;
 INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
 SELECT w."Id",'restricted',1,m."Id",now()
 FROM platform."Workspaces" w JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=w."Id"
 WHERE w."Slug"='tas-homework-qa-north' AND m."Role"='owner' AND m."IsActive";
 COMMIT;`);
 const owner=(await call('teacher-sessions',null,{workspace:north.workspace,email:north.email,password:process.env.TAS_REAL_TEST_PASSWORD})).accessToken;
 const scoped=(await call('teacher-sessions',null,{workspace:north.workspace,email:south.email,password:process.env.TAS_REAL_TEST_PASSWORD})).accessToken;
 const identity=await call('teacher/me',scoped);assert.equal(identity.restrictedPilot,true);assert.equal(identity.workspaceRole,'teacher');
 await call(teacher+'/'+id+'/work',scoped,undefined,denied);
 assert.equal((await call(teacher,scoped)).some(x=>x.id===id),false);
 const before=await tWork(id,owner);
 const body={operationId:randomUUID(),version:attemptVersion(before),itemId:before.items[0].itemId,correct:true,feedback:'QA granted teacher'};
 await call(teacher+'/'+id+'/review-item',scoped,body,denied);
 const grant=randomUUID(),grants='teacher/workspace-access/class-assignments';
 await call(grants,owner,{requestId:grant,teacherMembershipId:identity.membershipId,classKind:'individual',classId:alice.individual.id},201);
 assert.equal((await tWork(id,scoped)).id,id);
 const sharedRow=(await call(tasks,scoped)).find(t=>t.id===spec.id);
 assert.ok(sharedRow);assert.equal(sharedRow.canEdit,false);
 await call(tasks,scoped,{requestId:randomUUID(),programId:north.program.id,title:'Unauthorized revision',prompt:'QA',items:spec.items,policy:spec.policy,supersedesTaskId:spec.id},404);
 const staffTemplateBody={requestId:randomUUID(),programId:north.program.id,title:'QA restricted owner set',prompt:'QA',items:spec.items,policy:spec.policy};
 const own=await call(tasks,scoped,staffTemplateBody,201);assert.equal(own.canEdit,true);
 const ownNext=await call(tasks,scoped,{...staffTemplateBody,requestId:randomUUID(),title:'QA restricted owner set revised',supersedesTaskId:own.id},201);
 assert.equal(ownNext.supersedesTaskId,own.id);assert.equal(ownNext.canEdit,true);
 const ownerRows=await call(tasks,north.token);assert.equal(ownerRows.find(t=>t.id===own.id).isCurrent,false);
 // Owner can supersede an actual staff-owned version, without leaking a
 // private successor ID to staff who can still see their old task.
 const privateNext=await call(tasks,north.token,{...staffTemplateBody,requestId:randomUUID(),title:'QA private owner revision',supersedesTaskId:ownNext.id},201);
 const staffRows=await call(tasks,scoped);const staffOld=staffRows.find(t=>t.id===ownNext.id);
 assert.ok(staffOld);assert.equal(staffOld.canEdit,false);assert.equal(staffOld.isCurrent,true);
 assert.ok(!staffRows.some(t=>t.id===privateNext.id));assert.doesNotMatch(JSON.stringify(staffRows),new RegExp(privateNext.id,'i'));
 assert.equal((await call(tasks,north.token)).find(t=>t.id===ownNext.id).isCurrent,false);
 await call(tasks,scoped,{...staffTemplateBody,requestId:randomUUID(),supersedesTaskId:ownNext.id},409);

 await call(teacher+'/'+id+'/review-item',scoped,body,200);
 const durable=await tWork(id,owner);assert.equal(durable.items[0].result.feedback,'QA granted teacher');
 await call(grants+'/'+grant+'/revoke',owner,{},204);
 await call(teacher+'/'+id+'/work',scoped,undefined,denied);
 await call(teacher+'/'+id+'/review-item',scoped,body,denied);
 assert.equal(attemptVersion(await tWork(id,owner)),attemptVersion(durable));
 console.log('PASS restricted same-workspace grant/revoke and authorization before operation receipt replay');
 });
 assert.deepEqual(errors,[]);assert.deepEqual(failures,[],'independent failed acceptance phases');
}finally{await browser.close();}
