import {installActionTooltips} from '../cabinet/action-tooltip';
import {TasSelect} from '../cabinet/shared/TasSelect';
import {Icon} from '../cabinet/shared/Icon';
import {createContext, useContext, useEffect, useLayoutEffect, useRef, useSyncExternalStore, useId, useState, type ReactNode} from 'react';
import {DEFAULT_APPEARANCE, getPair, PAIRS, THEMES, type FontPairId, type Motion, type ThemeId} from './preferences.js';
import {createAppearanceStore, DEFAULT_SNAPSHOT, type AppearanceAdapter} from './store.js';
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

function AppearanceFrame({children, className='', mirrorPortalTheme}:{children:ReactNode;className?:string;mirrorPortalTheme:boolean}) {
  const {appearance:a,accountBound}=useAppearance();
  const frame=useRef<HTMLDivElement>(null);
  useEffect(()=>accountBound&&frame.current?installActionTooltips(frame.current.ownerDocument):undefined,[accountBound]);
  useLayoutEffect(()=>{
    if (mirrorPortalTheme&&accountBound&&frame.current) return installAppearancePortalTheme(frame.current);
  },[mirrorPortalTheme,accountBound]);
  const reduced=useSyncExternalStore(subscribeReduced,readReduced,readReducedServer);
  const typography=getPair(a.fontPairId,a.themeId);
  // One owner above route outlet. No change event remounts forms or route state.
  // Background effects are retired. Preserve only deliberate UI motion and reduced-motion.
  const allowMotion=!reduced&&a.motion!=='paused';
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
    data-motion-effective="off"
    data-ui-motion-effective={accountBound&&allowMotion?'on':'off'}
    data-background-active="false"
  >
    {children}
  </div>;
}

export type AppearanceProviderProps = Readonly<{
  accountId?: string|null;
  adapter?: AppearanceAdapter;
  children: ReactNode;
  className?: string;
  // Retained for compatibility with existing route callers; backgrounds no longer render.
  backgroundActive?: boolean;
  // Only for the admitted root whose engines mount native dialogs under body.
  mirrorPortalTheme?: boolean;
}>;
export function AppearanceProvider({accountId, adapter, className, children, mirrorPortalTheme=false}: AppearanceProviderProps) {
  const [store]=useState(createAppearanceStore);
  useLayoutEffect(()=>store.bind(accountId,adapter),[store,accountId,adapter]);
  return <StoreContext.Provider value={store}>
    <AppearanceFrame className={className} mirrorPortalTheme={mirrorPortalTheme}>{children}</AppearanceFrame>
  </StoreContext.Provider>;
}

export function AppearanceControl({className=''}:{className?:string}) {
  const {appearance,accountBound,update}=useAppearance();
  const [open,setOpen]=useState(false);
  const titleId=useId(), dialogId=useId();
  const control=useRef<HTMLButtonElement>(null), dialog=useRef<HTMLDialogElement>(null);
  // The dialog stays mounted for CSS-only visual exit. Restore native
  // semantics/focus now, not after that transition, and ignore stale close
  // events when the same dialog was already reopened.
  const finishClose=()=>{
    const node=dialog.current;if(!node||node.open)return;
    node.inert=true;node.setAttribute('aria-hidden','true');setOpen(false);
    if(control.current&&!control.current.disabled)control.current.focus({preventScroll:true});
  };
  const close=()=>{if(dialog.current?.open)dialog.current.close();finishClose();};
  useEffect(()=>{
    if(!accountBound&&dialog.current?.open)close();
  },[accountBound]);
  const handleOpen=()=>{
    if(!accountBound||!dialog.current||dialog.current.open)return;
    dialog.current.inert=false;dialog.current.removeAttribute('aria-hidden');
    dialog.current.showModal();
    setOpen(true);
  };
  return <>
    <button className={`tas-appearance-control ${className}`} type="button" aria-label="Оформление" aria-haspopup="dialog" aria-controls={dialogId} aria-expanded={open} onClick={handleOpen} disabled={!accountBound}><Icon name="appearance" kind="nav"/><span>Оформление</span></button>
    <dialog ref={dialog} id={dialogId} className="tas-appearance-dialog" aria-labelledby={titleId} aria-hidden={!open||undefined}
      onCancel={event=>{event.preventDefault();close();}} onClose={finishClose}>
      <div className="tas-appearance-header"><h2 id={titleId}>Оформление</h2>
       <button className="tas-appearance-close" type="button" aria-label="Закрыть" onClick={close}><Icon name="close"/></button></div>
      <div className="tas-appearance-fields">
       <label>Цветовая тема<TasSelect value={appearance.themeId} onChange={event=>update({themeId:event.target.value as ThemeId})}>
        {THEMES.map(theme=><option key={theme.id} value={theme.id}>{theme.label}</option>)}
       </TasSelect></label>
       <label>Шрифты<TasSelect value={appearance.fontPairId} onChange={event=>update({fontPairId:event.target.value as FontPairId})}>
        <option value="auto">Как в теме</option>
        {PAIRS.map(pair=><option key={pair.id} value={pair.id}>{pair.titleFont} / {pair.textFont}</option>)}
       </TasSelect></label>
       <label>Анимация интерфейса<TasSelect value={appearance.motion} onChange={event=>update({motion:event.target.value as Motion})}>
        <option value="system">Как в системе</option><option value="on">Включена</option><option value="paused">Выключена</option>
       </TasSelect></label>
     </div>
      <div className="tas-appearance-footer">
       <button className="tas-appearance-reset" type="button" onClick={()=>update(DEFAULT_APPEARANCE)}>Сбросить оформление</button>
       <button className="tas-appearance-done" type="button" onClick={close}>Готово</button>
      </div>
    </dialog>
  </>;
}
