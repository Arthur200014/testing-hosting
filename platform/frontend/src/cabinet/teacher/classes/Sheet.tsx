import {ActionIcon} from "../../action-icon";
import {useEffect,useId,useRef} from 'react';
import type {ReactNode} from 'react';

export function Sheet({title,children,onClose,busy=false}:{title:string;children:ReactNode;onClose:()=>void;busy?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null), id=useId();
  useEffect(()=>{
    const dialog=ref.current, returnTo=document.activeElement;
    if(!dialog)return;
    if(!dialog.open)dialog.showModal();
    return ()=>{
      if(dialog.open)dialog.close();
      if(returnTo instanceof HTMLElement && returnTo.isConnected)returnTo.focus();
    };
  },[]);
  return <dialog ref={ref} className="tas-class-sheet" aria-labelledby={id} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <div className="tas-classes-sheet-heading"><h2 id={id}>{title}</h2><button type="button" className="tas-action-icon tas-classes-close" aria-label="Закрыть" onClick={onClose} disabled={busy} title="Закрыть"><ActionIcon name="close"/></button></div>
    {children}
  </dialog>;
}
