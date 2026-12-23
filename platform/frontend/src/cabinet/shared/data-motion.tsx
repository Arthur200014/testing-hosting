import {useLayoutEffect,useRef,type SVGProps,type CSSProperties} from 'react';
// One admission per semantic data view and appearance owner, even if a refetch
// unmounts/recreates the output. The key must describe the view, not the response,
// time of polling, or theme. A bounded registry prevents unbounded session memory.
const played=new WeakMap<Element,Set<string>>();
const mark=(root:Element,key:string)=>{let set=played.get(root);if(!set){set=new Set();played.set(root,set);}if(set.has(key))return false;if(set.size>=2048)return false;set.add(key);return true;};
type Start=(node:Element,done:()=>void)=>()=>void;
function useDataMotion<T extends Element>(key:string|undefined,revision:string|number,enabled:boolean,start:Start){
 const ref=useRef<T>(null),latest=useRef(start);latest.current=start;
 useLayoutEffect(()=>{
  const node=ref.current,root=node?.closest('[data-tas-appearance]');
  if(!node||!root||!key)return;
  if(!enabled){mark(root,key);return;}
  const win=node.ownerDocument.defaultView;if(!win)return;
  const reduced=win.matchMedia('(prefers-reduced-motion: reduce)');
  const allowed=()=>(root.getAttribute('data-ui-motion-effective')??root.getAttribute('data-motion-effective'))==='on'&&!reduced.matches&&!node.ownerDocument.hidden;
  let observer:IntersectionObserver|undefined,mutation:MutationObserver|undefined,stop:undefined|(()=>void),finished=false;
  function detach(){observer?.disconnect();mutation?.disconnect();reduced.removeEventListener('change',check);node!.ownerDocument.removeEventListener('visibilitychange',check);win!.removeEventListener('beforeprint',finish);}
  function finish(){if(finished)return;finished=true;stop?.();detach();node!.removeAttribute('data-motion-running');}
  function check(){if(!allowed())finish();}
  function begin(){observer?.disconnect();if(finished||!mark(root!,key!)){finish();return;}if(!enabled||!allowed()){finish();return;}
   node!.setAttribute('data-motion-running','true');mutation=new MutationObserver(check);mutation.observe(root!,{attributes:true,attributeFilter:['data-motion-effective','data-ui-motion-effective']});reduced.addEventListener('change',check);node!.ownerDocument.addEventListener('visibilitychange',check);win!.addEventListener('beforeprint',finish);
   try{stop=latest.current(node!,finish);if(finished)stop();}catch{finish();}
  }
  // Only animate on initial visible data. Closed details and hidden routes
  // never start expensive animation while the user is elsewhere.
  const anchor=node instanceof SVGElement?node.ownerSVGElement??node:node;
  const rect=anchor.getBoundingClientRect();const visible=rect.width>0&&rect.height>0&&rect.bottom>0&&rect.right>0&&rect.top<win.innerHeight&&rect.left<win.innerWidth;
  if(visible)begin();else if(typeof IntersectionObserver!=='undefined'){observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting&&e.intersectionRect.width>0&&e.intersectionRect.height>0))begin();});observer.observe(anchor);}else finish();
  return finish;
 },[key,revision,enabled]);
 return ref;
}
function animate(node:Element,frames:Keyframe[],duration:number,done:()=>void){
 if(typeof node.animate!=='function'){done();return()=>{};}
 const animation=node.animate(frames,{duration,easing:'cubic-bezier(.2,.7,.25,1)'});
 animation.onfinish=done;return()=>{animation.onfinish=null;animation.cancel();};
}
export function DataLine({motionKey,dataRevision,...props}:SVGProps<SVGPolylineElement>&{motionKey?:string;dataRevision:string}){
 const ref=useDataMotion<SVGPolylineElement>(motionKey,dataRevision,true,(node,done)=>animate(node,[{strokeDasharray:'1 1',strokeDashoffset:1},{strokeDasharray:'1 1',strokeDashoffset:0}],440,done));
 return <polyline {...props} ref={ref} pathLength={1} data-tas-data-motion="line"/>;
}
export function DataFill({motionKey,amount,axis='x',className,style}:{motionKey?:string;amount:number;axis?:'x'|'y';className?:string;style?:CSSProperties}){
 const ref=useDataMotion<HTMLElement>(motionKey,amount,amount>0,(node,done)=>animate(node,axis==='x'?[{transform:'scaleX(0)'},{transform:'scaleX(1)'}]:[{transform:'scaleY(0)'},{transform:'scaleY(1)'}],340,done));
 return <i ref={ref} className={className} style={{...style,[axis==='x'?'width':'height']:amount+'%',transformOrigin:axis==='x'?'left center':'center bottom'}} data-tas-data-motion="fill"/>;
}
export function DataStack({motionKey,revision,children,className}:{motionKey?:string;revision:string;children:React.ReactNode;className:string}){
 const ref=useDataMotion<HTMLDivElement>(motionKey,revision,true,(node,done)=>animate(node,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],360,done));
 return <div ref={ref} className={className} aria-hidden="true" style={{transformOrigin:'left center'}} data-tas-data-motion="stack">{children}</div>;
}
const integer=(n:number)=>String(Math.round(n));
// The real number stays in the accessible DOM and controls layout. Only the
// aria-hidden overlay changes frame by frame. Printing exposes the exact value.
export function DataNumber({value,motionKey,format,missing='—'}:{value:number|null;motionKey?:string;format?:(n:number)=>string;missing?:string}){
 const display=format??(value!==null&&!Number.isInteger(value)?(n:number)=>String(Math.round(n*100)/100):integer);
 const text=value===null?missing:format?format(value):String(value),visual=useRef<HTMLSpanElement>(null);
 const ref=useDataMotion<HTMLSpanElement>(value===null?undefined:motionKey,value??'missing',value!==null&&Number.isFinite(value)&&value>0,(node,done)=>{
   const overlay=visual.current;if(!overlay||value===null){done();return()=>{};}
   const win=node.ownerDocument.defaultView!;let raf=0;const start=win.performance.now(),duration=360;
   const frame=(now:number)=>{const t=Math.min(1,(now-start)/duration);overlay.textContent=display(value*(1-Math.pow(1-t,3)));if(t<1)raf=win.requestAnimationFrame(frame);else done();};
   overlay.textContent=display(0);raf=win.requestAnimationFrame(frame);
   return()=>{win.cancelAnimationFrame(raf);overlay.textContent='';};
 });
 return <span ref={ref} className="tas-data-number" data-tas-data-motion="count"><span className="tas-data-number-final">{text}</span><span ref={visual} className="tas-data-number-visual" aria-hidden="true"/></span>;
}
export function DataProgress({motionKey,value,max,label}:{motionKey:string;value:number;max:number;label:string}){
 return <span className="tas-data-progress"><progress value={value} max={max} aria-label={label}/><span className="tas-data-progress-track" aria-hidden="true"><DataFill motionKey={motionKey} amount={max>0?100*value/max:0}/></span></span>;
}
