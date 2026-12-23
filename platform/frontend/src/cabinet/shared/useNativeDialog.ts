import {useLayoutEffect,useRef,type RefObject} from 'react';
import {visualMotionAllowed} from './visual-motion';

const backdropExits=new WeakMap<Element,()=>void>();
/** A transient dialog must unmount with its guard owner. Fade only its plain
 * backdrop, never clone a form/account/answer or retain business components. */
function fadeBackdrop(frame:Element,opener:HTMLElement){
 const doc=frame.ownerDocument,win=doc.defaultView!;
 if(!frame.isConnected||!opener.isConnected||doc.activeElement!==opener||
    doc.querySelector('dialog[open]')||!visualMotionAllowed(frame))return;
 backdropExits.get(frame)?.();
 const layer=doc.createElement('div');layer.className='tas-dialog-backdrop-exit';
 layer.inert=true;layer.setAttribute('aria-hidden','true');frame.append(layer);
 const media=win.matchMedia('(prefers-reduced-motion: reduce)');
 const check=()=>{if(!visualMotionAllowed(frame)||doc.querySelector('dialog[open]'))cleanup();};
 const observer=new MutationObserver(check);
 const timer=win.setTimeout(()=>cleanup(),90);
 function cleanup(){
   win.clearTimeout(timer);observer.disconnect();media.removeEventListener('change',check);
   doc.removeEventListener('pointerdown',cleanup,true);doc.removeEventListener('keydown',cleanup,true);
   layer.remove();if(backdropExits.get(frame)===cleanup)backdropExits.delete(frame);
 }
 backdropExits.set(frame,cleanup);
 observer.observe(frame,{attributes:true,attributeFilter:['data-ui-motion-effective','data-motion-effective']});
 media.addEventListener('change',check);
 doc.addEventListener('pointerdown',cleanup,true);doc.addEventListener('keydown',cleanup,true);
}

/** A conditionally mounted native modal owns its lifecycle and returns focus to
 * the initiating control. Layout cleanup happens before its DOM is removed.
 * Route-specific cancellation, submit and dirty guards remain in the caller. */
export function useNativeDialog(ref:RefObject<HTMLDialogElement>) {
  const openerRef=useRef(typeof document==='undefined'?null:document.activeElement);
  useLayoutEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const opener=openerRef.current,frame=dialog.closest('[data-tas-appearance]');
    if(frame)backdropExits.get(frame)?.();
    if(!dialog.open)dialog.showModal();
    return ()=>{
      if(dialog.open)dialog.close();
      if(opener instanceof HTMLElement&&opener.isConnected&&!opener.closest('[inert]')){
        opener.focus({preventScroll:true});
        // Wait only to check the committed DOM. Focus and close already happened.
        if(frame)queueMicrotask(()=>fadeBackdrop(frame,opener));
      }
    };
  },[ref]);
}
