import {LoadingState} from '../../shared/ReadState';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {createPracticeApi,practiceVariantErrorMessage,type Task,type Catalog,type PracticeTransport,type PracticeApi,type Block,type Page,type Selection} from '../../shared/practice/practice-api';
import {PracticeMath} from '../../shared/practice/math';
import {BankChoices,useBankTopics} from '../../shared/practice/BankChoices';
import {practiceTextBoundary} from '../../shared/practice/practice-text';
import {TasSelect} from '../../shared/TasSelect';
import {DataNumber} from '../../shared/data-motion';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {validateBankItems,bankUnits,editBankUnit,isLinkedBankTask} from './homework-data';
import './native-homework.css';

const exams=['ЕГЭ (профильный уровень)','ЕГЭ (профильный уровень, сборник Ященко 2027)','ЕГЭ (базовый уровень)','ОГЭ','ЕГЭ (профильный уровень, 2027)'];
const linked=isLinkedBankTask;
const examShort=(exam:string)=>exam===exams[0]?'ЕГЭ · профиль':exam===exams[1]?'ЕГЭ · Ященко 2027':exam===exams[2]?'ЕГЭ · база':exam===exams[4]?'ЕГЭ · профиль 2027':exam;
const shortSource=(source:string)=>source.length>16?'…'+source.slice(-15):source;
const levelLabel=(level:string)=>level==='easy'?'Лёгкая':level==='medium'?'Средняя':level==='hard'?'Сложная':/^\d+$/.test(level)?'Ур. '+level:level;
// Show an honest text excerpt, not a cropped condition/image or a raw LaTeX string.
function taskExcerpt(task:Task){
 const textBlocks=task.statement.filter(b=>b.type==='text'&&b.text.trim());
 const first=linked(task)&&textBlocks.length>1?textBlocks[textBlocks.length-1]:textBlocks[0];
 const text=first?.type==='text'?first.text.replace(/\s+/g,' ').trim():'';
 if(!text)return task.statement.some(b=>b.type==='image')?'Содержит рисунок':'Формула или условие в просмотре';
 return text.length>132?text.slice(0,132).replace(/\s+\S*$/,'')+'…':text;
}
type HomeworkAssetEntry={abort:AbortController;refs:number;url:string;promise:Promise<string>};
const homeworkAssets=new WeakMap<PracticeApi,Map<string,HomeworkAssetEntry>>();
/** Revision-pinned, authenticated reads shared between a visible thumbnail and full preview.
 * Object URLs exist only while this editor has a consumer; route/account cleanup releases them. */
function acquireHomeworkAsset(api:PracticeApi,task:Pick<Task,'id'|'revision'|'placementId'>,block:Extract<Block,{type:'image'|'attachment'}>){
 let cache=homeworkAssets.get(api);if(!cache){cache=new Map();homeworkAssets.set(api,cache);}
 const key=JSON.stringify([task.id,task.revision,task.placementId,block.type,block.assetId]);let entry=cache.get(key);
 if(!entry){
  const abort=new AbortController(),created:HomeworkAssetEntry={abort,refs:0,url:'',promise:Promise.resolve('')};
  created.promise=api.asset({kind:'task',id:task.id,revision:task.revision,placementId:task.placementId,assetId:block.assetId,...(block.type==='attachment'?{attachment:true as const}:{})},abort.signal).then(blob=>{abort.signal.throwIfAborted();created.url=URL.createObjectURL(blob);return created.url;}).catch(error=>{if(cache.get(key)===created)cache.delete(key);throw error;});
  cache.set(key,created);entry=created;
 }
 const current=entry;current.refs++;
 return {promise:current.promise,release:()=>{if(--current.refs>0)return;current.abort.abort();if(current.url)URL.revokeObjectURL(current.url);if(cache!.get(key)===current)cache!.delete(key);}};
}
function HomeworkImageViewer({url,alt,onClose}:{url:string;alt:string;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);useNativeDialog(ref);
 return <dialog ref={ref} className="tse-image-viewer" aria-label="Увеличенный рисунок" onCancel={e=>{e.preventDefault();onClose();}}><header><strong>Рисунок к задаче</strong><button type="button" aria-label="Закрыть рисунок" onClick={onClose}>×</button></header><div className="tse-image-viewer-scroll" tabIndex={0}><img src={url} alt={alt}/></div></dialog>;
}
function Asset({api,task,block,thumbnail=false,zoomable=false}:{api:PracticeApi;task:Pick<Task,'id'|'revision'|'placementId'>;block:Extract<Block,{type:'image'|'attachment'}>;thumbnail?:boolean;zoomable?:boolean}){
 const [url,setUrl]=useState(''),[failed,setFailed]=useState(false),[retry,setRetry]=useState(0),[zoom,setZoom]=useState(false);
 useEffect(()=>{let active=true;setUrl('');setFailed(false);const handle=acquireHomeworkAsset(api,task,block);void handle.promise.then(value=>{if(active)setUrl(value);}).catch(()=>{if(active)setFailed(true);});return()=>{active=false;handle.release();};},[api,task.id,task.revision,task.placementId,block.assetId,block.type,retry]);
 if(failed)return <span className="tdz-native-asset-error" role="alert">Материал недоступен <button type="button" onClick={()=>setRetry(n=>n+1)}>Повторить</button></span>;
 if(!url)return <span role="status">Загружаем материал…</span>;
 if(block.type==='attachment')return <a href={url} download={block.alt}>Скачать материал</a>;
 const alt=block.alt||'Рисунок к задаче',image=<img src={url} alt={alt} decoding="async" className={thumbnail?'tdz-native-thumbnail-image':undefined}/>;
 return zoomable?<><button type="button" className="tse-image-zoom" aria-label="Увеличить рисунок" onClick={()=>setZoom(true)}>{image}<small>Нажмите для увеличения</small></button>{zoom&&<HomeworkImageViewer url={url} alt={alt} onClose={()=>setZoom(false)}/>}</>:image;
}
export function HomeworkIllustration({api,task}:{api:PracticeApi;task:Pick<Task,'id'|'revision'|'placementId'|'statement'>}){
 const node=useRef<HTMLDivElement>(null),[visible,setVisible]=useState(false);
 const image=task.statement.find((b):b is Extract<Block,{type:'image'}>=>b.type==='image');
 useEffect(()=>{if(!image||!node.current)return;if(typeof IntersectionObserver==='undefined'){setVisible(true);return;}const target=node.current;const observer=new IntersectionObserver(rows=>{if(rows.some(r=>r.isIntersecting)){setVisible(true);observer.disconnect();}},{root:target.closest('.tse-bank-list'),rootMargin:'140px 0px'});observer.observe(target);return()=>observer.disconnect();},[task.id,task.revision,task.placementId,image?.assetId]);
 if(!image)return null;
 return <div ref={node} className="tse-task-illustration" aria-label="Рисунок к задаче">{visible?<Asset api={api} task={task} block={image} thumbnail/>:<span>Рисунок</span>}</div>;
}
export function HomeworkStatement({api,task,zoomable=false}:{api:PracticeApi;task:Pick<Task,'id'|'revision'|'placementId'|'statement'|'choices'>;zoomable?:boolean}){
 return <div className="tdz-native-statement">{task.statement.map((b,i)=>b.type==='math'?<PracticeMath key={i} latex={b.latex} display={b.display}/>:b.type==='text'?<span key={i}>{practiceTextBoundary(task.statement[i-1],b)}{b.text}</span>:<Asset key={i} api={api} task={task} block={b} zoomable={zoomable}/>)}{task.choices.length>0&&<ol>{task.choices.map((c,i)=><li key={i}>{c}</li>)}</ol>}</div>;
}
type Props={transport:PracticeTransport;items:Task[];onChange:(items:Task[],points?:Record<string,number>)=>void;programName?:string;points:Record<string,number>;onPoints:(points:Record<string,number>)=>void;onPendingChange?:(pending:boolean)=>void;mobilePane:'bank'|'selection';onMobilePane:(pane:'bank'|'selection')=>void};
export function NativeBankBuilder({transport,items,onChange,programName,points,onPoints,onPendingChange,mobilePane,onMobilePane}:Props){
 const api=useMemo(()=>createPracticeApi(transport),[transport]);
 const summaryPrefix=useId();
 const [mode,setMode]=useState<'fast'|'advanced'>('fast'),[catalog,setCatalog]=useState<Catalog|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[reload,setReload]=useState(0);
 const [quick,setQuick]=useState<Selection[]>([]),[kit,setKit]=useState<Task[]|null>(null),[kitLoading,setKitLoading]=useState(false);
 const [exam,setExam]=useState(items[0]?.exam||''),[number,setNumber]=useState(0),[topic,setTopic]=useState(''),[subtopic,setSubtopic]=useState(''),[difficulty,setDifficulty]=useState(''),[bankIds,setBankIds]=useState<string[]>([]),[query,setQuery]=useState(''),[count,setCount]=useState(1),[offset,setOffset]=useState(0),[page,setPage]=useState<Page<Task>|null>(null),[replace,setReplace]=useState<string|null>(null),[preview,setPreview]=useState<Task|null>(null);
 const request=useRef<AbortController|null>(null),kitRequest=useRef<AbortController|null>(null),kitPanel=useRef<HTMLElement|null>(null),kitReturn=useRef<HTMLButtonElement|null>(null),variantPin=useRef<{fingerprint:string;id:string}|null>(null);
 useEffect(()=>()=>{request.current?.abort();kitRequest.current?.abort();},[]);
 useEffect(()=>{onPendingChange?.(loading||kitLoading);return()=>onPendingChange?.(false);},[loading,kitLoading,onPendingChange]);
 useEffect(()=>{const ac=new AbortController();setError('');void api.catalog(ac.signal).then(value=>{if(ac.signal.aborted)return;setCatalog(value);setExam(prev=>prev||value.tracks.find(t=>t.subject==='Математика'&&exams.includes(t.exam)&&t.exam===(programName?.toLocaleLowerCase('ru').includes('огэ')?'ОГЭ':programName?.toLocaleLowerCase('ru').includes('баз')?'ЕГЭ (базовый уровень)':programName?.toLocaleLowerCase('ru').includes('ященко')?'ЕГЭ (профильный уровень, сборник Ященко 2027)':'ЕГЭ (профильный уровень)'))?.exam||value.tracks.find(t=>t.subject==='Математика'&&exams.includes(t.exam))?.exam||'');}).catch(()=>{if(!ac.signal.aborted)setError('Не удалось загрузить банк задач.');});return()=>ac.abort()},[api,reload,programName]);
 const facets=useBankTopics(api,catalog,bankIds),trackTopics=catalog?.topics.filter(t=>t.exam===exam&&t.subject==='Математика')??[];
 const numbers=[...new Set(trackTopics.map(t=>t.number))].sort((a,b)=>a-b);
 const topics=[...new Set(trackTopics.filter(t=>t.number===number).map(t=>t.topic))];
 const subs=[...new Set(trackTopics.filter(t=>t.number===number&&t.topic===topic&&t.subtopic).map(t=>t.subtopic!))];
 const filters={exam,subject:'Математика',...(number?{number}:{}),...(topic?{topic}:{}),...(subtopic?{subtopic}:{}),...(difficulty?{difficulty}:{}),...(bankIds.length?{bankIds}:{}),...(query.trim()?{search:query.trim()}:{}),offset,limit:8};
 useEffect(()=>{if(mode!=='advanced'||!exam)return;const ac=new AbortController();setPage(null);setError('');const timer=setTimeout(()=>void api.tasks(filters,ac.signal).then(p=>{if(!ac.signal.aborted)setPage(p);}).catch(()=>{if(!ac.signal.aborted)setError('Не удалось загрузить задания.');}),200);return()=>{clearTimeout(timer);ac.abort();}},[api,mode,exam,number,topic,subtopic,difficulty,bankIds,query,offset,reload]);
 useEffect(()=>{kitRequest.current?.abort();kitRequest.current=null;setKit(null);setPreview(null);setKitLoading(false);},[exam,number,topic,subtopic,difficulty,bankIds,query,mode,reload]);
 useEffect(()=>{if(kit||preview)kitPanel.current?.focus({preventScroll:true});},[kit,preview]);
 function closeKit(){setKit(null);setPreview(null);requestAnimationFrame(()=>{if(kitReturn.current&&!kitReturn.current.disabled)kitReturn.current.focus();else kitReturn.current?.closest<HTMLElement>('.tdz-native-result-list')?.focus();});}
 function previewTask(task:Task,button:HTMLButtonElement){kitReturn.current=button;setPreview(task);}
 function changePage(next:number){kitRequest.current?.abort();kitRequest.current=null;setKitLoading(false);setPreview(null);setKit(null);setOffset(next);}
 function askReplacement(unit:Task[]){onMobilePane('bank');selectReplacement(unit);}
 async function previewExact(anchor:Task,button:HTMLButtonElement){
  if(kitLoading)return;kitReturn.current=button;const ac=new AbortController();kitRequest.current?.abort();kitRequest.current=ac;setKitLoading(true);setKit(null);setPreview(null);setError('');
  try{const family=await api.linkedFamily(anchor,bankIds,ac.signal);if(!ac.signal.aborted)setKit(family);}
  catch{if(!ac.signal.aborted)setError('Не удалось подтвердить именно этот комплект 1–5 в выбранных банках. Обновите список или выберите другой комплект.');}
  finally{if(!ac.signal.aborted)setKitLoading(false);}
 }
 function resetNumber(n:number){setNumber(n);setTopic('');setSubtopic('');setOffset(0);}
 function add(next:Task[]){try{if(replace){const edit=editBankUnit(items,points,replace,next);onChange(edit.items,edit.points);}else{const combined=[...items,...next];validateBankItems(combined);onChange(combined);}setReplace(null);setError('');return true;}catch(e){setError((e as Error).message);return false;}}
 function currentSelections(n:number,whole=false):Selection[]{const theme={...(topic?{topic}:{}),...(subtopic?{subtopic}:{})};return whole||exam==='ОГЭ'&&n<=5?[1,2,3,4,5].map(number=>({number,count:1,...(number===1?theme:{})})): [{number:n,count,...theme}];}
 function queueNumber(){if(!number)return;const next=currentSelections(number);const combined=[...quick.filter(s=>!next.some(t=>t.number===s.number&&(exam==='ОГЭ'&&t.number<=5||t.topic===s.topic&&t.subtopic===s.subtopic))),...next];if(combined.reduce((n,s)=>n+s.count,0)>50){setError('Не более 50 задач.');return;}setQuick(combined);setError('');}
 async function generate(n:number,whole=false,queued=false){
  if(loading||(!n&&!quick.length)||!exam||facets.pending)return;const ac=new AbortController();request.current?.abort();request.current=ac;setLoading(true);setError('');
  const selections=queued&&quick.length?quick:currentSelections(n,whole);
  const input={title:'Подбор домашнего задания',exam,subject:'Математика',selections,...(difficulty?{difficulty}:{}),...(bankIds.length?{bankIds}:{})};
  const fingerprint=JSON.stringify(input);const id=variantPin.current?.fingerprint===fingerprint?variantPin.current.id:crypto.randomUUID();variantPin.current={fingerprint,id};
  try{const variant=await api.createVariant({id,...input},ac.signal);if(variant.tasks.some(t=>t.placementId)){setError('Задания с новой нумерацией доступны в Практике, но пока не поддерживаются в домашних работах.');return;}const next:Task[]=[];for(const ref of variant.tasks)next.push(await api.task(ref,ac.signal));if(!ac.signal.aborted){if(add(next)&&queued)setQuick([]);variantPin.current=null;}}
  catch(e){if(!ac.signal.aborted)setError(practiceVariantErrorMessage(e));}finally{if(!ac.signal.aborted)setLoading(false);}
 }
 function remove(id:string){try{const edit=editBankUnit(items,points,id);onChange(edit.items,edit.points);setReplace(null);setError('');}catch(e){setError((e as Error).message);}}
 const units=bankUnits(items);
 const activeFilters=[topic,subtopic,difficulty,bankIds.length].filter(Boolean).length;
 const totalPoints=items.reduce((sum,t)=>sum+(points[t.id]??1),0);
 const resetFilters=()=>{setTopic('');setSubtopic('');setDifficulty('');setBankIds([]);setOffset(0);};
 function move(i:number,d:number){const next=[...units];if(i+d<0||i+d>=next.length)return;[next[i],next[i+d]]=[next[i+d],next[i]];onChange(next.flat());}
 function selectReplacement(unit:Task[]){setKit(null);setQuick([]);setReplace(unit[0].id);setExam(unit[0].exam);resetNumber(unit[0].number);setDifficulty(unit[0].difficulty||'');setTopic(unit[0].topic);setSubtopic(unit[0].subtopic||'');setMode('advanced');}
 return <section data-tas-native-bank-builder data-mode={mode} data-mobile-pane={mobilePane} className="tdz-native-builder" aria-label="Конструктор из банка задач">
 <div className="tdz-native-top">
  <div className="tdz-native-modes" role="group" aria-label="Режим конструктора"><button type="button" aria-label="Быстрый подбор" aria-pressed={mode==='fast'} disabled={loading||kitLoading} onClick={()=>setMode('fast')}>Быстрый</button><button type="button" aria-label="Расширенный конструктор" aria-pressed={mode==='advanced'} disabled={loading||kitLoading} onClick={()=>setMode('advanced')}>Расширенный</button></div>
  {mode==='advanced'&&page&&<span className="tdz-native-results-count" role="status">Найдено: {page.total}</span>}
 </div>
 {error&&<p role="alert" className="tdz-msg">{error} <button type="button" onClick={()=>setReload(x=>x+1)}>Обновить банк</button></p>}
 {!catalog?error?null:<LoadingState variant="list" rows={4}>Загружаем банк задач…</LoadingState>:<div className="tdz-native-grid"><div className="tdz-native-bank" tabIndex={-1}>
 <div className="tdz-native-bank-controls"><div className="tdz-native-filters" data-mode={mode}>
 <label className={items.length?'tdz-native-exam tdz-native-exam--locked':'tdz-native-exam'}><span>Экзамен</span><TasSelect aria-label="Экзамен" value={exam} title={items.length?'Экзамен закреплён выбранными задачами':exam} aria-describedby={items.length?summaryPrefix+'-locked':undefined} disabled={loading||items.length>0} onChange={e=>{setExam(e.currentTarget.value);setBankIds([]);resetNumber(0);setQuick([]);}}>{catalog.tracks.filter(t=>t.subject==='Математика'&&exams.includes(t.exam)).map(t=><option key={t.exam} value={t.exam}>{examShort(t.exam)}</option>)}</TasSelect>{items.length>0&&<span className="tdz-sr-only" id={summaryPrefix+'-locked'}>Чтобы сменить экзамен, уберите выбранные задания.</span>}</label>
 <label className="tdz-native-number"><span>Номер</span><TasSelect value={number} onChange={e=>resetNumber(Number(e.currentTarget.value))}><option value={0}>Все номера</option>{numbers.filter(n=>exam!=='ОГЭ'||n===1||n>5).map(n=><option key={n} value={n}>{exam==='ОГЭ'&&n===1?'1–5 · общий блок':'№ '+n}</option>)}</TasSelect></label>
 {mode==='fast'&&!(exam==='ОГЭ'&&number<=5)&&<label className="tdz-native-count"><span>Количество</span><input type="number" min={1} max={20} value={count} onChange={e=>setCount(Math.max(1,Math.min(20,Number(e.currentTarget.value)||1)))}/></label>}
 {mode==='advanced'&&<label className="tdz-native-search"><span>Поиск</span><input type="search" placeholder="Поиск задачи" value={query} onChange={e=>{setQuery(e.currentTarget.value);setOffset(0)}}/></label>}
 <details className="tdz-native-filter-disclosure">
  <summary><span>Фильтры</span>{activeFilters>0&&<span className="tdz-native-filter-count" aria-label={`Активных фильтров: ${activeFilters}`}>{activeFilters}</span>}</summary>
  <div className="tdz-native-filter-body">
   {number>0&&<><label><span>{exam==='ОГЭ'&&number===1?'Тема комплекта 1–5':'Тема'}</span><TasSelect value={topic} onChange={e=>{setTopic(e.currentTarget.value);setSubtopic('');setOffset(0)}}><option value="">Все темы</option>{topics.map(t=><option key={t}>{t}</option>)}</TasSelect></label><label><span>Прототип</span><TasSelect value={subtopic} onChange={e=>{setSubtopic(e.currentTarget.value);setOffset(0)}}><option value="">Все прототипы</option>{subs.map(t=><option key={t}>{t}</option>)}</TasSelect></label></>}
   <label><span>Сложность</span><TasSelect value={difficulty} onChange={e=>{setDifficulty(e.currentTarget.value);setOffset(0)}}><option value="">Любая</option>{catalog.difficulties.map(d=><option key={d}>{d}</option>)}</TasSelect></label>
   <BankChoices banks={catalog.banks} bankIds={bankIds} onChange={ids=>{setBankIds(ids);setOffset(0)}} disabled={loading||kitLoading}/>
   {activeFilters>0&&<button type="button" className="tdz-native-reset" onClick={resetFilters}>Сбросить фильтры</button>}
  </div>
 </details>
 </div>
 {mode==='fast'&&facets.pending&&<p role="status" className="tdz-dim">Уточняем количество задач…</p>}
 {mode==='fast'&&bankIds.length>0&&number>0&&!facets.pending&&!facets.error&&<p className="tdz-dim">Доступно по выбранным банкам: {facets.topics.filter(t=>t.exam===exam&&t.subject==='Математика'&&t.number===number&&(!topic||t.topic===topic)&&(!subtopic||t.subtopic===subtopic)).reduce((n,t)=>n+t.count,0)}</p>}
 {exam==='ОГЭ'&&number===1&&<p className="tdz-dim">Комплект 1–5 добавляется целиком. Для другого комплекта измените тему.</p>}
 {mode==='fast'&&<div className="tdz-native-quick"><div className="tdz-native-actions"><button type="button" disabled={!number||loading} onClick={queueNumber} aria-label="Добавить номер в подбор">+ Номер в подбор</button>{quick.length>0&&<button type="button" className="tdz-native-link" disabled={loading} onClick={()=>setQuick([])}>Очистить подбор</button>}</div>{quick.length>0&&<div className="tdz-native-quick-list" aria-label="Подбор по номерам">{quick.map((s,i)=><span key={i}>№ {s.number} × {s.count}</span>)}</div>}</div>}</div>
 {mode==='fast'?<button type="button" className={items.length?'tdz-native-generate':'tdz-native-generate tdz-primary'} disabled={(!number&&!quick.length)||loading||facets.pending} onClick={()=>void generate(number,exam==='ОГЭ'&&number===1,mode==='fast'&&quick.length>0)}>{loading?'Подбираем…':exam==='ОГЭ'&&number===1&&!quick.length?'Подобрать комплект 1–5 по фильтрам':'Подобрать задачи'}</button>:
 <div className="tdz-native-results" data-preview={kit||preview?'true':'false'}>
 {kit||preview?<section ref={kitPanel} {...(kit?{'data-tas-linked-kit-preview':true}:{'data-tas-bank-task-preview':preview!.id})} className="tdz-native-preview" aria-label={kit?'Точный комплект 1–5':'Полное условие задачи'} tabIndex={-1}>
  <header className="tdz-native-preview-head"><h3>{kit?'Комплект 1–5 · '+kit[0].topic:'№ '+preview!.number+' · '+preview!.topic}</h3><button type="button" className="tdz-native-link" onClick={closeKit}>К списку</button></header>
  <div className="tdz-native-preview-scroll" tabIndex={0} role="region" aria-label="Полное условие">{kit?kit.map(t=><article key={t.id}><strong>№ {t.number} · {t.topic}</strong><HomeworkStatement api={api} task={t}/></article>):<HomeworkStatement api={api} task={preview!}/>}</div>
  <div className="tdz-native-preview-actions">{(preview?.placementId||kit?.some(t=>t.placementId))&&<span className="tdz-dim">Доступно в Практике</span>}<button type="button" className="tdz-primary" disabled={loading||kitLoading||!!preview?.placementId||kit?.some(t=>!!t.placementId)||(!kit&&items.some(x=>x.id===preview!.id))} onClick={()=>{if(add(kit??[preview!]))closeKit();}}>{kit?(replace?'Заменить этим комплектом':'Добавить этот комплект'):(items.some(x=>x.id===preview!.id)?'✓ Добавлено':replace?'Заменить':'Добавить')}</button><button type="button" onClick={closeKit}>Закрыть просмотр</button></div>
 </section>:null}
 <div className="tdz-native-result-list" hidden={Boolean(kit||preview)} tabIndex={0} role="region" aria-label="Список задач банка">
 {kitLoading&&<LoadingState>Загружаем выбранный комплект 1–5…</LoadingState>}
 {!page?(error||mode!=='advanced'?null:<LoadingState variant="list" rows={4}>Ищем задачи…</LoadingState>):page.items.length?page.items.map(t=>{const selected=items.some(x=>x.id===t.id),canLink=!linked(t)||Boolean(t.provider&&t.stimulusId&&t.stimulusPosition===t.number);return <article key={t.id+'/'+(t.placementId??'')} data-tas-bank-task={t.id} data-added={selected}>
 <div className="tdz-native-task-summary" id={summaryPrefix+'-'+t.id+(t.placementId?'-'+t.placementId:'')}><header><span className="tdz-native-task-number">№ {t.number}</span><strong>{t.topic}</strong><span className="tdz-native-source-id" title={t.sourceId}>{shortSource(t.sourceId)}</span>{t.difficulty&&<span className="tdz-native-level" title={'Сложность: '+t.difficulty} aria-label={'Сложность: '+t.difficulty}>{levelLabel(t.difficulty)}</span>}</header><p>{taskExcerpt(t)}</p>{linked(t)&&!canLink&&<p className="tdz-dim">Точный комплект не подтверждён. Используйте быстрый подбор по теме.</p>}</div>
 <div className="tdz-native-row-actions">{!linked(t)&&<button type="button" className="tdz-native-preview-button" disabled={kitLoading} onClick={e=>previewTask(t,e.currentTarget)} aria-label={'Условие задачи № '+t.number} aria-describedby={summaryPrefix+'-'+t.id+(t.placementId?'-'+t.placementId:'')}>Условие</button>}<button type="button" className="tdz-native-add" aria-describedby={summaryPrefix+'-'+t.id+(t.placementId?'-'+t.placementId:'')} aria-label={t.placementId&&!linked(t)?'Доступно только в Практике':selected?'✓ Добавлено':linked(t)?'Просмотреть этот комплект 1–5':replace?'Заменить':'Добавить'} disabled={loading||kitLoading||selected||!canLink||!!t.placementId&&!linked(t)} onClick={e=>linked(t)?void previewExact(t,e.currentTarget):add([t])}>{t.placementId&&!linked(t)?'В Практике':selected?'✓ Добавлено':linked(t)?'Комплект 1–5':replace?'Заменить':'+ Добавить'}</button></div>
 </article>}):<p>По этим фильтрам задач нет.</p>}
 </div>
 {page&&!kit&&!preview&&<nav aria-label="Страницы банка"><span aria-live="polite">{page.total?offset+1:0}–{Math.min(offset+8,page.total)} / {page.total}</span><div><button type="button" disabled={kitLoading||!offset} onClick={()=>changePage(Math.max(0,offset-8))}>Назад</button><button type="button" disabled={kitLoading||offset+8>=page.total} onClick={()=>changePage(offset+8)}>Далее</button></div></nav>}</div>}
 </div><section tabIndex={-1} className="tdz-native-selection" data-tas-selected-pins aria-label="Выбранные задачи"><div className="tdz-native-selection-head"><h3>Выбранные задачи</h3><span aria-live="polite"><DataNumber value={items.length} motionKey={summaryPrefix+':count'}/> задач · <DataNumber value={totalPoints} motionKey={summaryPrefix+':points'}/> баллов</span></div><div className="tdz-native-selected-list" tabIndex={0} role="region" aria-label="Состав домашнего задания">
 {replace&&<p className="tdz-native-replace">Выберите замену <button type="button" onClick={()=>setReplace(null)}>Отмена</button></p>}
 {!items.length&&<p className="tdz-native-selection-empty">Здесь будут задания, которые вы добавите из банка.</p>}
 {units.map((unit,i)=><article key={unit[0].id}><header><span className="tdz-native-unit-index">{i+1}</span><strong>{unit.length>1?'№ 1–5 · '+unit[0].topic+(unit[0].subtopic?' · '+unit[0].subtopic:''):'№ '+unit[0].number+' · '+unit[0].topic}<span className="tdz-native-unit-source" title={unit[0].sourceId}>{shortSource(unit[0].sourceId)}</span></strong><span className="tdz-native-unit-points">{unit.reduce((sum,t)=>sum+(points[t.id]??1),0)} б.</span></header>
 <details><summary>Условия и баллы</summary><p className="tdz-dim">Баллы только для этой работы.</p>{unit.map(t=><div key={t.id} className="tdz-native-unit-detail"><HomeworkStatement api={api} task={t}/><label><span>№ {t.number} · максимум баллов работы</span><input type="number" min={1} max={10} value={points[t.id]??1} onChange={e=>onPoints({...points,[t.id]:Math.max(1,Math.min(10,Math.round(Number(e.currentTarget.value)||1)))})}/></label></div>)}</details>
 <div className="tdz-native-actions"><button type="button" disabled={loading||i===0} onClick={()=>move(i,-1)} aria-label="Выше">↑</button><button type="button" disabled={loading||i===units.length-1} onClick={()=>move(i,1)} aria-label="Ниже">↓</button><button type="button" className="tdz-native-link" disabled={loading} onClick={()=>askReplacement(unit)}>Заменить</button><button type="button" className="tdz-native-link" disabled={loading} onClick={()=>remove(unit[0].id)}>Убрать</button></div></article>)}</div></section></div>}
 </section>;
}
