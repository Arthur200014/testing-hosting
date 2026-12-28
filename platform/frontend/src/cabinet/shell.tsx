import {useEffect,useLayoutEffect,useId,useRef,useState,type MouseEvent,type ReactNode} from 'react';
import './shell.css';
import {useMotionOwner,useSectionMotion,useSelectionIndicatorMotion} from './shared/motion';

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

const nestedPage='[data-tas-nested-page]';
const editorRail='[data-tas-saved-set-workspace]';
const railKey='tas.cabinet.rail';
type RailPreference='expanded'|'collapsed'|null;
function storedRail():RailPreference{
  try{const value=localStorage.getItem(railKey);return value==='collapsed'||value==='expanded'?value:null;}catch{return null;}
}
function useCabinetScroll(route:string){
  const scroller=useRef<HTMLDivElement>(null),body=useRef<HTMLDivElement>(null);
  const positions=useRef(new Map<string,number>()),key=useRef(''),restore=useRef(0);
  const abandon=()=>{restore.current=0;};
  function remember(){
    if(!scroller.current||!key.current||restore.current)return;
    const saved=positions.current;
    saved.delete(key.current);saved.set(key.current,scroller.current.scrollTop);
    if(saved.size>32)saved.delete(saved.keys().next().value!);
  }
  useLayoutEffect(()=>{
    const el=scroller.current,source=body.current;
    if(!el||!source)return;
    const apply=()=>{
      if(!restore.current)return;
      const top=Math.max(0,Math.min(restore.current,el.scrollHeight-el.clientHeight));
      if(el.scrollTop!==top)el.scrollTop=top;
      if(top>=restore.current-1)restore.current=0;
    };
    const sync=()=>{
      const detail=source.querySelector(nestedPage)?.getAttribute('data-tas-nested-page');
      const next=detail?route+':'+detail:route;
      if(next===key.current)return;
      key.current=next;
      restore.current=positions.current.get(next)??0;
      if(restore.current)apply();else if(el.scrollTop)el.scrollTop=0;
    };
    sync();
    // Local nested presenters (such as Studio) can switch without changing the
    // top-level cabinet route. Watch only their explicit page markers.
    const marked=(node:Node)=>node instanceof Element&&(node.matches(nestedPage)||node.querySelector(nestedPage)!==null);
    const observer=new MutationObserver(records=>{
      if(records.some(record=>record.type==='attributes'||[...record.addedNodes,...record.removedNodes].some(marked)))sync();
    });
    observer.observe(source,{subtree:true,childList:true,attributes:true,attributeFilter:['data-tas-nested-page']});
    const size=new ResizeObserver(apply);size.observe(source);
    return()=>{observer.disconnect();size.disconnect();};
  },[route]);
  return {scroller,body,abandon,remember};
}

/** Presentation only: no API, session tokens, route mutation or fetch in a component. */
export function CabinetShell({role,displayName,roleLabel,currentRoute,title,items,navigate,signOut,appearance,children}:CabinetShellProps){
  const [expanded,setExpanded]=useState(false);
  const [compact,setCompact]=useState(()=>typeof window!=='undefined'&&window.matchMedia('(max-width:900px)').matches);
  const [railPreference,setRailPreference]=useState<RailPreference>(storedRail);
  const [editorCompact,setEditorCompact]=useState(false);
  const railCollapsed=!compact&&(railPreference==='collapsed'||(railPreference===null&&editorCompact));
  const modalMenu=compact&&expanded;
  const nav=useRef<HTMLElement>(null);
  const sidebar=useRef<HTMLElement>(null),sidebarBody=useRef<HTMLDivElement>(null),skipLink=useRef<HTMLAnchorElement>(null);
  useEffect(()=>{
    const media=window.matchMedia('(max-width:900px)');
    const sync=()=>{setCompact(media.matches);if(!media.matches)setExpanded(false);};
    sync();media.addEventListener('change',sync);return()=>media.removeEventListener('change',sync);
  },[]);
  useLayoutEffect(()=>{
    const nodes=[content.current,skipLink.current],body=sidebarBody.current;
    for(const node of nodes)if(node)node.inert=modalMenu;
    if(body)body.inert=compact&&!expanded;
    return()=>{for(const node of nodes)if(node)node.inert=false;if(body)body.inert=false;};
  },[modalMenu,compact,expanded]);
  const menuToggle=useRef<HTMLButtonElement>(null),content=useRef<HTMLElement>(null),previousRoute=useRef(currentRoute),focusAfterRoute=useRef(false),id=useId();
  const work=useCabinetScroll(currentRoute);
  // The homework workspace starts with the existing focus-friendly icon rail,
  // unless the person has explicitly chosen a desktop rail size. Nested editor
  // changes do not replace the cabinet shell or its remembered preference.
  useLayoutEffect(()=>{
    const source=work.body.current;
    if(role!=='teacher'||currentRoute!=='homework'||railPreference!==null||!source){setEditorCompact(false);return;}
    const sync=()=>setEditorCompact(!!source.querySelector(editorRail));
    sync();
    const marked=(node:Node)=>node instanceof Element&&(node.matches(editorRail)||!!node.querySelector(editorRail));
    const observer=new MutationObserver(records=>{if(records.some(r=>[...r.addedNodes,...r.removedNodes].some(marked)))sync();});
    observer.observe(source,{subtree:true,childList:true});
    return()=>observer.disconnect();
  },[role,currentRoute,railPreference,work.body]);
  const toggleRail=()=>{
    const next=railCollapsed?'expanded':'collapsed';
    setRailPreference(next);
    try{localStorage.setItem(railKey,next);}catch{/* Private storage can be unavailable; in-session preference still works. */}
  };
  const railLabel=railCollapsed?'Развернуть боковую панель':'Свернуть боковую панель';
  const navId=id+'-nav',mainId=id+'-main';
  const brandName=role==='teacher'?'Рабочий стол учителя':role==='representative'?'Кабинет родителя':'Кабинет ученика';
  useEffect(()=>{
    if(previousRoute.current!==currentRoute){
      previousRoute.current=currentRoute;
      if(focusAfterRoute.current)content.current?.focus({preventScroll:true});
      focusAfterRoute.current=false;
    }
  },[currentRoute]);
  // The stable route key reveals safe visible content together, never the main layout.
  useMotionOwner(content);
  useSectionMotion(currentRoute,content,{kind:'route'});
  useSelectionIndicatorMotion(currentRoute,nav,'y');
  const closeMenu=()=>{setExpanded(false);menuToggle.current?.focus({preventScroll:true});};
  const choose=(target:string,keyboard=false)=>{
    if(modalMenu)closeMenu();else setExpanded(false);
    if(target!==currentRoute){focusAfterRoute.current=keyboard||modalMenu;navigate(target);}
    else if(items.some(item=>item.id===target&&item.reenter))navigate(target);
    else if(modalMenu)requestAnimationFrame(()=>content.current?.focus({preventScroll:true}));
  };
  const navItem=(item:CabinetNavItem)=>{
    const href=nearbyHref(item.href),current=item.id===currentRoute?'page':undefined;
    const hint=item.disabled?item.unavailable:railCollapsed?item.label:undefined;
    const label=<><CabinetIcon name={item.icon}/><span>{item.label}</span>{Number.isInteger(item.badge)&&item.badge!>0&&<small>{item.badge}</small>}{current&&<i aria-hidden="true" data-tas-selection-indicator/>}</>;
    return !item.disabled&&href?
      <a key={item.id} href={href} data-cabinet-nav={item.id} title={hint} aria-current={current} onClick={e=>reactNavigation(e,()=>choose(item.id,e.detail===0))}>{label}</a>:
      <button key={item.id} type="button" data-cabinet-nav={item.id} disabled={item.disabled} title={hint} aria-current={current} onClick={e=>choose(item.id,e.detail===0)}>{label}</button>;
  };
  return <div className="tas-cab-frame" data-tas-react-shell data-cabinet-role={role} data-cabinet-route={currentRoute} data-menu-open={modalMenu} data-rail-collapsed={railCollapsed}
    onKeyDown={e=>{
      if(!modalMenu||e.defaultPrevented||(e.target as HTMLElement).closest?.('dialog[open]'))return;
      if(e.key==='Escape'){e.preventDefault();closeMenu();return;}
      if(e.key==='Tab'&&sidebar.current){
        const items=Array.from(sidebar.current.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),[tabindex]')).filter(n=>n.tabIndex>=0&&n.getClientRects().length>0&&!n.closest('[inert]'));
        const first=items[0],last=items.at(-1),active=document.activeElement;
        if(first&&last&&((e.shiftKey&&active===first)||(!e.shiftKey&&active===last))){
          e.preventDefault();(e.shiftKey?last:first).focus();
        }
      }
    }}>
    <a ref={skipLink} className="tas-cab-skip" href={'#'+mainId} onClick={e=>{e.preventDefault();content.current?.focus({preventScroll:true});}}>К содержанию</a>
    <div className="tas-cab-menu-backdrop" aria-hidden="true" onClick={closeMenu}/>
    <aside ref={sidebar} className="tas-cab-sidebar" data-tas-structural="rail" data-expanded={modalMenu} role={modalMenu?'dialog':undefined} aria-modal={modalMenu||undefined} aria-label={modalMenu?'Основное меню':undefined}>
      <div className="tas-cab-brand-row">
        {items.some(i=>i.id==='home'&&!i.disabled)?<button type="button" className="tas-cab-brand" aria-label="TAS — главная" onClick={e=>choose('home',e.detail===0)}><span className="tas-cab-mark"><CabinetIcon name="learningPath"/></span><span><b>TAS</b><small>{brandName}</small></span></button>:<span className="tas-cab-brand"><span className="tas-cab-mark"><CabinetIcon name="learningPath"/></span><span><b>TAS</b><small>{brandName}</small></span></span>}
        <button type="button" className="tas-cab-icon-button tas-cab-rail-toggle" data-tas-rail-toggle aria-label={railLabel} title={railLabel} aria-controls={navId} aria-expanded={!railCollapsed} onClick={toggleRail}><Icon name={railCollapsed?'right':'left'} kind="nav"/></button>
        <button type="button" ref={menuToggle} className="tas-cab-menu" aria-label={modalMenu?'Свернуть меню':'Открыть меню'} aria-controls={navId} aria-expanded={modalMenu} onClick={()=>modalMenu?closeMenu():setExpanded(true)}><CabinetIcon name={modalMenu?'close':'menu'}/></button>
      </div>
      <div ref={sidebarBody} id={navId} className="tas-cab-sidebar-body" aria-hidden={compact&&!expanded||undefined}>
        <nav ref={nav} className="tas-cab-nav" aria-label="Основное меню">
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
    <main id={mainId} className="tas-cab-main" ref={content} tabIndex={-1} aria-label={title}>
      <div className="tas-cab-crumb"><span>{brandName}</span><span aria-hidden="true">/</span><strong>{title}</strong></div>
      <div className="tas-cab-scroll" data-tas-cabinet-scroll ref={work.scroller} onScroll={work.remember}
       onWheelCapture={work.abandon} onPointerDownCapture={work.abandon} onKeyDownCapture={work.abandon}>
        <div className="tas-cab-content" ref={work.body}>{children}</div>
      </div>
    </main>
  </div>;
}
