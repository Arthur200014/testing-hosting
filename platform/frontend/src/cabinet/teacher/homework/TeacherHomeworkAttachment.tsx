import {TeacherHomeworkPdfText} from './TeacherHomeworkPdfText';
import {TeacherHomeworkPrintedOcr} from './TeacherHomeworkPrintedOcr';
import {useEffect,useState} from 'react';
import {parseHomeworkAttachments,attachmentMessage,type HomeworkAttachment,type HomeworkAttachmentReader} from '../../shared/homework/attachments';
import {AttachmentContent} from '../../shared/homework/AttachmentContent';
export type TeacherHomeworkAttachmentTransport={list:(id:string,signal:AbortSignal)=>Promise<unknown>;read:HomeworkAttachmentReader};
export function TeacherHomeworkAttachment({assignmentId,transport}:{assignmentId:string;transport:TeacherHomeworkAttachmentTransport}){
 const [attachment,setAttachment]=useState<HomeworkAttachment|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();setAttachment(null);setError('');
  void transport.list(assignmentId,controller.signal).then(result=>{
   const value=parseHomeworkAttachments(result,assignmentId,'teacher');
   if(!controller.signal.aborted)setAttachment(value.attachment);
  },caught=>{if(!controller.signal.aborted&&![404,403].includes((caught as {status?:number})?.status??0))setError(attachmentMessage(caught,'Не удалось проверить вложение.'));}).catch(caught=>{if(!controller.signal.aborted)setError(attachmentMessage(caught,'Не удалось проверить вложение.'));});
  return()=>controller.abort();
 },[assignmentId,transport,retry]);
 if(error)return <section aria-label="Вложение ученика"><p role="alert">{error} <button type="button" onClick={()=>setRetry(n=>n+1)}>Повторить</button></p></section>;
 if(!attachment)return null;
 return <section className="tas-dz-block" data-tas-homework-submission-attachment aria-label="Вложение ученика">
  <h4>Вложение ученика</h4>
  <AttachmentContent key={attachment.id} assignmentId={assignmentId} attachment={attachment} read={transport.read}/>
  {attachment.contentType==='application/pdf'&&<TeacherHomeworkPdfText key={attachment.id} assignmentId={assignmentId} attachment={attachment} read={transport.read}/>}
  {(attachment.contentType==='image/png'||attachment.contentType==='image/jpeg')&&<TeacherHomeworkPrintedOcr key={assignmentId+':'+attachment.id+':'+attachment.sha256} assignmentId={assignmentId} attachment={attachment} read={transport.read}/>}
  <p className="tas-dz-muted">Файл проверяется преподавателем. Числовая рекомендация не учитывает содержимое изображения или PDF.</p>
 </section>;
}
