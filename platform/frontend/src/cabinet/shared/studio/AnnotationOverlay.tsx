import {useEffect,useRef,useState,type CSSProperties,type KeyboardEvent,type PointerEvent,type ReactNode} from 'react';
import {Button} from '../Button';
import {appendStudioInkPoint,eraseNearestStudioInkStroke,studioDrawingLimits,studioInkPoint,validStudioInkSnapshot,type StudioInkPoint,type StudioInkSnapshot,type StudioInkStroke} from './drawing-model';
import type {StudioVisibleInk} from './realtime-state';

export type AnnotationTool='work'|'pen'|'erase';
export const emptyAnnotation:StudioVisibleInk={own:[],peers:[]};
const initial:StudioInkPoint=[500,300];
const {width,height,strokes:strokeLimit,totalPoints}=studioDrawingLimits;
const place:CSSProperties={position:'relative',minWidth:0,isolation:'isolate'};
function Stroke({stroke,peer=false}:{stroke:StudioInkStroke;peer?:boolean}){
 const color=peer?'var(--tas-ink,#333)':'var(--tas-accent,#7957d5)';
 if(stroke.length===1)return <circle cx={stroke[0]![0]} cy={stroke[0]![1]} r="3" fill={color}/>;
 const points=stroke.map(([x,y])=>x+','+y).join(' ');
 return <><polyline points={points} fill="none" stroke="var(--tas-surface,#fff)" strokeOpacity=".8" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
 <polyline points={points} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/></>;
}
export function AnnotationToolbar({tool,setTool,disabled,selected,canUndo,canClear,undo,clear}:{tool:AnnotationTool;setTool:(tool:AnnotationTool)=>void;disabled:boolean;selected?:string;canUndo:boolean;canClear:boolean;undo:()=>void;clear:()=>void}){
 return <div role="group" aria-label="Рисование поверх урока" data-studio-annotation-toolbar style={{position:'sticky',top:0,zIndex:4,display:'flex',flexWrap:'wrap',alignItems:'center',gap:6,padding:8,border:'1px solid var(--tas-line)',borderRadius:12,background:'var(--tas-surface,#fff)'}}>
  <Button aria-pressed={tool==='work'} onClick={()=>setTool('work')}>Задания</Button>
  <Button disabled={disabled} aria-pressed={tool==='pen'} onClick={()=>setTool('pen')}>Карандаш</Button>
  <Button disabled={disabled} aria-pressed={tool==='erase'} onClick={()=>setTool('erase')}>Ластик</Button>
  <Button disabled={!canUndo} onClick={undo}>Отменить линию</Button>
  <Button disabled={!canClear} onClick={clear}>Очистить мои линии</Button>
  <small role="status" style={{color:'var(--tas-muted)'}}>{disabled?'Для рисования выберите доступный режим.':selected?'Выбрана область '+selected:'Выберите карандаш и рисуйте прямо поверх задания.'}</small>
 </div>;
}
type Props={surface:string;scope:'shared'|'personal';label:string;tool:AnnotationTool;disabled:boolean;selected:boolean;value:StudioVisibleInk;onSelect:()=>void;onCommit:(value:StudioInkSnapshot)=>void};
export function AnnotationSurface({children,layer,game}:{children:ReactNode;layer?:Props;game?:string}){
 return <div data-studio-game-surface={game} style={layer?place:{minWidth:0}}>{children}{layer&&<AnnotationInkLayer key={layer.scope+':'+layer.surface} {...layer}/>}</div>;
}
function AnnotationInkLayer({surface,label,tool,disabled,selected,value,onSelect,onCommit}:Props){
 const [draft,setDraft]=useState<StudioInkStroke>([]),[erasePreview,setErasePreview]=useState<StudioInkSnapshot|null>(null),[cursor,setCursor]=useState(initial);
 const pending=useRef<StudioInkStroke>([]),eraser=useRef<StudioInkSnapshot|null>(null),pointer=useRef<number|null>(null),keying=useRef(false),svg=useRef<SVGSVGElement>(null);
 const active=tool!=='work'&&!disabled,own=value.own,visible=erasePreview??own;
 const used=own.reduce((n,s)=>n+s.length,0),full=own.length>=strokeLimit||used>=totalPoints;
 const canPen=active&&!full&&tool==='pen',canErase=active&&tool==='erase';
 function cancel(){const id=pointer.current;pointer.current=null;if(id!==null)try{if(svg.current?.hasPointerCapture(id))svg.current.releasePointerCapture(id);}catch{/* closed capture */}
  pending.current=[];eraser.current=null;keying.current=false;setDraft([]);setErasePreview(null);}
 useEffect(()=>{cancel();},[tool,disabled]);
 function point(e:PointerEvent<SVGSVGElement>){const matrix=e.currentTarget.getScreenCTM();if(!matrix)return null;
  try{const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());return studioInkPoint(p.x,p.y);}catch{return null;}}
 function radius(){const matrix=svg.current?.getScreenCTM();const scale=matrix?Math.min(Math.hypot(matrix.a,matrix.b),Math.hypot(matrix.c,matrix.d)):1;return Number.isFinite(scale)&&scale>0?Math.max(8,Math.min(90,14/scale)):18;}
 function add(p:StudioInkPoint|null){if(!p||!canPen||used+pending.current.length>=totalPoints)return;pending.current=appendStudioInkPoint(pending.current,p);setDraft(pending.current);}
 function erase(p:StudioInkPoint|null){if(!p||!canErase||!eraser.current)return;const next=eraseNearestStudioInkStroke(eraser.current,p,radius());if(next!==eraser.current){eraser.current=next;setErasePreview(next);}}
 function commit(next:StudioInkSnapshot){if(active&&validStudioInkSnapshot(next)&&JSON.stringify(next)!==JSON.stringify(own))onCommit(next);}
 function finish(){const ink=pending.current;pending.current=[];setDraft([]);if(ink.length&&canPen)commit([...own,ink]);}
 function start(e:PointerEvent<SVGSVGElement>){if((!canPen&&!canErase)||pointer.current!==null||keying.current||e.button!==0)return;const p=point(e);if(!p)return;e.preventDefault();onSelect();e.currentTarget.focus({preventScroll:true});e.currentTarget.setPointerCapture(e.pointerId);pointer.current=e.pointerId;setCursor(p);if(canErase){eraser.current=own;erase(p);}else add(p);}
 function move(e:PointerEvent<SVGSVGElement>){if(!active)return;const p=point(e);if(p)setCursor(p);if(pointer.current===e.pointerId){if(canErase)erase(p);else add(p);}}
 function end(e:PointerEvent<SVGSVGElement>){if(pointer.current!==e.pointerId)return;pointer.current=null;if(canErase){erase(point(e));const next=eraser.current;eraser.current=null;setErasePreview(null);if(next)commit(next);}else{add(point(e));finish();}}
 function key(e:KeyboardEvent<SVGSVGElement>){
  if(e.key==='Escape'){e.preventDefault();cancel();return;}if(!active||pointer.current!==null)return;
  if(e.key===' '){e.preventDefault();if(e.repeat)return;onSelect();if(canErase)commit(eraseNearestStudioInkStroke(own,cursor,radius()));else if(canPen){if(keying.current){keying.current=false;finish();}else{keying.current=true;add(cursor);}}return;}
  const offsets:Record<string,StudioInkPoint>={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]};if(!Object.hasOwn(offsets,e.key))return;e.preventDefault();const [dx,dy]=offsets[e.key]!;const p=studioInkPoint(cursor[0]+dx,cursor[1]+dy)!;setCursor(p);if(keying.current)add(p);
 }
 const hasInk=visible.length>0||value.peers.some(x=>x.length>0);
 // Even read-only layers display peer ink, but cannot steal native mechanic input.
 if(!active&&!hasInk)return null;
 return <svg ref={svg} aria-label={active?'Рисование поверх '+label+': стрелки и пробел для клавиатуры':undefined} aria-hidden={!active} tabIndex={active?0:-1}
  data-studio-annotation-surface={surface} data-annotation-selected={selected||undefined} viewBox={'0 0 '+width+' '+height} preserveAspectRatio="none"
  style={{position:'absolute',inset:0,width:'100%',height:'100%',zIndex:2,overflow:'hidden',pointerEvents:active?'auto':'none',touchAction:active?'none':undefined,cursor:active?(canErase?'crosshair':full?'not-allowed':'crosshair'):'default',outline:selected&&active?'1px dashed var(--tas-accent)':'none',outlineOffset:-2}}
  onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={cancel} onLostPointerCapture={e=>{if(pointer.current===e.pointerId)cancel();}} onKeyDown={key} onFocus={onSelect} onBlur={()=>{if(keying.current)cancel();}}>
  <g pointerEvents="none">{value.peers.map((peer,i)=><g key={i} data-studio-annotation-peer={i} opacity=".82">{peer.map((stroke,j)=><Stroke key={j} stroke={stroke} peer/>)}</g>)}
   {visible.map((stroke,i)=><g key={i} data-studio-annotation-own={i}><Stroke stroke={stroke}/></g>)}{draft.length>0&&<Stroke stroke={draft}/>}
   {selected&&active&&<circle cx={cursor[0]} cy={cursor[1]} r={canErase?radius():5} fill="none" stroke="var(--tas-accent)" strokeWidth="1.5" strokeDasharray={canErase?'4 3':undefined} vectorEffect="non-scaling-stroke"/>}
  </g>
 </svg>;
}
