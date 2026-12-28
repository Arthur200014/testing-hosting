import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ErrorState,LoadingState,useReadReveal} from './ReadState';

// Studio is the only deferred cabinet role module. The build pins the import's
// literal filename to the admitted artifact set; route props never select a URL.
export function StudioModuleGate<T>({load,render,label='Studio'}:{label?:string;load:()=>Promise<T>;render:(value:T)=>ReactNode}){
 const [state,setState]=useState<{status:'loading'|'failed'}|{status:'ready',value:T}>({status:'loading'});
 const content=useRef<HTMLDivElement>(null);useReadReveal(state.status,content);
 useEffect(()=>{
  let active=true;
  const timer=setTimeout(()=>{if(active)setState({status:'failed'});active=false;},10000);
  void load().then(value=>{if(active)setState({status:'ready',value});},()=>{if(active)setState({status:'failed'});}).finally(()=>clearTimeout(timer));
  return()=>{active=false;clearTimeout(timer);};
 },[load]);
 if(state.status==='ready')return <div ref={content} style={{display:'contents'}}>{render(state.value)}</div>;
 if(state.status==='failed')return <ErrorState>Не удалось открыть {label}. <button type="button" onClick={()=>location.reload()}>Обновить страницу</button></ErrorState>;
 return <LoadingState variant="list" rows={3}>Открываем {label}…</LoadingState>;
}
