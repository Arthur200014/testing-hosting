import {useLayoutEffect,useRef,useState} from 'react';
import {ScheduleDateField,ScheduleTimeField} from '../../shared/ScheduleDateTime';

type Props={label:string;value?:string;onChange:(value:string)=>void;min?:string;required?:boolean};
const parts=(value?:string)=>[value?.slice(0,10)??'',value?.slice(11,16)??''] as const;
/** Present local wall time in the existing TAS calendar/time controls; retain
 * native datetime-local validation and exact canonical string for submission. */
export function HomeworkDateTimeField({label,value,onChange,min,required}:Props){
 const [[day,time],setParts]=useState(parts(value)),[error,setError]=useState('');
 const last=useRef(value),group=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{if(value!==last.current){last.current=value;setParts(parts(value));setError('')}},[value]);
 function change(d:string,t:string){setParts([d,t]);setError('');const next=d&&t?d+'T'+t:'';last.current=next;onChange(next)}
 return <div ref={group} className="tdz-local-date-time" role="group" aria-label={label} onInvalidCapture={event=>{
  event.preventDefault();setError(min?'Укажите допустимую дату и время сдачи.':'Укажите дату и время.');
  const target=event.target as HTMLInputElement;
  if(target.type==='datetime-local'){(group.current?.querySelector<HTMLButtonElement>('[data-schedule-date-field] button'))?.focus();}
  else target.focus();
 }}>
  <span>{label}</span>
  <div className="tdz-local-date-parts">
   <ScheduleDateField label="Дата" value={day} min={min?.slice(0,10)} required={required||!!time} onChange={d=>change(d,time)}/>
   <ScheduleTimeField label="Время" value={time} required={required||!!day||!!time} onChange={t=>change(day,t)}/>
  </div>
  <input className="tdz-sr-only" aria-hidden="true" tabIndex={-1} type="datetime-local" value={day&&time?day+'T'+time:''} min={min} required={required||!!day||!!time} onChange={()=>{}}/>
  {!required&&(day||time)&&<button type="button" className="tdz-date-clear" onClick={()=>change('','')}>Очистить дату</button>}
  {error&&<span role="alert">{error}</span>}
 </div>;
}
