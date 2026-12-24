import type {ComponentPropsWithoutRef} from 'react';
import './route-search.css';

export function RouteSearch({className='',...input}:Omit<ComponentPropsWithoutRef<'input'>,'type'>){
 return <label className={('tas-route-search '+className).trim()}>
  <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/></svg>
  <input {...input} type="search"/>
 </label>;
}
