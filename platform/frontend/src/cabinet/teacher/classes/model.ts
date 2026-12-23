import type {ClassCard, ClassesData, Cover, Format, Member, SavedClass} from './types.js';
import type {TeacherLessonView} from '../../../../../contracts/teacher-read.generated';

const CLASS_FORMATS: readonly Format[]=['individual','pair','group'];
export {CLASS_FORMATS};
export const FORMAT_LABELS:Record<Format,string>={individual:'Индивидуальные',pair:'Парные',group:'Групповые'};
export const COVER_LABELS: Record<Cover,string>={lavender:'Лаванда',sky:'Небо',peach:'Персик',mint:'Мята'};
const dateFmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short'});
const timeFmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'});
const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
export const normalizeText=(input:string)=>input.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru-RU');
export const initials=(title:string)=>title.trim().split(/\s+/u).slice(0,2).map(part=>Array.from(part)[0]??'').join('').toLocaleUpperCase('ru-RU')||'К';
export const plural=(n:number,singular:string,few:string,many:string)=>n+' '+(n%100>=11&&n%100<=14?many:n%10===1?singular:n%10>=2&&n%10<=4?few:many);
export function formatLesson(value: string) {
  const ms=Date.parse(value);
  return Number.isFinite(ms)?{day:dateFmt.format(ms),time:timeFmt.format(ms)}:null;
}
export function todayLesson(value:string, now:number) {
  const ms=Date.parse(value);
  return Number.isFinite(ms)&&dayFmt.format(ms)===dayFmt.format(now);
}
export function coverValue(value: unknown): Cover {
  return typeof value==='string'&&Object.hasOwn(COVER_LABELS,value) ? value as Cover : 'lavender';
}
const isGroup=(saved:SavedClass)=>'members' in saved;
export function buildClasses(data:ClassesData, now:number, includeLegacy:boolean):readonly ClassCard[] {
  const future=data.lessons.filter(l=>{
    const time=Date.parse(l.lessonAt);
    return Number.isFinite(time)&&time>=now&&!l.completedAt;
  }).sort((a,b)=>Date.parse(a.lessonAt)-Date.parse(b.lessonAt)||a.id.localeCompare(b.id));
  const nextByClass=new Map<string,TeacherLessonView>(), nextByMember=new Map<string,TeacherLessonView>();
  for(const l of future){
    const classKey=l.individualClassId?'individual:'+l.individualClassId:l.groupClassId?'group:'+l.groupClassId:'';
    if(classKey){if(!nextByClass.has(classKey))nextByClass.set(classKey,l);continue;}
    // An unlinked historic lesson can follow its learner; a different saved group can't be assigned to an individual class.
    for(const p of l.participants)if(!nextByMember.has(p.membershipId))nextByMember.set(p.membershipId,l);
  }
  const students=new Map(data.students.map(s=>[s.membershipId,s])), assigned=new Set<string>();
  const savedRows:ClassCard[]=[...data.classes,...data.groups].map(saved=>{
    const group=isGroup(saved), kind=group?'group':'individual', key=kind+':'+saved.id;
    let members:readonly Member[]=[], studentId:string|null=null;
    if(group)members=saved.members.map(m=>({membershipId:m.membershipId,name:m.studentName,programName:m.programName,approved:m.isApproved}));
    else {
      studentId=saved.studentMembershipId; assigned.add(studentId);
      const student=students.get(studentId);
      members=[{membershipId:studentId,name:student?.studentName??saved.studentName,programName:student?.programName??saved.programName,approved:true}];
    }
    const archived=saved.isArchived;
    return {
      key,title:saved.title, description:saved.description, format:group?(saved.capacity===2?'pair':'group'):'individual',
      target:{key,id:saved.id,kind,revision:saved.revision,title:saved.title,archived},
      members, membershipId:studentId, programs:[...new Set(members.map(m=>m.programName).filter(Boolean))],
      nearest:archived?null:(nextByClass.get(key)??(studentId?nextByMember.get(studentId):null)??null),
      capacity:group?saved.capacity:null,autoApproveInvites:group?saved.autoApproveInvites:null,coverStyle:coverValue(saved.coverStyle),
      archived,saved,
    };
  });
  if(!includeLegacy)return savedRows;
  return [...savedRows,...data.students.filter(s=>!assigned.has(s.membershipId)).map(s=>({
    key:'legacy:'+s.membershipId,title:s.studentName,description:'',format:'individual' as const,target:null,
    members:[{membershipId:s.membershipId,name:s.studentName,programName:s.programName,approved:true}],
    membershipId:s.membershipId, programs:s.programName?[s.programName]:[],nearest:nextByMember.get(s.membershipId)??null,
    capacity:null,autoApproveInvites:null,coverStyle:'lavender',archived:false,saved:null,
  }))];
}
export type ClassesFilters=Readonly<{query:string;archived:boolean;format:'all'|Format;program:string;schedule:'all'|'today'|'none';sort:'nearest'|'name'}>;
export function filterClasses(rows:readonly ClassCard[],filters:ClassesFilters,now:number) {
  const q=normalizeText(filters.query);
  return rows.filter(x=>x.archived===filters.archived&&
    (filters.format==='all'||x.format===filters.format)&&
    (!filters.program||x.programs.includes(filters.program))&&
    (filters.schedule==='all'||(filters.schedule==='none'?!x.nearest:!!x.nearest&&todayLesson(x.nearest.lessonAt,now)))&&
    (!q||normalizeText([x.title,...x.programs,...x.members.map(m=>m.name)].join(' ')).includes(q))
  ).sort((a,b)=>(filters.sort==='nearest'?(a.nearest?Date.parse(a.nearest.lessonAt):Infinity)-(b.nearest?Date.parse(b.nearest.lessonAt):Infinity)||0:0)||
    a.title.localeCompare(b.title,'ru-RU')||a.key.localeCompare(b.key));
}
