// Theme native dialogs mounted directly by the current lesson/media engines.
const FRAME = '[data-tas-appearance][data-appearance-bound="true"]';
const ATTRIBUTES = ['data-appearance-bound', 'data-theme-id', 'data-type-heading', 'data-type-body', 'data-finish'];

/** Use a cabinet mount, or its appearance frame; do not observe route DOM, frames or canvas. */
export function installAppearancePortalTheme(host:HTMLElement, target=host.ownerDocument.body):()=>void {
  const view=host.ownerDocument.defaultView;
  if (!view||!target||host===target) return ()=>{};
  const {style}=target;
  const previous=new Map<string,{value:string;priority:string}>();
  const restore=()=>{
    for (const [key,{value,priority}] of previous) {
      if (value) style.setProperty(key,value,priority); else style.removeProperty(key);
    }
    previous.clear();
  };
  let frame:HTMLElement|null=null;
  const sync=()=>{
    if (!frame?.matches(FRAME)) {restore();return;}
    // Restore before snapshotting so previously mirrored body declarations cannot
    // be inherited back into the frame after a token has been removed.
    restore();
    const source=view.getComputedStyle(frame);
    // Enumerate the actual scoped design system, not a second hand-maintained
    // registry. Do not copy unrelated CSS custom properties from the account.
    const keys=Array.from(source).filter(key=>key.startsWith('--tas-'));
    const values=[...keys,'color-scheme'].map(key=>[key,source.getPropertyValue(key).trim()] as const);
    for (const [key,value] of values) {
      if (!value) continue;
      if (!previous.has(key)) previous.set(key,{value:style.getPropertyValue(key),priority:style.getPropertyPriority(key)});
      if (style.getPropertyValue(key)!==value||style.getPropertyPriority(key)) style.setProperty(key,value);
    }
  };
  const attributes=new MutationObserver(sync);
  const connect=()=>{
    const next=host.hasAttribute('data-tas-appearance')?host:host.querySelector<HTMLElement>('[data-tas-appearance]');
    if (frame!==next) {
      attributes.disconnect();
      frame=next;
      if (frame) attributes.observe(frame,{attributes:true,attributeFilter:ATTRIBUTES});
    }
    sync();
  };
  const children=new MutationObserver(connect);
  if (!host.hasAttribute('data-tas-appearance')) children.observe(host,{childList:true});
  connect();
  return ()=>{children.disconnect();attributes.disconnect();restore();};
}
