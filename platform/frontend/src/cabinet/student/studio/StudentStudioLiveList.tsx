import {useEffect,useState} from 'react';
import {Button} from '../../shared/Button';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {parseStudioRoomSummaries,type StudioRoomSummary} from '../../shared/studio/realtime-document';
import type {StudentSessionAdapter} from '../contracts';

type State={phase:'loading'}|{phase:'error'}|{phase:'ready';rooms:StudioRoomSummary[]};
export function StudentStudioLiveList({session,open}:{session:StudentSessionAdapter;open:(id:string)=>void}){
 const [state,setState]=useState<State>({phase:'loading'}),[reload,setReload]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setState({phase:'loading'});
  void session.request('student/studio/sessions',undefined,{signal:controller.signal}).then(response=>{
   const rooms=parseStudioRoomSummaries(response);
   if(!controller.signal.aborted)setState({phase:'ready',rooms});
  }).catch(()=>{if(!controller.signal.aborted)setState({phase:'error'});});
  return()=>controller.abort();
 },[session,reload]);
 return <section className="tas-studio-panel" data-tas-surface aria-label="Совместные уроки">
  <h2>Совместные уроки</h2>
  {state.phase==='loading'?<LoadingState>Загружаем совместные уроки…</LoadingState>:
   state.phase==='error'?<ErrorState>Не удалось загрузить совместные уроки. <Button onClick={()=>setReload(n=>n+1)}>Повторить</Button></ErrorState>:
    state.rooms.length===0?<p>Нет доступных совместных уроков.</p>:
     <ul className="tas-studio-rows">{state.rooms.map((room,index)=><li className="tas-studio-actions" key={room.id}>
      <div><strong>{room.title}</strong><p>Доступен · Версия {room.version} · {room.mode==='teacher-led'?'Учитель ведёт':'Работаем вместе'}</p></div>
      <Button aria-label={'Присоединиться к уроку '+(index+1)+': '+room.title} onClick={()=>open(room.id)}>Присоединиться</Button>
     </li>)}</ul>}
 </section>;
}
