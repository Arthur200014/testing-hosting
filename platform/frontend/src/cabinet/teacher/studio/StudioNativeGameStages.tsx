import {useEffect,useRef,useState,type ComponentType} from 'react';
import {Button} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import {ErrorState,LoadingState} from '../../shared/ReadState';
import type {StudioBlock} from '../../shared/studio/document';
import type {StudioAuthorBridge} from './StudioAuthorBridge';
import type {NativeGameBlock} from './studio-plan-api';
import type {StudioApi,StudioLessonRow} from './studio-api';

export type NativeGameFields=ComponentType<{block:StudioBlock;onChange:(value:StudioBlock)=>void}>;
export type NativeGameVersionChoice={lessonId:string;version:number;blockId:string;title:string;label:string};
const games:Record<NativeGameBlock['type'],string>={maze:'Лабиринт ответов','error-detective':'Математический детектив','safe-quest':'Математический сейф','proof-bridge':'Мост доказательств','paper-factory':'Математическая фабрика','math-sort':'Математическая сортировка'};
const gameLabel=(block:NativeGameBlock)=>{const config=block.config as {label?:string;title?:string};return games[block.type]+' · '+(config.title??config.label??'Игровой блок');};
export function NativeGameStage({shared,Fields,game,disabled,onChange}:{shared:StudioAuthorBridge;Fields:NativeGameFields;game:NativeGameBlock|null;disabled:boolean;onChange:(game:NativeGameBlock|null)=>void}){
 return <div className="tas-studio-compose-source">
  <label>Механика игры<TasSelect disabled={disabled} value={game?.type??''} onChange={e=>{const type=e.target.value as NativeGameBlock['type'];onChange(type&&Object.hasOwn(games,type)?shared.createNativeGame(type,'game-'+crypto.randomUUID()):null);}}><option value="">Выберите игру</option>{Object.entries(games).map(([id,title])=><option key={id} value={id}>{title}</option>)}</TasSelect></label>
  {game&&<><p>Создаётся редактируемый образец. Замените учебное содержание, ответы и объяснения своими проверенными задачами. Это не ИИ-генерация.</p>
   <fieldset disabled={disabled} className="tas-studio-compose-fields"><Fields key={game.id} block={game} onChange={next=>{if(next.type===game.type&&next.id===game.id)onChange(next as NativeGameBlock);}}/></fieldset>
   <p role="status">{shared.isNativeGameBlock(game)?'Структура игры заполнена. Проверьте математику.':'Заполните обязательные поля и исправьте структуру игры.'}</p>
  </>}
 </div>;
}
export function NativeGameVersionStage({shared,api,lessons,value,disabled,onBusy,onChange}:{shared:StudioAuthorBridge;api:StudioApi;lessons:StudioLessonRow[]|null;value:NativeGameVersionChoice|null;disabled:boolean;onBusy:(busy:boolean)=>void;onChange:(choice:NativeGameVersionChoice|null)=>void}){
 const [lessonId,setLessonId]=useState(value?.lessonId??''),[version,setVersion]=useState(value?.version??1),[loaded,setLoaded]=useState<{title:string;lessonId:string;version:number;items:{block:NativeGameBlock;page:number;index:number}[]}|null>(null),[selected,setSelected]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const work=useRef<AbortController|null>(null);
 useEffect(()=>()=>{work.current?.abort();if(work.current)onBusy(false);},[]);
 const lesson=lessons?.find(l=>l.id===lessonId),item=loaded?.items.find(i=>i.block.id===selected),locked=disabled||busy;
 const invalidate=()=>{setLoaded(null);setSelected('');setError('');};
 async function load(){
  if(!lesson||!Number.isInteger(version)||version<1||version>(lesson.latestVersion??0)||work.current)return;
  const ctrl=new AbortController();work.current=ctrl;setBusy(true);onBusy(true);invalidate();
  try{const source=await api.version(lesson.id,version,ctrl.signal);const items=source.document.pages.flatMap((page,i)=>page.blocks.flatMap((block,j)=>shared.isNativeGameBlock(block)?[{block,page:i+1,index:j+1}]:[]));
   if(!ctrl.signal.aborted)setLoaded({title:source.document.title,lessonId:source.id,version:source.version,items});}
  catch{if(!ctrl.signal.aborted)setError('Не удалось открыть выбранную опубликованную версию.');}
  finally{if(work.current===ctrl){work.current=null;onBusy(false);if(!ctrl.signal.aborted)setBusy(false);}}
 }
 if(value)return <div className="tas-studio-compose-source-part"><strong>{value.title} · версия {value.version}</strong><p>{value.label}</p><p>Выбран один конкретный игровой блок неизменяемой опубликованной версии. Сервер закрепит хэши блока и документа при проверке структуры.</p><Button disabled={locked} onClick={()=>{onChange(null);invalidate();}}>Выбрать другой блок</Button></div>;
 return <div className="tas-studio-compose-source">
  <p>Переиспользуйте ровно одну готовую игру из ранее опубликованного урока. Остальные сцены не копируются. Черновики и чужие недоступные уроки не используются.</p>
  {lessons===null?<LoadingState>Загружаем опубликованные уроки…</LoadingState>:<><label>Опубликованный урок<TasSelect disabled={locked} value={lessonId} onChange={e=>{setLessonId(e.target.value);setVersion(lessons.find(l=>l.id===e.target.value)?.latestVersion??1);invalidate();}}><option value="">Выберите урок</option>{lessons.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</TasSelect></label>{!lessons.length&&<p>Пока нет доступных опубликованных уроков.</p>}</>}
  {lesson&&<><label>Опубликованная версия<input type="number" min={1} max={lesson.latestVersion??1} disabled={locked} value={version||''} onChange={e=>{setVersion(Number(e.target.value));invalidate();}}/></label><Button disabled={locked||!Number.isInteger(version)||version<1||version>(lesson.latestVersion??0)} onClick={()=>void load()}>{busy?'Загружаем…':'Открыть редакцию'}</Button></>}
  {error&&<ErrorState>{error}</ErrorState>}
  {loaded&&<><strong>{loaded.title} · версия {loaded.version}</strong>{loaded.items.length?<label>Игра в редакции<TasSelect disabled={locked} value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Выберите точный игровой блок</option>{loaded.items.map(i=><option key={i.block.id} value={i.block.id}>Сцена {i.page}, блок {i.index} · {gameLabel(i.block)}</option>)}</TasSelect></label>:<p>В этой редакции нет поддерживаемых нативных игр.</p>}
   {item&&<><div className="tas-studio-compose-source-part"><strong>{gameLabel(item.block)}</strong><p>Сцена {item.page}, блок {item.index}. Выбор не изменяет опубликованный урок.</p></div><Button disabled={locked} variant="primary" onClick={()=>onChange({lessonId:loaded.lessonId,version:loaded.version,blockId:item.block.id,title:loaded.title,label:gameLabel(item.block)})}>Использовать эту игру</Button></>}
  </>}
 </div>;
}
