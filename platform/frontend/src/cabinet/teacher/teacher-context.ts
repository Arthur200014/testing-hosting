import type {ProgramLookup,TeacherClassView,TeacherGroupClassView,TeacherLessonView,TeacherStudentView} from '../../../../contracts/teacher-read.generated';

// A navigation hint, never permission to read/write. Only authenticated rows may
// establish IDs and labels. It is not stored in localStorage or the public URL.
export type TeacherContext=Readonly<{
 origin:'class'|'student'|'lesson'|'calendar'|'home'; classId?:string; classKind?:'individual'|'group'; membershipId?:string;
 participantIds?:readonly string[]; lessonId?:string; programId?:string; programCode?:string;
 track?:Readonly<{exam:string;subject:string}>; number?:number; topic?:string; subtopic?:string; label?:string;
 day?:string; minute?:number; durationMinutes?:number;
}>;
const rows=<T,>(d:Readonly<Record<string,unknown>>,key:string):readonly T[]=>Array.isArray(d[key])?d[key] as T[]:[];
const unique=(values:readonly string[])=>[...new Set(values)];
const known=(value:number|undefined,min:number,max:number)=>Number.isInteger(value)&&value!>=min&&value!<=max;
const safeText=(value:unknown)=>typeof value==='string'&&value.trim()&&value.length<=200?value.trim():undefined;
const validDay=(day:unknown)=>typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;
function trackFor(code:string|undefined,displayName:string|undefined):TeacherContext['track']{
 // Platform math program codes have stable meanings; the explicit EGE base is
 // only inferred if catalogued as such. Other subjects remain user-selectable.
 if(code==='OGE_MATH')return {exam:'ОГЭ',subject:'Математика'};
 if(code==='EGE_MATH')return {exam:/базов/i.test(displayName??'')?'ЕГЭ (базовый уровень)':'ЕГЭ (профильный уровень)',subject:'Математика'};
 return undefined;
}
function dayAndMinute(instant:string):{day:string;minute:number}|null{
 const date=new Date(instant);if(!Number.isFinite(+date))return null;
 const day=new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
 return {day,minute:date.getHours()*60+date.getMinutes()};
}
function taskNumber(lesson:TeacherLessonView,members:readonly string[]){
 // The persisted field can be free text. Only an unambiguous single numerical
 // topic is inherited; multiple numbers, historical labels and missing values
 // never become an arbitrary first number.
 const selection=lesson.participants.filter(p=>members.includes(p.membershipId));
 if(!selection.length)return undefined;
 const values=selection.map(p=>p.taskNumbers?.trim()??'');
 if(!values.every(v=>/^\d{1,2}$/.test(v)&&v===values[0]))return undefined;
 const n=Number(values[0]);return known(n,1,25)?n:undefined;
}
export function resolveTeacherContext(request:TeacherContext,data:Readonly<Record<string,unknown>>,lesson?:TeacherLessonView|null):TeacherContext{
 if(!['class','student','lesson','calendar','home'].includes(request.origin))throw Error('Контекст недоступен.');
 const students=rows<TeacherStudentView>(data,'students');
 const programs=rows<ProgramLookup>(data,'programs');
 let classId=request.classId,classKind=request.classKind;
 if(request.lessonId){
  if(!lesson||lesson.id!==request.lessonId)throw Error('Занятие недоступно.');
  const savedKind=lesson.groupClassId?'group':lesson.individualClassId?'individual':undefined;
  const savedId=lesson.groupClassId??lesson.individualClassId??undefined;
  if(classId&&classId!==savedId||classKind&&classKind!==savedKind)throw Error('Контекст занятия изменился.');
  classId=savedId;classKind=savedKind;
 }else if(request.origin==='lesson')throw Error('Занятие не выбрано.');
 if(Boolean(classId)!==Boolean(classKind))throw Error('Класс недоступен.');
 const individual=classKind==='individual'?rows<TeacherClassView>(data,'classes').find(c=>c.id===classId&&!c.isArchived):undefined;
 const group=classKind==='group'?rows<TeacherGroupClassView>(data,'groups').find(c=>c.id===classId&&!c.isArchived):undefined;
 if(classId&&!individual&&!group)throw Error('Класс недоступен.');
 const classMemberIds=individual?(individual.studentMembershipId?[individual.studentMembershipId]:[]):group?group.members.filter(m=>m.isApproved).map(m=>m.membershipId):undefined;
 const lessonIds=lesson?.participants.map(p=>p.membershipId);
 const available=lessonIds?(classMemberIds?lessonIds.filter(id=>classMemberIds.includes(id)):lessonIds):classMemberIds;
 const membershipId=request.membershipId;
 if(membershipId&&(!students.some(s=>s.membershipId===membershipId)||available&&!available.includes(membershipId)))throw Error('Ученик не относится к открытому контексту.');
 const requested=request.participantIds?unique(request.participantIds):membershipId?[membershipId]:available??[];
 if(membershipId&&requested.some(id=>id!==membershipId))throw Error('Контекст ученика не совпадает с участниками.');
 if(requested.some(id=>!students.some(s=>s.membershipId===id)||available&&!available.includes(id)))throw Error('Состав участников изменился.');
 if(request.origin==='student'&&!membershipId)throw Error('Выберите ученика.');
 if(request.origin==='class'&&!classId)throw Error('Выберите класс.');
 const sampled=students.filter(s=>requested.includes(s.membershipId));
 const programIds=unique(sampled.map(x=>x.programId).concat(!sampled.length&&individual?.programId?[individual.programId]:[]));
 const programId=programIds.length===1?programIds[0]:undefined;
 if(request.programId&&request.programId!==programId)throw Error('Программа контекста изменилась.');
 const explicitProgram=programs.find(p=>p.id===programId);
 const memberProgram=sampled.find(s=>s.programId===programId);
 const programCode=explicitProgram?.code??memberProgram?.programCode;
 const track=trackFor(programCode,explicitProgram?.displayName??memberProgram?.programName);
 const date=lesson?dayAndMinute(lesson.lessonAt):null;
 const day=date?.day??(validDay(request.day)?request.day:undefined);
 const minute=date?.minute??(known(request.minute,0,1439)?request.minute:undefined);
 const durations=lesson?.participants.filter(p=>requested.includes(p.membershipId)).map(p=>p.durationMinutes)??[];
 const durationMinutes=durations.length&&durations.every(n=>n===durations[0])?durations[0]:lesson?undefined:individual?.durationMinutes??group?.durationMinutes??(known(request.durationMinutes,1,1440)?request.durationMinutes:undefined);
 const number=lesson?taskNumber(lesson,requested):(known(request.number,1,25)?request.number:undefined);
 const label=membershipId?sampled.find(x=>x.membershipId===membershipId)?.studentName:individual?.title??group?.title??(sampled.length===1?sampled[0].studentName:lesson?'Занятие':undefined);
 return Object.freeze({origin:request.origin,...(classId&&classKind?{classId,classKind}:{}),...(membershipId?{membershipId}:{}),...(requested.length?{participantIds:Object.freeze(requested)}:{}),...(request.lessonId?{lessonId:request.lessonId}:{}),...(programId?{programId}:{}),...(programCode?{programCode}:{}),...(track?{track}:{}),...(label?{label}:{}),...(day?{day}:{}),...(minute===undefined?{}:{minute}),...(durationMinutes==null?{}:{durationMinutes}),...(number?{number}:{}),...(safeText(request.topic)?{topic:safeText(request.topic)}:{}),...(safeText(request.subtopic)?{subtopic:safeText(request.subtopic)}:{})});
}
export function contextKey(c:TeacherContext|null|undefined){return c?[c.origin,c.classKind,c.classId,c.membershipId,c.lessonId,c.programId,c.number,c.topic,c.subtopic,c.day,c.minute,...(c.participantIds??[])].join(':'):'global';}
