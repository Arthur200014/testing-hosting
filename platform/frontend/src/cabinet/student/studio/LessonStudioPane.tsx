import {useCallback,useEffect,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import {ErrorState,LoadingState} from '../../shared/ReadState';
import {activationKey,activationPath} from '../../shared/studio/lesson-activation';
import {useLessonActivation} from '../../shared/studio/useLessonActivation';
import {scheduledStudioRooms} from '../../shared/studio/lesson-composition';
import type {StudioRoomSummary} from '../../shared/studio/realtime-document';
import type {StudioSessionTransport} from '../../shared/studio/StudioLiveWorkspace';
import type {StudentSessionAdapter} from '../contracts';
import type {RegisterCompositionExitGuard,ShowCompositionView} from '../../lesson/composition';
import {StudentStudioLiveRoute} from './StudentStudioLiveRoute';

export function LessonStudioPane({session,transport,lessonId,valid,registerExitGuard,initialRoomId,showView}:{session:StudentSessionAdapter;transport:StudioSessionTransport;lessonId:string;valid:()=>boolean;registerExitGuard:RegisterCompositionExitGuard;initialRoomId?:string;showView:ShowCompositionView}){
 const [rows,setRows]=useState<StudioRoomSummary[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[selected,setSelected]=useState(initialRoomId??''),[reload,setReload]=useState(0);
 const guards=useRef(new Set<()=>boolean>()),lastActivation=useRef('');
 const canSwitch=()=>[...guards.current].every(check=>check());
 const stableRegister=useCallback((check:()=>boolean)=>{guards.current.add(check);return()=>{guards.current.delete(check);};},[]);
 // Private attempt and shared transport independently fence unconfirmed writes.
 useEffect(()=>registerExitGuard(canSwitch),[registerExitGuard]);
 const pointerRead=useCallback((signal:AbortSignal)=>session.request(activationPath('student',lessonId),undefined,{signal}),[session,lessonId]);
 const activation=useLessonActivation({lessonId,valid,read:pointerRead});
 useEffect(()=>{
  if(!activation.state||!valid())return;const pointer=activation.state,key=activationKey(pointer);
  if(lastActivation.current===key||pointer.revision===0)return;
  // Do not tear down an unresolved private/SignalR command. The next bounded
  // poll repeats the still-current pointer and applies it when safe.
  if(pointer.sessionId&&pointer.sessionId!==selected&&!canSwitch())return;
  lastActivation.current=key;
  if(pointer.sessionId){setSelected(pointer.sessionId);showView('interactives');}
  else showView('board'); // leave existing active material mounted behind board
 },[activation.state,selected,valid,showView]);
 useEffect(()=>{
  if(!valid()||selected)return;
  let stopped=false,request:AbortController|null=null,timer:ReturnType<typeof setTimeout>|null=null;
  const alive=()=>!stopped&&valid();
  function cancel(){if(timer!==null)clearTimeout(timer);timer=null;request?.abort();request=null;}
  const read=async()=>{if(!alive()||document.hidden||request)return;const ac=new AbortController();request=ac;const timeout=setTimeout(()=>ac.abort(),8000);
   try{const wire=await session.request('student/studio/sessions',undefined,{signal:ac.signal});
    if(request===ac&&alive()&&!ac.signal.aborted){setRows(scheduledStudioRooms(wire,{lessonId}));setError('');}
   }catch{if(request===ac&&alive())setError('Не удалось загрузить интерактивы занятия.');}
   finally{clearTimeout(timeout);if(request===ac){request=null;if(alive()){setLoading(false);if(!document.hidden)timer=setTimeout(()=>{timer=null;void read();},10000);}}}};
  function visibility(){if(document.hidden)cancel();else if(alive()){cancel();void read();}}
  setLoading(true);document.addEventListener('visibilitychange',visibility);void read();
  return()=>{stopped=true;cancel();document.removeEventListener('visibilitychange',visibility);};
 },[session,lessonId,valid,reload,selected]);
 if(!valid()||activation.denied)return <ErrorState>Занятие больше недоступно.</ErrorState>;
 if(selected)return <div data-lesson-studio-pane="student"><StudentStudioLiveRoute session={session} transport={transport} sessionId={selected} expectedLessonId={lessonId} onBack={()=>{if(canSwitch()){setSelected('');setReload(x=>x+1);}}} registerExitGuard={stableRegister} registerSharedExitGuard={stableRegister} annotationEnabled={activation.available===true}/>{activation.error&&<p role="status">{activation.error}</p>}</div>;
 return <section className="tas-studio" aria-label="Интерактивы занятия" data-lesson-studio-pane="student"><div className="tas-studio-actions"><h2>Интерактивы занятия</h2><Button disabled={loading} onClick={()=>setReload(n=>n+1)}>Обновить</Button></div>
 {loading&&<LoadingState>Загружаем интерактивы…</LoadingState>}{error&&<ErrorState>{error}</ErrorState>}{activation.error&&<p role="status">{activation.error}</p>}
 {!loading&&!error&&(rows.length?<ul className="tas-studio-rows">{rows.map(row=><li className="tas-studio-actions" key={row.id}><div><strong>{row.title}</strong><p>{row.status==='ended'?'Личная работа':'Совместный интерактив'}</p></div><Button onClick={()=>setSelected(row.id)}>Открыть</Button></li>)}</ul>:<p>Преподаватель ещё не открыл интерактив. Список обновится автоматически.</p>)}
 </section>;
}
