import type {ButtonHTMLAttributes} from 'react';
import {Icon} from './Icon';

type Props=Omit<ButtonHTMLAttributes<HTMLButtonElement>,'type'|'onClick'|'children'|'aria-label'> & {
 label:string;
 onBack:()=>void;
 iconOnly?:boolean;
};

/** Navigation belongs to the caller; this is only the shared, labelled affordance. */
export function BackButton({label,onBack,iconOnly=false,className='',...props}:Props){
 return <button {...props} type="button" className={'tas-cab-back '+className} aria-label={iconOnly?label:undefined}
  title={iconOnly?label:undefined} onClick={onBack}><Icon name="back" kind="nav"/>{!iconOnly&&<span>{label}</span>}</button>;
}
