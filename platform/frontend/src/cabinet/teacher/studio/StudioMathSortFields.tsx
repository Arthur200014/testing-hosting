import {renderPracticeMathText as math} from '../../shared/practice/math';
import {Button,IconButton} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import type {SortConfig,SortCorrection,SortMode,SortRubric,SortRule,StudioMathSort} from '../../shared/studio/math-sort-model';
import type {StudioAuthorBridge} from './StudioAuthorBridge';

export function StudioMathSortFields({shared,block,onChange}:{shared:StudioAuthorBridge;block:StudioMathSort;onChange:(block:StudioMathSort)=>void}){
 const {config:c,rubric:r}=block,limits=shared.mathSortLimits;
 const config=(patch:Partial<SortConfig>)=>onChange({...block,config:{...c,...patch}});
 const rubric=(patch:Partial<SortRubric>)=>onChange({...block,rubric:{...r,...patch}});
 const change=(cardId:string,patch:Partial<SortRule>)=>rubric({rules:r.rules.map(x=>x.cardId===cardId?{...x,...patch}:x)});
 const correction=(rule:SortRule,patch:Partial<SortCorrection>)=>change(rule.cardId,{correction:{...rule.correction,...patch}});
 const toggle=(items:string[],id:string,on:boolean)=>on?[...items,id]:items.filter(x=>x!==id);
 function mode(next:SortMode){if(next!==c.mode)onChange({...block,config:{...c,mode:next},rubric:{...r,rules:r.rules.map(x=>({...x,acceptedPlacements:[]}))}});}
 function removeBucket(id:string){onChange({...block,config:{...c,buckets:c.buckets.filter(x=>x.id!==id)},rubric:{...r,rules:r.rules.map(x=>({...x,acceptedPlacements:x.acceptedPlacements.map(set=>set.filter(i=>i!==id)).filter(set=>set.length)}))}});}
 function addCard(){const id=crypto.randomUUID(),choices=[{id:crypto.randomUUID(),label:''},{id:crypto.randomUUID(),label:''}];onChange({...block,config:{...c,cards:[...c.cards,{id,label:''}]},rubric:{...r,rules:[...r.rules,{cardId:id,acceptedPlacements:[],hint:'',explanation:'',correction:{prompt:'',choices,correctChoiceId:choices[0]!.id,hint:'',explanation:''}}]}});}
 function removeCard(id:string){onChange({...block,config:{...c,cards:c.cards.filter(x=>x.id!==id)},rubric:{...r,rules:r.rules.filter(x=>x.cardId!==id)}});}
 return <>
  <label>Название сортировки<input required maxLength={limits.title} value={c.title} onChange={e=>config({title:e.target.value})}/></label>
  <label>Инструкция<textarea required maxLength={limits.instruction} rows={3} value={c.instruction} onChange={e=>config({instruction:e.target.value})}/></label>
  <label>Тип классификации<TasSelect value={c.mode} onChange={e=>mode(e.target.value as SortMode)}><option value="one-of">Одна из явно допустимых корзин</option><option value="all">Полный набор подходящих свойств</option></TasSelect></label>
  <p>Категории должны иметь математический критерий, а не быть парами «пример — ответ». При смене типа проверь и заполни все допустимые распределения заново.</p>
  <fieldset className="tas-studio-compose-maze-choices"><legend>Корзины и критерии</legend>
   {c.buckets.map((b,i)=><div key={b.id} style={{display:'grid',gap:6,borderBottom:'1px solid var(--tas-line)',paddingBlock:8}}><div className="tas-studio-actions"><label style={{flex:1,minWidth:0}}>Корзина {i+1}<input required maxLength={limits.title} value={b.label} onChange={e=>config({buckets:c.buckets.map(x=>x.id===b.id?{...x,label:e.target.value}:x)})}/></label><IconButton icon="trash" tone="danger" label={'Удалить корзину '+(i+1)} disabled={c.buckets.length<=2} onClick={()=>removeBucket(b.id)}/></div>
    <label>Критерий<textarea required rows={2} maxLength={limits.criterion} value={b.criterion} onChange={e=>config({buckets:c.buckets.map(x=>x.id===b.id?{...x,criterion:e.target.value}:x)})}/></label></div>)}
   <Button disabled={c.buckets.length>=limits.buckets} onClick={()=>config({buckets:[...c.buckets,{id:crypto.randomUUID(),label:'',criterion:''}]})}>Добавить корзину</Button>
  </fieldset>
  <fieldset className="tas-studio-compose-maze-choices"><legend>Карточки и проверяемые распределения · ключи только учителю</legend>
   {c.cards.map((card,i)=>{const rule=r.rules.find(x=>x.cardId===card.id);if(!rule)return <p key={card.id}>Карточка {i+1}: отсутствует правило.</p>;const chosen=rule.acceptedPlacements.flat();return <details className="tas-studio-compose-maze-node" key={card.id} open={i===0||undefined}>
    <summary><strong>Карточка {i+1}</strong><span>{math(card.label||'Новая карточка',55)}</span></summary>
    <div className="tas-studio-actions"><label style={{flex:1,minWidth:0}}>Выражение или условие<textarea required maxLength={limits.label} rows={2} value={card.label} onChange={e=>config({cards:c.cards.map(x=>x.id===card.id?{...x,label:e.target.value}:x)})}/></label><IconButton icon="trash" tone="danger" label={'Удалить карточку '+(i+1)} disabled={c.cards.length<=4} onClick={()=>removeCard(card.id)}/></div>
    <div aria-label={'Допустимые корзины карточки '+(i+1)}><strong>{c.mode==='all'?'Все обязательные свойства':'Каждая отмеченная корзина допустима отдельно'}</strong>{c.buckets.map(b=><label key={b.id} className="tas-studio-check"><input type="checkbox" checked={chosen.includes(b.id)} onChange={e=>{const next=toggle(chosen,b.id,e.target.checked);change(card.id,{acceptedPlacements:c.mode==='all'?(next.length?[next]:[]):next.map(id=>[id])});}}/> {math(b.label||'Корзина без названия')}</label>)}</div>
    <label>Подсказка перед исправлением<textarea required maxLength={limits.hint} rows={2} value={rule.hint} onChange={e=>change(card.id,{hint:e.target.value})}/></label>
    <label>Обоснование верной категории<textarea required maxLength={limits.correctionExplanation} rows={2} value={rule.explanation} onChange={e=>change(card.id,{explanation:e.target.value})}/></label>
    <fieldset className="tas-studio-compose-maze-choices"><legend>Самостоятельное исправление ошибки</legend><p>Задай связанный, но другой математический шаг. После исправления ученик повторно распределяет исходную карточку.</p>
     <label>Корректирующее задание<textarea required maxLength={limits.label} rows={2} value={rule.correction.prompt} onChange={e=>correction(rule,{prompt:e.target.value})}/></label>
     {rule.correction.choices.map((choice,j)=><div className="tas-studio-actions" key={choice.id}><label style={{flex:1,minWidth:0}}>Вариант {j+1}<input required maxLength={limits.choiceLabel} value={choice.label} onChange={e=>correction(rule,{choices:rule.correction.choices.map(x=>x.id===choice.id?{...x,label:e.target.value}:x)})}/></label><IconButton icon="trash" tone="danger" label={'Удалить вариант '+(j+1)} disabled={rule.correction.choices.length<=2} onClick={()=>{const choices=rule.correction.choices.filter(x=>x.id!==choice.id);correction(rule,{choices,correctChoiceId:choice.id===rule.correction.correctChoiceId?'':rule.correction.correctChoiceId});}}/></div>)}
     <Button disabled={rule.correction.choices.length>=limits.choices} onClick={()=>correction(rule,{choices:[...rule.correction.choices,{id:crypto.randomUUID(),label:''}]})}>Добавить вариант</Button>
     <label>Верный вариант<TasSelect renderLabel={math} value={rule.correction.correctChoiceId} onChange={e=>correction(rule,{correctChoiceId:e.target.value})}><option value="">Выбрать после проверки</option>{rule.correction.choices.map((x,j)=><option value={x.id} key={x.id}>{x.label||'Вариант '+(j+1)}</option>)}</TasSelect></label>
     <label>Подсказка к исправлению<textarea required maxLength={limits.hint} rows={2} value={rule.correction.hint} onChange={e=>correction(rule,{hint:e.target.value})}/></label>
     <label>Объяснение исправления<textarea required maxLength={limits.correctionExplanation} rows={2} value={rule.correction.explanation} onChange={e=>correction(rule,{explanation:e.target.value})}/></label>
    </fieldset></details>;})}
   <Button disabled={c.cards.length>=limits.cards} onClick={addCard}>Добавить карточку</Button>
  </fieldset>
  <label>Итоговое объяснение<textarea required maxLength={limits.explanation} rows={3} value={r.explanation} onChange={e=>rubric({explanation:e.target.value})}/></label>
  <p>Проверяются только авторские правила. Все корзины должны быть использованы, хотя бы в одной корзине несколько карточек. Результат не является официальной оценкой.</p>
 </>;
}
