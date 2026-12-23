import {IconButton} from '../../shared/Button';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {ActionIcon} from "../../action-icon";
import {useEffect,useId,useRef} from 'react';
import type {ReactNode} from 'react';

export function Sheet({title,children,onClose,busy=false}:{title:string;children:ReactNode;onClose:()=>void;busy?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null), id=useId();
  useNativeDialog(ref);
  return <dialog ref={ref} className="tas-class-sheet" aria-labelledby={id} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <div className="tas-classes-sheet-heading"><h2 id={id}>{title}</h2><IconButton icon="close" label="Закрыть" className="tas-classes-close" type="button" onClick={onClose} disabled={busy}/></div>
    {children}
  </dialog>;
}
