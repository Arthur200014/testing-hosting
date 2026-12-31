import {renderPracticeMathText as math} from '../practice/math';
import {StudioFeedbackToggle} from './StudioFeedbackToggle';
import type {PaperReader,PaperChecker,StudioPaperFactory} from './paper-factory-model';
import type {SortReader,SortChecker,StudioMathSort} from './math-sort-model';
import type {BridgeReader,BridgeChecker,StudioProofBridge} from './proof-bridge-model';
import type {SafeReader,SafeChecker,StudioSafeQuest} from './safe-quest-model';
import type {DetectiveChecker,DetectiveProgressReader,StudioDetective} from './detective-model';
import {AnnotationSurface,AnnotationToolbar,emptyAnnotation,type AnnotationTool} from './AnnotationOverlay';
import {annotationRoleCanWrite,annotationSurface,annotationSurfaceParts} from './annotation-model';
import type {MazeProgress} from './StudioMazeBlock';
import {deferredNative} from './StudioNativePlayerLoader';
import type {MazeChecker,MazeProgressReader,StudioMaze} from './maze-model';
import {StudioMediaBlock,type StudioMediaReader} from './StudioMediaBlock';
import {useId,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {StudioGeometryFigure} from './geometry';
import {StudioDrawingPractice,type StudioDrawingControl} from './drawing';
import type {StudioInkSnapshot} from './drawing-model';
import type {StudioVisibleInk} from './realtime-state';
import {GeometryBlock} from './GeometryBlock';
import {StudioMatchingBlock,StudioProofPracticeBlock,type StudioPrivateValues} from './practice-blocks';
import {matchesStudioPreviewRubric,parseStudioNumericAnswer,validateStudioDocument,validateStudioPublishedView,type StudioDocument,type StudioGraph,type StudioNumericPrompt,type StudioParameter,type StudioPublishedView,type StudioRubric,type StudioVisibleBlock} from './document';

const StudioMazeBlock=deferredNative('StudioMazeBlock');
const StudioErrorDetectiveBlock=deferredNative('StudioErrorDetectiveBlock');
const StudioSafeQuestBlock=deferredNative('StudioSafeQuestBlock');
const StudioMathSortBlock=deferredNative('StudioMathSortBlock');
const StudioProofBridgeBlock=deferredNative('StudioProofBridgeBlock');
const StudioPaperFactoryBlock=deferredNative('StudioPaperFactoryBlock');

export type StudioRendererProps={
 document:StudioDocument|StudioPublishedView;
 mode?:'teacher-preview'|'student';
 readMedia?:StudioMediaReader;
 checkMaze?:MazeChecker;
 readMaze?:MazeProgressReader;
 checkDetective?:DetectiveChecker;
 readDetective?:DetectiveProgressReader;
 readSafe?:SafeReader;
 checkSafe?:SafeChecker;
 readFactory?:PaperReader;
 checkFactory?:PaperChecker;
 readSort?:SortReader;
 checkSort?:SortChecker;
 readBridge?:BridgeReader;
 checkBridge?:BridgeChecker;
 onAnswer?:(blockId:string,answer:number)=>void|Promise<void>;
 answerValues?:Readonly<Record<string,string>>;
 onAnswerChange?:(blockId:string,rawText:string)=>void;
 readOnly?:boolean;
 readOnlyParameters?:boolean;
 readOnlyAnswers?:boolean;
 readOnlyNavigation?:boolean;
 pageId?:string;
 onPage?:(pageId:string)=>void;
 onParameter?:(blockId:string,value:number)=>void;
 parameterValues?:Readonly<Record<string,number>>;
 drawingScope?:'shared'|'personal';
 drawingValues?:Readonly<Record<string,StudioVisibleInk>>;
 readOnlyDrawing?:boolean;
 onDrawing?:(blockId:string,strokes:StudioInkSnapshot)=>void;
 annotationScope?:'shared'|'personal';
 annotationValues?:Readonly<Record<string,StudioVisibleInk>>;
 readOnlyAnnotation?:boolean;
 annotationRole?:'teacher'|'student';
 annotationMode?:'teacher-led'|'shared';
 onAnnotation?:(surface:string,strokes:StudioInkSnapshot)=>boolean;
};
const card:CSSProperties={minWidth:0,padding:'clamp(12px, 3vw, 22px)',border:'1px solid var(--tas-line)',borderRadius:'var(--tas-radius-panel, 16px)',background:'var(--tas-surface)',color:'var(--tas-ink)',overflowWrap:'anywhere'};
const stack:CSSProperties={display:'grid',gap:12,minWidth:0};
const row:CSSProperties={display:'flex',flexWrap:'wrap',alignItems:'center',gap:12,minWidth:0};
const subtle:CSSProperties={color:'var(--tas-muted)',fontSize:'.875em'};
const textStyle:CSSProperties={whiteSpace:'pre-wrap',margin:0,overflowWrap:'anywhere',lineHeight:1.55};
const format=new Intl.NumberFormat('ru-RU',{maximumSignificantDigits:6});
const width=640,height=344,padding={left:52,right:24,top:18,bottom:40};
const safeLevel=(p:StudioParameter,n:number)=>Number.isFinite(n)&&n>=p.min&&n<=p.max&&
 Math.abs((n-p.min)/p.step-Math.round((n-p.min)/p.step))<=1e-8;
const padded=(min:number,max:number):[number,number]=>{
 const gap=(max-min)*.08||Math.max(1,Math.abs(min)*.08);
 return [min-gap,max+gap];
};
const ticks=(min:number,max:number)=>Array.from({length:5},(_,i)=>min+(max-min)*i/4);
function Graph({block,remembered,onParameter,readOnly}:{block:StudioGraph;remembered?:number;onParameter?:StudioRendererProps['onParameter'];readOnly?:boolean}){
 const {label,points,parameter:p}=block.config;
 const [chosen,setChosen]=useState(p?.initial??0);
 const inputId=useId();
 const local=p&&safeLevel(p,chosen)?chosen:p?.initial??0;
 const a=p&&remembered!==undefined&&safeLevel(p,remembered)?remembered:local;
 const ys=points.map(point=>point.y);
 const [x0,x1]=padded(points[0].x,points[points.length-1].x);
 const [y0,y1]=padded(Math.min(...ys,p?.min??Infinity),Math.max(...ys,p?.max??-Infinity));
 const sx=(x:number)=>padding.left+(x-x0)/(x1-x0)*(width-padding.left-padding.right);
 const sy=(y:number)=>height-padding.bottom-(y-y0)/(y1-y0)*(height-padding.top-padding.bottom);
 const edgeRight=width-padding.right,edgeBottom=height-padding.bottom;
 const polyline=points.map(({x,y})=>sx(x).toFixed(2)+','+sy(y).toFixed(2)).join(' ');
 // SVG elements receive only generated finite numeric coordinates. User strings are text nodes.
 return <figure data-studio-block="graph" data-studio-graph={block.id} style={{...card,...stack,margin:0}}>
  <figcaption style={{fontWeight:650}}>{math(label)}</figcaption>
  <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={p?`${label}. Горизонтальная прямая y = ${format.format(a)}` : label} style={{display:'block',width:'100%',maxHeight:390,borderRadius:12,background:'var(--tas-surface-raised, var(--tas-dialog))'}}>
   {ticks(x0,x1).map((tick,index)=><g key={'x'+index}>
    <line x1={sx(tick)} x2={sx(tick)} y1={padding.top} y2={edgeBottom} stroke="var(--tas-line)"/>
    <text x={sx(tick)} y={edgeBottom+20} textAnchor="middle" fill="var(--tas-muted)" fontSize="12">{format.format(tick)}</text>
   </g>)}
   {ticks(y0,y1).map((tick,index)=><g key={'y'+index}>
    <line x1={padding.left} x2={edgeRight} y1={sy(tick)} y2={sy(tick)} stroke="var(--tas-line)"/>
    <text x={padding.left-7} y={sy(tick)+3} textAnchor="end" fill="var(--tas-muted)" fontSize="12">{format.format(tick)}</text>
   </g>)}
   {x0<=0&&x1>=0&&<line x1={sx(0)} x2={sx(0)} y1={padding.top} y2={edgeBottom} stroke="var(--tas-muted)" strokeWidth="1.25"/>}
   {y0<=0&&y1>=0&&<line x1={padding.left} x2={edgeRight} y1={sy(0)} y2={sy(0)} stroke="var(--tas-muted)" strokeWidth="1.25"/>}
   <polyline data-studio-curve points={polyline} fill="none" stroke="var(--tas-accent)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
   {p&&<line data-studio-level={a} x1={padding.left} x2={edgeRight} y1={sy(a)} y2={sy(a)} stroke="var(--tas-ink)" strokeWidth="2" strokeDasharray="7 5" vectorEffect="non-scaling-stroke"/>}
  </svg>
  {p&&<div style={{...row,justifyContent:'space-between'}}>
   <label htmlFor={inputId} style={{fontWeight:650}}>Параметр {math(p.label)}</label>
   <output htmlFor={inputId} style={{fontVariantNumeric:'tabular-nums'}}>{math(p.label)} = {format.format(a)}</output>
   <input id={inputId} type="range" disabled={readOnly} min={p.min} max={p.max} step={p.step} value={a}
    aria-valuetext={`${p.label} = ${format.format(a)}`} style={{width:'100%',minHeight:36,accentColor:'var(--tas-accent)'}}
    onChange={event=>{const value=event.currentTarget.valueAsNumber;if(safeLevel(p,value)){setChosen(value);onParameter?.(block.id,value);}}}/>
  </div>}
 </figure>;
}

function Question({block,rubric,onAnswer,answer,onAnswerChange,readOnly}:{block:StudioNumericPrompt;rubric?:StudioRubric;onAnswer?:StudioRendererProps['onAnswer'];answer?:string;onAnswerChange?:StudioRendererProps['onAnswerChange'];readOnly?:boolean}){
 const inputId=useId();
 const [local,setLocal]=useState(''),[feedback,setFeedback]=useState(''),[pending,setPending]=useState(false);
 const value=answer??local;
 const canSubmit=!readOnly&&(!!rubric||!!onAnswer);
 async function check(){
  if(!canSubmit||pending)return;
  const answer=parseStudioNumericAnswer(value);
  if(answer===null){setFeedback('Введите число без единиц измерения.');return;}
  if(rubric){setFeedback(matchesStudioPreviewRubric(answer,rubric)?'Верно. Это проверка в предпросмотре.':'Ответ не совпал. Попробуйте ещё раз.');return;}
  if(!onAnswer)return;
  setPending(true);
  setFeedback('');
  try{await onAnswer(block.id,answer);}
  catch{setFeedback('Не удалось отправить ответ. Попробуйте ещё раз.');}
  finally{setPending(false);}
 }
 return <section data-studio-block="numeric-question" aria-label="Числовой вопрос" style={{...card,...stack}}>
  <label htmlFor={inputId} style={{...textStyle,fontWeight:650}}>{math(block.config.prompt)}</label>
  <div style={row}>
   <input id={inputId} type="text" inputMode="decimal" maxLength={64} autoComplete="off" placeholder="Числовой ответ" value={value} readOnly={readOnly}
    style={{width:'min(100%, 220px)',minHeight:44}} onChange={event=>{const next=event.currentTarget.value;setLocal(next);setFeedback('');onAnswerChange?.(block.id,next);}}
    onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();event.stopPropagation();void check();}}}/>
   {canSubmit&&<button type="button" data-tas-button="secondary" disabled={pending} onClick={()=>void check()}>
    {pending?'Отправляем…':rubric?'Проверить ответ':'Отправить ответ'}
   </button>}
  </div>
  {feedback&&<p role="status" style={{...textStyle,...subtle}}>{feedback}</p>}
 </section>;
}

type LocalControl<T>={value:T|undefined;epoch:number;change:(value:T)=>void};
type RenderableBlock=StudioVisibleBlock|StudioDetective|StudioSafeQuest|StudioProofBridge|StudioPaperFactory|StudioMathSort;
type BlockProps=Omit<StudioRendererProps,'document'>&{onAnnotationScene?:(index:number|null)=>void;block:RenderableBlock;mazeProgress?:MazeProgress;changeMaze:(p:MazeProgress)=>void;privateValues:StudioPrivateValues;changePrivate:(values:StudioPrivateValues)=>void;localInk:StudioInkSnapshot;changeLocalInk:(strokes:StudioInkSnapshot)=>void;localParameter?:LocalControl<number>;localAnswer?:LocalControl<string>};
const components:{[T in RenderableBlock['type']]:(props:Omit<BlockProps,'block'>&{block:Extract<RenderableBlock,{type:T}>})=>ReactNode}={
 'math-sort':({block,mode,readOnly,readOnlyAnswers,readSort,checkSort,onAnnotationScene})=><StudioMathSortBlock block={block} reader={mode==='student'?readSort:undefined} checker={mode==='student'?checkSort:undefined} onAnnotationScene={onAnnotationScene} readOnly={readOnly||readOnlyAnswers}/>,
 'proof-bridge':({block,mode,readOnly,readOnlyAnswers,readBridge,checkBridge,onAnnotationScene})=><StudioProofBridgeBlock block={block} reader={mode==='student'?readBridge:undefined} checker={mode==='student'?checkBridge:undefined} onAnnotationScene={onAnnotationScene} readOnly={readOnly||readOnlyAnswers}/>,
 'paper-factory':({block,mode,readOnly,readOnlyAnswers,readFactory,checkFactory,onAnnotationScene})=><StudioPaperFactoryBlock block={block} author={mode==='teacher-preview'&&'rubric' in block?block:undefined} reader={mode==='student'?readFactory:undefined} checker={mode==='student'?checkFactory:undefined} onAnnotationScene={onAnnotationScene} readOnly={readOnly||readOnlyAnswers}/>,
 'safe-quest':({block,mode,readOnly,readOnlyAnswers,readSafe,checkSafe,onAnnotationScene})=><StudioSafeQuestBlock block={block} author={mode==='teacher-preview'&&'rubric' in block?block:undefined} reader={mode==='student'?readSafe:undefined} checker={mode==='student'?checkSafe:undefined} onAnnotationScene={onAnnotationScene} readOnly={readOnly||readOnlyAnswers}/>,
 'error-detective':({block,mode,readOnly,readOnlyAnswers,checkDetective,readDetective,onAnnotationScene})=><StudioErrorDetectiveBlock block={block} checker={mode==='student'?checkDetective:undefined} reader={mode==='student'?readDetective:undefined} onAnnotationScene={onAnnotationScene} readOnly={readOnly||readOnlyAnswers}/>,
 maze:({block,mode,readOnly,readOnlyAnswers,mazeProgress,changeMaze,checkMaze,readMaze})=><StudioMazeBlock block={block} rubric={mode==='teacher-preview'&&'rubric' in block?(block as StudioMaze).rubric:undefined} progress={mazeProgress} change={changeMaze} checker={mode==='student'?checkMaze:undefined} reader={mode==='student'?readMaze:undefined} readOnly={readOnly||readOnlyAnswers}/>,
 media:({block,readMedia})=><StudioMediaBlock block={block} read={readMedia} style={card}/>,
 geometry:({block})=><StudioGeometryFigure config={block.config}/>,
 drawing:({block,drawingScope,drawingValues,onDrawing,readOnlyDrawing,readOnly,localInk,changeLocalInk})=>{
  const value=drawingScope&&drawingValues&&Object.hasOwn(drawingValues,block.id)?drawingValues[block.id]:undefined;
  const control:StudioDrawingControl=drawingScope?
   {kind:'live',own:value?.own??[],peers:value?.peers??[],commit:strokes=>onDrawing?.(block.id,strokes)}:
   {kind:'local',own:localInk,commit:changeLocalInk};
  return <StudioDrawingPractice key={drawingScope??'local'} config={block.config} control={control} disabled={readOnly||!!drawingScope&&(readOnlyDrawing||!value||!onDrawing)}/>;
 },

 'geometry-3d':({block})=><GeometryBlock config={block.config}/>,
 'proof-practice':({block,privateValues,changePrivate,readOnly,readOnlyAnswers})=><StudioProofPracticeBlock block={block} style={card} values={privateValues} onChange={changePrivate} readOnly={readOnly||readOnlyAnswers}/>,
 matching:({block,privateValues,changePrivate,readOnly,readOnlyAnswers})=><StudioMatchingBlock block={block} style={card} values={privateValues} onChange={changePrivate} readOnly={readOnly||readOnlyAnswers}/>,
 theory:({block})=><section data-studio-block="theory" aria-label="Теория" style={card}><p style={textStyle}>{math(block.config.text)}</p></section>,
 graph:({block,parameterValues,onParameter,readOnly,readOnlyParameters,localParameter})=><Graph
  key={JSON.stringify(block.config.parameter??null)+(localParameter?':local-'+localParameter.epoch:'')} block={block}
  remembered={localParameter?localParameter.value??block.config.parameter?.initial:parameterValues&&Object.hasOwn(parameterValues,block.id)?parameterValues[block.id]:undefined}
  onParameter={localParameter?(_,value)=>localParameter.change(value):onParameter} readOnly={readOnly||readOnlyParameters}/>,
 'numeric-question':({block,mode,onAnswer,answerValues,onAnswerChange,readOnly,readOnlyAnswers,localAnswer})=><Question
  key={localAnswer?localAnswer.epoch:undefined} block={block} rubric={mode==='teacher-preview'&&'rubric' in block?(block as StudioNumericPrompt&{rubric:StudioRubric}).rubric:undefined}
  onAnswer={mode==='student'?onAnswer:undefined} answer={localAnswer?localAnswer.value??'':answerValues&&Object.hasOwn(answerValues,block.id)?answerValues[block.id]:undefined}
  onAnswerChange={localAnswer?(_,raw)=>localAnswer.change(raw):onAnswerChange} readOnly={readOnly||readOnlyAnswers}/>,
};
function renderBlock({block,...props}:BlockProps):ReactNode{
 switch(block.type){
  case 'math-sort':return components['math-sort']({...props,block});
  case 'proof-bridge':return components['proof-bridge']({...props,block});
  case 'paper-factory':return components['paper-factory']({...props,block});
  case 'safe-quest':return components['safe-quest']({...props,block});
  case 'error-detective':return components['error-detective']({...props,block});
  case 'maze':return components.maze({...props,block});
  case 'media':return components.media({...props,block});
  case 'theory':return components.theory({...props,block});
  case 'graph':return components.graph({...props,block});
  case 'geometry':return components.geometry({...props,block});
  case 'drawing':return components.drawing({...props,block});
  case 'geometry-3d':return components['geometry-3d']({...props,block});
  case 'proof-practice':return components['proof-practice']({...props,block});
  case 'matching':return components.matching({...props,block});
  case 'numeric-question':return components['numeric-question']({...props,block});
 }
}

const emptyPrivateValues:StudioPrivateValues=new Map();
const emptyInk:StudioInkSnapshot=[];
export function StudioRenderer({document,mode='teacher-preview',pageId,onPage,readOnlyNavigation,...interaction}:StudioRendererProps){
 const [active,setActive]=useState('');
 const [annotationTool,setAnnotationTool]=useState<AnnotationTool>('work'),[selectedAnnotation,setSelectedAnnotation]=useState('');
 const [gameScenes,setGameScenes]=useState<{document:StudioDocument|StudioPublishedView;blocks:Map<string,number>}|null>(null);
 const annotationHistory=useRef(new Map<string,StudioInkSnapshot[]>()),historyDocument=useRef(document);
 if(historyDocument.current!==document){annotationHistory.current.clear();historyDocument.current=document;}
 const changeScene=(blockId:string,index:number|null)=>{if(index!==null&&(!Number.isSafeInteger(index)||index<0||index>999))return;setGameScenes(previous=>{
  if(previous?.document===document&&previous.blocks.get(blockId)===index)return previous;
  const blocks=new Map(previous?.document===document?previous.blocks:undefined);if(index===null)blocks.delete(blockId);else blocks.set(blockId,index);return {document,blocks};
 });};
 const pendingMedia=useRef(false);
 // Retain committed standalone lines while switching pages. They stay private
 // to this mounted document; live drawing still uses its separate room state.
 const [localInk,setLocalInk]=useState(()=>({document,blocks:new Map<string,StudioInkSnapshot>()}));
 if(localInk.document!==document)setLocalInk({document,blocks:new Map()});
 const inkFor=(blockId:string)=>localInk.document===document?localInk.blocks.get(blockId)??emptyInk:emptyInk;
 const changeLocalInk=(blockId:string,strokes:StudioInkSnapshot)=>setLocalInk(previous=>{
  const blocks=new Map(previous.document===document?previous.blocks:undefined);
  if(strokes.length)blocks.set(blockId,strokes);else blocks.delete(blockId);
  return {document,blocks};
 });
 // Only uncontrolled presentation is remembered locally. Neither live graph
 // callbacks nor the official learner attempt's controlled answers use this map.
 const [localControls,setLocalControls]=useState(()=>({document,mode,epoch:0,parameters:new Map<string,number>(),answers:new Map<string,string>()}));
 const current=localControls.document===document&&localControls.mode===mode;
 if(!current)setLocalControls({document,mode,epoch:localControls.epoch+1,parameters:new Map(),answers:new Map()});
 const localParameters=interaction.parameterValues===undefined&&interaction.onParameter===undefined;
 const localAnswers=mode==='teacher-preview'&&interaction.answerValues===undefined&&interaction.onAnswerChange===undefined&&interaction.onAnswer===undefined;
 const parameterFor=(id:string):LocalControl<number>|undefined=>localParameters?{
  epoch:localControls.epoch,value:current?localControls.parameters.get(id):undefined,
  change:value=>setLocalControls(previous=>{
   if(previous.document!==document||previous.mode!==mode)return previous;
   const parameters=new Map(previous.parameters);parameters.set(id,value);return {...previous,parameters};
  })
 }:undefined;
 const answerFor=(id:string):LocalControl<string>|undefined=>localAnswers?{
  epoch:localControls.epoch,value:current?localControls.answers.get(id):undefined,
  change:value=>setLocalControls(previous=>{
   if(previous.document!==document||previous.mode!==mode)return previous;
   const answers=new Map(previous.answers);answers.set(id,value.slice(0,64));return {...previous,answers};
  })
 }:undefined;
 const reader=interaction.readMedia;
 const readMedia:StudioMediaReader|undefined=reader?async(blockId,type,signal)=>{
  if(pendingMedia.current)throw Error('Загружается другой материал.');
  pendingMedia.current=true;try{return await reader(blockId,type,signal);}finally{pendingMedia.current=false;}
 }:undefined;
 // Proof notes and matching choices are private, in-memory presentation state.
 // They never use attempt scoring, shared realtime callbacks or browser storage.
 const [practice,setPractice]=useState<{document:StudioDocument|StudioPublishedView;blocks:ReadonlyMap<string,StudioPrivateValues>}|null>(null);
 const privateValues=(blockId:string)=>practice?.document===document?practice.blocks.get(blockId)??emptyPrivateValues:emptyPrivateValues;
 const changePrivate=(blockId:string,values:StudioPrivateValues)=>setPractice(previous=>{
  const blocks=new Map(previous?.document===document?previous.blocks:undefined);
  blocks.set(blockId,values);return {document,blocks};
 });
 // Replay commands stay private in memory in this formative version. They
 // do not enter the official attempt or a shared classroom stream.
 const [mazes,setMazes]=useState<{document:StudioDocument|StudioPublishedView;mode:typeof mode;blocks:Map<string,MazeProgress>}|null>(null);
 const mazeProgress=(blockId:string)=>mazes?.document===document&&mazes.mode===mode?mazes.blocks.get(blockId):undefined;
 const changeMaze=(id:string,next:MazeProgress)=>setMazes(previous=>{
  const blocks=new Map(previous?.document===document&&previous.mode===mode?previous.blocks:undefined);
  blocks.set(id,next);return {document,mode,blocks};
 });
 const invalid=mode==='student'?validateStudioPublishedView(document):validateStudioDocument(document);
 if(invalid.length)return <p role="alert" data-studio-renderer-error>Урок содержит недопустимые или неполные данные.</p>;
 const page=document.pages.find(entry=>entry.id===(pageId??active))??document.pages[0];
 const feedbackAvailable=mode==='student'&&!interaction.readOnly&&!interaction.readOnlyAnswers&&page.blocks.some(block=>block.type==='maze'&&!!interaction.checkMaze||block.type==='error-detective'&&!!interaction.checkDetective||block.type==='safe-quest'&&!!interaction.checkSafe||block.type==='paper-factory'&&!!interaction.checkFactory||block.type==='proof-bridge'&&!!interaction.checkBridge||block.type==='math-sort'&&!!interaction.checkSort);
 const pageIndex=document.pages.findIndex(p=>p.id===page.id),scope=interaction.annotationScope,annotations=!!scope&&!!interaction.annotationValues&&!!interaction.annotationRole&&!!interaction.annotationMode;
 const annotationValue=(key:string)=>interaction.annotationValues?.[key]??emptyAnnotation;
 const visibleSurfaces=page.blocks.map((block,blockIndex)=>{
  let scene:number|undefined;
  if(block.type==='maze'){
   const node=mazeProgress(block.id)?.state.nodeId??block.config.start;
   const i=block.config.nodes.findIndex(n=>n.id===node);if(i>=0)scene=i;
  }else if(block.type==='error-detective'||block.type==='safe-quest'||block.type==='proof-bridge'||block.type==='paper-factory'||block.type==='math-sort'){
   scene=gameScenes?.document===document?gameScenes.blocks.get(block.id):undefined;
   if(scene===undefined&&interaction.annotationRole==='teacher')scene=0;
  }
  const key=annotationSurface(pageIndex,blockIndex,scene);
  return {key,label:'блок '+(blockIndex+1)+(scene===undefined?'':' · этап '+(scene+1))};
 });
 const canAnnotate=(key:string)=>!!scope&&!!interaction.annotationRole&&!!interaction.annotationMode&&!!interaction.onAnnotation&&
  !interaction.readOnly&&!interaction.readOnlyAnnotation&&annotationRoleCanWrite(document,key,interaction.annotationRole,scope,interaction.annotationMode);
 const selected=visibleSurfaces.find(x=>x.key===selectedAnnotation&&annotationSurfaceParts(document,x.key));
 const historyKey=(key:string)=>(scope??'shared')+':'+key;
 function rememberAnnotation(key:string,strokes:StudioInkSnapshot,remember=true){
  if(!canAnnotate(key))return;
  const prior=annotationValue(key).own;
  if(interaction.onAnnotation?.(key,strokes)&&remember){
   const id=historyKey(key),previous=annotationHistory.current.get(id)??[];
   annotationHistory.current.delete(id);annotationHistory.current.set(id,[...previous.slice(-7),prior]);
   while(annotationHistory.current.size>8)annotationHistory.current.delete(annotationHistory.current.keys().next().value!);
  }
 }
 function undoAnnotation(){
  if(!selected||!canAnnotate(selected.key))return;const id=historyKey(selected.key),history=annotationHistory.current.get(id),own=annotationValue(selected.key).own;
  if(history?.length){const previous=history.at(-1)!;if(interaction.onAnnotation?.(selected.key,previous)){annotationHistory.current.set(id,history.slice(0,-1));}return;}
  if(own.length)rememberAnnotation(selected.key,own.slice(0,-1),false);
 }

 return <article aria-label={document.title} data-studio-renderer={mode} style={stack}>
  <header data-studio-scene-heading style={stack}>
   {feedbackAvailable?<div style={{...row,justifyContent:'space-between',alignItems:'center'}}><h3 style={{margin:0,overflowWrap:'anywhere'}}>{document.title}</h3><StudioFeedbackToggle/></div>:<h3 style={{margin:0,overflowWrap:'anywhere'}}>{document.title}</h3>}
   {mode==='teacher-preview'&&<small style={subtle}>Ответы в предпросмотре не сохраняются.</small>}
  </header>
  {document.pages.length>1&&<div data-studio-scene-navigation><div className="tas-scene-position"><small>Этап {pageIndex+1} из {document.pages.length}</small><progress aria-label="Позиция в уроке" value={pageIndex+1} max={document.pages.length}/></div><nav aria-label="Страницы урока" style={row}>
   {document.pages.map((item,index)=><button key={item.id} type="button" data-tas-button="secondary" aria-current={page.id===item.id?'page':undefined} disabled={readOnlyNavigation&&page.id!==item.id} onClick={()=>{if(readOnlyNavigation)return;if(onPage)onPage(item.id);else setActive(item.id);}}>Страница {index+1}</button>)}
  </nav></div>}
  {annotations&&<AnnotationToolbar tool={annotationTool} setTool={setAnnotationTool} disabled={!!interaction.readOnly||!!interaction.readOnlyAnnotation} selected={selected?.label}
   canUndo={!!selected&&canAnnotate(selected.key)&&(annotationValue(selected.key).own.length>0||!!annotationHistory.current.get(historyKey(selected.key))?.length)}
   canClear={!!selected&&canAnnotate(selected.key)&&annotationValue(selected.key).own.length>0}
   undo={undoAnnotation} clear={()=>{if(selected)rememberAnnotation(selected.key,[]);}}/>}
  {annotations&&interaction.annotationRole==='student'&&scope==='shared'&&page.blocks.some(block=>block.type==='maze'||block.type==='error-detective'||block.type==='safe-quest'||block.type==='proof-bridge'||block.type==='paper-factory'||block.type==='math-sort')&&<small style={subtle}>В личных игровых этапах рисуйте в режиме «Свой экран».</small>}
  <div key={page.id} data-studio-page={page.id} style={stack}>{page.blocks.map((block,index)=>{
   const surface=visibleSurfaces[index]!;
   return <AnnotationSurface key={block.id} game={(['maze','safe-quest','error-detective','proof-bridge','paper-factory','math-sort'].includes(block.type)?block.type:undefined)} layer={annotations&&scope&&annotationSurfaceParts(document,surface.key)?{surface:surface.key,scope,label:surface.label,tool:annotationTool,disabled:!canAnnotate(surface.key),selected:selectedAnnotation===surface.key,value:annotationValue(surface.key),onSelect:()=>setSelectedAnnotation(surface.key),onCommit:strokes=>rememberAnnotation(surface.key,strokes)}:undefined}>
   {renderBlock({block,mode,...interaction,readMedia,onAnnotationScene:i=>changeScene(block.id,i),mazeProgress:mazeProgress(block.id),changeMaze:next=>changeMaze(block.id,next),privateValues:privateValues(block.id),changePrivate:values=>changePrivate(block.id,values),localInk:inkFor(block.id),changeLocalInk:strokes=>changeLocalInk(block.id,strokes),localParameter:block.type==='graph'?parameterFor(block.id):undefined,localAnswer:block.type==='numeric-question'?answerFor(block.id):undefined})}
   </AnnotationSurface>;})}</div>
 </article>;
}
