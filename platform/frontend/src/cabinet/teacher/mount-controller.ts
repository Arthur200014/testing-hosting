import {practiceAssetPath,practiceAssetAccept,practiceStimulusConflict,readPracticeMediaResponse,type AssetRef} from '../shared/practice/practice-transport';
import {personalBoardPath,validBoardId} from './boards/boards-model';
import {readReportExportResponse} from './report/report-export';
import {readPracticeAuditResponse} from './practice-audit-export';
import type {TypedProofTask,TypedProofReader} from '../shared/practice/practice-typed-proof-export';
import {createReminderApi} from './reminders/reminders-api';
import type {HomeworkAttachmentReader} from '../shared/homework/attachments';
import {readStudioMediaResponse,validStudioMediaId,validStudioMediaBlock} from '../shared/studio/media-binary';
import type {StudioMediaType} from '../shared/studio/document';
import {createRouteHistory,views,canonicalClassTab,type Address,type LibrarySection} from './route-location';
import {resolveTeacherContext,type TeacherContext} from './teacher-context';
import {createTeacherHomeReader} from './home-data';
import type {TeacherHomeAction,TeacherHomeReader} from './home-data';
import {calendarDefaultPlanSeed,type CalendarModel,type CalendarPlanSeed,type PlanCommand} from './calendar-data';
import type {CalendarAction} from './calendar-route';
import type {PeriodAction} from './calendar-period-route';
import type {LibraryAction,LibraryData,Write as LibraryWrite,UploadDraft,Filters as LibraryFilters,RecordingContext} from './library';
import {entries as libraryEntries,targets as libraryTargets} from './library/library-data';
import type {StudentAction,StudentData,StudentWrite,Card} from './students';
import type {FinanceAction,FinanceData,FinanceState,FinanceWrite} from './finance';
import type {ReportData} from './report';
import {TasReadClient,TasWriteClient} from '../../../../contracts/teacher-read.generated';
import type {TeacherStudentView,TeacherLessonView,TeacherClassView,TeacherGroupClassView,TeacherScheduleRuleView,NativeTaskView,NativeAssignmentView,ProfileRow,Invoice} from '../../../../contracts/teacher-read.generated';
// @ts-expect-error Original singleton browser session, HttpOnly cookie and in-memory access token.
import {createBrowserSession} from '../../../../browser-session.mjs';
// @ts-expect-error Existing authoritative cache and relative API paths.
import {teacherNeeds,loadTeacherKey,invalidateTeacherData,invalidateTeacherKeys,pruneCalendarReads,pruneLibraryCatalog,pruneHomeDebts} from '../../../../teacher-data.mjs';
// @ts-expect-error Existing bounded Moscow calendar read projections.
import {calendarDay,calendarReadKeys,calendarReadRows,calendarMonthReadKey,homeLessonReadKey,shiftCalendarDay} from '../../../../teacher-calendar.mjs';
// @ts-expect-error Existing cursor and recording context projection.
import {newLibraryState,libraryCatalogKey,libraryCatalogData,resetLibraryCatalog,advanceLibraryCatalog} from '../../../../teacher-library.mjs';
// @ts-expect-error Existing recording context resolver is exported by lesson-recordings, not HTML.
import {beginLessonRecordings,leaveLessonRecordings} from '../../../../lesson-recordings.mjs';
// @ts-expect-error Existing finance state.
import {newFinanceState} from '../../../../teacher-finance.mjs';
// @ts-expect-error Existing scoped learner card/read keys and origin resolver.
import {beginStudentCard,studentHomeworkKey} from '../../../../student-card.mjs';
// @ts-expect-error Existing history allowlist.
import {pupilAllowedSources} from '../../../../pupil-history.mjs';
// @ts-expect-error Existing mutation idempotency.
import {performTeacherMutation} from '../../../../teacher-mutation.mjs';
// @ts-expect-error Existing protected file read/write, never expose bearer to route.
import {uploadProtectedFile,fetchProtectedFile} from '../../../../material-file.mjs';
// @ts-expect-error Existing board API routing.
import {boardApiPath} from '../../../../lesson-board-ui.mjs';

export type TeacherRoute='home'|'overview'|'students'|'lessons'|'homework'|'library'|'results'|'report'|'invoices'|'subscriptions'|'profile'|'workspaceAccess'|'boards'|'formula17'|'studio'|'practice';
type Icon='home'|'students'|'classes'|'calendar'|'boards'|'homework'|'library'|'results'|'report'|'invoices'|'learningPath';
export type TeacherNavItem={id:string;label:string;icon:Icon;disabled?:boolean;unavailable?:string;href?:string;reenter?:boolean};
type Session={teacherId:string;workspaceId:string;workspaceRole:string;workspace:string;accessToken:string;expiresAt:string;restrictedPilot?:boolean;[key:string]:unknown};
type Access={teacherId?:string;workspaceId?:string;workspaceRole?:string;restrictedPilot?:boolean;financeRead?:boolean;financeWrite?:boolean};
type BrowserSession={enabled:boolean;accept(session:Session):void;stop():void;restore():Promise<Session|null>;fresh():Promise<void>;watch(renew:(s:Session)=>void,end:()=>void,unavailable:()=>void):void};
type Cache={generation:number;data:Record<string,unknown>;loadedAt:Record<string,number>;inflight:Record<string,Promise<void>>;keyVersions:Record<string,number>;loadErrors:Record<string,unknown>;restrictedPilot:boolean;pending:Record<string,unknown>;library?:unknown};
type StateRead='loading'|'ready'|'error';
type LibraryState=LibraryFilters&{section:LibrarySection;recordingContext?:RecordingContext|null;recordingReturnState?:unknown;catalogIndex?:number;catalogCursors?:string[];[key:string]:unknown};
type ClassTarget={classId:string;classKind:'individual'|'group';lessonId?:string;isArchived?:boolean;legacy?:boolean;tab?:string};
type WorkCard=Card&{historyReturn?:Partial<Card>|null};
type LedgerContext={membership?:string;status?:string;classId?:string;classKind?:'individual'|'group';lessonId?:string};
export type TeacherScope={teacherId:string;workspaceId:string;role:string;restricted:boolean;financeRead:boolean;financeWrite:boolean};
export type TeacherAccount={accountId:string;role:'teacher';displayName?:string;roleLabel:string};
export type TeacherSnapshot={
 phase:'restoring'|'sign-in'|'ready'|'error';account:TeacherAccount|null;routeId:TeacherRoute;title:string;navigation:readonly TeacherNavItem[];
 scope:TeacherScope|null;today:string;status:StateRead;notice:string;data:Readonly<Record<string,unknown>>;
 homeReader:TeacherHomeReader|null;
 calendar:{day:string;mode:'day'|'week'|'month';miniDay:string;miniStatus:StateRead;seed:CalendarPlanSeed|null;model:CalendarModel;homePlan:{seed:CalendarPlanSeed;model:CalendarModel}|null;homePlanSaved:boolean};
 library:{data:LibraryData;filters:LibraryFilters;page:number;section:LibraryState['section'];recordingContext:RecordingContext|null;uploadRequested:boolean};
 student:{card:Card|null;workStatus:StateRead;feedbackStatus:StateRead};
 finance:{state:FinanceState;paymentsLoading:boolean;paymentsError:boolean;initialInvoiceId?:string;createInvoice?:boolean;initialLedger?:LedgerContext};
 selectedReportStudent:string;reportMode:'analytics'|'pupil';
 feature:FeatureSelection|null;
 context?:TeacherContext|null;
};
export type FeatureSelection={kind:'class';target:ClassTarget;membershipId?:string}|{kind:'class-choice';classKeys:string[]}|{kind:'lesson';lessonId:string;target:ClassTarget|null;homeworkTemplate?:{id:string;key:string};initialSection?:'homework'}|{kind:'homework';action:'queue'|'create'|'detail'|'create-template';key?:string;memberId?:string;structured?:boolean;readonly?:boolean;recipientKind?:'student'|'individual'|'group';recipientId?:string;templateId?:string}|{kind:'create-class-for-student';membershipId:string;pricing:{amount:string;currency:string;duration:string}}|{kind:'create-class'}|{kind:'library-assign';taskId:string;target:ClassTarget}|{kind:'board';classId:string;classKind:'individual'|'group'};
export type TeacherFeatureRoute='libraryInteractives'|'overview'|'homework'|'results'|'profile'|'workspaceAccess'|'boards'|'formula17'|'lesson'|'studio'|'practice';
export type TeacherWrite={kind:string;path:string;body:Record<string,unknown>;keys:string[];mode?:'direct'|'mutation';method?:'POST'|'PATCH'};
export type TeacherControllerOptions={apiOrigin:string;features:readonly TeacherFeatureRoute[];requestFetch?:typeof fetch;now?:()=>Date;sessionFactory?:(origin:string,role:'teacher')=>BrowserSession;confirmDiscard?:()=>boolean;positionStore?:Pick<Storage,'getItem'|'setItem'>;formula17?:boolean;boardEnabled?:boolean|(()=>boolean);interactiveEnabled?:boolean|(()=>boolean);onSessionRenewed?:()=>void};
const routeNav:readonly {id:TeacherRoute;label:string;icon:Icon}[]=[
 {id:'home',label:'Главная',icon:'home'},{id:'overview',label:'Мои классы',icon:'classes'},{id:'students',label:'Ученики',icon:'students'},{id:'lessons',label:'Расписание',icon:'calendar'},{id:'boards',label:'Доски',icon:'boards'},{id:'homework',label:'ДЗ',icon:'homework'},{id:'library',label:'Библиотека',icon:'library'},{id:'studio',label:'Студия',icon:'classes'},{id:'practice',label:'Практика',icon:'learningPath'},{id:'results',label:'Результаты',icon:'results'},{id:'report',label:'Аналитика и финансы',icon:'report'},{id:'invoices',label:'Счета',icon:'invoices'},{id:'subscriptions',label:'Абонементы',icon:'invoices'},{id:'profile',label:'Профиль',icon:'students'},{id:'workspaceAccess',label:'Доступ команды',icon:'students'}
];
const ownRoutes=new Set<TeacherRoute>(['home','students','lessons','library','report','invoices','subscriptions']);
const financeRoutes=new Set<TeacherRoute>(['report','invoices','subscriptions']);
const financeKey=(key:string)=>['invoices','subscriptions','classPrices','homeSubscriptionSummary'].includes(key)||key.startsWith('invoicePayments:')||key.startsWith('homeDebts:');
const validDate=(d:unknown):d is string=>typeof d==='string'&&Boolean(shiftCalendarDay(d,0));
const safeError=(status:number)=>status===401?'Сессия завершилась. Войдите ещё раз.':status===403?'Нет разрешения на это действие.':status===404?'Запись недоступна в вашем пространстве.':status===409?'Конфликт данных. Обновите список.':status===429?'Слишком много попыток. Попробуйте позже.':'Не удалось выполнить запрос.';
function validSession(s:unknown):s is Session{
 if(!s||typeof s!=='object')return false;
 const x=s as Session;
 return typeof x.teacherId==='string'&&!!x.teacherId&&typeof x.workspaceId==='string'&&!!x.workspaceId&&['teacher','owner'].includes(x.workspaceRole)&&typeof x.workspace==='string'&&typeof x.accessToken==='string'&&!!x.accessToken&&Number.isFinite(Date.parse(x.expiresAt));
}
function roleTitle(r:string){return r==='owner'?'Владелец пространства':'Преподаватель';}
function statusOf(cache:Cache,keys:string[]):StateRead{
 if(keys.some(k=>cache.loadErrors[k]))return 'error';
 return keys.every(k=>cache.data[k]!==undefined)?'ready':'loading';
}
function newCache(generation:number,restricted=false):Cache{return {generation,data:{},loadedAt:{},inflight:{},keyVersions:{},loadErrors:{},restrictedPilot:restricted,pending:{}};}
export function createTeacherCabinetController(options:TeacherControllerOptions){
 const apiOrigin=new URL(options.apiOrigin).origin;
 if(apiOrigin!==options.apiOrigin.replace(/\/$/,'')||!/^https?:/.test(apiOrigin))throw Error('Use an explicit TAS API origin.');
 const requestFetch=options.requestFetch??fetch,now=options.now??(()=>new Date());
 const browser=(options.sessionFactory??createBrowserSession)(apiOrigin,'teacher') as BrowserSession;
 const listeners=new Set<()=>void>();const features=new Set(options.features);
 let phase:TeacherSnapshot['phase']='restoring',session:Session|null=null,scope:TeacherScope|null=null,notice='',route:TeacherRoute='home';
 let epoch=0,loadId=0,disposed=false,cache=newCache(0),life=new AbortController(),homeReader:TeacherHomeReader|null=null;
 let calendarDate:string=calendarDay(now()),calendarMode:'day'|'week'|'month'='day',miniDate=calendarDate,seed:CalendarPlanSeed|null=null;
 let homePlanSeed:CalendarPlanSeed|null=null,homePlanSaved=false;
 let libraryUploadRequested=false;
 let library:LibraryState=newLibraryState(),libraryPage=1,studentCard:WorkCard|null=null,finance:FinanceState=newFinanceState(calendarDate),paymentsLoading=false,paymentsError=false,initialInvoiceId:string|undefined,createInvoice=false,selectedReportStudent='';
 let reportMode:'analytics'|'pupil'='analytics';let reportReturn:{route:TeacherRoute;feature:FeatureSelection|null;card:WorkCard|null}|null=null;let feature:FeatureSelection|null=null;let initialLedger:LedgerContext|undefined;let context:TeacherContext|null=null;let contextOrigin:Address|null=null;
 let pendingRecordingReturn:ClassTarget|null=null;
 const departureGuards=new Map<()=>boolean,boolean>();
 const lessonDays=new Map<string,string>();
 let lessonReturn:{route:TeacherRoute;feature:FeatureSelection|null;studentCard:WorkCard|null}|null=null;
 type ClassOrigin={key:string;address:Address;index:number|null};
 let classReturn:ClassOrigin|null=null;
 const classOriginHistory=new Map<number,ClassOrigin>();
 let readClient:TasReadClient|null=null,writeClient:TasWriteClient|null=null;
 const positionStore=()=>options.positionStore??(typeof sessionStorage!=='undefined'?sessionStorage:undefined);
 const positionKey=()=>scope?'tas:teacher-position:'+scope.workspaceId+':'+scope.teacherId:null;
 const routeHistory=typeof window!=='undefined'&&/\/teacher\.html$/.test(window.location.pathname)&&!options.formula17?createRouteHistory(window):null;
 let historyMarker='',navSerial=0,historyBusy=false;
 const markerKey=()=>positionKey()+':history-marker';
 const boardOpen=()=>typeof document!=='undefined'&&!!document.querySelector('dialog[open] iframe[title="Рабочая область доски"]');
 function startHistory(restoring:boolean){
  if(!routeHistory||!scope)return;
  try{historyMarker=restoring?positionStore()?.getItem(markerKey())??'':'';if(!historyMarker)historyMarker=crypto.randomUUID();positionStore()?.setItem(markerKey(),historyMarker);}catch{historyMarker=crypto.randomUUID();}
  routeHistory.begin(historyMarker,currentAddress());
 }
 function currentAddress():Address{
  const view=views.includes(route as Address['view'])?route as Address['view']:'home';
  if(route==='overview'&&feature?.kind==='class'){const t=feature.target;return {view,classId:t.classId,classKind:t.classKind,...(t.legacy?{legacy:true}:{}),classTab:canonicalClassTab(t.tab)??'summary'};}
  if(route==='overview'&&feature?.kind==='lesson'){const day=lessonDays.get(feature.lessonId);return {view,lessonId:feature.lessonId,...(day?{day}:{})};}
  if(route==='students'&&studentCard){const o=studentCard.origin;return {view,memberId:studentCard.membershipId,studentTab:studentCard.tab,...(o?{classId:o.classId,classKind:o.classKind,...(o.legacy?{legacy:true}:{}),classTab:canonicalClassTab(o.tab),...(o.lessonId?{lessonId:o.lessonId}:{}),...(studentCard.workClass===o.classKind+'~'+o.classId&&['tasks','results'].includes(studentCard.tab)&&!o.legacy?{classWork:true}:{})}:{})};}
  if(route==='lessons')return {view,day:calendarDate,mode:calendarMode};
  if(route==='library'&&library.section!=='materials')return {view,librarySection:library.section};
  return {view};
 }
 function syncHistory(replace=false){
  if(!routeHistory||historyBusy||boardOpen()||phase!=='ready')return;
  routeHistory.write(currentAddress(),replace);
  const index=routeHistory.currentIndex(),origin=classOrigin();
  if(index===null)return;
  if(origin){
   classOriginHistory.set(index,origin);
   if(classOriginHistory.size>96)classOriginHistory.delete(classOriginHistory.keys().next().value!);
  }else classOriginHistory.delete(index);
 }

 const permitted=(r:TeacherRoute)=>!(scope?.restricted&&!scope.financeRead&&financeRoutes.has(r))&&!(r==='workspaceAccess'&&scope?.role!=='owner')&&(r!=='boards'||(typeof options.boardEnabled==='function'?options.boardEnabled():options.boardEnabled===true))&&(r==='formula17'?options.formula17===true&&features.has('formula17'):ownRoutes.has(r)||features.has(r as TeacherFeatureRoute));
 const interactiveAvailable=()=>features.has('libraryInteractives')&&(typeof options.interactiveEnabled==='function'?options.interactiveEnabled():options.interactiveEnabled===true);
 const required=():string[]=>{
  if(route==='home'||route==='formula17'||route==='homework'||route==='studio'||route==='practice')return []; // Homework owns its bounded lesson-scoped feed.
  let keys=[...((teacherNeeds as Record<string,string[]>)[route]??[])];
  if(route==='lessons')keys=[...keys.filter(k=>k!=='lessons'),...calendarReadKeys(calendarDate,miniDate,calendarDay(now()))];
  if(route==='library'){const key=libraryCatalogKey(library);if(key)keys=[...keys.filter(k=>k!=='materials'&&!(k==='nativeTasks'&&key.startsWith('libraryCatalog::mixed:'))),key];}
  if(route==='students'&&studentCard){keys.push('classes','groups','lessons');if(studentCard.tab==='feedback'&&!scope?.restricted)keys.push('pupilFeedback:'+studentCard.membershipId);if(['tasks','results'].includes(studentCard.tab))keys.push(studentHomeworkKey(studentCard));}
  if(route==='invoices'&&initialInvoiceId)keys.push('invoicePayments:'+initialInvoiceId);
  if((route==='invoices'||route==='subscriptions')&&initialLedger){keys.push('classes','groups','students');if(initialLedger.lessonId)keys.push('lessons');}
  if(route==='overview')keys.push('programs');
  if(route==='results')keys=['students','classes','groups'];
  if(route==='overview'&&feature?.kind==='lesson')keys.push('recordings','materials','lessonMaterialLinks','classTopics','topicMaterialLinks','topicTaskLinks','nativeTasks','lessonTopicSets');
  if(route==='overview'&&feature?.kind==='class'){const t=feature.target;if(t.tab==='homework')keys.push('programs','nativeTasks',t.legacy?'nativeAssignments':t.classKind==='group'?'groupHomework:'+t.classId:'classHomework:'+t.classId);if(t.tab==='materials'&&!t.legacy)keys.push('materials','classMaterialLinks');if(t.tab==='program'&&!t.legacy)keys.push('classTopics','topicMaterialLinks','materials','topicTaskLinks','nativeTasks','lessonTopicSets');}
  if(scope?.restricted){
   if(route==='results')keys=['students'];
   else if(route==='report')keys=['students','lessons','groups','assignments','nativeAssignments',...(scope.financeRead?['invoices']:[])];
   else keys=keys.filter(k=>k!=='catalog'&&(scope!.financeRead||!financeKey(k)));
   if(route==='lessons')keys.push('nativeTasks');
   if(route==='invoices'&&scope.financeRead)keys.push('classPrices','classes','groups');
  }
  if(route==='report'&&reportMode==='pupil')keys=keys.filter(k=>k!=='invoices');
  return [...new Set(keys)].filter(k=>!(scope?.restricted&&!scope.financeRead&&financeKey(k)));
 };
 const plannerKeys=()=>['classes','groups','students',...(scope?.restricted?['nativeTasks']:[])];
 const calendarModel=(plan?:CalendarPlanSeed):CalendarModel=>{
  const d=cache.data,arr=<T>(key:string)=>(Array.isArray(d[key])?d[key]:[]) as T[];
  const active=plan?[]:calendarReadKeys(calendarDate,miniDate,calendarDay(now())) as string[];
  const essential=plan?plannerKeys():['classes','groups','students','scheduleRules',calendarMonthReadKey(calendarDate)];
  return {day:plan?.day??calendarDate,status:statusOf(cache,essential),restricted:!!scope?.restricted,students:arr<TeacherStudentView>('students'),classes:[...arr<TeacherClassView>('classes').map(c=>({...c,kind:'individual' as const})),...arr<TeacherGroupClassView>('groups').map(c=>({...c,kind:'group' as const}))],lessons:plan?[]:calendarReadRows(cache,active) as TeacherLessonView[],rules:plan?[]:arr<TeacherScheduleRuleView>('scheduleRules'),nativeTasks:arr<NativeTaskView>('nativeTasks')};
 };
 const snapshotOf=():TeacherSnapshot=>{
  const d=cache.data,profile=d.profile as ProfileRow|undefined;
  const account=scope&&phase==='ready'?{accountId:scope.workspaceId+':'+scope.teacherId,role:'teacher' as const,displayName:profile?.displayName??session?.workspace,roleLabel:roleTitle(scope.role)}:null;
  const card=studentCard;
  const navigation=routeNav.filter(n=>(n.id!=='studio'||features.has('studio'))&&(n.id!=='practice'||features.has('practice'))&&!(scope?.restricted&&!scope.financeRead&&financeRoutes.has(n.id))&&!(n.id==='workspaceAccess'&&scope?.role!=='owner')).map(n=>({...n,...(!permitted(n.id)?{disabled:true,unavailable:n.id==='boards'?'Доски не включены для этого кабинета.':'Раздел недоступен в этом кабинете.'}:{}),...((route===n.id&&((n.id==='overview'&&feature!==null)||(n.id==='students'&&card!==null)||(n.id==='library'&&library.section!=='materials')||(n.id==='report'&&reportMode==='pupil')||context!==null))?{reenter:true}:{})}));
  const routeStatus=phase==='ready'?statusOf(cache,required().filter(k=>k!=='practiceResults')):'loading';
  return {phase,account,routeId:route,title:routeNav.find(n=>n.id===route)?.label??'Кабинет',navigation,scope,today:calendarDay(now()),status:routeStatus,notice,data:{...d},homeReader,
   calendar:{day:calendarDate,mode:calendarMode,miniDay:miniDate,miniStatus:statusOf(cache,[calendarMonthReadKey(miniDate)]),seed,model:calendarModel(),homePlan:homePlanSeed?{seed:homePlanSeed,model:calendarModel(homePlanSeed)}:null,homePlanSaved},
   library:{data:libraryCatalogData(d,library) as LibraryData,filters:{...library},page:libraryPage,section:library.section,recordingContext:library.recordingContext??null,uploadRequested:libraryUploadRequested},
   student:{card:card?{...card}:null,workStatus:card?statusOf(cache,[studentHomeworkKey(card)]):'loading',feedbackStatus:card?statusOf(cache,['pupilFeedback:'+card.membershipId]):'loading'},
   finance:{state:{...finance},paymentsLoading,paymentsError,initialInvoiceId,createInvoice,initialLedger},selectedReportStudent,reportMode,feature,context};
 };
 let snapshot=snapshotOf();
 const emit=()=>{if(disposed)return;snapshot=snapshotOf();listeners.forEach(f=>f());};
 const reset=()=>{
  epoch++;loadId++;navSerial++;historyBusy=false;life.abort();life=new AbortController();homeReader?.dispose();homeReader=null;invalidateTeacherData(cache);cache=newCache(epoch);session=null;scope=null;
  homePlanSeed=null;homePlanSaved=false;libraryUploadRequested=false;context=null;contextOrigin=null;
  route='home';calendarDate=calendarDay(now());miniDate=calendarDate;calendarMode='day';seed=null;library=newLibraryState();libraryPage=1;studentCard=null;finance=newFinanceState(calendarDate);paymentsLoading=false;paymentsError=false;initialInvoiceId=undefined;createInvoice=false;initialLedger=undefined;selectedReportStudent='';reportMode='analytics';reportReturn=null;feature=null;pendingRecordingReturn=null;departureGuards.clear();lessonDays.clear();lessonReturn=null;classReturn=null;classOriginHistory.clear();readClient=null;writeClient=null;
 };
 const end=(message='')=>{if(session&&routeHistory){try{positionStore()?.setItem(markerKey(),'');routeHistory.clear();}catch{}historyMarker='';}browser.stop();reset();phase='sign-in';notice=message;emit();};
 function ensureScope(expected=epoch){if(disposed||!session||!scope||expected!==epoch)throw Error('Сессия завершилась.');return session;}
 async function raw(path:string,{method='GET',body,auth=true,checkPermission=true,signal}:{method?:'GET'|'POST'|'PATCH'|'PUT';body?:Record<string,unknown>;auth?:boolean;checkPermission?:boolean;signal?:AbortSignal}={}):Promise<unknown>{
  const expected=epoch;
  if(auth){ensureScope(expected);await browser.fresh();ensureScope(expected);}
  const token=auth?session!.accessToken:'';
  let response:Response;
  try{response=await requestFetch(apiOrigin+boardApiPath(path),{method,mode:'cors',cache:'no-store',signal:AbortSignal.any([life.signal,...(method==='GET'?[AbortSignal.timeout(20000)]:[]),...(signal?[signal]:[])]),headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});}
  catch(err){if(expected!==epoch)throw Error('Сессия завершилась.');throw Error((err as Error)?.name==='TimeoutError'?'Сервер не ответил вовремя.':'Нет соединения с сервером.');}
  if(expected!==epoch||disposed)throw Error('Сессия завершилась.');
  if(!response.ok){
   if(auth&&response.status===401){end('Сессия завершилась. Войдите ещё раз.');}
   else if(auth&&response.status===403&&checkPermission&&scope?.restricted&&path!=='teacher/me'){
    try{await raw('teacher/me',{checkPermission:false});}catch(err){if((err as {status?:number}).status===401)end('Сессия завершилась.');}
   }
   // Studio exposes a bounded set of deliberate conflict codes, never server exception text.
   let code:string|undefined,stimulusConflict:ReturnType<typeof practiceStimulusConflict>;
   if(path.startsWith('teacher/studio/generations')&&[400,404,409,413,429,503].includes(response.status)){
    const value=await response.json().catch(()=>null);
    if(['invalid_spec','generation_unavailable','generation_conflict','generation_not_ready','generation_invalid','generation_materialized','generation_author_unavailable','lesson_id_conflict','ai_quota_exceeded','ai_worker_unavailable','not_found'].includes(value?.code))code=value.code;
   }else if(path==='teacher/practice/variants'&&response.status===409){
    const value=await response.json().catch(()=>null);
    stimulusConflict=practiceStimulusConflict(response.status,value);
   }else if(/^teacher\/studio\/assignments\/[a-f0-9-]{36}\/knowledge-review(?:\/(?:[a-f0-9-]{36}|next))?$/.test(path)&&[400,404,409,413,429,503].includes(response.status)){
    const value=await response.json().catch(()=>null);
    if(['reviewed_knowledge_unavailable','reviewed_knowledge_schema_unavailable','completed_bank_submission_required','review_already_committed','review_conflict','exact_answer_required','verified_skill_pin_required','reviewed_evidence_limit','reviewed_receipt_unavailable','review_time_unavailable','knowledge_scope_unavailable','knowledge_scope_too_large','knowledge_candidate_limit','knowledge_history_limit','knowledge_history_unavailable','pinned_submission_unavailable','invalid_request','request_too_large'].includes(value?.code))code=value.code;
   }else if(path.startsWith('teacher/studio/')&&[400,404,409,413,422].includes(response.status)){
    const value=await response.json().catch(()=>null);
    if(['revision_conflict','lesson_limit','version_limit','invalid_document','request_too_large','material_unavailable','attach_class_materials_first','source_unavailable','composition_provenance_unavailable','composition_changed','composition_receipt_conflict','composition_source_unavailable','source_format_unsupported','bank_assessment_not_activated','bank_assessment_unavailable','bank_assessment_conflict','reviewed_bank_pins_required','lesson_already_submitted','bank_task_already_protected','pinned_bank_unavailable','bank_assessment_cancelled','cancellation_conflict','already_submitted'].includes(value?.code))code=value.code;
   }
   if(path.startsWith('teacher/homework/native/')&&[400,404,409,429,503].includes(response.status)){
    const value=await response.json().catch(()=>null);
    if(['invalid_request','rubric_version_conflict','rubric_request_conflict','rubric_version_unavailable','evaluation_unavailable','evaluation_conflict','submission_required','already_graded','evaluation_not_ready','evaluation_decision_invalid','evaluation_quota','ai_worker_unavailable','ai_quota_exceeded','ai_request_conflict','not_found'].includes(value?.code))code=value.code;
   }
   const error=Object.assign(new Error(!auth&&path==='teacher-sessions'&&response.status===401?'Неверная почта или пароль. Проверьте данные и попробуйте снова.':safeError(response.status)),{status:response.status,...(code?{code}:{}),...stimulusConflict});throw error;
  }
  if(response.status===204)return null;
  try{return await response.json();}catch{throw Error('Сервер вернул несовместимый ответ.');}
 }
 const normalizedPath=(path:string)=>{
  const rawPath=path.startsWith('teacher/')?path.slice(8):path;
  if(!rawPath||rawPath.startsWith('/')||rawPath.includes('..')||/^[a-zA-Z]+:/.test(rawPath))throw Error('Недопустимый путь.');
  return rawPath;
 };
 const request=(path:string,signal?:AbortSignal)=>raw('teacher/'+normalizedPath(path),{signal});
 async function authorizedRequest<T>(path:string,opts:{method?:'GET'|'POST'|'PATCH'|'PUT';body?:object;signal?:AbortSignal}={}):Promise<T>{
  return await raw('teacher/'+normalizedPath(path),{method:opts.method,body:opts.body as Record<string,unknown>|undefined,signal:opts.signal}) as T;
 }
 const reminderApi=createReminderApi(authorizedRequest);
 const readReportExport=async(id:string,signal:AbortSignal)=>{
  if(!validStudioMediaId(id))throw Error('Отчёт недоступен.');
  const expected=epoch,requestSignal=AbortSignal.any([life.signal,signal,AbortSignal.timeout(20000)]);
  ensureScope(expected);await browser.fresh();const token=ensureScope(expected).accessToken;requestSignal.throwIfAborted();
  const response=await requestFetch(apiOrigin+boardApiPath('teacher/students/'+id+'/report-export'),{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:requestSignal,headers:{Authorization:'Bearer '+token}});
  ensureScope(expected);if(response.status===401){void response.body?.cancel().catch(()=>{});end('Сессия завершилась. Войдите ещё раз.');throw Error('Сессия завершилась.');}
  const value=await readReportExportResponse(response,requestSignal);ensureScope(expected);requestSignal.throwIfAborted();return value;
 };
 function initTypedClients(){
  const expected=epoch;
  const scopedFetch:typeof fetch=async(input,init)=>{
   ensureScope(expected);await browser.fresh();const active=ensureScope(expected);
   const url=new URL(input instanceof Request?input.url:String(input),apiOrigin);
   if(url.origin!==apiOrigin||!url.pathname.startsWith('/api/v1/teacher/'))throw Error('Недопустимый путь.');
   const headers=new Headers(init?.headers);headers.set('Authorization','Bearer '+active.accessToken);
   const response=await requestFetch(url,{...init,headers,cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.any([life.signal,...(init?.signal?[init.signal]:[]),...((init?.method??'GET')==='GET'?[AbortSignal.timeout(20000)]:[])])});
   ensureScope(expected);if(response.status===401)end('Сессия завершилась. Войдите ещё раз.');return response;
  };
  const transport={origin:apiOrigin,getToken:()=>expected===epoch?session?.accessToken??null:null,fetch:scopedFetch};
  readClient=new TasReadClient(transport);writeClient=new TasWriteClient(transport);
 }
 const typedReads=()=>{if(!readClient)throw Error('Сессия недоступна.');return readClient;};
 const typedWrites=()=>{if(!writeClient)throw Error('Сессия недоступна.');return writeClient;};

 const readKey=(key:string,force=false)=>loadTeacherKey(cache,key,request,emit,force) as Promise<void>;
 function createHome(){homeReader?.dispose();if(!scope)return;homeReader=createTeacherHomeReader({scopeId:scope.workspaceId+':'+scope.teacherId,restricted:scope.restricted,financeRead:scope.financeRead,request,now});}
 async function access(force=false){
  const s=scope;if(!s||(!s.restricted&&!force))return;
  const expected=epoch,me=await raw('teacher/me') as Access;
  if(expected!==epoch||!scope)return;
  if(me?.teacherId!==scope.teacherId||me.workspaceId!==scope.workspaceId||me.workspaceRole!==scope.role||Boolean(me.restrictedPilot)!==scope.restricted){end('Сессия изменилась. Войдите ещё раз.');throw Error('Сессия изменилась.');}
  const read=me.financeRead===true,write=read&&me.financeWrite===true;
  if(read!==scope.financeRead||write!==scope.financeWrite){
   scope={...scope,financeRead:read,financeWrite:write};
   if(!read){invalidateTeacherKeys(cache,[...new Set([...Object.keys(cache.data),...Object.keys(cache.inflight),...Object.keys(cache.loadErrors)].filter(financeKey))]);initialInvoiceId=undefined;createInvoice=false;initialLedger=undefined;finance=newFinanceState(calendarDate);if(financeRoutes.has(route)){route='home';feature=null;context=null;contextOrigin=null;syncHistory(true);}}
   createHome();emit();
  }
 }
 async function loadPayments(force=false){const expected=epoch,view=loadId;const keys=(cache.data.invoices??[] as Invoice[]);if(!Array.isArray(keys))return;const paid=(keys as Invoice[]).filter(i=>Number(i.paid)>0).map(i=>'invoicePayments:'+i.id);paymentsLoading=paid.length>0;paymentsError=false;emit();for(let i=0;i<paid.length;i+=6){if(expected!==epoch||view!==loadId)return;const results=await Promise.allSettled(paid.slice(i,i+6).map(k=>readKey(k,force)));if(results.some(r=>r.status==='rejected'))paymentsError=true;}if(expected===epoch&&view===loadId){paymentsLoading=false;emit();}}
 async function refresh(force=false){
  if(!session||!scope||disposed)return;const expected=epoch,version=++loadId;
  try{await access();}catch{if(expected===epoch){notice='Не удалось проверить доступ. Повторите попытку.';emit();}if(force)throw Error('Не удалось проверить доступ.');return;}
  if(expected!==epoch||version!==loadId||!scope)return;
  pruneCalendarReads(cache,route==='lessons'?calendarReadKeys(calendarDate,miniDate,calendarDay(now())):[]);
  pruneLibraryCatalog(cache,route==='library'?libraryCatalogKey(library):null);pruneHomeDebts(cache,null);
  if(route==='home'){homeReader?.start();if(force){await homeReader?.refresh();const h=homeReader?.getSnapshot();if(h&&[h.lessons,h.homework,h.todayHomework,h.payments].some(v=>v?.status==='error')){emit();throw Error('Не удалось обновить часть данных.');}}emit();return;}
  if(force&&scope.restricted)invalidateTeacherKeys(cache,required());
  const keys=required();emit();const results=await Promise.allSettled(keys.map(k=>readKey(k,force)));
  if(expected!==epoch||version!==loadId)return;
  if(route==='report'&&reportMode!=='pupil'&&scope.financeRead)await loadPayments(force);
  if(expected!==epoch||version!==loadId)return;
  const failed=results.some(r=>r.status==='rejected');notice=failed?'Часть данных недоступна. Повторите загрузку.':'';emit();if(force&&(failed||paymentsError&&route==='report'&&reportMode!=='pupil'))throw Error('Не удалось обновить часть данных.');
 }
 function persist(){if(!scope||route==='formula17')return;const key=positionKey();if(!key)return;
  // Match existing sessionStorage namespace; no access token, password or domain data.
  const selectedClass=feature?.kind==='class'?feature.target.classId:feature?.kind==='lesson'?feature.target?.classId:null;
  const selectedLesson=feature?.kind==='lesson'?feature.lessonId:null;
  try{positionStore()?.setItem(key,JSON.stringify({view:route,calendarMode,calendarDate,classTab:feature?.kind==='class'&&feature.target.isArchived?'archive':'classes',selectedClass,selectedLesson,classDetailTab:feature?.kind==='class'?feature.target.tab??'summary':'summary'}));}catch{}
 }
 function admission(r:TeacherRoute){if(!permitted(r))throw Error('Раздел недоступен.');}
 function guard(){if(historyBusy)return false;for(const fn of departureGuards.keys()){if(!fn())return false;}return options.confirmDiscard?options.confirmDiscard():true;}
 function registerLeaveGuard(fn:()=>boolean,backgroundSafe=false){departureGuards.set(fn,backgroundSafe);return ()=>{departureGuards.delete(fn);};}
 async function navigate(r:string,keepFeature=false){if(phase!=='ready'||disposed||!guard())return false;return commitRoute(r as TeacherRoute,keepFeature);}
 async function commitRoute(next:TeacherRoute,keepFeature=false,requestUpload=false,nextContext:TeacherContext|null=null){
  admission(next);navSerial++;const previousContext=context;context=nextContext;if(!context){contextOrigin=null;if(previousContext&&route==='library'){library.programId='';libraryPage=1;resetLibraryCatalog(library);}}
  // Only an explicit Home action can request the form; history and ordinary navigation never replay it.
  libraryUploadRequested=requestUpload&&route==='home'&&next==='library';
  if(route!==next){homePlanSeed=null;homePlanSaved=false;}
  if(!keepFeature){feature=null;studentCard=null;seed=null;initialInvoiceId=undefined;createInvoice=false;initialLedger=undefined;selectedReportStudent='';reportMode='analytics';reportReturn=null;}
  if(route==='library'&&(route!==next||!keepFeature)){library=leaveLessonRecordings(library);pendingRecordingReturn=null;if(next==='library')library.section='materials';}
  if(next==='library'&&context){library.programId=context.programId??'';libraryPage=1;resetLibraryCatalog(library);}
  route=next;notice='';persist();syncHistory();emit();await refresh();return true;
 }
 async function validateContext(input:TeacherContext){
  const expected=epoch,navigation=++navSerial;ensureScope(expected);
  await Promise.all(['classes','groups','students','programs'].map(k=>readKey(k,true)));
  if(expected!==epoch||navigation!==navSerial||disposed)throw Error('Контекст изменился.');
  const lesson=input.lessonId?await readLesson(input.lessonId,input.day,true):null;
  if(expected!==epoch||navigation!==navSerial||disposed)throw Error('Контекст изменился.');
  return resolveTeacherContext(input,cache.data,lesson);
 }
 async function navigateWithContext(r:TeacherRoute,input:TeacherContext){
  if(phase!=='ready'||disposed||!guard())return false;admission(r);
  if(!['practice','studio','library','results','homework','invoices','subscriptions','report'].includes(r))throw Error('Раздел не поддерживает контекст.');
  const previous=currentAddress();const verified=await validateContext(input);
  if(!guard())return false;
  contextOrigin=previous;feature=null;studentCard=null;seed=null;initialInvoiceId=undefined;createInvoice=false;initialLedger=undefined;selectedReportStudent='';reportMode='analytics';reportReturn=null;
  if(r==='invoices'||r==='subscriptions')initialLedger={membership:verified.membershipId,status:undefined,classId:verified.classId,classKind:verified.classKind,lessonId:verified.lessonId};
  if(r==='report'&&verified.membershipId){selectedReportStudent=verified.membershipId;reportMode='pupil';}
  if(r==='library'){library=leaveLessonRecordings(library);library.section='materials';library.programId=verified.programId??'';libraryPage=1;resetLibraryCatalog(library);}
  return commitRoute(r,true,false,verified);
 }
 async function returnFromContext(){
  if(!contextOrigin||!guard())return false;
  const origin=contextOrigin,expected=epoch,navigation=++navSerial;
  const resolved=await resolveAddress(origin,expected);if(expected!==epoch||navigation!==navSerial||disposed)return false;
  applyAddress(resolved);persist();syncHistory();emit();await refresh();return true;
 }
 function clearContext(){if(context){context=null;contextOrigin=null;initialLedger=undefined;if(route==='library'){library.programId='';libraryPage=1;resetLibraryCatalog(library);}emit();}}
 type AddressResolution={route:TeacherRoute;feature:FeatureSelection|null;card:WorkCard|null;day?:string;mode?:'day'|'week'|'month';librarySection?:LibrarySection;unavailable?:boolean};
 const unavailableAddress=(r:TeacherRoute='home'):AddressResolution=>({route:r,feature:null,card:null,unavailable:true});
 async function resolveAddress(input:Address|null|'invalid',expected:number):Promise<AddressResolution>{
  if(!input||input==='invalid'||!permitted(input.view))return unavailableAddress();
  const resolved:AddressResolution={route:input.view,feature:null,card:null};
  try{
   if(input.view==='lessons'){resolved.day=input.day;resolved.mode=input.mode;return resolved;}
   if(input.view==='library'){resolved.librarySection=input.librarySection==='interactives'&&!interactiveAvailable()?'materials':input.librarySection;return resolved;}
   if(input.view==='overview'&&(input.classId||input.lessonId)){
    await Promise.all(['classes','groups','students'].map(k=>readKey(k)));ensureScope(expected);
    if(input.lessonId){
     const lesson=await readLesson(input.lessonId,input.day,false);ensureScope(expected);
     if(!lesson||!features.has('lesson'))return unavailableAddress('overview');
     const target=lesson.groupClassId?classTarget(lesson.groupClassId,'group'):lesson.individualClassId?classTarget(lesson.individualClassId,'individual'):null;
     if((lesson.groupClassId||lesson.individualClassId)&&!target)return unavailableAddress('overview');
     resolved.feature={kind:'lesson',lessonId:lesson.id,target};return resolved;
    }
    const selected=input.classId!;
    const legacy=input.legacy&&!scope?.restricted&&Array.isArray(cache.data.classes)&&Array.isArray(cache.data.students)&&!(cache.data.classes as TeacherClassView[]).some(c=>c.studentMembershipId===selected)&&(cache.data.students as TeacherStudentView[]).some(p=>p.membershipId===selected);
    const target=input.legacy?(legacy?{classId:selected,classKind:'individual' as const,legacy:true,isArchived:false}:null):classTarget(selected,input.classKind);
    if(!target)return unavailableAddress('overview');
    resolved.feature={kind:'class',target:{...target,tab:input.classTab==='payment'&&!scope?.financeRead?'summary':input.classTab??'summary'}};return resolved;
   }
   if(input.view==='students'&&input.memberId){
    await readKey('students');ensureScope(expected);
    if(!(cache.data.students as TeacherStudentView[]|undefined)?.some(s=>s.membershipId===input.memberId))return unavailableAddress('students');
    let origin=null;
    if(input.classId&&input.classKind){
     if(input.legacy&&scope?.restricted)return unavailableAddress('students');
     await Promise.all(['classes','groups','lessons'].map(k=>readKey(k)));ensureScope(expected);
     origin={classId:input.classId,classKind:input.classKind,legacy:input.legacy,lessonId:input.lessonId,tab:input.classTab};
    }
    const card=beginStudentCard(cache.data,input.memberId,origin,!!scope?.restricted) as WorkCard;card.tab=scope?.restricted&&input.studentTab==='feedback'?'tasks':input.studentTab??'attendance';card.workSource='native';
    if(origin&&!origin.legacy){card.classFilter=origin.classKind+':'+origin.classId;if(input.classWork||['tasks','results'].includes(card.tab))card.workClass=origin.classKind+'~'+origin.classId;}if(origin?.lessonId){const lesson=findLesson(origin.lessonId);if(lesson)card.month=calendarDay(lesson.lessonAt).slice(0,7);}resolved.card=card;
   }
   return resolved;
  }catch{return unavailableAddress(input.view);}
 }
 function applyAddress(result:AddressResolution){
  homePlanSeed=null;homePlanSaved=false;libraryUploadRequested=false;
  if(route!==result.route&&route==='library'){library=leaveLessonRecordings(library);pendingRecordingReturn=null;}
  if(context&&route==='library'){library.programId='';libraryPage=1;resetLibraryCatalog(library);}context=null;contextOrigin=null;route=result.route;feature=result.feature;studentCard=result.card;seed=null;lessonReturn=null;initialInvoiceId=undefined;createInvoice=false;initialLedger=undefined;selectedReportStudent='';reportMode='analytics';
  reportReturn=null;
  if(route==='lessons'){calendarDate=miniDate=result.day??calendarDay(now());calendarMode=result.mode??'day';}
  if(route==='library'){library=leaveLessonRecordings(library);library.section=result.librarySection??'materials';pendingRecordingReturn=null;}
  notice=result.unavailable?'Раздел или запись недоступны.':'';
 }
 async function onPop(event:PopStateEvent){
  if(!routeHistory||phase!=='ready'||disposed)return;
  const pop=routeHistory.inspectPop(event);
  if(pop.kind==='ignore')return;
  if(pop.kind==='same'){if(historyBusy){navSerial++;historyBusy=false;}return;}
  if(pop.kind==='foreign'){
   if(pop.target&&routeHistory.reject(pop.target)){if(historyBusy){navSerial++;historyBusy=false;}return;}
   // No application index: never interpret a previous account's URL.
   if(boardOpen()||!guard()){routeHistory.begin(historyMarker,currentAddress());return;}
   applyAddress(unavailableAddress());routeHistory.begin(historyMarker,currentAddress());persist();emit();void refresh();return;
  }
  if(boardOpen()){routeHistory.reject(pop.target);return;}
  if(!historyBusy&&!guard()){routeHistory.reject(pop.target);return;}
  const generation=++navSerial,expected=epoch;historyBusy=true;
  const resolved=await resolveAddress(pop.address,expected);
  if(generation!==navSerial||expected!==epoch||disposed)return;
  historyBusy=false;applyAddress(resolved);routeHistory.accept(pop.target,currentAddress());
  if(resolved.route==='overview'&&resolved.feature?.kind==='class')classReturn=classOriginHistory.get(pop.target.index)??null;
  persist();emit();await refresh();if(resolved.unavailable&&generation===navSerial&&expected===epoch){notice='Раздел или запись недоступны.';emit();}
 }
 if(routeHistory)window.addEventListener('popstate',onPop);
 async function enter(value:Session,restoring=false){
  if(!validSession(value))throw Error('Сервер не подтвердил рабочее пространство преподавателя.');
  reset();session=value;scope={teacherId:value.teacherId,workspaceId:value.workspaceId,role:value.workspaceRole,restricted:value.restrictedPilot===true,financeRead:value.restrictedPilot!==true,financeWrite:value.restrictedPilot!==true};cache.restrictedPilot=scope.restricted;
  if(!restoring)browser.accept(value);
  phase='restoring';notice='';emit();
  const expected=epoch;
  try{await access(true);}catch{if(expected===epoch){phase='error';notice='Не удалось проверить доступ к рабочему пространству.';emit();}return;}
  if(expected!==epoch||!scope)return;
  if(!homeReader)createHome();initTypedClients();
  const direct=routeHistory?.currentAddress();
  if(options.formula17){route='formula17';if(!permitted(route)){phase='error';notice='Интерактив недоступен в этом кабинете.';emit();return;}}
  else if(direct){const resolved=await resolveAddress(direct,expected);if(expected!==epoch)return;applyAddress(resolved);}
  else if(restoring){let position:Record<string,unknown>|null=null;try{const raw=positionStore()?.getItem(positionKey()!);if(raw)position=JSON.parse(raw);}catch{}if(position&&typeof position.view==='string'&&permitted(position.view as TeacherRoute)){route=position.view as TeacherRoute;if(route==='lessons'){if(validDate(position.calendarDate))calendarDate=miniDate=position.calendarDate;if(['day','week','month'].includes(String(position.calendarMode)))calendarMode=position.calendarMode as typeof calendarMode;}
    // Class/lesson deep link is resolved only after authorized class/lesson reads.
    if(route==='overview'&&typeof position.selectedClass==='string'){await Promise.allSettled(['classes','groups','lessons','students'].map(k=>readKey(k)));if(expected!==epoch)return;const selected=position.selectedClass;const legacy=!scope.restricted&&Array.isArray(cache.data.classes)&&Array.isArray(cache.data.students)&&!(cache.data.classes as TeacherClassView[]).some(c=>c.studentMembershipId===selected)&&(cache.data.students as TeacherStudentView[]).some(p=>p.membershipId===selected);const target=classTarget(selected)??(legacy?{classId:selected,classKind:'individual' as const,legacy:true,isArchived:false}:null);if(target){feature={kind:'class',target:{...target,tab:canonicalClassTab(position.classDetailTab)??'summary'}};if(typeof position.selectedLesson==='string'){const lesson=findLesson(position.selectedLesson);if(lesson&&belongs(lesson,target))feature={kind:'lesson',lessonId:lesson.id,target};}}}
   }}
  phase='ready';startHistory(restoring);persist();const unavailable=notice;emit();await readKey('profile').catch(()=>{});if(expected===epoch){await refresh();if(unavailable&&expected===epoch){notice=unavailable;emit();}}
 }
 async function restore(){if(disposed)return;phase='restoring';notice='';emit();const expected=epoch;try{const s=await browser.restore();if(expected!==epoch||disposed)return;if(s)await enter(s,true);else end();}catch{if(expected===epoch){phase='error';notice='Не удалось проверить вход. Повторите попытку.';emit();}}}
 browser.watch(s=>{if(session&&validSession(s)){if(s.teacherId!==session.teacherId||s.workspaceId!==session.workspaceId||s.workspaceRole!==session.workspaceRole||(s.restrictedPilot===true)!==(session.restrictedPilot===true)){end('Сессия изменилась. Войдите ещё раз.');return;}session=s;options.onSessionRenewed?.();}},()=>end('Сессия завершилась. Войдите ещё раз.'),()=>{notice='Вход временно не удалось обновить.';emit();});
 let loggingOut=false;
 async function logout(){if(disposed||phase!=='ready'||loggingOut||!guard())return;loggingOut=true;const expected=epoch;try{if(session)await raw('teacher-sessions/logout',{method:'POST'});}finally{loggingOut=false;if(expected===epoch&&!disposed)end();}}
 async function publicWrite(input:{path:'teacher-signups'|'teacher-registrations'|'teacher-invitation-acceptance';body:Record<string,unknown>}){return raw(input.path,{method:'POST',body:input.body,auth:false});}
 async function startTeacherSession(fields:{email:string;password:string;workspace?:string}){
  const value=await raw('teacher-sessions',{method:'POST',auth:false,body:{email:fields.email,password:fields.password,...(fields.workspace?{workspace:fields.workspace}:{}),...(browser.enabled?{persistent:true}:{})}}) as {workspaces?:{slug:string;role:string}[]};
  if(Array.isArray(value?.workspaces)&&value.workspaces.length)return {kind:'workspaces' as const,rows:value.workspaces.filter(w=>typeof w.slug==='string'&&['teacher','owner'].includes(w.role))};
  if(!validSession(value))throw Error('Сервер не подтвердил сессию преподавателя.');
  return {kind:'session' as const,session:value};
 }
 function classTarget(id:string,kind?:'individual'|'group'):ClassTarget|null{
  const c=(cache.data.classes as TeacherClassView[]|undefined)?.find(c=>c.id===id&&(!kind||kind==='individual'));
  const g=(cache.data.groups as TeacherGroupClassView[]|undefined)?.find(c=>c.id===id&&(!kind||kind==='group'));
  return c?{classId:c.id,classKind:'individual',isArchived:c.isArchived}:g?{classId:g.id,classKind:'group',isArchived:g.isArchived}:null;
 }
 function findLesson(id:string){
  const all=[...(Array.isArray(cache.data.lessons)?cache.data.lessons as TeacherLessonView[]:[]),...Object.entries(cache.data).filter(([k,v])=>k.startsWith('calendarLessons:')&&Array.isArray(v)).flatMap(([,v])=>v as TeacherLessonView[])];
  return all.find(l=>l.id===id);
 }
 function rememberLesson(lesson:TeacherLessonView){if(lesson?.id&&Number.isFinite(Date.parse(lesson.lessonAt)))lessonDays.set(lesson.id,calendarDay(lesson.lessonAt));}
 function belongs(l:TeacherLessonView,t:ClassTarget){return t.classKind==='group'?l.groupClassId===t.classId:l.individualClassId===t.classId;}
 async function readLesson(id:string,day?:string,force=false):Promise<TeacherLessonView|null>{
  const expected=epoch;ensureScope(expected);
  const known=lessonDays.get(id)??(findLesson(id)?calendarDay(findLesson(id)!.lessonAt):undefined)??day;
  if(known&&validDate(known)){const key=homeLessonReadKey(known);await readKey(key,force);ensureScope(expected);const exact=(cache.data[key] as TeacherLessonView[]|undefined)?.find(l=>l.id===id);if(exact){rememberLesson(exact);return exact;}if(!force)return null;}
  // Existing general lesson history is the fallback only when an exact bound no longer contains
  // a saved ID (e.g. correction moved date). Never choose a different row or lesson by index.
  await readKey('lessons',force);ensureScope(expected);const exact=(cache.data.lessons as TeacherLessonView[]|undefined)?.find(l=>l.id===id)??null;if(exact)rememberLesson(exact);return exact;
 }
 const classPageKey=(t:Pick<ClassTarget,'classKind'|'classId'|'legacy'>)=>t.classKind+':'+t.classId+(t.legacy?':legacy':'');
 function rememberClassOrigin(target:ClassTarget){
  const key=classPageKey(target);
  if(route==='overview'&&feature?.kind==='class'&&classPageKey(feature.target)===key)return;
  // A contextual child can return to its class without replacing that class's parent.
  const origin=route==='students'?studentCard?.origin:route==='overview'&&feature?.kind==='lesson'&&lessonReturn?.feature?.kind==='class'?lessonReturn.feature.target:null;
  if(origin&&classPageKey(origin)===key&&classReturn?.key===key)return;
  classReturn={key,address:currentAddress(),index:routeHistory?.currentIndex()??null};
 }
 const classOrigin=()=>route==='overview'&&feature?.kind==='class'&&classReturn?.key===classPageKey(feature.target)?classReturn:null;
 function classBackLabel(){
  const address=classOrigin()?.address;
  if(address?.view==='home')return 'Назад на главную';
  if(address?.view==='students')return address.memberId?'Назад к ученику':'Назад к ученикам';
  if(address?.view==='lessons')return 'Назад к расписанию';
  if(address?.view==='library')return 'Назад в библиотеку';
  if(address?.lessonId)return 'Назад к занятию';
  if(address?.classId)return 'Назад к классу';
  return address&&address.view!=='overview'?'Назад':'К списку классов';
 }
 async function returnFromClass(){
  if(phase!=='ready'||disposed||route!=='overview'||feature?.kind!=='class'||!guard())return false;
  const previous=classOrigin();
  if(!previous)return commitRoute('overview');
  // Return to the committed, same-session history entry, not to an arbitrary URL.
  if(routeHistory?.goBackTo(previous.index))return true;
  const navigation=++navSerial,expected=epoch;
  const resolved=await resolveAddress(previous.address,expected);
  if(navigation!==navSerial||expected!==epoch||disposed)return false;
  applyAddress(resolved);persist();syncHistory(true);emit();await refresh();return true;
 }
 async function showFeature(value:FeatureSelection,next:TeacherRoute){if(!guard())return false;admission(next);if(value.kind==='lesson'&&!features.has('lesson'))throw Error('Журнал занятия ещё недоступен.');
  if(next==='overview'&&value.kind==='class')rememberClassOrigin(value.target);
  feature=value;return commitRoute(next,true);
 }
 async function openLesson(id:string,day?:string,returnTo?:{route:TeacherRoute;feature:FeatureSelection|null;studentCard:WorkCard|null}, homeworkTemplate?:{id:string;key:string;classId:string;classKind:'individual'|'group'},force=false,initialSection?:'homework'){
  if(!guard())return false;
  const navigation=++navSerial,expected=epoch;await Promise.allSettled(['classes','groups','students'].map(k=>readKey(k)));if(expected!==epoch||navigation!==navSerial)return false;
  const lesson=await readLesson(id,day,force);if(expected!==epoch||navigation!==navSerial)return false;if(!lesson)throw Error('Занятие недоступно.');
  if(force&&Array.isArray(cache.data.lessons)&&(cache.data.lessons as TeacherLessonView[]).some(row=>row.id===id&&(row.lessonAt!==lesson.lessonAt||row.revision!==lesson.revision)))invalidateTeacherKeys(cache,['lessons']);
  const target=lesson.groupClassId?classTarget(lesson.groupClassId,'group'):lesson.individualClassId?classTarget(lesson.individualClassId,'individual'):null;
  if((lesson.groupClassId||lesson.individualClassId)&&!target)throw Error('Класс недоступен.');
  if(homeworkTemplate&&(!target||target.isArchived||target.classId!==homeworkTemplate.classId||target.classKind!==homeworkTemplate.classKind))throw Error('Класс занятия изменился.');
  admission('overview');if(!features.has('lesson'))throw Error('Журнал занятия ещё недоступен.');
  lessonReturn=returnTo??(feature?.kind==='lesson'?lessonReturn:{route,feature,studentCard:studentCard?{...studentCard}:null});
  feature={kind:'lesson',lessonId:id,target,...(initialSection?{initialSection}:{}),...(homeworkTemplate?{homeworkTemplate:{id:homeworkTemplate.id,key:homeworkTemplate.key}}:{})};return commitRoute('overview',true);
 }
 async function returnFromLesson(){
  if(!guard())return false;const back=lessonReturn;lessonReturn=null;
  if(!back)return commitRoute('lessons');
  feature=back.feature;studentCard=back.studentCard;return commitRoute(back.route,true);
 }
 async function scheduleLegacyPupil(id:string,plan:CalendarPlanSeed){
  if(!scope||scope.restricted||!validDate(plan.day)||!Number.isInteger(plan.minute)||plan.minute<0||plan.minute>=1440||!Array.isArray(cache.data.students)||!Array.isArray(cache.data.classes)||!(cache.data.students as TeacherStudentView[]).some(p=>p.membershipId===id)||(cache.data.classes as TeacherClassView[]).some(c=>c.studentMembershipId===id))throw Error('Ученик недоступен для разового занятия.');
  if(!guard())return false;calendarDate=miniDate=plan.day;calendarMode='day';seed={day:plan.day,minute:plan.minute,memberIds:[id],inherited:true,repeatWeekly:false};return commitRoute('lessons',true);
 }
 async function scheduleClass(plan:CalendarPlanSeed){
  if(!validDate(plan.day)||!Number.isInteger(plan.minute)||plan.minute<0||plan.minute>=1440||!plan.classId||!plan.classKind)throw Error('Выберите доступный класс и дату.');
  const target=classTarget(plan.classId,plan.classKind);if(!target||target.isArchived)throw Error('Класс недоступен для планирования.');
  if(!guard())return false;calendarDate=miniDate=plan.day;calendarMode='day';seed={...plan,inherited:true};return commitRoute('lessons',true);
 }
 function invalidate(keys:string[],lesson?:TeacherLessonView){
  if(lesson)rememberLesson(lesson);if(keys.includes('nativeAssignments'))keys=[...new Set([...keys,...Object.keys(cache.data).filter(k=>/^(groupHomework:|classHomework:|lessonHomework:|studentHomework:|studentHistory:)/.test(k)),...Object.keys(cache.inflight).filter(k=>/^(groupHomework:|classHomework:|lessonHomework:|studentHomework:|studentHistory:)/.test(k))])];invalidateTeacherKeys(cache,keys);homeReader?.invalidate(keys);
  if(keys.some(k=>['materials','nativeTasks','libraryFolders','classMaterialLinks','lessonMaterialLinks','topicMaterialLinks','topicTaskLinks','classes','groups','students','lessons'].includes(k))){resetLibraryCatalog(library);libraryPage=1;}
  emit();
 }
 async function authorizedMutation<T>(kind:string,path:string,build:()=>object):Promise<T>{
  const expected=epoch;ensureScope(expected);
  const normalized=normalizedPath(path);const receipt=await performTeacherMutation(cache,kind,build,(body:Record<string,unknown>)=>raw('teacher/'+normalized,{method:'POST',body}));
  ensureScope(expected);return receipt as T;
 }
  async function calendarAction(a:CalendarAction|PeriodAction){if(a.kind==='lesson')return openLesson(a.id);if(a.kind==='retry')return refresh(true);if(a.kind==='mini-date'){if(validDate(a.day)){miniDate=a.day;emit();await refresh();}return;}if(!validDate(a.day))throw Error('Некорректная дата.');calendarDate=a.day;if(a.kind==='mode')calendarMode=a.mode;miniDate=calendarDate;persist();syncHistory(true);emit();await refresh();}
 // Keep the initiating Home tree mounted across open, request, Esc and save.
 // This modal has no URL or history entry and does not change Calendar's last day/view.
 async function loadHomePlan(force=false){
  if(!homePlanSeed||route!=='home'||phase!=='ready')return;
  const expected=epoch,plan=homePlanSeed,keys=plannerKeys();
  const reads=keys.map(key=>readKey(key,force));emit();
  await Promise.allSettled(reads);
  if(epoch===expected&&homePlanSeed===plan&&route==='home')emit();
 }
 function finishHomePlan(saved=false){if(route==='home'&&homePlanSeed){homePlanSeed=null;homePlanSaved=saved;emit();}}
 // Both the catalogue's Open button and the Home CTA use this one saved-class route.
 async function openClassPage(target:Pick<ClassTarget,'classId'|'classKind'|'tab'>){
  if(phase!=='ready'||disposed||!scope||!guard())return false;
  const resolved=classTarget(target.classId,target.classKind);
  if(!resolved)throw Error('Класс недоступен.');
  return showFeature({kind:'class',target:{...resolved,tab:canonicalClassTab(target.tab)??'summary'}},'overview');
 }
 async function openHomeLessonClass(id:string,day:string){
  if(route!=='home'||phase!=='ready'||disposed||!scope||!guard())return;
  const expected=epoch,navigation=++navSerial;
  const [lesson]=await Promise.all([readLesson(id,day,true),...['classes','groups','students'].map(k=>readKey(k,true))]);
  if(expected!==epoch||navigation!==navSerial||route!=='home')return;
  if(!lesson)throw Error('Занятие недоступно.');
  const linked=lesson.groupClassId?classTarget(lesson.groupClassId,'group'):lesson.individualClassId?classTarget(lesson.individualClassId,'individual'):null;
  if(lesson.groupClassId||lesson.individualClassId){
   if(!linked)throw Error('Класс недоступен.');
   return void await openClassPage(linked);
  }
  const members=[...new Set(lesson.participants.map(p=>p.membershipId))];
  const classes=cache.data.classes as TeacherClassView[]|undefined,groups=cache.data.groups as TeacherGroupClassView[]|undefined;
  if(!Array.isArray(classes)||!Array.isArray(groups))throw Error('Классы недоступны.');
  const individual=members.length===1?classes.filter(c=>c.studentMembershipId===members[0]&&!c.isArchived):[];
  const eligibleGroups=members.length?groups.filter(g=>!g.isArchived&&members.every(id=>g.members.some(m=>m.membershipId===id&&m.isApproved))):[];
  // A classless historical one-to-one lesson is the learner's individual route.
  // Explicit group links above always win; group membership alone must not replace an individual class.
  const preferred=individual.length?individual.map(c=>({classId:c.id,classKind:'individual' as const})):(()=>{
   const exact=eligibleGroups.filter(g=>g.members.filter(m=>m.isApproved).length===members.length);
   return (exact.length?exact:eligibleGroups).map(g=>({classId:g.id,classKind:'group' as const}));
  })();
  if(preferred.length===1)return void await openClassPage(preferred[0]);
  // No saved class, or several plausible targets: show the real catalogue, never a learner card
  // or a different lesson form. No automatic creation or mutation of old records.
  return void await showFeature({kind:'class-choice',classKeys:preferred.map(t=>t.classKind+':'+t.classId)},'overview');
 }
 async function homeAction(a:TeacherHomeAction){switch(a.kind){case 'lesson-class':return openHomeLessonClass(a.id,a.day);case 'class':{if(phase!=='ready'||disposed||!scope||!guard())return;const expected=epoch,navigation=++navSerial;await Promise.allSettled(['classes','groups','students'].map(k=>readKey(k)));if(expected!==epoch||navigation!==navSerial)return;const target=classTarget(a.classId,a.classKind);if(!target)throw Error('Класс недоступен.');if(a.membershipId){const matches=a.classKind==='individual'?(cache.data.classes as TeacherClassView[]|undefined)?.some(c=>c.id===a.classId&&c.studentMembershipId===a.membershipId&&!c.isArchived):(cache.data.groups as TeacherGroupClassView[]|undefined)?.some(g=>g.id===a.classId&&!g.isArchived&&g.members.some(m=>m.membershipId===a.membershipId&&m.isApproved));if(!matches)throw Error('Класс ученика недоступен.');}return void await openClassPage(target);}case 'create-class':if(!scope||scope.restricted)throw Error('Нет разрешения.');return void await studentAction({kind:'create-class'});case 'subscriptions':if(!scope?.financeRead)throw Error('Нет разрешения.');return void await navigate('subscriptions',true);case 'lesson-homework':return openLesson(a.id,a.day,undefined,undefined,true,'homework');case 'lesson':calendarDate=miniDate=a.day;return openLesson(a.id,a.day,undefined,undefined,true);case 'calendar':seed=null;calendarDate=miniDate=a.day;calendarMode='day';return void await navigate('lessons',true);case 'add-lesson':
  if(route!=='home'||phase!=='ready'||disposed||homePlanSeed||!guard())return;
  homePlanSeed=calendarDefaultPlanSeed(a.day,now().getTime());homePlanSaved=false;void loadHomePlan();return;
 case 'add-material':
  if(route!=='home'||phase!=='ready'||disposed||!scope||!guard())return;
  admission('library');
  library=leaveLessonRecordings(library);library.section='materials';pendingRecordingReturn=null;
  return void await commitRoute('library',false,true);
 case 'students':return void await navigate('students');case 'invoices':case 'overdue':initialLedger=a.kind==='overdue'?{status:'overdue'}:undefined;return void await navigate('invoices',true);case 'homework':case 'add-homework':return void await showFeature({kind:'homework',action:a.kind==='homework'?'queue':'create'},'homework');case 'review':return void await showFeature({kind:'homework',action:'detail',key:a.key,memberId:a.assignmentId},'homework');}}
 async function libraryAction(a:LibraryAction){
  if(!guard())return;
  if(a.kind==='link-class'){
   if(phase!=='ready'||disposed||!scope||route!=='library'||library.section!=='materials'||!permitted('overview'))throw Error('Раздел классов недоступен.');
   if(!a.target){await commitRoute('overview');return;}
   if(a.target.kind!=='individual'&&a.target.kind!=='group')throw Error('Класс недоступен.');
   const target=classTarget(a.target.id,a.target.kind);
   if(!target||target.isArchived)throw Error('Класс недоступен.');
   const destination={...target,tab:'materials'};
   rememberClassOrigin(destination);feature={kind:'class',target:destination};
   await commitRoute('overview',true);return;
  }
  if(a.kind==='create-template'){
   if(phase!=='ready'||disposed||!scope||scope.restricted||route!=='library'||library.section!=='materials'||!permitted('homework'))throw Error('Создание шаблонов недоступно.');
   feature={kind:'homework',action:'create-template',key:crypto.randomUUID()};
   emit();return;
  }
  if(a.kind==='retry')return refresh(true);if(a.kind==='filter'){Object.assign(library,a.patch);libraryPage=1;resetLibraryCatalog(library);}else if(a.kind==='page'){if(a.cursor){const result=cache.data[libraryCatalogKey(library)];if(!advanceLibraryCatalog(library,result,a.direction))return;}else libraryPage=Math.max(1,libraryPage+a.direction);}else if(a.kind==='select'){library.selected=a.key;}else if(a.kind==='section'){if(a.section==='interactives'&&!interactiveAvailable())throw Error('Интерактивы недоступны.');libraryUploadRequested=false;library=leaveLessonRecordings(library);library.section=a.section;pendingRecordingReturn=null;syncHistory();}else if(a.kind==='assign'){const kind=a.target.classKind;if(kind!=='individual'&&kind!=='group')throw Error('Класс недоступен.');const target=classTarget(a.target.classId,kind);if(!target||target.isArchived)throw Error('Класс недоступен.');const data=libraryCatalogData(cache.data,library) as LibraryData;const entry=libraryEntries(data).find(x=>x.kind==='task'&&x.id===a.taskId);const destination=entry&&libraryTargets(entry,data,true).find(t=>t.key===a.target.key&&t.classId===target.classId&&t.classKind===kind&&t.lessonId===a.target.lessonId);if(!destination)throw Error('Шаблон или получатель недоступен.');const key=crypto.randomUUID();if(destination.lessonId)return void await openLesson(destination.lessonId,undefined,undefined,{id:a.taskId,key,classId:target.classId,classKind:kind});feature={kind:'homework',action:'create',key,recipientId:target.classId,recipientKind:kind,templateId:a.taskId};return void await commitRoute('homework',true);}else if(a.kind==='recording-all'){library=leaveLessonRecordings(library);library.section='recordings';pendingRecordingReturn=null;}else if(a.kind==='recording-return'){const target=pendingRecordingReturn;if(!target?.lessonId)throw Error('Исходное занятие недоступно.');library=leaveLessonRecordings(library);pendingRecordingReturn=null;return openLesson(target.lessonId,lessonDays.get(target.lessonId),lessonReturn??undefined);}emit();await refresh();}
 async function finishLibraryTemplate(saved:boolean){
  if(route!=='library'||feature?.kind!=='homework'||feature.action!=='create-template')return;
  feature=null;notice='';emit();if(saved){const expected=epoch,navigation=navSerial;await refresh();if(expected===epoch&&navigation===navSerial&&route==='library'&&!feature){notice='Шаблон создан.';emit();}}
 }
 function rememberReportOrigin(){
  if(route!=='report'||reportMode!=='pupil')reportReturn={route,feature,card:studentCard};
 }
 function reportBackLabel(){
  const origin=reportReturn;
  if(origin?.route==='students')return origin.card?'К карточке ученика':'К списку учеников';
  if(origin?.route==='overview'&&origin.feature?.kind==='class')return 'К классу';
  if(origin?.route==='overview'&&origin.feature?.kind==='lesson')return 'К занятию';
  return origin&&origin.route!=='report'?'Назад':'К результатам';
 }
 async function returnFromReport(){
  if(phase!=='ready'||disposed||route!=='report'||reportMode!=='pupil'||!guard())return false;
  const back=reportReturn;reportReturn=null;reportMode='analytics';selectedReportStudent='';
  if(!back)return commitRoute('report');
  feature=back.feature;studentCard=back.card;return commitRoute(back.route,true);
 }
 async function studentAction(a:StudentAction){if(!guard())return;if(a.kind==='retry')return refresh(true);if(a.kind==='close'){studentCard=null;persist();syncHistory();emit();return refresh();}if(a.kind==='card'){studentCard=beginStudentCard(cache.data,a.membershipId,null,!!scope?.restricted) as WorkCard;studentCard.tab=a.tab??'attendance';if(scope?.restricted&&studentCard.tab==='feedback')studentCard.tab='tasks';studentCard.workSource='native';return void await commitRoute('students',true);}if(a.kind==='card-state'&&studentCard){const patch={...a.patch};delete patch.membershipId;delete patch.restricted;if(['tab','workSource','workMonth','workClass'].some(k=>k in patch)){studentCard.historyReturn=null;studentCard.workMock=undefined;studentCard.workId='';studentCard.workPage=0;}Object.assign(studentCard,patch);if(!pupilAllowedSources(studentCard.tab,!!scope?.restricted).includes(studentCard.workSource??'native')){studentCard.workSource='native';studentCard.workId='';studentCard.workPage=0;}persist();syncHistory(true);emit();return refresh();}if(a.kind==='work-mock'&&studentCard){if(studentCard.workSource!=='mocks'||scope?.restricted)throw Error('Пробник недоступен.');const member=(cache.data.students as TeacherStudentView[]|undefined)?.find(s=>s.membershipId===studentCard!.membershipId);const feed=cache.data[studentHomeworkKey(studentCard)] as {items?:{id:string;source:string;date:string;membershipId:string;programId:string;details?:{mockId?:string}}[]}|undefined;const row=feed?.items?.find(i=>i.id===a.id&&i.membershipId===studentCard!.membershipId&&i.programId===member?.programId&&i.source==='mocks');if(!row?.details?.mockId)throw Error('Пробник недоступен.');studentCard.historyReturn={workSource:studentCard.workSource,workId:studentCard.workId,workPage:studentCard.workPage,workMonth:studentCard.workMonth};studentCard.workSource='mockTasks';studentCard.workPage=0;studentCard.workId='';studentCard.workMock={id:row.details.mockId,date:row.date};emit();return refresh();}if(a.kind==='work-back'&&studentCard?.historyReturn){Object.assign(studentCard,studentCard.historyReturn);studentCard.historyReturn=null;studentCard.workMock=undefined;emit();return refresh();}
  if(a.kind==='context-route'&&studentCard){const o=studentCard.origin;return void await navigateWithContext(a.route,{origin:'student',membershipId:studentCard.membershipId,...(o&&!o.legacy?{classId:o.classId,classKind:o.classKind,lessonId:o.lessonId}:{})});}
  if(a.kind==='plan-lesson'&&studentCard){const id=studentCard.membershipId;const plan=calendarDefaultPlanSeed(calendarDay(now()),now().getTime());const candidates=[...(cache.data.classes as TeacherClassView[]|undefined??[]).filter(c=>!c.isArchived&&c.studentMembershipId===id).map(c=>({...c,kind:'individual' as const})),...(cache.data.groups as TeacherGroupClassView[]|undefined??[]).filter(g=>!g.isArchived&&g.members.some(m=>m.membershipId===id&&m.isApproved)).map(g=>({...g,kind:'group' as const}))];const o=studentCard.origin;const cls=o&&!o.legacy?candidates.find(c=>c.id===o.classId&&c.kind===o.classKind):candidates.length===1?candidates[0]:undefined;if(cls)return scheduleClass({...plan,classId:cls.id,classKind:cls.kind,memberIds:[id],repeatWeekly:false});if(!candidates.length)return scheduleLegacyPupil(id,{...plan,memberIds:[id],repeatWeekly:false});calendarDate=miniDate=plan.day;calendarMode='day';seed={...plan,memberIds:[id],repeatWeekly:false};return commitRoute('lessons',true);}
  if(a.kind==='homework-assign'&&studentCard){if(scope?.restricted||!permitted('homework')||!(cache.data.students as TeacherStudentView[]|undefined)?.some(s=>s.membershipId===studentCard!.membershipId))throw Error('Назначение недоступно.');return void await openHomework({kind:'compose',key:crypto.randomUUID(),recipientKind:'student',recipientId:studentCard.membershipId},studentCard.origin&&!studentCard.origin.legacy?{origin:'student',membershipId:studentCard.membershipId,classId:studentCard.origin.classId,classKind:studentCard.origin.classKind}:undefined);}
  if(a.kind==='homework-open'&&studentCard){if(!permitted('homework')||studentCard.workSource!=='native')throw Error('Работа недоступна.');const feed=cache.data[studentHomeworkKey(studentCard)] as {items?:Array<NativeAssignmentView&{structured?:boolean}>}|undefined;const row=feed?.items?.find(i=>i.id===a.id&&i.membershipId===studentCard!.membershipId&&i.structured===true);if(!row)throw Error('Работа недоступна.');const target=studentCard.origin?classTarget(studentCard.origin.classId,studentCard.origin.classKind):null;return void await openHomework({kind:'open',key:row.id,memberId:row.id,structured:true,readonly:Boolean(target?.isArchived)});}
  if(a.kind==='class'){const target=classTarget(a.target.classId,a.target.classKind);if(!target&&(!a.target.legacy||a.target.classKind!=='individual'||!(cache.data.students as TeacherStudentView[]|undefined)?.some(s=>s.membershipId===a.target.classId)))throw Error('Класс недоступен.');if(a.target.lessonId)return openLesson(a.target.lessonId);const destination={...a.target,...target};rememberClassOrigin(destination);feature={kind:'class',target:destination,membershipId:a.membershipId};return void await commitRoute('overview',true);}
  if(a.kind==='report'){rememberReportOrigin();selectedReportStudent=a.membershipId;reportMode='pupil';finance={...finance,tab:'analytics'};return void await commitRoute('report',true);}if(a.kind==='invoices'||a.kind==='subscriptions'){const origin=studentCard?.membershipId===a.membershipId?studentCard.origin:undefined;return void await navigateWithContext(a.kind,{origin:'student',membershipId:a.membershipId,...(origin&&!origin.legacy?{classId:origin.classId,classKind:origin.classKind,lessonId:origin.lessonId}:{})});}
  if(a.kind==='create-class'){feature={kind:'create-class'};return void await commitRoute('overview',true);}
  if(a.kind==='archive'){if(scope?.restricted)throw Error('Нет разрешения.');const student=(cache.data.students as TeacherStudentView[]|undefined)?.find(s=>s.membershipId===a.membershipId);if(!student)throw Error('Ученик недоступен.');await raw('teacher/students/'+encodeURIComponent(student.membershipId)+'/archive',{method:'POST'});studentCard=null;persist();syncHistory(true);invalidateTeacherKeys(cache,['students']);homeReader?.invalidate(['students']);return refresh();}
  throw Error('Действие ещё не подключено.');
 }
 async function openStudentFromClass(membershipId:string,origin:{classId:string;classKind:'individual'|'group';lessonId?:string;tab?:string;legacy?:boolean},tab:Card['tab']='attendance'){if(!guard())return false;studentCard=beginStudentCard(cache.data,membershipId,origin,!!scope?.restricted) as WorkCard;studentCard.tab=scope?.restricted&&tab==='feedback'?'tasks':tab;studentCard.workSource='native';if(!origin.legacy){studentCard.classFilter=origin.classKind+':'+origin.classId;studentCard.workClass=origin.classKind+'~'+origin.classId;}if(origin.lessonId){const lesson=findLesson(origin.lessonId);if(lesson)studentCard.month=calendarDay(lesson.lessonAt).slice(0,7);}return commitRoute('students',true);}
 async function financeAction(a:FinanceAction){if(!scope?.financeRead)throw Error('Нет разрешения.');if(a.kind==='retry')return refresh(true);if(a.kind==='retry-payments')return loadPayments(true);if(a.kind==='period'){Object.assign(finance,a.patch);emit();return;}if(a.kind==='invoice'){initialInvoiceId=a.id;await readKey('invoicePayments:'+a.id);emit();return;}if(a.route==='pupil-report'){if(phase!=='ready'||disposed||!guard())return;rememberReportOrigin();reportMode='pupil';selectedReportStudent='';return void await commitRoute('report',true);}if(a.route==='calendar')return void await navigate('lessons');if(a.route==='analytics'){reportMode='analytics';selectedReportStudent='';return void await navigate('report',true);}if(!guard())return;const requested=(a as typeof a&{ledger?:LedgerContext}).ledger;const verified=requested&&(requested.classId||requested.membership||requested.lessonId)?await validateContext({origin:requested.lessonId?'lesson':requested.classId?'class':'student',classId:requested.classId,classKind:requested.classKind,membershipId:requested.membership,lessonId:requested.lessonId}):null;if(!guard())return;initialInvoiceId=a.invoiceId;createInvoice=!!a.create;initialLedger=requested?{membership:verified?.membershipId,classId:verified?.classId,classKind:verified?.classKind,lessonId:verified?.lessonId,status:requested.status}:undefined;return void await commitRoute(a.route,true,false,verified);}
 async function write(command:TeacherWrite){const expected=epoch;ensureScope(expected);if(command.path.startsWith('tuition-invoices')||command.path.startsWith('subscriptions/')||command.path.startsWith('finance/class-prices/')){if(!scope?.financeWrite)throw Error('Нет разрешения на изменение финансов.');}
  if(command.path.startsWith('students/')&&(command.path.endsWith('/edit')||command.path.endsWith('/feedback'))&&scope?.restricted)throw Error('Нет разрешения.');
  if(command.path==='students'&&scope?.restricted)throw Error('Нет разрешения.');
  if(!/^[a-z][a-z0-9/-]*$/i.test(command.path)||command.path.includes('..'))throw Error('Недопустимый путь записи.');
  const receipt=command.mode==='direct'?await raw('teacher/'+command.path,{method:command.method??'POST',body:Object.keys(command.body).length?command.body:undefined}):await performTeacherMutation(cache,command.kind,()=>command.body,(body:Record<string,unknown>)=>raw('teacher/'+command.path,{method:'POST',body}));
  ensureScope(expected);const keys=[...command.keys];if(keys.includes('nativeAssignments')||keys.includes('assignments'))keys.push(...[...new Set([...Object.keys(cache.data),...Object.keys(cache.inflight)])].filter(k=>/^(groupHomework:|classHomework:|lessonHomework:|studentHomework:|studentHistory:)/.test(k)));
  invalidateTeacherKeys(cache,keys);if(keys.some(k=>['materials','nativeTasks','libraryFolders','classMaterialLinks','lessonMaterialLinks','topicMaterialLinks','topicTaskLinks','classes','groups','students','lessons'].includes(k))){resetLibraryCatalog(library);libraryPage=1;}homeReader?.invalidate(keys);emit();return receipt;
 }
 async function savePlan(c:PlanCommand){await write({kind:c.kind,path:c.path,body:c.candidate as unknown as Record<string,unknown>,keys:['lessons',...(c.kind==='lesson'?['nativeAssignments']:c.kind==='scheduleApply'?['scheduleRules','lessonTopicSets']:[])]});}
 async function upload(draft:UploadDraft){const expected=epoch;ensureScope(expected);await browser.fresh();const token=ensureScope(expected).accessToken;const receipt=await uploadProtectedFile(apiOrigin,token,{...draft},requestFetch);ensureScope(expected);if(typeof receipt?.id!=='string'||!receipt.id)throw Error('Сервер не подтвердил файл. Повторите с прежними данными.');invalidateTeacherKeys(cache,['materials']);library.selected='material:'+receipt.id;library.kind='file';library.query='';library.programId='';library.folderId='';libraryPage=1;resetLibraryCatalog(library);emit();return receipt;}
 async function readProtectedBlob(id:string,signal?:AbortSignal):Promise<Blob>{
  const expected=epoch;ensureScope(expected);const requestSignal=AbortSignal.any([life.signal,...(signal?[signal]:[]),AbortSignal.timeout(20000)]);
  await browser.fresh();const token=ensureScope(expected).accessToken;requestSignal.throwIfAborted();
  const blob:Blob=await fetchProtectedFile(apiOrigin,token,id,false,(input:RequestInfo|URL,init?:RequestInit)=>requestFetch(input,{...init,credentials:'omit',redirect:'error',signal:requestSignal}));
  ensureScope(expected);requestSignal.throwIfAborted();return blob;
 }
 async function readBoardPreview(id:string,signal:AbortSignal):Promise<Blob|null>{
  if(!validBoardId(id)||route!=='boards'||!permitted('boards'))return null;
  const expected=epoch,requestSignal=AbortSignal.any([life.signal,signal,AbortSignal.timeout(12000)]),limit=49152;
  ensureScope(expected);await browser.fresh();const token=ensureScope(expected).accessToken;requestSignal.throwIfAborted();
  const response=await requestFetch(apiOrigin+boardApiPath('teacher/'+personalBoardPath+'/'+id+'/preview'),{
   cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:requestSignal,headers:{Authorization:'Bearer '+token,Accept:'image/jpeg'}
  });
  if(response.status===401){
   void response.body?.cancel().catch(()=>{});
   ensureScope(expected);requestSignal.throwIfAborted();
   if(route==='boards')end('Сессия завершилась. Войдите ещё раз.');
   return null;
  }
  const reader=response.body?.getReader();
  if(!reader)return null;
  try{
   ensureScope(expected);requestSignal.throwIfAborted();
   if(!response.ok||response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='image/jpeg'||
      Number(response.headers.get('Content-Length'))>limit)return null;
   const bytes=new Uint8Array(limit);let size=0;
   while(true){
    const part=await reader.read();if(part.done)break;
    if(size+part.value.byteLength>limit)return null;
    bytes.set(part.value,size);size+=part.value.byteLength;
   }
   ensureScope(expected);requestSignal.throwIfAborted();
   if(route!=='boards'||size<4||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)return null;
   return new Blob([bytes.subarray(0,size)],{type:'image/jpeg'});
  }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
 }
 async function practiceImportPackage(file:File,plan:string|null,signal:AbortSignal,kind:'import'|'metadata'|'source'|'placements'='import',descriptor?:File):Promise<unknown>{
  const primary='https://arthur200014-testing-hosting-8c4e.twc1.net',source=kind==='source',metadata=kind==='metadata';
  if(route!=='practice'||!permitted('practice')||scope?.role!=='owner'||apiOrigin!==primary||location.origin!==primary||
     !(file instanceof File)||!file.size||file.size>(source?16:8)*1024*1024||source&&(!(descriptor instanceof File)||!descriptor.size||descriptor.size>65536)||!source&&descriptor!==undefined||plan!==null&&!/^\d{9,14}:[a-f0-9]{64}:[a-f0-9]{64}:[a-f0-9]{64}$/.test(plan))
    throw Error('Импорт недоступен.');
  const expected=epoch,requestSignal=AbortSignal.any([life.signal,signal,AbortSignal.timeout(plan===null?(source?70000:50000):250000)]);
  ensureScope(expected);await browser.fresh();const token=ensureScope(expected).accessToken;requestSignal.throwIfAborted();
  if(scope?.role!=='owner'||route!=='practice')throw Error('Раздел закрыт.');
  const form=new FormData();form.append('file',file,source?'original.pdf':'practice.zip');if(source)form.append('descriptor',descriptor!,'source.json');
  const headers:Record<string,string>={Authorization:'Bearer '+token,Accept:'application/json'};
  if(plan!==null)headers['X-Practice-Plan']=plan;if(metadata)headers['Content-Type']='application/zip';
  const response=await requestFetch(apiOrigin+boardApiPath('teacher/practice/'+(metadata?'bank-metadata':source?'import/source':kind==='placements'?'import/placements':'import')+'/'+(plan===null?'plan':'apply')),{method:'POST',
    cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:requestSignal,headers,body:metadata?file:form});
  ensureScope(expected);requestSignal.throwIfAborted();
  if(response.status===401){void response.body?.cancel().catch(()=>{});end('Сессия завершилась. Войдите ещё раз.');throw Error('Сессия завершилась.');}
  if(!response.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')||
     Number(response.headers.get('Content-Length'))>(metadata?524288:16384)){void response.body?.cancel().catch(()=>{});throw Error('Сервер не подтвердил операцию.');}
  const reader=response.body?.getReader();if(!reader)throw Error('Сервер не подтвердил операцию.');
  const bytes=new Uint8Array(metadata?524288:16384);let size=0;
  try{while(true){const part=await reader.read();if(part.done)break;if(size+part.value.byteLength>bytes.length)throw Error('Сервер не подтвердил операцию.');bytes.set(part.value,size);size+=part.value.byteLength;}}
  finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
  ensureScope(expected);requestSignal.throwIfAborted();if(route!=='practice'||scope?.role!=='owner')throw Error('Раздел закрыт.');
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)));
  if(!response.ok){const code=typeof value?.code==='string'&&/^PRACTICE_[A-Z_]{1,100}$/.test(value.code)?' ('+value.code+')':'';
    throw Error('Импорт не подтверждён'+code+'.');}
  return value;
 }
 async function practiceAuditExport(signal:AbortSignal,fingerprints=false,quality=false,typed?:{tasks:TypedProofTask[];read:TypedProofReader;statements?:boolean;images?:boolean},sourceRecovery=false):Promise<Blob>{
  const primary='https://arthur200014-testing-hosting-8c4e.twc1.net';
  if(Number(fingerprints)+Number(quality)+Number(sourceRecovery)>1||typed&&(fingerprints||quality||sourceRecovery||!typed.tasks.length||typed.tasks.length>25)||route!=='practice'||!permitted('practice')||scope?.role!=='owner'||apiOrigin!==primary||location.origin!==primary)throw Error('Аудит недоступен.');
  const expected=epoch,workspace=scope.workspaceId,requestSignal=AbortSignal.any([life.signal,signal,AbortSignal.timeout(100000)]);
  ensureScope(expected);await browser.fresh();const token=ensureScope(expected).accessToken;requestSignal.throwIfAborted();
  if(scope?.role!=='owner'||route!=='practice')throw Error('Раздел закрыт.');
  const path=typed?(typed.images?'teacher/practice/bank-metadata/typed-proof-export?statements=with-images':typed.statements?'teacher/practice/bank-metadata/typed-proof-export?statements=true':'teacher/practice/bank-metadata/typed-proof-export'):sourceRecovery?'teacher/practice/import/audit?sourceRecovery=true':fingerprints?'teacher/practice/import/fingerprints':quality?'teacher/practice/import/audit?quality=true':'teacher/practice/import/audit';
  const response=await requestFetch(apiOrigin+boardApiPath(path),{method:typed?'POST':'GET',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:requestSignal,
    headers:typed?{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json'}:{Authorization:'Bearer '+token,Accept:'application/x-ndjson'},
    ...(typed?{body:JSON.stringify({tasks:typed.tasks})}:{})});
  ensureScope(expected);requestSignal.throwIfAborted();if(response.status===401){void response.body?.cancel().catch(()=>{});end('Сессия завершилась. Войдите ещё раз.');throw Error('Сессия завершилась.');}
  const blob=typed?await typed.read(response,workspace,requestSignal,typed.tasks):await readPracticeAuditResponse(response,workspace,requestSignal,fingerprints,quality,sourceRecovery);ensureScope(expected);requestSignal.throwIfAborted();
  if(scope?.role!=='owner'||route!=='practice')throw Error('Раздел закрыт.');return blob;
 }
 async function readPracticeAsset(asset:AssetRef,signal:AbortSignal){
  const requestRoute=route;if(!(route==='practice'&&permitted('practice')||(route==='homework'||route==='overview'&&feature?.kind==='lesson')&&permitted('homework')))throw Error('Рисунок недоступен.');
  const path='teacher/'+practiceAssetPath(asset),expected=epoch,requestSignal=AbortSignal.any([life.signal,signal,AbortSignal.timeout(20000)]);
  ensureScope(expected);await browser.fresh();const token=ensureScope(expected).accessToken;requestSignal.throwIfAborted();
  const response=await requestFetch(apiOrigin+boardApiPath(path),{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:requestSignal,headers:{Authorization:'Bearer '+token,Accept:practiceAssetAccept(asset.attachment)}});
  ensureScope(expected);
  if(response.status===401){void response.body?.cancel().catch(()=>{});end('Сессия завершилась. Войдите ещё раз.');throw Error('Сессия завершилась.');}
  const blob=await readPracticeMediaResponse(response,requestSignal,asset.assetId,asset.attachment??false);ensureScope(expected);requestSignal.throwIfAborted();if(route!==requestRoute)throw Error('Раздел закрыт.');return blob;
 }
 async function readStudioMedia(target:{kind:'file';fileId:string;sha256:string}|{kind:'session';sessionId:string;blockId:string},type:StudioMediaType,signal:AbortSignal){
  const path=target.kind==='file'&&validStudioMediaId(target.fileId)&&/^[a-f0-9]{64}$/.test(target.sha256)?'teacher/files/'+target.fileId+'/content':
   target.kind==='session'&&validStudioMediaId(target.sessionId)&&validStudioMediaBlock(target.blockId)?'teacher/studio/sessions/'+target.sessionId+'/blocks/'+target.blockId+'/content':null;
  if(!path)throw Error('Материал недоступен.');
  const expected=epoch,requestSignal=AbortSignal.any([life.signal,signal,AbortSignal.timeout(20000)]);
  ensureScope(expected);await browser.fresh();const token=ensureScope(expected).accessToken;requestSignal.throwIfAborted();
  const response=await requestFetch(apiOrigin+boardApiPath(path),{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:requestSignal,headers:{Authorization:'Bearer '+token}});
  ensureScope(expected);
  if(response.status===401){void response.body?.cancel().catch(()=>{});end('Сессия завершилась. Войдите ещё раз.');throw Error('Сессия завершилась.');}
  const blob=await readStudioMediaResponse(response,type,requestSignal,target.kind==='file'?target.sha256:undefined);
  ensureScope(expected);requestSignal.throwIfAborted();return blob;
 }
 const readHomeworkAttachment:HomeworkAttachmentReader=async(assignment,attachment,signal)=>{
  if(!validStudioMediaId(assignment)||!validStudioMediaId(attachment.id)||attachment.state!=='sealed'||!/^[a-f0-9]{64}$/.test(attachment.sha256))throw Error('Вложение недоступно.');
  const expected=epoch,requestSignal=AbortSignal.any([life.signal,signal,AbortSignal.timeout(20000)]);
  ensureScope(expected);await browser.fresh();const token=ensureScope(expected).accessToken;requestSignal.throwIfAborted();
  const response=await requestFetch(apiOrigin+boardApiPath('teacher/homework/native/assignments/'+assignment+'/attachments/'+attachment.id+'/content'),{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:requestSignal,headers:{Authorization:'Bearer '+token}});
  ensureScope(expected);
  if(response.status===401){void response.body?.cancel().catch(()=>{});end('Сессия завершилась. Войдите ещё раз.');throw Error('Сессия завершилась.');}
  const blob=await readStudioMediaResponse(response,attachment.contentType,requestSignal,attachment.sha256);
  ensureScope(expected);requestSignal.throwIfAborted();return blob;
 };
 const homeworkAttachments={list:(id:string,signal:AbortSignal)=>{if(!validStudioMediaId(id))throw Error("Вложение недоступно.");return authorizedRequest("homework/native/assignments/"+id+"/attachments",{signal});},read:readHomeworkAttachment};
 async function download(id:string,name:string){const blob=await readProtectedBlob(id);const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name||'файл';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function openRecordings(context:RecordingContext){const target=classTarget(context.classId,context.classKind);const lesson=findLesson(context.lessonId);if(!target||!lesson||!belongs(lesson,target))throw Error('Исходное занятие недоступно.');library=beginLessonRecordings(cache.data,library,{id:context.classId,kind:context.classKind},context.lessonId);pendingRecordingReturn={...target,lessonId:lesson.id};return navigate('library',true);}
 const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>listeners.delete(fn);};
 // Background Telegram revision refresh is never a route transition or a discard prompt.
 async function syncCabinet(view:string){
  if(phase!=='ready'||disposed||view!==route||historyBusy||[...departureGuards].some(([fn,safe])=>!safe||!fn())||feature||studentCard||homePlanSeed||seed||createInvoice||initialInvoiceId||!['home','overview','students','lessons','homework','results','invoices','subscriptions','report'].includes(view)||document.querySelector('dialog[open],[contenteditable="true"]:focus,input:focus,textarea:focus,[aria-expanded="true"][role="combobox"]'))return false;
  const expected=epoch;await refresh(true);return expected===epoch&&view===route;
 }
 const enginePort=()=>({origin:apiOrigin,getToken:()=>session?.accessToken??null,
  fresh:async()=>{const expected=epoch;ensureScope(expected);await browser.fresh();ensureScope(expected);},epoch:()=>epoch,subscribe,getSnapshot:()=>snapshot,
  request:authorizedRequest,readKey,readLesson,readStudioMedia,download,write,invalidate,registerLeaveGuard,openLesson,openRecordings,showFeature,refresh,syncCabinet});
 async function openHomework(intent:{kind:'compose'|'open';key?:string;memberId?:string;structured?:boolean;readonly?:boolean;recipientKind?:'student'|'individual'|'group';recipientId?:string;templateId?:string},requestedContext?:TeacherContext){
  if(intent.kind==='open'&&!intent.key)throw Error('Работа недоступна.');
  const f:FeatureSelection={kind:'homework',action:intent.kind==='open'?'detail':'create',key:intent.key,memberId:intent.memberId,structured:intent.structured,readonly:intent.readonly,recipientKind:intent.recipientKind,recipientId:intent.recipientId,templateId:intent.templateId};
  const inferred=requestedContext??(intent.kind==='compose'&&intent.recipientId?(intent.recipientKind==='student'?{origin:'student' as const,membershipId:intent.recipientId}:intent.recipientKind?{origin:'class' as const,classId:intent.recipientId,classKind:intent.recipientKind}:undefined):undefined);
  if(!inferred)return showFeature(f,'homework');
  if(!guard())return false;admission('homework');const previous=currentAddress(),verified=await validateContext(inferred);if(!guard())return false;
  contextOrigin=previous;feature=f;return commitRoute('homework',true,false,verified);
 }
 return {getSnapshot:()=>snapshot,subscribe,enginePort,openHomework,start:restore,retry(){return phase==='ready'?refresh(true):restore();},navigate,logout,dispose(){if(!disposed){if(routeHistory)window.removeEventListener('popstate',onPop);browser.stop();reset();disposed=true;listeners.clear();}},startTeacherSession,enterTeacherSession:(s:Session)=>enter(s),navigateWithContext,returnFromContext,clearContext,publicWrite,scopeKey:()=>scope?scope.workspaceId+':'+scope.teacherId:'signed-out:'+epoch,canCommit:()=>!disposed&&phase!=='ready',setGuard(fn:(()=>boolean)|null){departureGuards.clear();if(fn)departureGuards.set(fn,false);},registerLeaveGuard,homeAction,loadHomePlan,finishHomePlan,calendarAction,libraryAction,finishLibraryTemplate,studentAction,financeAction,reportBackLabel,returnFromReport,write,savePlan,refresh,upload,download,readProtectedBlob,readBoardPreview,readPracticeAsset,practiceImportPackage,practiceAuditExport,readStudioMedia,readHomeworkAttachment,homeworkAttachments,reminderApi,readReportExport,recordingSource:async(id:string)=>{const value=await request('recordings/'+encodeURIComponent(id)+'/source') as {url?:string};if(typeof value?.url!=='string')throw Error('Источник недоступен.');return value.url;},openRecordings,openLesson,readLesson,rememberLesson,returnFromLesson,returnFromClass,classBackLabel,openClassPage,scheduleClass,scheduleLegacyPupil,openStudentFromClass,showFeature,invalidate,authorizedRequest,authorizedMutation,typedReads,typedWrites,consumeCalendarSeed(){seed=null;emit();},consumeLibraryUploadRequest(){if(libraryUploadRequested){libraryUploadRequested=false;emit();}},consumeInvoiceSeed(){createInvoice=false;emit();},selectReportStudent(id:string){if((cache.data.students as TeacherStudentView[]|undefined)?.some(s=>s.membershipId===id)){selectedReportStudent=id;emit();}},featureRead:readKey,featureRequest:request,endSession:end};
}
export type TeacherCabinetController=ReturnType<typeof createTeacherCabinetController>;
