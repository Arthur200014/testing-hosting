import {createContext, useContext, useEffect, useLayoutEffect, useRef, useSyncExternalStore, useId, useState, type ReactNode} from 'react';
import {DEFAULT_APPEARANCE, getPair, PAIRS, THEMES, type Finish, type FontPairId, type Motion, type ThemeId} from './preferences.js';
import {createAppearanceStore, DEFAULT_SNAPSHOT, type AppearanceAdapter} from './store.js';
import {startLiquid, type LiquidConfig} from './liquid.js';
import {installAppearancePortalTheme} from './portal-theme.js';
import '../assets/fonts/fonts.css';
import './tokens.css';

type Store = ReturnType<typeof createAppearanceStore>;
const StoreContext = createContext<Store | null>(null);
const REDUCED = '(prefers-reduced-motion: reduce)';
const readReduced = () => typeof window === 'undefined' || window.matchMedia(REDUCED).matches;
const subscribeReduced = (listener: () => void) => {
  const match=window.matchMedia(REDUCED);
  match.addEventListener('change',listener);
  return () => match.removeEventListener('change',listener);
};
const readReducedServer=()=>true;

function useStore() {
  const store=useContext(StoreContext);
  if(!store)throw new Error('AppearanceProvider must wrap appearance controls.');
  return store;
}
export function useAppearance() {
  const store=useStore();
  const snapshot=useSyncExternalStore(store.subscribe,store.get,()=>DEFAULT_SNAPSHOT);
  return { ...snapshot, update: store.update };
}

function LiquidBackdrop({ready, config}:{ready:boolean;config:LiquidConfig}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const controller=useRef<ReturnType<typeof startLiquid>|null>(null);
  const current=useRef(config);
  useLayoutEffect(()=>{
    current.current=config;
    controller.current?.set(config);
  },[config]);
  useEffect(()=>{
    const target=canvas.current, host=target?.parentElement;
    if(!ready||!target||!host)return;
    target.dataset.engine='pending';
    const process=startLiquid(target,host);
    controller.current=process;
    process.set(current.current);
    return ()=>{
      controller.current=null;
      process.dispose();
      target.dataset.engine='pending';
    };
  },[ready]);
  return <canvas ref={canvas} className="tas-liquid" data-tas-liquid="" aria-hidden="true"/>;
}

function AppearanceFrame({children, className='', backgroundActive, mirrorPortalTheme}:{children:ReactNode;className?:string;backgroundActive:boolean;mirrorPortalTheme:boolean}) {
  const {appearance:a,accountBound}=useAppearance();
  const frame=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if (mirrorPortalTheme&&accountBound&&frame.current) return installAppearancePortalTheme(frame.current);
  },[mirrorPortalTheme,accountBound]);
  const reduced=useSyncExternalStore(subscribeReduced,readReduced,readReducedServer);
  const typography=getPair(a.fontPairId,a.themeId);
  // One owner above route outlet. No change event remounts forms or route state.
  const active=accountBound&&backgroundActive, enabled=active&&!reduced&&a.motion!=='paused';
  return <div
    ref={frame}
    className={className}
    data-tas-appearance=""
    data-appearance-bound={accountBound?'true':'false'}
    data-theme-id={a.themeId}
    data-font-pair-id={a.fontPairId}
    data-type-heading={typography.heading}
    data-type-body={typography.body}
    data-finish={a.finish}
    data-motion={a.motion}
    data-motion-effective={enabled?'on':'off'}
    data-background-active={active?'true':'false'}
  >
    <LiquidBackdrop ready={accountBound} config={{themeId:a.themeId,enabled,active}}/>
    {children}
  </div>;
}

export type AppearanceProviderProps = Readonly<{
  accountId?: string|null;
  adapter?: AppearanceAdapter;
  children: ReactNode;
  className?: string;
  // Pass false for canvas editors/calls; the existing route retains ownership.
  backgroundActive?: boolean;
  // Only for the admitted root whose engines mount native dialogs under body.
  mirrorPortalTheme?: boolean;
}>;
export function AppearanceProvider({accountId, adapter, className, children, backgroundActive=true, mirrorPortalTheme=false}: AppearanceProviderProps) {
  const [store]=useState(createAppearanceStore);
  useLayoutEffect(()=>store.bind(accountId,adapter),[store,accountId,adapter]);
  return <StoreContext.Provider value={store}>
    <AppearanceFrame className={className} backgroundActive={backgroundActive} mirrorPortalTheme={mirrorPortalTheme}>{children}</AppearanceFrame>
  </StoreContext.Provider>;
}

export function AppearanceControl({className=''}:{className?:string}) {
  const {appearance,accountBound,update}=useAppearance();
  const [open,setOpen]=useState(false);
  const titleId=useId(), dialogId=useId();
  const control=useRef<HTMLButtonElement>(null), dialog=useRef<HTMLDialogElement>(null);
  const close=()=>dialog.current?.close();
  useEffect(()=>{
    if(!accountBound&&dialog.current?.open)dialog.current.close();
  },[accountBound]);
  const handleOpen=()=>{
    if(!accountBound||!dialog.current||dialog.current.open)return;
    dialog.current.showModal();
    setOpen(true);
  };
  return <>
    <button className={`tas-appearance-control ${className}`} type="button" aria-haspopup="dialog" aria-controls={dialogId} aria-expanded={open} onClick={handleOpen} disabled={!accountBound}>Оформление</button>
    <dialog ref={dialog} id={dialogId} className="tas-appearance-dialog" aria-labelledby={titleId} onClose={()=>{
      setOpen(false);
      if(control.current&&!control.current.disabled)control.current.focus();
    }}>
      <div className="tas-appearance-header"><h2 id={titleId}>Оформление</h2>
       <button className="tas-appearance-close" type="button" aria-label="Закрыть" onClick={close}>×</button></div>
      <div className="tas-appearance-fields">
       <label>Цветовая тема<select value={appearance.themeId} onChange={event=>update({themeId:event.target.value as ThemeId})}>
        {THEMES.map(theme=><option key={theme.id} value={theme.id}>{theme.label}</option>)}
       </select></label>
       <label>Шрифты<select value={appearance.fontPairId} onChange={event=>update({fontPairId:event.target.value as FontPairId})}>
        <option value="auto">Как в теме</option>
        {PAIRS.map(pair=><option key={pair.id} value={pair.id}>{pair.titleFont} / {pair.textFont}</option>)}
       </select></label>
       <label>Отделка<select value={appearance.finish} onChange={event=>update({finish:event.target.value as Finish})}>
        <option value="glass">Матовое стекло</option><option value="marble">Мрамор</option>
       </select></label>
       <label>Фон<select value={appearance.motion} onChange={event=>update({motion:event.target.value as Motion})}>
        <option value="system">Как в системе</option><option value="on">Живое зеркало</option><option value="paused">На паузе</option>
       </select></label>
      </div>
      <div className="tas-appearance-footer">
       <button className="tas-appearance-reset" type="button" onClick={()=>update(DEFAULT_APPEARANCE)}>Сбросить оформление</button>
       <button className="tas-appearance-done" type="button" onClick={close}>Готово</button>
      </div>
    </dialog>
  </>;
}
