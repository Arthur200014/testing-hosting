import './action-icon.css';
import {visualMotionAllowed} from './shared/visual-motion';

// Labels already name the buttons for AT. The single visual tooltip supplements
// native title for keyboard and mouse, never overlays the touch workflow.
export function installActionTooltips(doc:Document) {
 const win=doc.defaultView!;
 const selector='button.tas-action-icon[title],button.tas-cab-icon-button[aria-label],button[data-call-control][title],button.tas-react-lesson-collapse[title], [data-rail-collapsed=true] :is([data-cabinet-nav][title],.tas-appearance-control[title])';
 let target:HTMLElement|null=null, timer=0, hideTimer=0, tip:HTMLDivElement|null=null;
 let fading:HTMLDivElement|null=null,exitTimer=0,exitObserver:MutationObserver|null=null;
 const motion=win.matchMedia('(prefers-reduced-motion: reduce)');
 const cancel=()=>{win.clearTimeout(timer);win.clearTimeout(hideTimer);};
 const discardFade=()=>{win.clearTimeout(exitTimer);exitObserver?.disconnect();exitObserver=null;fading?.remove();fading=null;};
 const checkFade=()=>{if(fading&&!visualMotionAllowed(fading))discardFade();};
 const hide=(immediate=false)=>{
  cancel();const previous=tip;tip=null;target=null;
  if(immediate)discardFade();
  if(!previous)return;
  discardFade();
  if(immediate||!previous.isConnected||!visualMotionAllowed(previous)){previous.remove();return;}
  // No tooltip action remains live after dismiss; only paint its short exit.
  previous.dataset.visualState='closing';previous.inert=true;previous.style.pointerEvents='none';fading=previous;
  exitTimer=win.setTimeout(discardFade,90);
  const scope=previous.closest('[data-tas-appearance]');
  if(scope){exitObserver=new MutationObserver(checkFade);exitObserver.observe(scope,{attributes:true,attributeFilter:['data-ui-motion-effective','data-motion-effective']});}
 };
 const pick=(event:Event)=>(event.target instanceof Element?event.target.closest<HTMLElement>(selector):null);
 const position=()=>{
  if(!target||!tip||!target.isConnected||!target.getClientRects().length){hide(true);return;}
  const r=target.getBoundingClientRect(),t=tip.getBoundingClientRect(),pad=8;
  if(r.bottom<0||r.top>win.innerHeight||r.right<0||r.left>win.innerWidth){hide(true);return;}
  const x=Math.max(pad,Math.min(win.innerWidth-t.width-pad,r.left+(r.width-t.width)/2));
  const below=r.bottom+6, y=below+t.height<=win.innerHeight-pad?below:Math.max(pad,r.top-t.height-6);
  tip.style.left=x+'px';tip.style.top=y+'px';
 };
 const show=(node:HTMLElement, delay=0)=>{
  if(node.matches(':disabled')||node===target&&tip)return;
  hide(true);target=node;
  timer=win.setTimeout(()=>{
   if(target!==node||!node.isConnected)return;
   const label=node.getAttribute('title')||node.getAttribute('aria-label');if(!label){hide();return;}
   tip=doc.createElement('div');tip.className='tas-action-tooltip';tip.dataset.visualState='open';tip.setAttribute('aria-hidden','true');tip.textContent=label;
   (node.closest('dialog[open]')||node.closest('[data-tas-appearance]')||doc.body).append(tip);
   tip.addEventListener('pointerenter',()=>win.clearTimeout(hideTimer));
   tip.addEventListener('pointerleave',()=>{if(!node.matches(':focus-visible'))hide();});
   position();
  },delay);
 };
 const hover=(event:PointerEvent)=>{if(event.pointerType==='touch')return;const node=pick(event);if(node)show(node,350);};
 const leave=(event:PointerEvent)=>{
  if(!target||pick(event)!==target||target.contains(event.relatedTarget as Node)||target.matches(':focus-visible'))return;
  win.clearTimeout(timer);hideTimer=win.setTimeout(hide,180);
 };
 const focus=(event:FocusEvent)=>{const node=pick(event);if(node?.matches(':focus-visible'))show(node,120);else hide();};
 const blur=(event:FocusEvent)=>{if(pick(event)===target)hide();};
 const down=()=>hide(true);
 const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&tip){hide();event.preventDefault();event.stopPropagation();}};
 doc.addEventListener('pointerover',hover);doc.addEventListener('pointerout',leave);doc.addEventListener('focusin',focus);doc.addEventListener('focusout',blur);doc.addEventListener('pointerdown',down,true);doc.addEventListener('keydown',escape,true);doc.addEventListener('click',down,true);
 motion.addEventListener('change',checkFade);win.addEventListener('resize',position);doc.addEventListener('scroll',position,true);
 return ()=>{hide(true);motion.removeEventListener('change',checkFade);doc.removeEventListener('pointerover',hover);doc.removeEventListener('pointerout',leave);doc.removeEventListener('focusin',focus);doc.removeEventListener('focusout',blur);doc.removeEventListener('pointerdown',down,true);doc.removeEventListener('keydown',escape,true);doc.removeEventListener('click',down,true);win.removeEventListener('resize',position);doc.removeEventListener('scroll',position,true);};
}
