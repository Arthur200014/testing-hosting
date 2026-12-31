import {useEffect,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import {ErrorState,LoadingState} from '../../shared/ReadState';
import {scheduledStudioRooms} from '../../shared/studio/lesson-composition';
import type {StudioRoomSummary} from '../../shared/studio/realtime-document';
import type {StudioSessionTransport} from '../../shared/studio/StudioLiveWorkspace';
import type {StudentSessionAdapter} from '../contracts';
import type {RegisterCompositionExitGuard} from '../../lesson/composition';
import {StudentStudioLiveRoute} from './StudentStudioLiveRoute';

export function LessonStudioPane({session,transport,lessonId,valid,registerExitGuard,initialRoomId}:{session:StudentSessionAdapter;transport:StudioSessionTransport;lessonId:string;valid:()=>boolean;registerExitGuard:RegisterCompositionExitGuard;initialRoomId?:string}){
 const [rows,setRows]=useState<StudioRoomSummary[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[selected,setSelected]=useState(initialRoomId??''),[reload,setReload]=useState(0);
 const guard=useRef<()=>boolean>(()=>true);
 const register=(check:()=>boolean)=>{guard.current=check;return()=>{if(guard.current===check)guard.current=()=>true;};};
 // Stable guard registration: the existing private attempt writer owns one local
 // exit guard; switching to board does not unmount it or create another writer.
 const stableRegister=useRef(register).current;
 useEffect(()=>registerExitGuard(()=>guard.current()),[registerExitGuard]);
 useEffect(()=>{
  if(!valid())return;const ac=new AbortController();let timer:ReturnType<typeof setTimeout>;
  const read=async()=>{try{
   const wire=await session.request('student/studio/sessions',undefined,{signal:ac.signal});
   if(!ac.signal.aborted&&valid()){setRows(scheduledStudioRooms(wire,{lessonId}));setError('');}
  }catch{if(!ac.signal.aborted&&valid())setError('Не удалось загрузить интерактивы занятия.');}
  finally{if(!ac.signal.aborted&&valid()){setLoading(false);timer=setTimeout(()=>void read(),10000);}}};
  setLoading(true);void read();return()=>{clearTimeout(timer);ac.abort();};
 },[session,lessonId,valid,reload]);
 if(!valid())return <ErrorState>Занятие больше недоступно.</ErrorState>;
 if(selected)return <div data-lesson-studio-pane="student"><StudentStudioLiveRoute session={session} transport={transport} sessionId={selected} expectedLessonId={lessonId} onBack={()=>{if(guard.current()){setSelected('');setReload(x=>x+1);}}} registerExitGuard={stableRegister}/></div>;
 return <section className="tas-studio" aria-label="Интерактивы занятия" data-lesson-studio-pane="student"><div className="tas-studio-actions"><h2>Интерактивы занятия</h2><Button disabled={loading} onClick={()=>setReload(n=>n+1)}>Обновить</Button></div>
 {loading&&<LoadingState>Загружаем интерактивы…</LoadingState>}{error&&<ErrorState>{error}</ErrorState>}
 {!loading&&!error&&(rows.length?<ul className="tas-studio-rows">{rows.map(row=><li className="tas-studio-actions" key={row.id}><div><strong>{row.title}</strong><p>{row.status==='ended'?'Личная работа':'Совместный интерактив'}</p></div><Button onClick={()=>setSelected(row.id)}>Открыть</Button></li>)}</ul>:<p>Преподаватель ещё не открыл интерактив. Список обновится автоматически.</p>)}
 </section>;
}
