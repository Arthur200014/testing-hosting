import {useEffect,useLayoutEffect,useId,useRef,useState,type MouseEvent,type ReactNode} from 'react';
import './shell.css';

import {Icon,type CabinetIconName} from './shared/Icon';
export type {CabinetIconName} from './shared/Icon';
export function CabinetIcon({name}:{name:CabinetIconName}) {
  return <Icon name={name==='homework'?'navHomework':name==='report'?'navReport':name} kind="nav"/>;
}
export type CabinetNavItem = Readonly<{
  id:string;label:string;icon:CabinetIconName;href?:string;badge?:number;disabled?:boolean;unavailable?:string;reenter?:boolean;
}>;
export type CabinetShellProps = Readonly<{
  role:'teacher'|'student'|'representative';
  displayName:string;
  roleLabel:string;
  currentRoute:string;
  title:string;
  items:readonly CabinetNavItem[];
  navigate:(route:string)=>void;
  signOut:()=>void;
  appearance?:ReactNode;
  children:ReactNode;
}>;

function reactNavigation(event:MouseEvent<HTMLAnchorElement>,navigate:()=>void){
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  navigate();
}
function nearbyHref(value:string|undefined){
  if(!value)return undefined;
  try{
    const url=new URL(value,location.href);
    if(url.origin!==location.origin||url.protocol!==location.protocol||url.username||url.password)return undefined;
    return url.pathname+url.search+url.hash;
  }catch{return undefined}
}
// Navigation order and permissions still come from the controller.
function navGroup(id:string){
  if(['report','invoices','subscriptions'].includes(id))return 'Финансы';
  if(['profile','workspaceAccess'].includes(id))return 'Настройки';
  return 'Обучение';
}
function nameInitials(displayName:string){
  return displayName.trim().split(/\s+/u).slice(0,2).map(p=>Array.from(p)[0]??'').join('').toLocaleUpperCase('ru-RU');
}

/** Presentation only: no API, session tokens, route mutation or fetch in a component. */
export function CabinetShell({role,displayName,roleLabel,currentRoute,title,items,navigate,signOut,appearance,children}:CabinetShellProps){
  const [expanded,setExpanded]=useState(false);
  const menuToggle=useRef<HTMLButtonElement>(null),content=useRef<HTMLElement>(null),previousRoute=useRef(currentRoute),focusAfterRoute=useRef(false),id=useId();
  const navId=id+'-nav',mainId=id+'-main';
  const brandName=role==='teacher'?'Рабочий стол учителя':role==='representative'?'Кабинет родителя':'Кабинет ученика';
  useEffect(()=>{
    if(previousRoute.current!==currentRoute){
      previousRoute.current=currentRoute;
      if(focusAfterRoute.current)content.current?.focus({preventScroll:true});
      focusAfterRoute.current=false;
    }
  },[currentRoute]);
  // The committed route is the only dependency: a refetch, theme change or typing
  // cannot replay entrance. No transforms on the shell/main (would rebase fixed layers).
  useLayoutEffect(()=>{
    const main=content.current;
    if(!main||typeof main.animate!=='function')return;
    const appearance=main.closest('[data-tas-appearance]');
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
    const canAnimate=()=>!reduced.matches&&(!appearance||appearance.getAttribute('data-motion-effective')==='on');
    if(!canAnimate())return;
    const options={duration:180,easing:'cubic-bezier(.2,.7,.25,1)'};
    // Keep content readable even on the first frame; only the heading and breadcrumb move.
    const animations=[main.animate([{opacity:.90},{opacity:1}],options)];
    const headings=[main.querySelector('.tas-cab-crumb'),main.querySelector('h1')];
    for(const node of headings)if(node)animations.push(node.animate([{transform:'translateY(5px)'},{transform:'translateY(0px)'}],options));
    const cancel=()=>{for(const animation of animations)animation.cancel();};
    const check=()=>{if(!canAnimate())cancel();};
    reduced.addEventListener('change',check);
    const observer=appearance?new MutationObserver(check):null;
    if(appearance)observer?.observe(appearance,{attributes:true,attributeFilter:['data-motion-effective']});
    return ()=>{cancel();observer?.disconnect();reduced.removeEventListener('change',check);};
  },[currentRoute]);
  const choose=(target:string,keyboard=false)=>{
    setExpanded(false);
    if(target!==currentRoute){focusAfterRoute.current=keyboard;navigate(target);}
    else if(items.some(item=>item.id===target&&item.reenter))navigate(target);
    else if(expanded)content.current?.focus({preventScroll:true});
  };
  const navItem=(item:CabinetNavItem)=>{
    const href=nearbyHref(item.href),current=item.id===currentRoute?'page':undefined;
    const label=<><CabinetIcon name={item.icon}/><span>{item.label}</span>{Number.isInteger(item.badge)&&item.badge!>0&&<small>{item.badge}</small>}</>;
    return !item.disabled&&href?
      <a key={item.id} href={href} data-cabinet-nav={item.id} aria-current={current} onClick={e=>reactNavigation(e,()=>choose(item.id,e.detail===0))}>{label}</a>:
      <button key={item.id} type="button" data-cabinet-nav={item.id} disabled={item.disabled} title={item.disabled?item.unavailable:undefined} aria-current={current} onClick={e=>choose(item.id,e.detail===0)}>{label}</button>;
  };
  return <div className="tas-cab-frame" data-tas-react-shell data-cabinet-role={role} data-cabinet-route={currentRoute}
    onKeyDown={e=>{if(e.key==='Escape'&&expanded){setExpanded(false);menuToggle.current?.focus();}}}>
    <a className="tas-cab-skip" href={'#'+mainId} onClick={e=>{e.preventDefault();content.current?.focus();content.current?.scrollIntoView();}}>К содержанию</a>
    <aside className="tas-cab-sidebar" data-tas-structural="rail" data-expanded={expanded}>
      <div className="tas-cab-brand-row">
        {items.some(i=>i.id==='home'&&!i.disabled)?<button type="button" className="tas-cab-brand" aria-label="TAS — главная" onClick={e=>choose('home',e.detail===0)}><span className="tas-cab-mark"><CabinetIcon name="learningPath"/></span><span><b>TAS</b><small>{brandName}</small></span></button>:<span className="tas-cab-brand"><span className="tas-cab-mark"><CabinetIcon name="learningPath"/></span><span><b>TAS</b><small>{brandName}</small></span></span>}
        <button type="button" ref={menuToggle} className="tas-cab-menu" aria-label={expanded?'Свернуть меню':'Открыть меню'} aria-controls={navId} aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><CabinetIcon name={expanded?'close':'menu'}/></button>
      </div>
      <div id={navId} className="tas-cab-sidebar-body">
        <nav className="tas-cab-nav" aria-label="Основное меню">
          {role==='teacher'?['Обучение','Финансы','Настройки'].map(group=>{
            const rows=items.filter(item=>navGroup(item.id)===group);
            return rows.length>0?<div key={group} className="tas-cab-nav-group" role="group" aria-label={group}><span aria-hidden="true">{group}</span>{rows.map(navItem)}</div>:null;
          }):items.map(navItem)}
        </nav>
        <div className="tas-cab-sidebar-foot">
          {appearance}
          <div className="tas-cab-profile"><span className="tas-cab-avatar" aria-hidden="true">{nameInitials(displayName)||<CabinetIcon name="students"/>}</span><span><b>{displayName||roleLabel}</b><small>{displayName?roleLabel:''}</small></span><button type="button" className="tas-cab-icon-button" aria-label="Выйти" onClick={signOut}><CabinetIcon name="logout"/></button></div>
        </div>
      </div>
    </aside>
    <main id={mainId} className="tas-cab-main" ref={content} tabIndex={-1}>
      <div className="tas-cab-crumb"><span>{brandName}</span><span aria-hidden="true">/</span><strong>{title}</strong></div>
      {children}
    </main>
  </div>;
}
