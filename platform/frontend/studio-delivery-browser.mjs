import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture,dimensions} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';

// Runs the actual React package against scoped synthetic responses. The paired
// .NET integration tests independently verify DB writes, scores, immutable FKs
// and access denial; the route stub here only verifies browser behavior.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture();
const date='2026-12-24T00:00:00Z';
const id='00009990-0000-4000-8000-000000009990',attemptId='00009991-0000-4000-8000-000000009991';
const title='QA: уровень параболы',futureTitle='QA: новая публикация';
const question='Сколько пересечений у y = x² и y = 0?';
const numericBlock='q0',graphBlock='g0';
const mazeBlock='maze0',mazeConfig={label:'QA: лабиринт',start:'q-1',nodes:[
 {id:'q-1',kind:'question',prompt:'Вычислите 2 + 4.',answerKind:'numeric',next:'q-2',wrong:'c-1'},
 {id:'c-1',kind:'correction',text:'Проверьте сложение.',returnTo:'q-1'},
 {id:'q-2',kind:'question',prompt:'Чему равно −2 × 3?',answerKind:'choice',options:[{id:'a',label:'6'},{id:'b',label:'−6'}],next:'exit',wrong:'c-2'},
 {id:'c-2',kind:'correction',text:'Проверьте знак.',returnTo:'q-2'},{id:'exit',kind:'finish',text:'Путь пройден!'}
]};

const {definition:detectiveDefinition}=JSON.parse(await readFile(new URL('../test-fixtures/studio-error-detective-oge.json',import.meta.url)));
const detectiveBlock='detective0',detectiveCase=detectiveDefinition.cases[0],detectiveKey=detectiveDefinition.rubrics[0];
const detectiveConfig={title:detectiveDefinition.title,cases:[detectiveCase]};
const safeBlock='safe0',safeConfig={label:'QA: сейф',pockets:[{id:'frac',label:'Дроби'},{id:'sign',label:'Знаки'},{id:'eq',label:'Уравнения'}]};
const qSafe=(id,prompt,correctNumber)=>({source:'authored',id,prompt,kind:'numeric',correctNumber,tolerance:0});
const safePrivate={pockets:[{id:'frac',primary:qSafe('fp','3/4 + 1/4 = ?',1),remedial:qSafe('fr','1/5 + 2/5 = ?',.6),fragment:'8'},
 {id:'sign',primary:qSafe('sp','−3 × 2 = ?',-6),remedial:qSafe('sr','−1 × 2 = ?',-2),fragment:'2'},
 {id:'eq',primary:qSafe('ep','2x + 5 = 13',4),remedial:qSafe('er','x + 5 = 9',4),fragment:'7'}]};
const published={schemaVersion:1,title,pages:[{id:'p0',blocks:[
 {id:'t0',type:'theory',version:1,config:{text:'Сравните параболу и прямую на графике.'}},
 {id:graphBlock,type:'graph',version:1,config:{label:'Парабола',points:[{x:-1,y:1},{x:0,y:0},{x:1,y:1}],parameter:{label:'a',min:-2,max:2,step:.25,initial:0}}},
 {id:numericBlock,type:'numeric-question',version:1,config:{prompt:question},rubric:{correctAnswer:1,tolerance:0}},
 {id:mazeBlock,type:'maze',version:1,config:mazeConfig,rubric:{answers:[{nodeId:'q-1',kind:'numeric',correctAnswer:6,tolerance:0},{nodeId:'q-2',kind:'choice',correctChoice:'b'}]}},
 {id:detectiveBlock,type:'error-detective',version:1,config:detectiveConfig,rubric:{cases:[detectiveKey]}},
 {id:safeBlock,type:'safe-quest',version:1,config:safeConfig,rubric:safePrivate}
]}]};
// Hand-constructed learner response: if a fixture accidentally includes a
// teacher document the test must fail, not sanitize it at the UI boundary.
const studentDocument={schemaVersion:1,title,pages:[{id:'p0',blocks:[
 ...published.pages[0].blocks.slice(0,2),{id:numericBlock,type:'numeric-question',version:1,config:{prompt:question}},
 {id:mazeBlock,type:'maze',version:1,config:mazeConfig},
 {id:detectiveBlock,type:'error-detective',version:1,config:{title:detectiveConfig.title,caseCount:1}},
 {id:safeBlock,type:'safe-quest',version:1,config:safeConfig}
]}]};
const assignments=new Map(),reads=[],writes=[],mazeCalls=[],detectiveCalls=[],safeCalls=[],bad=[],errors=[],nativeDialogs=[];
let revision=0,latest=1,attempt=null, browser, failDraft=false, previousDraft=null, lostDetectiveResponse=false;
const clone=x=>structuredClone(x);
const lessonRoot='teacher/studio/lessons';
const teacherRoot='teacher/studio/assignments';
const pupilRoot='student/studio/assignments';
const relative=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const exactId=value=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const pupilSafe=value=>assert.doesNotMatch(JSON.stringify(value),/"(?:rubric|correctAnswer|correctChoice|correctNumber|tolerance|errorStepId|errorTypeId|acceptedRepairs|repairHint)"/,'learner response must not carry teacher scoring keys');
async function dispatch(route){
 const q=route.request(),u=new URL(q.url()),path=relative(u),method=q.method();
 if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))bad.push('unexpected origin '+u.hostname);return route.abort('blockedbyclient');}
 if(!path.includes('/studio/'))return route.continue();
 const auth=q.headers().authorization, north=auth==='Bearer synthetic-qa-north', south=auth==='Bearer synthetic-qa-south', learner=auth==='Bearer synthetic-qa-pupil';
 const reply=(status,json)=>{
  if(learner)pupilSafe(json);
  return route.fulfill({status,json,headers:{'cache-control':'no-store'}});
 };
 try{
  if(path.startsWith('teacher/')&&!north&&!south)return reply(403,{code:'forbidden'});
  if(path.startsWith('student/')&&!learner)return reply(403,{code:'forbidden'});
  if(method==='GET')reads.push({path,side:north?'north':south?'south':'student'});
  if(method==='GET'&&path===lessonRoot)return reply(200,north?[{id,title:latest===1?title:futureTitle,draftRevision:latest,latestVersion:latest,updatedAt:date}]:[]);
  if(method==='GET'&&path===lessonRoot+'/'+id&&north)return reply(200,{id,title:latest===1?title:futureTitle,draftRevision:latest,latestVersion:latest,updatedAt:date,document:{...published,title:latest===1?title:futureTitle}});
  if(method==='GET'&&path.startsWith(lessonRoot+'/'+id+'/versions/')&&north){
   const version=Number(path.split('/').at(-1));if(![1,latest].includes(version))return reply(404,{code:'not_found'});
   return reply(200,{id,version,sourceDraftRevision:version,publishedAt:date,document:{...published,title:version===1?title:futureTitle}});
  }
  if(method==='GET'&&path===teacherRoot){
   assert.equal(u.searchParams.get('classKind'),'individual');assert.equal(u.searchParams.get('classId'),dimensions.classId);
   return reply(200,{items:north?[...assignments.values()]:[],nextOffset:null});
  }
  if(path.startsWith(teacherRoot+'/')){
   const aid=path.slice(teacherRoot.length+1);assert.ok(exactId(aid));
   if(!north)return reply(404,{code:'not_found'});
   if(method==='GET'){const row=assignments.get(aid);return row?reply(200,{assignment:row,title,attempt:clone(attempt)}):reply(404,{code:'not_found'});}
   if(method==='PUT'){
    const body=q.postDataJSON();assert.deepEqual(Object.keys(body).filter(k=>k!=='lessonId').sort(),['classId','classKind','recipientMembershipId','studioLessonId','version']);
    assert.deepEqual({studioLessonId:body.studioLessonId,version:body.version,classKind:body.classKind,classId:body.classId,recipientMembershipId:body.recipientMembershipId},
     {studioLessonId:id,version:1,classKind:'individual',classId:dimensions.classId,recipientMembershipId:dimensions.memberId});
    assert.equal(body.lessonId??null,null);assert.equal(assignments.size,0,'assignment UI should send exactly one command');
    const assignment={id:aid,...body,lessonId:null,createdAt:date};assignments.set(aid,assignment);
    writes.push({path,method,body});return reply(201,assignment);
   }
  }
  if(method==='GET'&&path==='student/studio/sessions')return reply(200,[]);
  if(method==='GET'&&path===pupilRoot){
   const items=[...assignments.values()].map(row=>({id:row.id,title,version:row.version,createdAt:row.createdAt,status:attempt?.status??'assigned'}));
   return reply(200,{items,nextOffset:null});
  }
  if(path.startsWith(pupilRoot+'/')){
   const [aid,operation,...rest]=path.slice(pupilRoot.length+1).split('/');
   if(operation==='games'&&rest.join('/')==='safe-quest/'+safeBlock+'/progress'){
    if(!assignments.has(aid))return reply(404,{code:'not_found'});
    const expected=[['answer','eq','eq:primary','4'],['answer','sign','sign:primary','6'],['answer','frac','frac:primary','1'],['answer','sign','sign:remedial','-2'],['answer','sign','sign:primary','-6'],['open',undefined,undefined,'827']];
    const stateAt=count=>{
     const phases=[count>=3?'earned':'primary',count>=5?'earned':count>=4?'primary':count>=2?'remedial':'primary',count>=1?'earned':'primary'];
     const pockets=safeConfig.pockets.map((p,i)=>{const phase=phases[i],key=safePrivate.pockets[i],q=phase==='primary'?key.primary:key.remedial;return {...p,phase,question:phase==='earned'?null:{challenge:p.id+':'+phase,prompt:q.prompt,kind:q.kind,options:null},fragment:phase==='earned'?key.fragment:null,errors:i===1&&count>=2?1:0};});
     return {label:safeConfig.label,pockets,ready:count>=5,opened:count>=6,steps:count,lastResult:[null,'clue_earned','remedial_required','clue_earned','remedial_solved','clue_earned','opened'][count]};
    };
    if(method==='GET')return reply(200,{commands:safeCalls.at(-1)?.commands??[],state:stateAt(safeCalls.length)});
    if(method!=='POST'||attempt?.status==='submitted')return reply(409,{code:'already_submitted'});
    const body=q.postDataJSON();assert.deepEqual(Object.keys(body),['commands']);const commands=body.commands;
    assert.equal(commands.length,safeCalls.length+1);assert.deepEqual(commands.slice(0,-1),safeCalls.at(-1)?.commands??[]);
    assert.deepEqual(commands.map(x=>[x.kind,x.lockId,x.challenge,x.answer]),expected.slice(0,commands.length));
    assert.equal(new Set(commands.map(c=>c.operationId)).size,commands.length);assert(commands.every(c=>exactId(c.operationId)&&Object.keys(c).every(k=>['operationId','kind','lockId','challenge','answer'].includes(k))));
    safeCalls.push(clone(body));return reply(200,stateAt(commands.length));
   }
   if(operation==='games'&&rest.join('/')==='error-detective/'+detectiveBlock+'/progress'){
    if(!assignments.has(aid))return reply(404,{code:'not_found'});
    const expected=[
     ['find','l1',undefined],['hint',undefined,undefined],['find','l3',undefined],['classify','c2',undefined],
     ['classify','c3',undefined],['repair',undefined,['t3','t2','t1']],['repair',undefined,['t3','t6','t1']],['continue',undefined,undefined],
    ];
    const projections=[
     ['find',null,null,0,0],['find','wrong',detectiveKey.findHint,1,0],['find','hint',detectiveKey.findHint,1,1],
     ['classify','correct','Ошибка найдена. Определи её математическую причину.',1,1],
     ['classify','wrong',detectiveKey.classifyHint,2,1],['repair','correct','Причина определена. Теперь собери исправленный шаг.',2,1],
     ['repair','wrong',detectiveKey.repairHint,3,1],['review','correct',detectiveKey.explanation,3,1],['finished','continued',null,3,1],
    ];
    const stateAt=count=>{
     const [phase,lastOutcome,feedback,mistakes,hintsUsed]=projections[count],finished=phase==='finished';
     return {title:detectiveConfig.title,caseId:finished?null:detectiveCase.id,phase,prompt:phase==='repair'?detectiveCase.repairPrompt:phase==='review'?'Изучи объяснение и переходи к следующему делу.':phase==='finished'?'Расследование завершено.':phase==='classify'?'Определи тип найденной ошибки.':'Найди одну математически неверную строку.',
      statement:finished?null:detectiveCase.statement,identifiedStep:phase!=='find'&&!finished?detectiveCase.steps[2].label:null,diagnosedError:['repair','review'].includes(phase)?detectiveCase.errorTypes[2].label:null,
      choices:phase==='find'?detectiveCase.steps:phase==='classify'?detectiveCase.errorTypes:[],tokens:phase==='repair'?detectiveCase.repairTokens:[],completedCases:phase==='review'||finished?[detectiveCase.id]:[],
      moves:count,mistakes,hintsUsed,lastOutcome,feedback,completed:finished};
    };
    if(method==='GET')return reply(200,{commands:detectiveCalls.at(-1)?.commands??[],state:stateAt(detectiveCalls.length)});
    if(method!=='POST'||attempt?.status==='submitted')return reply(409,{code:'already_submitted'});
    const body=q.postDataJSON();assert.deepEqual(Object.keys(body),['commands']);
    const commands=body.commands;
    if(lostDetectiveResponse){assert.deepEqual(body,detectiveCalls.at(-1),'lost response uses the exact operation ID and payload');lostDetectiveResponse=false;return reply(200,stateAt(commands.length));}
    assert.equal(commands.length,detectiveCalls.length+1);
    assert.deepEqual(commands.map(x=>[x.kind,x.choice,x.tokenIds]),expected.slice(0,commands.length));
    assert.deepEqual(commands.slice(0,-1),detectiveCalls.at(-1)?.commands??[]);
    assert.equal(new Set(commands.map(c=>c.operationId)).size,commands.length);
    assert(commands.every(c=>exactId(c.operationId)&&c.caseId===detectiveCase.id&&Object.keys(c).every(k=>['operationId','caseId','kind','choice','tokenIds'].includes(k))));
    detectiveCalls.push(clone(body));
    if(commands.length===1){lostDetectiveResponse=true;return reply(503,{code:'temporary_after_commit'});}
    return reply(200,stateAt(commands.length));
   }
   if(operation==='maze'&&rest.length===2&&rest[0]===mazeBlock&&rest[1]==='progress'){
    if(!assignments.has(aid))return reply(404,{code:'not_found'});
    const states=[['q-1',false,[],null],['c-1',false,[],'wrong'],['q-1',false,[],'continued'],['q-2',false,['q-1'],'correct'],['exit',true,['q-1','q-2'],'correct']];
    const stateAt=count=>{const [nodeId,completed,solved,lastResult]=states[count];return {nodeId,completed,solved,steps:count,lastResult};};
    if(method==='GET')return reply(200,{commands:mazeCalls.at(-1)?.commands??[],state:stateAt(mazeCalls.length)});
    if(method!=='POST'||attempt?.status==='submitted')return reply(404,{code:'not_found'});
    const body=q.postDataJSON();assert.deepEqual(Object.keys(body),['commands']);
    const commands=body.commands;
    const expected=[['q-1','answer','5'],['c-1','continue',undefined],['q-1','answer','6,0'],['q-2','answer','b']];
    assert.equal(commands.length,mazeCalls.length+1);
    assert.deepEqual(commands.map(x=>[x.nodeId,x.kind,x.answer]),expected.slice(0,commands.length));
    assert.deepEqual(commands.slice(0,-1),mazeCalls.at(-1)?.commands??[]);
    assert.equal(new Set(commands.map(c=>c.operationId)).size,commands.length);
    assert(commands.every(c=>exactId(c.operationId)&&Object.keys(c).every(k=>['operationId','nodeId','kind','answer'].includes(k))));
    mazeCalls.push(clone(body));return reply(200,stateAt(commands.length));
   }
   assert.deepEqual(rest,[]);
   const row=assignments.get(aid);if(!row)return reply(404,{code:'not_found'});
   if(method==='GET'&&!operation)return reply(200,{id:row.id,title,version:row.version,document:studentDocument,attempt:clone(attempt)});
   if(method==='POST'&&operation==='attempt'){
    const body=q.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['answers','expectedRevision','operationId','submit']);
    assert.ok(exactId(body.operationId));assert.ok(!writes.some(w=>w.body.operationId===body.operationId));
    assert.equal(body.expectedRevision,revision);assert.equal(typeof body.submit,'boolean');
    assert.deepEqual(body.answers,[{blockId:numericBlock,value:1}]);
    assert.notEqual(attempt?.status,'submitted','client must never change finalized attempt');
    if(failDraft){failDraft=false;previousDraft=body;return reply(503,{code:'temporary'});}
    if(previousDraft){assert.deepEqual(body,previousDraft,'retry keeps operation ID, revision and identical answer after reopening');previousDraft=null;}
    attempt={id:attemptId,revision:++revision,status:body.submit?'submitted':'draft',answers:clone(body.answers),submittedAt:body.submit?date:null,points:body.submit?1:null,maxPoints:body.submit?1:null};
    writes.push({path,method,body});return reply(200,clone(attempt));
   }
  }
  assert.fail('Unexpected Studio request '+method+' '+path);
 }catch(error){bad.push(String(error));return route.fulfill({status:500,json:{code:'test_contract_error'}});}
}
async function makeContext(role,viewport){
 const browserContext=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport,reducedMotion:'reduce',serviceWorkers:'block'});
 await browserContext.route('**/*',dispatch);
 await browserContext.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:f.origin,httpOnly:true}]);
 return browserContext;
}
async function sign(ctx,role){
 const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));p.on('dialog',d=>{nativeDialogs.push(d.type());void d.dismiss();});
 await p.goto(f.url+role+'.html');
 const retry=p.getByRole('button',{name:'Повторить',exact:true});const ready=p.locator('[data-tas-react-shell][data-cabinet-role="'+role+'"]');
 await ready.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await ready.waitFor();return p;
}
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const named=(root,role,name)=>root.getByRole(role,{name,exact:typeof name==='string'});
const navigation=(p,name)=>p.locator('[data-cabinet-nav="'+name+'"]');
async function send(p,method,path,fn){
 const [response]=await Promise.all([p.waitForResponse(r=>r.request().method()===method&&path(relative(new URL(r.url())))),fn()]);
 assert.ok(response.ok(),method+' '+response.url()+' → '+response.status());return response.json();
}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const teacher=await makeContext('teacher',{width:1440,height:900}), t=await sign(teacher,'teacher');
 await navigation(t,'studio').click();
 const studio=t.locator('[data-tas-studio]');await button(studio,'Открыть: '+title).click();
 const detectiveAuthor=studio.locator('[data-studio-author-block="'+detectiveBlock+'"]');
 await detectiveAuthor.getByRole('button',{name:'Настроить блок 5'}).click();
 await detectiveAuthor.getByLabel('Исходное условие').waitFor();
 assert.equal(await detectiveAuthor.getByLabel('Исходное условие').inputValue(),detectiveCase.statement);
 await detectiveAuthor.getByRole('combobox',{name:'Единственная неверная строка',exact:true}).waitFor();
 const safeAuthor=studio.locator('[data-studio-author-block="'+safeBlock+'"]');
 await safeAuthor.getByRole('button',{name:'Настроить блок 6'}).click();await safeAuthor.getByLabel('Название сейфа').waitFor();assert.equal(await safeAuthor.getByLabel('Название сейфа').inputValue(),safeConfig.label);
 await button(studio,'Назначить ученику').click();
 const assign=named(t,'dialog','Назначить урок ученику');
 await chooseSelect(named(assign,'combobox','Опубликованная версия'),'1');
 await chooseSelect(named(assign,'combobox','Класс'),'individual:'+dimensions.classId);
 await chooseSelect(named(assign,'combobox','Ученик'),dimensions.memberId);
 const assignment=await send(t,'PUT',path=>path.startsWith(teacherRoot+'/'),()=>button(assign,'Назначить урок').click());
 assert.equal(assignment.version,1);assert.equal(assignments.size,1);
 await studio.getByText('Урок назначен. Версия 1.',{exact:true}).waitFor();
 await teacher.close();

 const pupil=await makeContext('student',{width:390,height:844}), p=await sign(pupil,'student');
 async function openAssignment(){
  if(!await navigation(p,'studio').isVisible())await button(p,'Открыть меню').click();
  await navigation(p,'studio').click();
  const o=button(p,'Открыть: '+title);
  await o.click();
  const detail=p.locator('[data-tas-studio-assignment-id="'+assignment.id+'"]');
  await detail.waitFor();return detail;
 }
 let detail=await openAssignment();
 await detail.getByRole('heading',{name:title,exact:true}).last().waitFor();
 assert.equal(await detail.locator('[data-studio-renderer="student"]').count(),1);
 const slider=detail.getByRole('slider');const level=detail.locator('[data-studio-level]');
 const before=await level.getAttribute('y1'); await slider.press('ArrowRight');
 assert.notEqual(await level.getAttribute('y1'),before,'native viewer moves actual SVG line');
 assert.equal(writes.length,1,'navigation and slider are render-only');
 assert.equal(await detail.getByText(/правильный ответ|допуск|проверить ответ/i).count(),0,'teacher-only scoring controls must not be visible');
 // Actual student cabinet renders native game and posts raw moves to the
 // assignment-scoped fixture; independent C# tests cover authoritative replay.
 const maze=detail.locator('[data-studio-block="maze"]');
 await maze.getByRole('textbox',{name:'Ваш ответ'}).fill('5');
 await button(maze,'Проверить и пройти').click();
 await maze.locator('[data-maze-node="c-1"]').waitFor();
 await button(maze,'Вернуться к заданию').click();
 await maze.locator('[data-maze-node="q-1"]').waitFor();
 await maze.getByRole('textbox',{name:'Ваш ответ'}).fill('6,0');
 await maze.getByRole('textbox',{name:'Ваш ответ'}).press('Enter');
 await maze.locator('[data-maze-node="q-2"]').waitFor();
 if(process.env.TAS_STUDIO_QA_ARTIFACTS){const dir=process.env.TAS_STUDIO_QA_ARTIFACTS;await mkdir(dir,{recursive:true});await maze.screenshot({path:join(dir,'student-maze.png'),animations:'disabled'});}
 await button(maze,'−6').click();
 await maze.getByText('Путь пройден!',{exact:true}).waitFor();
 assert.equal(mazeCalls.length,4);assert.equal(writes.length,1);assert.equal(attempt,null);
 // Detective: wrong move after lost response, exact retry, hint, classify,
 // incorrect and corrected token order, review and durable completion.
 const detective=detail.locator('[data-studio-block="error-detective"]');
 await detective.locator('[data-detective-choice="l1"]').click();
 await detective.getByRole('alert').getByText(/Не удалось подтвердить ход/).waitFor();
 await button(detective,'Повторить отправку').click();
 await detective.locator('[data-detective-outcome="wrong"]').waitFor();
 await button(detective,'Подсказка').click();
 await detective.locator('[data-detective-outcome="hint"]').waitFor();
 await detective.locator('[data-detective-choice="l3"]').click();
 await detective.locator('[data-detective-choice="c2"]').click();
 await detective.locator('[data-detective-outcome="wrong"]').waitFor();
 await detective.locator('[data-detective-choice="c3"]').click();
 await detective.locator('[data-detective-token="t3"]').click();
 await detective.locator('[data-detective-token="t2"]').click();
 await detective.locator('[data-detective-token="t1"]').click();
 await button(detective,'Проверить исправление').click();
 await detective.locator('[data-detective-outcome="wrong"]').waitFor();
 if(process.env.TAS_STUDIO_QA_ARTIFACTS){
  const dir=process.env.TAS_STUDIO_QA_ARTIFACTS;await mkdir(dir,{recursive:true});
  // Capture the real visible cabinet, not an oversized locator stitched
  // behind its sticky header/scroll container. Preserve the mobile test.
  await detective.locator('[data-detective-outcome="wrong"]').scrollIntoViewIfNeeded();
  await p.screenshot({path:join(dir,'student-detective-mobile.png'),animations:'disabled'});
  const viewport=p.viewportSize();
  await p.setViewportSize({width:1280,height:1050});
  await detective.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'auto'}));
  await p.screenshot({path:join(dir,'student-detective.png'),animations:'disabled'});
  if(viewport)await p.setViewportSize(viewport);
 }
 await button(detective,'Очистить строку').click();
 await detective.locator('[data-detective-token="t3"]').click();
 await detective.locator('[data-detective-token="t6"]').click();
 await detective.locator('[data-detective-token="t1"]').click();
 await button(detective,'Проверить исправление').click();
 await button(detective,'Завершить расследование').click();
 await detective.getByText(/Все дела раскрыты/).waitFor();
 assert.equal(detectiveCalls.length,8);
 assert.equal(writes.length,1);assert.equal(attempt,null);
 // Safe quest: non-linear choices, locked code, remedial correction and durable reopen.
 const safe=detail.locator('[data-studio-block="safe-quest"]');
 await safe.locator('[data-safe-phase="primary"]').waitFor();
 assert.equal(await button(safe,'Открыть сейф').isEnabled(),false);
 async function safeAnswer(pocket,raw){await safe.locator('[data-safe-pocket="'+pocket+'"]').click();await safe.getByRole('textbox',{name:'Ваш ответ'}).fill(raw);await button(safe,'Проверить ход').click();}
 await safeAnswer('eq','4');await safe.locator('[data-safe-fragment="eq"]').filter({hasText:'7'}).waitFor();
 await safeAnswer('sign','6');await safe.locator('[data-safe-phase="remedial"]').waitFor();
 await safeAnswer('frac','1');await safe.locator('[data-safe-fragment="frac"]').filter({hasText:'8'}).waitFor();
 if(process.env.TAS_STUDIO_QA_ARTIFACTS){const dir=process.env.TAS_STUDIO_QA_ARTIFACTS;await mkdir(dir,{recursive:true});await safe.locator('[data-safe-pocket="sign"]').click();await safe.locator('[data-safe-phase="remedial"]').waitFor();await safe.screenshot({path:join(dir,'student-safe-quest.png'),animations:'disabled'});}
 await safeAnswer('sign','-2');await safe.locator('[data-safe-phase="primary"]').waitFor();
 await safeAnswer('sign','-6');await safe.locator('[data-safe-fragment="sign"]').filter({hasText:'2'}).waitFor();
 await safe.getByRole('textbox',{name:'Код сейфа'}).fill('827');await button(safe,'Открыть сейф').click();await safe.getByText('Сейф открыт! Все задания освоены.',{exact:true}).waitFor();
 assert.equal(safeCalls.length,6);assert.equal(writes.length,1);assert.equal(attempt,null);
 const answer=detail.getByRole('textbox',{name:question,exact:true});
 await answer.fill('не число');
 await button(detail,'Сохранить ответы').click();
 await detail.getByRole('alert').getByText(/Проверьте числовой ответ/).waitFor();
 assert.equal(writes.length,1,'malformed draft does not reach network');
 await answer.fill('1,0');
 await button(detail,'К списку уроков').click();
 await button(p,'Открыть: '+title).click();
 assert.equal(await answer.inputValue(),'1,0','unsent answer survives leaving without confirmation');
 assert.equal(writes.length,1,'returning does not save an unsent answer');
 failDraft=true;
 const draftPath=pupilRoot+'/'+assignment.id+'/attempt';
 const [failure]=await Promise.all([p.waitForResponse(r=>r.request().method()==='POST'&&relative(new URL(r.url()))===draftPath),button(detail,'Сохранить ответы').click()]);
 assert.equal(failure.status(),503);
 await detail.getByRole('alert').getByText(/Сервер не подтвердил сохранение/).waitFor();
 await button(detail,'К списку уроков').click();await button(p,'Открыть: '+title).click();
 assert.equal(await answer.inputValue(),'1,0','unconfirmed answer survives leaving and reopening');
 const draft=await send(p,'POST',path=>path===draftPath,()=>button(detail,'Повторить сохранение').click());
 assert.equal(draft.status,'draft');assert.equal(draft.revision,1);assert.equal(draft.points,null);
 await detail.getByText('Ответы сохранены.',{exact:true}).waitFor();
 assert.equal(writes.length,2);

 // Concurrent new teacher publication fixture; the existing assignment stays at V1.
 latest=2;
 await p.goto(f.url+'student.html#studio-assignment='+assignment.id);
 detail=p.locator('[data-tas-studio-assignment-id="'+assignment.id+'"]');
 await detail.getByRole('heading',{name:title,exact:true}).last().waitFor();
 assert.equal(await detail.getByText(futureTitle,{exact:true}).count(),0);
 await detail.locator('[data-studio-block=maze]').getByText('Путь пройден!',{exact:true}).waitFor();
 assert.equal(mazeCalls.length,4,'restoring route must not resubmit moves');
 await detail.locator('[data-studio-block=error-detective]').getByText(/Все дела раскрыты/).waitFor();
 assert.equal(detectiveCalls.length,8,'restoring Detective must not resubmit moves');
 await detail.locator('[data-studio-block=safe-quest]').getByText('Сейф открыт! Все задания освоены.',{exact:true}).waitFor();assert.equal(safeCalls.length,6);
 const restored=detail.getByRole('textbox',{name:question,exact:true});
 assert.equal(Number((await restored.inputValue()).replace(',','.')),1,'durable draft restores numerical response');
 assert.equal(writes.length,2,'open/reload does not emit a write');
 await button(detail,'Сдать урок').click();
 const finalButton=button(p,'Подтвердить сдачу');
 const final=await send(p,'POST',path=>path===pupilRoot+'/'+assignment.id+'/attempt',()=>finalButton.click());
 assert.equal(final.status,'submitted');assert.equal(final.id,draft.id);assert.equal(final.revision,2);
 assert.equal(final.points,1);assert.equal(final.maxPoints,1);
 await detail.getByRole('heading',{name:'Результат: 1 из 1',exact:true}).waitFor();
 await p.reload();
 await detail.getByRole('heading',{name:title,exact:true}).last().waitFor();
 await detail.locator('[data-studio-block=maze]').getByText('Путь пройден!',{exact:true}).waitFor();
 assert.equal(mazeCalls.length,4,'submitted route stays restored and intact');
 await detail.locator('[data-studio-block=error-detective]').getByText(/Все дела раскрыты/).waitFor();
 assert.equal(detectiveCalls.length,8);
 await detail.locator('[data-studio-block=safe-quest]').getByText('Сейф открыт! Все задания освоены.',{exact:true}).waitFor();assert.equal(safeCalls.length,6);
 assert.deepEqual(attempt,final);assert.equal(writes.length,3,'read-only submitted reopen');
 await detail.getByRole('heading',{name:'Результат: 1 из 1',exact:true}).waitFor();
 assert.equal(await button(detail,'Сдать урок').count(),0,'cannot submit again');
 assert.equal(await detail.getByRole('textbox',{name:question,exact:true}).getAttribute('readonly'),'','submitted response is read-only');
 const sizes=await detail.evaluate(el=>({page:document.documentElement.clientWidth,body:document.body.scrollWidth,detail:el.scrollWidth}));
 assert(sizes.body<=sizes.page+1,JSON.stringify(sizes));
 assert.equal(reads.filter(r=>r.side==='student'&&r.path.startsWith('teacher/')).length,0);
 assert.equal(reads.filter(r=>r.side==='student'&&r.path.endsWith('/'+assignment.id)).length,5);
 assert.deepEqual(f.requests.filter(r=>!['GET','HEAD'].includes(r.method)&&!r.path.includes('sessions')),[],'no legacy/gradebook mutations');
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(nativeDialogs,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS Studio personal delivery: explicit V1 teacher assignment; real learner graph; draft/reopen, submit and authoritative final score; newer publication does not change pinned lesson; no teacher scoring fields / no gradebook writes; real Detective controls, authored case, lost response idempotent retry, stage gates and durable restore; 390px. HTTP fixture.');
}finally{await browser?.close();await f.close();}
