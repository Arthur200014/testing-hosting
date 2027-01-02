import {useEffect,useRef,useState} from 'react';
import {EntryBusyMark} from './EntryLoading';
import './telegram-account.css';

type Role='teacher'|'student';
type RecordBody=Record<string,string|boolean|number>;
type Request=(path:string,body?:RecordBody,signal?:AbortSignal)=>Promise<unknown>;
type Status={enabled:boolean;linked:boolean;boundHere?:boolean;botContacted?:boolean;botUrl?:string|null};
const statusText=(v:string|null)=>v==='linked'?'Telegram подключён.':v==='not-linked'?'Подключите Telegram в аккаунте.':v?'Повторите вход.':'';
function useCallbackNotice(){
 const [notice]=useState(()=>statusText(new URLSearchParams(location.search).get('telegram')));
 useEffect(()=>{const u=new URL(location.href);if(u.searchParams.has('telegram')){u.searchParams.delete('telegram');history.replaceState(history.state,'',u.pathname+u.search+u.hash);}},[]);
 return notice;
}
function launch(value:unknown){
 if(!value||typeof value!=='object'||!('url' in value)||typeof value.url!=='string')throw Error();
 const url=new URL(value.url);if(url.origin!=='https://oauth.telegram.org'||url.pathname!=='/auth'||url.username||url.password||url.hash)throw Error();
 location.assign(url.href);
}
export function TelegramLoginButton({role,disabled=false}:{role:Role;disabled?:boolean}){
 const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');const callback=useCallbackNotice();
 const sending=useRef(false),active=useRef(true);
 useEffect(()=>{active.current=true;const abort=new AbortController();
  void fetch('/api/v1/telegram/auth/status',{cache:'no-store',credentials:'same-origin',redirect:'error',signal:abort.signal})
   .then(r=>r.ok?r.json():null).then(v=>{if(!abort.signal.aborted&&v?.enabled===true)setEnabled(true);}).catch(()=>{});
  return()=>{active.current=false;abort.abort();};
 },[]);
 async function start(){if(disabled||sending.current)return;sending.current=true;setBusy(true);setError('');
  try{const response=await fetch('/api/v1/telegram/auth/login/'+role,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({returnPath:location.pathname+location.search+location.hash}),cache:'no-store',credentials:'same-origin',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw Error();const value=await response.json();if(active.current)launch(value);
  }catch{if(active.current)setError('Повторите вход.');}
  finally{sending.current=false;if(active.current)setBusy(false);}
 }
 return enabled||callback?<div className="tg-card">
  {enabled&&<button className="tas-student-secondary" type="button" disabled={disabled||busy} onClick={()=>void start()} aria-busy={busy}>{busy?<><EntryBusyMark/>Открываем Telegram…</>:'Войти через Telegram'}</button>}
  {(error||callback)&&<p role="status">{error||callback}</p>}
 </div>:null;
}
const validStatus=(v:unknown):v is Status=>typeof (v as Status|null)?.linked==='boolean'&&typeof (v as Status|null)?.enabled==='boolean';
const botUrl=(v:unknown)=>typeof v==='string'&&/^https:\/\/t\.me\/[A-Za-z0-9_]{5,32}$/.test(v)?v:null;
export function TelegramAccountSettings({role,request}:{role:Role;request:Request}){
 const current=useRef(request);current.current=request;
 const [status,setStatus]=useState<Status|null>(null),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false),[error,setError]=useState('');
 const callback=useCallbackNotice(),active=useRef(true),operation=useRef(false),base=role+'/telegram/account';
 useEffect(()=>{active.current=true;const abort=new AbortController();void current.current(base,undefined,abort.signal).then(v=>{if(!abort.signal.aborted&&validStatus(v))setStatus(v);}).catch(()=>{});return()=>{active.current=false;abort.abort();};},[base]);
 async function act(action:'link'|'unlink'){
  if(operation.current)return;operation.current=true;setBusy(true);setError('');setConfirm(false);
  try{const value=await current.current(base+'/'+action,{},AbortSignal.timeout(15000));if(!active.current)return;if(action==='link')launch(value);else setStatus(s=>s?{...s,linked:false,boundHere:false,botContacted:false}:null);}
  catch{if(active.current)setError(action==='link'?'Повторите подключение.':'Не удалось отключить.');}
  finally{operation.current=false;if(active.current)setBusy(false);}
 }
 if(!status||!(status.enabled||status.linked))return null;
 const link=botUrl(status.botUrl);
 return <section className="tg-card" aria-label="Telegram">
  <h3>Telegram</h3>
  {status.linked?<>
   <p>{status.boundHere===false?'Другое пространство':'Подключён'}</p>
   {status.enabled&&status.boundHere!==false&&link&&<a className="tas-student-secondary" href={link} rel="noopener noreferrer" target="_blank">Бот и уведомления</a>}
   {confirm?<><p>Входы и уведомления отключатся.</p><div className="tap-actions tas-student-actions"><button className="tas-student-secondary" type="button" disabled={busy} onClick={()=>void act('unlink')}>Отключить</button><button className="tas-student-secondary" type="button" disabled={busy} onClick={()=>setConfirm(false)}>Отмена</button></div></>:<button className="tas-student-secondary" type="button" disabled={busy} onClick={()=>setConfirm(true)}>Отключить Telegram</button>}

  </>:<><button className="tas-student-secondary" type="button" disabled={busy} onClick={()=>void act('link')}>{busy?<><EntryBusyMark/>Подключаем…</>:'Подключить Telegram'}</button></>}
  {(error||callback)&&<p role="status">{error||callback}</p>}
 </section>;
}

