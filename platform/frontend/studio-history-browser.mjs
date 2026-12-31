import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,dimensions} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';

// Real admitted React cabinet + intercepted synthetic HTTP. Authorization and
// version-pinned SQL have separate .NET checks; no remote account or writes.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(), date='2026-12-24T00:00:00Z';
const id='00009990-0000-4000-8000-000000009990';
const uuid=n=>'00008888-0000-4000-8000-'+String(n).padStart(12,'0');
const name='Исторический урок v1', latestName='Текущий урок v2';
const prompt='Старый вопрос по параметрам';
const document=(version)=>({schemaVersion:1,title:version===1?name:latestName,pages:[{id:'p0',blocks:[
 {id:'q0',type:'numeric-question',version:1,config:{prompt:version===1?prompt:'Совсем новый вопрос'},rubric:{correctAnswer:version===1?1:2,tolerance:0}}
]}]});
const score=(status,points,maxPoints)=>({status,points,maxPoints,submittedAt:status==='submitted'?date:null});
const rows=Array.from({length:11},(_,i)=>({id:uuid(i+1),studioLessonId:id,version:i===10?2:1,classKind:'individual',
 classId:dimensions.classId,recipientMembershipId:dimensions.memberId,lessonId:null,createdAt:date,title:i===10?latestName:name,
 ...score(i===0?'assigned':i===1?'draft':'submitted',i<2?null:i===2?0:1,i<2?null:1)}));
const assignmentKeys=['id','studioLessonId','version','classKind','classId','recipientMembershipId','lessonId','createdAt'];
const reads=[],bad=[],errors=[];
let browser, corrupted=false;
const relative=u=>u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
async function intercept(route){
 const q=route.request(),u=new URL(q.url()),path=relative(u),method=q.method();
 if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))bad.push('unexpected origin '+u.hostname);return route.abort('blockedbyclient');}
 if(!path.includes('/studio/'))return route.continue();
 const reply=(status,json)=>route.fulfill({status,json,headers:{'cache-control':'no-store'}});
 try{
  assert.equal(method,'GET','History is read only');
  assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');
  if(method==='GET'&&/^(?:teacher|student)\/studio\/assignments\/[a-f0-9-]{36}\/bank-assessment$/.test(path))return reply(404,{code:'bank_assessment_unavailable'});
  reads.push(path+u.search);
  if(path==='teacher/studio/lessons')return reply(200,[{id,title:latestName,draftRevision:2,latestVersion:2,updatedAt:date}]);
  if(path==='teacher/studio/lessons/'+id)return reply(200,{id,title:latestName,draftRevision:2,latestVersion:2,updatedAt:date,document:document(2)});
  if(path==='teacher/studio/assignments'){
   assert.equal(u.searchParams.get('studioLessonId'),id);
   assert.equal(u.searchParams.get('offset'),'0');
   const kind=u.searchParams.get('classKind'),cid=u.searchParams.get('classId');
   if(kind==='group'){
    assert.equal(cid,dimensions.groupId);return reply(200,{items:[],nextOffset:null});
   }
   assert.equal(kind,'individual');assert.equal(cid,dimensions.classId);
   if(corrupted)return reply(200,{items:[{...rows[2],classId:dimensions.groupId}],nextOffset:null});
   return reply(200,{items:rows,nextOffset:null});
  }
  if(path.startsWith('teacher/studio/assignments/')){
   const row=rows.find(x=>path.endsWith('/'+x.id));assert.ok(row,'must request one known assignment');
   return reply(200,{assignment:Object.fromEntries(assignmentKeys.map(k=>[k,row[k]])),title:row.title,
    attempt:row.status==='assigned'?null:{...score(row.status,row.points,row.maxPoints),id:uuid(999),revision:2,answers:[{blockId:'q0',value:0}]}});
  }
  if(path==='teacher/studio/lessons/'+id+'/versions/1')return reply(200,{id,version:1,sourceDraftRevision:1,publishedAt:date,document:document(1)});
  assert.fail('Unexpected Studio request '+path);
 }catch(error){bad.push(String(error));return reply(500,{code:'test_contract_error'});}
}
async function open(viewport){
 const c=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport,reducedMotion:'reduce',serviceWorkers:'block'});
 await c.route('**/*',intercept);
 await c.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
 const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(f.url+'teacher.html');
 const retry=p.getByRole('button',{name:'Повторить',exact:true});const ready=p.locator('[data-tas-react-shell][data-cabinet-role="teacher"]');
 await ready.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await ready.waitFor();
 const nav=p.locator('[data-cabinet-nav="studio"]');if(!await nav.isVisible())await p.getByRole('button',{name:'Открыть меню',exact:true}).click();
 await nav.click();
 await p.getByRole('button',{name:'Открыть: '+latestName,exact:true}).click();
 await p.getByRole('button',{name:'Назначения и результаты',exact:true}).click();
 const dialog=p.getByRole('dialog',{name:'Назначения и результаты',exact:true});
 await dialog.waitFor();
 const combo=dialog.getByRole('combobox',{name:'Класс в истории',exact:true});
 return {c,p,dialog,combo};
}
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const {c,dialog,combo}=await open({width:1440,height:900});
 const individual='individual:'+dimensions.classId, group='group:'+dimensions.groupId;
 await chooseSelect(combo,individual);
 const list=dialog.getByRole('list');
 await list.getByText('Баллы: 0 из 1',{exact:true}).waitFor();
 assert.equal(await list.getByRole('listitem').count(),10);
 assert.equal(await list.getByText('Ожидает выполнения',{exact:true}).count(),1);
 assert.equal(await list.getByText('В работе',{exact:true}).count(),1);
 // The two pending states need no duplicate 'no result' label and must never show a made-up zero.
 assert.equal(await list.getByText('Результата пока нет',{exact:true}).count(),0);
 for(const state of ['Ожидает выполнения','В работе'])assert.doesNotMatch(await list.getByRole('listitem').filter({hasText:state}).innerText(),/Баллы:/);
 assert.equal(reads.filter(r=>r.startsWith('teacher/studio/assignments?')).length,1);
 assert.equal(reads.filter(r=>r.startsWith('teacher/studio/assignments/')).length,0,'list must not fetch every detail');
 await button(dialog,'Следующая').click();
 await list.getByText(latestName,{exact:true}).waitFor();
 assert.equal(await list.getByRole('listitem').count(),1);
 assert.equal(reads.filter(r=>r.startsWith('teacher/studio/assignments?')).length,1,'local pagination stays in current server page');
 await button(dialog,'Предыдущая').click();
 const rowButton=dialog.locator('[data-studio-history-row="'+rows[2].id+'"]');
 await rowButton.click();
 const detail=dialog.getByRole('region',{name:'Подробности назначения'});
 await detail.getByText('Сдано · Баллы: 0 из 1',{exact:true}).waitFor();
 await detail.getByText('1. '+prompt,{exact:true}).waitFor();
 await detail.getByText('Ответ: 0',{exact:true}).waitFor();
 assert.equal(await detail.getByText('Совсем новый вопрос',{exact:false}).count(),0);
 assert.equal(reads.filter(r=>r.startsWith('teacher/studio/assignments/')).length,1);
 assert.equal(reads.filter(r=>r.includes('/versions/1')).length,1);
 await button(detail,'К списку назначений').click();
 await rowButton.waitFor();
 assert.equal(await rowButton.evaluate(e=>document.activeElement===e),true,'focus returns to the opened row');
 await chooseSelect(combo,group);
 await dialog.getByText('В выбранном классе пока нет назначений этого урока.',{exact:true}).waitFor();
 assert.equal(await dialog.getByText(name,{exact:true}).count(),0,'old class results clear');
 await chooseSelect(combo,individual);
 await dialog.getByText('Баллы: 0 из 1',{exact:true}).waitFor();
 corrupted=true;
 await button(dialog,'Обновить результаты').click();
 await dialog.getByRole('alert').getByText(/Не удалось загрузить назначения/).waitFor();
 assert.equal(await dialog.getByText(name,{exact:true}).count(),0,'wrong class response fails closed');
 corrupted=false;
 await button(dialog,'Повторить').click();
 await dialog.getByText('Баллы: 0 из 1',{exact:true}).waitFor();
 await c.close();
 const mobile=await open({width:390,height:844});await chooseSelect(mobile.combo,individual);
 await mobile.dialog.getByText('Баллы: 0 из 1',{exact:true}).waitFor();
 const dimensionsMobile=await mobile.dialog.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,page:document.documentElement.clientWidth,body:document.body.scrollWidth}));
 assert(dimensionsMobile.scroll<=dimensionsMobile.width+1,JSON.stringify(dimensionsMobile));
 assert(dimensionsMobile.body<=dimensionsMobile.page+1,JSON.stringify(dimensionsMobile));
 await mobile.dialog.locator('[data-studio-history-row="'+rows[2].id+'"]').click();
 await mobile.dialog.getByText('1. '+prompt,{exact:true}).waitFor();
 await mobile.c.close();
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 assert.deepEqual(f.requests.filter(r=>!['GET','HEAD'].includes(r.method)&&!r.path.includes('sessions')),[],'no legacy/gradebook mutations');
 console.log('PASS Studio history: scoped class and exact lesson, one-page query without N+1, local pagination, pending vs zero score, immutable historical prompt and answer, focus, invalid wrong-class response, mobile 390px. HTTP fixture.');
}finally{await browser?.close();await f.close();}
