import {useLayoutEffect,useRef,type RefObject} from 'react';

/** Presentation-only motion. An actual pointer click may animate an explicit
 * semantic selection; loading, keyboard, mounting and background work do not. */
type Owner={frame:Element;reduced:MediaQueryList;lastClick:number;serial:number;active:Map<HTMLElement,Animation>};
const owners=new WeakMap<Document,Owner>();
const ease='cubic-bezier(.22,.62,.36,1)';
export const contentFrames:Keyframe[]=[{opacity:.42},{opacity:1}];
export const contentTiming:KeyframeAnimationOptions={duration:240,easing:ease};
const protectedContent='dialog,canvas,iframe,video,audio,.tas-react-lesson-shell,.tas-react-lesson-dialog,.tas-student-video-host,.tas-student-interactive-host,.tas-lesson-video-dock,[data-tas-react-media],.tas-board-workspace,.tas-select-popup,.tas-action-tooltip';
const visible=(node:HTMLElement)=>node.isConnected&&node.getClientRects().length>0&&!node.closest('[hidden]');
/** Animate visible document groups together, never the main, shell, or an
 * ancestor of an engine surface, native dialog, or fixed floating control. */
export function safeContentTargets(scope:HTMLElement,route=false):HTMLElement[]{
 const result:HTMLElement[]=[];
 const visit=(node:HTMLElement)=>{
  if(!visible(node)||node.matches(protectedContent)||node.closest(protectedContent))return;
  if(node.matches('.tas-cab-main,.tas-cab-scroll,.tas-cab-content,[data-tas-react-shell],[data-tas-route-outlet],.tas-student-cabinet-route')||node.querySelector(protectedContent)){
   for(const child of node.children)if(child instanceof HTMLElement)visit(child);
  }else if(typeof node.animate==='function')result.push(node);
 };
 if(route){for(const child of scope.children)if(child instanceof HTMLElement)visit(child);}else visit(scope);
 return result;
}
const allowed=(owner:Owner)=>!owner.reduced.matches&&owner.frame.isConnected&&
 (owner.frame.getAttribute('data-ui-motion-effective')??owner.frame.getAttribute('data-motion-effective'))==='on';
function cancel(owner:Owner,node:HTMLElement){
 const active=owner.active.get(node);if(!active)return;
 owner.active.delete(node);active.cancel();
}
function cancelAll(owner:Owner){for(const node of owner.active.keys())cancel(owner,node);}

/** One owner in the shared shell; no RAF, timer, route mutation or storage. */
export function useMotionOwner(ref:RefObject<HTMLElement>){
 useLayoutEffect(()=>{
  const node=ref.current,doc=node?.ownerDocument,view=doc?.defaultView;
  const frame=node?.closest('[data-tas-appearance]');
  if(!node||!doc||!view||!frame)return;
  const owner:Owner={frame,reduced:view.matchMedia('(prefers-reduced-motion: reduce)'),lastClick:-Infinity,serial:0,active:new Map()};
  const reset=()=>{owner.lastClick=-Infinity;owner.frame.setAttribute('data-tas-motion-input','keyboard');cancelAll(owner);};
  const down=(event:PointerEvent)=>{reset();if(event.isTrusted&&event.isPrimary&&event.button===0)owner.frame.setAttribute('data-tas-motion-input','pointer');};
  const click=(event:MouseEvent)=>{
   if(event.isTrusted&&event.detail>0&&event.button===0&&event.target instanceof Node&&frame.contains(event.target)){owner.frame.setAttribute('data-tas-motion-input','pointer');owner.lastClick=view.performance.now();owner.serial++;}
   else reset();
  };
  const key=()=>reset();
  const visibility=()=>{if(doc.hidden)reset();};
  const preference=()=>{if(!allowed(owner))reset();};
  owners.set(doc,owner);reset();
  doc.addEventListener('pointerdown',down,true);
  view.addEventListener('popstate',reset);
  doc.addEventListener('click',click,true);
  doc.addEventListener('keydown',key,true);
  doc.addEventListener('visibilitychange',visibility);
  owner.reduced.addEventListener('change',preference);
  const observer=new MutationObserver(preference);
  observer.observe(frame,{attributes:true,attributeFilter:['data-ui-motion-effective','data-motion-effective','data-motion']});
  return ()=>{reset();observer.disconnect();owner.reduced.removeEventListener('change',preference);
   doc.removeEventListener('pointerdown',down,true);view.removeEventListener('popstate',reset);
   frame.removeAttribute('data-tas-motion-input');doc.removeEventListener('click',click,true);doc.removeEventListener('keydown',key,true);doc.removeEventListener('visibilitychange',visibility);
   if(owners.get(doc)===owner)owners.delete(doc);
  };
 },[ref]);
}
export type SectionMotionOptions=Readonly<{kind?:'heading'|'panel'|'route'}>;

export function useSectionMotion(key:string|number,ref:RefObject<HTMLElement>,options:SectionMotionOptions={}){
 const previous=useRef(key),seen=useRef(0);
 useLayoutEffect(()=>{
  const scope=ref.current,view=scope?.ownerDocument.defaultView;
  const owner=scope&&owners.get(scope.ownerDocument);
  if(Object.is(previous.current,key)){if(owner)seen.current=owner.serial;return;}
  previous.current=key;
  if(!scope||!view||!owner||!allowed(owner)||owner.serial===seen.current||
   view.performance.now()-owner.lastClick>750)return;
  seen.current=owner.serial;
  const heading=options.kind==='heading',route=options.kind==='route';
  if(route&&['boards','lesson','interactives','formula17'].includes(String(key)))return;
  const title=heading?(scope.matches('h1,h2,h3')?scope:
   [...scope.querySelectorAll<HTMLElement>('h1'),...scope.querySelectorAll<HTMLElement>('h2,h3')].find(visible)):null;
  const targets=heading?(title?safeContentTargets(title):[]):safeContentTargets(scope,route);
  const started:Array<[HTMLElement,Animation]>=[];
  for(const node of targets){
   cancel(owner,node);
   const animation=node.animate(contentFrames,contentTiming);
   owner.active.set(node,animation);started.push([node,animation]);
   const clear=()=>{if(owner.active.get(node)===animation)owner.active.delete(node);};
   animation.finished.then(clear,clear);
  }
  return ()=>{for(const [node,animation] of started)if(owner.active.get(node)===animation)cancel(owner,node);};
 },[key]);
}
