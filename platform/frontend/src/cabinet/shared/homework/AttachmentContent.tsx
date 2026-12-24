import {useEffect,useRef,useState} from 'react';
import {Button} from '../Button';
import {attachmentMessage,type HomeworkAttachment,type HomeworkAttachmentReader} from './attachments';

export function AttachmentContent({assignmentId,attachment,read}:{assignmentId:string;attachment:HomeworkAttachment;read:HomeworkAttachmentReader}){
 const [url,setUrl]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const active=useRef<AbortController|null>(null),objectUrl=useRef('');
 const pdf=attachment.contentType==='application/pdf';
 function disposeUrl(){if(objectUrl.current){URL.revokeObjectURL(objectUrl.current);objectUrl.current='';}}
 useEffect(()=>()=>{active.current?.abort();disposeUrl();},[assignmentId,attachment.id]);
 async function open(){
  if(active.current)return;
  if(url){disposeUrl();setUrl('');return;}
  const controller=new AbortController();active.current=controller;setBusy(true);setError('');disposeUrl();
  try{
   const blob=await read(assignmentId,attachment,controller.signal);
   if(controller.signal.aborted)return;
   if(blob.type!==attachment.contentType||blob.size!==attachment.sizeBytes)throw Error('Файл недоступен.');
   const next=URL.createObjectURL(blob);objectUrl.current=next;
   if(pdf){
    const link=document.createElement('a');link.href=next;link.download=attachment.fileName;document.body.append(link);link.click();link.remove();
    setTimeout(()=>{if(objectUrl.current===next)disposeUrl();},1000);
   }else setUrl(next);
  }catch(caught){if(!controller.signal.aborted){disposeUrl();setUrl('');setError(attachmentMessage(caught,'Не удалось открыть файл. Повторите попытку.'));}}
  finally{if(active.current===controller){active.current=null;if(!controller.signal.aborted)setBusy(false);}}
 }
 return <div data-tas-homework-attachment-content style={{display:'grid',gap:8,minWidth:0}}>
  <p style={{overflowWrap:'anywhere'}}><strong>{attachment.fileName}</strong> · {Math.ceil(attachment.sizeBytes/1024)} КБ</p>
  <div><Button disabled={busy} onClick={()=>void open()}>{busy?'Загружаем…':pdf?'Скачать PDF':url?'Скрыть изображение':'Показать изображение'}</Button></div>
  {error&&<p role="alert">{error}</p>}
  {url&&<img src={url} alt={attachment.fileName} onError={()=>{disposeUrl();setUrl('');setError('Изображение недоступно.');}} style={{width:'100%',maxHeight:480,objectFit:'contain',borderRadius:12}}/>}
 </div>;
}
