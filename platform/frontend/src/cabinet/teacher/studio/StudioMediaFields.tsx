import {useEffect,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {TasSelect} from '../../shared/TasSelect';
import type {StudioBlock,StudioMedia} from '../../shared/studio/document';
import type {StudioAuthorBridge} from './StudioAuthorBridge';
import type {TeacherCabinetController} from '../mount-controller';

type Item={fileId:string,title:string};
export function StudioMediaFields({block,onChange,host,onBusy,shared}:{shared:StudioAuthorBridge;block:StudioMedia;onChange:(block:StudioBlock)=>void;host?:TeacherCabinetController;onBusy?:(busy:boolean)=>void}){
 const {isStudioMediaType,studioMediaLimits,validStudioMediaId}=shared;
 const [open,setOpen]=useState(false),[cursors,setCursors]=useState<(string|undefined)[]>([undefined]),[page,setPage]=useState<{items:Item[],next:string|null}|null>(null);
 const [selected,setSelected]=useState(''),[error,setError]=useState(''),[reload,setReload]=useState(0),[busy,setBusy]=useState(false);
 const lookup=useRef<AbortController|null>(null),cursor=cursors.at(-1);
 useEffect(()=>{
  if(!open||!host)return;
  const controller=new AbortController();setError('');setSelected('');setPage(null);
  void host.typedReads().getMaterialPage({pageSize:30,...(cursor?{cursor}:{})},controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   const items=result.items.flatMap(row=>row.fileId&&validStudioMediaId(row.fileId)&&isStudioMediaType(row.contentType)?[{fileId:row.fileId,title:row.title}]:[]);
   setPage({items:[...new Map(items.map(item=>[item.fileId,item])).values()],next:result.nextCursor});
  },()=>{if(!controller.signal.aborted)setError('Не удалось загрузить библиотеку.');});
  return()=>controller.abort();
 },[host,open,cursor,reload]);
 useEffect(()=>()=>lookup.current?.abort(),[]);
 async function choose(){
  if(!host||busy||lookup.current||!page?.items.some(item=>item.fileId===selected))return;
  const controller=new AbortController();lookup.current=controller;onBusy?.(true);setBusy(true);setError('');
  try{
   const r=await host.authorizedRequest<Record<string,unknown>>('studio/media/'+selected+'/reference',{signal:controller.signal});
   if(controller.signal.aborted)return;
   if(r.fileId!==selected||!isStudioMediaType(r.contentType)||typeof r.sha256!=='string'||!/^[a-f0-9]{64}$/.test(r.sha256)||typeof r.label!=='string'||!r.label.trim()||[...r.label].length>250||typeof r.sizeBytes!=='number'||!Number.isSafeInteger(r.sizeBytes)||r.sizeBytes<1||r.sizeBytes>5*1024*1024)throw Error('Недоступно');
   const label=[...r.label.replace(/[<>\u0000-\u001f]/g,' ').trim()].slice(0,studioMediaLimits.label).join('')||'Материал';
   onChange({...block,config:{fileId:selected,sha256:r.sha256,contentType:r.contentType,label}});setOpen(false);
  }catch{if(!controller.signal.aborted)setError('Этот файл нельзя подключить. Выберите другой материал.');}
  finally{if(lookup.current===controller){lookup.current=null;onBusy?.(false);if(!controller.signal.aborted)setBusy(false);}}
 }
 return <>
  {block.config.fileId?<p>{block.config.label}</p>:<p>Выберите существующий PDF, PNG или JPEG из библиотеки.</p>}
  {block.config.fileId&&<label>Подпись материала<input maxLength={studioMediaLimits.label} required value={block.config.label} onChange={event=>onChange({...block,config:{...block.config,label:event.target.value}})}/></label>}
  <Button disabled={!host||busy} onClick={()=>setOpen(x=>!x)}>{open?'Закрыть выбор':'Выбрать материал'}</Button>
  {open&&<div className="tas-studio-panel" aria-label="Выбор материала">
   {error&&<ErrorState>{error} <Button disabled={busy} onClick={()=>setReload(n=>n+1)}>Повторить</Button></ErrorState>}
   {!page&&!error?<LoadingState>Загружаем библиотеку…</LoadingState>:page&&<>
    <label>Файл из библиотеки<TasSelect disabled={busy} value={selected} onChange={event=>setSelected(event.target.value)}><option value="">Выберите файл</option>{page.items.map(row=><option key={row.fileId} value={row.fileId}>{row.title}</option>)}</TasSelect></label>
    {!page.items.length&&<p>На этой странице нет подходящих файлов.</p>}
    <div className="tas-studio-actions">
     <Button disabled={busy||!selected} onClick={()=>void choose()} pending={busy} pendingLabel="Проверяем…">{'Подключить'}</Button>
     <Button disabled={busy||cursors.length===1} onClick={()=>setCursors(old=>old.slice(0,-1))}>Предыдущая</Button>
     <Button disabled={busy||!page.next} onClick={()=>setCursors(old=>[...old,page.next!])}>Следующая</Button>
    </div>
   </>}
  </div>}
  <p>Перед назначением прикрепите этот материал к классу в библиотеке.</p>
 </>;
}
