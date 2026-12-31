import {renderPracticeMathText as math} from '../../shared/practice/math';
import {Button,IconButton} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import type {MazeAuthorBlock,MazeRow} from './studio-maze-author';
import type {StudioAuthorBridge} from './StudioAuthorBridge';

type NumberFieldProps={label:string;value:number;onChange:(value:number)=>void};
export function StudioMazeFields({block,onChange,NumberField,shared}:{shared:StudioAuthorBridge;block:MazeAuthorBlock;onChange:(value:MazeAuthorBlock)=>void;NumberField:(props:NumberFieldProps)=>JSX.Element}){
 const {changeMazeAnswerKind,createMazeRow,mazeAuthorLimits:limits,readMazeComposition,writeMazeComposition}=shared;
 const composition=readMazeComposition(block);
 if(!composition)return <p role="alert">Маршрут содержит неподдерживаемые переходы. Измените его в проверенном черновике, не перезаписывая данные.</p>;
 const {rows,finish}=composition;
 const commit=(nextRows:MazeRow[]=rows,nextFinish=finish)=>onChange(writeMazeComposition(block,{rows:nextRows,finish:nextFinish}));
 const replace=(index:number,row:MazeRow)=>commit(rows.map((item,i)=>i===index?row:item));
 const move=(index:number,offset:-1|1)=>{const to=index+offset;if(to<0||to>=rows.length)return;const next=[...rows];next.splice(to,0,next.splice(index,1)[0]!);commit(next);};
 return <>
  <label>Название маршрута<input required maxLength={limits.label} value={block.config.label} onChange={e=>onChange({...block,config:{...block.config,label:e.target.value}})}/></label>
  <p>Правильный ответ ведёт к следующей станции. При ошибке открывается объяснение, затем ученик возвращается к тому же вопросу.</p>
  {rows.map((row,index)=>{
   const {question,answer,correction}=row,choice=question.answerKind==='choice'&&answer.kind==='choice'?{question,answer}:null,numeric=question.answerKind==='numeric'&&answer.kind==='numeric'?answer:null;
   return <details key={question.id} className="tas-studio-compose-maze-node" open={index===0||undefined}>
    <summary><strong>Станция {index+1}</strong><span>{math(question.prompt.trim()||'Новый вопрос',50)}</span></summary>
    <div className="tas-studio-actions"><span>Порядок станции</span><div className="tas-studio-compose-slot-actions"><IconButton icon="left" label={'Переместить станцию '+(index+1)+' раньше'} disabled={index===0} onClick={()=>move(index,-1)}/><IconButton icon="right" label={'Переместить станцию '+(index+1)+' позже'} disabled={index===rows.length-1} onClick={()=>move(index,1)}/><IconButton icon="trash" tone="danger" label={'Удалить станцию '+(index+1)} disabled={rows.length<=1} onClick={()=>commit(rows.filter((_,i)=>i!==index))}/></div></div>
    <label>Вопрос · станция {index+1}<textarea required maxLength={limits.prompt} rows={2} value={question.prompt} onChange={e=>replace(index,{...row,question:{...question,prompt:e.target.value}})}/></label>
    <label>Тип ответа · станция {index+1}<TasSelect aria-label={'Тип ответа · станция '+(index+1)} value={question.answerKind} onChange={e=>replace(index,changeMazeAnswerKind(row,e.target.value as 'numeric'|'choice',()=>crypto.randomUUID()))}><option value="numeric">Число</option><option value="choice">Выбор варианта</option></TasSelect></label>
    {numeric&&<div className="tas-studio-parameter"><NumberField label={'Правильный ответ · станция '+(index+1)} value={numeric.correctAnswer} onChange={value=>replace(index,{...row,answer:{...numeric,correctAnswer:value}})}/><NumberField label={'Допуск · станция '+(index+1)} value={numeric.tolerance} onChange={value=>replace(index,{...row,answer:{...numeric,tolerance:value}})}/></div>}
    {choice&&<fieldset className="tas-studio-compose-maze-choices"><legend>Варианты ответа</legend>{choice.question.options.map((option,i)=><div className="tas-studio-compose-maze-choice" key={option.id}>
     <label className="tas-studio-check"><input type="radio" name={'correct-'+block.id+'-'+question.id} checked={choice.answer.correctChoice===option.id} aria-label={'Верный вариант '+(i+1)+' · станция '+(index+1)} onChange={()=>replace(index,{...row,answer:{...choice.answer,correctChoice:option.id}})}/><span>Верный</span></label>
     <label>Вариант {i+1}<input required maxLength={limits.optionLabel} value={option.label} onChange={e=>replace(index,{...row,question:{...choice.question,options:choice.question.options.map(item=>item.id===option.id?{...item,label:e.target.value}:item)}})}/></label>
     <IconButton icon="trash" tone="danger" label={'Удалить вариант '+(i+1)} disabled={choice.question.options.length<=2} onClick={()=>replace(index,{...row,question:{...choice.question,options:choice.question.options.filter(item=>item.id!==option.id)},answer:{...choice.answer,correctChoice:choice.answer.correctChoice===option.id?'':choice.answer.correctChoice}})}/>
    </div>)}<Button disabled={choice.question.options.length>=limits.options} onClick={()=>replace(index,{...row,question:{...choice.question,options:[...choice.question.options,{id:crypto.randomUUID(),label:''}]}})}>Добавить вариант</Button></fieldset>}
    <label>Объяснение при ошибке · станция {index+1}<textarea required maxLength={limits.text} rows={2} value={correction.text} onChange={e=>replace(index,{...row,correction:{...correction,text:e.target.value}})}/></label>
   </details>;
  })}
  <Button disabled={rows.length>=limits.questions} onClick={()=>commit([...rows,createMazeRow(()=>crypto.randomUUID())])}>Добавить станцию</Button>
  <label>Финал маршрута<textarea required maxLength={limits.text} rows={2} value={finish.text} onChange={e=>commit(rows,{...finish,text:e.target.value})}/></label>
 </>;
}
