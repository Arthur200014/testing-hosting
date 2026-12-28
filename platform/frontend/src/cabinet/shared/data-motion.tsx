import {useLayoutEffect,useRef,type SVGProps,type CSSProperties} from 'react';
// Store only the last *visible* revision of a semantic data view. An identical
// refetch/remount cannot replay; a genuine data change can transition from its
// previous value. The weak owner and bounded registry avoid session growth.
type Revision=string|number;
const revisions=new WeakMap<Element,{scope:string|null;values:Map<string,Revision>}>();
function admit(root:Element,key:string,revision:Revision){
 const scope=root.getAttribute('data-tas-data-scope');let entry=revisions.get(root);
 if(!entry||entry.scope!==scope){entry={scope,values:new Map()};revisions.set(root,entry);}
 const map=entry.values;
 const previous=map.get(key);
 if(Object.is(previous,revision)||(!map.has(key)&&map.size>=2048))return {changed:false,previous};
 map.set(key,revision);return {changed:true,previous};
}
type EndReason='settled'|'interrupted'|'disabled';
type Stop=(reason:EndReason)=>void;
type Start=(node:Element,done:()=>void,previous:Revision|undefined)=>Stop;
// IntersectionObserver arrives after the first paint. Start a currently
// visible animation in the layout effect, intersecting the actual scrolling
// clip chain; otherwise preserve observer-based admission when it is revealed.
function visibleNow(anchor:Element,win:Window){
 if(!anchor.isConnected||anchor.closest('[hidden],[inert]')||win.getComputedStyle(anchor).visibility!=='visible')return false;
 const r=anchor.getBoundingClientRect();if(!r.width||!r.height)return false;
 const viewport=anchor.ownerDocument.documentElement;
 let left=Math.max(0,r.left),top=Math.max(0,r.top),right=Math.min(viewport.clientWidth||win.innerWidth,r.right),bottom=Math.min(viewport.clientHeight||win.innerHeight,r.bottom);
 for(let parent=anchor.parentElement;parent&&parent!==viewport;parent=parent.parentElement){
  const style=win.getComputedStyle(parent);
  if(style.contentVisibility==='hidden'||style.clipPath!=='none'||style.clip!=='auto')return false;
  if(style.display==='contents')continue;
  const paint=/\b(paint|strict|content)\b/.test(style.contain),x=paint||style.overflowX!=='visible',y=paint||style.overflowY!=='visible';
  if(!x&&!y)continue;
  const box=parent.getBoundingClientRect(),sx=parent instanceof HTMLElement&&parent.offsetWidth?box.width/parent.offsetWidth:1,sy=parent instanceof HTMLElement&&parent.offsetHeight?box.height/parent.offsetHeight:1;
  const l=box.left+parent.clientLeft*sx,t=box.top+parent.clientTop*sy;
  if(x){left=Math.max(left,l);right=Math.min(right,l+parent.clientWidth*sx);}
  if(y){top=Math.max(top,t);bottom=Math.min(bottom,t+parent.clientHeight*sy);}
  if(right<=left||bottom<=top)return false;
 }
 return right>left&&bottom>top;
}
function useDataMotion<T extends Element>(key:string|undefined,revision:Revision,enabled:boolean,start:Start){
 const ref=useRef<T>(null),latest=useRef(start);latest.current=start;
 useLayoutEffect(()=>{
  const node=ref.current,root=node?.closest('[data-tas-appearance]');
  if(!node||!root||!key)return;
  if(!enabled){admit(root,key,revision);return;}
  const win=node.ownerDocument.defaultView;if(!win)return;
  const reduced=win.matchMedia('(prefers-reduced-motion: reduce)');let scope=root.getAttribute('data-tas-data-scope');
  const allowed=()=>root.getAttribute('data-appearance-bound')!=='false'&&root.getAttribute('data-tas-data-scope')===scope&&(root.getAttribute('data-ui-motion-effective')??root.getAttribute('data-motion-effective'))==='on'&&!reduced.matches&&!node.ownerDocument.hidden;
  let observer:IntersectionObserver|undefined,mutation:MutationObserver|undefined,visibilityMutation:MutationObserver|undefined,resize:ResizeObserver|undefined,stop:Stop|undefined,finished=false,reason:EndReason='settled';
  function detachPending(){observer?.disconnect();visibilityMutation?.disconnect();resize?.disconnect();node!.ownerDocument.removeEventListener('scroll',checkVisible,true);win!.removeEventListener('resize',checkVisible);}
  function detach(){detachPending();mutation?.disconnect();reduced.removeEventListener('change',check);node!.ownerDocument.removeEventListener('visibilitychange',check);win!.removeEventListener('beforeprint',disable);}
  function finish(why:EndReason='settled'){if(finished)return;finished=true;reason=why;stop?.(why);detach();node!.removeAttribute('data-motion-running');}
  function disable(){finish('disabled');}
  function check(){if(!allowed())disable();}
  function begin(animate=true){
   detachPending();if(finished)return;
   if(root!.getAttribute('data-tas-data-scope')!==scope){disable();return;}
   const {changed,previous}=admit(root!,key!,revision);
   if(!changed||!animate||!allowed()||(revision===0&&(previous===undefined||previous==='missing'))){disable();return;}
   node!.setAttribute('data-motion-running','true');mutation=new MutationObserver(check);mutation.observe(root!,{attributes:true,attributeFilter:['data-motion-effective','data-ui-motion-effective','data-tas-data-scope','data-appearance-bound']});reduced.addEventListener('change',check);node!.ownerDocument.addEventListener('visibilitychange',check);win!.addEventListener('beforeprint',disable);
   try{stop=latest.current(node!,()=>finish(),previous);if(finished)stop(reason);}catch{disable();}
  }
  // Closed/hidden panes never animate off-screen. A later view with unchanged
  // data does not replay; when disabled while visible, the final data is shown.
  const anchor=node instanceof SVGElement?node.ownerSVGElement??node:node.getAttribute('data-tas-data-motion')==='fill'?node.parentElement??node:node;
  function checkVisible(){if(!finished&&visibleNow(anchor,win!))begin();}
  function watch(){
   if(visibleNow(anchor,win!)){begin();return;}
   // Hidden tab panels can stay mounted. Attribute and size changes are
   // delivered before paint; scrolling is caught in the capture phase. A
   // late intersection is still admitted but remains static, never resetting
   // an already painted final value merely to run an animation.
   visibilityMutation=new MutationObserver(checkVisible);
   for(let p:Element|null=anchor;p;p=p.parentElement)if(p.hasAttribute('hidden')||p.hasAttribute('inert'))visibilityMutation.observe(p,{attributes:true,attributeFilter:['hidden','inert']});
   if(typeof ResizeObserver!=='undefined'){resize=new ResizeObserver(checkVisible);resize.observe(anchor);}
   node!.ownerDocument.addEventListener('scroll',checkVisible,true);win!.addEventListener('resize',checkVisible);
   if(typeof IntersectionObserver!=='undefined'){observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting&&e.intersectionRatio>0)&&!anchor.closest('[hidden],[inert]')&&win!.getComputedStyle(anchor).visibility==='visible')begin(false);},{threshold:0});observer.observe(anchor);}
  }

  // Initial route data can arrive in the same commit as appearance binding.
  // Don't consume its one admission while that transient owner is unbound.
  if(root.getAttribute('data-appearance-bound')==='false'){
   mutation=new MutationObserver(()=>{if(root.getAttribute('data-appearance-bound')!=='false'){mutation?.disconnect();scope=root.getAttribute('data-tas-data-scope');watch();}});
   mutation.observe(root,{attributes:true,attributeFilter:['data-appearance-bound','data-tas-data-scope']});
  }else watch();
  return ()=>finish('interrupted');
 },[key,revision,enabled]);
 return ref;
}
// Data animation is deliberately slower than interaction feedback; controls never wait.
const easing='cubic-bezier(.32,.08,.28,.96)',dataDuration=900;
function animate(node:Element,frames:Keyframe[],duration:number,done:()=>void,onInterrupt?:(progress:number)=>void):Stop{
 if(typeof node.animate!=='function'){done();return()=>{};}
 const animation=node.animate(frames,{duration,easing,fill:'backwards'});
 animation.onfinish=done;return why=>{if(why==='interrupted')onInterrupt?.(animation.effect?.getComputedTiming().progress??1);animation.onfinish=null;animation.cancel();};
}
export function DataLine({motionKey,dataRevision,...props}:SVGProps<SVGPolylineElement>&{motionKey?:string;dataRevision:string}){
 const ref=useDataMotion<SVGPolylineElement>(motionKey,dataRevision,true,(node,done,previous)=>previous===undefined
  ?animate(node,[{strokeDasharray:'1 1',strokeDashoffset:1},{strokeDasharray:'1 1',strokeDashoffset:0}],dataDuration,done)
  // Draw the changed, exact geometry; never invent intermediate points or
  // move hit targets under the pointer. Keep the start of the line visible.
  :animate(node,[{strokeDasharray:'1 1',strokeDashoffset:.55,opacity:.8},{strokeDasharray:'1 1',strokeDashoffset:0,opacity:1}],dataDuration,done));
 return <polyline {...props} ref={ref} pathLength={1} data-tas-data-motion="line"/>;
}
export function DataFill({motionKey,amount,axis='x',className,style,fullTrack=false}:{motionKey?:string;amount:number;axis?:'x'|'y';className?:string;style?:CSSProperties;fullTrack?:boolean}){
 const interrupted=useRef<{key:string|undefined;target:number;amount:number}|null>(null);
 const safeAmount=Number.isFinite(amount)?Math.min(100,Math.max(0,amount)):0;
 const transform=(n:number)=>`${axis==='x'?'scaleX':'scaleY'}(${n})`;
 const ref=useDataMotion<HTMLElement>(motionKey,safeAmount,fullTrack||safeAmount>0,(node,done,previous)=>{
  const last=interrupted.current;interrupted.current=null;
  const from=last?.key===motionKey&&last?.target===previous?last!.amount:typeof previous==='number'?previous:0;
  if(from===safeAmount){done();return()=>{};}
  const divisor=fullTrack?100:safeAmount;
  return animate(node,[{transform:transform(from/divisor)},{transform:transform(safeAmount/divisor)}],dataDuration,done,p=>{interrupted.current={key:motionKey,target:safeAmount,amount:from+(safeAmount-from)*p};});
 });
 return <i ref={ref} className={className} style={{...style,[axis==='x'?'width':'height']:(fullTrack?100:safeAmount)+'%',transform:fullTrack?transform(safeAmount/100):undefined,transformOrigin:axis==='x'?'left center':'center bottom'}} data-tas-data-motion="fill" data-full-track={fullTrack||undefined}/>;
}
export function DataStack({motionKey,revision,children,className}:{motionKey?:string;revision:string;children:React.ReactNode;className:string}){
 const ref=useDataMotion<HTMLDivElement>(motionKey,revision,true,(node,done,previous)=>previous===undefined
  ?animate(node,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],dataDuration,done)
  :animate(node,[{transform:'scaleX(.25)'},{transform:'scaleX(1)'}],dataDuration,done));
 return <div ref={ref} className={className} aria-hidden="true" style={{transformOrigin:'left center'}} data-tas-data-motion="stack">{children}</div>;
}
const integer=(n:number)=>String(Math.round(n));
// Paint one real, formatted numeric sample per animation frame. Keep the final
// accessible value in normal flow; no reel, per-digit trick, React rerender,
// intermediate API value or announcement. Interruptions continue from the last
// numeric sample, while an owner/scope change always discards it.
function countTo(node:HTMLElement,from:number,to:number,format:(n:number)=>string,done:()=>void,interrupted:(value:number)=>void):Stop{
 const win=node.ownerDocument.defaultView;if(!win){done();return()=>{};}
 let shown=from,frame=0,lastText=format(from);node.textContent=lastText;
 const start=win.performance.now(),targetLength=format(to).length,range=node.ownerDocument.createRange();range.selectNodeContents(node);
 // The final value owns layout. A larger prior value on a downward count is
 // gently fitted inside the same slot instead of clipping the left digits.
 const width=range.getBoundingClientRect().width,available=node.clientWidth;
 const fit=width>available&&available>0?Math.min(1,available/width):1;
 if(fit<1)node.style.fontSize=fit*100+'%';
 function tick(now:number){
  const t=Math.max(0,Math.min(1,(now-start)/dataDuration));
  shown=from+(to-from)*(t*(1.3-.3*t));
  const text=format(shown);
  if(text!==lastText){node.textContent=text;lastText=text;}
  if(fit<1&&text.length<=targetLength)node.style.fontSize='';
  if(t===1){done();return;}
  frame=win!.requestAnimationFrame(tick);
 }
 frame=win.requestAnimationFrame(tick);
 return why=>{if(why==='interrupted')interrupted(shown);win.cancelAnimationFrame(frame);node.textContent='';node.style.fontSize='';};
}
export function DataNumber({value,motionKey,format,missing='—'}:{value:number|null;motionKey?:string;format?:(n:number)=>string;missing?:string}){
 const display=format??(value!==null&&!Number.isInteger(value)?(n:number)=>String(Math.round(n*100)/100):integer);
 const text=value===null?missing:format?format(value):String(value),visual=useRef<HTMLSpanElement>(null);
 const last=useRef<{key:string|undefined;target:number;shown:number}|null>(null);
 const ref=useDataMotion<HTMLSpanElement>(motionKey,value??'missing',value!==null&&Number.isFinite(value),(node,done,previous)=>{
   if(value===null||!visual.current){done();return()=>{};}
   const from=typeof previous==='number'?previous:0,old=last.current;last.current=null;
   if(value===from){done();return()=>{};}
   const initial=old?.key===motionKey&&old?.target===previous?old!.shown:from;
   return countTo(visual.current,initial,value,display,done,shown=>{last.current={key:motionKey,target:value,shown};});
 });
 return <span ref={ref} className="tas-data-number" data-tas-data-motion="count"><span className="tas-data-number-final">{text}</span><span ref={visual} className="tas-data-number-visual" aria-hidden="true"/></span>;
}
export function DataProgress({motionKey,value,max,label,className,style}:{motionKey:string;value:number;max:number;label:string;className?:string;style?:CSSProperties}){
 const limit=Number.isFinite(max)&&max>0?max:1,amount=Number.isFinite(value)?Math.min(limit,Math.max(0,value)):0;
 return <span className={'tas-data-progress'+(className?' '+className:'')} style={style}><progress value={amount} max={limit} aria-label={label}/><span className="tas-data-progress-track" aria-hidden="true"><DataFill motionKey={motionKey} amount={100*amount/limit} fullTrack/></span></span>;
}
