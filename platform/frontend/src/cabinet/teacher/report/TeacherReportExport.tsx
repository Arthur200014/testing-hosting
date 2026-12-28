import {useEffect,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import {parseReportExport,reportCsv,type ReportExportReader} from './report-export';

export function TeacherReportExport({membershipId,read}:{membershipId:string;read:ReportExportReader}){
 const controller=useRef<AbortController|null>(null),objectUrl=useRef(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const release=()=>{if(objectUrl.current){URL.revokeObjectURL(objectUrl.current);objectUrl.current='';}};
 useEffect(()=>()=>{controller.current?.abort();controller.current=null;release();},[membershipId]);
 async function download(){
  if(controller.current)return;
  const control=new AbortController();controller.current=control;setBusy(true);setError('');release();
  try{
   const {report,asOf}=parseReportExport(await read(membershipId,control.signal),membershipId);
   if(control.signal.aborted)return;
   const content=reportCsv(report);control.signal.throwIfAborted();
   const blob=new Blob([content],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob);objectUrl.current=url;
   const link=document.createElement('a');link.href=url;link.download='tas-report-'+new Date(asOf).toISOString().slice(0,10)+'.csv';document.body.append(link);link.click();link.remove();
   window.setTimeout(()=>{if(objectUrl.current===url)release();},1000);
  }catch(caught){if(!control.signal.aborted){const status=(caught as {status?:number})?.status;setError(status===413?'Отчёт слишком большой для выгрузки.':status===403||status===404?'Отчёт больше недоступен.':'Не удалось выгрузить отчёт. Повторите попытку.');}}
  finally{if(controller.current===control){controller.current=null;if(!control.signal.aborted)setBusy(false);}}
 }
 return <div style={{display:'grid',gap:6,minWidth:0}}><Button disabled={busy} onClick={()=>void download()} pending={busy} pendingLabel="Готовим CSV…">{'Скачать CSV'}</Button>{error&&<small role="alert">{error}</small>}</div>;
}
