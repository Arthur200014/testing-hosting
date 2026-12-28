import React,{useMemo,useState,StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {AppearanceControl, AppearanceProvider} from '../src/appearance/index.js';
import {createAppearanceStore} from '../src/appearance/store.js';

const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002';
const results={themeId:'pearl',fontPairId:'tall',finish:'glass'};
const key=(id:string)=>'tas.teacher.appearance.v1:'+id;
function verifyStore(){
  const local=new Map<string,string>([
    [key(A),JSON.stringify({themeId:'jade',fontPairId:'fine',finish:'marble',motion:'paused'})],
    [key(B),'{Invalid JSON'],
  ]);
  const store=createAppearanceStore({getItem:k=>local.get(k)??null,setItem:(k,v)=>{local.set(k,v);}});
  let completeA: ((value:unknown)=>void)|undefined;
  const old=store.bind(A,{load:()=>new Promise(resolve=>{completeA=resolve;})});
  return Promise.resolve().then(async()=>{
    store.update({themeId:'rose'});
    completeA?.(results);
    await new Promise(resolve=>setTimeout(resolve,0));
    if(store.get().appearance.themeId!=='rose'||store.get().appearance.motion!=='paused'||store.get().appearance.background!=='liquid')throw Error('late preference replaced local edit');
    old();
    let late:((value:unknown)=>void)|undefined;
    const abort=store.bind(A,{load:()=>new Promise(resolve=>{late=resolve;})});
    await Promise.resolve();
    abort();
    store.bind(B);
    late?.(results);
    await new Promise(resolve=>setTimeout(resolve,0));
    if(store.get().appearance.themeId!=='mirror'||store.get().appearance.finish!=='glass'||store.get().appearance.background!=='topography')throw Error('account preference leaked');
    store.bind(B,{load:async()=>({...results,motion:'paused'})});
    await new Promise(resolve=>setTimeout(resolve,0));
    if(store.get().appearance.themeId!=='pearl'||store.get().appearance.motion!=='system'||store.get().appearance.background!=='topography')throw Error('synced or local tuple rule failed');
    store.update({background:'plain'});
    store.bind(B,{load:async()=>({...results,background:'liquid'})});
    await new Promise(resolve=>setTimeout(resolve,0));
    if(store.get().appearance.background!=='plain')throw Error('server response replaced device background');
    store.bind(A);
    if(store.get().appearance.background!=='liquid')throw Error('legacy background did not remain scoped to first account');
    store.bind(null);
    const before=local.size;
    store.update({themeId:'wine'});
    if(store.get().accountBound||store.get().appearance.themeId!=='mirror'||local.size!==before)throw Error('anonymous write');
    const failing=createAppearanceStore({getItem:()=>{throw Error('security');},setItem:()=>{throw Error('quota');}});
    failing.bind(A);
    failing.update({themeId:'jade',fontPairId:'bogus' as never});
    if(failing.get().appearance.themeId!=='jade'||failing.get().appearance.fontPairId!=='auto')throw Error('denied storage or invalid ID');
    return true;
  });
}
declare global { interface Window { verifyAppearanceStore: typeof verifyStore; } }
window.verifyAppearanceStore=verifyStore;

function Form() {
  const [value,setValue]=useState('');
  return <form data-tas-surface=""><label>Черновик<input value={value} onChange={event=>setValue(event.target.value)}/></label></form>;
}
function Fixture(){
  const [account,setAccount]=useState<string|null>(A);
  const [active,setActive]=useState(true);
  const linker=useMemo(()=>({load:async()=>undefined}),[]);
  return <AppearanceProvider accountId={account} adapter={linker} backgroundActive={active}>
    <h1>Кабинет</h1>
    <AppearanceControl/>
    <button type="button" onClick={()=>setAccount(A)}>Первый аккаунт</button>
    <button type="button" onClick={()=>setAccount(B)}>Второй аккаунт</button>
    <button type="button" onClick={()=>setAccount(null)}>Выйти</button>
    <button type="button" onClick={()=>setActive(a=>!a)}>Доска / кабинет</button>
    <Form/>
  </AppearanceProvider>
}
function StrictFixture(){
 const [revision,setRevision]=useState(0);
 return <><button type="button" onClick={()=>setRevision(i=>i+1)}>Пересоздать оболочку</button><Fixture key={revision}/></>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><StrictFixture/></StrictMode>);
