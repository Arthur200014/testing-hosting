import {LoadingState} from '../../shared/ReadState';
import {useEffect,useMemo,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import {createPracticeApi,type Task,type Block,type PracticeTransport} from '../../shared/practice/practice-api';
import {HomeworkStatement} from './NativeBankBuilder';
import type {AssistantRequest} from './numeric-review-api';
type Point={x:number;y:number};
type Stroke={color:string;width:number;points:Point[]};
type Sheet={strokes:Stroke[]};
type Drawing=Sheet&{pages?:Sheet[]};
type Item={itemId:string;taskId:string;revision:number;number:number;topic:string;provider?:string;stimulusId?:string|null;stimulusPosition?:number|null;maxPoints?:number;statement:Block[];sharedStatement:Block[]|null;choices:string[];answerKind:Task['answerKind'];draft:{answer:string|null;rows:unknown;drawing:Drawing|null}|null;result:{correct:boolean|null;points?:number|null;maxPoints?:number;kind:string;feedback:string|null;teacherDrawing:Drawing|null;solution:(Block|{title:string|null;blocks:Block[]})[]|null;answer:unknown}|null};
type Work={id:string;title:string;deadlineAt:string;policy:{allowResubmission:boolean;allowLate:boolean;reveal:string;timerMinutes:number|null};scorePercent:number|null;gradedAt:string|null;attempt:{id:string;version:number;submittedAt:string|null};items:Item[];history:{id:string;submittedAt:string;scorePercent:number|null}[]|null};
export function parseWork(value:unknown):Work{
 if(!value||typeof value!=='object')throw Error('Неверные данные работы.');
 const w=value as Work;if(!Array.isArray(w.items)||!w.attempt||!Number.isSafeInteger(w.attempt.version)||!w.items.every(i=>typeof i.itemId==='string'&&Array.isArray(i.statement)&&(i.choices==null||Array.isArray(i.choices)&&i.choices.every(c=>typeof c==='string'))))throw Error('Неверные данные работы.');return {...w,items:w.items.map(i=>({...i,choices:i.choices??[]}))};
}
const sheets=(drawing:Drawing|null|undefined):Sheet[]=>[{strokes:drawing?.strokes??[]},...(drawing?.pages??[])];
function DrawingBoard({original,overlay,onChange,disabled}:{original:Drawing|null|undefined;overlay:Drawing|null;onChange:(drawing:Drawing)=>void;disabled:boolean}){
 const originalSheets=sheets(original),overlaySheets=sheets(overlay);
 const [page,setPage]=useState(0),[tool,setTool]=useState<'pen'|'eraser'>('pen');
 const active=useRef<{id:number;stroke:Stroke}|null>(null);
 const [current,setCurrent]=useState<Stroke|null>(null),[cursor,setCursor]=useState<Point>({x:.5,y:.5}),[keyboard,setKeyboard]=useState(false);
 const count=Math.max(originalSheets.length,overlaySheets.length),idx=Math.min(page,count-1);
 const strokes=overlaySheets[idx]?.strokes??[];
 const totalPoints=overlaySheets.flatMap(s=>s.strokes).reduce((n,s)=>n+s.points.length,0);
 const clearActive=()=>{active.current=null;setCurrent(null);};
 const replace=(next:Stroke[])=>{const pages=Array.from({length:count},(_,i)=>({strokes:i===idx?next:overlaySheets[i]?.strokes??[]}));onChange({strokes:pages[0].strokes,pages:pages.slice(1)});};
 const at=(e:PointerEvent<SVGSVGElement>):Point=>{const r=e.currentTarget.getBoundingClientRect();return {x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))};};
 const eraseAt=(p:Point)=>replace(strokes.filter(s=>!s.points.some(a=>Math.hypot(a.x-p.x,a.y-p.y)<.035)));
 const draw=(s:Stroke,i:number)=>s.points.length===1?<circle key={i} cx={s.points[0].x*1000} cy={s.points[0].y*680} r={2} fill={s.color}/>:<polyline key={i} points={s.points.map(p=>[p.x*1000,p.y*680].join(',')).join(' ')} stroke={s.color} strokeWidth={s.width} fill="none" strokeLinecap="round" strokeLinejoin="round"/>;
 return <><h3>Запись ученика</h3><div className="tdz-native-actions"><button type="button" disabled={idx===0} onClick={()=>setPage(idx-1)}>Предыдущий лист</button><span>Лист {idx+1} / {count}</span><button type="button" disabled={idx===count-1} onClick={()=>setPage(idx+1)}>Следующий лист</button></div><p className="tdz-dim">Запись ученика неизменна. Пометки учителя сохраняются отдельным слоем.</p>
 <div className="tdz-native-actions"><button type="button" disabled={disabled} aria-pressed={tool==='pen'} onClick={()=>setTool('pen')}>Перо</button><button type="button" disabled={disabled} aria-pressed={tool==='eraser'} onClick={()=>setTool('eraser')}>Ластик пометок</button><button type="button" disabled={disabled||!strokes.length} onClick={()=>replace(strokes.slice(0,-1))}>Отменить</button><button type="button" disabled={disabled||!strokes.length} onClick={()=>replace([])}>Стереть пометки</button></div>
 <svg className="tdz-native-paper" role={disabled?'img':'application'} tabIndex={disabled?undefined:0} aria-label={disabled?'Рукописное решение и замечания':'Рукописное решение и замечания. Стрелки перемещают курсор, пробел начинает или завершает пометку, Escape отменяет.'}
 onFocus={()=>setKeyboard(true)} onBlur={()=>{setKeyboard(false);if(active.current?.id===-1)clearActive();}}
 onKeyDown={e=>{if(disabled)return;const delta:Record<string,[number,number]>={ArrowLeft:[-.02,0],ArrowRight:[.02,0],ArrowUp:[0,-.02],ArrowDown:[0,.02]};
 if(delta[e.key]){e.preventDefault();const [dx,dy]=delta[e.key];const p={x:Math.min(1,Math.max(0,cursor.x+dx)),y:Math.min(1,Math.max(0,cursor.y+dy))};setCursor(p);setKeyboard(true);const a=active.current;if(a?.id===-1&&a.stroke.points.length+totalPoints<4096){a.stroke={...a.stroke,points:[...a.stroke.points,p]};setCurrent(a.stroke);}}
 else if(e.key===' '){e.preventDefault();if(tool==='eraser'){eraseAt(cursor);return;}const a=active.current;if(a?.id===-1){replace([...strokes,a.stroke]);clearActive();}else if(!a&&strokes.length<128&&totalPoints<4096){const stroke={color:'#B91C1C',width:2,points:[cursor]};active.current={id:-1,stroke};setCurrent(stroke);}}
 else if(e.key==='Escape'&&active.current?.id===-1){e.preventDefault();e.stopPropagation();clearActive();}}} viewBox="0 0 1000 680" preserveAspectRatio="none" onPointerDown={e=>{if(disabled||active.current)return;setKeyboard(false);const p=at(e);if(tool==='eraser'){eraseAt(p);return;}if(strokes.length>=128||totalPoints>=4096)return;e.currentTarget.setPointerCapture(e.pointerId);const s={color:'#B91C1C',width:2,points:[p]};active.current={id:e.pointerId,stroke:s};setCurrent(s);}}
 onPointerMove={e=>{const a=active.current;if(!a||a.id!==e.pointerId||a.stroke.points.length+totalPoints>=4096)return;const p=at(e);const prev=a.stroke.points.at(-1)!;if(Math.hypot(p.x-prev.x,p.y-prev.y)<.002)return;a.stroke={...a.stroke,points:[...a.stroke.points,p]};setCurrent(a.stroke);}}
 onPointerUp={e=>{const a=active.current;if(a?.id===e.pointerId){replace([...strokes,a.stroke]);clearActive();}}} onPointerCancel={clearActive} onLostPointerCapture={e=>{if(active.current?.id===e.pointerId)clearActive();}}>
 <defs><pattern id="homework-review-grid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0 H0 V25" fill="none" stroke="#d7e4f0" strokeWidth="1.2"/></pattern></defs><rect width="1000" height="680" fill="#fff"/><rect width="1000" height="680" fill="url(#homework-review-grid)"/><g>{(originalSheets[idx]?.strokes??[]).map(draw)}</g><g opacity=".92" className="tdz-teacher-layer">{strokes.map(draw)}{current&&draw(current,-1)}</g>{keyboard&&!disabled&&<circle cx={cursor.x*1000} cy={cursor.y*680} r="7" stroke="#1D4ED8" strokeWidth="2" fill="none"/>}
 </svg></>;
}
export function NativeHomeworkReview({id,request,transport,readonly,onSaved,onBusy,onDirty,attachments,showTitle=false}:{id:string;request:AssistantRequest;transport:PracticeTransport;readonly:boolean;onSaved:()=>void;onBusy:(busy:boolean)=>void;onDirty?:(dirty:boolean)=>void;attachments?:ReactNode;showTitle?:boolean}){
 const api=useMemo(()=>createPracticeApi(transport),[transport]);
 const [points,setPoints]=useState<number|null>(null);
 const [work,setWork]=useState<Work|null>(null),[index,setIndex]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reload,setReload]=useState(0),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState(''),[correct,setCorrect]=useState<boolean|null>(null),[overlay,setOverlay]=useState<Drawing|null>(null);
 const path='homework/native/assignments/'+encodeURIComponent(id);
 const retry=useRef<{fingerprint:string;operationId:string}|null>(null);
 useEffect(()=>{const ac=new AbortController();setError('');void request(path+'/work',{signal:ac.signal}).then(v=>{if(!ac.signal.aborted)setWork(parseWork(v));}).catch(()=>{if(!ac.signal.aborted)setError('Не удалось загрузить работу.');});return()=>ac.abort()},[request,path,reload]);
 const item=work?.items[index];
 function resetDraft(){setFeedback(item?.result?.feedback??'');setCorrect(item?.result?.correct??null);setPoints(item?.result?.points??null);setOverlay(item?.result?.teacherDrawing??null);}
 useEffect(resetDraft,[item]);
 const dirty=Boolean(item&&work?.attempt.submittedAt&&!readonly&&(feedback!==(item.result?.feedback??'')||correct!==(item.result?.correct??null)||points!==(item.result?.points??null)||JSON.stringify(overlay)!==JSON.stringify(item.result?.teacherDrawing??null)));
 useEffect(()=>{onDirty?.(dirty);return()=>onDirty?.(false);},[dirty,onDirty]);
 async function mutate(kind:'review-item'|'reopen'){
  if(!work||!item||busy||readonly||kind==='reopen'&&dirty)return;
  const body=kind==='review-item'?{version:work.attempt.version,itemId:item.itemId,correct,...(item.answerKind==='manual'&&points!==null?{points}:{}),feedback:feedback.trim(),teacherDrawing:overlay}:{};const fingerprint=JSON.stringify([kind,body]);const operationId=retry.current?.fingerprint===fingerprint?retry.current.operationId:crypto.randomUUID();retry.current={fingerprint,operationId};setBusy(true);onBusy(true);setError('');setNotice('');
  try{await request(path+'/'+kind,{method:'POST',body:{...body,operationId}});if(kind==='review-item')setWork(parseWork(await request(path+'/work')));else setReload(x=>x+1);retry.current=null;setNotice(kind==='review-item'?'Проверка сохранена.':'Повторная сдача разрешена.');onSaved();}
  catch{setError('Сервер не подтвердил операцию. Обновите работу, чтобы проверить состояние, или повторите с теми же данными.');}finally{setBusy(false);onBusy(false);}
 }
 if(!work||!item)return error?<div role="alert">{error} <button type="button" onClick={()=>setReload(x=>x+1)}>Повторить</button></div>:<LoadingState variant="list" rows={3}>Загружаем работу…</LoadingState>;
 const canReview=!readonly&&!!work.attempt.submittedAt;const auto=item.answerKind!=='manual';const shared=item.sharedStatement?.length&&JSON.stringify(item.sharedStatement)!==JSON.stringify(item.statement)?item.sharedStatement:null;const sharedOwner=work.items.find(t=>t.stimulusId&&t.stimulusId===item.stimulusId&&t.provider===item.provider&&t.stimulusPosition===1)??item;const maximum=item.maxPoints??item.result?.maxPoints??1;
 return <section className="tdz-native-review" data-tas-structured-review>
 {showTitle&&<h3>{work.title}</h3>}
 <div className="tdz-native-actions"><strong>{work.scorePercent==null?'Проверка не завершена':'Доля баллов по работе: '+work.scorePercent+'%'}</strong>{work.policy.allowResubmission&&canReview&&<button type="button" disabled={busy||dirty} onClick={()=>void mutate('reopen')}>Разрешить повторную сдачу</button>}</div>
 <nav aria-label="Задания работы">{work.items.map((t,i)=><button type="button" key={t.itemId} aria-pressed={index===i} disabled={busy||dirty} onClick={()=>{setIndex(i);setNotice('');}}>{i+1} · № {t.number}{t.result?.correct===true?' ✓':t.result?.correct===false?' ×':''}</button>)}</nav>
 {dirty&&<p role="status">Есть несохранённые изменения. Сохраните проверку или <button type="button" disabled={busy} onClick={resetDraft}>Отменить изменения</button>.</p>}
 {error&&<p role="alert">{error} <button type="button" disabled={busy} onClick={()=>setReload(x=>x+1)}>Обновить</button></p>}{notice&&<p role="status">{notice}</p>}
 <div className="tdz-native-review-cols"><div><h3>№ {item.number} · {item.topic}</h3>
 {shared&&<><h4>Исходное условие комплекта</h4><HomeworkStatement api={api} task={{id:sharedOwner.taskId,revision:sharedOwner.revision,statement:shared,choices:[]}}/></>}<HomeworkStatement api={api} task={{id:item.taskId,revision:item.revision,statement:item.statement,choices:item.choices}}/>
 <h4>Ответ ученика</h4><p>{item.draft?.answer||'Ответ не введён.'}</p>{Array.isArray(item.draft?.rows)&&<div className="tdz-native-table"><table aria-label="Табличный ответ ученика"><tbody>{item.draft.rows.map((row,i)=>Array.isArray(row)?<tr key={i}><th scope="row">{i+1}</th>{row.map((cell,j)=><td key={j}>{typeof cell==="string"||typeof cell==="number"?String(cell):""}</td>)}</tr>:null)}</tbody></table></div>}
 {item.result?.answer!=null&&typeof item.result.answer==='object'&&'accepted' in item.result.answer&&Array.isArray(item.result.answer.accepted)&&<p className="tdz-dim">Эталон ответа: {item.result.answer.accepted.filter(x=>typeof x==='string').join(' / ')}</p>}
 <h4>Проверка</h4>{item.result?.points!=null&&<p>Баллы: {item.result.points} из {maximum}</p>}{auto?<p>{item.result?.correct===true?'Ответ верный':item.result?.correct===false?'Ответ неверный':'Нет автоматической оценки'}</p>:<><p>Письменное решение · ручная проверка учителем</p>{points!=null&&points>0&&points<maximum&&<p>Частично верно</p>}<label><span>Баллы (максимум {maximum})</span><input type="number" min={0} max={maximum} step="0.01" value={points??''} disabled={!canReview||busy} onChange={e=>{const p=e.currentTarget.value===''?null:Math.min(maximum,Math.max(0,Number(e.currentTarget.value)));setPoints(p);setCorrect(p===null?null:p===maximum)}}/></label><div className="tdz-native-actions"><button type="button" aria-pressed={correct===true} disabled={!canReview||busy} onClick={()=>{setCorrect(true);setPoints(maximum)}}>Верно</button><button type="button" aria-pressed={points===0} disabled={!canReview||busy} onClick={()=>{setCorrect(false);setPoints(0)}}>Неверно</button></div></>}
 {item.result?.solution&&<details><summary>Эталон решения</summary><HomeworkStatement api={api} task={{id:item.taskId,revision:item.revision,statement:item.result.solution.flatMap(s=>'blocks' in s?[...(s.title?[{type:'text' as const,text:s.title+'\n'}]:[]),...s.blocks]:[s]),choices:[]}}/></details>}
 <label><span>Комментарий учителя</span><textarea rows={4} maxLength={2000} value={feedback} disabled={!canReview||busy} onChange={e=>setFeedback(e.currentTarget.value)}/></label>
 {canReview&&<button className="tdz-primary" type="button" disabled={busy||correct===null} onClick={()=>void mutate('review-item')}>{busy?'Сохраняем…':'Сохранить проверку'}</button>}</div>
 <div><DrawingBoard key={item.itemId} original={item.draft?.drawing} overlay={overlay} onChange={setOverlay} disabled={!canReview||busy}/>{work.attempt.submittedAt?attachments:null}</div></div>
 {work.history?.length? <details><summary>Предыдущие сдачи</summary>{work.history.map(h=><p key={h.id}>{new Date(h.submittedAt).toLocaleString('ru-RU')} · {h.scorePercent??'Не проверено'}</p>)}</details>:null}
 </section>;
}
