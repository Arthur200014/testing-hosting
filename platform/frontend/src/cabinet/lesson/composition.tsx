import {createRoot} from 'react-dom/client';
import type {ReactNode} from 'react';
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
export function createCompositionMount(content:(lessonId:string,registerExitGuard:RegisterCompositionExitGuard,showView:ShowCompositionView)=>ReactNode,eager=false){
 const hosts=new WeakSet<HTMLElement>();
 return (lessonId:string,host:HTMLElement,registerExitGuard:RegisterCompositionExitGuard,showView:ShowCompositionView=()=>{}):LessonWorkspaceHandle|null=>{
  if(!validStudioSessionId(lessonId)||hosts.has(host))return null;
  hosts.add(host);const root=createRoot(host);let started=false,disposed=false;
  return {select(view:LessonView){
   if(disposed||started||!eager&&view!=='interactives')return;
   started=true;
   // Mount once, lazily on first opening. Hidden tabs never remount this root,
   // so the SignalR client, pending operations and private attempt stay alive.
   root.render(content(lessonId,registerExitGuard,showView));
  },dispose(){if(disposed)return;disposed=true;root.unmount();hosts.delete(host);}};
 };
}
