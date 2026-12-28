import {localZone} from '../../shared/local-time';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import {LoadingState,ErrorState,useReadReveal} from '../../shared/ReadState';
import type {Reminder,ReminderApi,ReminderPage} from './reminders-api';
const fmt=new Intl.DateTimeFormat('ru-RU',{timeZone:localZone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const dayFmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'numeric',month:'long'});
export function TeacherReminders({api,open}:{api:ReminderApi;open:(row:Reminder)=>Promise<void>}){
 const [page,setPage]=useState<ReminderPage|null>(null),[offset,setOffset]=useState(0),[expanded,setExpanded]=useState(false),[busy,setBusy]=useState(false),[readId,setReadId]=useState<string|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const request=useRef<AbortController|null>(null),write=useRef<AbortController|null>(null),last=useRef(0),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;request.current?.abort();write.current?.abort();};},[]);
 const load=useCallback(async(nextOffset:number,force=false)=>{
  if(document.visibilityState==='hidden'||(!force&&(request.current||Date.now()-last.current<60_000)))return;
  request.current?.abort();const controller=new AbortController();request.current=controller;last.current=Date.now();setBusy(true);setError('');
  try{
   const value=await api.list(nextOffset,controller.signal);if(!controller.signal.aborted&&alive.current)setPage(value);
  }catch(caught){if(!controller.signal.aborted&&alive.current){setPage(null);setError('Не удалось загрузить напоминания.');}}
  finally{if(request.current===controller){request.current=null;if(!controller.signal.aborted&&alive.current)setBusy(false);}}
 },[api]);
 useEffect(()=>{
  setPage(null);void load(offset,true);
  const poll=window.setInterval(()=>void load(offset),60_000);
  const visible=()=>{if(document.visibilityState==='visible')void load(offset);};
  document.addEventListener('visibilitychange',visible);
  return()=>{window.clearInterval(poll);document.removeEventListener('visibilitychange',visible);request.current?.abort();request.current=null;};
 },[load,offset]);
 async function mark(row:Reminder){
  if(write.current||row.readAt)return;
  const controller=new AbortController();write.current=controller;setReadId(row.id);setNotice('');
  try{await api.markRead(row,controller.signal);if(alive.current&&!controller.signal.aborted)await load(offset,true);}
  catch(caught){if(alive.current&&!controller.signal.aborted){
   const code=(caught as {status?:number})?.status;
   setNotice(code===404?'Напоминание больше не актуально.':'Не удалось подтвердить отметку о прочтении. Обновите список.');
   await load(offset,true);
  }}
  finally{if(write.current===controller){write.current=null;if(alive.current&&!controller.signal.aborted)setReadId(null);}}
 }
 const disabled=busy||readId!==null;
 const listRef=useRef<HTMLUListElement>(null);useReadReveal(page?'ready':error?'error':'loading',listRef,offset);
 const rows=page?.items??[],newCount=rows.filter(row=>row.readAt===null).length;
 if(page&&!error&&!page.lessonReminders&&!page.overdueInvoiceReminders)return <section data-tas-surface className="tap-panel" aria-label="Напоминания" data-tas-reminders><p>Напоминания выключены. Их можно включить ниже.</p></section>;
 return <section data-tas-surface className="tap-panel tap-reminders" aria-label="Напоминания" data-tas-reminders>
  <header className="tap-actions"><div><h2>Напоминания</h2>{newCount>0&&<small className="tap-muted">Новых на этой странице: {newCount}</small>}</div>
   <Button disabled={disabled} onClick={()=>void load(offset,true)}>Обновить</Button>
  </header>
  {notice&&<p role="status">{notice}</p>}
  {error?<ErrorState>{error} <Button disabled={disabled} onClick={()=>void load(offset,true)}>Повторить</Button></ErrorState>:!page?<LoadingState variant="list" rows={3}>Проверяем напоминания…</LoadingState>:<>
   {!page.lessonReminders&&!page.overdueInvoiceReminders?<p className="tap-muted">Напоминания выключены. Их можно включить ниже.</p>:rows.length===0?<p className="tap-muted">Сейчас нет актуальных напоминаний.</p>:
    <ul ref={listRef} className="tap-list">{(expanded?rows:rows.slice(0,3)).map(row=><li key={row.id} data-status={row.readAt?'pending':row.kind==='lesson'?'review':'late'}>
     <div className="tap-reminder-copy"><strong>{row.kind==='lesson'?'Скоро занятие':'Просрочен счёт'}</strong><span>{row.title}</span><small>{row.kind==='lesson'?fmt.format(new Date(row.scheduledAt)):'Срок оплаты: '+dayFmt.format(new Date(row.dueOn+'T12:00:00Z'))} · {row.readAt?'Прочитано':'Новое'}</small></div>
     <div className="tap-actions"><Button disabled={disabled} onClick={()=>void open(row).catch(()=>setNotice('Не удалось открыть источник напоминания.'))}>{row.kind==='lesson'?'К занятию':'К оплатам'}</Button>{!row.readAt&&<Button disabled={disabled} aria-label={'Прочитано: '+row.title} onClick={()=>void mark(row)}>{readId===row.id?'Отмечаем…':'Прочитано'}</Button>}</div>
    </li>)}</ul>}
   {!page.financeAvailable&&page.overdueInvoiceReminders&&<small className="tap-muted">Напоминания о счетах доступны только с правом просмотра финансов.</small>}
   {rows.length>3&&<Button disabled={disabled} onClick={()=>setExpanded(value=>!value)}>{expanded?'Свернуть':'Все напоминания ('+rows.length+')'}</Button>}
   {(offset>0||page.nextOffset!==null)&&<footer className="tap-actions">{offset>0&&<Button disabled={disabled} onClick={()=>{setOffset(0);setExpanded(false);}}>К новым</Button>}{page.nextOffset!==null&&<Button disabled={disabled} onClick={()=>{setOffset(page.nextOffset!);setExpanded(true);}}>Следующие</Button>}</footer>}
  </>}
 </section>;
}
