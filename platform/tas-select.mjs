// A select-only combobox. The original select remains the only form value.
let sequence = 0;
const controls = new Set();
const enhanced = new WeakMap();
let opened = null;
let installed = false;
const selector = 'select:not([multiple]):not([size]),select:not([multiple])[size="1"]';
const make = (tag, cls) => Object.assign(document.createElement(tag), {className:cls});
const setAttr = (node, name, value) => { if(node.getAttribute(name)!==String(value)) node.setAttribute(name,String(value)); };
const disabled = option => option.disabled || option.parentElement?.tagName==='OPTGROUP' && option.parentElement.disabled;
const items = select => [...select.options].map((option,index)=>({option,index})).filter(({option})=>!option.hidden && !option.closest('optgroup[hidden]'));
function accessibleName(select) {
  if(select.getAttribute('aria-label')) return select.getAttribute('aria-label');
  const ids=select.getAttribute('aria-labelledby');
  if(ids) return ids.split(/\s+/).map(id=>document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(' ');
  return [...(select.labels||[])].map(label=>{
    const copy=label.cloneNode(true);
    copy.querySelectorAll('select,.tas-select-trigger,.tas-select-error,input,button,textarea').forEach(x=>x.remove());
    return copy.textContent.trim();
  }).filter(Boolean).join(' ') || select.name || 'Выберите вариант';
}
function sync(c) {
  const {select,trigger,label}=c;
  if(!select.isConnected) return;
  const value=select.selectedOptions[0]?.label || 'Выберите вариант';
  if(label.textContent!==value) label.textContent=value;
  const off=select.matches(':disabled');
  if(c.wrap.hidden!==select.hidden)c.wrap.hidden=select.hidden;
  if(trigger.tabIndex!==(off?-1:0)) trigger.tabIndex=off?-1:0;
  setAttr(trigger,'aria-disabled',off);
  setAttr(trigger,'aria-required',select.required);
  setAttr(trigger,'aria-label',accessibleName(select)+': '+value);
  const invalid=select.getAttribute('aria-invalid')==='true'||(c.invalid&&!select.validity.valid);
  if(invalid){setAttr(trigger,'aria-invalid','true');const message=select.validity.valueMissing?'Выберите вариант.':'Проверьте выбор.';if(c.error.textContent!==message)c.error.textContent=message;if(c.error.hidden)c.error.hidden=false;setAttr(trigger,'aria-describedby',c.error.id);}
  else {c.invalid=false;trigger.removeAttribute('aria-invalid');trigger.removeAttribute('aria-describedby');if(!c.error.hidden)c.error.hidden=true;}
  if(opened===c && (off || !select.getClientRects().length)) close();
}
function close() {
  const c=opened; if(!c) return;
  opened=null;
  setAttr(c.trigger,'aria-expanded','false');
  c.trigger.removeAttribute('aria-activedescendant');
  c.trigger.removeAttribute('aria-controls');
  if(typeof c.popup?.hidePopover==='function' && c.popup.matches(':popover-open')) c.popup.hidePopover();
  c.popup?.remove(); c.popup=null;
}
function position(c) {
  if(!c.trigger.isConnected || !c.trigger.getClientRects().length){close();return;}
  const rect=c.trigger.getBoundingClientRect(), v=window.visualViewport;
  const left=v?.offsetLeft||0, top=v?.offsetTop||0, width=v?.width||innerWidth, height=v?.height||innerHeight;
  const gap=6, pad=8, below=top+height-rect.bottom-gap-pad, above=rect.top-top-gap-pad;
  if(rect.bottom<top || rect.top>top+height){close();return;}
  const up=below<Math.min(220,above);
  const maxHeight=Math.max(48,Math.min(320,up?above:below));
  const popup=c.popup;
  const w=Math.min(width-2*pad,Math.max(252,rect.width));
  Object.assign(popup.style,{width:w+'px',maxHeight:maxHeight+'px',left:Math.max(left+pad,Math.min(rect.left,left+width-pad-w))+'px',top:'0px'});
  const h=popup.getBoundingClientRect().height;
  popup.style.top=Math.max(top+pad,up?rect.top-gap-h:rect.bottom+gap)+'px';
}
function highlight(c,index,scroll=true) {
  c.active=index;
  for(const node of c.popup.querySelectorAll('[role=option]')) node.classList.toggle('is-active',Number(node.dataset.index)===index);
  const node=c.popup.querySelector('[data-index="'+index+'"]');
  if(node){setAttr(c.trigger,'aria-activedescendant',node.id);if(scroll){const r=node.getBoundingClientRect(),p=c.popup.getBoundingClientRect();if(r.top<p.top)c.popup.scrollTop+=r.top-p.top;else if(r.bottom>p.bottom)c.popup.scrollTop+=r.bottom-p.bottom;}}
  else c.trigger.removeAttribute('aria-activedescendant');
}
function commit(c,index) {
  const option=c.select.options[index];
  if(!option || disabled(option) || option.hidden) return;
  const changed=c.select.selectedIndex!==index;
  c.select.selectedIndex=index;
  close();sync(c);
  if(changed){
    const {id,name,form}=c.select;const formId=form?.id;
    c.select.dispatchEvent(new Event('input',{bubbles:true}));
    c.select.dispatchEvent(new Event('change',{bubbles:true}));
    if(!c.select.isConnected)queueMicrotask(()=>{
      const owner=formId?document.getElementById(formId):document;
      const candidates=owner&&name?[...owner.querySelectorAll('select')].filter(s=>s.name===name):[];
      const replacement=id?document.getElementById(id):candidates.length===1?candidates[0]:null;
      if(replacement?.matches(selector)&&!replacement.matches(':disabled')){enhance(replacement);enhanced.get(replacement)?.trigger.focus({preventScroll:true});}
    });
  }
}
function open(c) {
  sync(c);
  if(c.select.matches(':disabled')) return;
  if(opened===c){close();return;}
  close();
  const popup=make('div','tas-select-popup');
  popup.id=c.id+'-list';
  popup.setAttribute('role','listbox');
  popup.setAttribute('aria-label',accessibleName(c.select));
  let group=null;
  const visible=items(c.select);
  for(const {option,index} of visible){
    const next=option.parentElement?.tagName==='OPTGROUP'?option.parentElement:null;
    if(next!==group && next){const title=make('div','tas-select-group');title.textContent=next.label;title.setAttribute('role','presentation');popup.append(title);}
    group=next;
    const row=make('div','tas-select-option');
    row.id=c.id+'-option-'+index;row.dataset.index=index;row.setAttribute('role','option');
    setAttr(row,'aria-selected',option.selected);setAttr(row,'aria-disabled',!!disabled(option));
    const text=make('span','tas-select-option-label');text.textContent=option.label;
    const tick=make('span','tas-select-tick');tick.setAttribute('aria-hidden','true');tick.textContent=option.selected?'✓':'';
    row.append(text,tick);
    row.addEventListener('pointermove',()=>{if(!disabled(option))highlight(c,index,false);});
    row.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();commit(c,index);});
    popup.append(row);
  }
  if(!visible.length){const empty=make('div','tas-select-empty');empty.textContent='Нет вариантов';popup.append(empty);}
  // Use the top layer when supported, including inside native dialogs.
  const host=c.trigger.closest('dialog[open]')||document.body;
  if(typeof popup.showPopover==='function') popup.setAttribute('popover','manual');
  host.append(popup);c.popup=popup;opened=c;
  if(typeof popup.showPopover==='function') popup.showPopover();
  popup.addEventListener('mousedown',e=>e.preventDefault());
  setAttr(c.trigger,'aria-expanded','true');setAttr(c.trigger,'aria-controls',popup.id);
  position(c);
  if(opened===c) highlight(c,visible.find(x=>x.option.selected&&!disabled(x.option))?.index??visible.find(x=>!disabled(x.option))?.index??-1);
}
function key(c,event) {
  const k=event.key, isOpen=opened===c;
  if(c.select.matches(':disabled')) return;
  if(k==='Escape' && isOpen){event.preventDefault();event.stopPropagation();close();return;}
  if(k==='Tab'){if(isOpen)close();return;}
  if(k==='Enter'||k===' '){
    event.preventDefault();event.stopPropagation();
    if(isOpen){if(c.active>=0)commit(c,c.active);else close();}else open(c);
    return;
  }
  if(['ArrowDown','ArrowUp','Home','End'].includes(k)){
    event.preventDefault();event.stopPropagation();
    if(!isOpen)open(c);
    if(opened!==c)return;
    const enabled=items(c.select).filter(x=>!disabled(x.option));if(!enabled.length)return;
    const i=enabled.findIndex(x=>x.index===c.active);
    let n=k==='Home'?0:k==='End'?enabled.length-1:k==='ArrowDown'?Math.min(enabled.length-1,i+1):Math.max(0,i<0?enabled.length-1:i-1);
    if(!isOpen && k==='ArrowDown' && c.select.selectedIndex<0)n=0;
    highlight(c,enabled[n].index);return;
  }
  if(k.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
    event.preventDefault();event.stopPropagation();
    if(!isOpen)open(c);
    if(opened!==c)return;
    const now=Date.now();c.typed=(now-c.typedAt<650?c.typed:'')+k.toLocaleLowerCase('ru');c.typedAt=now;
    const enabled=items(c.select).filter(x=>!disabled(x.option));
    const match=enabled.find(x=>x.option.label.trim().toLocaleLowerCase('ru').startsWith(c.typed));
    if(match)highlight(c,match.index);
  }
}
function enhance(select) {
  if(enhanced.has(select)||!select.matches(selector))return;
  const wrap=make('span','tas-select-wrap'),trigger=make('span','tas-select-trigger'),label=make('span','tas-select-value');
  const arrow=make('span','tas-select-chevron');arrow.setAttribute('aria-hidden','true');
  trigger.append(label,arrow);trigger.setAttribute('role','combobox');trigger.setAttribute('aria-haspopup','listbox');trigger.setAttribute('aria-expanded','false');trigger.dataset.tasSelectTrigger='';
  const c={select,trigger,label,wrap,id:'tas-select-'+(++sequence),typed:'',typedAt:0,invalid:false,error:make('span','tas-select-error')};
  c.error.id=c.id+'-error';c.error.hidden=true;c.error.setAttribute('role','alert');
  enhanced.set(select,c);controls.add(c);
  select.before(wrap);wrap.append(select,trigger,c.error);
  select.classList.add('tas-native-select');select.tabIndex=-1;select.setAttribute('aria-hidden','true');
  trigger.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();trigger.focus();open(c);});
  trigger.addEventListener('keydown',event=>key(c,event));
  trigger.addEventListener('focus',()=>sync(c));
  trigger.addEventListener('blur',()=>{if(opened===c)close();});
  select.addEventListener('focus',()=>{if(!select.matches(':disabled'))trigger.focus();});
  select.addEventListener('click',event=>{event.preventDefault();if(!select.matches(':disabled')){trigger.focus();if(opened!==c)open(c);}});
  select.addEventListener('invalid',event=>{event.preventDefault();c.invalid=true;sync(c);trigger.focus();});
  select.addEventListener('change',()=>{if(opened===c)close();sync(c);});select.addEventListener('input',()=>sync(c));
  sync(c);
}
function refresh() {
  for(const c of controls){if(!c.select.isConnected){if(opened===c)close();controls.delete(c);}else sync(c);}
  document.querySelectorAll(selector).forEach(enhance);
  if(opened)position(opened);
}
export function installTasSelects() {
  if(installed)return;installed=true;refresh();
  let queued=false;
  const queue=()=>{if(queued)return;queued=true;queueMicrotask(()=>{queued=false;refresh();});};
  const observer=new MutationObserver(records=>{
    if(opened&&records.some(r=>opened.select.contains(r.target)))close();
    if(records.some(r=>!r.target.closest?.('.tas-select-popup,.tas-select-trigger') && !(r.type==='childList'&&[...r.addedNodes,...r.removedNodes].every(n=>n.nodeType===1&&n.matches('.tas-select-popup')))))queue();
  });
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','selected','hidden','label','aria-invalid','required']});
  document.addEventListener('change',queue);document.addEventListener('reset',event=>{for(const c of controls)if(c.select.form===event.target)c.invalid=false;setTimeout(queue,0);});
  document.addEventListener('pointerdown',event=>{if(opened&&!opened.wrap.contains(event.target)&&!opened.popup.contains(event.target))close();},true);
  window.addEventListener('resize',()=>{if(opened)position(opened);});
  window.addEventListener('scroll',event=>{if(opened&&!opened.popup.contains(event.target))position(opened);},true);
  window.visualViewport?.addEventListener('resize',()=>{if(opened)position(opened);});
}
