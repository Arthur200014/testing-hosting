import {useEffect,useState} from 'react';
import {Button} from '../../shared/Button';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import {StudioLiveWorkspace,type StudioSessionTransport} from '../../shared/studio/StudioLiveWorkspace';
import {StudioRenderer} from '../../shared/studio/renderer';
import {parseStudioSession,validStudioSessionId,type StudioSession} from '../../shared/studio/realtime-document';
import {statusOf,type StudentSessionAdapter} from '../contracts';
import {StudentStudioAttemptRoute} from './StudentStudioRoute';

type Props={
 session:StudentSessionAdapter;transport:StudioSessionTransport;sessionId:string;onBack:()=>void;
 registerExitGuard:(guard:()=>boolean)=>()=>void;
};
export function StudentStudioLiveRoute({session,transport,sessionId,onBack,registerExitGuard}:Props){
 const [state,setState]=useState<{forId?:string;room?:StudioSession;error?:string}>({}),[retry,setRetry]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setState({});
  if(!validStudioSessionId(sessionId)){setState({forId:sessionId,error:'Ссылка на урок недействительна.'});return;}
  void session.request('student/studio/sessions/'+sessionId,undefined,{signal:controller.signal}).then(value=>{
   const room=parseStudioSession(value,'student',sessionId);
   if(!controller.signal.aborted)setState({forId:sessionId,room});
  }).catch(error=>{
   if(!controller.signal.aborted)setState({forId:sessionId,error:statusOf(error)===404?'В этом кабинете совместный урок недоступен.':'Не удалось открыть совместный урок.'});
  });
  return ()=>controller.abort();
 },[session,sessionId,retry]);
 const room=state.forId===sessionId?state.room:undefined;
 if(!room)return <section className="tas-studio" aria-label="Совместный урок Studio">
  <Button onClick={onBack}>К урокам Studio</Button>
  {state.forId===sessionId&&state.error?<ErrorState>{state.error} <Button onClick={()=>setRetry(n=>n+1)}>Повторить</Button></ErrorState>:<LoadingState>Открываем совместный урок…</LoadingState>}
 </section>;
 // Reuse the same personal entitlement and attempt writer; neither the
 // shared renderer nor the realtime transport receives any rubric.
 return <section data-tas-studio-student className="tas-studio" aria-label="Совместный урок Studio">
  <StudioLiveWorkspace key={room.id} room={room} role="student" transport={transport} onExit={onBack}
   render={live=><StudentStudioAttemptRoute session={session} assignmentId={room.assignmentId!} expectedVersion={room.version} back={onBack} registerExitGuard={registerExitGuard}
    renderLesson={answer=>answer.version===room.version
     ?<StudioRenderer document={answer.document} mode="student" answerValues={answer.answerValues} onAnswerChange={answer.onAnswerChange}
       readOnlyAnswers={answer.readOnly} {...live}/>
     :<ErrorState>Версия попытки не совпала с открытым уроком.</ErrorState>}/>
   }/>
 </section>;
}
