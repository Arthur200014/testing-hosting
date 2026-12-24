import {useId,type Ref} from 'react';
import {Icon,type IconName} from './Icon';
import './form-presentation.css';

/** One recognizable accent per form; the text remains the accessible name. */
export function FormHeading({icon,title,id,level=2,headingRef,tabIndex}:{icon:IconName;title:string;id?:string;level?:1|2;headingRef?:Ref<HTMLHeadingElement>;tabIndex?:number}){
 const Heading=level===1?'h1':'h2';
 return <div className="tas-form-heading"><span aria-hidden="true"><Icon name={icon} kind="material"/></span><Heading id={id} ref={headingRef} tabIndex={tabIndex}>{title}</Heading></div>;
}

/** Short, fixed sets expose choices directly. Native radios retain Tab, arrows,
 * change bubbling and fieldset defaults without a bespoke focus manager. */
export function FormChoices<T extends string|number>({label,value,options,onChange}:{
 label:string;value:T;options:readonly(readonly[T,string])[];onChange:(value:T)=>void;
}){
 const name=useId();
 return <div className="tas-form-choices" role="radiogroup" aria-label={label}>
  {options.map(([key,title])=><label className="tas-form-choice" key={key}>
   <input type="radio" name={name} value={key} checked={value===key} onChange={()=>onChange(key)}/><span>{title}</span>
  </label>)}
 </div>;
}
