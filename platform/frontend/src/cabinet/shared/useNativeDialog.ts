import {useLayoutEffect,useRef,type RefObject} from 'react';
import {finishFormDrawerEntrance,visualMotionAllowed} from './visual-motion';

const backdropExits=new WeakMap<Element,()=>void>();
type DrawerExit={width:number;height:number;top:number;right:number};
/** Native close restores focus and guard ownership immediately. Only an inert
 * themed surface can animate out; never clone or retain form/account/answer data. */
function fadeBackdrop(frame:Element,opener:HTMLElement,shell:Element|null,route:string|null,drawer?:DrawerExit){
 const doc=frame.ownerDocument,win=doc.defaultView!;
 const sameRoute=()=>!shell||(shell.isConnected&&shell.getAttribute('data-cabinet-route')===route);
 if(!frame.isConnected||!sameRoute()||!opener.isConnected||doc.activeElement!==opener||
    doc.querySelector('dialog[open]')||!visualMotionAllowed(frame))return;
 backdropExits.get(frame)?.();
 const layer=doc.createElement('div');layer.className='tas-dialog-backdrop-exit';
 layer.inert=true;layer.setAttribute('aria-hidden','true');frame.append(layer);
 let panel:HTMLDivElement|undefined;
 if(drawer){
  panel=doc.createElement('div');panel.className='tas-form-drawer-exit';
  panel.inert=true;panel.setAttribute('aria-hidden','true');
  Object.assign(panel.style,{width:drawer.width+'px',height:drawer.height+'px',top:drawer.top+'px'});
  panel.style.setProperty('--tas-form-exit-right',drawer.right+'px');
  panel.style.setProperty('--tas-form-exit-end',-drawer.width+'px');
  frame.append(panel);
 }
 const media=win.matchMedia('(prefers-reduced-motion: reduce)');
 const check=()=>{if(!sameRoute()||!visualMotionAllowed(frame)||doc.querySelector('dialog[open]'))cleanup();};
 const observer=new MutationObserver(check);
 const timer=win.setTimeout(()=>cleanup(),drawer?240:90);
 function cleanup(){
   win.clearTimeout(timer);observer.disconnect();media.removeEventListener('change',check);
   doc.removeEventListener('pointerdown',cleanup,true);doc.removeEventListener('keydown',cleanup,true);
   win.removeEventListener('resize',cleanup);layer.remove();panel?.remove();
   if(backdropExits.get(frame)===cleanup)backdropExits.delete(frame);
 }
 backdropExits.set(frame,cleanup);
 observer.observe(frame,{attributes:true,attributeFilter:['data-ui-motion-effective','data-motion-effective']});
 if(shell)observer.observe(shell,{attributes:true,attributeFilter:['data-cabinet-route']});
 media.addEventListener('change',check);
 doc.addEventListener('pointerdown',cleanup,true);doc.addEventListener('keydown',cleanup,true);
 win.addEventListener('resize',cleanup);
}

/** A conditionally mounted native modal owns its lifecycle and returns focus to
 * the initiating control. Layout cleanup happens before its DOM is removed.
 * Route-specific cancellation, submit and dirty guards remain in the caller. */
export function useNativeDialog(ref:RefObject<HTMLDialogElement>) {
  const openerRef=useRef(typeof document==='undefined'?null:document.activeElement);
  useLayoutEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const opener=openerRef.current,frame=dialog.closest('[data-tas-appearance]'),
      shell=dialog.closest('[data-tas-react-shell]')??frame?.querySelector('[data-tas-react-shell]')??null,
      route=shell?.getAttribute('data-cabinet-route')??null;
    const drawer=dialog.hasAttribute('data-tas-form-drawer');
    if(drawer&&frame?.getAttribute("data-tas-motion-input")==="pointer")dialog.dataset.tasDrawerMotion="slide";
    if(frame)backdropExits.get(frame)?.();
    if(!dialog.open)dialog.showModal();
    if(drawer)dialog.style.setProperty('--tas-form-drawer-travel',dialog.offsetWidth+'px');
    const settle=()=>finishFormDrawerEntrance(dialog);
    if(drawer)dialog.ownerDocument.addEventListener('keydown',settle,true);
    return ()=>{
      if(drawer)dialog.ownerDocument.removeEventListener('keydown',settle,true);
      let exit:DrawerExit|undefined;
      if(drawer&&frame?.getAttribute("data-tas-motion-input")==="pointer"&&dialog.open&&visualMotionAllowed(dialog)){
       const r=dialog.getBoundingClientRect();
       exit={width:r.width,height:r.height,top:r.top,right:dialog.ownerDocument.defaultView!.innerWidth-r.right};
      }
      if(dialog.open)dialog.close();
      if(opener instanceof HTMLElement&&opener.isConnected&&!opener.closest('[inert]')){
        opener.focus({preventScroll:true});
        // Wait only to check the committed DOM. Focus and close already happened.
        if(frame)queueMicrotask(()=>fadeBackdrop(frame,opener,shell,route,exit));
      }
    };
  },[ref]);
}
