import {renderPracticeMathText as math} from '../practice/math';
import {useEffect,useId,useRef,useState,type CSSProperties} from 'react';
import type {StudioNativePlayerRuntime} from './StudioNativePlayerRuntime';
import type {MazeChecker,MazeProgressReader,MazeProgress,MazeCommand,MazeQuestion,MazeState,StudioVisibleMaze,StudioMaze} from './maze-model';

export type {MazeProgress} from './maze-model';
type Props={runtime:StudioNativePlayerRuntime;block:StudioVisibleMaze;rubric?:StudioMaze['rubric'];checker?:MazeChecker;reader?:MazeProgressReader;progress?:MazeProgress;change:(next:MazeProgress)=>void;readOnly?:boolean};
const panel:CSSProperties={minWidth:0,padding:'clamp(12px, 3vw, 22px)',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel, 16px)',background:'var(--tas-surface)',color:'var(--tas-ink)',display:'grid',gap:12};
const compact:CSSProperties={margin:0,overflowWrap:'anywhere',whiteSpace:'pre-wrap',lineHeight:1.55};
const subdued:CSSProperties={...compact,color:'var(--tas-muted)',fontSize:'.9em'};
const cell:CSSProperties={display:'grid',placeItems:'center',minHeight:70,padding:8,borderRadius:12,border:'1px solid var(--tas-line)',textAlign:'center',overflowWrap:'anywhere'};
const routeArrow:CSSProperties={textAlign:'center',color:'var(--tas-muted)',fontSize:'1.2em',lineHeight:1};
const gate:CSSProperties={minHeight:68,whiteSpace:'normal',textAlign:'center',overflowWrap:'anywhere',fontSize:'1.05em',border:'2px solid var(--tas-line)',borderRadius:12};
function path(block:StudioVisibleMaze):MazeQuestion[]{
 const found:MazeQuestion[]=[];let current=block.config.nodes.find(n=>n.id===block.config.start);
 while(current?.kind==='question'&&found.length<8){found.push(current);const next=current.next;current=block.config.nodes.find(n=>n.id===next);}
 return found;
}
export function StudioMazeBlock({block,rubric,checker,reader,progress,change,readOnly,runtime}:Props){
 const {studioFeedback,matchesStudioPreviewRubric,parseStudioNumericAnswer,initialMazeState,mazeMaximumMoves,readMazeState,replayMazePreview}=runtime;
 const {history,state}=progress??{history:[],state:initialMazeState(block.config)};
 const [value,setValue]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [loading,setLoading]=useState(!!reader&&!progress),[loadError,setLoadError]=useState(false),[reload,setReload]=useState(0);
 const readerRef=useRef(reader),changeRef=useRef(change),progressRef=useRef(progress);readerRef.current=reader;changeRef.current=change;progressRef.current=progress;
 const pending=useRef<MazeCommand|null>(null),request=useRef<AbortController|null>(null),active=useRef(true);
 const inputId=useId(),heading=useRef<HTMLHeadingElement>(null),lastNode=useRef(state.nodeId),previousBlock=useRef(block);
 useEffect(()=>{if(previousBlock.current!==block){previousBlock.current=block;request.current?.abort();request.current=null;pending.current=null;setValue('');setBusy(false);setError('');setLoadError(false);}},[block]);
 useEffect(()=>{active.current=true;return()=>{active.current=false;request.current?.abort();};},[]);
 useEffect(()=>{
  const load=readerRef.current;if(!load||progressRef.current&&reload===0)return;
  const controller=new AbortController();setLoading(true);setLoadError(false);
  void load(block.id,controller.signal).then(result=>{if(controller.signal.aborted)return;changeRef.current(result);pending.current=null;setValue('');setError('');})
   .catch(()=>{if(!controller.signal.aborted)setLoadError(true);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[block,reload,!!reader]);
 useEffect(()=>{if(lastNode.current!==state.nodeId){lastNode.current=state.nodeId;heading.current?.focus();}},[state.nodeId]);
 const node=block.config.nodes.find(n=>n.id===state.nodeId);
 if(!node)return <p role="alert">Лабиринт недоступен.</p>;
 const nodes=path(block),disabled=readOnly||busy||loading||loadError||!!reader&&!progress||(!checker&&!rubric)||history.length>=mazeMaximumMoves;
 async function apply(kind:MazeCommand['kind'],answer?:string){
  if(disabled||request.current||!node||state.completed)return;
  if(kind==='answer'&&node.kind==='question'){
   if(!answer?.trim()||node.answerKind==='numeric'&&parseStudioNumericAnswer(answer)===null){setError('Введите число без единиц измерения.');return;}
  }
  const normalized=kind==='answer'?answer!.trim():undefined;
  const previous=pending.current;
  const command:MazeCommand=previous?.nodeId===node.id&&previous.kind===kind&&previous.answer===normalized?previous:
   {operationId:crypto.randomUUID(),nodeId:node.id,kind,...(normalized===undefined?{}:{answer:normalized})};
  pending.current=command;
  const sound=studioFeedback.begin({mechanic:'maze',blockId:block.id,operationId:command.operationId,command:kind,previousCount:state.steps,server:!!checker});
  const next=[...history,command],controller=new AbortController();request.current=controller;
  setBusy(true);setError('');
  try{
   const result=checker?readMazeState(await checker(block.id,next,controller.signal),block.config):
    rubric?replayMazePreview({...block,rubric},next,(input,key)=>{
     const n=parseStudioNumericAnswer(input);return n===null?null:matchesStudioPreviewRubric(n,key);
    }):null;
   if(!result||result.steps!==state.steps+1)throw Error('Некорректный результат шага.');
   if(controller.signal.aborted||!active.current)return;
   change({history:next,state:result});pending.current=null;setValue('');
   studioFeedback.confirm(sound,result.steps,result.lastResult);
  }catch{if(active.current&&!controller.signal.aborted)setError('Не удалось проверить ход. Повторите отправку.');}
  finally{studioFeedback.cancel(sound);if(request.current===controller){request.current=null;if(active.current)setBusy(false);}}
 }
 return <section data-studio-block="maze" aria-label={block.config.label} style={panel}>
  <header style={{display:'grid',gap:4}}><h3 style={compact}>{math(block.config.label)}</h3>
   <progress aria-label="Пройденные ворота" max={nodes.length} value={state.solved.length}/><p style={subdued}>Проверено {state.solved.length} из {nodes.length} · {rubric?'Предпросмотр, результаты не сохраняются':reader?'Маршрут сохраняется отдельно от оценки урока':'Тренировка, отдельная от оценки урока'}</p>
  </header>
  <div aria-label="Маршрут лабиринта" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,130px),1fr))',gap:10}}>
   {nodes.map((q,i)=>{
    const current=state.nodeId===q.id,detour=state.nodeId===q.wrong,done=state.solved.includes(q.id);
    // Wrong and right branches stay neutral until the server confirms the answer.
    return <div key={q.id} style={{display:'grid',gap:5,minWidth:0,alignContent:'start'}}>
     <div data-maze-active={current?'true':undefined} aria-current={current?'step':undefined} style={{...cell,borderWidth:current?2:1,borderColor:current||done?'var(--tas-accent)':'var(--tas-line)',background:current?'var(--tas-surface-raised, var(--tas-dialog))':'transparent',fontWeight:current?700:500}}>
      <span>{current?'● ':done?'✓ ':''}{i===0?'Старт':`Ворота ${i+1}`}</span><small>{done?'Пройдено':current?'Ты здесь':'Закрыто'}</small>
     </div>
     <div aria-hidden="true" style={routeArrow}>↓</div>
     <div data-maze-detour={detour?'true':undefined} aria-current={detour?'step':undefined} style={{...cell,minHeight:52,borderStyle:'dashed',borderColor:detour?'var(--tas-accent)':'var(--tas-line)',fontSize:'.85em',background:detour?'var(--tas-surface-raised, var(--tas-dialog))':'transparent',fontWeight:detour?700:400,color:detour?'var(--tas-ink)':'var(--tas-muted)'}}>↶ {detour?'Разбор и возврат':'Обходной путь'}</div>
    </div>;
   })}
   <div aria-current={state.completed?'step':undefined} style={{...cell,borderWidth:state.completed?2:1,borderColor:state.completed?'var(--tas-accent)':'var(--tas-line)',alignSelf:'start',fontWeight:700}}>🏁 Финиш</div>
  </div>
  <div data-maze-node={node.id} style={{display:'grid',gap:12,padding:'clamp(10px,2vw,18px)',border:'1px solid var(--tas-line)',borderRadius:12}}>
   <h4 ref={heading} tabIndex={-1} style={{margin:0}}>{node.kind==='question'?('Задание '+(nodes.findIndex(n=>n.id===node.id)+1)):node.kind==='correction'?'Остановка для разбора':'Маршрут завершён'}</h4>
   {node.kind==='question'?<>
    <p style={compact}>{math(node.prompt)}</p>
    <div style={{...cell,justifySelf:'center',minWidth:116,minHeight:48,borderColor:'var(--tas-accent)',fontWeight:700}}>● Ты здесь</div>
    <div aria-hidden="true" style={routeArrow}>↓</div>
    {node.answerKind==='numeric'?<form style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'end'}} onSubmit={event=>{event.preventDefault();void apply('answer',value);}}>
     <label htmlFor={inputId} style={{display:'grid',gap:6}}>Ваш ответ
      <input id={inputId} type="text" inputMode="decimal" autoComplete="off" maxLength={64} disabled={disabled} value={value}
       onChange={event=>{setValue(event.currentTarget.value);setError('');}} style={{width:'min(100%,200px)',minHeight:44}}/>
     </label><button type="submit" data-tas-button="primary" disabled={disabled} style={{minHeight:44}}>{busy?'Проверяем…':'Проверить и пройти'}</button>
    </form>:<div role="group" aria-label="Соседние клетки с ответами" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,100px),1fr))',gap:10}}>
     {node.options?.map(option=><div key={option.id} style={{display:'grid',gap:6,minWidth:0}}>
      <div aria-hidden="true" style={{...routeArrow,borderTop:'1px dashed var(--tas-line)',paddingTop:4}}>↓</div>
      <button type="button" data-maze-gate={option.id} data-tas-button="secondary" disabled={disabled} style={gate} onClick={()=>void apply('answer',option.id)}>{math(option.label)}</button>
     </div>)}
    </div>}
    <p style={subdued}>Вычисли ответ и выбери проход. Только проверенный ход откроет следующие ворота.</p>
   </>:node.kind==='correction'?<>
    <p style={compact}>{math(node.text)}</p>
    <button type="button" data-tas-button="primary" disabled={disabled} style={{minHeight:44,justifySelf:'start'}} onClick={()=>void apply('continue')}>Вернуться к заданию</button>
   </>:<p style={compact}>{math(node.text)}</p>}
   {state.lastResult&&<p role="status" data-studio-game-outcome={state.lastResult} style={subdued}>{state.lastResult==='wrong'?'Неверный ответ. Пройдите разбор.':state.lastResult==='correct'?'Верно! Путь открыт.':'Попробуйте ещё раз.'}</p>}
   {error&&<p role="alert" style={compact}>{error}</p>}
   {loading&&<p role="status" style={subdued}>Восстанавливаем маршрут…</p>}
   {loadError&&<p role="alert" style={compact}>Не удалось восстановить маршрут. Проверьте подключение.</p>}
   {reader&&(error||loadError)&&<button type="button" data-tas-button="secondary" disabled={busy||loading} onClick={()=>setReload(n=>n+1)}>Обновить маршрут</button>}
   {busy&&<p role="status" style={subdued}>Проверка хода…</p>}
   {!checker&&!rubric&&!state.completed&&<p style={subdued}>Проверка запускается из назначенного ученику урока.</p>}
   {history.length>=mazeMaximumMoves&&!state.completed&&<p role="status" style={subdued}>Достигнут предел ходов этой тренировки.</p>}
  </div>
 </section>;
}
