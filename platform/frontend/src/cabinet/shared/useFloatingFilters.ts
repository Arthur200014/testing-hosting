import {useCallback,useEffect,useLayoutEffect,useRef,type KeyboardEvent} from 'react';
export function useFloatingFilters(open:boolean,setOpen:(open:boolean)=>void,maxWidth?:number){
 const anchor=useRef<HTMLDivElement|null>(null),toggle=useRef<HTMLButtonElement>(null);
 useLayoutEffect(()=>{
   const media=maxWidth===undefined?null:window.matchMedia(`(max-width:${maxWidth}px)`);
   const sync=()=>{if(anchor.current)anchor.current.dataset.floating=String(media?.matches??true);};
   sync();media?.addEventListener('change',sync);return()=>media?.removeEventListener('change',sync);
 },[maxWidth]);
 const attach=useCallback((node:HTMLDivElement|null)=>{anchor.current=node;if(node)node.dataset.floating=String(maxWidth===undefined||window.matchMedia(`(max-width:${maxWidth}px)`).matches);},[maxWidth]);
 const close=(restore=false)=>{setOpen(false);if(restore)toggle.current?.focus({preventScroll:true});};
 useEffect(()=>{
   if(!open)return;
   const media=maxWidth===undefined?null:window.matchMedia(`(max-width:${maxWidth}px)`);
   const outside=(event:Event)=>{
     if(media&&!media.matches)return;
     const target=event.target;
     if(target instanceof Element&&!anchor.current?.contains(target)&&!target.closest('.tas-select-popup,dialog[open]'))close();
   };
   document.addEventListener('pointerdown',outside,true);
   document.addEventListener('focusin',outside,true);
   return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outside,true);};
 },[open,maxWidth]);
 const onKeyDown=(event:KeyboardEvent)=>{
   if(event.key==='Escape'&&open&&(maxWidth===undefined||window.matchMedia(`(max-width:${maxWidth}px)`).matches)&&!event.defaultPrevented){event.preventDefault();close(true);}
 };
 return {anchor:attach,toggle,onKeyDown};
}
