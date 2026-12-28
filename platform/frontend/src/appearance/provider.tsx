import {installActionTooltips} from '../cabinet/action-tooltip';
import {TasSelect} from '../cabinet/shared/TasSelect';
import {FormHeading} from '../cabinet/shared/FormPresentation';
import {Icon} from '../cabinet/shared/Icon';
import {finishFormDrawerEntrance} from '../cabinet/shared/visual-motion';
import {createContext, useContext, useEffect, useLayoutEffect, useRef, useSyncExternalStore, useId, useState, type ReactNode} from 'react';
import {DEFAULT_APPEARANCE, getPair, PAIRS, THEMES, type Finish, type FontPairId, type Motion, type ThemeId, type Background} from './preferences.js';
import {createAppearanceStore, DEFAULT_SNAPSHOT, type AppearanceAdapter} from './store.js';
import {startLiquid, type LiquidConfig} from './liquid.js';
import {TopographyBackdrop} from './topography';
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

// The lesson presenter has an existing native top-layer dialog. A single
// owned backdrop follows that shell, rather than starting a second renderer.
function LiquidBackdrop({ready, config}:{ready:boolean;config:LiquidConfig}) {
  const anchor=useRef<HTMLSpanElement>(null);
  const canvas=useRef<HTMLCanvasElement|null>(null);
  const current=useRef(config);
  const sync=useRef<()=>void>(()=>{});
  useLayoutEffect(()=>{
    current.current=config;
    sync.current();
  },[config]);
  useLayoutEffect(()=>{
    const home=anchor.current;
    if(!home)return;
    const target=document.createElement('canvas');
    target.className='tas-liquid';target.setAttribute('data-tas-liquid','');target.setAttribute('aria-hidden','true');
    target.dataset.running='false';target.dataset.engine='pending';
    home.append(target);canvas.current=target;
    return ()=>{target.remove();canvas.current=null;};
  },[]);
  useEffect(()=>{
    const target=canvas.current, home=anchor.current;
    if(!ready||!target||!home)return;
    target.dataset.engine='pending';
    const process=startLiquid(target,document.body);
    const apply=()=>{
      const dialog=document.querySelector<HTMLDialogElement>('dialog.tas-react-lesson-dialog[open]');
      const shell=dialog?.querySelector<HTMLElement>('.tas-react-lesson-shell');
      const view=shell?.querySelector<HTMLElement>('.tas-react-lesson-area')?.dataset.workspaceView;
      if(shell&&view){
        const moved=target.parentElement!==shell;
        if(moved)shell.prepend(target);
        // One static paint throughout a lesson: audio/call and board ownership survive all four tabs.
        process.set({...current.current,active:true,enabled:false},moved);
      } else {
        const moved=target.parentElement!==home;
        if(moved)home.append(target);
        process.set(current.current,moved);
      }
    };
    sync.current=apply;
    document.addEventListener('tas:lesson-backdrop-change',apply);
    apply();
    return ()=>{
      document.removeEventListener('tas:lesson-backdrop-change',apply);
      sync.current=()=>{};
      process.dispose();
      if(canvas.current===target&&home.isConnected&&target.parentElement!==home)home.append(target);
      target.dataset.engine='pending';
    };
  },[ready]);
  return <span ref={anchor} className="tas-liquid-anchor" aria-hidden="true"/>;
}

function AppearanceFrame({children, className='', backgroundActive, mirrorPortalTheme, scopeEpoch}:{children:ReactNode;className?:string;backgroundActive:boolean;mirrorPortalTheme:boolean;scopeEpoch:number}) {
  const {appearance:a,accountBound}=useAppearance();
  const frame=useRef<HTMLDivElement>(null);
  useEffect(()=>accountBound&&frame.current?installActionTooltips(frame.current.ownerDocument):undefined,[accountBound]);
  useLayoutEffect(()=>{
    if (mirrorPortalTheme&&accountBound&&frame.current) return installAppearancePortalTheme(frame.current);
  },[mirrorPortalTheme,accountBound]);
  const reduced=useSyncExternalStore(subscribeReduced,readReduced,readReducedServer);
  const typography=getPair(a.fontPairId,a.themeId);
  // One owner above route outlet. No change event remounts forms or route state.
  const active=accountBound&&backgroundActive, allowMotion=!reduced&&a.motion!=='paused', enabled=active&&allowMotion&&a.background!=='plain';
  return <div
    ref={frame}
    className={className}
    data-tas-appearance=""
    data-tas-data-scope={scopeEpoch}
    data-appearance-bound={accountBound?'true':'false'}
    data-theme-id={a.themeId}
    data-font-pair-id={a.fontPairId}
    data-type-heading={typography.heading}
    data-type-body={typography.body}
    data-finish={a.finish}
    data-background={a.background}
    data-motion={a.motion}
    data-motion-effective={enabled?'on':'off'}
    data-ui-motion-effective={accountBound&&allowMotion?'on':'off'}
    data-background-active={active?'true':'false'}
  >
    {a.background==='liquid'&&<LiquidBackdrop ready={accountBound} config={{themeId:a.themeId,enabled,active}}/>}
    {accountBound&&a.background==='topography'&&<TopographyBackdrop enabled={enabled} active={active} theme={a.themeId}/>}
    {children}
  </div>;
}

export type AppearanceProviderProps = Readonly<{
  accountId?: string|null;
  // Only an opaque revision of this identity is emitted to the DOM.
  scopeIdentity?: string;
  adapter?: AppearanceAdapter;
  children: ReactNode;
  className?: string;
  // Pass false for canvas editors/calls; the existing route retains ownership.
  backgroundActive?: boolean;
  // Only for the admitted root whose engines mount native dialogs under body.
  mirrorPortalTheme?: boolean;
}>;
export function AppearanceProvider({accountId, scopeIdentity, adapter, className, children, backgroundActive=true, mirrorPortalTheme=false}: AppearanceProviderProps) {
  const [store]=useState(createAppearanceStore);
  const identity=scopeIdentity??accountId??null;
  const scope=useRef({identity,epoch:0});
  if(scope.current.identity!==identity)scope.current={identity,epoch:scope.current.epoch+1};
  useLayoutEffect(()=>store.bind(accountId,adapter),[store,accountId,adapter]);
  return <StoreContext.Provider value={store}>
    <AppearanceFrame scopeEpoch={scope.current.epoch} className={className} backgroundActive={backgroundActive} mirrorPortalTheme={mirrorPortalTheme}>{children}</AppearanceFrame>
  </StoreContext.Provider>;
}

export function AppearanceControl({className=''}:{className?:string}) {
  const {appearance,accountBound,update}=useAppearance();
  const [open,setOpen]=useState(false);
  const titleId=useId(), dialogId=useId();
  const selectedTheme=THEMES.find(theme=>theme.id===appearance.themeId)??THEMES[0];
  const selectedPair=getPair(appearance.fontPairId,appearance.themeId);
  const control=useRef<HTMLButtonElement>(null), dialog=useRef<HTMLDialogElement>(null);
  // The dialog stays mounted for CSS-only visual exit. Restore native
  // semantics/focus now, not after that transition, and ignore stale close
  // events when the same dialog was already reopened.
  const finishClose=()=>{
    const node=dialog.current;if(!node||node.open)return;
    node.inert=true;node.setAttribute('aria-hidden','true');setOpen(false);
    if(control.current&&!control.current.disabled)control.current.focus({preventScroll:true});
  };
  const close=()=>{const node=dialog.current;if(node?.open){if(node.closest('[data-tas-appearance]')?.getAttribute('data-tas-motion-input')!=='pointer')node.dataset.tasDrawerMotion='';node.close();}finishClose();};
  useEffect(()=>{
    if(!accountBound&&dialog.current?.open)close();
  },[accountBound]);
  const handleOpen=()=>{
    if(!accountBound||!dialog.current||dialog.current.open)return;
    dialog.current.inert=false;dialog.current.removeAttribute('aria-hidden');
    dialog.current.dataset.tasDrawerMotion=dialog.current.closest("[data-tas-appearance]")?.getAttribute("data-tas-motion-input")==="pointer"?"slide":"";
    dialog.current.showModal();
    dialog.current.style.setProperty("--tas-form-drawer-travel",dialog.current.offsetWidth+"px");
    setOpen(true);
  };
  return <>
    <button className={`tas-appearance-control ${className}`} type="button" aria-label="Оформление" aria-haspopup="dialog" aria-controls={dialogId} aria-expanded={open} onClick={handleOpen} disabled={!accountBound} title="Оформление"><Icon name="appearance" kind="nav"/><span>Оформление</span></button>
    <dialog ref={dialog} id={dialogId} data-tas-form-drawer="" className="tas-appearance-dialog" aria-labelledby={titleId} aria-hidden={!open||undefined}
      onKeyDownCapture={()=>{if(dialog.current)finishFormDrawerEntrance(dialog.current);}}
      onCancel={event=>{event.preventDefault();close();}} onClose={finishClose}>
      <div className="tas-appearance-header"><FormHeading icon="appearance" title="Оформление" id={titleId}/>
       <button className="tas-appearance-close" type="button" aria-label="Закрыть" onClick={close}>×</button></div>
      <div className="tas-appearance-preview">
       <span className="tas-appearance-sample" style={{background:selectedTheme.sample}} aria-hidden="true"/>
       <div><p>Учиться и развиваться</p><span>{selectedPair.titleFont} / {selectedPair.textFont}</span></div>
      </div>
      <div className="tas-appearance-fields">
       <label>Цветовая тема<TasSelect value={appearance.themeId} onChange={event=>update({themeId:event.target.value as ThemeId})}>
        {THEMES.map(theme=><option key={theme.id} value={theme.id}>{theme.label}</option>)}
       </TasSelect></label>
       <label>Шрифты<TasSelect value={appearance.fontPairId} onChange={event=>update({fontPairId:event.target.value as FontPairId})}>
        <option value="auto">Как в теме</option>
        {PAIRS.map(pair=><option key={pair.id} value={pair.id}>{pair.titleFont} / {pair.textFont}</option>)}
       </TasSelect></label>
       <label>Отделка<TasSelect value={appearance.finish} onChange={event=>update({finish:event.target.value as Finish})}>
        <option value="glass">Матовое стекло</option><option value="marble">Мрамор</option>
       </TasSelect></label>
       <label>Фон<TasSelect value={appearance.background} onChange={event=>update({background:event.target.value as Background})}>
        <option value="topography">Топография</option><option value="liquid">Жидкое зеркало</option><option value="plain">Однотонный</option>
       </TasSelect></label>
       <label>Движение<TasSelect value={appearance.motion} onChange={event=>update({motion:event.target.value as Motion})}>
        <option value="system">Как в системе</option><option value="on">Движение включено</option><option value="paused">На паузе</option>
       </TasSelect></label>
      </div>
      <div className="tas-appearance-footer">
       <button className="tas-appearance-reset" type="button" onClick={()=>update(DEFAULT_APPEARANCE)}>Сбросить оформление</button>
       <button className="tas-appearance-done" type="button" onClick={close}>Готово</button>
      </div>
    </dialog>
  </>;
}
