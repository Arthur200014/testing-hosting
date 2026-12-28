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
function useDataMotion<T extends Element>(key:string|undefined,revision:Revision,enabled:boolean,start:Start){
 const ref=useRef<T>(null),latest=useRef(start);latest.current=start;
 useLayoutEffect(()=>{
  const node=ref.current,root=node?.closest('[data-tas-appearance]');
  if(!node||!root||!key)return;
  if(!enabled){admit(root,key,revision);return;}
  const win=node.ownerDocument.defaultView;if(!win)return;
  const reduced=win.matchMedia('(prefers-reduced-motion: reduce)');let scope=root.getAttribute('data-tas-data-scope');
  const allowed=()=>root.getAttribute('data-appearance-bound')!=='false'&&root.getAttribute('data-tas-data-scope')===scope&&(root.getAttribute('data-ui-motion-effective')??root.getAttribute('data-motion-effective'))==='on'&&!reduced.matches&&!node.ownerDocument.hidden;
  let observer:IntersectionObserver|undefined,mutation:MutationObserver|undefined,stop:Stop|undefined,finished=false,reason:EndReason='settled';
  function detach(){observer?.disconnect();mutation?.disconnect();reduced.removeEventListener('change',check);node!.ownerDocument.removeEventListener('visibilitychange',check);win!.removeEventListener('beforeprint',disable);}
  function finish(why:EndReason='settled'){if(finished)return;finished=true;reason=why;stop?.(why);detach();node!.removeAttribute('data-motion-running');}
  function disable(){finish('disabled');}
  function check(){if(!allowed())disable();}
  function begin(){
   observer?.disconnect();if(finished)return;
   if(root!.getAttribute('data-tas-data-scope')!==scope){disable();return;}
   const {changed,previous}=admit(root!,key!,revision);
   if(!changed||!allowed()||(revision===0&&(previous===undefined||previous==='missing'))){disable();return;}
   node!.setAttribute('data-motion-running','true');mutation=new MutationObserver(check);mutation.observe(root!,{attributes:true,attributeFilter:['data-motion-effective','data-ui-motion-effective','data-tas-data-scope','data-appearance-bound']});reduced.addEventListener('change',check);node!.ownerDocument.addEventListener('visibilitychange',check);win!.addEventListener('beforeprint',disable);
   try{stop=latest.current(node!,()=>finish(),previous);if(finished)stop(reason);}catch{disable();}
  }
  // Closed/hidden panes never animate off-screen. A later view with unchanged
  // data does not replay; when disabled while visible, the final data is shown.
  const anchor=node instanceof SVGElement?node.ownerSVGElement??node:node.getAttribute('data-tas-data-motion')==='fill'?node.parentElement??node:node;
  function watch(){
   // IntersectionObserver accounts for every internal scrolling/clipping
   // ancestor, not just the viewport rectangle. Don't spend the first reveal
   // on a bar hidden below a fixed panel or inside a closed drawer.
   if(typeof IntersectionObserver!=='undefined'){observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting&&e.intersectionRatio>=.35))begin();},{threshold:[0,.35]});observer.observe(anchor);}
   else{const rect=anchor.getBoundingClientRect();if(rect.width>0&&rect.height>0&&rect.bottom>0&&rect.right>0&&rect.top<win!.innerHeight&&rect.left<win!.innerWidth)begin();else disable();}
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
const easing='cubic-bezier(.22,1,.36,1)';
function animate(node:Element,frames:Keyframe[],duration:number,done:()=>void,onInterrupt?:(progress:number)=>void):Stop{
 if(typeof node.animate!=='function'){done();return()=>{};}
 const animation=node.animate(frames,{duration,easing});
 animation.onfinish=done;return why=>{if(why==='interrupted')onInterrupt?.(animation.effect?.getComputedTiming().progress??1);animation.onfinish=null;animation.cancel();};
}
export function DataLine({motionKey,dataRevision,...props}:SVGProps<SVGPolylineElement>&{motionKey?:string;dataRevision:string}){
 const ref=useDataMotion<SVGPolylineElement>(motionKey,dataRevision,true,(node,done,previous)=>previous===undefined
  ?animate(node,[{strokeDasharray:'1 1',strokeDashoffset:1},{strokeDasharray:'1 1',strokeDashoffset:0}],460,done)
  // Draw the changed, exact geometry; never invent intermediate points or
  // move hit targets under the pointer. Keep the start of the line visible.
  :animate(node,[{strokeDasharray:'1 1',strokeDashoffset:.55,opacity:.8},{strokeDasharray:'1 1',strokeDashoffset:0,opacity:1}],360,done));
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
  return animate(node,[{transform:transform(from/divisor)},{transform:transform(safeAmount/divisor)}],280,done,p=>{interrupted.current={key:motionKey,target:safeAmount,amount:from+(safeAmount-from)*p};});
 });
 return <i ref={ref} className={className} style={{...style,[axis==='x'?'width':'height']:(fullTrack?100:safeAmount)+'%',transform:fullTrack?transform(safeAmount/100):undefined,transformOrigin:axis==='x'?'left center':'center bottom'}} data-tas-data-motion="fill" data-full-track={fullTrack||undefined}/>;
}
export function DataStack({motionKey,revision,children,className}:{motionKey?:string;revision:string;children:React.ReactNode;className:string}){
 const ref=useDataMotion<HTMLDivElement>(motionKey,revision,true,(node,done,previous)=>previous===undefined
  ?animate(node,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],300,done)
  :animate(node,[{opacity:.75},{opacity:1}],180,done));
 return <div ref={ref} className={className} aria-hidden="true" style={{transformOrigin:'left center'}} data-tas-data-motion="stack">{children}</div>;
}
const integer=(n:number)=>String(Math.round(n));
// A small odometer-style reel uses native WAAPI rather than a second engine.
// The formatted final number controls layout and remains accessible throughout.
// The aria-hidden reels roll digits independently; on a new value capture the
// nearest visible digit so a rapid A→B→A need not replay the previous target.
const asciiDigit=(c:string)=>c>='0'&&c<='9';
function rollDigits(node:HTMLElement,from:string,to:string,up:boolean,done:()=>void,interrupted:(text:string)=>void):Stop{
 const doc=node.ownerDocument,chars=Array.from(to),old=Array.from(from).filter(asciiDigit);
 const count=chars.filter(asciiDigit).length,startDigits=Array.from({length:count},(_,i)=>old[old.length-count+i]??'0');
 const reels:{index:number;digits:string[];animation:Animation;up:boolean}[]=[];
 let digitIndex=0;node.replaceChildren();
 chars.forEach((c,index)=>{
  if(!asciiDigit(c)){node.append(c);return;}
  const prev=startDigits[digitIndex++]!,distance=up?(Number(c)-Number(prev)+10)%10:(Number(prev)-Number(c)+10)%10;
  if(!distance){node.append(c);return;}
  const digits=Array.from({length:distance+1},(_,i)=>String((Number(prev)+(up?i:-i)+10)%10));
  if(!up)digits.reverse();
  const reel=doc.createElement('span'),strip=doc.createElement('span');reel.className='tas-data-reel';strip.className='tas-data-reel-strip';
  for(const digit of digits){const glyph=doc.createElement('span');glyph.textContent=digit;strip.append(glyph);}
  reel.append(strip);node.append(reel);
  if(typeof strip.animate==='function'){
   const offset=`translateY(${-100*distance/(distance+1)}%)`,zero='translateY(0)';
   reels.push({index,digits,up,animation:strip.animate([{transform:up?zero:offset},{transform:up?offset:zero}],{duration:chars.length>1?400:320,easing,fill:'both'})});
  }else{reel.textContent=c;}
 });
 if(!reels.length){done();return()=>{node.replaceChildren();};}
 reels[0].animation.onfinish=done;
 return why=>{
  if(why==='interrupted'){
   for(const {index,digits,animation,up} of reels){const p=animation.effect?.getComputedTiming().progress??1;chars[index]=digits[Math.min(digits.length-1,Math.max(0,Math.round((up?p:1-p)*(digits.length-1))))]!;}
   interrupted(chars.join(''));
  }
  for(const {animation} of reels){animation.onfinish=null;animation.cancel();}
  node.replaceChildren();
 };
}
export function DataNumber({value,motionKey,format,missing='—'}:{value:number|null;motionKey?:string;format?:(n:number)=>string;missing?:string}){
 const display=format??(value!==null&&!Number.isInteger(value)?(n:number)=>String(Math.round(n*100)/100):integer);
 const text=value===null?missing:format?format(value):String(value),visual=useRef<HTMLSpanElement>(null);
 const last=useRef<{key:string|undefined;target:number;text:string}|null>(null);
 const ref=useDataMotion<HTMLSpanElement>(motionKey,value??'missing',value!==null&&Number.isFinite(value),(node,done,previous)=>{
   if(value===null||!visual.current){done();return()=>{};}
   const from=typeof previous==='number'?previous:0,old=last.current;last.current=null;
   if(value===from){done();return()=>{};}
   const initial=old?.key===motionKey&&old?.target===previous?old!.text:display(from);
   return rollDigits(visual.current,initial,text,value>=from,done,shown=>{last.current={key:motionKey,target:value,text:shown};});
 });
 return <span ref={ref} className="tas-data-number" data-tas-data-motion="count"><span className="tas-data-number-final">{text}</span><span ref={visual} className="tas-data-number-visual" aria-hidden="true"/></span>;
}
export function DataProgress({motionKey,value,max,label,className,style}:{motionKey:string;value:number;max:number;label:string;className?:string;style?:CSSProperties}){
 const limit=Number.isFinite(max)&&max>0?max:1,amount=Number.isFinite(value)?Math.min(limit,Math.max(0,value)):0;
 return <span className={'tas-data-progress'+(className?' '+className:'')} style={style}><progress value={amount} max={limit} aria-label={label}/><span className="tas-data-progress-track" aria-hidden="true"><DataFill motionKey={motionKey} amount={100*amount/limit} fullTrack/></span></span>;
}
