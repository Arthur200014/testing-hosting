import {useLayoutEffect,useRef,type KeyboardEvent,type MouseEvent,type PointerEvent} from 'react';

/** Authentication entry only: a semantic step change caused by an explicit
 * pointer action. Requests can outlive a transition; preserve that intent only
 * while its busy state is active. The real form is available immediately,
 * input and focus are never delayed, keyboard/reduced motion snap. */
export function useEntryMotion(stage:string,busy=false){
 const headingRoot=useRef<HTMLElement|null>(null),previous=useRef({stage,busy});
 const intent=useRef({at:-Infinity,request:false}),running=useRef<Animation[]>([]);
 const markerOwner=useRef<HTMLElement|null>(null);
 const stop=()=>{for(const animation of running.current)animation.cancel();running.current=[];};
 const reset=()=>{stop();intent.current={at:-Infinity,request:false};};
 const mark=(input:'pointer'|'keyboard')=>{
  // The unbound appearance frame is also the select popup's portal. Never
  // change its signed-in decoration/motion preference or claim the cabinet.
  const owner=headingRoot.current?.closest<HTMLElement>('[data-appearance-bound=false]');
  if(owner){markerOwner.current=owner;owner.dataset.tasEntryInput=input;}
 };
 const onPointerDownCapture=(_event:PointerEvent<HTMLElement>)=>{reset();mark('pointer');};
 const onKeyDownCapture=(_event:KeyboardEvent<HTMLElement>)=>{reset();mark('keyboard');};
 const onClickCapture=(event:MouseEvent<HTMLElement>)=>{
  reset();
  const pointer=event.nativeEvent.isTrusted&&event.detail>0&&event.target instanceof Element&&event.target.closest('button,a')!==null;
  mark(pointer?'pointer':'keyboard');
  if(pointer)intent.current.at=performance.now();
 };
 useLayoutEffect(()=>{
  const before=previous.current;
  const elapsed=performance.now()-intent.current.at;
  if(busy&&elapsed<=800)intent.current.request=true;
  previous.current={stage,busy};
  if(before.stage===stage){if(!busy&&before.busy)reset();return;}
  stop();
  // Loading is an intermediate request state, not a destination. Do not
  // consume the action's intent before the actual response arrives.
  if(stage==='loading'||stage==='restoring')return;
  const permitted=elapsed<=800||intent.current.request;
  intent.current={at:-Infinity,request:false};
  const root=headingRoot.current,view=root?.ownerDocument.defaultView;
  // Cold read completion gets only a short opacity settle. It is not a
  // pointer action and must never move a focused control or hide content.
  const cold=before.stage==='loading'||before.stage==='restoring';
  if(!root||!view||view.matchMedia('(prefers-reduced-motion: reduce)').matches||root.ownerDocument.hidden||(!permitted&&!cold))return;
  // Animate only newly presented parts, not the card, navigation or page.
  // The semantic controls have their final layout and focus now. Typing,
  // pointer-down, closing, and route switches cancel the visual treatment.
  const heading=root.querySelector<HTMLElement>('h1');
  const content=root.querySelector<HTMLElement>('form,.tas-representative-info,[data-tas-read-state]');
  for(const node of [heading,content]){
   if(!node||typeof node.animate!=='function')continue;
   const animation=node.animate(permitted?[{opacity:.7,transform:'translateY(12px)'},{opacity:1,transform:'translateY(0)'}]:[{opacity:.82},{opacity:1}],{
    duration:permitted?220:180,easing:'cubic-bezier(.23,1,.32,1)'
   });
   running.current.push(animation);
   animation.finished.then(()=>{running.current=running.current.filter(a=>a!==animation);},()=>{running.current=running.current.filter(a=>a!==animation);});
  }
 },[stage,busy]);
 useLayoutEffect(()=>{
  const media=window.matchMedia('(prefers-reduced-motion: reduce)');
  const sync=()=>{if(media.matches)reset();};
  const hide=()=>{if(document.hidden)reset();};
  media.addEventListener('change',sync);document.addEventListener('visibilitychange',hide);
  return()=>{media.removeEventListener('change',sync);document.removeEventListener('visibilitychange',hide);
   if(markerOwner.current)delete markerOwner.current.dataset.tasEntryInput;reset();};
 },[]);
 return {headingRoot,onClickCapture,onKeyDownCapture,onPointerDownCapture};
}
