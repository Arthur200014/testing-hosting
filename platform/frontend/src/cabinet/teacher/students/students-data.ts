import {localZone} from '../../shared/local-time';
import type {TeacherStudentView,TeacherLessonView,TeacherClassView,TeacherGroupClassView,TeacherSubscriptionView,Invoice,NativeAssignmentView,StudentHomeworkPage,FeedbackEditorView} from '../../../../../contracts/teacher-read.generated';
// @ts-expect-error Existing finite collection paging.
import {collectionPage} from '../../../../../tas-collection.mjs';
// @ts-expect-error Existing student roster projection.
import {rosterRows} from '../../../../../teacher-students.mjs';
// @ts-expect-error Existing membership/class/lesson resolvers and profile mutation.
import {studentMemberships,studentClassRelations,studentLessonRows,studentLessonTarget,studentEditAction,studentProfileModel,studentHomeworkKey,resolveStudentOrigin} from '../../../../../student-card.mjs';
// @ts-expect-error Existing history source rights and safe external link.
import {pupilAllowedSources,pupilWorkSources,pupilSourceUrl} from '../../../../../pupil-history.mjs';
// @ts-expect-error Existing feedback editor/save contracts.
import {feedbackEditor,feedbackSave,pupilFeedbackKey} from '../../../../../pupil-feedback.mjs';
export type StudentData={students?:TeacherStudentView[];classes?:TeacherClassView[];groups?:TeacherGroupClassView[];lessons?:TeacherLessonView[];invoices?:Invoice[];subscriptions?:TeacherSubscriptionView[];programs?:{id:string;displayName:string}[];[key:string]:unknown};
export type StudentTab='attendance'|'tasks'|'results'|'feedback'|'classes'|'profile';
export type Source='native'|'imported'|'liveTests'|'tests'|'mocks'|'mockTasks'|'mockSessions';
export type Card={membershipId:string;restricted:boolean;tab:StudentTab;month:string;classFilter:string;workSource?:Source;workMonth?:string;workClass?:string;workPage?:number;workId?:string;workMock?:{id:string;date:string};origin?:Origin|null};
export type Origin={membershipId:string;classId:string;classKind:'individual'|'group';lessonId?:string;tab?:string;legacy?:boolean};
export type Target={classId:string;classKind:'individual'|'group';lessonId?:string;isArchived:boolean;legacy?:boolean;tab?:string};
export type Relation={id:string;title:string;classKind:'individual'|'group';membershipId:string;isApproved:boolean;programName:string;isArchived:boolean};
export type LessonRow={lesson:TeacherLessonView;participant:TeacherLessonView['participants'][number];target:Target|null};
export type StudentAction={kind:'card';membershipId:string;tab?:StudentTab}|{kind:'close'}|{kind:'card-state';patch:Partial<Card>}|{kind:'class';target:Target;membershipId?:string}|{kind:'report'|'invoices'|'subscriptions'|'archive';membershipId:string}|{kind:'retry'|'create-class'}|{kind:'work-mock';id:string}|{kind:'work-back'}|{kind:'context-route';route:'practice'|'studio'|'library'|'results'}|{kind:'plan-lesson'}|{kind:'homework-assign'}|{kind:'homework-open';id:string};
export type StudentWrite={kind:string;path:string;body:Record<string,unknown>;keys:string[]};
type RosterCard={id:string;name:string;initial:string;program:string;programTone:number;inviteClassId:string|null;balance:string;subscription:string};
type Page={page:number;pages:number;total:number};
export function roster(d:StudentData,query:string,archive:boolean,studentPage:number,groupPage:number){const model=rosterRows(d,query,archive,{students:studentPage,groups:groupPage}) as{studentCards:RosterCard[];studentPage:Page&{items:TeacherClassView[]};studentCount:number;groupCount:number};const term=query.trim().toLocaleLowerCase('ru-RU');const groups=(d.groups??[]).filter(g=>Boolean(g.isArchived)===archive&&[g.title,...g.members.map(m=>m.studentName)].some(v=>String(v??'').trim().toLocaleLowerCase('ru-RU').includes(term)));return {...model,groupPage:collectionPage(groups,{groups:groupPage},'groups',6) as Page&{items:TeacherGroupClassView[]}};}
export const memberships=(d:StudentData,id:string)=>studentMemberships(d,id) as TeacherStudentView[];
export const relations=(d:StudentData,id:string)=>studentClassRelations(d,id) as Relation[];
export const originTarget=(d:StudentData,c:Card)=>resolveStudentOrigin(d,c.origin,c.membershipId) as Target|null;
export const profile=(s:TeacherStudentView)=>studentProfileModel(s) as {program:string;details:{label:string;value:string}[]};
export function attendance(d:StudentData,c:Card){
 const month=(v:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:localZone,year:'numeric',month:'2-digit'}).format(new Date(v));
 const rows=(studentLessonRows(d,c.membershipId) as Omit<LessonRow,'target'>[]).filter(r=>(!c.month||month(r.lesson.lessonAt)===c.month)&&(!c.classFilter||(r.lesson.groupClassId?'group:'+r.lesson.groupClassId:'individual:'+r.lesson.individualClassId)===c.classFilter)).map(r=>({...r,target:studentLessonTarget(d,r) as Target|null}));
 const present=rows.filter(r=>r.participant.attendanceStatus==='Present').length,absent=rows.filter(r=>r.participant.attendanceStatus==='Absent').length;
 return {rows,present,absent,unknown:rows.length-present-absent,percent:present+absent?Math.round(present/(present+absent)*100):null};
}
export function editCommand(snapshot:TeacherStudentView,values:Record<string,string>):StudentWrite{return {...studentEditAction(snapshot,values),kind:'studentEdit:'+snapshot.membershipId};}
export function workKey(c:Card){return studentHomeworkKey(c) as string;}
export function allowedSources(c:Card){return (pupilAllowedSources(c.tab,c.restricted) as Source[]).map(id=>({id,label:String(pupilWorkSources[id])}));}
export const sourceUrl=(v:unknown)=>pupilSourceUrl(v) as string|null;
export type HistoryItem={id:string;membershipId:string;programId:string;source:Source;title:string;date:string;scorePercent:number|null;details:Record<string,unknown>;attempts?:{scorePercent:number;completedAt:string;durationSeconds:number;isLate:boolean}[]};
export type HistoryFeed={items:HistoryItem[];page:number;pageSize:number;total:number};
export function workFeed(d:StudentData,c:Card){if(!allowedSources(c).some(s=>s.id===(c.workSource??'native')))return null;const key=workKey(c),feed=d[key] as StudentHomeworkPage|HistoryFeed|undefined;const student=d.students?.find(s=>s.membershipId===c.membershipId);if(!feed||!student)return null;return {...feed,items:feed.items.filter(x=>x.membershipId===student.membershipId&&x.programId===student.programId&&((c.workSource??'native')==='native'||'source'in x&&x.source===c.workSource))};}
export function isStructuredHomework(row:unknown):row is NativeAssignmentView&{structured:true}{return Boolean(row&&typeof row==='object'&&'structured' in row&&row.structured===true);}
export function gradeCommand(d:StudentData,c:Card,id:string,score:number,feedback:string):StudentWrite{
 const row=workFeed(d,c)?.items.find(x=>x.id===id);
 if(c.workSource&&c.workSource!=='native'||!row||isStructuredHomework(row)||!('submittedAt'in row)||!row.submittedAt||row.scorePercent!==null||!Number.isFinite(score)||score<0||score>100||feedback.length>2000)throw Error('Повторно откройте доступную работу и проверьте оценку.');
 return {kind:'nativeGrade:'+id,path:'homework/native/grades',body:{assignmentId:id,scorePercent:score,feedback:feedback.trim()||null},keys:['nativeAssignments',workKey(c)]};
}
export const feedbackPayload=(d:StudentData,c:Card)=>{const payload=d[pupilFeedbackKey(c)] as FeedbackEditorView|undefined;return payload?.current?.membershipId===c.membershipId&&(!payload.draft||payload.draft.snapshot.membershipId===c.membershipId)?payload:null;};
export type FeedbackDraft={expectedRevision:number;generatedAt:string;title:string;body:string;snapshot:unknown;preview:boolean};
export function beginFeedback(payload:FeedbackEditorView,mode:'generate'|'edit'){return feedbackEditor(payload,mode) as FeedbackDraft;}
export function feedbackCommand(c:Card,draft:FeedbackDraft):StudentWrite{if(c.restricted)throw Error('Отчёт недоступен.');return {kind:'pupilFeedback:'+c.membershipId,path:'students/'+encodeURIComponent(c.membershipId)+'/feedback',body:feedbackSave(draft),keys:[pupilFeedbackKey(c)]};}
