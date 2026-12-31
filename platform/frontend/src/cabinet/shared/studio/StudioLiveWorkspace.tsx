import {LessonReferenceTools} from './LessonReferenceTools';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {Button} from '../Button';
import {LoadingState,ErrorState} from '../ReadState';
import {StudioRenderer,type StudioRendererProps} from './renderer';
import {studioJoinMatches,type StudioSession} from './realtime-document';
import {createStudioRealtime,type StudioLiveRole,type StudioRealtimeTransport,type StudioRuntimeSnapshot} from './realtime-state';
// @ts-expect-error The established cabin-only SignalR transport is an untyped MJS entry.
import {createInteractiveSessionClient} from '../../../../../interactive-session-client.mjs';

export type StudioSessionTransport=Readonly<{
 origin:string;fresh:()=>Promise<unknown>;getToken:()=>string|null;
}>;
export type StudioLivePresentation=Pick<StudioRendererProps,'pageId'|'onPage'|'readOnlyNavigation'|'readOnlyParameters'|'parameterValues'|'onParameter'|'drawingScope'|'drawingValues'|'readOnlyDrawing'|'onDrawing'|'annotationScope'|'annotationValues'|'readOnlyAnnotation'|'onAnnotation'|'annotationRole'|'annotationMode'>;
const labels={connecting:'Подключаемся…',syncing:'Восстанавливаем общий экран…',ready:'На связи',pending:'Отправляем изменение…',
 offline:'Связь прервалась. Ждём восстановления.',blocked:'Подключение закрыто',closed:'Урок закрыт',ended:'Урок завершён'} as const;

export function StudioLiveWorkspace({room,role,transport,render,onExit,onEnded,readMedia,registerExitGuard,annotationEnabled=false}:{
 room:StudioSession;role:StudioLiveRole;transport:StudioSessionTransport;onExit?:()=>void;onEnded?:()=>void;readMedia?:StudioRendererProps['readMedia'];render?:(live:StudioLivePresentation)=>ReactNode;registerExitGuard?:(guard:()=>boolean)=>()=>void;annotationEnabled?:boolean;
}){
 const {origin,fresh,getToken}=transport;
 const runtime=useRef<ReturnType<typeof createStudioRealtime>|null>(null),ended=useRef('');
 const [snapshot,setSnapshot]=useState<StudioRuntimeSnapshot|null>(null),[retry,setRetry]=useState(0),[privateView,setPrivateView]=useState(false);
 const hasDrawing=room.document.pages.some(page=>page.blocks.some(block=>block.type==='drawing'));
 const hasParameter=room.document.pages.some(page=>page.blocks.some(block=>block.type==='graph'&&!!block.config.parameter));
 useEffect(()=>{
  let alive=true;
  const controller=createStudioRealtime({
   document:room.document,role,mode:room.mode,validateJoin:joined=>studioJoinMatches(room,joined),
   transport:onStatus=>createInteractiveSessionClient({
    origin,sessionId:room.id,
    getAccessToken:async()=>{await fresh();return alive?getToken():null;},
    onStatus,
   }) as StudioRealtimeTransport,
  });
  runtime.current=controller;
  const sync=()=>{if(alive)setSnapshot(controller.getSnapshot());};
  const release=controller.subscribe(sync);sync();
  void controller.start();
  return ()=>{alive=false;release();controller.dispose();if(runtime.current===controller)runtime.current=null;};
 },[room,role,origin,fresh,getToken,retry]);

 useEffect(()=>registerExitGuard?.(()=>runtime.current?.canDispose()??true),[registerExitGuard]);
 useEffect(()=>{if(snapshot?.status==='ended'&&ended.current!==room.id){ended.current=room.id;onEnded?.();}},[snapshot?.status,room.id,onEnded]);
 if(snapshot?.status==='ended')return <p role="status">Урок завершён. {onExit&&<Button onClick={onExit}>К урокам Studio</Button>}</p>;
 if(!snapshot||snapshot.status==='connecting')return <>{onExit&&<Button onClick={onExit}>К урокам Studio</Button>}<LoadingState>Подключаем Studio к общему уроку…</LoadingState></>;
 if(snapshot.status==='blocked'||snapshot.status==='closed')return <ErrorState>
  {snapshot.notice||'Доступ к совместному уроку не подтверждён.'} <Button onClick={()=>setRetry(x=>x+1)}>Переподключиться</Button> {onExit&&<Button onClick={onExit}>К урокам Studio</Button>}
 </ErrorState>;
 const ready=snapshot.status==='ready'||snapshot.status==='pending'||snapshot.status==='offline';
 const stream=role==='student'&&privateView?'personal':'shared';
 const annotations=annotationEnabled&&snapshot.annotationAvailable;
 const live:StudioLivePresentation={
  pageId:snapshot.page,readOnlyNavigation:role==='student'||!ready,onPage:id=>runtime.current?.setPage(id),
  readOnlyParameters:!ready||role==='student'&&room.mode==='teacher-led'&&stream==='shared',
  parameterValues:stream==='personal'?snapshot.personalParameters:snapshot.sharedParameters,
  onParameter:(id,value)=>{runtime.current?.setParameter(id,value,stream);},
  drawingScope:stream,drawingValues:stream==='personal'?snapshot.personalInk:snapshot.sharedInk,
  readOnlyDrawing:!ready||role==='student'&&room.mode==='teacher-led'&&stream==='shared',
  onDrawing:(id,strokes)=>{runtime.current?.setDrawing(id,strokes,stream);},
  ...(annotations?{annotationScope:stream,annotationValues:stream==='personal'?snapshot.personalAnnotations:snapshot.sharedAnnotations,
   readOnlyAnnotation:!ready||role==='student'&&room.mode==='teacher-led'&&stream==='shared',
   onAnnotation:(surface,strokes)=>runtime.current?.setAnnotation(surface,strokes,stream)??false,
   annotationRole:role,annotationMode:room.mode}:{}),
 };
 return <div className="tas-studio-editor" data-tas-studio-live={role} data-tas-studio-mode={room.mode}>
  <header className="tas-studio-actions" data-studio-live-heading>
   <div><h2>{room.mode==='teacher-led'?'Урок ведёт преподаватель':'Совместный урок'}</h2><p>Версия {room.version}</p></div>
   <p role="status" data-studio-live-status={snapshot.status} data-tas-read-state={snapshot.status==='syncing'?'loading':undefined}>{labels[snapshot.status]}</p>
  </header>
  {snapshot.notice&&<ErrorState>{snapshot.notice}</ErrorState>}
  {annotations&&<LessonReferenceTools room={room} role={role} snapshot={snapshot} readMedia={readMedia} canExport={()=>runtime.current?.canDispose()===true}/>}
  {role==='student'&&(hasParameter||hasDrawing||annotations)&&<nav aria-label={hasDrawing||annotations?'Режим работы с экраном':'Режим работы с графиком'} className="tas-studio-actions">
   <Button aria-pressed={!privateView} onClick={()=>setPrivateView(false)}>{hasDrawing||annotations?'Общий экран':'Общий график'}</Button>
   <Button aria-pressed={privateView} onClick={()=>setPrivateView(true)}>{hasDrawing||annotations?'Свой экран':'Свой график'}</Button>
   {privateView&&<p>{hasDrawing||annotations?'Изменения своего экрана не видны другим участникам.':'Изменения своего графика не видны другим участникам.'}</p>}
  </nav>}
  {render?render(live):<StudioRenderer document={room.document} mode="student" readMedia={readMedia} readOnlyAnswers {...live}/>}
 </div>;
}
