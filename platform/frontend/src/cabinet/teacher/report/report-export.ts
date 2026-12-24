import {validStudioMediaId} from '../../shared/studio/media-binary';
import {buildReportView,type ReportModel} from './report-view';
const maxBytes=1024*1024;
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const guid=(value:unknown):value is string=>typeof value==='string'&&validStudioMediaId(value);
const date=(value:unknown):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const plain=(value:unknown,limit=500):value is string=>typeof value==='string'&&value.length<=limit;
const nullableText=(value:unknown,limit=10000)=>value===null||plain(value,limit);
const nullableDate=(value:unknown)=>value===null||date(value);
const score=(value:unknown)=>value===null||typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=100;
const numeric=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const malformed=()=>Error('Сервер не подтвердил данные выгрузки.');
/** Only bounded JSON from the existing authorized export route. */
export async function readReportExportResponse(response:Response,signal:AbortSignal){
 const header=response.headers.get('content-length'),length=header===null?null:Number(header);
 const encoding=response.headers.get('content-encoding');const exactLength=encoding&&encoding.toLowerCase()!=='identity'?null:length;
 if(!response.ok||response.headers.get('content-type')?.split(';')[0].trim()!=='application/json'||!response.body||length!==null&&(!Number.isSafeInteger(length)||length<1||length>maxBytes)){
  void response.body?.cancel().catch(()=>{});throw Object.assign(malformed(),{status:response.ok&&length!==null&&length>maxBytes?413:response.status});
 }
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,text='';
 try{while(true){signal.throwIfAborted();const value=await reader.read();if(value.done)break;size+=value.value.byteLength;if(size>maxBytes)throw Object.assign(malformed(),{status:413});text+=decoder.decode(value.value,{stream:true});}text+=decoder.decode();signal.throwIfAborted();if(size<1||exactLength!==null&&size!==exactLength)throw malformed();return JSON.parse(text) as unknown;}
 catch(error){void reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
}
function rows<T>(value:unknown,cap:number,parse:(row:Record<string,unknown>)=>T):T[]{
 if(!Array.isArray(value)||value.length>cap)throw malformed();
 return value.map(value=>parse(object(value)));
}
export function parseReportExport(value:unknown,expected:string){
 const {asOf,restricted,students,lessons,assignments,nativeAssignments,tests,liveTests,mocks}=object(value);
 if(!guid(expected)||!date(asOf)||typeof restricted!=='boolean'||new TextEncoder().encode(JSON.stringify(value)).length>maxBytes)throw malformed();
 const owned=(value:unknown)=>value===expected;
 const studentRows=rows(students,1,({membershipId,studentName,programName})=>{
  if(!owned(membershipId)||!plain(studentName)||!plain(programName))throw malformed();
  return {membershipId,studentName,programName};
 });
 if(studentRows.length!==1)throw malformed();
 const lessonRows=rows(lessons,8,({id,lessonAt,participants})=>{
  if(!guid(id)||!date(lessonAt)||Date.parse(lessonAt)>Date.parse(asOf))throw malformed();
  const members=rows(participants,1,({membershipId,durationMinutes,taskNumbers,topicComment,attendanceStatus})=>{
   if(!owned(membershipId)||!numeric(durationMinutes)||!nullableText(taskNumbers,4096)||!nullableText(topicComment,10000)||!plain(attendanceStatus,60))throw malformed();
   return {membershipId,durationMinutes,taskNumbers,topicComment,attendanceStatus};
  });
  if(members.length!==1)throw malformed();
  return {id,lessonAt,participants:members};
 });
 const catalogRows=rows(assignments,300,({id,membershipId,name,assignedAt,deadlineAt,submittedAt,status,scorePercent})=>{
  if(!guid(id)||!owned(membershipId)||!plain(name,1000)||!date(assignedAt)||!nullableDate(deadlineAt)||!nullableDate(submittedAt)||!plain(status,100)||!score(scorePercent))throw malformed();
  return {id,membershipId,name,assignedAt,deadlineAt,submittedAt,status,scorePercent};
 });
 const nativeRows=rows(nativeAssignments,300,({id,membershipId,title,assignedAt,deadlineAt,submittedAt,scorePercent,teacherFeedback,gradedAt})=>{
  if(!guid(id)||!owned(membershipId)||!plain(title,1000)||!date(assignedAt)||!nullableDate(deadlineAt)||!nullableDate(submittedAt)||!score(scorePercent)||!nullableText(teacherFeedback,10000)||!nullableDate(gradedAt))throw malformed();
  return {id,membershipId,title,assignedAt,deadlineAt,submittedAt,scorePercent,teacherFeedback,gradedAt};
 });
 const testRows=rows(tests,restricted?0:300,({testId,membershipId,testDate,topicName,taskNumber,scorePercent})=>{
  if(!plain(testId,500)||!owned(membershipId)||!date(testDate)||!nullableText(topicName,1000)||!numeric(taskNumber)||!score(scorePercent))throw malformed();
  return {testId,membershipId,testDate,topicName,taskNumber,scorePercent};
 });
 const liveRows=rows(liveTests,restricted?0:300,({testId,membershipId,completedAt,topic,taskNumber,percent})=>{
  if(!plain(testId,500)||!owned(membershipId)||!date(completedAt)||!nullableText(topic,1000)||!numeric(taskNumber)||!score(percent))throw malformed();
  return {testId,membershipId,completedAt,topic,taskNumber,percent};
 });
 const mockRows=rows(mocks,restricted?0:300,({membershipId,mockDate,variantName,primaryScore,maxPrimaryScore,scorePercent})=>{
  if(!owned(membershipId)||!date(mockDate)||!nullableText(variantName,1000)||!numeric(primaryScore)||!numeric(maxPrimaryScore)||!score(scorePercent))throw malformed();
  return {membershipId,mockDate,variantName,primaryScore,maxPrimaryScore,scorePercent};
 });
 const data={students:studentRows,lessons:lessonRows,assignments:catalogRows,nativeAssignments:nativeRows,tests:testRows,liveTests:liveRows,mocks:mockRows};
 const report=buildReportView(data,expected,restricted,new Date(asOf));if(!report)throw malformed();
 return {report,asOf};
}
/** Quote every cell; prevent spreadsheet formula evaluation even after leading whitespace. */
export function csvCell(value:string){
 const safe=/^[\t\r\n]|^[\s\p{Cc}\p{Cf}]*[=+\-@]/u.test(value)?"'"+value:value;
 return '"'+safe.replace(/"/g,'""')+'"';
}
export function reportCsv(report:ReportModel){
 const output=[['Раздел','Название','Сведения','Результат','Статус','Комментарий'],
  ['Отчёт',report.name,report.program,'',report.restricted?'По назначенным классам':'',''],
  ['Отчёт','Период',report.hasLessons?report.period:'Занятий пока нет.','','','']];
 if(report.hasLessons){
  for(const metric of report.metrics)output.push(['Итоги',metric.label,metric.note,metric.value==='—'?'':metric.value,'','']);
  for(const panel of report.panels){
   if(!panel.items.length){output.push([panel.title,'',panel.empty,'','','']);continue;}
   for(const item of panel.items){
    const percent=/^\d+(?:[.,]\d+)?%$/.test(item.pill);
    output.push([panel.title,item.title,item.details.join(' · '),percent?item.pill:'',!percent&&item.pill!=='—'?item.pill:'',item.feedback]);
   }
  }
 }
 const csv='\uFEFF'+output.map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n';
 if(new TextEncoder().encode(csv).length>maxBytes)throw Error('Отчёт слишком большой для выгрузки.');
 return csv;
}
export type ReportExportReader=(membershipId:string,signal:AbortSignal)=>Promise<unknown>;
