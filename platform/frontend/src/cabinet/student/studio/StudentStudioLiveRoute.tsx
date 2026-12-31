import {useEffect,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {StudioLiveWorkspace,type StudioSessionTransport} from '../../shared/studio/StudioLiveWorkspace';
import {StudioRenderer} from '../../shared/studio/renderer';
import {parseStudioSession,validStudioSessionId,type StudioSession} from '../../shared/studio/realtime-document';
import {statusOf,type StudentSessionAdapter} from '../contracts';
import {StudentStudioAttemptRoute} from './StudentStudioRoute';

type Props={
 session:StudentSessionAdapter;transport:StudioSessionTransport;sessionId:string;expectedLessonId?:string;onBack:()=>void;
 registerExitGuard:(guard:()=>boolean)=>()=>void;registerSharedExitGuard?:(guard:()=>boolean)=>()=>void;annotationEnabled?:boolean;
};
export function StudentStudioLiveRoute({session,transport,sessionId,expectedLessonId,onBack,registerExitGuard,registerSharedExitGuard,annotationEnabled=false}:Props){
 const [state,setState]=useState<{forId?:string;room?:StudioSession;error?:string}>({}),[retry,setRetry]=useState(0);
 const [endedId,setEndedId]=useState('');
 const current=useRef<AbortController|null>(null);
 useEffect(()=>{
  const controller=new AbortController();current.current=controller;
  setState({});
  if(!validStudioSessionId(sessionId)){setState({forId:sessionId,error:'Ссылка на урок недействительна.'});return;}
  void session.request('student/studio/sessions/'+sessionId,undefined,{signal:controller.signal}).then(value=>{
   const room=parseStudioSession(value,'student',sessionId);
   if(expectedLessonId!==undefined&&room.lessonId!==expectedLessonId)throw Error('Интерактив относится к другому занятию.');
   if(!controller.signal.aborted)setState({forId:sessionId,room});
  }).catch(error=>{
   if(!controller.signal.aborted)setState({forId:sessionId,error:statusOf(error)===404?'В этом кабинете совместный урок недоступен.':'Не удалось открыть совместный урок.'});
  });
  return ()=>{controller.abort();if(current.current===controller)current.current=null;};
 },[session,sessionId,expectedLessonId,retry]);
 const room=state.forId===sessionId?state.room:undefined;
 if(!room)return <section className="tas-studio" aria-label="Совместный урок Studio">
  <Button onClick={onBack}>К урокам Studio</Button>
  {state.forId===sessionId&&state.error?<ErrorState>{state.error} <Button onClick={()=>setRetry(n=>n+1)}>Повторить</Button></ErrorState>:<LoadingState>Открываем совместный урок…</LoadingState>}
 </section>;
 const ended=room.status==='ended'||endedId===room.id;
 function observedEnd(){
  // ROOM_ENDED is an authenticated terminal response. Stop displaying the
  // shared screen immediately, even if the follow-up metadata read fails.
  const controller=current.current;
  if(!controller||controller.signal.aborted||ended)return;
  setEndedId(room!.id);
  void session.request('student/studio/sessions/'+room!.id,undefined,{signal:controller.signal}).then(value=>{
   const confirmed=parseStudioSession(value,'student',room!.id);
   if(!controller.signal.aborted&&confirmed.status==='ended'&&confirmed.lessonId===room!.lessonId&&confirmed.assignmentId===room!.assignmentId&&confirmed.version===room!.version)
    setState({forId:room!.id,room:confirmed});
  }).catch(()=>{});
 }
 // The private attempt owns the editor for the entire visit. Only the
 // presentation inside it changes at closure; unsaved answers, in-flight
 // receipts and its exit guard stay mounted. Personal work has its own ACL.
 return <section data-tas-studio-student className="tas-studio" aria-label="Совместный урок Studio">
  {ended&&<section data-tas-surface className="tas-studio-panel" aria-label="Совместный урок завершён">
   <h2>Совместный урок завершён</h2><p role="status">Общий экран закрыт. Продолжайте личную работу и сохраните или сдайте ответы.</p>
  </section>}
  <StudentStudioAttemptRoute session={session} assignmentId={room.assignmentId!} expectedVersion={room.version} back={onBack} registerExitGuard={registerExitGuard}
   renderLesson={answer=>answer.version!==room.version?<ErrorState>Версия попытки не совпала с открытым уроком.</ErrorState>:
    ended?<StudioRenderer document={answer.document} mode="student" readMedia={answer.readMedia} checkMaze={answer.checkMaze} readMaze={answer.readMaze} readFactory={answer.readFactory} checkFactory={answer.checkFactory} readSafe={answer.readSafe} checkSafe={answer.checkSafe} readSort={answer.readSort} checkSort={answer.checkSort} readBridge={answer.readBridge} checkBridge={answer.checkBridge} readDetective={answer.readDetective} checkDetective={answer.checkDetective} answerValues={answer.answerValues} onAnswerChange={answer.onAnswerChange} readOnlyAnswers={answer.readOnly}/>:
    <StudioLiveWorkspace key={room.id} room={room} role="student" transport={transport} onEnded={observedEnd} registerExitGuard={registerSharedExitGuard} annotationEnabled={annotationEnabled} readMedia={answer.readMedia}
     render={live=><StudioRenderer document={answer.document} mode="student" readMedia={answer.readMedia} checkMaze={answer.checkMaze} readMaze={answer.readMaze} readFactory={answer.readFactory} checkFactory={answer.checkFactory} readSafe={answer.readSafe} checkSafe={answer.checkSafe} readSort={answer.readSort} checkSort={answer.checkSort} readBridge={answer.readBridge} checkBridge={answer.checkBridge} readDetective={answer.readDetective} checkDetective={answer.checkDetective} answerValues={answer.answerValues} onAnswerChange={answer.onAnswerChange}
      readOnlyAnswers={answer.readOnly} {...live}/>}/>}
  />
 </section>;
}
