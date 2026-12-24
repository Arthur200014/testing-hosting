import type {StudentSessionAdapter} from './contracts';
import {statusOf} from './contracts';
import {parseHomeworkAttachments,validHomeworkUploadFile,homeworkAttachmentDigest,attachmentMessage,type HomeworkAttachmentEnvelope} from '../shared/homework/attachments';

type Pending=Readonly<{id:string;file:File;sha256?:string}>;
export type AttachmentView=Readonly<{phase:'idle'|'loading'|'ready'|'uploading'|'removing'|'error'|'unavailable';envelope?:HomeworkAttachmentEnvelope;pending?:Pending;message?:string}>;
const empty:AttachmentView={phase:'idle'};
type Row={view:AttachmentView;operation?:AbortController};
const controllers=new WeakMap<StudentSessionAdapter,HomeworkAttachmentController>();
export type HomeworkAttachmentController=ReturnType<typeof createController>;
export function disposeHomeworkAttachmentController(session:StudentSessionAdapter){controllers.get(session)?.dispose();}
export function getHomeworkAttachmentController(session:StudentSessionAdapter){
 const prior=controllers.get(session);if(prior)return prior;
 const value=createController(session);controllers.set(session,value);return value;
}
function createController(session:StudentSessionAdapter){
 const rows=new Map<string,Row>(),listeners=new Set<()=>void>();let identity='',write:AbortController|null=null,disposed=false,version=0;
 function scope(){const s=session.getSnapshot();return s.phase==='ready'&&s.account?s.account.workspaceId+'/'+s.account.id+'/'+s.sessionVersion:'';}
 function clear(){for(const row of rows.values())row.operation?.abort();rows.clear();write=null;}
 function emit(){version++;listeners.forEach(listener=>listener());}
 function sync(){const current=scope();if(current!==identity){clear();identity=current;emit();}}
 const unsubscribe=session.subscribe(sync);sync();
 const rowFor=(id:string)=>{let row=rows.get(id);if(!row){row={view:empty};rows.set(id,row);}return row;};
 function change(row:Row,view:AttachmentView){row.view=view;emit();}
 const alive=(id:string,row:Row,operation:AbortController)=>!disposed&&scope()===identity&&rows.get(id)===row&&row.operation===operation&&!operation.signal.aborted;
 function reconcile(row:Row,envelope:HomeworkAttachmentEnvelope){
  const pending=row.view.pending,actual=envelope.attachment;
  if(actual?.state==='sealed'){change(row,{phase:'ready',envelope});return;}
  if(pending&&actual?.id===pending.id&&actual.state==='staged'){
   if(pending.sha256!==actual.sha256||pending.file.size!==actual.sizeBytes||pending.file.name!==actual.fileName)throw Error('Подтверждён другой файл.');
   change(row,{phase:'ready',envelope});return;
  }
  change(row,{phase:'ready',envelope,...(pending?{pending}:{}),
   ...(actual?.state==='uploading'?{message:'Загрузка не подтверждена. Выберите тот же файл для повтора или уберите вложение.'}:{})});
 }
 async function load(id:string,force=false){
  sync();if(!identity||!session.homeworkAttachments||disposed)return;
  const row=rowFor(id);if(row.operation||!force&&row.view.phase!=='idle')return;
  const op=new AbortController();row.operation=op;change(row,{...row.view,phase:'loading',message:undefined});
  try{const envelope=parseHomeworkAttachments(await session.homeworkAttachments.list(id,op.signal),id,'student');if(alive(id,row,op))reconcile(row,envelope);}
  catch(caught){if(alive(id,row,op)){
   const status=statusOf(caught),known=!!row.view.envelope?.attachment||!!row.view.pending;
   change(row,{...row.view,phase:!known&&(status===404||status===403||status===503)?'unavailable':'error',message:attachmentMessage(caught,'Не удалось проверить вложение. Обновите список.')});
  }}finally{if(row.operation===op)row.operation=undefined;}
 }
 function select(id:string,file:File){
  sync();const row=rowFor(id),envelope=row.view.envelope;
  if(!identity||row.operation||row.view.pending||!envelope?.available||envelope.attachment&&envelope.attachment.state!=='uploading')return;
  if(!validHomeworkUploadFile(file)){change(row,{...row.view,message:'Выберите PDF, PNG или JPEG размером до 5 МБ.'});return;}
  const existing=envelope.attachment;
  if(existing&&(existing.fileName!==file.name||existing.sizeBytes!==file.size)){change(row,{...row.view,message:'Выберите тот же файл или уберите прежнее вложение.'});return;}
  change(row,{phase:'ready',envelope,pending:{id:existing?.id??crypto.randomUUID(),file},message:undefined});
 }
 async function upload(id:string){
  sync();const row=rowFor(id),transport=session.homeworkAttachments,pending=row.view.pending,envelope=row.view.envelope;
  if(!identity||!transport||!pending||!envelope?.available||row.operation)return;
  if(write){change(row,{...row.view,message:'Дождитесь загрузки другого файла.'});return;}
  const op=new AbortController();row.operation=write=op;change(row,{...row.view,phase:'uploading',message:undefined});
  try{
   const sha256=pending.sha256??await homeworkAttachmentDigest(pending.file);
   if(!alive(id,row,op))return;
   if(envelope.attachment&&envelope.attachment.sha256!==sha256)throw Error('Выберите исходный файл или уберите прежнее вложение.');
   change(row,{...row.view,pending:{...pending,sha256}});
   const wire=parseHomeworkAttachments(await transport.upload(id,pending.id,pending.file,op.signal),id,'student');
   if(!alive(id,row,op))return;
   if(wire.attachment?.state!=='staged'||wire.attachment.id!==pending.id)throw Error('Загрузка не подтверждена.');
   reconcile(row,wire);
  }catch(caught){if(alive(id,row,op))change(row,{...row.view,phase:'error',message:attachmentMessage(caught,(caught as Error)?.message||'Не удалось подтвердить загрузку. Повторите с тем же файлом.')});}
  finally{if(row.operation===op)row.operation=undefined;if(write===op)write=null;}
  if(rows.get(id)===row&&row.view.phase==='error'){
   // An exact GET can recover S3/DB response loss; never allocate another ID blindly.
   await load(id,true);
   if(rows.get(id)===row&&row.view.pending&&!row.view.message)change(row,{...row.view,message:'Загрузка не подтверждена. Повторите с тем же файлом.'});
  }
 }
 async function remove(id:string){
  sync();const row=rowFor(id),transport=session.homeworkAttachments,envelope=row.view.envelope;
  if(!identity||row.operation||!envelope)return;
  const target=envelope.attachment;
  if(!target){if(row.view.pending?.sha256&&row.view.phase==='error'){await load(id,true);return;}change(row,{phase:'ready',envelope});return;}
  if(target.state==='sealed'||!transport||write)return;
  const op=new AbortController();row.operation=write=op;change(row,{...row.view,phase:'removing',message:undefined});
  try{
   const next=parseHomeworkAttachments(await transport.remove(id,target.id,op.signal),id,'student');
   if(!alive(id,row,op))return;
   if(next.attachment!==null)throw Error('Удаление не подтверждено.');
   change(row,{phase:'ready',envelope:next});
  }catch(caught){if(alive(id,row,op))change(row,{...row.view,phase:'error',message:attachmentMessage(caught,'Сервер не подтвердил удаление. Обновите список.')});}
  finally{if(row.operation===op)row.operation=undefined;if(write===op)write=null;}
  if(rows.get(id)===row&&row.view.phase==='error')await load(id,true);
 }
 function selection(id:string):readonly string[]{
  sync();const view=rows.get(id)?.view??empty;
  if(view.pending||view.phase==='loading'||view.phase==='uploading'||view.phase==='removing'||view.envelope?.attachment?.state==='uploading')throw Error('Сначала завершите загрузку или уберите вложение.');
  return view.envelope?.attachment?.state==='staged'?[view.envelope.attachment.id]:[];
 }
 return {version:()=>version,pendingIds:()=>[...rows].filter(([,row])=>!!row.view.pending||row.view.envelope?.attachment?.state==='staged'||row.view.envelope?.attachment?.state==='uploading').map(([id])=>id),busy:()=>!!write,getSnapshot:(id:string)=>rows.get(id)?.view??empty,subscribe(fn:()=>void){listeners.add(fn);return()=>listeners.delete(fn);},load,select,upload,remove,selection,
  confirm(id:string){void load(id,true);},dispose(){if(disposed)return;disposed=true;clear();unsubscribe();listeners.clear();controllers.delete(session);}};
}
