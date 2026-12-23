import type {
  TeacherLessonView, TeacherLessonParticipantView, TeacherLessonFeedbackRequest, TeacherLessonCorrectionRequest,
} from '../../../../../contracts/teacher-read.generated';
// @ts-expect-error Keep exact Moscow wall-clock behavior aligned with Calendar.
import {calendarDay,calendarTime,localSlotInstant,shiftCalendarDay} from '../../../../../teacher-calendar.mjs';

export const ATTENDANCE = {Present:'Присутствовал',Absent:'Отсутствовал',Unknown:'Не отмечено'} as const;
export type KnownAttendance=keyof typeof ATTENDANCE;
export const REACTIONS = {positive:'Хорошо',neutral:'Обычно',negative:'Требуется помощь'} as const;
export type Reaction=keyof typeof REACTIONS;
type Resource='materials'|'homework'|'recordings'|'program'|'interactive'|'call'|'board';
export type LessonNavigation = {kind:'back';lessonId:string} | {kind:'class';lessonId:string;classId:string;classKind:'group'|'individual'} |
  {kind:'student';lessonId:string;membershipId:string;tab?:'tasks'|'results'} | {kind:Resource;lessonId:string};
export type LessonContext={
  classId:string|null;classKind:'group'|'individual'|null;classLabel:string;isArchived:boolean;canNavigateClass:boolean;
  canEditAttendance:boolean;canEditResults:boolean;canNavigateStudent:boolean;
  canUseBoard:boolean;canUseCall:boolean;
};
export type NamedMember={membershipId:string;name:string;canOpenProfile?:boolean};
export type JournalRecord={
  lesson:TeacherLessonView; context:LessonContext; members:ReadonlyArray<NamedMember>;
};
export type CorrectionDraft={
  lessonId:string; expectedRevision:string; localDateTime:string; complete:boolean;
  participants:{membershipId:string;durationMinutes:string;attendanceStatus:string;taskNumbers:string}[];
};
export type ResultDraft={
  lessonId:string; membershipId:string;expectedRevision:string;reaction:string;feedback:string;
};
export type JournalState={status:'loading'|'ready'|'missing'|'error';record:JournalRecord|null;stale:boolean};
type LessonWrite = TeacherLessonCorrectionRequest | TeacherLessonFeedbackRequest;
type Post = (path:string,body:LessonWrite)=>Promise<unknown>;
type CacheControl={invalidate?:(keys:string[],lesson:TeacherLessonView)=>void};
type ControllerOptions=CacheControl&{scopeId:string;lessonId:string;read:()=>Promise<JournalRecord|null>;post:Post;initial?:JournalRecord};
type WriteFeedback={saved:TeacherLessonView;invalidated:boolean};
const zone='Europe/Moscow';
const hex=/^[0-9a-f]{64}$/i;
const guid=/^(?!00000000-0000-0000-0000-000000000000$)[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const present=(value:string|null|undefined)=>typeof value==='string'&&value.length>0;
const inSet=(object:object,key:string)=>Object.hasOwn(object,key);
const time=(utc:string)=>Date.parse(utc);
const secondsFormatter=new Intl.DateTimeFormat('en-GB',{timeZone:zone,second:'2-digit'});
const timeLabel=new Intl.DateTimeFormat('ru-RU',{timeZone:zone,hour:'2-digit',minute:'2-digit',day:'numeric',month:'long',year:'numeric'});
const codeOf=(error:unknown)=>error&&typeof error==='object'&&typeof (error as {status?:unknown}).status==='number'
  ? (error as {status:number}).status:null;
const trim=(text:string)=>text.trim()||null;

export function decodeLesson(value:unknown,expectedId:string):TeacherLessonView|null {
  if(!value||typeof value!=='object')return null;
  const lesson=value as TeacherLessonView;
  if(lesson.id!==expectedId||!guid.test(lesson.id)||!present(lesson.revision)||!hex.test(lesson.revision)||
     typeof lesson.lessonAt!=='string'||!Number.isFinite(time(lesson.lessonAt))||
     (lesson.completedAt!==null&&(typeof lesson.completedAt!=='string'||!Number.isFinite(time(lesson.completedAt))))||
     (lesson.individualClassId!==null&&!guid.test(lesson.individualClassId))||
     (lesson.groupClassId!==null&&!guid.test(lesson.groupClassId))||
     (lesson.individualClassId!==null&&lesson.groupClassId!==null)||
     !Array.isArray(lesson.participants)||lesson.participants.length>100)return null;
  const known=new Set<string>();
  for(const p of lesson.participants){
    if(!p||typeof p!=='object'||!guid.test(p.membershipId)||known.has(p.membershipId)||
       !Number.isInteger(p.durationMinutes)||p.durationMinutes<1||p.durationMinutes>1440||
       !(typeof p.attendanceStatus==='string'&&p.attendanceStatus.trim()&&p.attendanceStatus.length<=128)||
       !(p.taskNumbers===null||(typeof p.taskNumbers==='string'&&p.taskNumbers.length<=2048))||
       !(p.topicComment===null||(typeof p.topicComment==='string'&&p.topicComment.length<=4096))||
       !(p.feedback===null||(typeof p.feedback==='string'&&p.feedback.length<=2000))||
       !(p.reaction===null||(typeof p.reaction==='string'&&p.reaction.length<=128)))return null;
    known.add(p.membershipId);
  }
  return lesson;
}
export function normalizeRecord(record:JournalRecord,lessonId:string){
  const lesson=decodeLesson(record.lesson,lessonId);
  if(!lesson||!record.context||!Array.isArray(record.members))throw Error('Некорректный ответ журнала занятия.');
  const context=record.context;
  if((lesson.individualClassId&&(context.classKind!=='individual'||context.classId!==lesson.individualClassId))||
     (lesson.groupClassId&&(context.classKind!=='group'||context.classId!==lesson.groupClassId)))
    throw Error('Указано занятие другого класса.');
  const memberIds=new Set(lesson.participants.map(p=>p.membershipId));
  const names=new Set<string>();
  const members=record.members.filter(p=>{
    if(!p||!memberIds.has(p.membershipId)||names.has(p.membershipId)||typeof p.name!=='string')return false;
    names.add(p.membershipId);return true;
  });
  return {lesson,context,members};
}
export function titleFor(record:JournalRecord):string {
  // A saved lesson title may contain a topic. It is not the journal heading.
  if(record.context.classLabel?.trim())return record.context.classLabel.trim();
  const names=record.members.map(p=>p.name.trim()).filter(Boolean);
  return names.length?names.join(' · '):'Занятие';
}
export function displayDate(instant:string|null|undefined){
  return typeof instant==='string'&&Number.isFinite(time(instant))?timeLabel.format(time(instant)):'Дата не указана';
}
export const lessonPhaseNames={planned:'Запланировано',scheduledTime:'Время занятия',awaiting:'Ожидает завершения',complete:'Завершено'} as const;
export function lessonPhaseAt(completed:boolean,start:number,durationMinutes:number,now=Date.now()){
  return completed?'complete':start>now?'planned':start+Math.max(0,durationMinutes)*60000>now?'scheduledTime':'awaiting';
}
export function lessonPhase(lesson:TeacherLessonView,now=Date.now()){
  return lessonPhaseAt(Boolean(lesson.completedAt),time(lesson.lessonAt),lesson.participants.reduce((max,row)=>Math.max(max,row.durationMinutes),0),now);
}
export function attendanceLabel(value:string) {
  return inSet(ATTENDANCE,value)?ATTENDANCE[value as KnownAttendance]:'Старая отметка: '+value;
}
export function memberName(record:JournalRecord,id:string) {
  return record.members.find(p=>p.membershipId===id)?.name.trim()||'Ученик';
}
function localDateTime(instant:string) {
  const date=new Date(instant);
  const second=secondsFormatter.formatToParts(date).find(p=>p.type==='second')?.value??'00';
  return calendarDay(date,zone)+'T'+calendarTime(date,zone)+':'+second.padStart(2,'0');
}
function exactInstant(value:string,original:string){
  const match=/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if(!match)throw Error('Укажите дату и время по Москве.');
  const [,day,hour,minute,seconds='00']=match;
  if(!shiftCalendarDay(day,0)||Number(hour)>23||Number(minute)>59||Number(seconds)>59||day.startsWith('0000-'))
    throw Error('Укажите допустимую дату и время по Москве.');
  if(`${day}T${hour}:${minute}:${seconds}`===localDateTime(original))return original;
  const instant=localSlotInstant(day,Number(hour)*60+Number(minute),zone) as number|null;
  if(instant===null||!Number.isFinite(instant))throw Error('Выбранное местное время недоступно.');
  return new Date(instant+Number(seconds)*1000).toISOString();
}
export function newCorrection(lesson:TeacherLessonView):CorrectionDraft{
  return {lessonId:lesson.id,expectedRevision:lesson.revision,localDateTime:localDateTime(lesson.lessonAt),complete:false,
    participants:lesson.participants.map(row=>({membershipId:row.membershipId,durationMinutes:String(row.durationMinutes),
      attendanceStatus:row.attendanceStatus,taskNumbers:row.taskNumbers??''}))};
}
export function newResult(lesson:TeacherLessonView,participant:TeacherLessonParticipantView):ResultDraft{
  return {lessonId:lesson.id,expectedRevision:lesson.revision,membershipId:participant.membershipId,
    reaction:participant.reaction??'',feedback:participant.feedback??''};
}
export function correctionRequest(lesson:TeacherLessonView,draft:CorrectionDraft):TeacherLessonCorrectionRequest {
  if(lesson.id!==draft.lessonId||lesson.revision!==draft.expectedRevision)throw fail('Занятие изменилось. Нельзя сохранить прежний черновик поверх нового.', 'conflict');
  if(!hex.test(draft.expectedRevision))throw Error('Обновите занятие перед исправлением.');
  const originals=new Map(lesson.participants.map(p=>[p.membershipId,p]));
  if(draft.participants.length!==originals.size||draft.participants.length===0||draft.participants.length>100)
    throw Error('Нельзя изменить состав участников сохранённого занятия.');
  const seen=new Set<string>();
  const participants=draft.participants.map(p=>{
    const row=originals.get(p.membershipId);
    if(!row||seen.has(p.membershipId))throw Error('Нельзя изменить состав участников сохранённого занятия.');
    seen.add(p.membershipId);
    const durationMinutes=Number(p.durationMinutes);
    if(!/^\d{1,4}$/.test(p.durationMinutes)||!Number.isInteger(durationMinutes)||durationMinutes<1||durationMinutes>1440)
      throw Error('Продолжительность должна быть целым числом от 1 до 1440 минут.');
    if(!inSet(ATTENDANCE,p.attendanceStatus)&&p.attendanceStatus!==row.attendanceStatus)
      throw Error('Выберите доступную отметку посещаемости.');
    if(p.taskNumbers.length>2048)throw Error('Список номеров не должен быть длиннее 2048 символов.');
    // Preserve hidden topic metadata and other unchanged fields on correction.
    return {membershipId:p.membershipId,durationMinutes,attendanceStatus:p.attendanceStatus,
      taskNumbers:p.taskNumbers===(row.taskNumbers??'')?row.taskNumbers:trim(p.taskNumbers),topicComment:row.topicComment};
  });
  return {expectedRevision:draft.expectedRevision,lessonAt:exactInstant(draft.localDateTime,lesson.lessonAt),participants,
    complete:!lesson.completedAt&&draft.complete};
}
export function resultRequest(lesson:TeacherLessonView,draft:ResultDraft):TeacherLessonFeedbackRequest {
  if(lesson.id!==draft.lessonId||lesson.revision!==draft.expectedRevision)throw fail('Занятие изменилось. Сравните последнюю версию с черновиком.', 'conflict');
  if(!hex.test(draft.expectedRevision)||!lesson.participants.some(p=>p.membershipId===draft.membershipId))
    throw Error('Участник больше недоступен. Повторно откройте занятие.');
  if(draft.reaction&&!inSet(REACTIONS,draft.reaction))throw Error('Выберите отметку результата.');
  if(draft.feedback.length>2000)throw Error('Комментарий не должен быть длиннее 2000 символов.');
  return {expectedRevision:draft.expectedRevision,reaction:trim(draft.reaction) as Reaction|null,feedback:trim(draft.feedback)};
}
export type JournalWriteFailure=Error&{kind:'conflict'|'unknown'|'denied'};
function fail(message:string,kind:JournalWriteFailure['kind']):JournalWriteFailure{
  return Object.assign(Error(message),{kind});
}
function mapWriteFailure(error:unknown):never {
  const status=codeOf(error);
  if(status===409)throw fail('Занятие уже изменилось. Обновите журнал и проверьте данные перед новым сохранением.', 'conflict');
  if(status===403||status===404||status===401)throw fail('Занятие или доступ к нему больше недоступны. Обновите журнал.', 'denied');
  if(status===null||status>=500||status===408)throw fail('Сервер не подтвердил сохранение. Можно повторить с теми же данными или сначала обновить журнал.', 'unknown');
  throw Error('Проверьте поля и повторите сохранение.');
}

export type TeacherLessonJournalController=ReturnType<typeof createTeacherLessonJournalController>;
export function createTeacherLessonJournalController(options:ControllerOptions) {
  if(!options.scopeId||!guid.test(options.lessonId))throw Error('Нужны активная сессия и идентификатор сохранённого занятия.');
  let snapshot:JournalState=options.initial?{status:'ready',record:normalizeRecord(options.initial,options.lessonId),stale:false}:
    {status:'loading',record:null,stale:false};
  const listeners=new Set<()=>void>();
  let disposed=false, started=false, readEpoch=0, busy=false;
  let flight:Promise<void>|null=null;
  type Pending={path:string;payload:LessonWrite;revision:string;membershipId?:string};
  let pending:Pending|null=null;
  const emit=(next:JournalState)=>{if(!disposed){snapshot=next;listeners.forEach(listener=>listener());}};
  const refresh=async()=>{
    if(disposed||busy)return;
    if(flight)return flight;
    const mark=++readEpoch;
    emit(snapshot.record?{...snapshot,stale:true}:{status:'loading',record:null,stale:false});
    const load=Promise.resolve().then(()=>options.read()).then(record=>{
      if(disposed||mark!==readEpoch)return;
      if(!record){pending=null;emit({status:'missing',record:null,stale:false});}
      else emit({status:'ready',record:normalizeRecord(record,options.lessonId),stale:false});
    }).catch(error=>{
      if(disposed||mark!==readEpoch)return;
      const status=codeOf(error);
      if(status===401||status===403||status===404){pending=null;emit({status:'missing',record:null,stale:false});}
      else emit({status:'error',record:snapshot.record,stale:Boolean(snapshot.record)});
    }).finally(()=>{if(flight===load)flight=null;});
    flight=load;
    return load;
  };
  const submit=async(type:'correct'|'result',draft:CorrectionDraft|ResultDraft,replay=false):Promise<WriteFeedback>=>{
    if(disposed||busy)throw Error('Дождитесь завершения предыдущего действия.');
    const record=snapshot.record;
    if(!record||draft.lessonId!==options.lessonId)throw fail('Занятие больше недоступно.', 'denied');
    if(type==='correct'&&!record.context.canEditAttendance||type==='result'&&!record.context.canEditResults)
      throw fail('Это действие недоступно в текущем занятии.', 'denied');
    const membershipId=type==='result'?(draft as ResultDraft).membershipId:undefined;
    const root='lessons/'+encodeURIComponent(options.lessonId);
    if(membershipId!==undefined&&!guid.test(membershipId))throw Error('Участник недоступен.');
    const path=type==='result'?root+'/participants/'+encodeURIComponent(membershipId!)+'/result':root+'/correct';
    let envelope:Pending;
    if(replay){
      if(!pending||pending.path!==path||pending.revision!==draft.expectedRevision||pending.membershipId!==membershipId)
        throw Error('Не найдена прежняя попытка. Обновите журнал.');
      envelope=pending;
    }else{
      if(pending)throw fail('Предыдущее изменение не подтверждено. Повторите с прежними данными или сначала обновите журнал.', 'unknown');
      if(snapshot.stale||snapshot.status!=='ready')throw Error('Сначала обновите занятие.');
      const payload=type==='result'?resultRequest(record.lesson,draft as ResultDraft):correctionRequest(record.lesson,draft as CorrectionDraft);
      envelope={path,payload,revision:draft.expectedRevision,membershipId};
    }
    busy=true;
    ++readEpoch;flight=null;
    try{
      const answer=await options.post(path,envelope.payload);
      const saved=decodeLesson(answer,options.lessonId);
      if(!saved)throw fail('Сервер не вернул ожидаемую запись. Проверьте журнал, прежде чем начинать новый запрос.', 'unknown');
      if(disposed)return {saved,invalidated:false};
      const next=normalizeRecord({...record,lesson:saved},options.lessonId);
      pending=null;
      emit({status:'ready',record:next,stale:false});
      let invalidated=true;
      try{options.invalidate?.(['lessons','lessonTopicSets'],saved);}catch{invalidated=false;}
      return {saved,invalidated};
    }catch(error){
      const status=codeOf(error);
      if(disposed)throw error;
      if(status===409||status===401||status===403||status===404){
        pending=null;
        if(status!==409)emit({status:'missing',record:null,stale:false});
        else emit({...snapshot,stale:true});
      }else if(status===null||status>=500||status===408)pending=envelope;
      else pending=null;
      return mapWriteFailure(error);
    }finally{busy=false;}
  };
  return {
    scopeId:options.scopeId,lessonId:options.lessonId,
    getSnapshot:()=>snapshot,subscribe(listener:()=>void){if(disposed)return ()=>{};listeners.add(listener);return ()=>listeners.delete(listener);},
    start(){if(!started&&!disposed){started=true;if(!options.initial)void refresh();}},
    refresh,
    async refreshAfterUnknown(){
      if(disposed||busy)return false;
      await refresh();
      if(snapshot.status!=='ready'||snapshot.stale||!snapshot.record)return false;
      pending=null;return true;
    },
    saveCorrection:(draft:CorrectionDraft,replay=false)=>submit('correct',draft,replay),
    saveResult:(draft:ResultDraft,replay=false)=>submit('result',draft,replay),
    dispose(){disposed=true;++readEpoch;flight=null;pending=null;listeners.clear();snapshot={status:'missing',record:null,stale:false};},
  };
}
