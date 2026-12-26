import {localDay} from '../shared/local-time';
export const MOSCOW='Europe/Moscow';
const dayPattern=/^\d{4}-\d{2}-\d{2}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isId=(value:unknown):value is string=>typeof value==='string'&&uuid.test(value)&&!/^0{8}(?:-0{4}){3}-0{12}$/.test(value);
export const moscowDay=(value:Date)=>new Intl.DateTimeFormat('sv-SE',{timeZone:MOSCOW,year:'numeric',month:'2-digit',day:'2-digit'}).format(value);
export function shiftDay(day:string,offset:number){const value=new Date(day+'T12:00:00Z');value.setUTCDate(value.getUTCDate()+offset);return value.toISOString().slice(0,10);}
function isDay(value:unknown):value is string{return typeof value==='string'&&dayPattern.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}
function isInstant(value:unknown):value is string{return typeof value==='string'&&/T.*(?:Z|[+-]\d\d:\d\d)$/i.test(value)&&Number.isFinite(Date.parse(value));}
export const lessonPath='student/lessons';
export function progressPath(days:number,now=new Date()){const to=shiftDay(moscowDay(now),1);return 'student/progress?from='+shiftDay(to,-days)+'&to='+to;}
export function isStudentProgressPath(path:string){const m=/^student\/progress\?from=(\d{4}-\d{2}-\d{2})&to=(\d{4}-\d{2}-\d{2})$/.exec(path);if(!m||!isDay(m[1])||!isDay(m[2])||m[1]<'2000-01-01'||m[2]>'9998-12-31')return false;const days=(Date.parse(m[2])-Date.parse(m[1]))/86400000;return days>=1&&days<=180;}
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Недоступный формат данных.');return value as Record<string,unknown>;}
const invalid=()=>{throw Error('Недоступный формат данных.');};
export type PlannedLesson={lessonId:string;classId:string;classKind:'individual'|'group';classTitle:string;lessonAt:string;durationMinutes:number};
export type LessonWindow={from:string;to:string;asOf:string;hasMore:boolean;items:PlannedLesson[]};
export function readLessons(value:unknown):LessonWindow{const x=object(value);if(!isInstant(x.from)||!isInstant(x.to)||!isInstant(x.asOf)||Date.parse(x.from)>=Date.parse(x.to)||x.limit!==100||typeof x.hasMore!=='boolean'||!Array.isArray(x.items)||x.items.length>100)return invalid();
 const from=Date.parse(x.from),to=Date.parse(x.to),asOf=Date.parse(x.asOf),seen=new Set<string>();
 const items=x.items.map(value=>{const r=object(value);if(!isId(r.lessonId)||!isId(r.classId)||seen.has(r.lessonId)||!(r.classKind==='individual'||r.classKind==='group')||typeof r.classTitle!=='string'||!r.classTitle.trim()||!isInstant(r.lessonAt)||Date.parse(r.lessonAt)<Math.max(from,asOf)||Date.parse(r.lessonAt)>=to||!Number.isInteger(r.durationMinutes)||Number(r.durationMinutes)<=0)return invalid();seen.add(r.lessonId);return {lessonId:r.lessonId,classId:r.classId,classKind:r.classKind,classTitle:r.classTitle,lessonAt:r.lessonAt,durationMinutes:Number(r.durationMinutes)} as PlannedLesson;}).sort((a,b)=>Date.parse(a.lessonAt)-Date.parse(b.lessonAt)||a.lessonId.localeCompare(b.lessonId));
 return {from:x.from,to:x.to,asOf:x.asOf,hasMore:x.hasMore,items};
}
export const progressKeys=['liveTests','historicalTests','mockResults','mockSessions','mockTasks','homework'] as const;
export type ProgressKey=typeof progressKeys[number];
export type ProgressEntry={id:string;title:string;taskNumber:number|null;date:string|null;completedAt:string|null;scorePercent:number|null;rawScore:number|null;maxScore:number|null;secondaryScore:number|null;gradeMark:number|null;answered:boolean|null;isCorrect:boolean|null};
export type ProgressSource={items:ProgressEntry[];hasMore:boolean};
export type ProgressView={from:string;toExclusive:string;sources:Record<ProgressKey,ProgressSource>};
function integer(value:unknown):number|null{if(value===null)return null;if(typeof value!=='number'||!Number.isSafeInteger(value))return invalid();return value;}
function nullableBoolean(value:unknown):boolean|null{return value===null?null:typeof value==='boolean'?value:invalid();}
// The API's reporting window remains based on canonical Moscow dates.
function reportEntryDay(row:ProgressEntry){return row.date??moscowDay(new Date(row.completedAt!));}
// Historical dates stay exact; absolute completion timestamps use the viewer's day.
export function entryDay(row:ProgressEntry){return row.date??localDay(new Date(row.completedAt!));}
export function readProgress(value:unknown,path:string):ProgressView{const x=object(value),query=new URLSearchParams(path.split('?')[1]);if(!isDay(x.from)||!isDay(x.toExclusive)||x.from!==query.get('from')||x.toExclusive!==query.get('to')||x.timeZone!==MOSCOW||x.limitPerSource!==100)return invalid();
 const sources={} as Record<ProgressKey,ProgressSource>;
 for(const key of progressKeys){const s=object(x[key]);if(typeof s.hasMore!=='boolean'||!Array.isArray(s.items)||s.items.length>100)return invalid();const seen=new Set<string>();const items=s.items.map(value=>{const r=object(value);if(!isId(r.id)||seen.has(r.id)||typeof r.title!=='string'||!(r.date===null||isDay(r.date))||!(r.completedAt===null||isInstant(r.completedAt))||r.date===null&&r.completedAt===null)return invalid();seen.add(r.id);const row:ProgressEntry={id:r.id,title:r.title,taskNumber:integer(r.taskNumber),date:r.date,completedAt:r.completedAt,scorePercent:integer(r.scorePercent),rawScore:integer(r.rawScore),maxScore:integer(r.maxScore),secondaryScore:integer(r.secondaryScore),gradeMark:integer(r.gradeMark),answered:nullableBoolean(r.answered),isCorrect:nullableBoolean(r.isCorrect)};if(reportEntryDay(row)<String(x.from)||reportEntryDay(row)>=String(x.toExclusive))return invalid();return row;});sources[key]={items,hasMore:s.hasMore};}
 return {from:x.from,toExclusive:x.toExclusive,sources};
}
export const percent=(row:ProgressEntry)=>row.scorePercent!=null&&row.scorePercent>=0&&row.scorePercent<=100?row.scorePercent:null;
export const validRaw=(row:ProgressEntry)=>row.rawScore!=null&&row.maxScore!=null&&row.maxScore>0&&row.rawScore>=0&&row.rawScore<=row.maxScore;
export const shortDay=(day:string)=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
