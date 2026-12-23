import {useEffect,useLayoutEffect,useId,useRef,useState,type MouseEvent,type ReactNode} from 'react';
import './shell.css';

const icons = {
  prism:'M3 19h18M5 21V3M19 17l2 2-2 2M3 5l2-2 2 2M8 6Q14 27 20 6',
  home:'M3 10 12 3l9 7M5.5 9v11h13V9M10 20v-6h4v6',
  students:'M15.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM5 18c0-3.1 3-5 7-5s7 1.9 7 5v1H5v-1Z',
  classes:'M3 5.5c3-.9 6-.8 9 1.2 3-2 6-2.1 9-1.2v13c-3-.8-5.7-.7-9 1.3-3.3-2-6-2.1-9-1.3v-13ZM12 6.7v13.1',
  calendar:'M5 5h14l2 2v12l-2 2H5l-2-2V7l2-2Zm3-2v4m8-4v4M3 10h18',
  boards:'M3 5h18v13H3zM9 21l3-3 3 3M7 14l4-4 3 3 3-4',
  homework:'m2 9 10-5 10 5-10 5-10-5Zm5 3v5c3 2 7 2 10 0v-5m4-2v7',
  library:'M3 6a2 2 0 0 1 2-2h6l2 2h7v13H3zM7 10h10m-10 4h6',
  results:'M5 3h11l3 3v15H5zM15 3v4h4M8 13l2.5 2.5L16 10',
  report:'M3 21h18M4 20v-7h4v7m2 0V4h4v16m2 0v-9h4v9',
  invoices:'M3 5h18v14H3zM3 10h18m-6 5h3',
  menu:'M4 6h16M4 12h16M4 18h16', close:'M6 6l12 12M18 6 6 18',
  appearance:'M20 14.5A8.5 8.5 0 1 1 12 3.5c4.5 0 8 3.1 8 6.7 0 1.6-.9 2.3-2.3 2.3h-2c-.8 0-1.3.8-.9 1.5l.4.7c.5.8-.1 1.8-1 1.8M7 11h.01M10 7.4h.01M14 7.4h.01M17 10h.01',
  logout:'M10 17v4H4V3h6v4m4 1 4 4-4 4m4-4H8',
} as const;
export type CabinetIconName=keyof typeof icons;
export function CabinetIcon({name}:{name:CabinetIconName}) {
  return <svg className="tas-cab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]}/></svg>;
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
// Preserve each controller's route order and permissions; separators distinguish teaching,
// workflow and administration without duplicating destinations.
function navGroup(id:string){
  if(['home','overview','students','lessons','boards'].includes(id))return 'day';
  if(['homework','library','results'].includes(id))return 'teaching';
  if(['report','invoices','subscriptions'].includes(id))return 'finance';
  return 'account';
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
  return <div className="tas-cab-frame" data-tas-react-shell data-cabinet-role={role} data-cabinet-route={currentRoute}
    onKeyDown={e=>{if(e.key==='Escape'&&expanded){setExpanded(false);menuToggle.current?.focus();}}}>
    <a className="tas-cab-skip" href={'#'+mainId} onClick={e=>{e.preventDefault();content.current?.focus();content.current?.scrollIntoView();}}>К содержанию</a>
    <aside className="tas-cab-sidebar" data-tas-structural="rail" data-expanded={expanded}>
      <div className="tas-cab-brand-row">
        {items.some(i=>i.id==='home'&&!i.disabled)?<button type="button" className="tas-cab-brand" aria-label="TAS — главная" onClick={e=>choose('home',e.detail===0)}><span className="tas-cab-mark"><CabinetIcon name="prism"/></span><span><b>TAS</b><small>{brandName}</small></span></button>:<span className="tas-cab-brand"><span className="tas-cab-mark"><CabinetIcon name="prism"/></span><span><b>TAS</b><small>{brandName}</small></span></span>}
        <button type="button" ref={menuToggle} className="tas-cab-menu" aria-label={expanded?'Свернуть меню':'Открыть меню'} aria-controls={navId} aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><CabinetIcon name={expanded?'close':'menu'}/></button>
      </div>
      <div id={navId} className="tas-cab-sidebar-body">
        <nav className="tas-cab-nav" aria-label="Основное меню">
          {items.map((item,index)=>{
            const href=nearbyHref(item.href);
            const current=item.id===currentRoute?'page':undefined;
            const groupStart=role==='teacher'&&index>0&&navGroup(items[index-1].id)!==navGroup(item.id);
            const label=<><CabinetIcon name={item.icon}/><span>{item.label}</span>{Number.isInteger(item.badge)&&item.badge!>0&&<small>{item.badge}</small>}</>;
            return !item.disabled&&href?
              <a key={item.id} href={href} data-cabinet-nav={item.id} data-group-start={groupStart||undefined} aria-current={current} onClick={e=>reactNavigation(e,()=>choose(item.id,e.detail===0))}>{label}</a>:
              <button key={item.id} type="button" data-cabinet-nav={item.id} data-group-start={groupStart||undefined} disabled={item.disabled} title={item.disabled?item.unavailable:undefined} aria-current={current} onClick={e=>choose(item.id,e.detail===0)}>{label}</button>;
          })}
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
