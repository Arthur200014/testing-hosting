import {LoadingState,type LoadingVariant} from '../../../shared/ReadState';
import {useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import type {ClassDetailTransport} from './contract.js';
import {message} from './contract.js';

export function useScoped<T>({key,cached,load,version=0}:{key:string;cached?:T;load?:((signal:AbortSignal)=>Promise<T>);version?:number}) {
 const fn=useRef(load);fn.current=load;
 const identity=JSON.stringify([key,version]);
 const [state,setState]=useState<{identity:string;data?:T;error?:string}>({identity:''});
 const [retry,setRetry]=useState(0);
 const able=!!load;
 useEffect(()=>{
   const run=fn.current;
   if(!able||cached!==undefined||!run)return;
   const pending=new AbortController();
   setState({identity});
   Promise.resolve().then(()=>{if(pending.signal.aborted)throw new DOMException('Aborted','AbortError');return run(pending.signal);})
     .then(data=>{if(!pending.signal.aborted)setState({identity,data});},
       reason=>{if(!pending.signal.aborted)setState({identity,error:message(reason,'Не удалось получить данные.')});});
   return()=>pending.abort();
 },[identity,able,cached!==undefined,retry]);
 const fresh=state.identity===identity, error=fresh?state.error:undefined;
 const data=cached??(fresh?state.data:undefined);
 return {data,error,loading:able&&data===undefined&&!error,retry:()=>setRetry(n=>n+1),available:able||cached!==undefined};
}
export function LoadState({loading,error,available,retry,variant='compact',rows}:{loading:boolean;error?:string;available:boolean;retry:()=>void;variant?:LoadingVariant;rows?:number}) {
 if(loading)return <LoadingState variant={variant} rows={rows}>Загружаем данные…</LoadingState>;
 if(error)return <div className="tas-class-detail-notice tcNo" role="alert"><p>{error}</p><button type="button" onClick={retry}>Повторить</button></div>;
 if(!available)return <p>Раздел недоступен для текущего кабинета.</p>;
 return null;
}
export function DetailPanel({title,action,children}:{title:string;action?:ReactNode;children:ReactNode}) {
 return <section className="tas-class-detail-panel tcd-panel tcP" data-tas-surface=""><header><h2>{title}</h2>{action}</header>{children}</section>;
}
export function useWrite(onBusyChange?:(busy:boolean)=>void) {
 const active=useRef(false), lock=useRef(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 async function run<T>(request:()=>Promise<T>, done:(result:T)=>void,failed?:()=>void) {
   if(lock.current)return;
   lock.current=true;setBusy(true);setError('');onBusyChange?.(true);
   try {
     const result=await request();
     if(active.current)done(result);
   }catch(reason){if(active.current){setError(message(reason,'Не удалось выполнить действие.'));failed?.();}}
   finally {lock.current=false;if(active.current){setBusy(false);onBusyChange?.(false);}}
 }
 return {run,busy,error,setError};
}
export type FormControl=Readonly<{
 dirty(value:boolean):void;
 busy(value:boolean):void;
 discard():boolean;
}>;
export function refresh(keys:string[],onRefresh?:((keys:readonly string[])=>void|Promise<void>),onError?:()=>void) {
 Promise.resolve().then(()=>onRefresh?.(keys)).catch(()=>onError?.());
}
export type Post=ClassDetailTransport['api'];
