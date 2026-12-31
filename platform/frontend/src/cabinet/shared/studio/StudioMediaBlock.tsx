import {renderPracticeMathText as math} from '../practice/math';
import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {Button} from '../Button';
import type {StudioVisibleMedia,StudioMediaType} from './document';
export type StudioMediaReader=(blockId:string,type:StudioMediaType,signal:AbortSignal)=>Promise<Blob>;

const extensions={'application/pdf':'.pdf','image/png':'.png','image/jpeg':'.jpg'} as const;
function filename(label:string,type:StudioMediaType){
 const safe=label.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').trim().slice(0,120)||'Материал';
 return safe.toLowerCase().endsWith(extensions[type])?safe:safe+extensions[type];
}
// No object URL from the lesson, no iframe/embed or automatic binary request.
// Only a user action can trigger an authenticated, bounded fetch.
export function StudioMediaBlock({block,read,style}:{block:StudioVisibleMedia;read?:StudioMediaReader;style:CSSProperties}){
 const {label,contentType}=block.config,isPdf=contentType==='application/pdf';
 const [url,setUrl]=useState(''),[phase,setPhase]=useState<'ready'|'loading'|'error'>('ready');
 const active=useRef<AbortController|null>(null),objectUrl=useRef('');
 function release(){if(objectUrl.current){URL.revokeObjectURL(objectUrl.current);objectUrl.current='';}}
 useEffect(()=>()=>{active.current?.abort();release();},[]);
 async function open(){
  if(!read||active.current)return;
  const controller=new AbortController();active.current=controller;setPhase('loading');release();setUrl('');
  try{
   const blob=await read(block.id,contentType,controller.signal);
   if(controller.signal.aborted)return;
   if(blob.type!==contentType||!blob.size||blob.size>5*1024*1024)throw Error('Недоступно');
   const next=URL.createObjectURL(blob);objectUrl.current=next;
   if(isPdf){
    const link=document.createElement('a');link.href=next;link.download=filename(label,contentType);document.body.append(link);link.click();link.remove();
    setTimeout(()=>{if(objectUrl.current===next)release();},1000);
   }else setUrl(next);
   setPhase('ready');
  }catch{if(!controller.signal.aborted){release();setUrl('');setPhase('error');}}
  finally{if(active.current===controller)active.current=null;}
 }
 return <section data-studio-block="media" aria-label="Учебный материал" style={{...style,display:'grid',gap:12}}>
  <strong>{math(label)}</strong>
  {!read?<p>Материал недоступен.</p>:<div style={{display:'flex',flexWrap:'wrap',gap:8}}>
   <Button disabled={phase==='loading'} onClick={()=>{if(url){release();setUrl('');setPhase('ready');}else void open();}}>
    {phase==='loading'?'Загружаем…':isPdf?'Скачать PDF':url?'Скрыть изображение':'Показать изображение'}
   </Button>
  </div>}
  {phase==='error'&&<p role="alert">Материал недоступен. Проверьте доступ и повторите попытку.</p>}
  {url&&<img src={url} alt={label} onError={()=>{release();setUrl('');setPhase('error');}} style={{width:'100%',maxHeight:480,objectFit:'contain',borderRadius:12}}/>}
 </section>;
}
