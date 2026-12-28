import {LoadingState} from '../../shared/ReadState';
import {useEffect,useState} from 'react';
import {BackButton} from '../../shared/BackButton';
import {ChapterTitle} from '../../shared/ChapterTitle';
import {DataNumber} from '../../shared/data-motion';
import {TasSelect} from '../../shared/TasSelect';
import type {TeacherStudentView,TeacherLessonView,TeacherHomeworkAssignmentView,NativeAssignmentView,TeacherTestResultView,TeacherLiveTestAttemptView,TeacherMockResultView} from '../../../../../contracts/teacher-read.generated';
import {buildReportView,type ReportModel} from './report-view';
import {TeacherReportExport} from './TeacherReportExport';
import type {ReportExportReader} from './report-export';
import '../route-base.css';
import './report-route.css';
export type ReportData={students?:TeacherStudentView[];lessons?:TeacherLessonView[];assignments?:TeacherHomeworkAssignmentView[];nativeAssignments?:NativeAssignmentView[];tests?:TeacherTestResultView[];liveTests?:TeacherLiveTestAttemptView[];mocks?:TeacherMockResultView[]};
export function getReport(data:ReportData,student:string,restricted:boolean,asOf?:Date):ReportModel|null{
 const selected=data.students?.some(s=>s.membershipId===student)?student:null;
 return selected?buildReportView(data,selected,restricted,asOf):null;
}
type Props={data:ReportData;student:string;restricted:boolean;status:'loading'|'ready'|'error';asOf?:Date;onStudent:(id:string)=>void;retry:()=>void;print:(membershipId:string)=>void;readExport?:ReportExportReader;back?:{label:string;onBack:()=>void}};
export function TeacherReportRoute({data,student,restricted,status,asOf,onStudent,retry,print,readExport,back}:Props){
 const [choose,setChoose]=useState(false);
 useEffect(()=>setChoose(false),[student]);
 const backButton=back&&<BackButton iconOnly {...back}/>;
 if(status!=='ready')return <section data-tas-react-report className="tas-report-route" data-tas-nested-page="pupil-report">{backButton}<ChapterTitle icon="navReport" tone="results">Отчёт ученика</ChapterTitle>{status==='loading'?<LoadingState variant="chart">Готовим отчёт…</LoadingState>:<div role="alert" data-tas-read-state="error">Данные отчёта недоступны. <button type="button" onClick={retry}>Повторить</button></div>}</section>;
 const report=getReport(data,student,restricted,asOf);
 return <section data-tas-react-report className="tas-report-route" data-tas-nested-page="pupil-report"><header><div>{backButton}<ChapterTitle icon="navReport" tone="results">Отчёт ученика</ChapterTitle></div><div className="tas-report-controls">{report&&!choose?<div className="tas-report-context"><strong>{report.name}</strong><small>{report.program}</small>{(data.students?.length??0)>1&&<button type="button" onClick={()=>setChoose(true)}>Изменить ученика</button>}</div>:<label>Ученик<TasSelect value={report?.membershipId??''} onChange={e=>{onStudent(e.target.value);setChoose(false);}}><option value="">Выберите ученика</option>{data.students?.map(s=><option key={s.membershipId} value={s.membershipId}>{s.studentName}{s.programName?' · '+s.programName:''}</option>)}</TasSelect></label>}{report&&<><button type="button" disabled={!report.hasLessons} onClick={()=>print(report.membershipId)}>Печать / PDF</button>{readExport&&<TeacherReportExport key={report.membershipId} membershipId={report.membershipId} read={readExport}/>}</>}</div></header>
 {!report?<p>{student?'Выбранный ученик недоступен. Выберите доступного ученика.':data.students?.length?'Выберите ученика для просмотра отчёта.':'Отчёт появится, когда ученик примет приглашение в класс.'}</p>:<><section data-tas-surface className="tas-report-panel tas-report-identity"><p>{report.program}</p><h2>{report.name}</h2><p>{report.hasLessons?report.period:'Занятий пока нет. Отчёт появится после первой записи.'}</p>{report.restricted&&<p>Отчёт только по назначенным классам. Глобальные тесты и пробники недоступны; итог 80/20 не рассчитывается.</p>}</section>{report.hasLessons&&<><div className="tas-report-metrics">{[...report.metrics.slice(-1),...report.metrics.slice(0,-1)].map((m,index)=><section key={m.label} data-tas-surface data-tas-tone={index===0?'results':undefined} className="tas-report-panel" data-report-primary={index===0||undefined}><p>{m.label}</p><strong><DataNumber value={m.numericValue} motionKey={'teacher-report:'+report.membershipId+':'+m.label} format={n=>String(Math.round(n))+m.suffix} missing={m.value}/></strong><small>{m.note}</small></section>)}</div>
 {report.panels.map(p=><section data-tas-surface className="tas-report-panel" key={p.title}><h2>{p.title}</h2>{p.items.length?<ul>{p.items.map((row,i)=><li key={i}><div><strong>{row.title}</strong>{row.details.map((v,j)=><small key={j}>{v}</small>)}{row.feedback&&<small>{row.feedback}</small>}</div><span className={row.warn?'tas-report-warn':''}>{row.pill}</span></li>)}</ul>:<p>{p.empty}</p>}</section>)}</>}</>}
 </section>;
}
