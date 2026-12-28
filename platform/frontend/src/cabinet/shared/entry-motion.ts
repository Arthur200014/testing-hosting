import {useLayoutEffect,useRef,type KeyboardEvent,type MouseEvent,type PointerEvent} from 'react';

/** Authentication entry only: animate a semantic step change caused by an
 * actual pointer click. The form remains mounted according to its original
 * lifecycle, input and focus are never delayed, keyboard/reduced motion snap. */
export function useEntryMotion(stage:string){
 const headingRoot=useRef<HTMLElement|null>(null),previous=useRef(stage);
 const lastClick=useRef(-Infinity),running=useRef<Animation|null>(null);
 const stop=()=>{running.current?.cancel();running.current=null;};
 const onPointerDownCapture=(_event:PointerEvent<HTMLElement>)=>{stop();lastClick.current=-Infinity;};
 const onKeyDownCapture=(_event:KeyboardEvent<HTMLElement>)=>{stop();lastClick.current=-Infinity;};
 const onClickCapture=(event:MouseEvent<HTMLElement>)=>{
  stop();
  lastClick.current=event.nativeEvent.isTrusted&&event.detail>0&&
   event.target instanceof Element&&event.target.closest('button,a')!==null ? performance.now():-Infinity;
 };
 useLayoutEffect(()=>{
  if(previous.current===stage)return;
  previous.current=stage;stop();
  const root=headingRoot.current,view=root?.ownerDocument.defaultView;
  if(!root||!view||view.matchMedia('(prefers-reduced-motion: reduce)').matches||root.ownerDocument.hidden||
   performance.now()-lastClick.current>800)return;
  lastClick.current=-Infinity;
  // Only the heading marks entering a new screen; the editable fields are
  // immediately interactive and never translated or animated during typing.
  const heading=root.querySelector<HTMLElement>('h1');
  if(!heading||typeof heading.animate!=='function')return;
  const animation=heading.animate([{opacity:.55,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{
   duration:160,easing:'cubic-bezier(.23,1,.32,1)'
  });
  running.current=animation;
  animation.finished.then(()=>{if(running.current===animation)running.current=null;},()=>{if(running.current===animation)running.current=null;});
 },[stage]);
 useLayoutEffect(()=>{
  const media=window.matchMedia('(prefers-reduced-motion: reduce)');
  const sync=()=>{if(media.matches)stop();};
  const hide=()=>{if(document.hidden)stop();};
  media.addEventListener('change',sync);document.addEventListener('visibilitychange',hide);
  return()=>{media.removeEventListener('change',sync);document.removeEventListener('visibilitychange',hide);stop();};
 },[]);
 return {headingRoot,onClickCapture,onKeyDownCapture,onPointerDownCapture};
}
