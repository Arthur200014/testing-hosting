import { calendarReadBounds, boundedCalendarRows } from './teacher-calendar.mjs';
export const teacherPaths = {
  profile: 'profile', profileSettings: 'profile/settings', workspaceAccess: 'workspace-access', invoices: 'tuition-invoices', classPrices: 'finance/class-prices',
  personalBoards: 'board-prototype/boards?personal=true', classes: 'classes', groups: 'groups', scheduleRules: 'schedule-rules', programs: 'programs', students: 'students', lessons: 'lessons',
  catalog: 'homework/catalog', assignments: 'homework/assignments',
  submissions: 'homework/submissions', subscriptions: 'subscriptions',
  nativeTasks: 'homework/native/tasks', nativeAssignments: 'homework/native/assignments',
  recordings: 'recordings', libraryFolders: 'library-folders', materials: 'materials', classMaterialLinks: 'class-materials', lessonMaterialLinks: 'lesson-materials',
  lessonTopicSets: 'lesson-topics', classTopics: 'class-topics', topicMaterialLinks: 'topic-materials', topicTaskLinks: 'topic-tasks',
  tests: 'tests/history', liveTests: 'tests/attempts', practiceResults: 'interactive-lessons/practice-results',
  mocks: 'mocks/results', mockSessions: 'mocks/sessions'
};

// Cache each group independently; never fall back to the truncated workspace feed.
export function groupHomeworkKey(id) { return 'groupHomework:' + id; }
export function contextHomeworkKey(item, lesson = null) {
  if (item.persistent === false && !lesson) return 'nativeAssignments';
  return lesson ? 'lessonHomework:' + lesson.id : item.kind === 'group' ? groupHomeworkKey(item.id) : 'classHomework:' + item.id;
}
export function teacherResourcePath(key) {
  if (Object.hasOwn(teacherPaths, key)) return teacherPaths[key];
  if(key==='homeStudents')return 'students?summary=dashboard';
  if(key==='homeSubscriptionSummary')return 'subscriptions?summary=dashboard';
  const debtDay=/^homeDebts:(\d{4}-\d{2}-\d{2})$/.exec(key);
  if(debtDay)return 'tuition-invoices?'+new URLSearchParams({summary:'dashboard',day:debtDay[1]});
  if(key.startsWith('calendarLessons:')) {
    const {from,to}=calendarReadBounds(key);
    return 'lessons?'+new URLSearchParams({from:new Date(from).toISOString(),to:new Date(to).toISOString()});
  }
  const catalog=/^libraryCatalog:([^:]*):(all|file|material|mixed):([^:]*)$/.exec(key);
  if(catalog){const mixed=catalog[2]==='mixed';const query=new URLSearchParams({pageSize:'8',catalog:'true',folder:catalog[1],kind:mixed?'all':catalog[2]});if(mixed)query.set('mixed','true');if(catalog[3])query.set('cursor',catalog[3]);return 'materials?'+query;}
  const payment = /^invoicePayments:([0-9a-f-]{36})$/i.exec(key);
  if (payment) return 'tuition-invoices/' + payment[1] + '/payments';
  const feedback=/^pupilFeedback:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(key);
  if(feedback) return 'students/'+feedback[1]+'/feedback';
  const pupil = /^studentHomework:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(tasks|results):(\d{1,8})(?::(all|\d{4}-\d{2}):(all|(?:group|individual)~[0-9a-f-]{36}))?$/i.exec(key);
  if(pupil) {
    let path='students/' + pupil[1] + '/homework?page=' + pupil[3] + '&results=' + (pupil[2] === 'results');
    if(pupil[4] && pupil[4]!=='all') path+='&month='+pupil[4];
    if(pupil[5] && pupil[5]!=='all') {const [kind,id]=pupil[5].split('~');path+='&classKind='+kind+'&classId='+id;}
    return path;
  }
  const history=/^studentHistory:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(imported|tests|liveTests|mocks|mockTasks|mockSessions):(tasks|results):(\d{1,8}):(all|\d{4}-\d{2}):([^:]*):(all|\d{4}-\d{2}-\d{2})$/.exec(key);
  if(history) {
    const query=new URLSearchParams({source:history[2],page:history[4],results:String(history[3]==='results')});
    if(history[5]!=='all') query.set('month',history[5]);
    if(history[6]) query.set('mockId',decodeURIComponent(history[6]));
    if(history[7]!=='all') query.set('mockDate',history[7]);
    return 'students/'+history[1]+'/history?'+query;
  }
  const match = /^(groupHomework|classHomework|lessonHomework):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(key);
  if (match) return ({groupHomework:'groups',classHomework:'classes',lessonHomework:'lessons'})[match[1]] + '/' + match[2] + '/homework';
  throw new Error('Unknown teacher resource: ' + key);
}

export const teacherNeeds = {
  home: ['students','lessons','invoices'],
  profile: ['profile'], workspaceAccess: ['profile','workspaceAccess'],
  invoices: ['students','invoices'],
  boards: ['personalBoards'],
  overview: ['classes', 'groups', 'students', 'lessons', 'scheduleRules'],
  students: ['students', 'programs','classes','groups','lessons','invoices','subscriptions'],
  lessons: ['classes', 'groups', 'scheduleRules', 'students', 'programs', 'lessons', 'catalog'],
  homework: ['students', 'programs', 'groups', 'catalog', 'assignments', 'submissions', 'nativeTasks', 'nativeAssignments'],
  library: ['recordings','libraryFolders','programs','students','classes','groups','lessons','nativeTasks','materials','classMaterialLinks','lessonMaterialLinks','classTopics','topicMaterialLinks','topicTaskLinks'],
  subscriptions: ['students', 'subscriptions'],
  results: ['students', 'tests', 'liveTests', 'mocks', 'mockSessions', 'practiceResults'],
  report: ['students', 'lessons', 'groups', 'invoices', 'assignments', 'nativeAssignments', 'tests', 'liveTests', 'mocks']
};

export const teacherMutationKeys = {
  classForm: ['classes'], classEditForm: ['classes'],
  groupForm: ['groups'], groupEditForm: ['groups'], classScheduleRuleForm: ['scheduleRules'],
  studentForm: ['students'], studentEditForm: ['students','classes','groups'],
  lessonForm: ['lessons', 'assignments'], lessonCorrectionForm: ['lessons'], lessonPlannerForm: ['lessons','lessonTopicSets'],
  nativeTaskForm: ['nativeTasks'], nativeAssignForm: ['nativeAssignments'],
  groupNativeTaskForm: ['nativeTasks'], lessonNativeTaskForm: ['nativeTasks'], lessonNativeAssignForm: ['nativeAssignments'],
  classNativeTaskForm: ['nativeTasks'], classNativeAssignForm: ['nativeAssignments'], groupNativeAssignForm: ['nativeAssignments'],
  classMaterialLinkForm: ['materials','classMaterialLinks'], classMaterialAttachForm: ['classMaterialLinks'],
  lessonMaterialAttachForm: ['lessonMaterialLinks'],
  lessonTopicSetForm: ['lessonTopicSets'], topicLessonAttachForm: ['lessonTopicSets'],
  classTopicForm: ['classTopics'], topicMaterialAttachForm: ['topicMaterialLinks'], topicTaskAttachForm: ['topicTaskLinks'],
  catalogForm: ['catalog'], homeworkForm: ['assignments'],
  teacherProfileForm: ['profile'], teacherRemindersForm: ['profileSettings'], teacherPaymentDetailsForm: ['profileSettings'],
  teacherInviteForm: ['workspaceAccess'],
  invoiceForm: ['invoices'], invoiceCancelForm: ['invoices'],
  subscriptionForm: ['subscriptions']
};

// This full reset is required on logout, login or a different workspace.
export function invalidateTeacherData(state) {
  state.fileUpload = null;
  state.library = {query:'',kind:'all',programId:'',sort:'newest',selected:'',manageOpen:false,folderId:'',folderEditor:'',section:'materials',recordingEditor:'',recordingQuery:'',recordingClass:''};
  state.generation++;
  state.queryReads?.clear();
  state.data = {};
  state.loadedAt = {};
  state.loadErrors = {};
  state.inflight = {};
  state.keyVersions = {};
}

// After a confirmed write, refetch only resources modified by that write.
// Per-key versions also reject older in-flight responses from before the write.
export function invalidateTeacherKeys(state, keys) {
  const targets=new Set(keys);
  if(keys.some(key=>['subscriptions','lessons','students','classes','groups'].includes(key)))targets.add('homeSubscriptionSummary');
  if(keys.some(key=>['students','classes','groups'].includes(key)))targets.add('homeStudents');
  if(keys.some(key=>['invoices','students'].includes(key)))
    for(const key of [...Object.keys(state.data),...Object.keys(state.inflight),...Object.keys(state.loadErrors||{})])
      if(key.startsWith('homeDebts:'))targets.add(key);
  if(keys.some(key=>['lessons','students','classes','groups'].includes(key)))
    for(const key of [...Object.keys(state.data),...Object.keys(state.inflight)])
      if(key.startsWith('calendarLessons:')) targets.add(key);
  if(keys.some(key=>['materials','nativeTasks','libraryFolders','classMaterialLinks','lessonMaterialLinks','topicMaterialLinks','topicTaskLinks','classes','groups','students','lessons'].includes(key))) {
    for(const key of [...Object.keys(state.data),...Object.keys(state.inflight),...Object.keys(state.loadErrors||{})])
      if(key.startsWith('libraryCatalog:')) targets.add(key);
    if(state.library){state.library.catalogIndex=0;state.library.catalogCursors=[''];}
  }
  for (const key of targets) {
    teacherResourcePath(key);
    state.keyVersions ||= {};
    state.keyVersions[key] = (state.keyVersions[key] || 0) + 1;
    state.queryReads?.remove(state.generation,key);
    delete state.data[key];
    delete state.loadedAt[key];
    delete state.loadErrors?.[key];
    delete state.inflight[key];
  }
}

export function loadTeacherKey(state, key, request, onUpdate, force = false, now = Date.now) {
  if (state.inflight[key]) return state.inflight[key];
  const generation = state.generation;
  const keyVersion = state.keyVersions?.[key] || 0;
  const current=()=>generation===state.generation&&keyVersion===(state.keyVersions?.[key]||0);
  // One read path: pilot uses QueryClient freshness, legacy keys retain the existing cache.
  // state.data/loadedAt remain the view projection, not an independent freshness decision for pilot keys.
  const query=!state.restrictedPilot&&state.queryReads?.supports(key)?state.queryReads:null;
  if (!force && (query?query.fresh(generation,key,keyVersion,state.data[key]):state.loadedAt[key] != null && now() - state.loadedAt[key] < 30000))
    return Promise.resolve();
  // Keep the previous successful value visible while a stale/forced read refreshes.
  // Session changes and successful mutations still clear all cached data via
  // invalidateTeacherData, preventing cross-session or post-write stale data.
  state.loadErrors ||= {};
  delete state.loadErrors[key];
  const mixed=key.startsWith('libraryCatalog::mixed:');
  const read = () => Promise.resolve().then(() => {
    if(query&&!current())throw new Error('Discarded teacher read');
    return request(teacherResourcePath(key));
  }).then(async value => {
    // Older servers can return a complete array or a material-only page.
    // Neither is a mixed page. Fetch the complete legacy sources, never
    // show an incomplete material-only page as the full mixed catalog.
    if(mixed&&value?.mixedVersion!==1) {
      if(generation!==state.generation||keyVersion!==(state.keyVersions?.[key]||0))return;
      const [materials,tasks]=await Promise.all([Array.isArray(value)?Promise.resolve(value):request('materials'),request('homework/native/tasks')]);
      if(!Array.isArray(materials)||!Array.isArray(tasks))throw new Error('Несовместимый ответ библиотеки');
      value={legacyMixed:true,materials,tasks};
    }
    if (generation !== state.generation || keyVersion !== (state.keyVersions?.[key] || 0)) return;
    if(key.startsWith('libraryCatalog:')&&!Array.isArray(value)&&!value?.legacyMixed&&
      (!value||!Array.isArray(value.items)||!Array.isArray(value.totals)||
       !(value.nextCursor===null||typeof value.nextCursor==='string')||
       value.items.length>8||value.totals.some(t=>!Number.isInteger(t.count)||t.count<0||!Number.isFinite(t.usedBytes)||t.usedBytes<0)))
      throw new Error('Несовместимый ответ библиотеки');
    if(mixed&&!value?.legacyMixed&&(!Array.isArray(value.tasks)||!Array.isArray(value.order)||
      !Number.isInteger(value.taskCount)||value.taskCount<0||value.items.length+value.tasks.length>8||
      value.order.length!==value.items.length+value.tasks.length||
      new Set(value.order).size!==value.order.length||
      !value.order.every(k=>[...value.items.map(m=>'material:'+m.id),...value.tasks.map(t=>'task:'+t.id)].includes(k))))
      throw new Error('Несовместимый ответ смешанной библиотеки');
    if(key==='homeStudents'){
      if(!Array.isArray(value)||value.some(x=>typeof x.membershipId!=='string'||typeof x.studentName!=='string'))
        throw new Error('Несовместимый список учеников');
      value=value.map(({membershipId,studentName})=>({membershipId,studentName}));
    }
    if(key.startsWith('homeDebts:')){
      const day=key.slice('homeDebts:'.length);
      if(Array.isArray(value))value=summarizeHomeDebts(value,day);
      if(!value||value.day!==day||!Number.isSafeInteger(value.total)||value.total<0||
        !Array.isArray(value.items)||value.items.length!==Math.min(value.total,3)||
        value.items.some(x=>typeof x.membershipId!=='string'||typeof x.name!=='string'||!Number.isFinite(x.amount)||x.amount<=0))
        throw new Error('Несовместимая финансовая сводка');
    }
    return key.startsWith('calendarLessons:') ? boundedCalendarRows(key,value) : value;
  });
  const result = query ? query.read(generation,key,keyVersion,read,force) : read();
  const promise = result.then(value=>{
    if(!current())return;
    state.data[key] = value;
    state.loadedAt[key] = query ? query.updatedAt(generation,key,keyVersion) : now();
    onUpdate(key);
  }).catch(error => {
    // Removed queries can reject immediately on cancellation; old views must not surface those errors.
    if(query&&!current())return;
    if (current()) {
      if (state.restrictedPilot && [403,404].includes(error.status)) {
        delete state.data[key];
        delete state.loadedAt[key];
      }
      state.loadErrors[key] = error;
      onUpdate(key);
    }
    throw error;
  }).finally(() => { if (state.inflight[key] === promise) delete state.inflight[key]; });
  state.inflight[key] = promise;
  return promise;
}

// Keep only the active range keys, including in-flight reads. Version fencing
// prevents a late response from restoring a discarded range after navigation.
export function pruneCalendarReads(state,keep) {
  const old=[...new Set([...Object.keys(state.data),...Object.keys(state.inflight),...Object.keys(state.loadErrors||{})])]
    .filter(key=>key.startsWith('calendarLessons:')&&!keep.includes(key));
  invalidateTeacherKeys(state,old);
}

export function pruneLibraryCatalog(state,keep) {
  const keys=[...new Set([...Object.keys(state.data),...Object.keys(state.inflight),...Object.keys(state.loadErrors||{})])]
    .filter(k=>k.startsWith('libraryCatalog:')&&k!==keep);
  invalidateTeacherKeys(state,keys);
}

// Normalize old API arrays into a small dashboard-only cache. The full
// directory and ledger remain independent; never use summaries for editing.
export const homeDebtKey=day=>'homeDebts:'+day;
export function summarizeHomeDebts(invoices,day) {
  const debtMap=new Map();
  for(const i of invoices){
    if(i.cancelledAt||!i.dueOn||i.dueOn>=day||!(Number(i.amount)>Number(i.paid)))continue;
    const old=debtMap.get(i.membershipId)||{membershipId:i.membershipId,name:i.studentName||'',amount:0};
    old.amount+=(Math.round(i.amount*100)-Math.round(i.paid*100))/100;
    debtMap.set(i.membershipId,old);
  }
  return {day,total:debtMap.size,items:[...debtMap.values()].slice(0,3)};
}
export function pruneHomeDebts(state,keep) {
  const keys=[...new Set([...Object.keys(state.data),...Object.keys(state.inflight),...Object.keys(state.loadErrors||{})])]
    .filter(k=>k.startsWith('homeDebts:')&&k!==keep);
  invalidateTeacherKeys(state,keys);
}
