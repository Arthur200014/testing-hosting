import {createRoot} from 'react-dom/client';
import {useState,type ReactNode} from 'react';
import {Button} from '../shared/Button';
import type {LessonView,LessonWorkspaceHandle} from './presentation';

const validStudioSessionId=(id:unknown):id is string=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)&&id!=='00000000-0000-0000-0000-000000000000';
export type RegisterCompositionExitGuard=(guard:()=>boolean)=>()=>void;

/** Explicit isolated opt-in. The server still authorizes each room/board request.
 * No URL flag and no production deployment toggle in this feature slice. */
export function isolatedLessonCompositionEnabled(doc:Document=document){
 const {location}=doc.defaultView!;
 return ['127.0.0.1','localhost'].includes(location.hostname)&&
  doc.head.querySelector('meta[name="tas-lesson-composition"][content="1"]')!==null;
}
/** The existing admitted media lane is the only production entry. No query or hash override. */
export function scheduledCallCompositionEnabled(doc:Document=document){
 const l=doc.defaultView!.location,flag=(name:string)=>doc.head.querySelector(`meta[name="${name}"][content="1"]`)!==null;
 return l.origin==='https://arthur200014-testing-hosting-8c4e.twc1.net'&&/^\/board-pilot\/cabinet\/(teacher|student)\.html$/.test(l.pathname)&&flag('tas-video-production-access')&&flag('tas-video-call-preview')&&flag('tas-studio-call-composition');
}
export type ShowCompositionView=(view:'board'|'interactives')=>void;
export type PickerState={getSnapshot:()=>boolean;subscribe:(notify:()=>void)=>()=>void};
// Presentation-only published list. No requests, IDs generated here or answer data.
export function LessonMaterialCards({items,selected,disabled,onSelect}:{items:readonly {id:string;title:string;latestVersion:number|null}[];selected:string;disabled:boolean;onSelect:(id:string)=>void}){
 const [query,setQuery]=useState(''),filter=query.trim().toLocaleLowerCase('ru'),visible=items.filter(x=>x.title.toLocaleLowerCase('ru').includes(filter));
 return <><input autoFocus aria-label="Поиск готового урока" placeholder="Поиск готового урока" value={query} onChange={e=>setQuery(e.currentTarget.value)}/><div className="tas-lesson-material-cards" role="group" aria-label="Готовые уроки">{visible.map(x=><button type="button" className="secondary" key={x.id} aria-pressed={selected===x.id} disabled={disabled} onClick={()=>onSelect(x.id)}><strong>{x.title}</strong><small>Версия {x.latestVersion}</small></button>)}</div>{!visible.length&&<p role="status">Уроки не найдены.</p>}</>;
}
export function LessonEntryLink({lessonId,withCall}:{lessonId:string;withCall:boolean}){
 const [copied,setCopied]=useState(false),link=new URL('./student.html',location.href);link.search='';link.hash=(withCall?'lesson-call=':'lesson-room=')+lessonId;
 return <details className="tas-studio-panel" aria-label="Вход в занятие"><summary>Одна ссылка на всё занятие</summary><label>Ссылка для учеников<input value={link.href} readOnly onFocus={e=>e.currentTarget.select()}/></label><Button onClick={()=>void navigator.clipboard.writeText(link.href).then(()=>setCopied(true)).catch(()=>setCopied(false))}>{copied?'Ссылка скопирована':'Скопировать ссылку на занятие'}</Button><p>Одна ссылка: материал меняется автоматически.</p></details>;
}
export function createCompositionMount(content:(lessonId:string,registerExitGuard:RegisterCompositionExitGuard,showView:ShowCompositionView,picker:PickerState,withCall:boolean)=>ReactNode,eager=false){
 const hosts=new WeakSet<HTMLElement>();
 return (lessonId:string,host:HTMLElement,registerExitGuard:RegisterCompositionExitGuard,showView:ShowCompositionView=()=>{},withCall=false):LessonWorkspaceHandle|null=>{
  if(!validStudioSessionId(lessonId)||hosts.has(host))return null;
  hosts.add(host);const root=createRoot(host);let started=false,disposed=false,picking=false;const listeners=new Set<()=>void>();const picker:PickerState={getSnapshot:()=>picking,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}};
  return {select(view:LessonView){
   if(disposed)return;const next=view==='interactive-picker';if(next!==picking){picking=next;listeners.forEach(fn=>fn());}if(started||!eager&&view!=='interactives'&&!next)return;
   started=true;
   // Mount once, lazily on first opening. Hidden tabs never remount this root,
   // so the SignalR client, pending operations and private attempt stay alive.
   root.render(content(lessonId,registerExitGuard,showView,picker,withCall));
  },dispose(){if(disposed)return;disposed=true;root.unmount();listeners.clear();hosts.delete(host);}};
 };
}
