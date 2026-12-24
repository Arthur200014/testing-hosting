import {useEffect,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import type {HomeworkAttachment,HomeworkAttachmentReader} from '../../shared/homework/attachments';
import {extractPdfText,type PdfTextResult} from './pdf-text';
export function TeacherHomeworkPdfText({assignmentId,attachment,read}:{assignmentId:string;attachment:HomeworkAttachment;read:HomeworkAttachmentReader}){
 const [result,setResult]=useState<PdfTextResult|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const operation=useRef<AbortController|null>(null);
 useEffect(()=>()=>{operation.current?.abort();operation.current=null;},[assignmentId,attachment.id]);
 function close(){operation.current?.abort();operation.current=null;setResult(null);setBusy(false);setError('');}
 async function extract(){
  if(operation.current)return;const controller=new AbortController();operation.current=controller;setBusy(true);setError('');setResult(null);
  try{const value=await extractPdfText(signal=>read(assignmentId,attachment,signal),controller.signal);if(!controller.signal.aborted)setResult(value);}
  catch{if(!controller.signal.aborted)setError('Не удалось извлечь текст. Откройте скачанный PDF для ручной проверки.');}
  finally{if(operation.current===controller){operation.current=null;if(!controller.signal.aborted)setBusy(false);}}
 }
 return <div data-tas-homework-pdf-text style={{display:'grid',gap:8,minWidth:0}}>
  <div>{busy||result?<Button onClick={close}>{busy?'Отменить извлечение':'Скрыть текст PDF'}</Button>:<Button onClick={()=>void extract()}>Извлечь текст PDF</Button>}</div>
  <small>Только встроенный текст (до 8 страниц и 20 000 символов), без распознавания сканов. Результат видите только вы, оценку он не изменяет.</small>
  {busy&&<p role="status">Извлекаем текст локально…</p>}
  {error&&<p role="alert">{error}</p>}
  {result&&<>{result.text?<><p role="status">Прочитано страниц: {result.pages} из {result.totalPages}. {result.limited?'Достигнут предел извлечения.':''}</p><label>Извлечённый текст PDF<textarea readOnly rows={8} value={result.text} style={{width:'100%',resize:'vertical'}}/></label></>:<p role="status">В прочитанных страницах встроенного текста не найдено. Возможно, это скан; проверьте PDF вручную.</p>}</>}
 </div>;
}
