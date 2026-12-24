import {useEffect,useState} from 'react';
import {validStudioMediaId} from '../shared/studio/media-binary';
export type RecordingCapabilityRead=(signal:AbortSignal)=>Promise<unknown>;
/** A deliberately closed, read-only route while the real provider lacks recording admission. */
export function recordingCapabilityPath(role:'teacher'|'student',lessonId:string){
 if(!validStudioMediaId(lessonId))throw Error('Занятие недоступно.');
 return (role==='teacher'?'teacher/':'')+'lessons/'+lessonId+'/recording-capability';
}
export function recordingUnavailable(value:unknown){
 const x=value as {available?:unknown;reason?:unknown;state?:unknown;policyVersion?:unknown}|null;
 return !!x&&x.available===false&&x.reason==='recording_provider_unavailable'&&x.state==='unavailable'&&x.policyVersion==='recording-consent-v1';
}
export function RecordingCapability({read}:{read:RecordingCapabilityRead}){
 const [state,setState]=useState<'loading'|'unavailable'|'unconfirmed'>('loading');
 useEffect(()=>{
  const controller=new AbortController();setState('loading');
  void read(controller.signal).then(result=>{
   if(!controller.signal.aborted)setState(recordingUnavailable(result)?'unavailable':'unconfirmed');
  },()=>{if(!controller.signal.aborted)setState('unconfirmed');});
  return()=>controller.abort();
 },[read]);
 return <small data-tas-recording-capability={state} style={{color:'var(--tas-muted)',fontSize:'.82em',overflowWrap:'anywhere'}}>{state==='loading'?'Проверяем возможность записи…':state==='unavailable'?'Запись урока пока недоступна.':'Возможность записи не подтверждена.'}</small>;
}
