import {renderPracticeMathText as math} from '../practice/math';
import {useEffect,useRef,useState,type PointerEvent,type KeyboardEvent} from 'react';
import {Button} from '../Button';

import {studioDrawingLimits,studioInkPoint,appendStudioInkPoint,validStudioInkSnapshot,validBoundedStudioInkSnapshot,eraseNearestStudioInkStroke,type StudioInkLimits,type StudioDrawingConfig,type StudioInkPoint,type StudioInkStroke,type StudioInkSnapshot} from './drawing-model';
export {studioInkPoint,appendStudioInkPoint,validStudioInkStroke} from './drawing-model';
const {width,height,totalPoints,strokes:strokeLimit}=studioDrawingLimits;
const initial:StudioInkPoint=[width/2,height/2];
const pointText=(stroke:StudioInkStroke)=>stroke.map(([x,y])=>x+','+y).join(' ');
function Ink({stroke}:{stroke:StudioInkStroke}){
 return stroke.length===1?<circle cx={stroke[0]![0]} cy={stroke[0]![1]} r="2" fill="var(--tas-ink)"/>:
  <polyline points={pointText(stroke)} stroke="var(--tas-ink)" fill="none" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>;
}
export type StudioDrawingControl={own:StudioInkSnapshot;commit:(strokes:StudioInkSnapshot)=>void}&(
 {kind:'local'}|{kind:'live';peers:ReadonlyArray<StudioInkSnapshot>});
export function StudioDrawingPractice({config,disabled=false,control,statusLabel,inkLimits,allowStrokeErase=false}:{config:StudioDrawingConfig;disabled?:boolean;control?:StudioDrawingControl;statusLabel?:string;inkLimits?:StudioInkLimits;allowStrokeErase?:boolean}){
 const [saved,setSaved]=useState<StudioInkStroke[]>([]),[draft,setDraft]=useState<StudioInkStroke>([]),[cursor,setCursor]=useState(initial);
 const [tool,setTool]=useState<'pen'|'erase'>('pen'),[erasePreview,setErasePreview]=useState<StudioInkSnapshot|null>(null),[historyCount,setHistoryCount]=useState(0),[cursorRadius,setCursorRadius]=useState(18);
 const pending=useRef<StudioInkStroke>([]),pointer=useRef<number|null>(null),keyboard=useRef(false),svg=useRef<SVGSVGElement>(null),erasePending=useRef<StudioInkSnapshot|null>(null),history=useRef<StudioInkSnapshot[]>([]);
 const erasable=allowStrokeErase&&control?.kind!=='live',erasing=erasable&&tool==='erase';
 const current=control?.own??saved,visible=erasePreview??current;
 const allowedStrokes=inkLimits?Math.min(128,Math.max(0,inkLimits.strokes)):strokeLimit,allowedPoints=inkLimits?Math.min(4096,Math.max(0,inkLimits.totalPoints)):totalPoints;
 const pointsUsed=current.reduce((n,s)=>n+s.length,0);
 const blocked=disabled||current.length>=allowedStrokes||pointsUsed>=allowedPoints;
 const accepts=(next:StudioInkSnapshot)=>inkLimits?validBoundedStudioInkSnapshot(next,{strokes:allowedStrokes,totalPoints:allowedPoints}):validStudioInkSnapshot(next);
 function commit(next:StudioInkSnapshot,remember=true){
  if(disabled||!accepts(next)||next===current)return;
  if(erasable&&remember){history.current=[...history.current.slice(-31),current];setHistoryCount(history.current.length);}
  if(control)control.commit(next);else setSaved([...next]);
 }
 function add(p:StudioInkPoint|null){
  if(!p||blocked||pointsUsed+pending.current.length>=allowedPoints)return;
  pending.current=appendStudioInkPoint(pending.current,p);setDraft(pending.current);
 }
 function finish(){
  const ink=pending.current;pending.current=[];setDraft([]);
  if(ink.length&&!disabled)commit([...current,ink]);
 }
 function cancel(){
  const id=pointer.current;pointer.current=null;
  if(id!==null){try{if(svg.current?.hasPointerCapture(id))svg.current.releasePointerCapture(id);}catch{/* pointer already released */}}
  pending.current=[];keyboard.current=false;erasePending.current=null;setDraft([]);setErasePreview(null);
 }
 useEffect(()=>{if(disabled)cancel();},[disabled]);
 function position(e:PointerEvent<SVGSVGElement>){
  const matrix=e.currentTarget.getScreenCTM();if(!matrix)return null;
  try {const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());return studioInkPoint(p.x,p.y);}catch{return null;}
 }
 function radius(element:SVGSVGElement){
  const matrix=element.getScreenCTM(),scale=matrix?Math.min(Math.hypot(matrix.a,matrix.b),Math.hypot(matrix.c,matrix.d)):1;
  return Number.isFinite(scale)&&scale>0?Math.max(12,Math.min(90,14/scale)):18;
 }
 function eraseAt(p:StudioInkPoint|null,r:number){
  if(!p||!erasePending.current||disabled)return;
  const next=eraseNearestStudioInkStroke(erasePending.current,p,r);
  if(next!==erasePending.current){erasePending.current=next;setErasePreview(next);}
 }
 function down(e:PointerEvent<SVGSVGElement>){
  if(disabled||(!erasing&&blocked)||pointer.current!==null||keyboard.current||e.button!==0)return;
  const p=position(e);if(!p)return;
  e.preventDefault();e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);pointer.current=e.pointerId;
  if(erasing){const r=radius(e.currentTarget);setCursor(p);setCursorRadius(r);erasePending.current=current;eraseAt(p,r);}else add(p);
 }
 function movePointer(e:PointerEvent<SVGSVGElement>){
  if(erasing&&!disabled){const p=position(e),r=radius(e.currentTarget);if(p){setCursor(p);setCursorRadius(r);}if(pointer.current===e.pointerId)eraseAt(p,r);}
  else if(pointer.current===e.pointerId)add(position(e));
 }
 function up(e:PointerEvent<SVGSVGElement>){
  if(pointer.current!==e.pointerId)return;pointer.current=null;
  if(erasing){const next=erasePending.current;erasePending.current=null;setErasePreview(null);if(next&&next!==current)commit(next);}
  else {add(position(e));finish();}
 }
 function key(e:KeyboardEvent<SVGSVGElement>){
  if(disabled||(!erasing&&blocked)||pointer.current!==null)return;
  const move:Record<string,StudioInkPoint>={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]};
  if(e.key==='Escape'){e.preventDefault();cancel();return;}
  if(e.key===' '){e.preventDefault();if(e.repeat)return;if(erasing){const r=radius(e.currentTarget);setCursorRadius(r);commit(eraseNearestStudioInkStroke(current,cursor,r));}else if(keyboard.current){keyboard.current=false;finish();}else{keyboard.current=true;add(cursor);}return;}
  if(!Object.hasOwn(move,e.key))return;e.preventDefault();
  const [dx,dy]=move[e.key]!,p=studioInkPoint(cursor[0]+dx,cursor[1]+dy)!;setCursor(p);if(keyboard.current)add(p);
 }
 function selectTool(next:'pen'|'erase'){if(disabled||!erasable)return;cancel();setTool(next);}
 function undo(){
  if(disabled)return;cancel();
  if(erasable&&history.current.length){const prior=history.current.at(-1)!;if(accepts(prior)){history.current=history.current.slice(0,-1);setHistoryCount(history.current.length);commit(prior,false);return;}}
  if(current.length)commit(current.slice(0,-1),false);
 }
 return <section data-studio-block="drawing" aria-label={config.label} style={{display:'grid',gap:12,minWidth:0,padding:16,border:'1px solid var(--tas-line)',borderRadius:16,background:'var(--tas-surface)',color:'var(--tas-ink)'}}>
  <strong>{math(config.label)}</strong><p style={{margin:0,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{math(config.prompt)}</p>
  {erasable&&!disabled&&<div role="group" aria-label="Инструменты рисования" style={{display:'flex',flexWrap:'wrap',gap:8}}>
   <Button variant={erasing?'secondary':'primary'} aria-pressed={!erasing} onClick={()=>selectTool('pen')}>Карандаш</Button>
   <Button variant={erasing?'primary':'secondary'} aria-pressed={erasing} onClick={()=>selectTool('erase')}>Ластик</Button>
  </div>}
  <svg ref={svg} aria-label={erasing?'Ластик: стрелки перемещают курсор, пробел стирает ближайшую линию':'Поле рисования: стрелки перемещают курсор, пробел начинает или завершает линию'} tabIndex={disabled?-1:0}
   viewBox={'0 0 '+width+' '+height} style={{display:'block',width:'100%',background:'var(--tas-field)',border:'1px solid var(--tas-line)',borderRadius:12,touchAction:'none',cursor:disabled||!erasing&&blocked?'default':'crosshair'}}
   onPointerDown={down} onPointerMove={movePointer} onPointerUp={up}
   onPointerCancel={cancel} onLostPointerCapture={e=>{if(pointer.current===e.pointerId)cancel();}} onKeyDown={key} onBlur={()=>{if(keyboard.current)cancel();}}>
   {config.grid&&<g stroke="var(--tas-line)" strokeWidth="1" pointerEvents="none">
    {Array.from({length:19},(_,i)=><line key={'x'+i} x1={(i+1)*50} x2={(i+1)*50} y1={0} y2={height}/>)}
    {Array.from({length:11},(_,i)=><line key={'y'+i} y1={(i+1)*50} y2={(i+1)*50} x1={0} x2={width}/>)}
   </g>}
   <g pointerEvents="none">{control?.kind==='live'&&control.peers.map((peer,i)=><g data-studio-peer-ink={i} key={i} opacity=".7">{peer.map((stroke,j)=><Ink key={j} stroke={stroke}/>)}</g>)}{visible.map((stroke,i)=><g data-studio-ink={i} key={i}><Ink stroke={stroke}/></g>)}{draft.length>0&&<Ink stroke={draft}/>}</g>
   {!disabled&&<circle cx={cursor[0]} cy={cursor[1]} r={erasing?cursorRadius:6} fill="none" stroke="var(--tas-accent)" strokeDasharray={erasing?'5 3':undefined} vectorEffect={erasing?'non-scaling-stroke':undefined} pointerEvents="none"/>}
  </svg>
  <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
   <Button disabled={disabled||!current.length&&(!erasable||!historyCount)} onClick={undo}>{erasable?'Отменить действие':'Отменить линию'}</Button>
   <Button disabled={disabled||!current.length} onClick={()=>{cancel();commit([]);}}>Очистить</Button>
  </div>
  <small role="status">{statusLabel??(control?.kind==='live'?'Ваши линии и линии участников этого экрана. Без оценки.':'Локальный черновик. Не отправляется и не оценивается.')}{erasable&&erasing&&!disabled?' Ластик удаляет целую линию; действие можно отменить.':''}{current.length>=allowedStrokes||pointsUsed>=allowedPoints?' Достигнут предел линий или точек.':''}</small>
 </section>;
}
