import {useEffect,useState} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {parseStudioRoomSummaries,type StudioRoomSummary} from '../../shared/studio/realtime-document';
import type {StudentSessionAdapter} from '../contracts';

type State={phase:'loading'}|{phase:'error'}|{phase:'ready';rooms:StudioRoomSummary[]};
export function StudentStudioLiveList({session,open}:{session:StudentSessionAdapter;open:(id:string)=>void}){
 const [state,setState]=useState<State>({phase:'loading'}),[reload,setReload]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setState({phase:'loading'});
  let running=false;
  const refresh=async()=>{
   if(running||controller.signal.aborted||document.visibilityState==='hidden')return;
   running=true;
   try{
    const response=await session.request('student/studio/sessions',undefined,{signal:controller.signal});
    const rooms=parseStudioRoomSummaries(response).filter(room=>room.status==='active');
    if(!controller.signal.aborted)setState({phase:'ready',rooms});
   }catch{if(!controller.signal.aborted)setState({phase:'error'});}
   finally{running=false;}
  };
  void refresh();
  // Only while the learner has this list open and visible. Do not clear the
  // previous list or restart loading animation on background refresh.
  const timer=setInterval(()=>void refresh(),15000);
  const resumed=()=>{if(document.visibilityState==='visible')void refresh();};
  document.addEventListener('visibilitychange',resumed);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',resumed);controller.abort();};
 },[session,reload]);
 return <section className="tas-studio-panel" data-tas-surface aria-label="Совместные уроки">
  <div className="tas-studio-actions"><h2>Совместные уроки</h2>
   {state.phase==='ready'&&<IconButton icon="refresh" label="Обновить список комнат" onClick={()=>setReload(n=>n+1)}/>}
  </div>
  {state.phase==='loading'?<LoadingState variant="cards" rows={3}>Загружаем совместные уроки…</LoadingState>:
   state.phase==='error'?<ErrorState>Не удалось загрузить совместные уроки. <Button onClick={()=>setReload(n=>n+1)}>Повторить</Button></ErrorState>:
    state.rooms.length===0?<p>Нет доступных совместных уроков.</p>:
     <ul className="tas-studio-rows">{state.rooms.map((room,index)=><li className="tas-studio-actions" key={room.id}>
      <div><strong>{room.title}</strong><p>{room.mode==='teacher-led'?'Учитель ведёт':'Работаем вместе'}</p></div>
      <Button aria-label={'Присоединиться к уроку '+(index+1)+': '+room.title} onClick={()=>open(room.id)}>Присоединиться</Button>
     </li>)}</ul>}
 </section>;
}
