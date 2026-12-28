import {IconButton} from '../../shared/Button';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {FormHeading} from '../../shared/FormPresentation';
import type {IconName} from '../../shared/Icon';
import {useId,useRef} from 'react';
import type {ReactNode} from 'react';

export function Sheet({title,children,onClose,busy=false,icon='classes',drawer=true}:{title:string;children:ReactNode;onClose:()=>void;busy?:boolean;icon?:IconName;drawer?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null), id=useId();
  useNativeDialog(ref);
  return <dialog ref={ref} data-tas-form-drawer={drawer?"":undefined} className="tas-class-sheet tcd-sheet tcJ tcd-root tcR" aria-labelledby={id} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <div className="tas-classes-sheet-heading"><FormHeading icon={icon} title={title} id={id}/><IconButton icon="close" label="Закрыть" className="tas-classes-close" type="button" onClick={onClose} disabled={busy}/></div>
    {children}
  </dialog>;
}
