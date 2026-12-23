import './action-icon.css';

// Labels already name the buttons for AT. The single visual tooltip supplements
// native title for keyboard and mouse, never overlays the touch workflow.
export function installActionTooltips(doc:Document) {
 const win=doc.defaultView!;
 const selector='button.tas-action-icon[title],button.tas-cab-icon-button[aria-label],button[data-call-control][title],button.tas-react-lesson-collapse[title]';
 let target:HTMLButtonElement|null=null, timer=0, hideTimer=0, tip:HTMLDivElement|null=null;
 const cancel=()=>{win.clearTimeout(timer);win.clearTimeout(hideTimer);};
 const hide=()=>{cancel();tip?.remove();tip=null;target=null;};
 const pick=(event:Event)=>(event.target instanceof Element?event.target.closest<HTMLButtonElement>(selector):null);
 const position=()=>{
  if(!target||!tip||!target.isConnected||!target.getClientRects().length){hide();return;}
  const r=target.getBoundingClientRect(),t=tip.getBoundingClientRect(),pad=8;
  if(r.bottom<0||r.top>win.innerHeight||r.right<0||r.left>win.innerWidth){hide();return;}
  const x=Math.max(pad,Math.min(win.innerWidth-t.width-pad,r.left+(r.width-t.width)/2));
  const below=r.bottom+6, y=below+t.height<=win.innerHeight-pad?below:Math.max(pad,r.top-t.height-6);
  tip.style.left=x+'px';tip.style.top=y+'px';
 };
 const show=(node:HTMLButtonElement, delay=0)=>{
  if(node.disabled||node===target&&tip)return;
  hide();target=node;
  timer=win.setTimeout(()=>{
   if(target!==node||!node.isConnected)return;
   const label=node.getAttribute('title')||node.getAttribute('aria-label');if(!label){hide();return;}
   tip=doc.createElement('div');tip.className='tas-action-tooltip';tip.setAttribute('aria-hidden','true');tip.textContent=label;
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
 const down=()=>hide();
 const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&tip){hide();event.preventDefault();event.stopPropagation();}};
 doc.addEventListener('pointerover',hover);doc.addEventListener('pointerout',leave);doc.addEventListener('focusin',focus);doc.addEventListener('focusout',blur);doc.addEventListener('pointerdown',down,true);doc.addEventListener('keydown',escape,true);doc.addEventListener('click',down,true);
 win.addEventListener('resize',position);doc.addEventListener('scroll',position,true);
 return ()=>{hide();doc.removeEventListener('pointerover',hover);doc.removeEventListener('pointerout',leave);doc.removeEventListener('focusin',focus);doc.removeEventListener('focusout',blur);doc.removeEventListener('pointerdown',down,true);doc.removeEventListener('keydown',escape,true);doc.removeEventListener('click',down,true);win.removeEventListener('resize',position);doc.removeEventListener('scroll',position,true);};
}
