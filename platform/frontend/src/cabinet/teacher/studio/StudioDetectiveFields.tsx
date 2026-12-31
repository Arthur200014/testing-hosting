import {renderPracticeMathText as math} from '../../shared/practice/math';
import {Button,IconButton} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import type {DetectiveChoice,DetectiveCase,DetectiveRubric,StudioDetective} from '../../shared/studio/detective-model';
import type {StudioAuthorBridge} from './StudioAuthorBridge';

type Props={shared:StudioAuthorBridge;block:StudioDetective;onChange:(block:StudioDetective)=>void};
type ChoiceFieldsProps={title:string;items:DetectiveChoice[];min:number;max:number;limit:number;locked?:ReadonlySet<string>;onChange:(items:DetectiveChoice[])=>void};
function ChoiceFields({title,items,min,max,limit,locked,onChange}:ChoiceFieldsProps){
 return <fieldset className="tas-studio-compose-maze-choices">
  <legend>{title}</legend>
  {items.map((item,index)=><div key={item.id} className="tas-studio-actions">
   <label style={{flex:1,minWidth:0}}>{title} {index+1}<textarea required maxLength={limit} rows={2} value={item.label} onChange={e=>onChange(items.map(c=>c.id===item.id?{...c,label:e.target.value}:c))}/></label>
   <IconButton icon="trash" tone="danger" label={'Удалить '+title+' '+(index+1)} disabled={items.length<=min||locked?.has(item.id)} onClick={()=>onChange(items.filter(c=>c.id!==item.id))}/>
  </div>)}
  <Button disabled={items.length>=max} onClick={()=>onChange([...items,{id:crypto.randomUUID(),label:''}])}>Добавить карточку</Button>
 </fieldset>;
}
function CaseFields({item,rubric,replace}:{item:DetectiveCase;rubric:DetectiveRubric;replace:(c:DetectiveCase,r:DetectiveRubric)=>void}){
 const config=(patch:Partial<DetectiveCase>)=>replace({...item,...patch},rubric);
 const rule=(patch:Partial<DetectiveRubric>)=>replace(item,{...rubric,...patch});
 const options=(items:DetectiveChoice[])=>items.map((c,i)=><option key={c.id} value={c.id}>{c.label||'Карточка '+(i+1)}</option>);
 const accepted=rubric.acceptedRepairs;
 const setSequence=(index:number,sequence:string[])=>rule({acceptedRepairs:accepted.map((s,i)=>i===index?sequence:s)});
 const used=new Set(accepted.flat());
 const availableSequence=()=>{for(const a of item.repairTokens)for(const b of item.repairTokens)if(a.id!==b.id&&!accepted.some(s=>s.length===2&&s[0]===a.id&&s[1]===b.id))return [a.id,b.id];return null;};
 return <>
  <label>Исходное условие<textarea required maxLength={1600} rows={3} value={item.statement} onChange={e=>config({statement:e.target.value})}/></label>
  <ChoiceFields title="Строки черновика" items={item.steps} min={2} max={6} limit={480} locked={new Set([rubric.errorStepId])} onChange={steps=>config({steps})}/>
  <label>Единственная неверная строка<TasSelect renderLabel={math} value={rubric.errorStepId} onChange={e=>rule({errorStepId:e.target.value})}>{options(item.steps)}</TasSelect></label>
  <ChoiceFields title="Типы ошибки" items={item.errorTypes} min={2} max={6} limit={200} locked={new Set([rubric.errorTypeId])} onChange={errorTypes=>config({errorTypes})}/>
  <label>Математическая причина ошибки<TasSelect renderLabel={math} value={rubric.errorTypeId} onChange={e=>rule({errorTypeId:e.target.value})}>{options(item.errorTypes)}</TasSelect></label>
  <label>Задание на исправление<textarea required maxLength={800} rows={2} value={item.repairPrompt} onChange={e=>config({repairPrompt:e.target.value})}/></label>
  <ChoiceFields title="Карточки исправления" items={item.repairTokens} min={3} max={16} limit={100} locked={used} onChange={repairTokens=>config({repairTokens})}/>
  <fieldset className="tas-studio-compose-maze-choices"><legend>Допустимые исправления в точном порядке (только учителю)</legend>
   <p>Выбери карточки слева направо. Можно задать до трёх равнозначных решений. Карточку из ключа можно удалить после изменения ключа.</p>
   {accepted.map((sequence,index)=><div key={index} style={{display:'grid',gap:6,borderBottom:'1px solid var(--tas-line)',paddingBlock:8}}>
    <strong>Решение {index+1}</strong>
    {sequence.map((id,i)=><div key={i} className="tas-studio-actions"><label style={{flex:1,minWidth:0}}>Позиция {i+1}<TasSelect renderLabel={math} value={id} onChange={e=>setSequence(index,sequence.map((old,j)=>j===i?e.target.value:old))}>{options(item.repairTokens.filter(c=>c.id===id||!sequence.includes(c.id)))}</TasSelect></label>
     <IconButton icon="trash" tone="danger" label={'Убрать позицию '+(i+1)} disabled={sequence.length<=2} onClick={()=>setSequence(index,sequence.filter((_,j)=>j!==i))}/>
    </div>)}
    <div className="tas-studio-actions"><Button disabled={sequence.length>=Math.min(12,item.repairTokens.length)} onClick={()=>{const next=item.repairTokens.find(c=>!sequence.includes(c.id));if(next)setSequence(index,[...sequence,next.id]);}}>Добавить позицию</Button>
     <Button disabled={accepted.length<=1} onClick={()=>rule({acceptedRepairs:accepted.filter((_,i)=>i!==index)})}>Удалить решение</Button></div>
   </div>)}
   <Button disabled={accepted.length>=3||!availableSequence()} onClick={()=>{const next=availableSequence();if(next)rule({acceptedRepairs:[...accepted,next]});}}>Добавить допустимое решение</Button>
  </fieldset>
  {([['findHint','Подсказка: поиск ошибки',500],['classifyHint','Подсказка: причина ошибки',500],['repairHint','Подсказка: исправление',500],['explanation','Объяснение правильного решения',1200]] as const).map(([field,label,limit])=><label key={field}>{label}<textarea required maxLength={limit} rows={2} value={rubric[field]} onChange={e=>rule({[field]:e.target.value})}/></label>)}
 </>;
}
export function StudioDetectiveFields({block,onChange,shared}:Props){
 const {config,rubric}=block;
 const commit=(cases:DetectiveCase[],keys:DetectiveRubric[])=>onChange({...block,config:{...config,cases},rubric:{cases:keys}});
 const replace=(id:string,item:DetectiveCase,key:DetectiveRubric)=>commit(config.cases.map(c=>c.id===id?item:c),rubric.cases.map(r=>r.caseId===id?key:r));
 return <>
  <label>Название расследования<input required maxLength={140} value={config.title} onChange={e=>onChange({...block,config:{...config,title:e.target.value}})}/></label>
  <p>У ученика три обязательных действия: найти один неправильный шаг, определить его причину и собрать правильную строку. Ключи и будущие задания не выдаются в ученический документ.</p>
  {config.cases.map((item,index)=>{
   const key=rubric.cases.find(r=>r.caseId===item.id);
   return <details key={item.id} className="tas-studio-compose-maze-node" open={index===0||undefined}>
    <summary><strong>Дело {index+1}</strong><span>{math(item.statement||'Новое дело',50)}</span></summary>
    {key?<CaseFields item={item} rubric={key} replace={(c,r)=>replace(item.id,c,r)}/>:<p role="alert">Отсутствует ключ дела. Сохранение недоступно.</p>}
    <Button disabled={config.cases.length<=1} onClick={()=>commit(config.cases.filter(c=>c.id!==item.id),rubric.cases.filter(r=>r.caseId!==item.id))}>Удалить дело</Button>
   </details>;
  })}
  <Button disabled={config.cases.length>=8} onClick={()=>{const id=crypto.randomUUID(),sample=shared.createStudioDetective(id);commit([...config.cases,{...sample.config.cases[0],id}],[...rubric.cases,{...sample.rubric.cases[0],caseId:id}]);}}>Добавить дело</Button>
 </>;
}
