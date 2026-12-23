import {DataNumber} from '../../shared/data-motion';
import {TasSelect} from '../../shared/TasSelect';
import type {TeacherStudentView,TeacherLessonView,TeacherHomeworkAssignmentView,NativeAssignmentView,TeacherTestResultView,TeacherLiveTestAttemptView,TeacherMockResultView} from '../../../../../contracts/teacher-read.generated';
// @ts-expect-error Existing authoritative report model.
import {teacherReportModel} from '../../../../../teacher-report.mjs';
// @ts-expect-error Existing deadline status.
import {nativeHomeworkDeadlineStatus} from '../../../../../homework-deadline.mjs';
import '../route-base.css';
import './report-route.css';
export type ReportData={students?:TeacherStudentView[];lessons?:TeacherLessonView[];assignments?:TeacherHomeworkAssignmentView[];nativeAssignments?:NativeAssignmentView[];tests?:TeacherTestResultView[];liveTests?:TeacherLiveTestAttemptView[];mocks?:TeacherMockResultView[]};
type Item={title:string;details:string[];pill:string;warn:boolean;feedback:string};
type ReportModel={membershipId:string;students:{id:string;label:string}[];name:string;program:string;hasLessons:boolean;restricted:boolean;period:string;metrics:{label:string;value:string;note:string;numericValue:number|null;suffix:string}[];panels:{title:string;empty:string;items:Item[]}[]};
const date=(v:string|null|undefined)=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(new Date(v)):'Дата не указана';
export function getReport(data:ReportData,student:string,restricted:boolean,asOf?:Date):ReportModel|null{
 const selected=data.students?.some(s=>s.membershipId===student)?student:data.students?.[0]?.membershipId;
 return selected?teacherReportModel(data,selected,{date,deadline:(x:NativeAssignmentView)=>nativeHomeworkDeadlineStatus(x,asOf??new Date()),restricted,asOf}):null;
}
type Props={data:ReportData;student:string;restricted:boolean;status:'loading'|'ready'|'error';asOf?:Date;onStudent:(id:string)=>void;retry:()=>void;print:(membershipId:string)=>void};
export function TeacherReportRoute({data,student,restricted,status,asOf,onStudent,retry,print}:Props){
 if(status!=='ready')return <section data-tas-react-report className="tas-report-route"><h1>Отчёт ученика</h1>{status==='loading'?<p role="status" data-tas-read-state="loading">Готовим отчёт…</p>:<div role="alert" data-tas-read-state="error">Данные отчёта недоступны. <button type="button" onClick={retry}>Повторить</button></div>}</section>;
 const report=getReport(data,student,restricted,asOf);
 return <section data-tas-react-report className="tas-report-route"><header><div><h1>Отчёт ученика</h1><p>Последние восемь занятий.</p></div>{report&&<div className="tas-report-controls"><label>Ученик<TasSelect value={report.membershipId} onChange={e=>onStudent(e.target.value)}>{report.students.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</TasSelect></label><button type="button" disabled={!report.hasLessons} onClick={()=>print(report.membershipId)}>Печать / PDF</button></div>}</header>
 {!report?<p>Добавьте ученика, чтобы посмотреть отчёт.</p>:<><section data-tas-surface className="tas-report-panel"><p>{report.program}</p><h2>{report.name}</h2><p>{report.hasLessons?report.period:'Занятий пока нет. Отчёт появится после первой записи.'}</p>{report.restricted&&<p>Отчёт только по назначенным классам. Глобальные тесты и пробники недоступны; итог 80/20 не рассчитывается.</p>}</section>{report.hasLessons&&<><div className="tas-report-metrics">{report.metrics.map(m=><section key={m.label} data-tas-surface className="tas-report-panel"><p>{m.label}</p><strong><DataNumber value={m.numericValue} motionKey={'teacher-report:'+report.membershipId+':'+m.label} format={n=>String(Math.round(n))+m.suffix} missing={m.value}/></strong><small>{m.note}</small></section>)}</div>
 {report.panels.map(p=><section data-tas-surface className="tas-report-panel" key={p.title}><h2>{p.title}</h2>{p.items.length?<ul>{p.items.map((row,i)=><li key={i}><div><strong>{row.title}</strong>{row.details.map((v,j)=><small key={j}>{v}</small>)}{row.feedback&&<small>{row.feedback}</small>}</div><span className={row.warn?'tas-report-warn':''}>{row.pill}</span></li>)}</ul>:<p>{p.empty}</p>}</section>)}</>}</>}
 </section>;
}
