import {useLayoutEffect,useRef,type RefObject} from 'react';

/** Presentation-only motion. An actual pointer click may animate an explicit
 * semantic selection; loading, keyboard, mounting and background work do not. */
type Owner={frame:Element;reduced:MediaQueryList;lastClick:number;serial:number;input:'idle'|'pointer'|'keyboard';active:Map<HTMLElement,Animation>};
const owners=new WeakMap<Document,Owner>();
const readAnimations=new WeakSet<Animation>();
const ease='cubic-bezier(.22,.62,.36,1)';
export const contentFrames:Keyframe[]=[{opacity:.70,transform:'translateY(30px)'},{opacity:1,transform:'none'}];
export const contentTiming:KeyframeAnimationOptions={duration:640,easing:'cubic-bezier(.333,.667,.667,1)'};
const readPlaceholder='[data-tas-read-state=loading],.tas-read-placeholder';
const readFrames:Keyframe[]=[{opacity:.8,transform:'translateY(8px)'},{opacity:1,transform:'none'}];
const readTiming:KeyframeAnimationOptions={duration:220,easing:contentTiming.easing};
const protectedContent=readPlaceholder+',dialog,[role=dialog],canvas,iframe,video,audio,[contenteditable=true],[data-tas-motion-skip],.tas-react-lesson-shell,.tas-react-lesson-dialog,.tas-student-video-host,.tas-student-interactive-host,.tas-lesson-video-dock,[data-tas-react-media],.tas-board-workspace,.tas-select-popup,.tas-action-tooltip,.tas-student-live,.tas-cab-skip';
// Route structure and actual collection groups, not individual labels/fields.
const listContent='ul:not([role=tablist]),ol,tbody,.ts-grid,.tlib-items,.tbc-grid,.tas-classes-grid,.tas-studio-rows,.tse-catalog-table,.tas-results-history-rows,.tse-topic-list,.tse-bank-list,.tse-selected-work,.tse-basket-scroll,.tse-preview-scroll,[role=rowgroup],[data-tas-motion-list]';
const groupContent='.tas-home-route,.tas-home-agenda-grid,.tas-classes,.tcl-lanes,.tas-classes-lane,.tas-stu-route,.tlib-body,.tlib-cols,.tlib-catalog,.tdz-panel,.tas-dz-stage,.tse-catalog,.tas-student-view,.practice-route,.practice-content,.practice-tab-panel,.practice-bank,.practice-context-main,.tas-fin-route,.tas-results,.tas-report-route,.tas-account-route,.tas-day-route,.tas-period-route,.tas-saved-set-workspace,.tse-layout,.tse-work,.tse-basket,.tse-manual';
const visible=(node:HTMLElement)=>node.isConnected&&node.getClientRects().length>0&&!node.closest('[hidden],[inert]');
/** Animate visible document groups together, never the main, shell, or an
 * ancestor of an engine surface, native dialog, or fixed floating control. */
export function safeContentTargets(scope:HTMLElement,route=false):HTMLElement[]{
 const result:HTMLElement[]=[];
 const visit=(node:HTMLElement)=>{
  if(!node.isConnected||node.closest('[hidden],[inert]')||node.matches(protectedContent)||node.closest(protectedContent))return;
  const hasBox=node.getClientRects().length>0;
  const transparent=!hasBox&&node.ownerDocument.defaultView?.getComputedStyle(node).display==='contents';
  if(!hasBox&&!transparent)return;
  if(transparent||node.matches('.tas-cab-main,.tas-cab-scroll,.tas-cab-content,[data-tas-react-shell],[data-tas-route-outlet],.tas-student-cabinet-route')||node.matches(listContent)||node.matches(groupContent)||node.querySelector(protectedContent)){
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
  const owner:Owner={frame,reduced:view.matchMedia('(prefers-reduced-motion: reduce)'),lastClick:-Infinity,serial:0,input:'idle',active:new Map()};
  const reset=(input:Owner['input']='keyboard')=>{owner.lastClick=-Infinity;owner.input=input;owner.frame.setAttribute('data-tas-motion-input',input);cancelAll(owner);};
  const down=(event:PointerEvent)=>{
   if(event.isTrusted&&event.isPrimary&&event.button===0){owner.lastClick=-Infinity;owner.input='pointer';}
   else reset();
  };
  const click=(event:MouseEvent)=>{
   if(event.isTrusted&&event.detail>0&&event.button===0&&event.target instanceof Node&&frame.contains(event.target)){cancelAll(owner);owner.input='pointer';owner.frame.setAttribute('data-tas-motion-input','pointer');owner.lastClick=view.performance.now();owner.serial++;}
   else reset();
  };
  const key=()=>reset();
  const visibility=()=>{if(doc.hidden)reset();};
  const preference=()=>{if(!allowed(owner))reset();};
  owners.set(doc,owner);reset('idle');
  doc.addEventListener('pointerdown',down,true);
  view.addEventListener('popstate',key);
  doc.addEventListener('click',click,true);
  doc.addEventListener('keydown',key,true);
  doc.addEventListener('visibilitychange',visibility);
  owner.reduced.addEventListener('change',preference);
  // Observe only genuine newly inserted list items after a trusted pointer
  // choice. Reorders, background polling, typing and existing rows do not replay.
  const arrivals=new MutationObserver(records=>{
   if(!allowed(owner)||owner.input!=='pointer'||view.performance.now()-owner.lastClick>750)return;
   const removed=new Set(records.flatMap(record=>Array.from(record.removedNodes)));
   const targets:HTMLElement[]=[];
   for(const record of records)if(record.target instanceof HTMLElement&&record.target.matches(listContent))
    for(const child of record.addedNodes)if(child instanceof HTMLElement&&!removed.has(child))targets.push(...safeContentTargets(child));
   if(targets.length)animateOwnedContent(owner,targets,[...removed].some(n=>n instanceof HTMLElement&&(n.matches(readPlaceholder)||!!n.querySelector(readPlaceholder))));
  });
  arrivals.observe(node,{subtree:true,childList:true});
  const observer=new MutationObserver(preference);
  observer.observe(frame,{attributes:true,attributeFilter:['data-ui-motion-effective','data-motion-effective','data-motion']});
  return ()=>{reset();arrivals.disconnect();observer.disconnect();owner.reduced.removeEventListener('change',preference);
   doc.removeEventListener('pointerdown',down,true);view.removeEventListener('popstate',key);
   frame.removeAttribute('data-tas-motion-input');doc.removeEventListener('click',click,true);doc.removeEventListener('keydown',key,true);doc.removeEventListener('visibilitychange',visibility);
   if(owners.get(doc)===owner)owners.delete(doc);
  };
 },[ref]);
}
export type SectionMotionOptions=Readonly<{kind?:'heading'|'panel'|'route';enterOnMount?:boolean}>;

export function useSectionMotion(key:string|number,ref:RefObject<HTMLElement>,options:SectionMotionOptions={}){
 const previous=useRef<string|number|undefined>(options.enterOnMount?undefined:key),seen=useRef(0);
 useLayoutEffect(()=>{
  const scope=ref.current,view=scope?.ownerDocument.defaultView;
  const owner=scope&&owners.get(scope.ownerDocument);
  if(Object.is(previous.current,key)){if(owner)seen.current=owner.serial;return;}
  previous.current=key;
  if(!scope||!view||!owner||!allowed(owner)||owner.serial===seen.current||
   view.performance.now()-owner.lastClick>750)return;
  seen.current=owner.serial;
  const heading=options.kind==='heading',route=options.kind==='route';
  if(route&&['lesson','interactives','formula17'].includes(String(key)))return;
  const title=heading?(scope.matches('h1,h2,h3')?scope:
   [...scope.querySelectorAll<HTMLElement>('h1'),...scope.querySelectorAll<HTMLElement>('h2,h3')].find(visible)):null;
  const targets=heading?(title?safeContentTargets(title):[]):safeContentTargets(scope,route);
  return animateOwnedContent(owner,targets);
 },[key]);
}

/** Child layout effects run before parent effects. Do not double-fade a
 * panel that was already animated by a nested route/tab/read owner. A broad
 * parent can still reveal the other safe sibling groups. */
function animateOwnedContent(owner:Owner,targets:HTMLElement[],read=false){
 // A real response supersedes a route entrance that was still fading the
 // loading placeholder. Never stack opacity or suppress the actual result.
 if(read)for(const [node,animation] of owner.active)if(!readAnimations.has(animation)&&
  targets.some(target=>target===node||target.contains(node)||node.contains(target)))cancel(owner,node);
 const started:Array<[HTMLElement,Animation]>=[];
 const visit=(node:HTMLElement)=>{
  const running=[...owner.active.keys()].filter(n=>n.isConnected);
  if(running.some(n=>n===node||n.contains(node)))return;
  if(running.some(n=>node.contains(n))){
   for(const child of node.children)if(child instanceof HTMLElement)for(const safe of safeContentTargets(child))visit(safe);
   return;
  }
  // Only painted groups rise. Delay is bounded to 72ms even in long lists;
  // backwards fill prevents a visible flash before the short stagger starts.
  const rect=node.getBoundingClientRect(),view=node.ownerDocument.defaultView;
  if(!view||rect.bottom<0||rect.top>view.innerHeight||rect.right<0||rect.left>view.innerWidth||started.length>=18)return;
  const animation=node.animate(read?readFrames:contentFrames,{...(read?readTiming:contentTiming),delay:read?0:Math.min(started.length,3)*24,fill:'backwards'});
  if(read)readAnimations.add(animation);
  owner.active.set(node,animation);started.push([node,animation]);
  const clear=()=>{if(owner.active.get(node)===animation)owner.active.delete(node);};
  animation.finished.then(clear,clear);
 };
 targets.forEach(visit);
 return ()=>{for(const [node,animation] of started)if(owner.active.get(node)===animation)cancel(owner,node);};
}

/** Network completion can occur long after the pointer gesture. Route and
 * read transitions use the same cancellation owner; no stale read animations
 * after keyboard input, navigation away, visibility or preference changes. */
export function revealReadContent(scope:HTMLElement,seen?:{current:number}){
 const owner=owners.get(scope.ownerDocument);
 if(!owner||!allowed(owner)||owner.input==='keyboard'||seen?.current===owner.serial)return;
 const targets=safeContentTargets(scope);if(!targets.length)return;
 if(seen)seen.current=owner.serial;
 return animateOwnedContent(owner,targets,true);
}

/** The active indicator remains inside its actual trigger; small bounded
 * translations imply direction, even when tabs wrap or the rail scrolls.
 * No animated widths, no layout measuring loops, no remounts or waiting. */
export function useSelectionIndicatorMotion(key:string,ref:RefObject<HTMLElement>,axis:'x'|'y'='x'){
 const previous=useRef<{key:string;coordinate:number}|null>(null);
 useLayoutEffect(()=>{
  const scope=ref.current;
  const node=scope?.querySelector<HTMLElement>('[data-tas-selection-indicator]');
  if(!node||!visible(node)){previous.current=null;return;}
  const rect=node.getBoundingClientRect(),coordinate=axis==='x'?rect.left:rect.top;
  const from=previous.current;previous.current={key,coordinate};
  const owner=owners.get(node.ownerDocument),view=node.ownerDocument.defaultView;
  if(!from||from.key===key||!owner||!view||!allowed(owner)||owner.input!=='pointer'||view.performance.now()-owner.lastClick>750)return;
  // Only accent paints move. The selected label and hit area are stable.
  const shift=Math.max(-8,Math.min(8,from.coordinate-coordinate));
  const transform=axis==='x'?`translateX(${shift}px)`:`translateY(${shift}px)`;
  cancel(owner,node);
  const animation=node.animate([{opacity:.42,transform},{opacity:1,transform:'none'}],{duration:160,easing:ease});
  owner.active.set(node,animation);
  const clear=()=>{if(owner.active.get(node)===animation)owner.active.delete(node);};animation.finished.then(clear,clear);
  return ()=>{if(owner.active.get(node)===animation)cancel(owner,node);};
 },[axis,key,ref]);
}
