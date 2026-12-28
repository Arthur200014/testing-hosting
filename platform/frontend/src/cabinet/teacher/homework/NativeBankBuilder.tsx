import {useEffect,useMemo,useRef,useState} from 'react';
import {createPracticeApi,practiceVariantErrorMessage,type Task,type Catalog,type PracticeTransport,type PracticeApi,type Block,type Page,type Selection} from '../../shared/practice/practice-api';
import {PracticeMath} from '../../shared/practice/math';
import {practiceTextBoundary} from '../../shared/practice/practice-text';
import {TasSelect} from '../../shared/TasSelect';
import {validateBankItems,bankUnits,editBankUnit,isLinkedBankTask} from './homework-data';
import './native-homework.css';

const exams=['ЕГЭ (профильный уровень)','ЕГЭ (профильный уровень, сборник Ященко 2027)','ЕГЭ (базовый уровень)','ОГЭ'];
const linked=isLinkedBankTask;
function Asset({api,task,block}:{api:PracticeApi;task:Pick<Task,'id'|'revision'>;block:Extract<Block,{type:'image'|'attachment'}>}){
 const [url,setUrl]=useState(''),[failed,setFailed]=useState(false);
 useEffect(()=>{const abort=new AbortController();let objectUrl='';setUrl('');setFailed(false);void api.asset({kind:'task',id:task.id,revision:task.revision,assetId:block.assetId,...(block.type==='attachment'?{attachment:true as const}:{})},abort.signal).then(blob=>{if(abort.signal.aborted)return;objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);}).catch(()=>{if(!abort.signal.aborted)setFailed(true);});return()=>{abort.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};},[api,task.id,task.revision,block.assetId,block.type]);
 return failed?<span role="alert">Материал недоступен</span>:url?block.type==='image'?<img src={url} alt={block.alt||'Рисунок к задаче'}/>:<a href={url} download={block.alt}>Скачать материал</a>:<span role="status">Загружаем материал…</span>;
}
export function HomeworkStatement({api,task}:{api:PracticeApi;task:Pick<Task,'id'|'revision'|'statement'|'choices'>}){
 return <div className="tdz-native-statement">{task.statement.map((b,i)=>b.type==='math'?<PracticeMath key={i} latex={b.latex} display={b.display}/>:b.type==='text'?<span key={i}>{practiceTextBoundary(task.statement[i-1],b)}{b.text}</span>:<Asset key={i} api={api} task={task} block={b}/>)}{task.choices.length>0&&<ol>{task.choices.map((c,i)=><li key={i}>{c}</li>)}</ol>}</div>;
}
type Props={transport:PracticeTransport;items:Task[];onChange:(items:Task[],points?:Record<string,number>)=>void;programName?:string;points:Record<string,number>;onPoints:(points:Record<string,number>)=>void;onPendingChange?:(pending:boolean)=>void};
export function NativeBankBuilder({transport,items,onChange,programName,points,onPoints,onPendingChange}:Props){
 const api=useMemo(()=>createPracticeApi(transport),[transport]);
 const [mode,setMode]=useState<'fast'|'advanced'>('fast'),[catalog,setCatalog]=useState<Catalog|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[reload,setReload]=useState(0);
 const [quick,setQuick]=useState<Selection[]>([]),[kit,setKit]=useState<Task[]|null>(null),[kitLoading,setKitLoading]=useState(false);
 const [exam,setExam]=useState(items[0]?.exam||''),[number,setNumber]=useState(0),[topic,setTopic]=useState(''),[subtopic,setSubtopic]=useState(''),[difficulty,setDifficulty]=useState(''),[bankId,setBankId]=useState(''),[query,setQuery]=useState(''),[count,setCount]=useState(1),[offset,setOffset]=useState(0),[page,setPage]=useState<Page<Task>|null>(null),[replace,setReplace]=useState<string|null>(null);
 const request=useRef<AbortController|null>(null),kitRequest=useRef<AbortController|null>(null),kitPanel=useRef<HTMLElement|null>(null),kitReturn=useRef<HTMLButtonElement|null>(null),variantPin=useRef<{fingerprint:string;id:string}|null>(null);
 useEffect(()=>()=>{request.current?.abort();kitRequest.current?.abort();},[]);
 useEffect(()=>{onPendingChange?.(loading||kitLoading);return()=>onPendingChange?.(false);},[loading,kitLoading,onPendingChange]);
 useEffect(()=>{const ac=new AbortController();setError('');void api.catalog(ac.signal).then(value=>{if(ac.signal.aborted)return;setCatalog(value);setExam(prev=>prev||value.tracks.find(t=>t.subject==='Математика'&&exams.includes(t.exam)&&t.exam===(programName?.toLocaleLowerCase('ru').includes('огэ')?'ОГЭ':programName?.toLocaleLowerCase('ru').includes('баз')?'ЕГЭ (базовый уровень)':programName?.toLocaleLowerCase('ru').includes('ященко')?'ЕГЭ (профильный уровень, сборник Ященко 2027)':'ЕГЭ (профильный уровень)'))?.exam||value.tracks.find(t=>t.subject==='Математика'&&exams.includes(t.exam))?.exam||'');}).catch(()=>{if(!ac.signal.aborted)setError('Не удалось загрузить банк задач.');});return()=>ac.abort()},[api,reload,programName]);
 const trackTopics=catalog?.topics.filter(t=>t.exam===exam&&t.subject==='Математика')??[];
 const numbers=[...new Set(trackTopics.map(t=>t.number))].sort((a,b)=>a-b);
 const topics=[...new Set(trackTopics.filter(t=>t.number===number).map(t=>t.topic))];
 const subs=[...new Set(trackTopics.filter(t=>t.number===number&&t.topic===topic&&t.subtopic).map(t=>t.subtopic!))];
 const filters={exam,subject:'Математика',...(number?{number}:{}),...(topic?{topic}:{}),...(subtopic?{subtopic}:{}),...(difficulty?{difficulty}:{}),...(bankId?{bankId}:{}),...(query.trim()?{search:query.trim()}:{}),offset,limit:8};
 useEffect(()=>{if(mode!=='advanced'||!exam)return;const ac=new AbortController();setPage(null);setError('');const timer=setTimeout(()=>void api.tasks(filters,ac.signal).then(p=>{if(!ac.signal.aborted)setPage(p);}).catch(()=>{if(!ac.signal.aborted)setError('Не удалось загрузить задания.');}),200);return()=>{clearTimeout(timer);ac.abort();}},[api,mode,exam,number,topic,subtopic,difficulty,bankId,query,offset,reload]);
 useEffect(()=>{kitRequest.current?.abort();kitRequest.current=null;setKit(null);setKitLoading(false);},[exam,number,topic,subtopic,difficulty,bankId,query,mode,reload]);
 useEffect(()=>{if(kit){kitPanel.current?.focus({preventScroll:true});kitPanel.current?.scrollIntoView({block:'nearest'});}},[kit]);
 function closeKit(){setKit(null);requestAnimationFrame(()=>kitReturn.current?.focus({preventScroll:true}));}
 async function previewExact(anchor:Task,button:HTMLButtonElement){
  if(kitLoading)return;kitReturn.current=button;const ac=new AbortController();kitRequest.current?.abort();kitRequest.current=ac;setKitLoading(true);setKit(null);setError('');
  try{const family=await api.linkedFamily(anchor,bankId||undefined,ac.signal);if(!ac.signal.aborted)setKit(family);}
  catch{if(!ac.signal.aborted)setError('Не удалось подтвердить именно этот комплект 1–5 в выбранном банке. Обновите список или выберите другой комплект.');}
  finally{if(!ac.signal.aborted)setKitLoading(false);}
 }
 function resetNumber(n:number){setNumber(n);setTopic('');setSubtopic('');setOffset(0);}
 function add(next:Task[]){try{if(replace){const edit=editBankUnit(items,points,replace,next);onChange(edit.items,edit.points);}else{const combined=[...items,...next];validateBankItems(combined);onChange(combined);}setReplace(null);setError('');return true;}catch(e){setError((e as Error).message);return false;}}
 function currentSelections(n:number,whole=false):Selection[]{const theme={...(topic?{topic}:{}),...(subtopic?{subtopic}:{})};return whole||exam==='ОГЭ'&&n<=5?[1,2,3,4,5].map(number=>({number,count:1,...(number===1?theme:{})})): [{number:n,count,...theme}];}
 function queueNumber(){if(!number)return;const next=currentSelections(number);const combined=[...quick.filter(s=>!next.some(t=>t.number===s.number&&(exam==='ОГЭ'&&t.number<=5||t.topic===s.topic&&t.subtopic===s.subtopic))),...next];if(combined.reduce((n,s)=>n+s.count,0)>50){setError('Не более 50 задач.');return;}setQuick(combined);setError('');}
 async function generate(n:number,whole=false,queued=false){
  if(loading||(!n&&!quick.length)||!exam)return;const ac=new AbortController();request.current?.abort();request.current=ac;setLoading(true);setError('');
  const selections=queued&&quick.length?quick:currentSelections(n,whole);
  const input={title:'Подбор домашнего задания',exam,subject:'Математика',selections,...(difficulty?{difficulty}:{}),...(bankId?{bankId}:{})};
  const fingerprint=JSON.stringify(input);const id=variantPin.current?.fingerprint===fingerprint?variantPin.current.id:crypto.randomUUID();variantPin.current={fingerprint,id};
  try{const variant=await api.createVariant({id,...input},ac.signal);const next:Task[]=[];for(const ref of variant.tasks)next.push(await api.task(ref,ac.signal));if(!ac.signal.aborted){if(add(next)&&queued)setQuick([]);variantPin.current=null;}}
  catch(e){if(!ac.signal.aborted)setError(practiceVariantErrorMessage(e));}finally{if(!ac.signal.aborted)setLoading(false);}
 }
 function remove(id:string){try{const edit=editBankUnit(items,points,id);onChange(edit.items,edit.points);setReplace(null);setError('');}catch(e){setError((e as Error).message);}}
 const units=bankUnits(items);
 const activeFilters=[topic,subtopic,difficulty,bankId].filter(Boolean).length;
 const totalPoints=items.reduce((sum,t)=>sum+(points[t.id]??1),0);
 const resetFilters=()=>{setTopic('');setSubtopic('');setDifficulty('');setBankId('');setOffset(0);};
 function move(i:number,d:number){const next=[...units];if(i+d<0||i+d>=next.length)return;[next[i],next[i+d]]=[next[i+d],next[i]];onChange(next.flat());}
 function selectReplacement(unit:Task[]){setKit(null);setQuick([]);setReplace(unit[0].id);setExam(unit[0].exam);resetNumber(unit[0].number);setDifficulty(unit[0].difficulty||'');setTopic(unit[0].topic);setSubtopic(unit[0].subtopic||'');setMode('advanced');}
 return <section data-tas-native-bank-builder className="tdz-native-builder" aria-label="Конструктор из банка задач">
 <div className="tdz-native-top">
  <div className="tdz-native-modes" role="group" aria-label="Режим конструктора"><button type="button" aria-label="Быстрый подбор" aria-pressed={mode==='fast'} disabled={loading||kitLoading} onClick={()=>setMode('fast')}>Быстрый</button><button type="button" aria-label="Расширенный конструктор" aria-pressed={mode==='advanced'} disabled={loading||kitLoading} onClick={()=>setMode('advanced')}>Расширенный</button></div>
  {mode==='advanced'&&page&&<span className="tdz-native-results-count" role="status">Найдено: {page.total}</span>}
 </div>
 {error&&<p role="alert" className="tdz-msg">{error} <button type="button" onClick={()=>setReload(x=>x+1)}>Обновить банк</button></p>}
 {!catalog?<p role="status">Загружаем банк задач…</p>:<div className="tdz-native-grid"><div className="tdz-native-bank">
 <div className="tdz-native-filters" data-mode={mode}>
 <label className={items.length?'tdz-native-exam tdz-native-exam--locked':'tdz-native-exam'}><span className="tdz-sr-only">Экзамен</span><TasSelect value={exam} disabled={loading||items.length>0} onChange={e=>{setExam(e.currentTarget.value);resetNumber(0);setQuick([]);}}>{catalog.tracks.filter(t=>t.subject==='Математика'&&exams.includes(t.exam)).map(t=><option key={t.exam} value={t.exam}>{t.exam}</option>)}</TasSelect></label>
 <label className="tdz-native-number"><span className="tdz-sr-only">Номер</span><TasSelect value={number} onChange={e=>resetNumber(Number(e.currentTarget.value))}><option value={0}>Все номера</option>{numbers.filter(n=>exam!=='ОГЭ'||n===1||n>5).map(n=><option key={n} value={n}>{exam==='ОГЭ'&&n===1?'1–5 · общий блок':'№ '+n}</option>)}</TasSelect></label>
 {mode==='fast'&&!(exam==='ОГЭ'&&number<=5)&&<label className="tdz-native-count"><span>Количество</span><input type="number" min={1} max={20} value={count} onChange={e=>setCount(Math.max(1,Math.min(20,Number(e.currentTarget.value)||1)))}/></label>}
 {mode==='advanced'&&<label className="tdz-native-search"><span className="tdz-sr-only">Поиск</span><input type="search" placeholder="Поиск задачи" value={query} onChange={e=>{setQuery(e.currentTarget.value);setOffset(0)}}/></label>}
 <details className="tdz-native-filter-disclosure">
  <summary><span>Фильтры</span>{activeFilters>0&&<span className="tdz-native-filter-count" aria-label={`Активных фильтров: ${activeFilters}`}>{activeFilters}</span>}</summary>
  <div className="tdz-native-filter-body">
   {number>0&&<><label><span>{exam==='ОГЭ'&&number===1?'Тема комплекта 1–5':'Тема'}</span><TasSelect value={topic} onChange={e=>{setTopic(e.currentTarget.value);setSubtopic('');setOffset(0)}}><option value="">Все темы</option>{topics.map(t=><option key={t}>{t}</option>)}</TasSelect></label><label><span>Прототип</span><TasSelect value={subtopic} onChange={e=>{setSubtopic(e.currentTarget.value);setOffset(0)}}><option value="">Все прототипы</option>{subs.map(t=><option key={t}>{t}</option>)}</TasSelect></label></>}
   <label><span>Сложность</span><TasSelect value={difficulty} onChange={e=>{setDifficulty(e.currentTarget.value);setOffset(0)}}><option value="">Любая</option>{catalog.difficulties.map(d=><option key={d}>{d}</option>)}</TasSelect></label>
   <label><span>Банк</span><TasSelect value={bankId} onChange={e=>{setBankId(e.currentTarget.value);setOffset(0)}}><option value="">Все банки</option>{catalog.banks.map(b=><option key={b.id} value={b.id}>{b.title}</option>)}</TasSelect></label>
   {activeFilters>0&&<button type="button" className="tdz-native-reset" onClick={resetFilters}>Сбросить фильтры</button>}
  </div>
 </details>
 </div>
 {exam==='ОГЭ'&&number===1&&<p className="tdz-dim">Комплект 1–5 добавляется целиком. Для другого комплекта измените тему.</p>}
 {mode==='fast'&&<div className="tdz-native-quick"><div className="tdz-native-actions"><button type="button" disabled={!number||loading} onClick={queueNumber}>Добавить номер в подбор</button>{quick.length>0&&<button type="button" className="tdz-native-link" disabled={loading} onClick={()=>setQuick([])}>Очистить подбор</button>}</div>{quick.length>0&&<div className="tdz-native-quick-list" aria-label="Подбор по номерам">{quick.map((s,i)=><span key={i}>№ {s.number} × {s.count}</span>)}</div>}</div>}
 {mode==='fast'?<button type="button" className={items.length?'tdz-native-generate':'tdz-native-generate tdz-primary'} disabled={(!number&&!quick.length)||loading} onClick={()=>void generate(number,exam==='ОГЭ'&&number===1,mode==='fast'&&quick.length>0)}>{loading?'Подбираем…':exam==='ОГЭ'&&number===1&&!quick.length?'Подобрать комплект 1–5 по фильтрам':'Подобрать задачи'}</button>:
 <div className="tdz-native-results" data-tas-surface>{kitLoading&&<p role="status">Загружаем выбранный комплект 1–5…</p>}{kit&&<section ref={kitPanel} data-tas-linked-kit-preview className="tdz-native-kit" aria-label="Точный комплект 1–5" tabIndex={-1}><h3>Выбранный комплект 1–5 · {kit[0].topic}</h3>{kit.map(t=><article key={t.id} data-tas-surface><strong>№ {t.number} · {t.topic}</strong><HomeworkStatement api={api} task={t}/></article>)}<div className="tdz-native-actions"><button type="button" className="tdz-primary" disabled={loading||kitLoading} onClick={()=>{if(add(kit))closeKit();}}>{replace?'Заменить этим комплектом':'Добавить этот комплект'}</button><button type="button" onClick={closeKit}>Закрыть просмотр</button></div></section>}
 {!page?<p role="status">Ищем задачи…</p>:page.items.length? page.items.map(t=><article key={t.id} data-tas-bank-task={t.id}><header><strong>№ {t.number} · {t.topic}</strong><span>{t.difficulty||'Без уровня'}</span></header><HomeworkStatement api={api} task={t}/><button type="button" className="tdz-native-add" disabled={loading||kitLoading||items.some(x=>x.id===t.id)||linked(t)&&(!t.provider||!t.stimulusId||t.stimulusPosition!==t.number)} onClick={e=>linked(t)?void previewExact(t,e.currentTarget):add([t])}>{items.some(x=>x.id===t.id)?'✓ Добавлено':linked(t)?'Просмотреть этот комплект 1–5':replace?'Заменить':'Добавить'}</button>{linked(t)&&(!t.provider||!t.stimulusId||t.stimulusPosition!==t.number)&&<p className="tdz-dim">Точный комплект не подтверждён. Используйте быстрый подбор по теме.</p>}</article>):<p>По этим фильтрам задач нет.</p>}
 {page&&page.total>8&&<nav aria-label="Страницы банка"><button type="button" disabled={!offset} onClick={()=>setOffset(x=>Math.max(0,x-8))}>Назад</button><span>{offset+1}–{Math.min(offset+8,page.total)} / {page.total}</span><button type="button" disabled={offset+8>=page.total} onClick={()=>setOffset(x=>x+8)}>Далее</button></nav>}</div>}
 </div><section tabIndex={-1} className="tdz-native-selection" data-tas-selected-pins data-tas-surface aria-label="Выбранные задачи"><div className="tdz-native-selection-head"><h3>Выбранные задачи</h3><span aria-live="polite">{items.length} задач · {totalPoints} баллов</span></div>
 {replace&&<p className="tdz-native-replace">Выберите замену <button type="button" onClick={()=>setReplace(null)}>Отмена</button></p>}
 {!items.length&&<p className="tdz-native-selection-empty">Здесь будут задания, которые вы добавите из банка.</p>}
 {units.map((unit,i)=><article key={unit[0].id}><header><span className="tdz-native-unit-index">{i+1}</span><strong>{unit.length>1?'№ 1–5 · '+unit[0].topic+(unit[0].subtopic?' · '+unit[0].subtopic:''):'№ '+unit[0].number+' · '+unit[0].topic}</strong><span className="tdz-native-unit-points">{unit.reduce((sum,t)=>sum+(points[t.id]??1),0)} б.</span></header>
 <details><summary>Условия и баллы</summary><p className="tdz-dim">Баллы только для этой работы.</p>{unit.map(t=><div key={t.id} className="tdz-native-unit-detail"><HomeworkStatement api={api} task={t}/><label><span>№ {t.number} · максимум баллов работы</span><input type="number" min={1} max={10} value={points[t.id]??1} onChange={e=>onPoints({...points,[t.id]:Math.max(1,Math.min(10,Math.round(Number(e.currentTarget.value)||1)))})}/></label></div>)}</details>
 <div className="tdz-native-actions"><button type="button" disabled={loading||i===0} onClick={()=>move(i,-1)} aria-label="Выше">↑</button><button type="button" disabled={loading||i===units.length-1} onClick={()=>move(i,1)} aria-label="Ниже">↓</button><button type="button" className="tdz-native-link" disabled={loading} onClick={()=>selectReplacement(unit)}>Заменить</button><button type="button" className="tdz-native-link" disabled={loading} onClick={()=>remove(unit[0].id)}>Убрать</button></div></article>)}</section></div>}
 </section>;
}
