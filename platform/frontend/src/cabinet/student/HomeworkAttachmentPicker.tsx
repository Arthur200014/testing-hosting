import {useEffect,useSyncExternalStore,useId} from 'react';
import type {StudentSessionAdapter} from './contracts';
import {getHomeworkAttachmentController,type AttachmentView} from './homework-attachments';
import {AttachmentContent} from '../shared/homework/AttachmentContent';

export function useHomeworkAttachmentView(session:StudentSessionAdapter,id:string){
 const controller=getHomeworkAttachmentController(session);
 const view=useSyncExternalStore(controller.subscribe,()=>controller.getSnapshot(id));
 useEffect(()=>{if(session.homeworkAttachments)void controller.load(id);},[controller,id,session]);
 return {controller,view};
}
export function attachmentBlocksSubmit(view:AttachmentView){
 return !!view.pending||view.phase==='loading'||view.phase==='uploading'||view.phase==='removing'||view.envelope?.attachment?.state==='uploading';
}
export const stagedAttachmentIds=(view:AttachmentView)=>view.envelope?.attachment?.state==='staged'?[view.envelope.attachment.id]:[];

export function HomeworkAttachmentPicker({session,id,submitted=false,locked=false}:{session:StudentSessionAdapter;id:string;submitted?:boolean;locked?:boolean}){
 const {controller,view}=useHomeworkAttachmentView(session,id),input=useId(),transport=session.homeworkAttachments;
 if(!transport)return null;
 const envelope=view.envelope,attachment=envelope?.attachment,pending=view.pending;
 const busy=view.phase==='loading'||view.phase==='uploading'||view.phase==='removing';
 if(submitted||attachment?.state==='sealed'){
  if(attachment?.state!=='sealed')return null;
  return <section aria-label="Вложение к ответу"><AttachmentContent key={attachment.id} assignmentId={id} attachment={attachment} read={transport.read}/></section>;
 }
 if(view.phase==='unavailable'&&!attachment&&!pending)return null;
 return <section data-tas-homework-attachment aria-label="Вложение к ответу" style={{display:'grid',gap:8,minWidth:0}}>
  {view.phase==='loading'&&<p role="status" className="tas-student-muted">Проверяем вложение…</p>}
  {attachment?.state==='staged'&&<p role="status" className="tas-student-muted" style={{overflowWrap:'anywhere'}}>Прикреплён файл: <strong>{attachment.fileName}</strong></p>}
  {attachment?.state==='uploading'&&<p role="status" className="tas-student-muted">Загрузка файла {attachment.fileName} не подтверждена.</p>}
  {pending&&<p className="tas-student-muted" style={{overflowWrap:'anywhere'}}>{pending.file.name} · {Math.ceil(pending.file.size/1024)} КБ</p>}
  {envelope?.available&&!pending&&(!attachment||attachment.state==='uploading')&&<label htmlFor={input}>Прикрепить фото или PDF
   <input id={input} type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" disabled={busy||locked} onChange={event=>{const file=event.currentTarget.files?.[0];if(file)controller.select(id,file);event.currentTarget.value='';}}/>
   <small className="tas-student-muted">Один файл, до 5 МБ.</small>
  </label>}
  {pending&&<button type="button" className="tas-student-secondary" disabled={busy||locked||!envelope?.available} onClick={()=>void controller.upload(id)}>{view.phase==='uploading'?'Загружаем файл…':pending.sha256?'Повторить загрузку':'Загрузить файл'}</button>}
  {attachment?.state==='staged'&&<AttachmentContent key={attachment.id} assignmentId={id} attachment={attachment} read={transport.read}/>}
  {(attachment||pending)&&<button type="button" className="tas-student-secondary" disabled={busy||locked} onClick={()=>void controller.remove(id)}>{view.phase==='removing'?'Убираем…':'Убрать вложение'}</button>}
  {view.message&&<p role="alert" className="tas-student-muted">{view.message}</p>}
  {view.phase==='error'&&<button type="button" className="tas-student-secondary" disabled={busy||locked} onClick={()=>void controller.load(id,true)}>Обновить вложение</button>}
 </section>;
}
