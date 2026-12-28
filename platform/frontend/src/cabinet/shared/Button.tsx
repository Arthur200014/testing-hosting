import {forwardRef,type ReactNode,type ButtonHTMLAttributes} from 'react';
import {ActionIcon,type ActionIconName} from '../action-icon';

type Variant='primary'|'secondary'|'ghost'|'danger'|'native';
type Props=ButtonHTMLAttributes<HTMLButtonElement>&{variant?:Variant;pending?:boolean;pendingLabel?:ReactNode};
/** Native buttons retain explicit submit/reset, route guards and accessible names. */
export const Button=forwardRef<HTMLButtonElement,Props>(function Button(
 {variant='secondary',type='button',pending=false,pendingLabel,children,...props},ref){
 const hasPending=pendingLabel!==undefined;
 return <button ref={ref} type={type} data-tas-button={variant==='native'?undefined:variant} {...props} aria-busy={hasPending?(pending||undefined):props['aria-busy']} data-tas-pending={hasPending&&pending?'true':undefined}>{hasPending?<span className="tas-pending-labels"><span aria-hidden={pending||undefined}>{children}</span><span className="tas-pending-work" aria-hidden={!pending||undefined}>{pendingLabel}</span></span>:children}</button>;
});
type IconProps=Omit<Props,'children'|'aria-label'|'title'>&{icon:ActionIconName;label:string;tooltip?:string;tone?:'danger'|'review'};
/** A named action with the existing 44px geometry and delegated tooltip. */
export const IconButton=forwardRef<HTMLButtonElement,IconProps>(function IconButton(
 {icon,label,tooltip=label,tone,className='',...props},ref){
 return <Button ref={ref} {...props} className={'tas-action-icon'+(className?' '+className:'')} aria-label={label} title={tooltip} data-action-tone={tone}><ActionIcon name={icon}/></Button>;
});
