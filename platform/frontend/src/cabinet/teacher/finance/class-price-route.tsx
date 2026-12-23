import {TasSelect} from '../../shared/TasSelect';
import {useState,useRef} from 'react';
import type {FormEvent} from 'react';
import type {PriceRow} from '../../../../../contracts/teacher-read.generated';
import type {FinanceWrite} from './finance-data';
export type PriceValues={priceAmount:string;priceCurrency:'RUB'|'EUR'|'USD';priceBasis:'lesson'|'month'};
export function classPriceCommand(row:PriceRow,values:PriceValues,restricted:boolean,canWrite:boolean):FinanceWrite{
 if(!restricted||!canWrite||row.isArchived||!['individual','group'].includes(row.kind))throw Error('Класс недоступен для изменения стоимости.');
 if(!Number.isInteger(row.revision)||row.revision<1)throw Error('Обновите стоимость перед изменением.');
 const amount=values.priceAmount===''?null:Number(values.priceAmount);
 if(amount!==null&&(!Number.isFinite(amount)||amount<0||amount>10000000||Math.abs(amount*100-Math.round(amount*100))>1e-4))throw Error('Проверьте сумму.');
 if(!['RUB','EUR','USD'].includes(values.priceCurrency)||!['lesson','month'].includes(values.priceBasis))throw Error('Выберите валюту и период.');
 return {kind:'classPrice:'+row.id,path:'finance/class-prices/'+row.kind+'/'+encodeURIComponent(row.id),mode:'direct',method:'PATCH',body:{expectedRevision:row.revision,priceAmount:amount,priceCurrency:amount===null?null:values.priceCurrency,priceBasis:amount===null?null:values.priceBasis},keys:['classPrices','classes','groups']};
}
export function ClassPricePanel({rows,labels,restricted,canWrite,write,refresh}:{rows:PriceRow[]|undefined;labels:ReadonlyMap<string,string>;restricted:boolean;canWrite:boolean;write:(c:FinanceWrite)=>Promise<unknown>;refresh:()=>Promise<void>}){
 const [page,setPage]=useState(1);
 if(!restricted)return null;
 if(!rows)return <section data-tas-surface className="tas-fin-panel"><h2>Стоимость занятий</h2><p role="status">Стоимость ещё не загружена.</p><button type="button" onClick={()=>void refresh()}>Повторить загрузку</button></section>;
 const pages=Math.max(1,Math.ceil(rows.length/8)),current=Math.min(page,pages);
 return <section data-tas-surface className="tas-fin-panel"><h2>Стоимость занятий</h2><p>{canWrite?'Изменение только стоимости, без доступа к составу класса.':'Только просмотр стоимости.'}</p>{rows.slice((current-1)*8,current*8).map(row=><ClassPriceRow key={row.kind+':'+row.id+':'+row.revision} row={row} label={labels.get(row.id)??(row.kind==='group'?'Групповой класс':'Индивидуальный класс')+' · '+row.id.slice(0,8)} restricted={restricted} canWrite={canWrite} write={write} refresh={refresh}/>)}{!rows.length&&<p>Нет доступных классов.</p>}{pages>1&&<nav aria-label="Страницы стоимости" className="tas-fin-controls"><button type="button" disabled={current===1} onClick={()=>setPage(current-1)}>Назад</button><span>{current} / {pages}</span><button type="button" disabled={current===pages} onClick={()=>setPage(current+1)}>Далее</button></nav>}</section>;
}
function ClassPriceRow({row,label,restricted,canWrite,write,refresh}:{row:PriceRow;label:string;restricted:boolean;canWrite:boolean;write:(c:FinanceWrite)=>Promise<unknown>;refresh:()=>Promise<void>}){
 const snapshot=useRef({...row});
 const [values,setValues]=useState<PriceValues>({priceAmount:String(row.priceAmount??''),priceCurrency:(row.priceCurrency??'RUB') as PriceValues['priceCurrency'],priceBasis:(row.priceBasis??'lesson') as PriceValues['priceBasis']});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[confirmed,setConfirmed]=useState(false);
 const update=(patch:Partial<PriceValues>)=>{setValues(v=>({...v,...patch}));setError('');};
 const save=async(e:FormEvent)=>{e.preventDefault();if(busy||confirmed)return;setBusy(true);setError('');let command;try{command=classPriceCommand(snapshot.current,values,restricted,canWrite);}catch(err){setError(err instanceof Error?err.message:'Проверьте поля.');setBusy(false);return;}
 try{await write(command);setConfirmed(true);try{await refresh();}catch{setError('Стоимость сохранена. Не удалось обновить список.');}}catch{setError('Не удалось подтвердить сохранение. Обновите список перед повтором.');setConfirmed(true);}finally{setBusy(false);}
 };
 return <article className="tas-fin-price-row"><h3>{label}</h3><p>Стоимость: {row.priceAmount===null?'Не задана':row.priceAmount+' '+row.priceCurrency+' / '+(row.priceBasis==='month'?'месяц':'занятие')}{row.isArchived?' · В архиве':''}</p>{canWrite&&!row.isArchived&&<form onSubmit={save}><fieldset className="tas-fin-controls" disabled={busy||confirmed}><label>Сумма<input type="number" min="0" max="10000000" step=".01" value={values.priceAmount} onChange={e=>update({priceAmount:e.target.value})}/></label><label>Валюта<TasSelect value={values.priceCurrency} onChange={e=>update({priceCurrency:e.target.value as PriceValues['priceCurrency']})}>{['RUB','EUR','USD'].map(c=><option key={c}>{c}</option>)}</TasSelect></label><label>Период<TasSelect value={values.priceBasis} onChange={e=>update({priceBasis:e.target.value as PriceValues['priceBasis']})}><option value="lesson">За занятие</option><option value="month">За месяц</option></TasSelect></label><button className="tas-fin-primary" type="submit">Сохранить стоимость</button><button type="button" onClick={()=>setValues({priceAmount:String(row.priceAmount??''),priceCurrency:(row.priceCurrency??'RUB') as PriceValues['priceCurrency'],priceBasis:(row.priceBasis??'lesson') as PriceValues['priceBasis']})}>Отмена</button></fieldset>{confirmed&&<button type="button" onClick={async()=>{try{await refresh();setConfirmed(false);setError('');}catch{setError('Не удалось обновить список.');}}}>Обновить список</button>}{error&&<p role="alert">{error}</p>}</form>}</article>;
}
