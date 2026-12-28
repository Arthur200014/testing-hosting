import {localDay,localZone} from '../../shared/local-time';
import type {
  NativeAssignmentView, PracticeFeed, TeacherClassView, TeacherGroupClassView, TeacherHomeworkAssignmentView,
  TeacherLiveTestAttemptView, TeacherMockResultView, TeacherMockSessionView, TeacherStudentView, TeacherTestResultView, TasReadClient,
} from '../../../../../contracts/teacher-read.generated';

export type ResultsReadClient=Pick<TasReadClient,'listHistoricalTests'|'listLiveTestAttempts'|'listMockResults'|'listMockSessions'|
  'getPracticeResults'|'getPupilHomework'|'listImportedHomeworkAssignments'>;
export type ResultsRoster=Readonly<{students:readonly TeacherStudentView[];classes:readonly TeacherClassView[];groups:readonly TeacherGroupClassView[]}>;
export type ResultKind='test'|'mock'|'session'|'practice';
export type Period='all'|'30'|'90'|'180';
export type ResultRow=Readonly<{
  id:string;kind:ResultKind;source:string;membershipId:string;when:string;title:string;score:number|null;detail:string;
  taskNumber:number|null;primary:number|null;maxPrimary:number|null;mockId?:string;
}>;
export type HomeworkStatus='graded'|'review'|'submitted'|'overdue'|'waiting'|'unknown';
export type HomeworkRow=Readonly<{id:string;membershipId:string;title:string;when:string;due:string;status:HomeworkStatus;score:number|null;source:'native'|'imported';structured?:boolean}>;
export type Source<T>=Readonly<{status:'idle'|'loading'|'error'|'ready'; value?:T}>;
export type HomeworkSlice=Readonly<{rows:NativeAssignmentView[];truncated:boolean}>;
export type SourceMap=Readonly<{
 tests:Source<TeacherTestResultView[]>;live:Source<TeacherLiveTestAttemptView[]>;mocks:Source<TeacherMockResultView[]>;
 sessions:Source<TeacherMockSessionView[]>;practice:Source<PracticeFeed>;
 native:Source<HomeworkSlice>;imported:Source<TeacherHomeworkAssignmentView[]>;
}>;
export const SOURCES=['tests','live','mocks','sessions','practice','native','imported'] as const;
export type SourceName=typeof SOURCES[number];
const msk='Europe/Moscow';
const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:msk,year:'numeric',month:'2-digit',day:'2-digit'});
const fullFmt=new Intl.DateTimeFormat('ru-RU',{timeZone:localZone,day:'numeric',month:'long',year:'numeric'});
const shortFmt=new Intl.DateTimeFormat('ru-RU',{timeZone:localZone,day:'2-digit',month:'2-digit'});
const monthFmt=new Intl.DateTimeFormat('ru-RU',{timeZone:msk,year:'numeric',month:'short'});
const safeDay=/^\d{4}-\d{2}-\d{2}$/;
const spanDay=86_400_000;
export const resultDate=(value:string)=>Date.parse(safeDay.test(value)?value+'T12:00:00+03:00':value);
export const formatResultDate=(value:string,short=false)=>{
 const date=resultDate(value);
 if(!Number.isFinite(date))return 'Дата не указана';
 if(safeDay.test(value))return new Intl.DateTimeFormat('ru-RU',short?{timeZone:'UTC',day:'2-digit',month:'2-digit'}:{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}).format(new Date(value+'T12:00:00Z'));
 return (short?shortFmt:fullFmt).format(date);
};
export const formatResultMonth=(value:string)=>Number.isFinite(resultDate(value))?monthFmt.format(resultDate(value)).replace(/\s*г\.$/,''):'Дата не указана';
export function moscowDay(value:number) {
  if(!Number.isFinite(value))return '';
  const parts=dayFmt.formatToParts(value);
  return ['year','month','day'].map(name=>parts.find(p=>p.type===name)?.value??'').join('-');
}
/* Point labels and day grouping use the same viewer-local day; historical date-only values remain exact. */
export const thisChartDay=(value:string)=>Date.parse((safeDay.test(value)?value:localDay(resultDate(value)))+'T12:00:00Z');
export const periodStart=(period:Period,now:number)=>period==='all'?'':moscowDay(now-(Number(period)-1)*spanDay);
export function inPeriod(when:string,from:string,to:string) {
  const day=moscowDay(resultDate(when));
  return day?(!from||day>=from)&&day<=to:!from;
}
export const percent=(x:number|null|undefined)=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=100?x:null;
const task=(x:number|null)=>Number.isInteger(x)&&x!==null&&x>0?x:null;
export const kindLabels:Record<'all'|ResultKind,string>={all:'Все записи',test:'Тесты',mock:'Пробники',session:'Сессии',practice:'Интерактивы'};
export const homeworkLabels:Record<HomeworkStatus,string>={graded:'Проверено',review:'На проверке',submitted:'Сдано',overdue:'Просрочено',waiting:'Ожидает сдачи',unknown:'Статус неясен'};
const ongoingSession:Record<string,string>={in_progress:'В работе',submitted:'Сдана',completed:'Завершена',graded:'Проверена',expired:'Срок истёк',cancelled:'Отменена'};
function sessionDetail(value:string):string {return ongoingSession[value.toLocaleLowerCase('en')]??value;}
const stable=(...parts:(string|number)[])=>JSON.stringify(parts);
const byNewest=(a:{when:string},b:{when:string})=>(resultDate(b.when)||0)-(resultDate(a.when)||0);

export function resultRows(data:SourceMap,allowed:ReadonlySet<string>,from:string,to:string):ResultRow[] {
 const rows:ResultRow[]=[];
 const add=(row:ResultRow)=>{if(allowed.has(row.membershipId)&&inPeriod(row.when,from,to))rows.push(row);};
 for(const [i,x] of (data.live.value??[]).entries())add({id:stable('live',x.membershipId,x.testId,x.completedAt,i),kind:'test',source:'Тест на платформе',membershipId:x.membershipId,
   when:x.completedAt,title:x.topic||'Тест',score:percent(x.percent),detail:x.correct!=null&&x.total!=null?x.correct+' / '+x.total+' верно':'',taskNumber:task(x.taskNumber),primary:null,maxPrimary:null});
 for(const [i,x] of (data.tests.value??[]).entries())add({id:stable('test',x.membershipId,x.testId,x.testDate,i),kind:'test',source:'Тест из истории',membershipId:x.membershipId,
   when:x.testDate,title:x.topicName||'Тест',score:percent(x.scorePercent),detail:x.correctCount!=null&&x.totalCount!=null?x.correctCount+' / '+x.totalCount+' верно':'',taskNumber:task(x.taskNumber),primary:null,maxPrimary:null});
 for(const [i,x] of (data.mocks.value??[]).entries()){
   const valid=Number.isInteger(x.primaryScore)&&Number.isInteger(x.maxPrimaryScore)&&x.maxPrimaryScore>0&&x.primaryScore>=0&&x.primaryScore<=x.maxPrimaryScore;
   add({id:stable('mock',x.membershipId,x.mockId,x.mockDate,i),kind:'mock',source:'Пробник',membershipId:x.membershipId,when:x.mockDate,
     title:x.variantName||'Пробник',score:percent(x.scorePercent),detail:valid?x.primaryScore+' / '+x.maxPrimaryScore+' первичных баллов':'',
     taskNumber:null,primary:valid?x.primaryScore:null,maxPrimary:valid?x.maxPrimaryScore:null,mockId:x.mockId});
 }
 for(const [i,x] of (data.sessions.value??[]).entries())add({id:stable('session',x.membershipId,x.mockId,x.startedAt,i),kind:'session',source:'Сессия пробника',membershipId:x.membershipId,
   when:x.startedAt,title:'Сессия '+x.mockId,score:percent(x.scorePercent),detail:sessionDetail(x.status),taskNumber:null,primary:null,maxPrimary:null});
 const seen=new Set<string>();
 if(data.practice.value?.enabled)for(const x of data.practice.value.rows){
   const id=stable('practice',x.membershipId,x.sessionId,x.roundId);
   if(seen.has(id))continue;
   seen.add(id);
   add({id,kind:'practice',source:'Интерактивная практика',membershipId:x.membershipId,when:x.sessionCreatedAt,title:'Кухня формул · планиметрия',
     score:x.answeredCount>0?percent(x.percent):null,detail:'Верно с первого раза: '+x.correctCount+' / '+x.answeredCount+' · завершено: '+x.completedCount+' · попыток: '+x.attemptCount,
     taskNumber:17,primary:null,maxPrimary:null});
 }
 return rows.sort((a,b)=>byNewest(a,b)||a.id.localeCompare(b.id));
}
export type ChartPoint=Readonly<{id:string;when:string;value:number;label:string;count?:number}>;
export function trendMocks(rows:readonly ResultRow[]){
 const eligible=rows.filter(x=>x.kind==='mock'&&x.primary!==null&&x.maxPrimary!==null&&Number.isFinite(resultDate(x.when)));
 const max=eligible[0]?.maxPrimary??null;
 const points=eligible.filter(x=>x.maxPrimary===max).map(x=>({id:x.id,when:x.when,value:x.primary!,label:x.title})).reverse();
 return {max,points,latest:points.at(-1),omitted:eligible.length-points.length};
}
export function trendTests(rows:readonly ResultRow[],monthly:boolean):ChartPoint[]{
 const eligible=rows.filter(x=>x.kind==='test'&&x.score!==null&&Number.isFinite(resultDate(x.when)));
 if(!monthly)return eligible.slice(0,30).reverse().map(x=>({id:x.id,when:x.when,value:x.score!,label:x.title}));
 const months=new Map<string,{sum:number;count:number}>();
 for(const x of eligible){
   const month=moscowDay(resultDate(x.when)).slice(0,7);
   const p=months.get(month)??{sum:0,count:0};
   p.count++;p.sum+=x.score!;months.set(month,p);
 }
 return [...months.entries()].sort(([a],[b])=>a.localeCompare(b)).slice(-6).map(([m,{sum,count}])=>({id:m,when:m+'-01',value:Math.round(sum/count),label:formatResultMonth(m+'-01'),count}));
}
const ogePattern=/(?:^|[^а-яёa-z0-9])(?:огэ|oge)(?:$|[^а-яёa-z0-9])/iu;
const egePattern=/(?:^|[^а-яёa-z0-9])(?:егэ|ege)(?:$|[^а-яёa-z0-9])/iu;
const mathPattern=/(?:математик|(?:^|[^a-z])math(?:s|ematics)?(?:$|[^a-z]))/iu;
export function isExamProgram(code:string,name:string) {
 const program=code+' '+name;
 return ogePattern.test(program)||egePattern.test(program);
}
export function examTaskCount(programCode:string,programName:string) {
 const program=programCode+' '+programName;
 // Allow known maths exam ranges, otherwise only list actual numbered evidence.
 // A different OGE subject does not necessarily have 25 items.
 if(ogePattern.test(program)&&mathPattern.test(program))return 25;
 if(/^ege[-_ ]?(?:profile|prof)$/i.test(programCode)||egePattern.test(program)&&mathPattern.test(program)&&/профил|profile/iu.test(program))return 19;
 return 0;
}
export type NumberMark=Readonly<{number:number;score:number|null;label:string;count:number;evidence:readonly ResultRow[]}>;
export function numberMarks(rows:readonly ResultRow[],programCode:string,programName:string):NumberMark[]{
 const build=new Map<number,ResultRow[]>();
 for(const row of rows)if(row.kind==='test'&&row.taskNumber){
   const group=build.get(row.taskNumber)??[];group.push(row);build.set(row.taskNumber,group);
 }
 const count=examTaskCount(programCode,programName);
 const numbers=new Set([...Array.from({length:count},(_,i)=>i+1),...build.keys()]);
 return [...numbers].sort((a,b)=>a-b).map(number=>{
   const evidence=build.get(number)??[], graded=evidence.filter(x=>x.score!==null), best=[...graded].sort((a,b)=>b.score!-a.score!||byNewest(a,b))[0];
   return {number,score:best?.score??null,label:best?.title??evidence[0]?.title??'',count:graded.length,evidence};
 });
}
export function homeworkRows(data:SourceMap,member:TeacherStudentView,from:string,to:string,now:number):HomeworkRow[]{
 const native=(data.native.value?.rows??[]).filter(x=>x.membershipId===member.membershipId&&x.programId===member.programId).map((x):HomeworkRow=>{
   const score=percent(x.scorePercent), deadline=Date.parse(x.deadlineAt);
   return {id:x.id,membershipId:x.membershipId,title:x.title||'Домашнее задание',when:x.assignedAt,due:x.deadlineAt,
     score,source:'native',...((x as NativeAssignmentView&{structured?:boolean}).structured===true?{structured:true}:{}),status:score!==null?'graded':x.submittedAt?'review':!Number.isFinite(deadline)?'unknown':deadline<now?'overdue':'waiting'};
 });
 const imported=(data.imported.value??[]).filter(x=>x.membershipId===member.membershipId&&x.programId===member.programId).map((x):HomeworkRow=>{
   const score=percent(x.scorePercent), deadline=Date.parse(x.deadlineAt);
   const submitted=!!x.submittedAt;
   return {id:x.id,membershipId:x.membershipId,title:x.name||'Внешнее домашнее задание',when:x.assignedAt,due:x.deadlineAt,
     score,source:'imported',status:score!==null?'graded':submitted?'submitted':!Number.isFinite(deadline)?'unknown':deadline<now?'overdue':'waiting'};
 });
 return [...native,...imported].filter(x=>inPeriod(x.when,from,to)).sort(byNewest);
}
export function classChoices(data:ResultsRoster) {
 return [...data.classes.filter(x=>!x.isArchived).map(x=>({key:'i:'+x.id,title:x.title,members:x.studentMembershipId?[x.studentMembershipId]:[]})),
  ...data.groups.filter(x=>!x.isArchived).map(x=>({key:'g:'+x.id,title:x.title,members:x.members.filter(m=>m.isApproved).map(m=>m.membershipId)}))]
  .sort((a,b)=>a.title.localeCompare(b.title,'ru-RU'));
}
export async function nativePageSlice(client:ResultsReadClient,member:string,from:string,signal:AbortSignal):Promise<HomeworkSlice>{
 const selected=new Map<string,NativeAssignmentView>();
 for(let page=0;page<5;page++){
   const result=await client.getPupilHomework(member,{page,results:false},signal);
   if(signal.aborted)throw new DOMException('Aborted','AbortError');
   for(const item of result.items)selected.set(item.id,item);
   const last=result.items.at(-1);
   if(result.page!==page||result.pageSize<1)return {rows:[...selected.values()],truncated:true};
   if(!last||(page+1)*result.pageSize>=result.total)
     return {rows:[...selected.values()],truncated:false};
   const lastDay=moscowDay(resultDate(last.assignedAt));
   if(from&&lastDay&&lastDay<from)return {rows:[...selected.values()],truncated:false};
 }
 return {rows:[...selected.values()],truncated:true};
}
