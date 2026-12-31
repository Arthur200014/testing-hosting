import {localZone} from '../../shared/local-time';
import {FormHeading} from '../../shared/FormPresentation';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {StudioLiveWorkspace} from '../../shared/studio/StudioLiveWorkspace';
import {parseStudioEndReceipt,parseStudioSession,validStudioSessionId,type StudioSession} from '../../shared/studio/realtime-document';
import {useLeaveGuard} from '../leave-guard';
import type {TeacherCabinetController} from '../mount-controller';

export function StudioStudentLink({roomId}:{roomId:string}){
 const [status,setStatus]=useState('');
 const link=new URL('./student.html',window.location.href);link.search='';link.hash='studio-session='+roomId;
 return <section aria-label="Доступ учеников" className="tas-studio-panel" data-tas-surface>
  <p>Открыть ссылку смогут только выбранные ученики после входа. Никому ничего не отправлено.</p>
  <div className="tas-studio-actions">
   <label>Ссылка для учеников<input value={link.href} readOnly onFocus={e=>e.currentTarget.select()}/></label>
   <Button onClick={()=>{
    void (async()=>{try{await navigator.clipboard.writeText(link.href);setStatus('Ссылка скопирована.');}
    catch{setStatus('Скопируйте ссылку из поля.');}})();
   }}>Скопировать ссылку</Button>
  </div>
  {status&&<p role="status">{status}</p>}
 </section>;
}
const dateLabel=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:localZone});
function EndStudioDialog({busy,error,onCancel,onConfirm}:{busy:boolean;error:string;onCancel:()=>void;onConfirm:()=>void}){
 const ref=useRef<HTMLDialogElement>(null),title=useId();useNativeDialog(ref);
 return <dialog ref={ref} aria-labelledby={title} className="tas-lib-dialog tas-studio-dialog tas-scroll-region"
  onCancel={event=>{event.preventDefault();if(!busy)onCancel();}}>
  <header><FormHeading icon="boards" title="Завершить совместный урок?" id={title}/><IconButton icon="close" label="Закрыть подтверждение" disabled={busy} onClick={onCancel}/></header>
  <p>Общий экран будет закрыт для всех участников. Ученики смогут продолжить личную работу и сдать свои ответы. Повторно открыть эту комнату нельзя.</p>
  {error&&<ErrorState>{error}</ErrorState>}
  <footer className="tas-studio-actions">
   <Button disabled={busy} onClick={onCancel}>Отмена</Button>
   <Button variant="danger" disabled={busy} onClick={onConfirm}>{busy?'Завершаем…':'Завершить для всех'}</Button>
  </footer>
 </dialog>;
}
type StudioRoomHost=Pick<TeacherCabinetController,'enginePort'|'authorizedRequest'|'registerLeaveGuard'|'readStudioMedia'>;
export function TeacherStudioRoom({host,room,onBack,onBusy,embedded=false,registerSharedExitGuard,hideStudentLink=false,annotationEnabled=false}:{host:StudioRoomHost;room:StudioSession;onBack:()=>void;onBusy?:(busy:boolean)=>void;embedded?:boolean;hideStudentLink?:boolean;annotationEnabled?:boolean;registerSharedExitGuard?:(guard:()=>boolean)=>()=>void}){
 const transport=useMemo(()=>host.enginePort(),[host]);
 const [ended,setEnded]=useState(room.status==='ended'),[endedAt,setEndedAt]=useState(room.endedAt);
 const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const alive=useRef(false),running=useRef(false),observed=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 // The launch dialog already guards its parent; only a deep-opened route needs
 // its own guard registration during the idempotent ending command.
 useLeaveGuard(onBusy?undefined:host.registerLeaveGuard,()=>!running.current);
 function markEnded(at:string|null){
  observed.current=true;setEnded(true);if(at)setEndedAt(at);setConfirm(false);setError('');
 }
 function remoteEnded(){
  if(observed.current||!alive.current)return;
  markEnded(null);
  void host.authorizedRequest<unknown>('studio/sessions/'+room.id,{signal:AbortSignal.timeout(10000)}).then(value=>{
   const current=parseStudioSession(value,'teacher',room.id);
   if(alive.current&&current.status==='ended')setEndedAt(current.endedAt);
  }).catch(()=>{});
 }
 async function end(){
  if(running.current||observed.current||ended)return;
  running.current=true;setBusy(true);onBusy?.(true);setError('');
  try{
   const value=await host.authorizedRequest<unknown>('studio/sessions/'+room.id+'/end',{method:'PUT',signal:AbortSignal.timeout(20000)});
   const receipt=parseStudioEndReceipt(value,room.id);
   if(alive.current)markEnded(receipt.endedAt);
  }catch(caught){
   if(alive.current&&!observed.current){
    // A lost response must not be interpreted as either a failed or successful
    // ending. Read the authoritative room; a repeated PUT is idempotent.
    try{
     const current=parseStudioSession(await host.authorizedRequest<unknown>('studio/sessions/'+room.id,{signal:AbortSignal.timeout(10000)}),'teacher',room.id);
     if(alive.current&&current.status==='ended'){markEnded(current.endedAt);return;}
    }catch{}
    if(alive.current&&!observed.current){
     const code=(caught as {status?:number})?.status??0;
     setError(code===404?'Урок больше недоступен.':'Сервер не подтвердил завершение. Повторите попытку.');
    }
   }
  }finally{running.current=false;if(alive.current){setBusy(false);onBusy?.(false);}}
 }
 if(ended)return <section className="tas-studio-panel" aria-label="Совместный урок завершён" data-tas-surface>
  <h2>Совместный урок завершён</h2><p>{room.document.title} · Версия {room.version}</p>
  {endedAt&&<p>Завершён {dateLabel.format(new Date(endedAt))}</p>}
  <p role="status">Общий экран закрыт. Сохранённые ответы учеников не удалены; личная работа остаётся доступной.</p>
  <Button disabled={busy} onClick={onBack}>{embedded?'К интерактивам занятия':'К урокам Studio'}</Button>
 </section>;
 return <section className="tas-studio-panel" aria-label="Совместный урок Studio">
  <div className="tas-studio-actions">
   <Button disabled={busy} onClick={onBack}>{embedded?'К интерактивам занятия':'Выйти из урока'}</Button>
   <Button variant="danger" disabled={busy} onClick={()=>{setConfirm(true);setError('');}}>{embedded?'Завершить интерактив':'Завершить урок'}</Button>
  </div>
  {!hideStudentLink&&<StudioStudentLink key={'link:'+room.id} roomId={room.id}/>}
  <StudioLiveWorkspace key={'workspace:'+room.id} room={room} role="teacher" transport={transport} onEnded={remoteEnded} registerExitGuard={registerSharedExitGuard} annotationEnabled={annotationEnabled} readMedia={(blockId,type,signal)=>host.readStudioMedia({kind:'session',sessionId:room.id,blockId},type,signal)}/>
  {confirm&&<EndStudioDialog busy={busy} error={error} onCancel={()=>setConfirm(false)} onConfirm={()=>void end()}/>}
 </section>;
}
export function TeacherStudioLiveRoute({host,sessionId,onBack,onBusy}:{host:TeacherCabinetController;sessionId:string;onBack:()=>void;onBusy?:(busy:boolean)=>void}){
 const [state,setState]=useState<{forId?:string;room?:StudioSession;error?:string}>({}),[retry,setRetry]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setState({});
  if(!validStudioSessionId(sessionId)){setState({forId:sessionId,error:'Ссылка на урок недействительна.'});return;}
  void host.authorizedRequest<unknown>('studio/sessions/'+sessionId,{signal:controller.signal}).then(value=>{
   const room=parseStudioSession(value,'teacher',sessionId);
   if(!controller.signal.aborted)setState({forId:sessionId,room});
  }).catch(error=>{
   if(!controller.signal.aborted)setState({forId:sessionId,error:(error as {status?:number})?.status===404?'Урок недоступен в этом кабинете.':'Не удалось открыть совместный урок.'});
  });
  return ()=>controller.abort();
 },[host,sessionId,retry]);
 if(state.forId===sessionId&&state.room)return <TeacherStudioRoom key={state.room.id} host={host} room={state.room} onBack={onBack} onBusy={onBusy}/>;
 return <><Button onClick={onBack}>К урокам Studio</Button>
  {state.forId===sessionId&&state.error?<ErrorState>{state.error} <Button onClick={()=>setRetry(n=>n+1)}>Повторить</Button></ErrorState>:<LoadingState>Открываем совместный урок…</LoadingState>}
 </>;
}
