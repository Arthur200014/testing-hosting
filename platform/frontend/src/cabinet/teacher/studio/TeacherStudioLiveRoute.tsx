import {useEffect,useMemo,useState} from 'react';
import {Button} from '../../shared/Button';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {StudioLiveWorkspace} from '../../shared/studio/StudioLiveWorkspace';
import {parseStudioSession,validStudioSessionId,type StudioSession} from '../../shared/studio/realtime-document';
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
export function TeacherStudioRoom({host,room,onBack}:{host:TeacherCabinetController;room:StudioSession;onBack:()=>void}){
 const transport=useMemo(()=>host.enginePort(),[host]);
 return <section className="tas-studio-panel" aria-label="Совместный урок Studio">
  <Button onClick={onBack}>Выйти из урока</Button>
  <StudioStudentLink key={room.id} roomId={room.id}/>
  <StudioLiveWorkspace key={room.id} room={room} role="teacher" transport={transport}/>
 </section>;
}
export function TeacherStudioLiveRoute({host,sessionId,onBack}:{host:TeacherCabinetController;sessionId:string;onBack:()=>void}){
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
 if(state.forId===sessionId&&state.room)return <TeacherStudioRoom host={host} room={state.room} onBack={onBack}/>;
 return <><Button onClick={onBack}>К урокам Studio</Button>
  {state.forId===sessionId&&state.error?<ErrorState>{state.error} <Button onClick={()=>setRetry(n=>n+1)}>Повторить</Button></ErrorState>:<LoadingState>Открываем совместный урок…</LoadingState>}
 </>;
}
