import {useId,useLayoutEffect,useRef,useState,type CSSProperties,type KeyboardEvent} from 'react';
import {createPortal} from 'react-dom';
import {ActionIcon} from '../action-icon';
import {localDay} from './local-time';
import {finishFormDrawerEntrance} from './visual-motion';
import './tas-select.css';
import './schedule-date-time.css';

type FieldProps={label:string;value:string;onChange:(value:string)=>void;min?:string;max?:string;required?:boolean;disabled?:boolean;monthOnly?:boolean};
const iso=(date:Date)=>date.toISOString().slice(0,10);
const date=(day:string)=>new Date(day+'T12:00:00Z');
const valid=(day:string)=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(+date(day))&&iso(date(day))===day;
const shift=(day:string,delta:number)=>{const d=date(day);d.setUTCDate(d.getUTCDate()+delta);return iso(d);};
const monthShift=(day:string,delta:number)=>{const d=date(day.slice(0,7)+'-01');d.setUTCMonth(d.getUTCMonth()+delta);return iso(d);};
const monthFormat=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'});
const monthShort=new Intl.DateTimeFormat('ru-RU',{month:'short',timeZone:'UTC'});
const displayFormat=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const dateFormat=new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const weekday=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];

export function ScheduleDateField({label,value:raw,onChange,min,max,required,disabled,monthOnly=false}:FieldProps){
 const value=monthOnly&&raw?raw+"-01":raw;
 const trigger=useRef<HTMLButtonElement>(null),popup=useRef<HTMLDivElement>(null);
 const [open,setOpen]=useState(false),[active,setActive]=useState(''),[month,setMonth]=useState(''),[portal,setPortal]=useState<HTMLElement|null>(null),[placement,setPlacement]=useState<CSSProperties>({});
 const id=useId(),today=localDay(Date.now());
 const available=(day:string)=>valid(day)&&(!min||day>=min)&&(!max||day<=max);
 const clamp=(day:string)=>min&&day<min?min:max&&day>max?max:day;
 const choose=(day:string)=>{if(!available(day)||trigger.current?.matches(':disabled'))return;onChange(monthOnly?day.slice(0,7):day);close(true);};
 function close(focus=false){setOpen(false);if(focus)trigger.current?.focus({preventScroll:true});}
 function show(){
  if(disabled||trigger.current?.matches(':disabled'))return;
  const day=clamp(valid(value)?value:monthOnly?today.slice(0,7)+'-01':today),node=trigger.current;if(!node)return;finishFormDrawerEntrance(node);node.scrollIntoView({block:'nearest',inline:'nearest'});
  setPortal(node.closest<HTMLElement>('dialog[open]')??node.closest<HTMLElement>('[data-tas-appearance]')??node.ownerDocument.body);
  setActive(day);setMonth(day.slice(0,7)+'-01');setPlacement({visibility:'hidden'});setOpen(true);
 }
 const changeMonth=(delta:number)=>{
  const target=monthShift(month,delta*(monthOnly?12:1)),day=clamp(target);
  if(day.slice(0,7)!==target.slice(0,7))return;
  setMonth(target);setActive(day);
 };
 const move=(candidate:string)=>{
  const day=clamp(candidate);if(!available(day))return;
  setActive(day);setMonth(day.slice(0,7)+'-01');
 };
 useLayoutEffect(()=>{
  if(!open)return;const node=trigger.current;if(!node)return;
  const view=node.ownerDocument.defaultView!;
  const place=()=>{const r=node.getBoundingClientRect(),height=view.innerHeight,width=Math.min(344,view.innerWidth-16),top=Math.max(8,Math.min(r.top,height-8)),bottom=Math.max(8,Math.min(r.bottom,height-8)),above=top-8,below=height-bottom-8,flip=below<340&&above>below;setPlacement({width,visibility:'visible',left:Math.max(8,Math.min(r.left,view.innerWidth-width-8)),top:flip?undefined:bottom+4,bottom:flip?height-top+4:undefined,maxHeight:Math.max(0,(flip?above:below)-4)});};
  place();view.addEventListener('resize',place);view.addEventListener('scroll',place,true);view.visualViewport?.addEventListener('resize',place);
  const outside=(e:PointerEvent)=>{if(!node.contains(e.target as Node)&&!popup.current?.contains(e.target as Node))close();};
  const focusOutside=(e:FocusEvent)=>{if(!node.contains(e.target as Node)&&!popup.current?.contains(e.target as Node))close();};
  node.ownerDocument.addEventListener('pointerdown',outside,true);node.ownerDocument.addEventListener('focusin',focusOutside,true);
  return()=>{view.removeEventListener('resize',place);view.removeEventListener('scroll',place,true);view.visualViewport?.removeEventListener('resize',place);node.ownerDocument.removeEventListener('pointerdown',outside,true);node.ownerDocument.removeEventListener('focusin',focusOutside,true);};
 },[open]);
 useLayoutEffect(()=>{if(open&&placement.visibility==='visible'){const panel=popup.current,item=panel?.querySelector<HTMLButtonElement>('[data-schedule-day="'+active+'"]');if(panel&&item){item.focus({preventScroll:true});const r=item.getBoundingClientRect(),box=panel.getBoundingClientRect();if(r.top<box.top)panel.scrollTop-=box.top-r.top;else if(r.bottom>box.bottom)panel.scrollTop+=r.bottom-box.bottom;}}},[open,month,active,placement.visibility]);
 useLayoutEffect(()=>{if(disabled&&open)close();},[disabled,open]);
 const onKey=(e:KeyboardEvent<HTMLElement>)=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return;}
  if(e.key==='Tab'){if(!monthOnly)close(true);return;}
  if(monthOnly&&(e.key==='Delete'||e.key==='Backspace')){e.preventDefault();if(!trigger.current?.matches(':disabled')){onChange('');close(true)}return;}
  const offsets:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
  if(e.key in offsets){e.preventDefault();move(monthOnly?monthShift(active,Math.abs(offsets[e.key])===7?Math.sign(offsets[e.key])*3:offsets[e.key]):shift(active,offsets[e.key]));}
  else if(e.key==='Home'||e.key==='End'){e.preventDefault();const n=(date(active).getUTCDay()+6)%7;move(monthOnly?active.slice(0,4)+(e.key==='Home'?'-01-01':'-12-01'):shift(active,e.key==='Home'?-n:6-n));}
  else if(e.key==='PageUp'||e.key==='PageDown'){e.preventDefault();changeMonth((e.key==='PageUp'?-1:1)*(e.shiftKey?12:1));}
 };
 const first=month&&(monthOnly?month.slice(0,4)+'-01-01':shift(month,-((date(month).getUTCDay()+6)%7)));
 const nextMonth=month&&monthShift(month,1);
 return <div className="tsdf tas-select" data-schedule-date-field data-date-value={raw}><span className="tsdl">{label}</span>
  <button type="button" ref={trigger} className="tsdv tas-select-trigger" aria-label={label} aria-describedby={id+"-value"} aria-haspopup="dialog" aria-expanded={open} aria-controls={open?id:undefined} aria-invalid={required&&!available(value)||undefined} disabled={disabled} onClick={()=>open?close(true):show()}><span id={id+"-value"}>{valid(value)?(monthOnly?monthFormat:displayFormat).format(date(value)):monthOnly?'Все месяцы':'Выберите дату'}</span><ActionIcon name="calendar"/></button>
  {open&&portal&&first&&createPortal(<div ref={popup} id={id} role="dialog" aria-label={label+(monthOnly?': выбрать месяц':': выбрать дату')} className="tsdp tas-select-popup" style={placement} onKeyDown={onKey}>
   <div className="tsdh"><button type="button" aria-label={monthOnly?"Предыдущий год":"Предыдущий месяц"} disabled={!!min&&month<=min.slice(0,7)+'-01'} onClick={()=>changeMonth(-1)}>‹</button><strong aria-live="polite">{monthOnly?month.slice(0,4):monthFormat.format(date(month))}</strong><button type="button" aria-label={monthOnly?"Следующий год":"Следующий месяц"} disabled={!!max&&nextMonth>max.slice(0,7)+'-01'} onClick={()=>changeMonth(1)}>›</button></div>
   <div className="tsdg" data-month-grid={monthOnly||undefined} role="group" aria-label={monthOnly?"Месяцы года":"Дни месяца"}>{!monthOnly&&weekday.map(d=><span className="tsdw" key={d}>{d}</span>)}{Array.from({length:monthOnly?12:42},(_,i)=>{const day=monthOnly?monthShift(first,i):shift(first,i);return <button key={day} type="button" data-schedule-day={day} data-other={!monthOnly&&day.slice(0,7)!==month.slice(0,7)} aria-label={monthOnly?monthFormat.format(date(day)):day} title={(monthOnly?monthFormat:dateFormat).format(date(day))} aria-pressed={day===value} aria-current={(monthOnly?day.slice(0,7)===today.slice(0,7):day===today)?'date':undefined} tabIndex={active===day?0:-1} disabled={!available(day)} onFocus={()=>setActive(day)} onClick={()=>choose(day)}>{monthOnly?monthShort.format(date(day)):Number(day.slice(8))}</button>;})}</div>{monthOnly&&<button type="button" className="tsd-clear" onClick={()=>{if(!trigger.current?.matches(":disabled")){onChange("");close(true)}}}>Все месяцы</button>}
  </div>,portal)}
 </div>;
}

export function ScheduleTimeField({label,value,onChange,required,disabled}:FieldProps){
 const [text,setText]=useState(value);
 useLayoutEffect(()=>{setText(value);},[value]);
 return <label className="tsdf tas-select" data-schedule-time-field><span className="tsdl">{label}</span><input aria-label={label} type="text" inputMode="numeric" placeholder="00:00" autoComplete="off" maxLength={5} pattern="(?:[01][0-9]|2[0-3]):[0-5][0-9]" required={required} disabled={disabled} className="tsdv tas-select-trigger" value={text} onChange={e=>{const digits=e.target.value.replace(/\D/g,'').slice(0,4),next=digits.length>2?digits.slice(0,2)+':'+digits.slice(2):digits;setText(next);if(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(next))onChange(next);}}/></label>;
}
