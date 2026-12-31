import {renderPracticeMathText as math} from '../../shared/practice/math';
import {Button,IconButton} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import type {SafeTask,SafePrivatePocket,StudioSafeQuest} from '../../shared/studio/safe-quest-model';

type NumberFieldProps={label:string;value:number;onChange:(value:number)=>void};
const key=()=>crypto.randomUUID().replace(/-/g,'');
const newTask=(prompt:string):SafeTask=>({source:'authored',id:key(),prompt,kind:'numeric',correctNumber:0,tolerance:0});
function TaskFields({task,caption,onChange,NumberField}:{task:SafeTask;caption:string;onChange:(task:SafeTask)=>void;NumberField:(props:NumberFieldProps)=>JSX.Element}){
 const changeKind=(kind:string)=>{if(kind===task.kind)return;const base={source:task.source,id:task.id,prompt:task.prompt};onChange(kind==='choice'?{...base,kind,options:[{id:'a',label:'Вариант А'},{id:'b',label:'Вариант Б'}],correctChoice:'a'}:{...base,kind:'numeric',correctNumber:0,tolerance:0});};
 return <fieldset className="tas-studio-compose-maze-node" style={{minWidth:0}}><legend>{caption}</legend>
  <label>Условие<textarea required maxLength={1000} rows={2} value={task.prompt} onChange={e=>onChange({...task,prompt:e.target.value})}/></label>
  <label>Тип ответа<TasSelect aria-label={'Тип ответа · '+caption} value={task.kind} onChange={e=>changeKind(e.target.value)}><option value="numeric">Число</option><option value="choice">Выбор ответа</option></TasSelect></label>
  {task.kind==='numeric'?<><NumberField label={'Верный ответ · '+caption} value={task.correctNumber} onChange={correctNumber=>onChange({...task,correctNumber})}/><NumberField label={'Допуск · '+caption} value={task.tolerance} onChange={tolerance=>onChange({...task,tolerance})}/></>:<>
   {task.options.map((o,i)=><div key={o.id} className="tas-studio-actions" style={{alignItems:'center'}}><label style={{flex:1}}>Вариант {i+1}<input required maxLength={200} value={o.label} onChange={e=>onChange({...task,options:task.options.map(x=>x.id===o.id?{...x,label:e.target.value}:x)})}/></label><label style={{gridAutoFlow:'column',alignItems:'center'}}><input type="radio" name={'safe-key-'+task.id} checked={task.correctChoice===o.id} onChange={()=>onChange({...task,correctChoice:o.id})}/>Верный</label><IconButton icon="trash" tone="danger" label={'Удалить вариант '+(i+1)} disabled={task.options.length<=2} onClick={()=>{const options=task.options.filter(x=>x.id!==o.id);onChange({...task,options,correctChoice:task.correctChoice===o.id?options[0].id:task.correctChoice});}}/></div>)}
   <Button disabled={task.options.length>=6} onClick={()=>onChange({...task,options:[...task.options,{id:key(),label:'Новый вариант'}]})}>Добавить вариант</Button>
  </>}
 </fieldset>;
}
export function StudioSafeQuestFields({block,onChange,NumberField}:{block:StudioSafeQuest;onChange:(block:StudioSafeQuest)=>void;NumberField:(props:NumberFieldProps)=>JSX.Element}){
 const replace=(id:string,fn:(p:SafePrivatePocket)=>SafePrivatePocket)=>onChange({...block,rubric:{pockets:block.rubric.pockets.map(p=>p.id===id?fn(p):p)}});
 const move=(index:number,offset:-1|1)=>{const pockets=[...block.config.pockets];const to=index+offset;if(to<0||to>=pockets.length)return;pockets.splice(to,0,pockets.splice(index,1)[0]!);onChange({...block,config:{...block.config,pockets}});};
 const add=()=>{const id=key();onChange({...block,config:{...block.config,pockets:[...block.config.pockets,{id,label:'Новый отсек'}]},rubric:{pockets:[...block.rubric.pockets,{id,primary:newTask('Новое основное задание'),remedial:newTask('Задание для коррекции'),fragment:'0'}]}});};
 return <>
  <label>Название сейфа<input required value={block.config.label} maxLength={140} onChange={e=>onChange({...block,config:{...block.config,label:e.target.value}})}/></label>
  <p>Порядок отсеков определяет позиции цифр в коде. Ученик выбирает задания в любом порядке. Коррекция после ошибки обязательна, но цифру даёт только правильное основное задание. Здесь используются авторские задачи.</p>
  {block.config.pockets.map((p,i)=>{const r=block.rubric.pockets.find(x=>x.id===p.id);if(!r)return <p key={p.id} role="alert">Не хватает настроек отсека.</p>;return <details key={p.id} className="tas-studio-compose-maze-node" open={i===0||undefined}>
   <summary><strong>Отсек {i+1}</strong><span>{math(p.label)}</span></summary>
   <div className="tas-studio-actions"><span>Позиция цифры</span><div className="tas-studio-compose-slot-actions"><IconButton icon="left" label={'Сдвинуть отсек '+(i+1)+' раньше'} disabled={i===0} onClick={()=>move(i,-1)}/><IconButton icon="right" label={'Сдвинуть отсек '+(i+1)+' позже'} disabled={i===block.config.pockets.length-1} onClick={()=>move(i,1)}/><IconButton icon="trash" tone="danger" label={'Удалить отсек '+(i+1)} disabled={block.config.pockets.length<=3} onClick={()=>onChange({...block,config:{...block.config,pockets:block.config.pockets.filter(x=>x.id!==p.id)},rubric:{pockets:block.rubric.pockets.filter(x=>x.id!==p.id)}})}/></div></div>
   <label>Название отсека<input required maxLength={100} value={p.label} onChange={e=>onChange({...block,config:{...block.config,pockets:block.config.pockets.map(x=>x.id===p.id?{...x,label:e.target.value}:x)}})}/></label>
   <label>Секретная цифра · позиция {i+1}<TasSelect aria-label={'Секретная цифра '+(i+1)} value={r.fragment} onChange={e=>replace(p.id,x=>({...x,fragment:e.target.value}))}>{Array.from({length:10},(_,n)=><option key={n} value={String(n)}>{n}</option>)}</TasSelect></label>
   <TaskFields task={r.primary} caption={'Основное задание · отсек '+(i+1)} NumberField={NumberField} onChange={primary=>replace(p.id,x=>({...x,primary}))}/>
   <TaskFields task={r.remedial} caption={'Корректирующее задание · отсек '+(i+1)} NumberField={NumberField} onChange={remedial=>replace(p.id,x=>({...x,remedial}))}/>
  </details>;})}
  <Button disabled={block.config.pockets.length>=6} onClick={add}>Добавить отсек</Button>
 </>;
}
