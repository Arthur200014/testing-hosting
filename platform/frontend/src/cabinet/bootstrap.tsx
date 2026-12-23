import {createRoot,type Root} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {useSyncExternalStore,type ReactNode} from 'react';
import {CabinetShell,type CabinetNavItem} from './shell';
import './controls.css';

// Authentication and the domain route controllers remain the sole owners of
// sessions, request cancellation, histories and mutations. Do not copy tokens,
// API state or navigation side effects into the shell.
export type CabinetAccount=Readonly<{
  accountId:string;
  role:'teacher'|'student'|'representative';
  displayName?:string;
  roleLabel:string;
}>;
export type CabinetSnapshot=Readonly<{
  phase:'restoring'|'sign-in'|'ready'|'error';
  account:CabinetAccount|null;
  routeId:string;
  title:string;
  navigation:readonly CabinetNavItem[];
}>;
export type CabinetController<S extends CabinetSnapshot=CabinetSnapshot>=Readonly<{
  subscribe:(listener:()=>void)=>()=>void;
  getSnapshot:()=>S;
  navigate:(routeId:string)=>void;
  retry:()=>void;
  logout:()=>void;
}>;
export type CabinetMountOptions<S extends CabinetSnapshot>=Readonly<{
  controller:CabinetController<S>;
  renderRoute:(snapshot:S)=>ReactNode;
  renderEntry:(snapshot:S)=>ReactNode;
  renderError:(snapshot:S,retry:()=>void)=>ReactNode;
  renderAppearanceControl?:(snapshot:S)=>ReactNode;
  /* Optional single appearance provider; retain its type across routes. */
  wrapAppearance?:(content:ReactNode,snapshot:S)=>ReactNode;
}>;
const mounted=new WeakMap<HTMLElement,Root>();

function CabinetApp<S extends CabinetSnapshot>({options}:{options:CabinetMountOptions<S>}){
  const {controller}=options;
  const snapshot=useSyncExternalStore(controller.subscribe,controller.getSnapshot);
  const a=snapshot.phase==='ready'?snapshot.account:null;
  const content=a?
    <CabinetShell role={a.role} title={snapshot.title} displayName={a.displayName??''} roleLabel={a.roleLabel} currentRoute={snapshot.routeId} items={snapshot.navigation}
     navigate={controller.navigate} signOut={controller.logout} appearance={options.renderAppearanceControl?.(snapshot)}>{options.renderRoute(snapshot)}</CabinetShell>:
    snapshot.phase==='error'?options.renderError(snapshot,controller.retry):options.renderEntry(snapshot);
  return options.wrapAppearance?options.wrapAppearance(content,snapshot):content;
}

/** One persistent React root per admitted entrypoint, no duplicate mounts or owners. */
export function mountCabinet<S extends CabinetSnapshot>(element:HTMLElement,options:CabinetMountOptions<S>):()=>void{
  if(mounted.has(element))throw new Error('TAS cabinet is already mounted');
  const root=createRoot(element);
  mounted.set(element,root);
  try{flushSync(()=>root.render(<CabinetApp options={options}/>));}
  catch(error){root.unmount();mounted.delete(element);throw error;}
  let active=true;
  return ()=>{
    if(!active)return;
    active=false;
    root.unmount();mounted.delete(element);
  };
}
