import {createRoot} from 'react-dom/client';
import {useState,useRef} from 'react';
import {TasSelect} from '../src/cabinet/shared/TasSelect';
import '../src/appearance/tokens.css';
function Fixture(){
 const [controlled,setControlled]=useState('first'),[seen,setSeen]=useState(''),[payload,setPayload]=useState(''),dialog=useRef<HTMLDialogElement>(null);
 return <main data-tas-appearance data-theme-id="pearl" style={{padding:18,minHeight:'95vh',background:'var(--tas-canvas)',color:'var(--tas-ink)'}}>
 <button onClick={()=>dialog.current?.showModal()}>Открыть форму</button>
 <form onSubmit={event=>{event.preventDefault();setPayload(JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))));}}>
 <label>Формат<TasSelect name="format" value={controlled} onChange={event=>{setControlled(event.currentTarget.value);setSeen(event.currentTarget.value)}}><option value="first">Первый</option><option value="group">Групповой</option><option value="disabled" disabled>Закрытый</option><option value="individual">Индивидуальный</option></TasSelect></label>
 <label>Ученик<TasSelect name="member" defaultValue="" required><option value="">Не выбран</option>{Array.from({length:105},(_,i)=><option key={i} value={'s'+i}>Ученик {i}</option>)}</TasSelect></label>
 <fieldset disabled><label>Заблокирован<TasSelect name="blocked"><option value="blocked">Недоступно</option></TasSelect></label></fieldset>
 <button type="submit">Сохранить</button><button type="reset">Сброс</button>
 </form><output id="seen">{seen}</output><output id="payload">{payload}</output>
 <dialog ref={dialog} aria-label="Форма" style={{width:'min(300px,85vw)',height:'min(450px,70dvh)',overflow:'auto',background:'var(--tas-dialog)',color:'var(--tas-ink)'}}>
 <button type="button" onClick={()=>dialog.current?.close()}>Закрыть форму</button><div style={{height:220}}/>
 <label>Выбор<TasSelect defaultValue="s4">{Array.from({length:30},(_,i)=><option key={i} value={'s'+i}>Вариант {i}</option>)}</TasSelect></label>
 </dialog>
 </main>
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
