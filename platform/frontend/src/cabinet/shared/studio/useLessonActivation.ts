import {useEffect,useRef,useState} from 'react';
import {mergeLessonActivation,parseLessonActivation,type LessonActivation} from './lesson-activation';

/** One bounded read at a time. This is a room-level selection pointer, not a
 * second Studio/board writer. Existing role adapters authorize each request. */
export function useLessonActivation({lessonId,valid,read,interval=2000}:{lessonId:string;valid:()=>boolean;read:(signal:AbortSignal)=>Promise<unknown>;interval?:number}){
 const [state,setState]=useState<LessonActivation|null>(null),[available,setAvailable]=useState<boolean|null>(null),[error,setError]=useState(''),[denied,setDenied]=useState(false),[refresh,setRefresh]=useState(0);
 const newest=useRef<LessonActivation|null>(null);
 function observe(value:LessonActivation){const merged=mergeLessonActivation(newest.current,value);newest.current=merged;setState(merged);return merged;}
 useEffect(()=>{
  let stopped=false,request:AbortController|null=null,timer:ReturnType<typeof setTimeout>|null=null;
  function cancel(){if(timer!==null)clearTimeout(timer);timer=null;request?.abort();request=null;}
  const alive=()=>!stopped&&valid();
  async function poll(){
   if(!alive()||document.hidden||request)return;
   const controller=new AbortController();request=controller;
   const timeout=setTimeout(()=>controller.abort(),8000);
   try{
    const wire=await read(controller.signal);
    if(request===controller&&alive()&&!controller.signal.aborted){observe(parseLessonActivation(wire,lessonId));setAvailable(true);setDenied(false);setError('');}
   }catch(caught){
    if(request===controller&&alive()){
     const status=(caught as {status?:number})?.status;
     if(status===401||status===403||status===404){const hadAccess=status!==404||newest.current!==null||!!document.head.querySelector('meta[name="tas-studio-call-composition"][content="1"]');newest.current=null;setState(null);setAvailable(false);setDenied(hadAccess);setError(hadAccess?'Общий экран этого занятия больше недоступен.':'');stopped=true;}
     else setError('Не удалось обновить общий экран. Повторяем подключение.');
    }
   }finally{
    clearTimeout(timeout);
    if(request===controller){request=null;if(alive()&&!document.hidden)timer=setTimeout(()=>{timer=null;void poll();},interval+Math.floor(Math.random()*250));}
   }
  }
  function visibility(){if(document.hidden)cancel();else if(alive()){cancel();void poll();}}
  document.addEventListener('visibilitychange',visibility);void poll();
  return()=>{stopped=true;cancel();document.removeEventListener('visibilitychange',visibility);};
 },[lessonId,valid,read,refresh,interval]);
 return {state,available,error,denied,observe,current:()=>newest.current,reload:()=>setRefresh(n=>n+1)};
}
