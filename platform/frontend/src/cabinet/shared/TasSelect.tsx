import {Children, isValidElement, forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import type {ReactNode, SelectHTMLAttributes, KeyboardEvent, ReactElement, CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {finishFormDrawerEntrance,visualMotionAllowed} from './visual-motion';
import './tas-select.css';

type Choice={value:string;label:string;disabled:boolean};
type OptionProps={value?:string|number;disabled?:boolean;children?:ReactNode};
function optionText(node:ReactNode):string {
  return Children.toArray(node).map(child=>typeof child==='string'||typeof child==='number'?String(child):isValidElement(child)?optionText((child.props as {children?:ReactNode}).children):'').join('');
}
function choicesFrom(children:ReactNode):Choice[]{
  return Children.toArray(children).flatMap(child=>{
    if(!isValidElement(child))return [];
    const el=child as ReactElement<OptionProps>;
    if(el.type==='optgroup')return choicesFrom(el.props.children).map(x=>({...x,disabled:x.disabled||!!el.props.disabled}));
    if(el.type!=='option')return choicesFrom(el.props.children);
    const label=optionText(el.props.children);
    return [{value:String(el.props.value??label),label,disabled:!!el.props.disabled}];
  });
}
const norm=(value:string)=>value.toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
type Props=SelectHTMLAttributes<HTMLSelectElement>&{renderLabel?:(label:string)=>ReactNode};
const MAX_ITEMS_BEFORE_SEARCH=12;

/**
 * Select-only combobox. A visually hidden native select remains the form's
 * successful control (submission, required validity, reset and onChange).
 * It never opens a system menu and focus requests are redirected to the trigger.
 */
export const TasSelect=forwardRef<HTMLSelectElement,Props>(function TasSelect(
 {children,renderLabel,value,defaultValue,onChange,onInvalid,autoFocus,disabled,required,className,id,style,'aria-label':explicitLabel,'aria-labelledby':labelledBy,'aria-describedby':describedBy,...props},ref){
 const uid=useId(),listId=uid+'-list',errorId=uid+'-error',hintId=uid+'-hint',triggerId=id?id+'-trigger':uid+'-trigger';
 const native=useRef<HTMLSelectElement|null>(null),trigger=useRef<HTMLButtonElement>(null),popup=useRef<HTMLDivElement>(null),highlight=useRef<HTMLSpanElement>(null),searchInput=useRef<HTMLInputElement>(null);
 const [selected,setSelected]=useState(String(value??defaultValue??'')),[open,setOpen]=useState(false),[active,setActive]=useState(''),[query,setQuery]=useState(''),[label,setLabel]=useState(explicitLabel||''),[invalid,setInvalid]=useState(false),[searchFocused,setSearchFocused]=useState(false);
 const [closing,setClosing]=useState(false),exitTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const [portal,setPortal]=useState<HTMLElement|null>(null),[placement,setPlacement]=useState<CSSProperties>({});
 const [side,setSide]=useState<'above'|'below'>('below');
 const typeahead=useRef({value:'',at:0}), controlledValue=useRef(value);controlledValue.current=value;
 const options=choicesFrom(children), current=String(value??selected), visible=options.filter(x=>!query||norm(x.label).includes(norm(query))), searchable=options.length>MAX_ITEMS_BEFORE_SEARCH;
 const connect=useCallback((el:HTMLSelectElement|null)=>{
   native.current=el;
   if(typeof ref==='function')ref(el);else if(ref)ref.current=el;
 },[ref]);
 const syncNative=()=>{if(native.current){setSelected(native.current.value);setInvalid(!native.current.validity.valid);}};
 useLayoutEffect(()=>{
   const el=native.current;
   if(!el)return;
   setSelected(el.value);
   if(!explicitLabel&&!labelledBy){
     const owner=el.labels?.[0]??trigger.current?.closest('label');
     if(owner){
       const clone=owner.cloneNode(true) as HTMLElement;clone.querySelectorAll('.tas-select,.tas-select-popup').forEach(x=>x.remove());
       setLabel(clone.textContent?.trim()||'Выберите вариант');
     }
   }
 },[value,defaultValue,children,explicitLabel,labelledBy]);
 useEffect(()=>{
   const el=native.current,form=el?.form;
   const reset=()=>{setTimeout(()=>{if(el&&controlledValue.current!==undefined)el.value=String(controlledValue.current);syncNative();setInvalid(false);setOpen(false);setClosing(false);});};
   form?.addEventListener('reset',reset);
   return ()=>form?.removeEventListener('reset',reset);
 },[]);
 useEffect(()=>{if(autoFocus)trigger.current?.focus();},[autoFocus]);
 useEffect(()=>{if(disabled){setOpen(false);setClosing(false);}},[disabled]);
 const cancelExit=()=>{if(exitTimer.current!==null){clearTimeout(exitTimer.current);exitTimer.current=null;}setClosing(false);};
 const close=(focus=false)=>{
   // Focus and ARIA state change now. Any remaining layer is inert decoration.
   setOpen(false);setSearchFocused(false);
   if(focus)trigger.current?.focus({preventScroll:true});
   if(popup.current&&visualMotionAllowed(popup.current)){
     if(exitTimer.current!==null)clearTimeout(exitTimer.current);
     setClosing(true);exitTimer.current=setTimeout(()=>{exitTimer.current=null;setClosing(false);},90);
   }else cancelExit();
 };
 useLayoutEffect(()=>{
   if(!closing)return;const node=popup.current;if(!node)return;
   node.inert=true;
   const frame=node.closest('[data-tas-appearance]'),media=node.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)');
   const check=()=>{if(!visualMotionAllowed(node))cancelExit();};
   const observer=frame?new MutationObserver(check):null;
   observer?.observe(frame!,{attributes:true,attributeFilter:['data-ui-motion-effective','data-motion-effective']});media?.addEventListener('change',check);
   check();
   return ()=>{node.inert=false;observer?.disconnect();media?.removeEventListener('change',check);};
 },[closing]);
 useEffect(()=>()=>{if(exitTimer.current!==null)clearTimeout(exitTimer.current);},[]);
 const unavailable=()=>!!native.current?.matches(':disabled');
 const show=(initial=current)=>{
   if(disabled||unavailable()||options.length===0)return;
   const node=trigger.current;if(!node)return;
   finishFormDrawerEntrance(node);cancelExit();setQuery('');setActive(options.find(x=>x.value===initial&&!x.disabled)?.value??options.find(x=>!x.disabled)?.value??'');
   setPortal(node.closest('dialog[open]') as HTMLElement|null??node.closest('[data-tas-appearance]') as HTMLElement|null??node.ownerDocument.body);
   setOpen(true);
 };
 const choose=(choice:Choice)=>{
   const el=native.current;
   if(!el||choice.disabled||unavailable())return;
   if(el.value!==choice.value){
     el.value=choice.value;
     setSelected(choice.value);
     el.dispatchEvent(new Event('change',{bubbles:true}));
   }
   setInvalid(!el.validity.valid);close(true);
 };
 useLayoutEffect(()=>{
   if(!open)return;
   const node=trigger.current;if(!node)return;
   const view=node.ownerDocument.defaultView!;
   const position=()=>{
     const r=node.getBoundingClientRect(),vp=view.visualViewport;
     const top=vp?.offsetTop??0,left=vp?.offsetLeft??0,height=vp?.height??view.innerHeight,width=vp?.width??view.innerWidth;
     const bottom=top+height,pad=8,above=r.top-top-pad,below=bottom-r.bottom-pad;
     const desired=Math.min(360,(visible.length*44)+(searchable?58:10));
     const flip=below<Math.min(desired,220)&&above>below;
     setSide(flip?'above':'below');
     const space=Math.max(50,Math.min(360,flip?above:below));
     const w=Math.min(Math.max(r.width,220),width-2*pad);
     setPlacement({visibility:'visible',width:w,left:Math.min(Math.max(r.left,left+pad),left+width-w-pad),maxHeight:space,top:flip?undefined:r.bottom+4,bottom:flip?view.innerHeight-r.top+4:undefined});
   };
   position();view.addEventListener('resize',position);view.addEventListener('scroll',position,true);view.visualViewport?.addEventListener('resize',position);view.visualViewport?.addEventListener('scroll',position);
   return()=>{view.removeEventListener('resize',position);view.removeEventListener('scroll',position,true);view.visualViewport?.removeEventListener('resize',position);view.visualViewport?.removeEventListener('scroll',position);};
 },[open,visible.length,searchable]);
 useEffect(()=>{
   if(!open)return;
   const doc=trigger.current?.ownerDocument;if(!doc)return;
   const outside=(e:PointerEvent)=>{if(!trigger.current?.contains(e.target as Node)&&!popup.current?.contains(e.target as Node))close();};
   const focusOutside=(e:FocusEvent)=>{if(!trigger.current?.contains(e.target as Node)&&!popup.current?.contains(e.target as Node))close();};
   doc.addEventListener('pointerdown',outside,true);doc.addEventListener('focusin',focusOutside,true);
   return()=>{doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('focusin',focusOutside,true);};
 },[open]);
 const activeIndex=visible.findIndex(x=>x.value===active);
 useLayoutEffect(()=>{
   if(!open)return;
   if(activeIndex<0){if(highlight.current)delete highlight.current.dataset.positioned;return;}
   const option=popup.current?.querySelector<HTMLElement>('[data-active=true]'), list=option?.parentElement, marker=highlight.current;
   if(option&&list){
     // A single, non-interactive highlight moves between actual rows (the
     // Animate UI menu pattern), without animating or duplicating the options.
     // Use offset geometry, unaffected by entrance transforms and scrolling.
     const sync=()=>{if(marker){marker.style.setProperty('--tas-option-y',`${option.offsetTop}px`);marker.style.setProperty('--tas-option-height',`${option.offsetHeight}px`);marker.dataset.positioned='true';}};
     sync();
     const top=option.offsetTop,bottom=top+option.offsetHeight;
     if(top<list.scrollTop)list.scrollTop=top;
     else if(bottom>list.scrollTop+list.clientHeight)list.scrollTop=bottom-list.clientHeight;
     const observer=new ResizeObserver(sync);observer.observe(option);observer.observe(list);
     return()=>observer.disconnect();
   }else if(marker){delete marker.dataset.positioned;}
 },[open,activeIndex,query]);
 function key(event:KeyboardEvent<HTMLElement>,inSearch=false){
   if(unavailable())return;
   const key=event.key, candidates=visible.filter(x=>!x.disabled), highlighted=candidates.find(x=>x.value===active);
   if(key==='Escape'&&open){event.preventDefault();event.stopPropagation();close(true);return;}
   if(key==='Tab'&&open){
     if(!inSearch&&!event.shiftKey&&searchable){event.preventDefault();searchInput.current?.focus();return;}
     // The portal is at the end of the dialog/frame, not beside the control.
     // Restore the trigger synchronously then allow the native sequential focus
     // algorithm to advance from it (including modal focus containment).
     if(inSearch)trigger.current?.focus({preventScroll:true});
     close();return;
   }
   if(inSearch&&(['Home','End','ArrowLeft','ArrowRight'].includes(key)||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey))return;
   if(['ArrowDown','ArrowUp','Home','End'].includes(key)){
     event.preventDefault();
     if(!open){show(key==='End'?options.filter(x=>!x.disabled).at(-1)?.value:key==='Home'?options.find(x=>!x.disabled)?.value:current);return;}
     const i=candidates.findIndex(x=>x.value===active);
     const next=key==='Home'?0:key==='End'?candidates.length-1:key==='ArrowUp'?Math.max(0,i-1):Math.min(candidates.length-1,i+1);
     if(candidates[next])setActive(candidates[next].value);return;
   }
   if(key==='Enter'||(key===' '&&!inSearch)){
     event.preventDefault();
     if(!open)show();else if(highlighted)choose(highlighted);return;
   }
   
   if(!inSearch&&key.length===1&&!event.ctrlKey&&!event.altKey&&!event.metaKey){
     event.preventDefault();
     const now=Date.now();const buffer=now-typeahead.current.at<750?typeahead.current.value+key:key;
     typeahead.current={value:buffer,at:now};
     const repeated=buffer.length>1&&[...norm(buffer)].every(x=>x===norm(key));
     const needle=norm(repeated?key:buffer),i=candidates.findIndex(x=>x.value===(open?active:current));
     const ordered=repeated?[...candidates.slice(i+1),...candidates.slice(0,i+1)]:candidates;
     const match=ordered.find(x=>norm(x.label).startsWith(needle))??ordered.find(x=>norm(x.label).startsWith(norm(key)));
     if(match){if(!open)show(match.value);else setActive(match.value);}
   }
 }
 const display=options.find(x=>x.value===current)?.label??options[0]?.label??'Нет вариантов';
 return <span className={'tas-select'+(className?' '+className:'')} style={style}>
   <select {...props} className="tas-select-proxy" id={id} ref={connect} value={value} defaultValue={defaultValue} disabled={disabled} required={required} tabIndex={-1} aria-hidden="true"
     onFocus={()=>trigger.current?.focus({preventScroll:true})} onChange={event=>{setSelected(event.currentTarget.value);setInvalid(!event.currentTarget.validity.valid);onChange?.(event);}} onInvalid={event=>{event.preventDefault();setInvalid(true);trigger.current?.focus();onInvalid?.(event);}}>{children}</select>
   <button ref={trigger} id={triggerId} type="button" className="tas-select-trigger" role="combobox" aria-haspopup="listbox" aria-expanded={open}
     aria-label={explicitLabel||(!labelledBy?label||'Выберите вариант':undefined)} aria-labelledby={labelledBy} aria-describedby={[describedBy,invalid?errorId:undefined,searchable?hintId:undefined].filter(Boolean).join(' ')||undefined} aria-controls={open?listId:undefined}
     aria-activedescendant={open&&!searchFocused&&activeIndex>=0?listId+'-'+activeIndex:undefined} aria-required={required||undefined} aria-invalid={invalid||undefined} disabled={disabled||!options.length}
     onClick={()=>open?close(true):show()} onKeyDown={event=>key(event)}>
     <span className="tas-select-value"><span key={display} className="tas-select-current" style={renderLabel?{whiteSpace:'normal',overflow:'visible'}:undefined}>{renderLabel?renderLabel(display):display}</span></span><svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>
   </button>
   {searchable&&<span id={hintId} className="tas-select-hint">Откройте список и нажмите Tab для поиска.</span>}
   {invalid&&<span id={errorId} role="alert" className="tas-select-error">Выберите допустимый вариант.</span>}
   {(open||closing)&&portal&&createPortal(<div ref={popup} className="tas-select-popup" data-visual-state={open?'open':'closing'} data-side={side} aria-hidden={!open||undefined} style={{visibility:'hidden',...placement}}>
     {searchable&&<input ref={searchInput} className="tas-select-search" type="search" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-haspopup="listbox" aria-label="Поиск вариантов" aria-controls={listId} aria-activedescendant={activeIndex>=0?listId+'-'+activeIndex:undefined} placeholder="Поиск вариантов" tabIndex={-1} onFocus={()=>setSearchFocused(true)} onBlur={()=>setSearchFocused(false)} value={query} onChange={event=>{const text=event.target.value;setQuery(text);setActive(options.find(x=>!x.disabled&&norm(x.label).includes(norm(text)))?.value??'');}} onKeyDown={event=>key(event,true)}/>}
     <div id={listId} role="listbox" aria-label={explicitLabel||label||'Варианты'} className="tas-select-list">
       <span ref={highlight} className="tas-select-highlight" aria-hidden="true"/>
       {visible.map((choice,i)=><div id={listId+'-'+i} key={choice.value} role="option" data-value={choice.value} aria-selected={choice.value===current} aria-disabled={choice.disabled||undefined} data-active={choice.value===active}
         className="tas-select-option" onPointerMove={()=>{if(!choice.disabled)setActive(choice.value);}} onMouseDown={event=>event.preventDefault()} onClick={()=>choose(choice)}><span style={renderLabel?{minWidth:0,flex:1}:undefined}>{renderLabel?renderLabel(choice.label):choice.label}</span><svg aria-hidden="true" className="tas-select-mark" width="17" height="17" viewBox="0 0 16 16" data-checked={choice.value===current}><path pathLength="1" d="m3.3 8.3 3.1 3.1 6.3-6.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></div>)}
       {!visible.length&&<p role="status" className="tas-select-empty">Ничего не найдено</p>}
     </div>
   </div>,portal)}
 </span>;
});
