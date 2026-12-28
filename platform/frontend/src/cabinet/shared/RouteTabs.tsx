import {useRef,useState,type CSSProperties,type KeyboardEvent,type ReactNode} from 'react';

import {useSectionMotion,useSelectionIndicatorMotion} from './motion';

type Tab<K extends string>={id:K;label:string;icon?:ReactNode};
const tabId=(prefix:string,id:string)=>prefix+'-tab-'+id;
const panelId=(prefix:string,id:string)=>prefix+'-panel-'+id;

/** Manual-activation APG tabs. Moving focus never starts an async route read. */
export function RouteTabs<K extends string>({prefix,tabs,active,select,label,className,style,buttonStyle}:{prefix:string;tabs:readonly Tab<K>[];active:K;select:(id:K)=>void;label:string;className?:string;style?:CSSProperties;buttonStyle?:(active:boolean)=>CSSProperties}){
 const [focused,setFocused]=useState<K|null>(null);
 const list=useRef<HTMLDivElement>(null);useSelectionIndicatorMotion(active,list);
 const stop=focused&&tabs.some(t=>t.id===focused)?focused:active;
 function move(e:KeyboardEvent<HTMLButtonElement>,index:number){
  const n=tabs.length;
  const next=e.key==='Home'?0:e.key==='End'?n-1:e.key==='ArrowRight'?(index+1)%n:e.key==='ArrowLeft'?(index+n-1)%n:-1;
  if(next<0||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;
  e.preventDefault();
  e.currentTarget.ownerDocument.getElementById(tabId(prefix,tabs[next].id))?.focus();
 }
 return <div ref={list} data-tas-route-tabs className={className} style={style} role="tablist" aria-label={label} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setFocused(null);}}>{tabs.map((tab,i)=><button key={tab.id} type="button" role="tab"
  style={buttonStyle?.(tab.id===active)} id={tabId(prefix,tab.id)} aria-controls={panelId(prefix,tab.id)} aria-selected={tab.id===active} tabIndex={tab.id===stop?0:-1}
  onFocus={()=>setFocused(tab.id)} onKeyDown={e=>move(e,i)} onClick={()=>{if(tab.id!==active)select(tab.id);}}>{tab.icon}<span>{tab.label}</span>{tab.id===active&&<i aria-hidden="true" data-tas-selection-indicator/>}</button>)}</div>;
}

export function RouteTabPanel({prefix,tab,active,children,className}:{prefix:string;tab:string;active:boolean;children?:ReactNode;className?:string}){
 const panel=useRef<HTMLDivElement>(null);useSectionMotion(active?1:0,panel,{kind:'route'});
 return <div ref={panel} id={panelId(prefix,tab)} role="tabpanel" aria-labelledby={tabId(prefix,tab)} className={className}
   hidden={!active} tabIndex={active?0:undefined}>{active?children:null}</div>;
}
