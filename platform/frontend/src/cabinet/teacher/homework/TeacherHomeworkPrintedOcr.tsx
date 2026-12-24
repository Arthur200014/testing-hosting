import {useEffect,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import type {HomeworkAttachment,HomeworkAttachmentReader} from '../../shared/homework/attachments';
import {isPrintedOcrAvailable,printedOcrError,printedOcrLimits,recognizePrintedImage} from './printed-ocr';

export function TeacherHomeworkPrintedOcr({assignmentId,attachment,read}:{assignmentId:string;attachment:HomeworkAttachment;read:HomeworkAttachmentReader}){
 return <PrintedOcrScope key={assignmentId+':'+attachment.id+':'+attachment.sha256+':'+readerIdentity(read)} assignmentId={assignmentId} attachment={attachment} read={read}/>;
}
const readerIds=new WeakMap<HomeworkAttachmentReader,number>();
let nextReader=0;
function readerIdentity(read:HomeworkAttachmentReader){let id=readerIds.get(read);if(id===undefined){id=++nextReader;readerIds.set(read,id);}return id;}
function PrintedOcrScope({assignmentId,attachment,read}:{assignmentId:string;attachment:HomeworkAttachment;read:HomeworkAttachmentReader}){
 const [result,setResult]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const operation=useRef<AbortController|null>(null);
 useEffect(()=>()=>{operation.current?.abort();operation.current=null;},[assignmentId,attachment.id,attachment.sha256,read]);
 function close(){operation.current?.abort();operation.current=null;setResult(null);setBusy(false);setError('');}
 async function recognize(){
  if(operation.current)return;const controller=new AbortController();operation.current=controller;setBusy(true);setError('');setResult(null);
  try{const value=await recognizePrintedImage(signal=>read(assignmentId,attachment,signal),attachment,controller.signal);if(!controller.signal.aborted)setResult(value);}
  catch(caught){if(!controller.signal.aborted)setError(printedOcrError(caught));}
  finally{if(operation.current===controller){operation.current=null;if(!controller.signal.aborted)setBusy(false);}}
 }
 if(!isPrintedOcrAvailable())return null;
 return <div data-tas-homework-printed-ocr style={{display:'grid',gap:8,minWidth:0}}>
  <div>{busy||result!==null?<Button onClick={close}>{busy?'Отменить распознавание':'Скрыть распознанный текст'}</Button>:<Button onClick={()=>void recognize()}>Распознать печатный текст</Button>}</div>
  <small>Локально, только печатный текст PNG/JPEG до 5 МБ и 4 Мп. Формулы и рукописный текст могут распознаваться неверно. Проверьте результат по оригиналу.</small>
  {busy&&<p role="status">Распознаём текст на вашем устройстве…</p>}
  {error&&<p role="alert">{error}</p>}
  {result!==null&&<>{!result&&<p role="status">Печатный текст не найден. Проверьте изображение вручную.</p>}<label>Распознанный текст<textarea aria-label="Распознанный текст" rows={8} maxLength={printedOcrLimits.characters} value={result} autoComplete="off" spellCheck={false} onChange={event=>setResult(event.target.value)} style={{width:'100%',resize:'vertical'}}/></label><small>Это временная заметка для ручной проверки. Исправления не меняют исходный ответ, не сохраняются и не выставляют оценку.</small></>}
 </div>;
}
