import {localZone} from '../../shared/local-time';
import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {Button} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import {ErrorState,LoadingState} from '../../shared/ReadState';
import type {StudioAuthorBridge} from './StudioAuthorBridge';
import {useLeaveGuard} from '../leave-guard';
import type {TeacherCabinetController} from '../mount-controller';
import type {GenerationCapabilities,GenerationSpec,GenerationStatus,GenerationTemplate} from './studio-generation-api';

export type Fields={levels:string[];width:string;height:string;depth:string;side:string;radius:string;intro:string;pairs:{term:string;definition:string}[]};
export const initial=(template:GenerationTemplate):Fields=>({levels:['-2','0','2'],width:'3',height:template==='square-pyramid'?'6':'4',depth:'5',side:'4',radius:'3',intro:'',pairs:[{term:'',definition:''},{term:'',definition:''}]});
const number=(raw:string)=>raw.trim()!==''&&/^-?\d+$/.test(raw)?Number(raw):NaN;
export function generationSpec(template:GenerationTemplate,title:string,fields:Fields):GenerationSpec{
 const shared={schemaVersion:1 as const,title:title.trim()};
 switch(template){
  case 'parameter-level':return {...shared,template,options:{levels:fields.levels.map(number)}};
  case 'right-triangle':return {...shared,template,options:{width:number(fields.width),height:number(fields.height)}};
  case 'circle-radius':return {...shared,template,options:{radius:number(fields.radius)}};
  case 'cube':return {...shared,template,options:{side:number(fields.side)}};
  case 'cuboid':return {...shared,template,options:{width:number(fields.width),depth:number(fields.depth),height:number(fields.height)}};
  case 'square-pyramid':return {...shared,template,options:{side:number(fields.side),height:number(fields.height)}};
  case 'fact-matching':return {...shared,template,options:{intro:fields.intro.trim(),pairs:fields.pairs.map(p=>({term:p.term.trim(),definition:p.definition.trim()}))}};
 }
}
type Pending={operationId:string;spec:GenerationSpec};
type Page={items:GenerationStatus[];nextOffset:number|null};
const labels={queued:'В очереди',running:'Создаём урок',ready:'Готов к просмотру',failed:'Создание не удалось',cancelled:'Отменён'} as const;
const format=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:localZone});
const active=(value:GenerationStatus|null)=>value?.state==='queued'||value?.state==='running';
export function TemplateFields({template,value,onChange}:{template:GenerationTemplate;value:Fields;onChange:(value:Fields)=>void}){
 const num=(key:'width'|'height'|'depth'|'side'|'radius',label:string,min=1,max=20,step=1)=><label>{label}<input required type="number" step={step} min={min} max={max} value={value[key]} onChange={e=>onChange({...value,[key]:e.target.value})}/></label>;
 if(template==='parameter-level')return <div>
  <p>Выберите от одного до пяти разных целых уровней a от −10 до 10. Урок объяснит, сколько решений имеет x² = a.</p>
  {value.levels.map((level,i)=><div className="tas-studio-actions" key={i}><label>Уровень {i+1}<input required type="number" min={-10} max={10} step={1} value={level} onChange={e=>onChange({...value,levels:value.levels.map((n,k)=>i===k?e.target.value:n)})}/></label><Button disabled={value.levels.length===1} onClick={()=>onChange({...value,levels:value.levels.filter((_,k)=>i!==k)})} aria-label={'Удалить уровень '+(i+1)}>Убрать</Button></div>)}
  <Button disabled={value.levels.length>=5} onClick={()=>onChange({...value,levels:[...value.levels,'']})}>Добавить уровень</Button>
 </div>;
 if(template==='right-triangle')return <div className="tas-studio-actions">{num('width','Первый катет')}{num('height','Второй катет')}</div>;
 if(template==='circle-radius')return num('radius','Радиус');
 if(template==='cube')return num('side','Ребро куба');
 if(template==='cuboid')return <div className="tas-studio-actions">{num('width','Ширина')}{num('depth','Глубина')}{num('height','Высота')}</div>;
 if(template==='square-pyramid')return <div className="tas-studio-actions">{num('side','Сторона основания')}{num('height','Высота',3,30,3)}</div>;
 return <div style={{display:'grid',gap:12,minWidth:0}}>
  <p>Добавьте собственные учебные факты любого предмета. Конструктор оформит вводный текст и упражнение, но не проверяет достоверность фактов.</p>
  <label>Введение<textarea rows={4} required maxLength={800} placeholder="Что ученику нужно вспомнить или заметить?" value={value.intro} onChange={e=>onChange({...value,intro:e.target.value})}/></label>
  {value.pairs.map((pair,i)=><div className="tas-studio-panel" key={i}><div className="tas-studio-actions"><strong>Пара {i+1}</strong><Button disabled={value.pairs.length<=2} onClick={()=>onChange({...value,pairs:value.pairs.filter((_,n)=>n!==i)})} aria-label={'Удалить пару '+(i+1)}>Убрать</Button></div>
   <label>Термин {i+1}<input required maxLength={120} value={pair.term} onChange={e=>onChange({...value,pairs:value.pairs.map((p,n)=>n===i?{...p,term:e.target.value}:p)})}/></label>
   <label>Определение {i+1}<textarea required maxLength={160} rows={2} value={pair.definition} onChange={e=>onChange({...value,pairs:value.pairs.map((p,n)=>n===i?{...p,definition:e.target.value}:p)})}/></label>
  </div>)}
  <Button disabled={value.pairs.length>=6} onClick={()=>onChange({...value,pairs:[...value.pairs,{term:'',definition:''}]})}>Добавить пару</Button>
 </div>;
}
export function StudioGenerationDialog({host,onOpen,onBusy,shared}:{shared:StudioAuthorBridge;host:TeacherCabinetController;onOpen:(id:string)=>void;onBusy:(busy:boolean)=>void}){
 const api=useMemo(()=>shared.createStudioGenerationApi(host.authorizedRequest),[host]);
 const [cap,setCap]=useState<GenerationCapabilities|null>(null),[capError,setCapError]=useState(''),[capLoad,setCapLoad]=useState(0);
 const [template,setTemplate]=useState<GenerationTemplate>('fact-matching'),[title,setTitle]=useState(''),[fields,setFields]=useState(()=>initial('fact-matching'));
 const [pending,setPending]=useState<Pending|null>(null),[busy,setBusy]=useState<'create'|'cancel'|'draft'|null>(null),[notice,setNotice]=useState('');
 const [page,setPage]=useState<Page|null>(null),[offset,setOffset]=useState(0),[listError,setListError]=useState(''),[listLoad,setListLoad]=useState(0);
 const [selected,setSelected]=useState<string|null>(null),[detail,setDetail]=useState<GenerationStatus|null>(null),[detailError,setDetailError]=useState(''),[detailLoad,setDetailLoad]=useState(0);
 const write=useRef<AbortController|null>(null),alive=useRef(true),materialized=useRef(new Map<string,string>());
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;write.current?.abort();onBusy(false);};},[]);
 useLeaveGuard(host.registerLeaveGuard,()=>!write.current);
 useEffect(()=>{
  const controller=new AbortController();setCapError('');
  void api.capabilities(controller.signal).then(value=>{if(controller.signal.aborted)return;setCap(value);if(!value.templates.some(x=>x.id===template)){setTemplate(value.templates[0]!.id);setFields(initial(value.templates[0]!.id));}},error=>{if(!controller.signal.aborted)setCapError(shared.generationError(error,'Не удалось получить шаблоны.'));});
  return()=>controller.abort();
 },[api,capLoad]);
 useEffect(()=>{
  const controller=new AbortController();setListError('');setPage(null);
  void api.list(offset,controller.signal).then(value=>{if(!controller.signal.aborted)setPage(value);},error=>{if(!controller.signal.aborted)setListError(shared.generationError(error,'Не удалось загрузить историю запросов.'));});
  return()=>controller.abort();
 },[api,offset,listLoad]);
 useEffect(()=>{
  if(!selected)return;
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  const refresh=async()=>{
   try{
    const value=await api.read(selected,controller.signal);if(controller.signal.aborted)return;setDetail(value);setDetailError('');
    if(active(value))timer=setTimeout(()=>void refresh(),1300);
    else setPage(current=>current?{...current,items:current.items.map(item=>item.id===selected?{...value,document:null}:item)}:current);
   }catch(error){if(!controller.signal.aborted)setDetailError(shared.generationError(error,'Не удалось подтвердить состояние запроса.'));}
  };
  void refresh();return()=>{controller.abort();if(timer)clearTimeout(timer);};
 },[api,selected,detailLoad]);
 function select(id:string){setSelected(id);setDetail(null);setDetailError('');setDetailLoad(n=>n+1);setNotice('');}
 function begin(kind:NonNullable<typeof busy>){
  if(write.current)return null;const controller=new AbortController();write.current=controller;onBusy(true);setBusy(kind);setNotice('');return controller;
 }
 function end(controller:AbortController){if(write.current===controller){write.current=null;onBusy(false);if(alive.current)setBusy(null);}}
 async function enqueue(event:FormEvent){
  event.preventDefault();if(!cap?.available||write.current)return;
  const spec=pending?.spec??generationSpec(template,title,fields);
  if(!shared.validGenerationSpec(spec)){setNotice('Проверьте название, параметры и неповторяющиеся учебные факты.');return;}
  if(new TextEncoder().encode(JSON.stringify({operationId:'0'.repeat(36),spec})).length>4096){setNotice('Сократите введённый текст до общего лимита 4 КБ.');return;}
  const item=pending??{operationId:crypto.randomUUID(),spec};
  const controller=begin('create');if(!controller)return;setPending(item);
  try{
   const requestId=await api.enqueue(item.operationId,item.spec,controller.signal);if(!alive.current||controller.signal.aborted)return;
   setPending(null);select(requestId);setOffset(0);setListLoad(n=>n+1);
  }catch(error){
   if(!alive.current||controller.signal.aborted)return;
   const code=(error as {status?:number})?.status;
   if(code&&code<500)setPending(null);
   setNotice(shared.generationError(error,code&&code<500?'Не удалось создать запрос.':'Не удалось подтвердить запрос. Повторите с прежними параметрами.'));
  }finally{end(controller);}
 }
 async function cancel(){
  if(!detail||!active(detail))return;
  const controller=begin('cancel');if(!controller)return;
  try{await api.cancel(detail.id,controller.signal);if(alive.current&&!controller.signal.aborted)setDetailLoad(n=>n+1);}
  catch(error){if(alive.current&&!controller.signal.aborted){setNotice(shared.generationError(error,'Не удалось подтвердить отмену. Обновите состояние.'));setDetailLoad(n=>n+1);}}
  finally{end(controller);}
 }
 async function open(){
  if(detail?.state!=='ready'||!detail.document)return;
  if(detail.originLessonId){onOpen(detail.originLessonId);return;}
  const controller=begin('draft');if(!controller)return;
  const lessonId=materialized.current.get(detail.id)??crypto.randomUUID();materialized.current.set(detail.id,lessonId);
  try{const draft=await api.materialize(detail.id,lessonId,controller.signal);if(alive.current&&!controller.signal.aborted)onOpen(draft.id);}
  catch(error){if(alive.current&&!controller.signal.aborted){setNotice(shared.generationError(error,'Не удалось подтвердить создание черновика. Повторите с тем же запросом.'));setDetailLoad(n=>n+1);}}
  finally{end(controller);}
 }
 const templates=cap?[...cap.templates].sort((a,b)=>Number(b.id==='fact-matching')-Number(a.id==='fact-matching')):[];
 return <div data-tas-studio-generation style={{display:'grid',gap:16,minWidth:0}}>
  <p>Локальный конструктор, без внешнего ИИ. По строго заданным шаблонам создаёт редактируемый урок. Ничего не публикуется и не отправляется ученикам автоматически.</p>
  {!cap&&!capError?<LoadingState variant="cards" rows={3}>Загружаем доступные шаблоны…</LoadingState>:capError?<ErrorState>{capError} <Button onClick={()=>setCapLoad(n=>n+1)}>Повторить загрузку шаблонов</Button></ErrorState>:cap?.available?
   <form onSubmit={event=>void enqueue(event)} aria-label="Параметры создания урока" noValidate>
    <fieldset disabled={!!busy||!!pending} style={{display:'grid',gap:12,minWidth:0}}>
     <label>Название урока<input required maxLength={140} value={title} onChange={e=>setTitle(e.target.value)}/></label>
     <label>Шаблон урока<TasSelect value={template} onChange={e=>{const next=e.target.value as GenerationTemplate;setTemplate(next);setFields(initial(next));setNotice('');}}>{templates.map(t=><option key={t.id} value={t.id}>{t.id==='fact-matching'?'Любой предмет · '+t.label:'Математика · '+t.label}</option>)}</TasSelect></label>
     <TemplateFields template={template} value={fields} onChange={setFields}/>
    </fieldset>
    <div className="tas-studio-actions"><Button type="submit" variant="primary" disabled={!!busy}>{busy==='create'?'Создаём запрос…':pending?'Повторить запрос':'Сформировать черновик'}</Button></div>
   </form>:<p role="status">Локальный конструктор сейчас отключён; обычный редактор доступен.</p>}
  {notice&&<p role="alert">{notice}</p>}
  {selected&&<section data-tas-surface className="tas-studio-panel" aria-label="Состояние создания урока">
   <h3>Состояние запроса</h3>
   {detailError&&<ErrorState>{detailError} <Button onClick={()=>setDetailLoad(n=>n+1)}>Обновить состояние</Button></ErrorState>}
   {!detail&&!detailError&&<LoadingState>Проверяем запрос…</LoadingState>}
   {detail&&<><h4>{detail.title}</h4><p role="status">{labels[detail.state]}</p>
    {active(detail)?<div className="tas-studio-actions"><Button disabled={!!busy} onClick={()=>void cancel()}>{busy==='cancel'?'Отменяем…':'Отменить запрос'}</Button><Button disabled={!!busy} onClick={()=>setDetailLoad(n=>n+1)}>Обновить состояние</Button></div>:null}
    {detail.state==='failed'&&<p>Конструктор не подтвердил корректный урок. Черновик не создан; можно сформировать новый запрос.</p>}
    {detail.state==='cancelled'&&<p>Запрос отменён. Ничего не опубликовано.</p>}
    {detail.state==='ready'&&detail.document&&!detailError&&<>
     <h4>Предпросмотр созданного урока</h4>
     <p>Интерактивы в предпросмотре не сохраняют результаты. Проверьте содержание перед созданием черновика.</p>
     <shared.StudioRenderer key={detail.id} document={detail.document} mode="teacher-preview"/>
     <details><summary>Происхождение и версии</summary><dl style={{overflowWrap:'anywhere'}}><dt>Провайдер</dt><dd>{detail.provider}</dd><dt>Модель</dt><dd>{detail.model}</dd><dt>Версия шаблона</dt><dd>{detail.templateVersion}</dd><dt>Версия запроса</dt><dd>{detail.promptVersion}</dd><dt>Схема</dt><dd>{detail.schemaVersion} · {detail.schemaSha256}</dd><dt>Хеш запроса</dt><dd>{detail.inputSha256}</dd><dt>Хеш результата</dt><dd>{detail.documentSha256}</dd><dt>Хеш версии запроса</dt><dd>{detail.promptSha256}</dd></dl></details>
     <Button variant="primary" disabled={!!busy} onClick={()=>void open()}>{busy==='draft'?'Открываем черновик…':detail.originLessonId?'Открыть существующий черновик':'Открыть в редакторе'}</Button>
    </>}
   </>}
  </section>}
  <section data-tas-surface className="tas-studio-panel" aria-label="История создания уроков">
   <div className="tas-studio-actions"><h3>История запросов</h3><Button disabled={!!busy} onClick={()=>setListLoad(n=>n+1)}>Обновить историю</Button></div>
   {listError?<ErrorState>{listError}</ErrorState>:!page?<LoadingState variant="list" rows={3}>Загружаем историю…</LoadingState>:page.items.length?<ul className="tas-studio-rows">{page.items.map(row=><li key={row.id} className="tas-studio-actions"><div><strong>{row.title}</strong><p>{labels[row.state]} · {format.format(new Date(row.createdAt))}</p></div><Button disabled={!!busy} aria-label={'Открыть запрос: '+row.title} onClick={()=>select(row.id)}>Открыть запрос</Button></li>)}</ul>:<p>Запросов создания пока нет.</p>}
   <div className="tas-studio-actions">{offset>0&&<Button disabled={!!busy} onClick={()=>setOffset(n=>Math.max(0,n-20))}>Предыдущие запросы</Button>}{page?.nextOffset!=null&&<Button disabled={!!busy} onClick={()=>setOffset(page.nextOffset!)}>Следующие запросы</Button>}</div>
  </section>
 </div>;
}
