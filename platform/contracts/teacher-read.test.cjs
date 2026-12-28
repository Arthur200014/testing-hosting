const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TasReadClient, TasWriteClient, TasStudentHomeworkClient, TasApiError, TasContractError } = require(process.env.TAS_CLIENT_BUILD + '/teacher-read.generated.js');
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

test('teacher class announcements use the exact class kind and id and validate the bounded feed',async()=>{
  const row={id,title:'Смена расписания',body:'Встречаемся в 17:00',publishedAt:'2026-12-20T14:00:00+00:00'};
  const calls=[];
  let payload=[row],status=200;
  const client=new TasReadClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,init)=>{
    calls.push([url.pathname,init]);return Response.json(payload,{status});
  }});
  const {signal}=new AbortController();
  assert.deepEqual(await client.listClassAnnouncements('individual',id,signal),[row]);
  assert.equal(calls[0][0],'/api/v1/teacher/class-announcements/individual/'+id);
  assert.equal(calls[0][1].method,'GET');
  assert.equal(calls[0][1].signal,signal);
  payload=[];
  assert.deepEqual(await client.listClassAnnouncements('group',id),[]);
  assert.equal(calls[1][0],'/api/v1/teacher/class-announcements/group/'+id);
  assert.throws(()=>client.listClassAnnouncements('unknown',id),TasContractError);
  assert.throws(()=>client.listClassAnnouncements('group','bad-id'),TasContractError);
  assert.equal(calls.length,2);
  for(payload of [[{...row,publishedAt:'not-a-date'}],[{...row,body:null}],Array(51).fill(row)]){
    await assert.rejects(client.listClassAnnouncements('group',id),TasContractError);
  }
  status=404;
  await assert.rejects(client.listClassAnnouncements('group',id),e=>e instanceof TasApiError&&e.status===404);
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

test('profile PATCH is explicit, sends only displayName and keeps GET read-only',async()=>{
  const profile={email:'teacher@example.invalid',workspace:'synthetic',role:'owner',displayName:'Имя'};
  const calls=[];
  let token='first';
  const options={origin:'https://test.invalid',getToken:()=>token,fetch:async(url,init)=>{
    calls.push([url.href,init]);
    return Response.json(profile);
  }};
  const reader=new TasReadClient(options), writer=new TasWriteClient(options);
  assert.equal(reader.updateProfile,undefined);
  const input={displayName:'  Имя ',role:'admin',toJSON(){throw new Error('do not serialize the input object');}};
  const {signal}=new AbortController();
  assert.deepEqual(await writer.updateProfile(input,signal),profile);
  token='second';
  assert.deepEqual(await writer.updateProfile(input),profile);
  assert.deepEqual(await reader.getProfile(),profile);
  assert.equal(calls.length,3);
  assert.equal(calls[0][1].signal,signal);
  for(const [index,[url,init]] of calls.entries()){
    assert.equal(url,'https://test.invalid/api/v1/teacher/profile');
    assert.equal(init.method,index===2?'GET':'PATCH');
    assert.equal(init.headers.Authorization,'Bearer '+(index===0?'first':'second'));
    assert.equal(init.headers.Accept,'application/json');
    assert.equal(init.headers['Content-Type'],index===2?undefined:'application/json');
    assert.equal(init.body,index===2?undefined:JSON.stringify({displayName:input.displayName}));
    assert.equal(init.cache,'no-store');
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
  }
});

test('profile PATCH rejects malformed input locally and never retries failed saves',async()=>{
  let token=null, calls=0, status=400;
  const writer=new TasWriteClient({origin:'https://test.invalid',getToken:()=>token,fetch:async()=>{
    calls++;
    if(status===0) throw new Error('offline');
    return Response.json({displayName:'Incomplete'},{status});
  }});
  const input={displayName:'Synthetic teacher'};
  await assert.rejects(writer.updateProfile(input),e=>e instanceof TasApiError && e.status===401);
  token='teacher';
  for(const invalid of [null,{}, {displayName:null}, {displayName:42}]){
    await assert.rejects(writer.updateProfile(invalid),TypeError);
  }
  assert.equal(calls,0);
  for(status of [400,403,404,500]){
    await assert.rejects(writer.updateProfile(input),e=>e instanceof TasApiError && e.status===status);
  }
  status=200;
  await assert.rejects(writer.updateProfile(input),TasContractError);
  status=0;
  await assert.rejects(writer.updateProfile(input),/offline/);
  assert.equal(calls,6);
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

test('lesson mutations use exact POST routes, allow creation and replay, and project nested JSON',async()=>{
  const lessonId='00000000-0000-0000-0000-000000000002',date='2026-12-14T12:15:00+03:00',revision='a'.repeat(64);
  const row={membershipId:id,durationMinutes:60,taskNumbers:null,attendanceStatus:'Present'};
  const member={...row,studentId:id,programId:id,topicComment:null,reaction:null,feedback:null};
  const receipt={lessonId,legacyLessonId:'api:generated',participantCount:1};
  const lesson={id:lessonId,legacyLessonId:receipt.legacyLessonId,lessonAt:date,participants:[member],revision,
    individualClassId:id,groupClassId:null,title:'Lesson',description:null,completedAt:null,createdAt:date};
  const calls=[];
  let response=receipt,status=201;
  const writer=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,init)=>{
    calls.push([url.pathname,init.method,JSON.parse(init.body)]);
    return Response.json(response,{status});
  }});
  const externalFields={unrelated:'ignore',toJSON(){throw new Error('an input object was serialized directly');}};
  const input={requestId:id,lessonAt:date,participants:[{...row,...externalFields}],individualClassId:id,title:'Lesson',...externalFields};
  const projected={requestId:id,lessonAt:date,participants:[row],individualClassId:id,title:'Lesson'};
  assert.deepEqual(await writer.createLesson(input),receipt);
  status=200;
  assert.deepEqual(await writer.createLesson(input),receipt);
  response=lesson;
  const correction={expectedRevision:revision,lessonAt:date,participants:[row],complete:false};
  assert.deepEqual(await writer.correctLesson(lessonId,{...correction,...externalFields}),lesson);
  const feedback={expectedRevision:revision,reaction:'positive',feedback:null};
  assert.deepEqual(await writer.saveLessonParticipantFeedback(lessonId,id,{...feedback,...externalFields}),lesson);
  assert.deepEqual(calls,[["/api/v1/teacher/lessons","POST",projected],["/api/v1/teacher/lessons","POST",projected],
    [`/api/v1/teacher/lessons/${lessonId}/correct`,"POST",correction],
    [`/api/v1/teacher/lessons/${lessonId}/participants/${id}/result`,"POST",feedback]]);
});

test('lesson mutation cannot send malformed IDs or nested payloads, and never retries a conflict',async()=>{
  let calls=0,status=409;
  const revision='b'.repeat(64);
  const writer=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async()=>{
    calls++;return new Response('wrong or unavailable payload',{status});
  }});
  const input={expectedRevision:revision,lessonAt:'2026-12-14T12:15:00Z',participants:[{membershipId:id,durationMinutes:60,attendanceStatus:'Present'}]};
  await assert.rejects(writer.correctLesson('invalid',input),TasContractError);
  await assert.rejects(writer.saveLessonParticipantFeedback(id,'invalid',{expectedRevision:revision}),TasContractError);
  await assert.rejects(writer.createLesson({requestId:id,lessonAt:input.lessonAt,participants:[{membershipId:id,durationMinutes:'60'}]}),TypeError);
  await assert.rejects(writer.correctLesson(id,{...input,participants:new Array(1)}),TypeError);
  await assert.rejects(writer.saveLessonParticipantFeedback(id,id,{expectedRevision:revision,reaction:'arbitrary'}),TypeError);
  assert.equal(calls,0);
  await assert.rejects(writer.correctLesson(id,input),e=>e instanceof TasApiError&&e.status===409);
  assert.equal(calls,1);
  status=201;
  await assert.rejects(writer.correctLesson(id,input),e=>e instanceof TasApiError&&e.status===201);
  status=200;
  await assert.rejects(writer.correctLesson(id,input),TasContractError);
  assert.equal(calls,3);
});


test('native homework writes and student reads use separate exact routes, including UUID assignment receipts',async()=>{
  const origin='https://test.invalid',date='2026-12-14T12:15:00Z';
  const task={id,programId:id,title:'Native task',prompt:'Write your answer',createdAt:date};
  const assignment={id,taskId:id,membershipId:id,programId:id,title:task.title,prompt:task.prompt,assignedAt:date,deadlineAt:date,
    answer:null,submittedAt:null,scorePercent:null,teacherFeedback:null,gradedAt:null,groupClassId:null,individualClassId:null,lessonId:null,assignmentBatchId:null};
  const input={requestId:id,taskId:id,membershipIds:[id],deadlineHours:24};
  let response=task,status=201;
  const observed=[];
  const fetch=async(u,i)=>{observed.push([u.pathname,i.method,i.headers.Authorization,i.body&&JSON.parse(i.body)]);return Response.json(response,{status});};
  const teacher=new TasWriteClient({origin,getToken:()=> 'teacher',fetch});
  const student=new TasStudentHomeworkClient({origin,getToken:()=> 'student',fetch});
  assert.equal(teacher.submitHomework,undefined);assert.equal(student.gradeHomework,undefined);
  assert.deepEqual(await teacher.createHomeworkTask({requestId:id,programId:id,title:task.title,prompt:task.prompt}),task);
  response=[id];assert.deepEqual(await teacher.assignHomework(input),[id]);
  assert.deepEqual(await teacher.assignContextHomework({...input,individualClassId:id}),[id]);
  status=200;assert.deepEqual(await teacher.assignGroupHomework({...input,groupClassId:id,extra:'ignored'}),[id]);
  response=[assignment];assert.deepEqual(await student.listMyHomework(),[assignment]);
  response={id,submittedAt:date};status=201;
  assert.deepEqual(await student.submitHomework({assignmentId:id,submissionId:id,answer:'4'}),response);
  response={id,scorePercent:0,teacherFeedback:null,gradedAt:date};
  assert.deepEqual(await teacher.gradeHomework({requestId:id,assignmentId:id,scorePercent:0,feedback:null}),response);
  assert.deepEqual(observed.map(x=>x.slice(0,3)),[
    ...['tasks','assignments','context-assignments','group-assignments'].map(x=>['/api/v1/teacher/homework/native/'+x,'POST','Bearer teacher']),
    ['/api/v1/homework/native/assignments','GET','Bearer student'],['/api/v1/homework/native/submissions','POST','Bearer student'],
    ['/api/v1/teacher/homework/native/grades','POST','Bearer teacher']]);
  assert.deepEqual(observed[3][3],{...input,groupClassId:id});
  assert.deepEqual(observed[6][3],{requestId:id,assignmentId:id,scorePercent:0,feedback:null});
});

test('native homework transport rejects malformed receipts and inputs, without retrying a submission',async()=>{
  let calls=0,status=201,payload=['wrongId'];
  const options={origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async()=>{calls++;return Response.json(payload,{status});}};
  const teacher=new TasWriteClient(options),student=new TasStudentHomeworkClient(options);
  const input={requestId:id,taskId:id,membershipIds:[id],deadlineHours:24};
  await assert.rejects(teacher.assignHomework({...input,deadlineHours:60}),TypeError);
  await assert.rejects(teacher.assignHomework({...input,membershipIds:[]}),TypeError);
  await assert.rejects(teacher.gradeHomework({requestId:id,assignmentId:id,scorePercent:101}),TypeError);
  await assert.rejects(student.submitHomework({assignmentId:id,submissionId:id,answer:null}),TypeError);
  assert.equal(calls,0);
  await assert.rejects(teacher.assignHomework(input),TasContractError);
  payload={id,scorePercent:85};await assert.rejects(student.submitHomework({assignmentId:id,submissionId:id,answer:'4'}),TasContractError);
  status=409;await assert.rejects(student.submitHomework({assignmentId:id,submissionId:id,answer:'4'}),e=>e instanceof TasApiError&&e.status===409);
  assert.equal(calls,3);
});


test('ordinary cabinet edits keep exact wire routes and project nested pupil snapshots',async()=>{
  const date='2026-12-14T12:15:00Z';
  const pupil={membershipId:id,studentId:id,studentName:'Synthetic',programId:id,programCode:'MATH',programName:'Math',importExternalId:null,
    grade:'10',groupId:null,targetScore:null,targetGrade:null,initialScore:null,initialPrimaryScore:null,initialGrade:null,parentName:null,notes:null};
  const base={id,title:'Edited class',description:'Ordinary edit',isArchived:false,createdAt:date,durationMinutes:75,priceAmount:0,
    priceCurrency:'RUB',priceBasis:'lesson',allowLessonChat:false,allowPrivateMessages:false,revision:2,coverStyle:'lavender',invitationStatus:null,invitationExpiresAt:null};
  const individual={...base,kind:'individual',studentMembershipId:id,studentName:pupil.studentName,programId:id,programName:pupil.programName,invitationAcceptedAt:null};
  const group={...base,kind:'group',capacity:3,autoApproveInvites:false,members:[]};
  let response=pupil,status=200;
  const calls=[];
  const writer=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(u,i)=>{
    calls.push([u.pathname,i.method,JSON.parse(i.body)]);return Response.json(response,{status});
  }});
  const edit={studentName:'Synthetic',expectedStudentName:'Original',profile:{grade:'10',unexpected:'ignored'},expectedProfile:{grade:'9',notes:null}};
  assert.deepEqual(await writer.editStudent(id,edit),pupil);
  response=individual;
  const fields={expectedRevision:1,title:base.title,description:base.description,durationMinutes:75,priceAmount:0,priceCurrency:'RUB',priceBasis:'lesson',allowLessonChat:false,allowPrivateMessages:false};
  assert.deepEqual(await writer.editIndividualClass(id,fields),individual);
  response=group;
  const groupFields={...fields,capacity:3,autoApproveInvites:false};
  assert.deepEqual(await writer.editGroupClass(id,groupFields),group);
  assert.deepEqual(calls,[[`/api/v1/teacher/students/${id}/edit`,'POST',{...edit,profile:{grade:'10'}}],
    [`/api/v1/teacher/classes/${id}`,'PATCH',fields],[`/api/v1/teacher/groups/${id}`,'PATCH',groupFields]]);
  assert.equal(Object.hasOwn(calls[2][2],'memberIds'),false);
  await assert.rejects(writer.editGroupClass('invalid',groupFields),TasContractError);
  await assert.rejects(writer.editIndividualClass(id,{...fields,expectedRevision:0}),TypeError);
  await assert.rejects(writer.editStudent(id,{...edit,expectedProfile:null}),TypeError);
  await assert.rejects(writer.editGroupClass(id,{...groupFields,capacity:21}),TypeError);
  assert.equal(calls.length,3);
  status=409;
  await assert.rejects(writer.editGroupClass(id,groupFields),e=>e instanceof TasApiError&&e.status===409);
  assert.equal(calls.length,4,'a stale class save is not automatically repeated');
});


test('recurring schedule uses existing command routes and preserves the exact period snapshot',async()=>{
  const rule={id,classId:id,classKind:'individual',daysMask:1,startMinute:0,durationMinutes:60,timeZoneId:'Europe/Moscow',isActive:true,revision:1};
  const period={classId:id,classKind:'individual',from:'2027-01-04',to:'2027-01-04'};
  const candidate={ruleId:id,lessonAt:'2027-01-04T00:00:00+03:00',durationMinutes:60,timeZoneId:'Europe/Moscow',existingLessonIds:[id]};
  const fields={daysMask:1,startMinute:0,durationMinutes:60,timeZoneId:'Europe/Moscow',isActive:true};
  let response=rule,status=201;
  const calls=[];
  const writer=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,init)=>{
    calls.push([url.pathname,init.method,JSON.parse(init.body)]);return Response.json(response,{status});
  }});
  assert.deepEqual(await writer.createScheduleRule({requestId:id,classId:id,classKind:'individual',...fields}),rule);
  status=200;
  const edit={expectedRevision:1,...fields};
  assert.deepEqual(await writer.updateScheduleRule(id,edit),rule);
  response=[candidate];assert.deepEqual(await writer.previewSchedulePeriod(period),[candidate]);
  const batch={requestId:id,period,expectedCandidates:[candidate]};
  response={createdLessonIds:[],skippedCount:1};assert.deepEqual(await writer.saveSchedulePeriod(batch),response);
  response={...rule,isActive:false,revision:2};assert.deepEqual(await writer.disableScheduleRule(id,{expectedRevision:1}),response);
  const base='/api/v1/teacher/schedule-rules';
  assert.deepEqual(calls,[[base,'POST',{requestId:id,classId:id,classKind:'individual',...fields}],
    [`${base}/${id}`,'PATCH',edit],[base+'/period-preview','POST',period],[base+'/period-plan','POST',batch],
    [`${base}/${id}/disable`,'POST',{expectedRevision:1}]]);
  status=409;
  await assert.rejects(writer.saveSchedulePeriod(batch),e=>e instanceof TasApiError&&e.status===409);
  await assert.rejects(writer.previewSchedulePeriod({...period,from:'2027-02-31'}),TypeError);
  await assert.rejects(writer.createScheduleRule({requestId:id,classId:id,classKind:'individual',...fields,daysMask:0}),TypeError);
  await assert.rejects(writer.saveSchedulePeriod({...batch,expectedCandidates:[{...candidate,existingLessonIds:['invalid']}]}),TypeError);
  assert.equal(calls.length,6);
});


test('class curriculum writes keep the full order, explicit false and revision zero',async()=>{
  const secondId='00000000-0000-0000-0000-000000000002',date='2026-12-14T12:15:00Z';
  const topic={id,individualClassId:id,groupClassId:null,title:'Topic',plan:'One example',sortOrder:10,createdAt:date,completedAt:null,completionRevision:0};
  const topicSet={lessonId:id,revision:1,topicIds:[id]};
  const base='/api/v1/teacher/';
  let response=topic,status=201;
  const calls=[];
  const writer=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,init)=>{
    calls.push([url.pathname,init.method,JSON.parse(init.body)]);return Response.json(response,{status});
  }});
  const make={requestId:id,classId:id,classKind:'individual',title:topic.title,plan:topic.plan};
  assert.deepEqual(await writer.createClassTopic(make),topic);
  status=200;
  const move={topicId:id,direction:'up',expectedOrder:[secondId,id]};
  const mark={topicId:id,completed:false,expectedRevision:0};
  const link={lessonId:id,expectedRevision:0,topicIds:[id]};
  assert.deepEqual(await writer.moveClassTopic(move),topic);
  assert.deepEqual(await writer.setClassTopicCompletion(mark),topic);
  response=topicSet;assert.deepEqual(await writer.replaceLessonTopics(link),topicSet);
  assert.deepEqual(calls,[[base+'class-topics','POST',make],[base+'class-topics/move','POST',move],
    [base+'class-topics/completion','POST',mark],[base+'lesson-topics','POST',link]]);
  await assert.rejects(writer.moveClassTopic({...move,expectedOrder:[]}),TypeError);
  await assert.rejects(writer.setClassTopicCompletion({...mark,expectedRevision:-1}),TypeError);
  await assert.rejects(writer.replaceLessonTopics({...link,topicIds:['invalid']}),TypeError);
  status=409;
  await assert.rejects(writer.moveClassTopic(move),e=>e instanceof TasApiError&&e.status===409);
  assert.equal(calls.length,5);
});


test('library folders and existing material links use distinct exact JSON receipts',async()=>{
  const date='2026-12-14T12:15:00Z',url='https://example.invalid/fixture';
  const base='/api/v1/teacher/';
  const folder={id,revision:1},move={materialId:id,revision:2};
  const common={id,materialId:id,title:'Existing material',url,createdAt:date,fileId:null,fileName:null,sizeBytes:null,contentType:null};
  const classLink={...common,individualClassId:id,groupClassId:null},lessonLink={...common,lessonId:id},topicLink={...common,topicId:id};
  let response=folder,status=200;
  const calls=[];
  const writer=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(u,i)=>{
    calls.push([u.pathname,i.method,JSON.parse(i.body)]);return Response.json(response,{status});
  }});
  const make={requestId:id,title:'Folder'},rename={...make,title:'Renamed',expectedRevision:1};
  assert.deepEqual(await writer.createLibraryFolder(make),folder);
  response={...folder,revision:2};assert.deepEqual(await writer.renameLibraryFolder(id,rename),response);
  response=move;
  const placement={requestId:id,expectedRevision:1,folderId:null};
  assert.deepEqual(await writer.moveLibraryMaterial(id,placement),move);
  const fromLibrary={requestId:id,classId:id,classKind:'individual',materialId:id};
  const attachLesson={requestId:id,lessonId:id,materialId:id};
  const attachTopic={requestId:id,topicId:id,materialId:id};
  status=201;response=classLink;assert.deepEqual(await writer.attachExistingClassMaterial({...fromLibrary,url:'https://example.invalid/not-a-create',title:'ignored'}),classLink);
  response=lessonLink;assert.deepEqual(await writer.attachLessonMaterial(attachLesson),lessonLink);
  status=200;response=topicLink;assert.deepEqual(await writer.attachTopicMaterial(attachTopic),topicLink);
  assert.deepEqual(calls,[[base+'library-folders','POST',make],[base+`library-folders/${id}/rename`,'POST',rename],
    [base+`materials/${id}/move`,'POST',placement],[base+'class-materials','POST',fromLibrary],
    [base+'lesson-materials','POST',attachLesson],[base+'topic-materials','POST',attachTopic]]);
  await assert.rejects(writer.moveLibraryMaterial(id,{requestId:id,expectedRevision:1}),TypeError);
  await assert.rejects(writer.attachExistingClassMaterial({...fromLibrary,materialId:null}),TypeError);
  status=409;await assert.rejects(writer.attachTopicMaterial(attachTopic),e=>e instanceof TasApiError&&e.status===409);
  assert.equal(calls.length,7);
});


test('pupil report draft saves only the request fields and preserves the exact source timestamp',async()=>{
  const generatedAt='2026-12-14T12:15:00.1234567+00:00';
  const snapshot={generatedAt,membershipId:id,studentName:'Synthetic pupil',programName:'Math',
    data:{lessons:[],assignments:[],nativeAssignments:[],tests:[],liveTests:[],mocks:[]}};
  const draft={title:'Draft title',body:'Saved draft body\nNext line',revision:1,updatedAt:generatedAt,snapshot};
  const requestId='00000000-0000-0000-0000-000000000002',input={requestId,expectedRevision:0,generatedAt,title:draft.title,body:draft.body};
  const calls=[];
  let response=draft,status=201;
  const writer=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,init)=>{
    calls.push([url.pathname,init.method,init.headers.Authorization,JSON.parse(init.body)]);return Response.json(response,{status});
  }});
  assert.deepEqual(await writer.savePupilFeedbackDraft(id,{...input,snapshot,deliver:true}),draft);
  status=200;
  assert.deepEqual(await writer.savePupilFeedbackDraft(id,input),draft);
  const expected=[`/api/v1/teacher/students/${id}/feedback`,'POST','Bearer synthetic',input];
  assert.deepEqual(calls,[expected,expected]);
  await assert.rejects(writer.savePupilFeedbackDraft('../feedback',input),TasContractError);
  await assert.rejects(writer.savePupilFeedbackDraft(id,{...input,expectedRevision:-1}),TypeError);
  await assert.rejects(writer.savePupilFeedbackDraft(id,{...input,body:null}),TypeError);
  await assert.rejects(writer.savePupilFeedbackDraft(id,{...input,generatedAt:'2026-12-14'}),TypeError);
  assert.equal(calls.length,2);
  response={...draft,snapshot:{...snapshot,data:{...snapshot.data,tests:null}}};
  await assert.rejects(writer.savePupilFeedbackDraft(id,input),TasContractError);
  status=409;
  await assert.rejects(writer.savePupilFeedbackDraft(id,input),e=>e instanceof TasApiError&&e.status===409);
  assert.equal(calls.length,4,'a conflicting draft is not automatically repeated');
});


test('linking an existing homework template to a topic posts only the three IDs',async()=>{
  const taskId='00000000-0000-0000-0000-000000000002',topicId='00000000-0000-0000-0000-000000000003';
  const link={id,topicId,taskId,programId:id,title:'Existing title',prompt:'Existing prompt',createdAt:'2026-12-14T12:15:00Z'};
  const input={requestId:id,topicId,taskId};
  const calls=[];
  let response=link,status=201;
  const writer=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,init)=>{
    calls.push([url.pathname,init.method,JSON.parse(init.body)]);return Response.json(response,{status});
  }});
  assert.deepEqual(await writer.attachHomeworkTemplateToTopic({...input,deadlineHours:24,membershipIds:[id],title:'ignored'}),link);
  status=200;
  assert.deepEqual(await writer.attachHomeworkTemplateToTopic(input),link);
  const expected=['/api/v1/teacher/topic-tasks','POST',input];
  assert.deepEqual(calls,[expected,expected]);
  await assert.rejects(writer.attachHomeworkTemplateToTopic({...input,taskId:'invalid'}),TypeError);
  assert.equal(calls.length,2);
  response={...link,prompt:null};
  await assert.rejects(writer.attachHomeworkTemplateToTopic(input),TasContractError);
  status=409;
  await assert.rejects(writer.attachHomeworkTemplateToTopic(input),e=>e instanceof TasApiError&&e.status===409);
  assert.equal(calls.length,4,'a conflicting topic link is not automatically repeated');
});

test('tuition invoice creation validates the receipt and never posts undeclared payment fields',async()=>{
  const input={requestId:id,membershipId:id,description:'Fixture fee',amount:1250.75,dueOn:null};
  const receipt={id,membershipId:id,studentName:'Fixture pupil',description:input.description,
    amount:input.amount,paid:0,dueOn:null,createdAt:'2026-12-21T00:00:00Z',cancelledAt:null};
  const calls=[];
  let response=receipt,status=201;
  const options={origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,init)=>{
    calls.push([url.pathname,init.method,JSON.parse(init.body)]);return Response.json(response,{status});
  }};
  const writer=new TasWriteClient(options);
  assert.equal(new TasReadClient(options).createTuitionInvoice,undefined);
  assert.deepEqual(await writer.createTuitionInvoice({...input,paid:input.amount,recordPayment:true}),receipt);
  status=200;
  assert.deepEqual(await writer.createTuitionInvoice(input),receipt);
  const post=['/api/v1/teacher/tuition-invoices','POST',input];
  assert.deepEqual(calls,[post,post]);
  await assert.rejects(writer.createTuitionInvoice({...input,membershipId:'invalid'}),TypeError);
  await assert.rejects(writer.createTuitionInvoice({...input,dueOn:'2028-02-30'}),TypeError);
  await assert.rejects(writer.createTuitionInvoice({...input,amount:0}),TypeError);
  assert.equal(calls.length,2);
  response={...receipt,paid:'0'};
  await assert.rejects(writer.createTuitionInvoice(input),TasContractError);
  status=409;
  await assert.rejects(writer.createTuitionInvoice(input),e=>e instanceof TasApiError&&e.status===409);
  assert.equal(calls.length,4,'a conflicting invoice is not automatically repeated');
});

test('native homework attachment-only submit is explicit and bounded, old invalid text stays rejected',async()=>{
  const calls=[];
  const student=new TasStudentHomeworkClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(u,i)=>{
    calls.push(JSON.parse(i.body));return Response.json({id,submittedAt:'2026-12-24T00:00:00Z'},{status:201});
  }});
  await assert.rejects(student.submitHomework({assignmentId:id,submissionId:id,answer:null}),TypeError);
  await assert.rejects(student.submitHomework({assignmentId:id,submissionId:id,answer:null,attachmentIds:[id,id]}),TypeError);
  await assert.rejects(student.submitHomework({assignmentId:id,submissionId:id,answer:' '.repeat(3),attachmentIds:[]}),TypeError);
  await assert.rejects(student.submitHomework({assignmentId:id,submissionId:id,answer:'x'.repeat(10001),attachmentIds:[id]}),TypeError);
  assert.equal(calls.length,0);
  await student.submitHomework({assignmentId:id,submissionId:id,answer:null,attachmentIds:[id]});
  assert.deepEqual(calls[0],{submissionId:id,assignmentId:id,answer:null,attachmentIds:[id]});
});

test('bounded schedule apply projects only the declared fields and rejects malformed dates and response', async()=>{
 const rule={id,classId:id,classKind:'individual',daysMask:1,startMinute:540,durationMinutes:60,timeZoneId:'America/New_York',isActive:true,revision:1,startsOn:'2030-03-04',endsOn:'2030-03-18'};
 const input={requestId:id,classId:id,classKind:'individual',changes:[{repeatWeekly:true,daysMask:1,startMinute:540,durationMinutes:60,timeZoneId:rule.timeZoneId,startsOn:rule.startsOn,endsOn:rule.endsOn,ignored:'never send'}]};
 let status=200,response={rules:[rule],createdLessonIds:[id],skippedCount:0}; const calls=[];
 const writer=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,init)=>{calls.push([url.pathname,init.method,JSON.parse(init.body)]);return Response.json(response,{status});}});
 assert.deepEqual(await writer.applySchedule(input),response);
 assert.deepEqual(calls,[[ '/api/v1/teacher/schedule-rules/apply','POST',{...input,changes:[{repeatWeekly:true,daysMask:1,startMinute:540,durationMinutes:60,timeZoneId:rule.timeZoneId,startsOn:rule.startsOn,endsOn:rule.endsOn}]}]]);
 await assert.rejects(writer.applySchedule({...input,changes:[{...input.changes[0],endsOn:'2030-02-31'}]}),TypeError);
 status=409;await assert.rejects(writer.applySchedule(input),e=>e instanceof TasApiError&&e.status===409);
 status=200;response={rules:[{...rule,endsOn:'bad'}],createdLessonIds:[],skippedCount:1};await assert.rejects(writer.applySchedule(input),TasContractError);
 assert.equal(calls.length,3,'no request for malformed date and no automatic retry');
});

test('additive structured native homework contract preserves pins, policy and explicit deadline', async()=>{
  const createdAt='2026-01-01T10:00:00Z';
  const pin={taskId:id,revision:1,maxPoints:2};
  const policy={timerMinutes:45,allowLate:false,allowResubmission:true,reveal:'afterDeadline'};
  const task={id,programId:id,title:'Structured synthetic',prompt:'Practice',createdAt,structured:true,items:[pin],policy};
  const observed=[];let response=task;
  const client=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,request)=>{
    observed.push(JSON.parse(request.body));return Response.json(response,{status:201});
  }});
  const input={requestId:id,programId:id,title:task.title,prompt:task.prompt,items:[{...pin,answer:'private-not-sent'}],policy};
  assert.deepEqual(await client.createHomeworkTask(input),task);
  assert.deepEqual(observed[0],{...input,items:[pin]});
  response=[id];
  const assign={requestId:id,taskId:id,membershipIds:[id],deadlineHours:24,
    deadlineAt:'2026-01-03T10:00:00Z',variantMode:'equivalent'};
  assert.deepEqual(await client.assignHomework(assign),[id]);
  assert.deepEqual(observed[1],assign);
  await assert.rejects(client.createHomeworkTask({...input,policy:{...policy,reveal:'invalid'}}),TypeError);
  await assert.rejects(client.createHomeworkTask({...input,items:[{...pin,maxPoints:11}]}),TypeError);
  assert.equal(observed.length,2);
});

test('saved structured template version contract projects predecessor and current/edit rights', async()=>{
  const prior='11111111-2222-3333-4444-555555555555';
  const pin={taskId:id,revision:1,maxPoints:2},policy={allowLate:true,allowResubmission:false,reveal:'afterGrading'};
  const task={id,programId:id,title:'Revised set',prompt:'Practice',createdAt:'2026-01-01T10:00:00Z',
    structured:true,items:[pin],policy,supersedesTaskId:prior,isCurrent:true,canEdit:true};
  let receipt=task,calls=[];
  const client=new TasWriteClient({origin:'https://test.invalid',getToken:()=> 'synthetic',fetch:async(url,request)=>{
    calls.push(JSON.parse(request.body));return Response.json(receipt,{status:201});
  }});
  const input={requestId:id,programId:id,title:task.title,prompt:task.prompt,items:[pin],policy,supersedesTaskId:prior};
  assert.deepEqual(await client.createHomeworkTask(input),task);
  assert.deepEqual(calls[0],input);
  await assert.rejects(client.createHomeworkTask({...input,supersedesTaskId:'wrong'}),TypeError);
  const {supersedesTaskId,...copy}=input;
  receipt={...task,supersedesTaskId:null};
  await client.createHomeworkTask(copy);
  assert.ok(!Object.hasOwn(calls[1],'supersedesTaskId'));
  receipt={...task,isCurrent:'true'};
  await assert.rejects(client.createHomeworkTask(input),TasContractError);
});
