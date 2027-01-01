import type {Task,PracticeTransport} from '../../shared/practice/practice-api';
import type {HomeworkAttachmentReader} from '../../shared/homework/attachments';
import {validStudioMediaId} from '../../shared/studio/media-binary';
import {createNumericReviewApi,numericReviewError,type AssistantRequest} from './numeric-review-api';
import type {
  NativeAssignmentView, NativeTaskView, TeacherClassView, TeacherGroupClassView, TeacherStudentView,
  TeacherHomeworkAssignmentView, TeacherHomeworkCatalogView, TeacherHomeworkSubmissionView, ProgramLookup,
} from '../../../../../contracts/teacher-read.generated';
// @ts-expect-error Reuse the current grouping, assignment and deadline contracts.
import {homeworkCards, homeworkAudienceOptions, homeworkPrompt} from '../../../../../teacher-homework.mjs';
// @ts-expect-error Reuse the current deadline classification.
import {nativeHomeworkDeadlineStatus} from '../../../../../homework-deadline.mjs';
// @ts-expect-error Reuse current teacher resource/cache semantics.
import {loadTeacherKey, invalidateTeacherData, invalidateTeacherKeys} from '../../../../../teacher-data.mjs';

export const stages = [
  {id:'waiting', name:'Назначено', description:'Ожидает сдачи'},
  {id:'review', name:'Сдано к проверке', description:'Сдано, но ещё не оценено'},
  {id:'checked', name:'Проверено', description:'Оценённые работы и внешние сдачи'},
] as const;
export type Stage = typeof stages[number]['id'];
export type Scope = TeacherHomeworkStageTab | 'templates' | 'external' | 'history';
type TeacherHomeworkStageTab = 'all' | Stage;
export type Intent = {key:string;kind:'open';memberId?:string;eventId?:string;structured?:boolean;readonly?:boolean} | {key:string;kind:'compose';recipientId?:string;recipientKind?:RecipientKind;templateId?:string};
export type HomeworkRouteIntent=Intent|{key:string;kind:'create-template'};
export type RecipientKind = 'student'|'individual'|'group';
export type HomeworkLessonScope={lessonId:string;classId:string|null;classKind:'individual'|'group'|null;memberIds:readonly string[];writable:boolean};
export type Audience = {id:string;label:string;memberIds:string[];programId:string;disabled:boolean;reason?:string};
export type HomeworkData = {
  students:TeacherStudentView[]; classes:TeacherClassView[]; groups:TeacherGroupClassView[];
  nativeAssignments:NativeAssignmentView[]; nativeTasks:NativeTaskView[];
  assignments:TeacherHomeworkAssignmentView[]; catalog:TeacherHomeworkCatalogView[]; submissions:TeacherHomeworkSubmissionView[]; programs:ProgramLookup[];
};
type NativeRow = NativeAssignmentView & {source:'native';key:string};
type ExternalRow = TeacherHomeworkAssignmentView & {source:'external';key:string;title:string};
export type WorkRow = (NativeRow|ExternalRow) & {name:string;status:'late'|'working'|'waiting'|'review'|'checked'|'external-complete';completedLate:boolean};
export type Card = {key:string;title:string;label:string;source:'native'|'external';rows:WorkRow[];late:number;submitted:number;review:number;stage:Stage;date:string};
export type TaskBlock = {prompt:string;links:string[]};
export type Draft = {
  id:string; recipientKind:RecipientKind; recipientId:string; mode:'new'|'template'|'external'|'bank'; title:string; tasks:TaskBlock[];
  selectedId:string; deadlineHours:24|48|72; bankItems?:Task[]; bankPoints?:Record<string,number>; variantMode?:'same'|'equivalent'; deadlineAtLocal?:string; policy?:HomeworkPolicy; rubricVersion?:number|null; lessonMemberIds?:string[]; bulkMemberIds?:string[];
};
export type SavedBankSet = NativeTaskView & {supersedesTaskId?:string|null;isCurrent?:boolean;canEdit?:boolean};
export type BankSetDraft={id:string;programId:string;title:string;bankItems:Task[];bankPoints:Record<string,number>;policy:HomeworkPolicy;supersedesTaskId?:string};
export type HomeworkPolicy={timerMinutes?:number;allowLate:boolean;allowResubmission:boolean;reveal:'afterSubmission'|'afterGrading'|'afterDeadline'|'never'};
export const defaultPolicy:HomeworkPolicy={allowLate:true,allowResubmission:false,reveal:'afterGrading'};
export const isLinkedBankTask=(t:Task)=>t.exam==='ОГЭ'&&t.number>=1&&t.number<=5;
type LinkedMetadata=Task&{stimulusId?:string|null;stimulusPosition?:number|null;provider?:string|null;providerId?:string|null};
const groupError='Задания ОГЭ 1–5 должны быть полным комплектом в исходном порядке.';
function identity(t:Task){const x=t as LinkedMetadata;return x.stimulusId??x.familyId??'';}
function provider(t:Task){const x=t as LinkedMetadata;return x.providerId??x.provider??'';}
export function bankUnits(items:Task[]):Task[][]{
 const units:Task[][]=[],seen=new Set<string>();
 for(let i=0;i<items.length;){
  const first=items[i];if(!isLinkedBankTask(first)){units.push([first]);i++;continue;}
  const group=items.slice(i,i+5),key=JSON.stringify([provider(first),identity(first)]);
  if(group.length!==5||!identity(first)||seen.has(key)||group.some((t,n)=>{
   const m=t as LinkedMetadata;
   return !isLinkedBankTask(t)||t.number!==n+1||identity(t)!==identity(first)||provider(t)!==provider(first)||m.stimulusPosition!=null&&m.stimulusPosition!==n+1;
  }))throw Error(groupError);
  seen.add(key);units.push(group);i+=5;
 }
 return units;
}
const profileSelectionExams=new Set(['ЕГЭ (профильный уровень)','ЕГЭ (профильный уровень, сборник Ященко 2027)']);
export function sameBankSelectionTrack(a:string,b:string){return a===b||profileSelectionExams.has(a)&&profileSelectionExams.has(b);}
export function validateBankItems(items:Task[]){
 if(items.some(t=>t.placementId))throw Error('Это задание 2027 доступно в Практике, но пока не поддерживается в домашней работе.');
 if(!items.length||items.length>50||!['ЕГЭ (профильный уровень)','ЕГЭ (базовый уровень)','ОГЭ','ЕГЭ (профильный уровень, сборник Ященко 2027)','ЕГЭ (профильный уровень, 2027)'].includes(items[0].exam)||new Set(items.map(t=>t.id)).size!==items.length||items.some(t=>!sameBankSelectionTrack(t.exam,items[0].exam)||t.subject!=='Математика'||!Number.isSafeInteger(t.revision)||t.revision<1))throw Error('Выберите от 1 до 50 разных задач одного экзамена.');
 bankUnits(items);
}
export function editBankUnit(items:Task[],points:Record<string,number>,id:string,replacement:Task[]=[]){
 const units=bankUnits(items),index=units.findIndex(unit=>unit.some(t=>t.id===id));
 if(index<0)throw Error('Выберите задачу для замены.');
 const old=units[index];
 if(replacement.length&&(replacement.length!==old.length||replacement.some((t,n)=>t.number!==old[n].number||t.exam!==old[n].exam)))throw Error('Выберите задачи тех же номеров.');
 const next=units.flatMap((unit,i)=>i===index?replacement:unit);
 if(next.length)validateBankItems(next);
 const weights={...points};old.forEach(t=>delete weights[t.id]);
 replacement.forEach((t,n)=>{const weight=points[old[n].id];if(weight!=null)weights[t.id]=weight;});
 return {items:next,points:weights};
}
export function bankPayload(draft:Pick<Draft,'mode'|'bankItems'|'bankPoints'|'policy'>){
 if(draft.mode!=='bank')return {};
 const items=draft.bankItems??[];validateBankItems(items);
 const policy=draft.policy??defaultPolicy;
 if(policy.timerMinutes!=null&&(!Number.isInteger(policy.timerMinutes)||policy.timerMinutes<1||policy.timerMinutes>1440))throw Error('Таймер от 1 до 1440 минут.');
 return {items:items.map(t=>{const points=draft.bankPoints?.[t.id];if(points!=null&&(!Number.isInteger(points)||points<1||points>10))throw Error('Максимум баллов за задачу от 1 до 10.');return {taskId:t.id,revision:t.revision,...(points!=null?{maxPoints:points}:{})};}),policy};
}
export function deadlinePayload(draft:Draft,now=Date.now(),structured=draft.mode==='bank'){
 if(structured&&draft.deadlineAtLocal){
  const stamp=Date.parse(draft.deadlineAtLocal);
  if(!Number.isFinite(stamp)||stamp<=now||localDate(new Date(stamp))!==draft.deadlineAtLocal)throw Error('Выберите дату и время сдачи в будущем.');
  return {deadlineAt:new Date(stamp).toISOString()};
 }
 return {deadlineHours:draft.deadlineHours};
}
export function bankSetPayload(data:HomeworkData,draft:BankSetDraft){
 const title=draft.title.trim();if(!title||title.length>200)throw Error('Укажите название набора (до 200 символов).');
 if(!data.programs.some(p=>p.id===draft.programId))throw Error('Выберите доступную программу.');
 if(draft.supersedesTaskId){const source=data.nativeTasks.find(t=>t.id===draft.supersedesTaskId) as SavedBankSet|undefined;
  if(!source?.structured||source.isCurrent===false||source.canEdit!==true||source.programId!==draft.programId)throw Error('Версия набора недоступна для изменения. Обновите список.');}
 return {programId:draft.programId,title,prompt:'Набор из банка задач · '+draft.bankItems.length+' заданий',...bankPayload({mode:'bank',bankItems:draft.bankItems,bankPoints:draft.bankPoints,policy:draft.policy}),...(draft.supersedesTaskId?{supersedesTaskId:draft.supersedesTaskId}:{})};
}
export function equivalentAssignmentError(error:unknown){
 const code=(error as {code?:unknown}|null)?.code;
 return code==='equivalent_metadata_missing'?'У выбранных задач нет проверенных метаданных для равнозначных вариантов. Выберите другие задачи или одинаковый вариант.':code==='insufficient_equivalent_tasks'?'В банке недостаточно равнозначных задач для всех получателей. Выберите другие фильтры или одинаковый вариант.':code==='equivalent_selection_limit'?'Слишком большой набор для персонального подбора. Уменьшите число задач или получателей.':undefined;
}
export type AdminDraft =
  | {id:string;kind:'catalog';programId:string;taskNumber:string;name:string;url:string}
  | {id:string;kind:'template';programId:string;title:string;prompt:string}
  | {id:string;kind:'native-bulk'|'external-bulk';taskId:string;membershipIds:string[];deadlineHours:number;assignedAt:string;rubricVersion?:number|null};
type AdminOperation={path:string;body:Record<string,unknown>;affected:string[]};
export function adminOperation(data:HomeworkData,draft:AdminDraft,restricted:boolean):AdminOperation {
  if(restricted)throw Error('Дополнительные назначения доступны только в полном кабинете преподавателя.');
  if(draft.kind==='catalog'||draft.kind==='template'){
    if(!data.programs.some(program=>program.id===draft.programId))throw Error('Выберите доступную программу.');
    if(draft.kind==='template'){
      const title=draft.title.trim(), prompt=draft.prompt.trim();
      if(!title||title.length>200||!prompt||prompt.length>10000)throw Error('Заполните название (до 200) и условие (до 10 000 символов).');
      return {path:'homework/native/tasks',body:{programId:draft.programId,title,prompt},affected:['nativeTasks']};
    }
    const taskNumber=Number(draft.taskNumber), name=draft.name.trim(), url=draft.url.trim();
    if(!/^\d{1,4}$/.test(draft.taskNumber)||!Number.isInteger(taskNumber)||taskNumber<1||taskNumber>1000||!name||name.length>200)
      throw Error('Укажите номер задания от 1 до 1000 и название до 200 символов.');
    let link:URL;
    try{link=new URL(url);}catch{throw Error('Укажите полный адрес HTTPS.');}
    if(link.protocol!=='https:'||link.username||link.password||url.length>2048)throw Error('Укажите полный адрес HTTPS без пароля, не длиннее 2 048 символов.');
    return {path:'homework/catalog',body:{programId:draft.programId,taskNumber,name,url},affected:['catalog']};
  }
  const external=draft.kind==='external-bulk';
  const work=external?data.catalog.find(t=>t.id===draft.taskId&&t.isActive):data.nativeTasks.find(t=>t.id===draft.taskId);
  const membershipIds=[...new Set(draft.membershipIds)].sort();
  if(!work||!membershipIds.length||membershipIds.length>100||membershipIds.length!==draft.membershipIds.length||
     membershipIds.some(id=>!data.students.some(s=>s.membershipId===id&&s.programId===work.programId)))
    throw Error('Выберите от 1 до 100 учеников той же программы, что и задание.');
  if(![24,48,72].includes(draft.deadlineHours))throw Error('Выберите срок сдачи.');
  const body:Record<string,unknown>={membershipIds,deadlineHours:draft.deadlineHours};
  if(external){
    const stamp=Date.parse(draft.assignedAt);
    if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(draft.assignedAt)||!Number.isFinite(stamp)||localDate(new Date(stamp))!==draft.assignedAt)
      throw Error('Укажите дату и время назначения.');
    return {path:'homework/assignments',body:{...body,catalogItemId:draft.taskId,assignedAt:new Date(stamp).toISOString()},affected:['assignments']};
  }
  return {path:'homework/native/assignments',body:{...body,taskId:draft.taskId,...rubricPin(draft.rubricVersion)},affected:['nativeAssignments']};
}
export function localDate(value=new Date()) {
  return new Date(value.getTime()-value.getTimezoneOffset()*60_000).toISOString().slice(0,16);
}
type Interrupted = Error & {retrySameRequest?:boolean;status?:number};
type PendingCompose = {conflicting:boolean; createdTaskId?:string; assignedAt?:string; draftFingerprint:string; memberIds:string[]; confirmationMissing?:boolean};
type ReaderState={restrictedPilot:boolean;data:Record<string,unknown>;loadedAt:Record<string,number>;inflight:Record<string,Promise<void>>;generation:number;keyVersions:Record<string,number>;loadErrors:Record<string,unknown>};
export type HomeworkSnapshot={data:HomeworkData;status:'loading'|'ready'|'error';unavailable:string[];cards:Card[]};
type Mutation=(kind:string,path:string,build:()=>Record<string,unknown>)=>Promise<unknown>;
type Options={
  scopeId:string;restricted:boolean;canAssignPupils?:boolean;request:(path:string)=>Promise<unknown>;mutate:Mutation;
  invalidate?:(keys:string[])=>void;now?:()=>number;lesson?:HomeworkLessonScope;assistantRequest?:AssistantRequest;attachmentReader?:HomeworkAttachmentReader;bankTransport?:PracticeTransport;
};

export function projectCards(data:HomeworkData, now=Date.now()):Card[] {
  const pupils = new Map(data.students.map(s=>[s.membershipId,s.studentName]));
  const raw = homeworkCards(data,now) as (Omit<Card,'rows'|'stage'|'late'|'review'|'date'> & {rows:(NativeRow|ExternalRow)[]})[];
  return raw.map(card => {
    const rows = card.rows.map((row):WorkRow=>{
      const deadline=nativeHomeworkDeadlineStatus(row,now);
      const status = row.submittedAt ? row.source==='external' ? 'external-complete' : row.scorePercent==null ? 'review' : 'checked' :
        deadline.key==='overdue' ? 'late' : row.source==='external' && row.status==='in_progress' ? 'working' : 'waiting';
      return {...row,name:pupils.get(row.membershipId)||'Ученик',status,completedLate:deadline.key==='submitted-late'};
    });
    const review=rows.filter(r=>r.status==='review').length;
    const pending=rows.filter(r=>!r.submittedAt);
    const date= pending.map(r=>r.deadlineAt).sort()[0]||rows.map(r=>r.submittedAt||r.assignedAt).sort().at(-1)||'';
    const stage:Stage = review ? 'review' : pending.length ? 'waiting' : 'checked';
    return {...card, rows,review, stage,date,late:rows.filter(r=>r.status==='late').length};
  }).sort((a,b)=>a.stage==='waiting'&&b.stage==='waiting'
      ? Number(Boolean(b.late))-Number(Boolean(a.late)) || a.date.localeCompare(b.date) : b.date.localeCompare(a.date));
}
export function audiences(data:HomeworkData, kind:RecipientKind):Audience[] { return homeworkAudienceOptions(data,kind) as Audience[]; }
export function lessonAudience(data:HomeworkData,scope:HomeworkLessonScope):TeacherStudentView[] {
  const members=scope.classKind==='group'?(data.groups.find(g=>g.id===scope.classId&&!g.isArchived)?.members??[]).filter(m=>m.isApproved).map(m=>m.membershipId):
    data.classes.filter(c=>c.id===scope.classId&&!c.isArchived).flatMap(c=>c.studentMembershipId?[c.studentMembershipId]:[]);
  return data.students.filter(p=>scope.memberIds.includes(p.membershipId)&&members.includes(p.membershipId));
}
export function draftRecipient(data:HomeworkData,draft:Draft,lesson?:HomeworkLessonScope):Audience|undefined {
  if(!lesson){
    if(draft.recipientKind==='student'&&draft.bulkMemberIds?.length){
      const ids=draft.bulkMemberIds,people=ids.map(id=>audiences(data,'student').find(r=>r.id===id)),programId=people[0]?.programId??'';
      if(ids.length>100||new Set(ids).size!==ids.length||!programId||people.some(p=>!p||p.disabled||p.programId!==programId))return undefined;
      return {id:ids[0],label:people.map(p=>p!.label).join(', '),memberIds:people.flatMap(p=>p!.memberIds),programId,disabled:false};
    }
    return audiences(data,draft.recipientKind).find(r=>r.id===draft.recipientId);
  }
  const known=lessonAudience(data,lesson), chosen=draft.lessonMemberIds??[];
  const eligible=chosen.map(id=>known.find(p=>p.membershipId===id));
  const programId=eligible[0]?.programId??'';
  if(!lesson.writable||!lesson.classId||!lesson.classKind||draft.recipientId!==lesson.classId||draft.recipientKind!==lesson.classKind||
      chosen.length<1||chosen.length>100||new Set(chosen).size!==chosen.length||!programId||eligible.some(p=>p?.programId!==programId))return undefined;
  const label=lesson.classKind==='group'?data.groups.find(g=>g.id===lesson.classId)?.title:data.classes.find(c=>c.id===lesson.classId)?.title;
  return {id:lesson.classId,label:label??'Класс',memberIds:chosen,programId,disabled:false};
}
/** Shared, side-effect-free checks for the wizard and final mutation. */
export function validateComposeRecipient(data:HomeworkData,draft:Draft,restricted:boolean,lesson?:HomeworkLessonScope):Audience {
  if((restricted||lesson) && (draft.recipientKind==='student'||draft.mode==='external'))
    throw Error('Выберите назначенный вам класс.');
  const recipient=draftRecipient(data,draft,lesson);
  if(!recipient?.programId||recipient.disabled)throw Error('Получатель недоступен.');
  return recipient;
}
function rubricPin(version:number|null|undefined){
 if(version==null)return {};
 if(!Number.isSafeInteger(version)||version<1||version>100)throw Error('Выберите опубликованную версию критериев.');
 return {rubricVersion:version};
}
export function validateComposeContent(data:HomeworkData,draft:Draft,recipient:Audience) {
 const chosen=draft.mode==='template'?data.nativeTasks.find(t=>t.id===draft.selectedId):undefined;
 const structured=draft.mode==='bank'||Boolean(chosen?.structured);
 if((draft.mode!=='template'||structured)&&draft.rubricVersion!=null)throw Error('Критерии доступны только для текстового шаблона.');
 rubricPin(draft.rubricVersion);
  let title='', prompt='', taskId=draft.selectedId;
  if(draft.mode==='new'){
    title=draft.title.trim();
    if(!title||title.length>200||draft.tasks.length<1||draft.tasks.length>20||
      draft.tasks.some(t=>!t.prompt.trim()||t.links.length>10||t.links.some(l=>l.length>2048)))
      throw Error('Введите название и условие каждого задания.');
    prompt=homeworkPrompt(draft);
    if(!prompt||prompt.length>10000)throw Error('Общий текст со ссылками должен занимать не больше 10 000 символов.');
    taskId='';
  }else if(draft.mode==='bank'){
    title=draft.title.trim();if(!title||title.length>200)throw Error('Укажите название работы.');
    bankPayload(draft);prompt='Вариант из банка задач · '+draft.bankItems!.length+' заданий';taskId='';
  }else if(draft.mode==='template'){
    if(!data.nativeTasks.some(t=>t.id===taskId&&t.programId===recipient.programId))throw Error('Выберите шаблон для программы получателя.');
  }else if(!data.catalog.some(t=>t.id===taskId&&t.programId===recipient.programId&&t.isActive)){
    throw Error('Выберите работу из каталога для программы получателя.');
  }
  return {title,prompt,taskId,structured};
}
export function draftFingerprint(draft:Draft) {
  return JSON.stringify([draft.recipientKind,draft.recipientId,draft.mode,draft.title,draft.tasks,draft.selectedId,draft.deadlineHours,draft.lessonMemberIds,draft.bulkMemberIds,draft.rubricVersion??null,draft.mode==='bank'?bankPayload(draft):null,draft.deadlineAtLocal??null,draft.variantMode??null]);
}
export function newDraft(initial?:Partial<Pick<Draft,'recipientId'|'recipientKind'|'selectedId'>>):Draft {
  return {id:crypto.randomUUID(),recipientKind:initial?.recipientKind||'student',recipientId:initial?.recipientId||'',
    mode:initial?.selectedId?'template':'new',title:'',tasks:[{prompt:'',links:['']}],selectedId:initial?.selectedId||'',deadlineHours:24};
}
export function gradeValue(raw:string,feedback:string) {
  if(!/^(?:0|[1-9][0-9]?|100)$/.test(raw.trim())) throw Error('Введите целую оценку от 0 до 100%.');
  if(feedback.length>2000) throw Error('Комментарий не должен быть длиннее 2 000 символов.');
  return {scorePercent:Number(raw),feedback:feedback.trim()||null};
}
const baseKeys=['students','classes','groups','nativeTasks','nativeAssignments','assignments','submissions','programs'] as const;
const isValidRow=(row:unknown)=>row!==null && typeof row==='object';
const blank=():HomeworkData=>({students:[],classes:[],groups:[],nativeTasks:[],nativeAssignments:[],assignments:[],catalog:[],submissions:[],programs:[]});

export type TeacherHomeworkController = ReturnType<typeof createTeacherHomeworkController>;
export function createTeacherHomeworkController(options:Options) {
  if(!options.scopeId) throw Error('Authenticated teacher scope is required');
  const now=options.now??Date.now;
  const keys=options.lesson?(['students','classes','groups','nativeTasks','nativeAssignments'] as const):[...baseKeys,...(!options.restricted?['catalog' as const]:[])];
  const required=new Set(options.lesson?['students','nativeAssignments']:['students','groups','assignments','nativeAssignments']);
  const cache:ReaderState={restrictedPilot:options.restricted,data:{},loadedAt:{},inflight:{},generation:0,keyVersions:{},loadErrors:{}};
  const listeners=new Set<()=>void>();
  const interrupted=new Map<string,PendingCompose>();
  const missingSetReceipts=new Set<string>();
  let disposed=false, started=false, activeWrite=false;
  const project=():HomeworkSnapshot=>{
    const data=blank();
    Object.assign(data,Object.fromEntries(keys.filter(k=>Array.isArray(cache.data[k])).map(k=>[k,cache.data[k]])));
    const unavailable=keys.filter(k=>Boolean(cache.loadErrors[k]));
    const status=unavailable.some(k=>required.has(k))?'error':
      keys.some(k=>required.has(k) && !Array.isArray(cache.data[k]))?'loading':'ready';
    return {data,status,unavailable,cards:status==='ready'?projectCards(data,now()):[]};
  };
  let snapshot=project();
  const emit=()=>{if(disposed)return;snapshot=project();listeners.forEach(f=>f());};
  const listRead=async(path:string)=>{
    const rows=await options.request(options.lesson&&path==='homework/native/assignments'?'lessons/'+encodeURIComponent(options.lesson.lessonId)+'/homework':path);
    if(!Array.isArray(rows)||!rows.every(isValidRow))throw Error('Недопустимый ответ списка.');
    return options.lesson&&path==='homework/native/assignments'?rows.filter(row=>{const value=row as Partial<NativeAssignmentView>;return value.lessonId===options.lesson!.lessonId&&typeof value.membershipId==='string'&&options.lesson!.memberIds.includes(value.membershipId);}):rows;
  };
  const load=async(selected:readonly string[],force=false)=>{
    if(disposed)return;
    const jobs=selected.map(k=>loadTeacherKey(cache,k,listRead,emit,force,now) as Promise<void>);
    // Projection also handles late/due changes from the current clock on refresh.
    emit();
    await Promise.allSettled(jobs);
    emit();
  };
  const checkedWrite=async<T>(run:()=>Promise<T>)=>{
    if(disposed||activeWrite)throw Error('Дождитесь завершения предыдущего действия.');
    activeWrite=true;
    try{return await run();}
    finally{activeWrite=false;}
  };
  const refreshAfter=async(affected:string[])=>{
    if(disposed)return;
    options.invalidate?.(affected);
    invalidateTeacherKeys(cache,affected);
    await load(affected.filter(k=>keys.some(key=>key===k)));
  };
  return {
    restricted:options.restricted,canAssignPupils:options.canAssignPupils??!options.restricted, scopeId:options.scopeId,lesson:options.lesson,bankTransport:options.bankTransport,workRequest:options.assistantRequest,assistant:options.assistantRequest?createNumericReviewApi(options.assistantRequest):undefined,
    attachments:options.assistantRequest&&options.attachmentReader?{list:(id:string,signal:AbortSignal)=>{
      if(!validStudioMediaId(id)||disposed)throw Error('Вложение недоступно.');
      return options.assistantRequest!('homework/native/assignments/'+id+'/attachments',{signal});
    },read:options.attachmentReader}:undefined,
    start(){if(!started&&!disposed){started=true;void load(keys);}},
    getSnapshot:()=>snapshot,
    subscribe(fn:()=>void){if(disposed)return ()=>{};listeners.add(fn);return ()=>listeners.delete(fn);},
    refresh:()=>load(keys,true),
    refreshStructured:()=>refreshAfter(['nativeAssignments']),
    dispose(){disposed=true;invalidateTeacherData(cache);listeners.clear();interrupted.clear();missingSetReceipts.clear();snapshot=project();},
    runAdmin: (draft:AdminDraft)=>checkedWrite(async()=>{
      const operation=adminOperation(snapshot.data,draft,options.restricted||Boolean(options.lesson));
      await options.mutate('hwAdmin:'+draft.id,operation.path,()=>operation.body);
      await refreshAfter(operation.affected);
    }),
    saveBankSet:(draft:BankSetDraft)=>checkedWrite(async()=>{
      if(options.lesson||!options.bankTransport)throw Error('Редактор наборов доступен только в полном кабинете преподавателя.');
      if(missingSetReceipts.has(draft.id))throw Object.assign(Error('Сервер не подтвердил идентификатор набора. Обновите каталог перед повтором.'),{locked:true,confirmationMissing:true});
      const body=bankSetPayload(snapshot.data,draft);
      try{
        const saved=await options.mutate('hwSet:'+draft.id,'homework/native/tasks',()=>body) as SavedBankSet|null;
        if(!saved||typeof saved.id!=='string'||!saved.id){missingSetReceipts.add(draft.id);await refreshAfter(['nativeTasks']);throw Object.assign(Error('Не получен идентификатор записи. Проверьте каталог наборов перед повтором.'),{locked:true,confirmationMissing:true});}
        await refreshAfter(['nativeTasks']);return saved;
      }catch(cause){const e=cause as Error & {code?:string;retrySameRequest?:boolean;confirmationMissing?:boolean};
        if(e.code==='template_superseded'){await refreshAfter(['nativeTasks']);throw Object.assign(Error('Набор уже обновлён в другом окне. Откройте актуальную версию.'),{stale:true});}
        if(e.retrySameRequest)throw Object.assign(Error('Сохранение не подтверждено. Повторите запись с прежними данными.'),{locked:true,retrySameRequest:true});
        throw e;
      }
    }),
    grade: (assignmentId:string,score:string,feedback:string,review?:{evaluationId:string;decision:'accepted'|'overridden'})=>checkedWrite(async()=>{
      if(options.lesson&&!options.lesson.writable)throw Error('Домашнее задание доступно только для просмотра.');
      const row=snapshot.data.nativeAssignments.find(x=>x.id===assignmentId);
      if(!row?.submittedAt||row.scorePercent!=null)throw Error('Этот ответ недоступен для проверки. Обновите список.');
      const values=gradeValue(score,feedback);
      try{await options.mutate('nativeGrade:'+assignmentId,'homework/native/grades',()=>({assignmentId,...values,...(review??{})}));}
      catch(caught){const error=caught as Error & {code?:string};if(error?.code?.startsWith('evaluation_')||error?.code==='already_graded')error.message=numericReviewError(caught,error.message);throw caught;}
      await refreshAfter(['nativeAssignments']);
    }),
    abandon(draftId:string, acknowledged=false) {
      // Only a task that was successfully created, with no pending retry, may be left behind.
      if(interrupted.get(draftId)?.conflicting&&!acknowledged)return false;
      interrupted.delete(draftId); return true;
    },
    dispatch:(draft:Draft)=>checkedWrite(async()=>{
      const data=snapshot.data;
      const recipient=validateComposeRecipient(data,draft,options.restricted,options.lesson);
      if(![24,48,72].includes(draft.deadlineHours))throw Error('Выберите срок сдачи.');
      const content=validateComposeContent(data,draft,recipient);
      if(content.structured&&draft.recipientKind==='student'&&options.canAssignPupils===false)throw Error('Выберите доступный класс.');
      const deadline=deadlinePayload(draft,now(),content.structured);
      const fingerprint=draftFingerprint(draft);
      const previous=interrupted.get(draft.id);
      if(previous&&previous.draftFingerprint!==fingerprint)throw Error('Для повтора используйте прежние данные.');
      const pending=previous??{draftFingerprint:fingerprint,conflicting:false,memberIds:[...recipient.memberIds]};
      if(pending.confirmationMissing)throw Object.assign(Error('Проверьте раздел «Шаблоны»: сервер не вернул идентификатор. Повторять создание нельзя.'),{locked:true});
      if(pending.conflicting&&pending.memberIds.slice().sort().join()!==recipient.memberIds.slice().sort().join())
        throw Object.assign(Error('Состав группы изменился. Проверьте уже назначенные работы перед повтором.'),{locked:true,canAbandon:true});
      const {title,prompt}=content;
      let taskId=draft.mode==='new'||draft.mode==='bank'?pending.createdTaskId||'':content.taskId;
      interrupted.set(draft.id,pending);
      try {
        if(draft.mode==='external'){
          pending.assignedAt??=new Date(now()).toISOString();
          await options.mutate('hwAssign:'+draft.id,'homework/assignments',()=>({
            catalogItemId:taskId, assignedAt:pending.assignedAt, deadlineHours:draft.deadlineHours, membershipIds:pending.memberIds,
          }));
        } else {
          if(!taskId){
            const saved=await options.mutate('hwTask:'+draft.id,'homework/native/tasks',()=>({programId:recipient.programId,title,prompt,...bankPayload(draft)})) as {id?:string}|null;
            if(disposed) return;
            if(!saved || typeof saved.id!=='string' || !saved.id){
              pending.confirmationMissing=true;
              throw Error('Сервер не вернул идентификатор шаблона.');
            }
            taskId=saved.id;
            pending.createdTaskId=taskId;
          }
          if(disposed)return;
          const context=draft.recipientKind==='group'?{groupClassId:recipient.id}:draft.recipientKind==='individual'?{individualClassId:recipient.id}:{};
          await options.mutate('hwAssign:'+draft.id,draft.recipientKind==='student'?'homework/native/assignments':'homework/native/context-assignments',
            ()=>({taskId,membershipIds:pending.memberIds,...deadline,...(content.structured?{variantMode:draft.variantMode??'same'}:{}),...rubricPin(draft.rubricVersion),...context,...(options.lesson?{lessonId:options.lesson.lessonId}:{})}));
        }
      } catch (reason) {
        const error=reason as Interrupted;
        pending.conflicting=Boolean(error.retrySameRequest);
        const locked=pending.conflicting||Boolean(pending.createdTaskId)||Boolean(pending.confirmationMissing);
        if(!locked)interrupted.delete(draft.id);
        else if(pending.createdTaskId||pending.confirmationMissing)await refreshAfter(['nativeTasks']);
        throw Object.assign(new Error(pending.confirmationMissing ?
          'Проверьте раздел «Шаблоны»: сервер не вернул идентификатор. Повторять создание нельзя.' : pending.conflicting ?
          'Сервер не подтвердил отправку. Повторите с прежними данными.' : pending.createdTaskId ?
          (equivalentAssignmentError(reason)?'Шаблон сохранён, но не назначен. '+equivalentAssignmentError(reason):'Шаблон сохранён, но задание не назначено. Повторите отправку или закройте форму.') :
          equivalentAssignmentError(reason)??numericReviewError(reason,'Не удалось назначить ДЗ. Проверьте данные и повторите.')),{locked, retrySameRequest:pending.conflicting});
      }
      interrupted.delete(draft.id);
      await refreshAfter(draft.mode==='external'?['assignments']:['nativeTasks','nativeAssignments']);
    }),
  };
}
