const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TasReadClient, TasApiError, TasContractError } = require(process.env.TAS_CLIENT_BUILD + '/teacher-read.generated.js');
const id = '00000000-0000-0000-0000-000000000001';
test('exact routes and auth, additive fields, no redirects and no cache',async()=>{
  let url, init;
  const client = new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(u,i)=>{url=u;init=i;return Response.json([{id,code:'MATH',displayName:'Math',extra:true}]);}});
  assert.equal((await client.listPrograms())[0].id,id);
  assert.equal(url.href,'https://test.invalid/api/v1/teacher/programs');
  assert.equal(init.headers.Authorization,'Bearer synthetic');
  assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');
});
test('incompatible payload, missing field, nullable mismatch, status and missing token',async()=>{
  let payload = [{id,code:'MATH',displayName:null}];
  let status = 200, token='synthetic', calls=0;
  const client = new TasReadClient({origin:'https://test.invalid',getToken:()=>token,fetch:async()=>{calls++;return Response.json(payload,{status});}});
  await assert.rejects(client.listPrograms(),TasContractError);
  payload=[{id,code:'MATH'}];await assert.rejects(client.listPrograms(),TasContractError);
  status=403;await assert.rejects(client.listPrograms(),e=>e instanceof TasApiError && e.status===403);
  token=null;const before=calls;await assert.rejects(client.listPrograms(),e=>e instanceof TasApiError && e.status===401);assert.equal(calls,before);
  assert.throws(()=>client.getStudent('../evil'),TasContractError);
  assert.throws(()=>new TasReadClient({origin:'https://test.invalid/path',getToken:()=>null}));
});

test('profile and settings object reads preserve nulls and reject incompatible responses',async()=>{
  const profile={email:'teacher@example.invalid',workspace:'synthetic',role:'owner',displayName:null};
  const settings={lessonReminders:false,overdueInvoiceReminders:true,paymentRecipient:null,paymentBank:null,paymentUrl:null};
  let payload=profile; const calls=[];
  const client=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,init)=>{calls.push([url.pathname,init.method]);return Response.json(payload);}});
  assert.deepEqual(await client.getProfile(),profile);
  payload={...settings,paymentRecipient:'Synthetic recipient',paymentBank:'Synthetic bank',paymentUrl:'https://payment.example.invalid/'};
  assert.deepEqual(await client.getProfileSettings(),payload);
  payload=settings;assert.deepEqual(await client.getProfileSettings(),settings);
  payload={...settings,lessonReminders:'false'};await assert.rejects(client.getProfileSettings(),TasContractError);
  payload={email:profile.email,workspace:profile.workspace,role:profile.role};await assert.rejects(client.getProfile(),TasContractError);
  assert.deepEqual(calls,[['/api/v1/teacher/profile','GET'],['/api/v1/teacher/profile/settings','GET'],['/api/v1/teacher/profile/settings','GET'],['/api/v1/teacher/profile/settings','GET'],['/api/v1/teacher/profile','GET']]);
});

test('native homework list contracts preserve nullable assignment fields and numeric scores',async()=>{
  const createdAt='2026-01-01T10:00:00Z';
  const task={id,programId:id,title:'Synthetic task',prompt:'Calculate 2+2.',createdAt};
  const assignment={id,taskId:id,membershipId:id,programId:id,title:task.title,prompt:task.prompt,assignedAt:createdAt,deadlineAt:'2026-01-02T10:00:00Z',answer:null,submittedAt:null,scorePercent:null,teacherFeedback:null,gradedAt:null,groupClassId:null,individualClassId:null,lessonId:null,assignmentBatchId:null};
  let payload=[task];const calls=[];
  const client=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url.pathname);return Response.json(payload);}});
  assert.deepEqual(await client.listNativeTasks(),[task]);
  payload=[assignment];assert.deepEqual(await client.listNativeAssignments(),[assignment]);
  payload=[{...assignment,answer:'4',submittedAt:createdAt,scorePercent:0,teacherFeedback:'Synthetic feedback',gradedAt:createdAt,groupClassId:id,assignmentBatchId:id}];
  assert.deepEqual(await client.listNativeAssignments(),payload);
  payload=[{...assignment,scorePercent:'0'}];await assert.rejects(client.listNativeAssignments(),TasContractError);
  payload=[{...assignment,lessonId:undefined}];await assert.rejects(client.listNativeAssignments(),TasContractError);
  assert.deepEqual(calls,['/api/v1/teacher/homework/native/tasks',...Array(4).fill('/api/v1/teacher/homework/native/assignments')]);
});

test('context homework GET routes use their UUID and existing assignment schema',async()=>{
  const calls=[];
  const client=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url.pathname);return Response.json([]);}});
  assert.deepEqual(await client.listClassHomework(id),[]);
  assert.deepEqual(await client.listGroupHomework(id),[]);
  assert.deepEqual(await client.listLessonHomework(id),[]);
  assert.deepEqual(calls,[`/api/v1/teacher/classes/${id}/homework`,`/api/v1/teacher/groups/${id}/homework`,`/api/v1/teacher/lessons/${id}/homework`]);
  assert.throws(()=>client.listClassHomework('not-a-uuid'),TasContractError);
  assert.throws(()=>client.listGroupHomework('not-a-uuid'),TasContractError);
  assert.throws(()=>client.listLessonHomework('not-a-uuid'),TasContractError);
  assert.equal(calls.length,3);
});

test('pupil homework page encodes optional query values, preserves zero and false, validates the page',async()=>{
  const page={items:[],total:0,page:0,pageSize:20};let payload=page;const calls=[];
  const client=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url);return Response.json(payload);}});
  assert.deepEqual(await client.getPupilHomework(id),page);
  assert.equal(calls[0].search,'');
  assert.deepEqual(await client.getPupilHomework(id,{page:0,results:false,month:'2026-12',classId:id,classKind:'group'}),page);
  assert.equal(calls[1].pathname,`/api/v1/teacher/students/${id}/homework`);
  assert.deepEqual(Object.fromEntries(calls[1].searchParams),{page:'0',results:'false',month:'2026-12',classId:id,classKind:'group'});
  assert.throws(()=>client.getPupilHomework(id,{page:1.5}),TasContractError);
  assert.throws(()=>client.getPupilHomework(id,{results:'false'}),TasContractError);
  assert.throws(()=>client.getPupilHomework(id,{classId:'invalid'}),TasContractError);
  assert.equal(calls.length,2);
  payload={...page,total:'0'};await assert.rejects(client.getPupilHomework(id),TasContractError);
  payload={...page,items:[{id}]};await assert.rejects(client.getPupilHomework(id),TasContractError);
});

test('imported homework lists preserve legacy IDs and nullable status data, use optional membership filter',async()=>{
  const now='2026-01-01T10:00:00Z';
  const catalog={id,programId:id,homeworkId:'legacy-hw',taskNumber:6,name:'Synthetic homework',url:'https://test.invalid/homework',isActive:true,sortOrder:1};
  const assignment={id,membershipId:id,studentId:id,programId:id,assignmentRecordId:'legacy-assignment',homeworkId:catalog.homeworkId,taskNumber:6,name:catalog.name,url:catalog.url,assignedAt:now,deadlineAt:'2026-01-02T10:00:00Z',submittedAt:null,status:'assigned',scorePercent:null,legacyLessonId:null};
  const submission={id,assignmentId:id,membershipId:id,studentId:id,programId:id,scorePercent:80,durationSeconds:60,completedAt:now,isLate:false};
  let payload=[catalog];const calls=[];
  const client=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url);return Response.json(payload);}});
  assert.deepEqual(await client.listHomeworkCatalog(),[catalog]);
  payload=[assignment];assert.deepEqual(await client.listImportedHomeworkAssignments(),payload);
  payload=[{...assignment,submittedAt:now,scorePercent:0,legacyLessonId:'legacy-lesson'}];assert.deepEqual(await client.listImportedHomeworkAssignments({membershipId:id}),payload);
  payload=[submission];assert.deepEqual(await client.listImportedHomeworkSubmissions({membershipId:id}),payload);
  assert.deepEqual(calls.map(x=>[x.pathname,x.searchParams.get('membershipId')]),[['/api/v1/teacher/homework/catalog',null],['/api/v1/teacher/homework/assignments',null],['/api/v1/teacher/homework/assignments',id],['/api/v1/teacher/homework/submissions',id]]);
  assert.throws(()=>client.listImportedHomeworkAssignments({membershipId:'invalid'}),TasContractError);
  assert.equal(calls.length,4);
  payload=[{...submission,isLate:'false'}];await assert.rejects(client.listImportedHomeworkSubmissions(),TasContractError);
});

test('teacher result lists retain calendar dates, null scores and optional filters',async()=>{
  const calls=[];
  const history={membershipId:id,testId:'test-1',testDate:'2026-11-01',topicId:'topic',topicName:'Topic',taskNumber:6,correctCount:null,totalCount:null,scorePercent:75,startedAt:null,finishedAt:null};
  let payload=[history];
  const client=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url);return Response.json(payload);}});
  assert.deepEqual(await client.listHistoricalTests({membershipId:id}),payload);
  payload=[];
  await client.listLiveTestAttempts(); await client.listMockResults({membershipId:id}); await client.listMockTasks(); await client.listMockSessions({membershipId:id});
  assert.deepEqual(calls.map(x=>[x.pathname,x.searchParams.get('membershipId')]),[["/api/v1/teacher/tests/history",id],["/api/v1/teacher/tests/attempts",null],["/api/v1/teacher/mocks/results",id],["/api/v1/teacher/mocks/tasks",null],["/api/v1/teacher/mocks/sessions",id]]);
  payload=[{...history,testDate:'2026-02-30'}];await assert.rejects(client.listHistoricalTests(),TasContractError);
  payload=[{...history,testDate:'2024-02-29',scorePercent:0}];assert.deepEqual(await client.listHistoricalTests(),payload);
  payload=[{...history,scorePercent:'75'}];await assert.rejects(client.listHistoricalTests(),TasContractError);
});

test('library and curriculum lists retain file sizes, revision and topic IDs',async()=>{
  const now='2026-01-01T10:00:00Z';
  const row={id,title:'Contract file',url:'/api/v1/files/example/content',createdAt:now,fileId:id,fileName:'worksheet.txt',sizeBytes:4294967296,contentType:'text/plain',revision:1,folderId:null,canManage:true,canReuse:true};
  let payload=[row];const calls=[];
  const client=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url.pathname);return Response.json(payload);}});
  assert.deepEqual(await client.listMaterials(),payload);
  payload=[{...row,fileId:null,fileName:null,sizeBytes:null,contentType:null}];assert.deepEqual(await client.listMaterials(),payload);
  payload=[{...row,sizeBytes:1.5}];await assert.rejects(client.listMaterials(),TasContractError);
  payload=[{...row,sizeBytes:Number.MAX_SAFE_INTEGER+1}];await assert.rejects(client.listMaterials(),TasContractError);
  payload=[{lessonId:id,revision:1,topicIds:[id]}];assert.deepEqual(await client.listLessonTopics(),payload);
  payload=[];
  await client.listLibraryFolders(); await client.listClassMaterials(); await client.listLessonMaterials(); await client.listClassTopics(); await client.listTopicMaterials(); await client.listTopicTasks(); await client.listRecordings();
  assert.deepEqual(calls.slice(5),["/api/v1/teacher/library-folders","/api/v1/teacher/class-materials","/api/v1/teacher/lesson-materials","/api/v1/teacher/class-topics","/api/v1/teacher/topic-materials","/api/v1/teacher/topic-tasks","/api/v1/teacher/recordings"]);
});

test('finance lists preserve decimal values, nullable fields and calendar dates',async()=>{
  const now='2026-01-01T10:00:00Z';
  const price={id,kind:'individual',priceAmount:1234.56,priceCurrency:'RUB',priceBasis:'lesson',revision:2,isArchived:false};
  const invoice={id,membershipId:id,studentName:'Synthetic',description:'Invoice',amount:1234.56,paid:12.34,dueOn:'2026-01-02',createdAt:now,cancelledAt:null};
  const payment={id,amount:12.34,receivedOn:'2026-01-01',note:null,recordedAt:now};
  let payload=[price];const calls=[];
  const client=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url.pathname);return Response.json(payload);}});
  assert.deepEqual(await client.listClassPrices(),payload);
  payload=[{...price,priceAmount:null,priceCurrency:null,priceBasis:null}];assert.deepEqual(await client.listClassPrices(),payload);
  payload=[invoice];assert.deepEqual(await client.listTuitionInvoices(),payload);
  payload=[payment];assert.deepEqual(await client.listTuitionPayments(id),payload);
  assert.deepEqual(calls,['/api/v1/teacher/finance/class-prices','/api/v1/teacher/finance/class-prices','/api/v1/teacher/tuition-invoices','/api/v1/teacher/tuition-invoices/'+id+'/payments']);
  payload=[{...payment,receivedOn:'2026-02-30'}];await assert.rejects(client.listTuitionPayments(id),TasContractError);
  payload=[{...invoice,paid:'12.34'}];await assert.rejects(client.listTuitionInvoices(),TasContractError);
  assert.throws(()=>client.listTuitionPayments('invalid'),TasContractError);
});

test('practice feed preserves disabled state, truncation and completed round shape',async()=>{
  const row={sessionId:id,sessionCreatedAt:'2026-01-01T10:00:00Z',mode:'personal',roundId:id,membershipId:id,attemptCount:2,answeredCount:1,correctCount:0,completedCount:1,percent:0};
  let payload={enabled:false,truncated:false,rows:[]}; const calls=[];
  const client=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url.pathname);return Response.json(payload);}});
  assert.deepEqual(await client.getPracticeResults(),payload);
  payload={enabled:true,truncated:true,rows:[row]};assert.deepEqual(await client.getPracticeResults(),payload);
  payload={...payload,rows:[{...row,percent:'0'}]};await assert.rejects(client.getPracticeResults(),TasContractError);
  payload={...payload,rows:[{...row,sessionCreatedAt:'2026-01-01'}]};await assert.rejects(client.getPracticeResults(),TasContractError);
  payload={enabled:true,rows:[]};await assert.rejects(client.getPracticeResults(),TasContractError);
  assert.deepEqual(calls,Array(5).fill('/api/v1/teacher/interactive-lessons/practice-results'));
});

test('dashboard and range methods choose exact query response shapes without changing ordinary methods',async()=>{
  const calls=[];let payload=[{membershipId:id,studentName:'Synthetic'}];
  const c=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url);return Response.json(payload);}});
  assert.deepEqual(await c.listDashboardStudents(),payload);await assert.rejects(c.listStudents(),TasContractError);
  payload={day:'2026-01-02',total:1,items:[{membershipId:id,name:'Synthetic',amount:12.34}]};
  assert.deepEqual(await c.getDashboardDebts({day:'2026-01-02'}),payload);await assert.rejects(c.listTuitionInvoices(),TasContractError);
  assert.throws(()=>c.getDashboardDebts({day:'2026-02-30'}),TasContractError);
  payload=[];await c.listLessonsInRange({from:'2026-01-01T00:00:00+03:00',to:'2026-01-02T00:00:00+03:00'});
  assert.deepEqual(Object.fromEntries(calls[0].searchParams),{summary:'dashboard'});
  assert.deepEqual(Object.fromEntries(calls[2].searchParams),{summary:'dashboard',day:'2026-01-02'});
  assert.deepEqual(Object.fromEntries(calls[4].searchParams),{from:'2026-01-01T00:00:00+03:00',to:'2026-01-02T00:00:00+03:00'});
  assert.throws(()=>c.listLessonsInRange({from:'2026-01-01T00:00:00Z'}),TasContractError);
});
test('material page, catalog and mixed methods keep opaque cursors and distinct typed structures',async()=>{
  const calls=[];let payload={items:[],nextCursor:'opaque.cursor'};
  const c=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url);return Response.json(payload);}});
  assert.deepEqual(await c.getMaterialPage({pageSize:8,cursor:'opaque.cursor'}),payload);
  payload={...payload,totals:[{folderId:null,isFile:true,count:1,usedBytes:4294967296}]};assert.deepEqual(await c.getMaterialCatalog({pageSize:8,folder:'unfiled',kind:'file'}),payload);
  payload={...payload,mixedVersion:1,tasks:[],order:[],taskCount:0};assert.deepEqual(await c.getMixedLibrary({pageSize:8}),payload);
  assert.deepEqual(Object.fromEntries(calls[0].searchParams),{pageSize:'8',cursor:'opaque.cursor'});
  assert.deepEqual(Object.fromEntries(calls[1].searchParams),{catalog:'true',pageSize:'8',folder:'unfiled',kind:'file'});
  assert.deepEqual(Object.fromEntries(calls[2].searchParams),{catalog:'true',mixed:'true',folder:'',kind:'all',pageSize:'8'});
  payload={items:[],nextCursor:null};await assert.rejects(c.getMixedLibrary({pageSize:8}),TasContractError);
});
test('history methods validate exact source-specific rows, filters and null attempts',async()=>{
  const calls=[];const common={id,membershipId:id,programId:id,title:'Synthetic',date:'2026-01-01',scorePercent:0};const at='2026-01-01T00:00:00Z';
  let payload;const c=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url);return Response.json(payload);}});
  const cases=[
    ['Imported','imported',{homeworkId:'hw',taskNumber:1,url:'https://test.invalid/hw',assignedAt:at,deadlineAt:at,submittedAt:null,status:'assigned',legacyLessonId:null},[{id,assignmentId:id,scorePercent:0,completedAt:at,durationSeconds:0,isLate:false}]],
    ['Tests','tests',{testId:'test',taskNumber:1,correctCount:null,totalCount:null,startedAt:null,finishedAt:null,durationSeconds:0},null],
    ['LiveTests','liveTests',{testId:'test',taskNumber:1,correctCount:0,totalCount:1,startedAt:at,finishedAt:at,durationSeconds:0},null],
    ['Mocks','mocks',{mockId:'mock',score:null,primaryScore:0,maxPrimaryScore:10,gradeMark:null,durationSeconds:0},null],
    ['MockTasks','mockTasks',{mockId:'mock',taskNumber:1,isCorrect:false,answered:true,earnedPoints:null,maxPoints:null},null],
    ['MockSessions','mockSessions',{mockId:'mock',startedAt:at,deadlineAt:at,submittedAt:null,status:'active',primaryScore:null,maxPrimaryScore:null,score:null,gradeMark:null,durationSeconds:null},null]
  ];
  for(const [suffix,source,details,attempts] of cases){const row={...common,source,details,attempts,scorePercent:source==='mockTasks'?null:0};payload={items:[row],total:1,page:0,pageSize:20};assert.deepEqual(await c['getPupilHistory'+suffix](id,{page:0,results:false}),payload);assert.equal(calls.at(-1).searchParams.get('source'),source);payload={...payload,items:[{...row,source:'wrong'}]};await assert.rejects(c['getPupilHistory'+suffix](id),TasContractError);}
  assert.deepEqual(Object.fromEntries(calls[0].searchParams),{source:'imported',page:'0',results:'false'});
});
test('workspace access, recording source and feedback keep protected projections and nullable draft',async()=>{
  let payload={members:[{id,email:'synthetic@example.invalid',role:'owner',isActive:true}],invitations:[]};let calls=[];
  const c=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url)=>{calls.push(url.pathname);return Response.json(payload);}});
  assert.deepEqual(await c.getWorkspaceAccess(),payload);
  payload={url:'https://recording.example.invalid/lesson'};assert.deepEqual(await c.getRecordingSource(id),payload);
  const current={generatedAt:'2026-01-01T00:00:00Z',membershipId:id,studentName:'Synthetic',programName:'Math',data:{lessons:[],assignments:[],nativeAssignments:[],tests:[],liveTests:[],mocks:[]}};
  payload={current,draft:null};assert.deepEqual(await c.getPupilFeedback(id),payload);
  payload={current,draft:{title:'Report',body:'Text',revision:1,updatedAt:current.generatedAt,snapshot:current}};assert.deepEqual(await c.getPupilFeedback(id),payload);
  payload={current};await assert.rejects(c.getPupilFeedback(id),TasContractError);
  assert.deepEqual(calls.slice(0,3),['/api/v1/teacher/workspace-access','/api/v1/teacher/recordings/'+id+'/source','/api/v1/teacher/students/'+id+'/feedback']);
});
