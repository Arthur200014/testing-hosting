import {useLayoutEffect,useRef,type RefObject} from 'react';

/** A conditionally mounted native modal owns its lifecycle and returns focus to
 * the initiating control. Layout cleanup happens before its DOM is removed.
 * Route-specific cancellation, submit and dirty guards remain in the caller. */
export function useNativeDialog(ref:RefObject<HTMLDialogElement>) {
  const openerRef=useRef(typeof document==='undefined'?null:document.activeElement);
  useLayoutEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const opener=openerRef.current;
    if(!dialog.open)dialog.showModal();
    return ()=>{
      if(dialog.open)dialog.close();
      if(opener instanceof HTMLElement&&opener.isConnected&&!opener.closest('[inert]'))opener.focus({preventScroll:true});
    };
  },[ref]);
}
