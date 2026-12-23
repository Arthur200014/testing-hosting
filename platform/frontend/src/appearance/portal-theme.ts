// Theme native dialogs mounted directly by the current lesson/media engines.
const FRAME = '[data-tas-appearance][data-appearance-bound="true"]';
const TOKENS = [
  '--tas-canvas', '--tas-ink', '--tas-soft', '--tas-muted', '--tas-accent', '--tas-focus',
  '--tas-line', '--tas-surface-edge', '--tas-glass', '--tas-surface', '--tas-surface-soft',
  '--tas-rail', '--tas-shadow', '--tas-field', '--tas-field-hover', '--tas-dialog',
  '--tas-overlay', '--tas-selected', '--tas-primary', '--tas-primary-active', '--tas-primary-ink',
  '--tas-glint', '--tas-ok', '--tas-ok-bg', '--tas-wait', '--tas-wait-bg',
  '--tas-late', '--tas-late-bg', '--tas-review', '--tas-review-bg',
  '--tas-space-1', '--tas-space-2', '--tas-space-3', '--tas-space-4', '--tas-space-5', '--tas-space-6',
  '--tas-radius-control', '--tas-radius-panel', '--tas-radius-action', '--tas-target',
  '--tas-font', '--tas-font-heading', '--tas-surface-texture', 'color-scheme',
] as const;
const ATTRIBUTES = ['data-appearance-bound', 'data-theme-id', 'data-type-heading', 'data-type-body', 'data-finish'];

/** Use a cabinet mount, or its appearance frame; do not observe route DOM, frames or canvas. */
export function installAppearancePortalTheme(host:HTMLElement, target=host.ownerDocument.body):()=>void {
  const view=host.ownerDocument.defaultView;
  if (!view||!target||host===target) return ()=>{};
  const {style}=target;
  type Token=typeof TOKENS[number];
  const previous=new Map<Token,{value:string;priority:string}>();
  const restore=()=>{
    for (const [key,{value,priority}] of previous) {
      if (value) style.setProperty(key,value,priority); else style.removeProperty(key);
    }
    previous.clear();
  };
  let frame:HTMLElement|null=null;
  const sync=()=>{
    if (!frame?.matches(FRAME)) {restore();return;}
    const source=view.getComputedStyle(frame);
    // Read every value before writing; there is no per-frame style sampling or reflow.
    const values=TOKENS.map(key=>[key,source.getPropertyValue(key).trim()] as const);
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
