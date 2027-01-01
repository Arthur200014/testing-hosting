import {useEffect,useMemo,useRef,useState} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import {LoadingState,ErrorState} from '../../shared/ReadState';
import type {StudioAuthorBridge} from './StudioAuthorBridge';
import {NativeGameStage,NativeGameVersionStage,type NativeGameFields,type NativeGameVersionChoice} from './StudioNativeGameStages';
import {StudioPdfTranscriptChooser,type PdfChoice} from './StudioPdfTranscriptChooser';
import type {StudioDocument} from '../../shared/studio/document';
import {useLeaveGuard} from '../leave-guard';
import type {TeacherCabinetController} from '../mount-controller';
import {createPracticeApi,type Task,type Skill} from '../../shared/practice/practice-api';
import type {StudioLessonRow} from './studio-api';
import {generationSpec,initial as generationInitial,TemplateFields,type Fields} from './StudioGenerationDialog';
import type {GenerationTemplate} from './studio-generation-api';
import type {StudioPlanApi,PlanStep,SourcePreview,SkillPreview,PlanPreview,LessonPlan,PendingComposition,NativeGameBlock} from './studio-plan-api';

import type {QuickSetup} from './studio-quick-plan';
import {powerTheory,powerGames,quickTemplateFields} from './studio-quick-content';

type PrivateStep=Extract<PlanStep,{kind:'private-source'}>;
type SourceChoice=Omit<PrivateStep,'id'|'minutes'|'kind'>&{title:string;text:string};
type Material={id:string;title:string;revision:number};
type SkillChoice={skillId:string;contentDigest:string;blockIndex:number;blockSha256:string;title:string;provider:string;text:string};
type StageKind='theory'|'template'|'private-source'|'studio-version'|'practice-task'|'skill-theory'|'teacher-pdf-transcript'|'native-game'|'native-game-version';
type Stage={id:string;minutes:number;kind:StageKind;text:string;template:GenerationTemplate;fields:Fields;source:SourceChoice|null;lessonId:string;version:number;task:Task|null;skill:SkillChoice|null;pdf:PdfChoice|null;game:NativeGameBlock|null;gameVersion:NativeGameVersionChoice|null};
const stageKind:Record<StageKind,string>={theory:'Теория',template:'Интерактивный шаблон','private-source':'Мой текстовый источник','studio-version':'Опубликованный урок','practice-task':'Задание из банка','skill-theory':'Теория из навыков','teacher-pdf-transcript':'PDF: транскрипция учителя','native-game':'Нативная игра','native-game-version':'Готовая игра из урока'};
const templateLabel:Record<GenerationTemplate,string>={'parameter-level':'Параметр: x² = a','right-triangle':'Прямоугольный треугольник','circle-radius':'Окружность','cube':'Куб','cuboid':'Параллелепипед','square-pyramid':'Пирамида','fact-matching':'Сопоставление фактов'};
const makeStage=(kind:StageKind):Stage=>({id:crypto.randomUUID(),minutes:5,kind,text:'',template:'right-triangle',fields:generationInitial('right-triangle'),source:null,lessonId:'',version:1,task:null,skill:null,pdf:null,game:null,gameVersion:null});

function quickStages(quick:QuickSetup|null,shared:StudioAuthorBridge):Stage[]{
 if(!quick)return [makeStage('theory')];
 const extra:StageKind=quick.source==='bank'?'practice-task':quick.source==='pdf'?'teacher-pdf-transcript':quick.source==='txt'?'private-source':'theory';
 const supported=shared.quickTemplate(quick.topic);
 if(supported){
  const template=supported[0],times=shared.quickTemplateTimes(quick);
  const fields=(i:number):Fields=>({...generationInitial(template),...quickTemplateFields(template,quick.program,i)});
  const result:Stage[]=times.map((minutes,i)=>({...makeStage('template'),minutes,template,fields:fields(i)}));
  if(quick.source!=='none')result.splice(1,0,{...makeStage(extra),minutes:5});
  return result;
 }
 if(!shared.quickPowerTopic(quick.topic))return [{...makeStage(extra),minutes:quick.duration}];
 const times=shared.quickTimes(quick),games=powerGames(quick.program,()=>`game-${crypto.randomUUID()}`);
 const stages=[{...makeStage('theory'),text:powerTheory,minutes:times[0]!},...games.map((game,i)=>({...makeStage('native-game'),game,minutes:times[i+1]!}))];
 if(quick.source!=='none')stages.splice(1,0,{...makeStage(extra),minutes:5});
 return stages;
}

function TaskChooser({host,onSelect,disabled,initialExam}:{host:TeacherCabinetController;onSelect:(task:Task)=>void;disabled:boolean;initialExam?:string}){
 const api=useMemo(()=>createPracticeApi({request:host.authorizedRequest,readAsset:host.readPracticeAsset}),[host]);
 const [exam,setExam]=useState(initialExam??'ЕГЭ (профильный уровень)'),[number,setNumber]=useState(''),[search,setSearch]=useState(''),[page,setPage]=useState<{items:Task[];total:number;offset:number;limit:number}|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const work=useRef<AbortController|null>(null);
 useEffect(()=>()=>work.current?.abort(),[]);
 function clear(){work.current?.abort();work.current=null;setLoading(false);setPage(null);}
 async function load(offset=0){
  clear();const ctrl=new AbortController();work.current=ctrl;setLoading(true);setError('');
  try{
   const p=await api.tasks({exam,subject:'Математика',...(number?{number:Number(number)}:{}),search:search.trim(),offset,limit:10},ctrl.signal);
   if(!ctrl.signal.aborted)setPage(p);
  }catch{if(!ctrl.signal.aborted)setError('Не удалось загрузить задания банка.');}
  finally{if(work.current===ctrl){work.current=null;setLoading(false);}}
 }
 const eligible=(t:Task)=>!t.placementId&&t.subject==='Математика'&&!t.stimulusId&&!(t.exam==='ОГЭ'&&t.number>=1&&t.number<=5)&&['exact','manual'].includes(t.answerKind)&&!t.answerSpec&&t.statement.length>0&&t.statement.every(b=>b.type==='text');
 return <section className="tas-studio-compose-source" aria-label="Выбрать задание из банка">
  <p>Пока только полные текстовые условия без связанных задач и изображений. Они показываются в уроке без автопроверки; оценивание остаётся в Практике.</p>
  <label>Экзамен<TasSelect value={exam} disabled={disabled} onChange={e=>{setExam(e.target.value);setNumber('');clear();}}><option value="ЕГЭ (профильный уровень)">ЕГЭ профиль</option><option value="ЕГЭ (базовый уровень)">ЕГЭ база</option><option value="ОГЭ">ОГЭ</option></TasSelect></label>
  <label>Номер задания<input type="number" min={exam==='ОГЭ'?6:1} max={exam==='ОГЭ'?25:exam.includes('базовый')?21:19} disabled={disabled} value={number} onChange={e=>{setNumber(e.target.value);clear();}}/></label>
  <label>Поиск по банку<input disabled={disabled} maxLength={100} value={search} onChange={e=>{setSearch(e.target.value);clear();}}/></label>
  <Button disabled={disabled||loading} onClick={()=>void load()}>{loading?'Загружаем…':'Найти задания'}</Button>
  {error&&<ErrorState>{error}</ErrorState>}
  {page&&<><small>Показано {page.offset+1}–{page.offset+page.items.length} из {page.total}</small>{page.items.filter(eligible).map(t=><article key={t.id} className="tas-studio-compose-source-part"><strong>№ {t.number} · {t.topic}</strong><p>{t.statement.map(b=>b.type==='text'?b.text:'').join('\n')}</p><Button disabled={disabled} onClick={()=>onSelect(t)}>Добавить условие</Button></article>)}
  {!page.items.some(eligible)&&<p>На этой странице нет поддерживаемых текстовых заданий.</p>}
  <div className="tas-studio-actions"><Button disabled={disabled||loading||page.offset===0} onClick={()=>void load(Math.max(0,page.offset-page.limit))}>Предыдущие задания</Button><Button disabled={disabled||loading||page.offset+page.limit>=page.total} onClick={()=>void load(page.offset+page.limit)}>Следующие задания</Button></div></>}
 </section>;
}
function SkillChooser({host,api,onSelect,disabled,shared}:{shared:StudioAuthorBridge;host:TeacherCabinetController;api:StudioPlanApi;onSelect:(source:SkillChoice)=>void;disabled:boolean}){
 const practice=useMemo(()=>createPracticeApi({request:host.authorizedRequest,readAsset:host.readPracticeAsset}),[host]);
 const [exam,setExam]=useState('ЕГЭ (профильный уровень)'),[search,setSearch]=useState(''),[page,setPage]=useState<{items:Skill[];total:number;offset:number;limit:number}|null>(null),[selected,setSelected]=useState(''),[query,setQuery]=useState(''),[result,setResult]=useState<SkillPreview|null>(null),[searched,setSearched]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const work=useRef<AbortController|null>(null);
 useEffect(()=>()=>work.current?.abort(),[]);
 function clear(){work.current?.abort();work.current=null;setLoading(false);setPage(null);setResult(null);setSelected('');}
 async function list(offset=0){
  clear();const ctrl=new AbortController();work.current=ctrl;setLoading(true);setError('');
  try{const p=await practice.skills({exam,subject:'Математика',search:search.trim(),offset,limit:20},ctrl.signal);if(!ctrl.signal.aborted)setPage(p);}
  catch{if(!ctrl.signal.aborted)setError('Не удалось загрузить навыки.');}
  finally{if(work.current===ctrl){work.current=null;setLoading(false);}}
 }
 async function load(offset=0){
  if(!selected||loading||disabled)return;const ctrl=new AbortController();work.current=ctrl;setLoading(true);setError('');setResult(null);
  try{const value=await api.skill(selected,offset?searched:query,offset,ctrl.signal);if(!ctrl.signal.aborted){setResult(value);if(!offset)setSearched(query);}}
  catch(e){if(!ctrl.signal.aborted)setError(shared.planError(e));}
  finally{if(work.current===ctrl){work.current=null;setLoading(false);}}
 }
 return <section className="tas-studio-compose-source" aria-label="Выбрать теорию навыка">
  <p>Только импортированные текстовые блоки с подтверждённым происхождением. Содержимое не прошло независимую методическую проверку: выберите и проверьте его самостоятельно.</p>
  <label>Экзамен<TasSelect disabled={disabled||loading} value={exam} onChange={e=>{setExam(e.target.value);clear();}}><option value="ЕГЭ (профильный уровень)">ЕГЭ профиль</option><option value="ЕГЭ (базовый уровень)">ЕГЭ база</option><option value="ОГЭ">ОГЭ</option></TasSelect></label>
  <label>Найти навык<input disabled={disabled||loading} value={search} maxLength={100} onChange={e=>{setSearch(e.target.value);clear();}}/></label><Button disabled={disabled||loading} onClick={()=>void list()}>Найти навыки</Button>
  {page&&<><label>Навык<TasSelect disabled={disabled||loading} value={selected} onChange={e=>{setSelected(e.target.value);setResult(null);}}><option value="">Выберите навык</option>{page.items.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</TasSelect></label>{!page.items.length&&<p>Навыки не найдены.</p>}<div className="tas-studio-actions"><Button disabled={disabled||loading||page.offset===0} onClick={()=>void list(Math.max(0,page.offset-page.limit))}>Предыдущие навыки</Button><Button disabled={disabled||loading||page.offset+page.limit>=page.total} onClick={()=>void list(page.offset+page.limit)}>Следующие навыки</Button></div></>}
  {selected&&<><label>Поиск в теории<input disabled={disabled||loading} maxLength={200} value={query} onChange={e=>{setQuery(e.target.value);setResult(null);}}/></label><Button disabled={disabled||loading} onClick={()=>void load()}>Найти фрагменты теории</Button></>}
  {loading&&<LoadingState>Загружаем теорию…</LoadingState>}{error&&<ErrorState>{error}</ErrorState>}
  {result&&<div className="tas-studio-compose-source"><strong>{result.title}</strong><p>Источник: {result.provider} · импорт из банка. Требуется проверка учителем. Неподдерживаемых блоков: {result.unsupportedBlocks}.</p><details><summary>Происхождение</summary><p>{result.sourceId}{result.sourceUrl?' · '+result.sourceUrl:' · авторский материал TAS'}</p></details>
  {result.chunks.length===0&&<p>Подходящих текстовых блоков не найдено.</p>}
  {result.chunks.map(c=><article key={c.blockIndex} className="tas-studio-compose-source-part"><small>Блок {c.blockIndex+1}</small><p>{c.text}</p><Button disabled={disabled||loading} onClick={()=>onSelect({skillId:result.skillId,contentDigest:result.contentDigest,blockIndex:c.blockIndex,blockSha256:c.blockSha256,title:result.title,provider:result.provider,text:c.text})}>Использовать блок {c.blockIndex+1}</Button></article>)}
  <div className="tas-studio-actions"><Button disabled={disabled||loading||result.offset===0} onClick={()=>void load(Math.max(0,result.offset-20))}>Предыдущие блоки</Button><Button disabled={disabled||loading||!result.hasMore} onClick={()=>void load(result.offset+20)}>Следующие блоки</Button></div></div>}
 </section>;
}
function SourceChooser({host,api,onSelect,disabled,onBusy,shared}:{shared:StudioAuthorBridge;host:TeacherCabinetController;api:StudioPlanApi;onSelect:(source:SourceChoice)=>void;disabled:boolean;onBusy:(busy:boolean)=>void}){
 const [rows,setRows]=useState<Material[]|null>(null),[cursor,setCursor]=useState<(string|undefined)[]>([undefined]),[next,setNext]=useState<string|null>(null),[reload,setReload]=useState(0);
 const [selected,setSelected]=useState(''),[query,setQuery]=useState(''),[result,setResult]=useState<SourcePreview|null>(null),[searched,setSearched]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [uploadOpen,setUploadOpen]=useState(false),[file,setFile]=useState<File|null>(null),[title,setTitle]=useState('');
 const work=useRef<AbortController|null>(null),uploadId=useRef<string|null>(null),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;work.current?.abort();onBusy(false);};},[]);
 const current=cursor.at(-1);
 useEffect(()=>{
  const ctrl=new AbortController();setRows(null);setResult(null);setSelected('');setError('');
  void host.typedReads().getMaterialPage({pageSize:30,...(current?{cursor:current}:{})},ctrl.signal).then(p=>{
   if(ctrl.signal.aborted)return;
   setRows(p.items.flatMap(r=>r.fileId&&r.canManage&&r.contentType==='text/plain'&&r.sizeBytes!==null&&r.sizeBytes>0&&r.sizeBytes<=65536&&r.revision>=1?[{id:r.id,title:r.title,revision:r.revision}]:[]));setNext(p.nextCursor);
  },()=>{if(!ctrl.signal.aborted)setError('Не удалось загрузить личные материалы.');});
  return()=>ctrl.abort();
 },[host,current,reload]);
 const pending=disabled||busy;
 function begin(){if(work.current)return null;const ctrl=new AbortController();work.current=ctrl;setBusy(true);onBusy(true);setError('');return ctrl;}
 function end(ctrl:AbortController){if(work.current===ctrl){work.current=null;onBusy(false);if(alive.current)setBusy(false);}}
 async function search(offset=0){
  const row=rows?.find(r=>r.id===selected);if(!row||pending)return;
  const ctrl=begin();if(!ctrl)return;const q=offset?searched:query;
  setResult(null);
  try{const r=await api.source(row.id,row.revision,q,offset,ctrl.signal);if(!ctrl.signal.aborted){setResult(r);setSearched(q);}}
  catch(e){if(!ctrl.signal.aborted)setError(shared.planError(e));}
  finally{end(ctrl);}
 }
 async function upload(){
  if(!file||!title.trim()||pending)return;
  if(!/\.txt$/i.test(file.name)||file.size<1||file.size>65536){setError('Выберите непустой TXT до 64 КБ.');return;}
  const ctrl=begin();if(!ctrl)return;
  try{
   new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());if(ctrl.signal.aborted)return;
   await host.upload({file,title:title.trim(),requestId:uploadId.current??(uploadId.current=crypto.randomUUID())});
   if(!ctrl.signal.aborted){setFile(null);setTitle('');setUploadOpen(false);uploadId.current=null;setCursor([undefined]);setReload(x=>x+1);}
  }catch{if(!ctrl.signal.aborted)setError('Не удалось подтвердить загрузку TXT. Проверьте UTF-8; для повторной отправки используйте тот же файл.');}
  finally{end(ctrl);}
 }
 return <section className="tas-studio-compose-source" aria-label="Личный текстовый источник">
  <p>Выберите конкретный фрагмент своего материала. Только TXT (UTF-8) до 64 КБ, Для PDF есть отдельная транскрипция учителя; фотографии и OCR не поддерживаются.</p>
  {error&&<ErrorState>{error}</ErrorState>}
  {rows===null&&!error?<LoadingState>Загружаем файлы…</LoadingState>:rows&&<>
   <label>Личный файл<TasSelect disabled={pending} value={selected} onChange={e=>{setSelected(e.target.value);setResult(null);}}><option value="">Выберите TXT</option>{rows.map(r=><option key={r.id} value={r.id}>{r.title}</option>)}</TasSelect></label>
   {!rows.length&&<p>На этой странице нет подходящих личных TXT.</p>}
   {(next||cursor.length>1)&&<div className="tas-studio-actions"><Button disabled={pending||cursor.length===1} onClick={()=>setCursor(c=>c.slice(0,-1))}>Предыдущие файлы</Button><Button disabled={pending||!next} onClick={()=>setCursor(c=>[...c,next!])}>Следующие файлы</Button></div>}
   {selected&&<><label>Поиск внутри текста<input value={query} maxLength={200} disabled={pending} onChange={e=>{setQuery(e.target.value);setResult(null);}} placeholder="Например, площадь"/></label><Button disabled={pending} onClick={()=>void search()}>{busy?'Загружаем…':'Найти фрагменты'}</Button></>}
  </>}
  <Button disabled={pending} onClick={()=>setUploadOpen(x=>!x)}>{uploadOpen?'Закрыть загрузку':'Загрузить свой TXT'}</Button>
  {uploadOpen&&<div className="tas-studio-compose-source"><label>TXT-файл<input type="file" accept=".txt,text/plain" disabled={pending} onChange={e=>{const f=e.target.files?.[0]??null;setFile(f);setTitle(f?.name.replace(/\.txt$/i,'')??'');uploadId.current=null;}}/></label><label>Название файла<input disabled={pending} maxLength={250} value={title} onChange={e=>{setTitle(e.target.value);uploadId.current=null;}}/></label><Button variant="primary" disabled={pending||!file||!title.trim()} onClick={()=>void upload()}>Загрузить в библиотеку</Button></div>}
  {result&&<div aria-label="Найденные фрагменты" className="tas-studio-compose-source">{result.chunks.length===0&&<p>Совпадений нет.</p>}{result.chunks.map(c=><article key={c.index} className="tas-studio-compose-source-part"><small>Фрагмент {c.index+1} · версия {result.revision}</small><p>{c.text}</p><Button disabled={pending} onClick={()=>onSelect({materialId:result.materialId,revision:result.revision,fileSha256:result.fileSha256,chunkIndex:c.index,title:rows?.find(r=>r.id===result.materialId)?.title??'Материал',text:c.text})}>Использовать фрагмент {c.index+1}</Button></article>)}
   {(result.offset>0||result.hasMore)&&<div className="tas-studio-actions"><Button disabled={pending||result.offset===0} onClick={()=>void search(Math.max(0,result.offset-20))}>Предыдущие фрагменты</Button><Button disabled={pending||!result.hasMore} onClick={()=>void search(result.offset+20)}>Следующие фрагменты</Button></div>}
  </div>}
 </section>;
}
export function StudioPlanDialog({host,onOpen,onBusy,shared,GameFields,quick=null}:{quick?:QuickSetup|null;shared:StudioAuthorBridge;GameFields:NativeGameFields;host:TeacherCabinetController;onOpen:(doc:StudioDocument,composition:PendingComposition)=>void;onBusy:(busy:boolean)=>void}){
 const api=useMemo(()=>shared.createStudioPlanApi(host.authorizedRequest),[host]),studioApi=useMemo(()=>shared.createStudioApi(host.authorizedRequest),[host]);
 const [title,setTitle]=useState(quick?.topic??''),[stages,setStages]=useState<Stage[]>(()=>quickStages(quick,shared)),[active,setActive]=useState(quick&&quick.source!=='none'&&shared.quickSupported(quick.topic)?1:0),[kind,setKind]=useState<StageKind>('template');
 const [candidate,setCandidate]=useState<(PlanPreview&{definition:LessonPlan})|null>(null),[previewPage,setPreviewPage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[sourceBusy,setSourceBusy]=useState(false),[lessons,setLessons]=useState<StudioLessonRow[]|null>(null);
 const work=useRef<AbortController|null>(null),uploaded=useRef(false);const current=stages[active],minutes=stages.reduce((total,s)=>total+s.minutes,0);
 useEffect(()=>()=>{work.current?.abort();work.current=null;onBusy(false);},[]);
 useLeaveGuard(host.registerLeaveGuard,()=>!work.current&&!uploaded.current);
 useEffect(()=>{if(current?.kind!=='studio-version'&&current?.kind!=='native-game-version'||lessons!==null)return;const ctrl=new AbortController();void studioApi.list(ctrl.signal).then(r=>{if(!ctrl.signal.aborted)setLessons(r.filter(l=>l.latestVersion!==null&&l.latestVersion>0));},()=>{if(!ctrl.signal.aborted)setError('Не удалось загрузить опубликованные уроки.');});return()=>ctrl.abort();},[current?.kind,lessons,studioApi]);
 const disabled=busy||sourceBusy;
 function sourceWork(value:boolean){uploaded.current=value;setSourceBusy(value);onBusy(value);}
 function update(change:Partial<Stage>){setCandidate(null);setError('');setStages(all=>all.map((s,i)=>i===active?{...s,...change}:s));}
 function move(delta:number){const to=active+delta;if(to<0||to>=stages.length)return;setStages(all=>{const copy=[...all];[copy[active],copy[to]]=[copy[to]!,copy[active]!];return copy;});setActive(to);setCandidate(null);}
 function add(){if(stages.length>=16)return;setStages(all=>[...all,makeStage(kind)]);setActive(stages.length);setCandidate(null);}
 function remove(){if(stages.length<=1)return;setStages(all=>all.filter((_,i)=>i!==active));setActive(Math.max(0,active-1));setCandidate(null);}
 function definition():LessonPlan|null{
  const steps:PlanStep[]=[];
  for(const s of stages){
   const b={id:s.id,minutes:s.minutes};
   if(s.kind==='theory')steps.push({...b,kind:s.kind,text:s.text.trim()});
   else if(s.kind==='template')steps.push({...b,kind:s.kind,spec:generationSpec(s.template,templateLabel[s.template],s.fields)});
   else if(s.kind==='native-game'&&s.game)steps.push({...b,kind:s.kind,block:s.game});
   else if(s.kind==='native-game-version'&&s.gameVersion){const {lessonId,version,blockId}=s.gameVersion;steps.push({...b,kind:s.kind,lessonId,version,blockId});}
   else if(s.kind==='studio-version')steps.push({...b,kind:s.kind,lessonId:s.lessonId,version:s.version});
   else if(s.kind==='practice-task'&&s.task)steps.push({...b,kind:s.kind,taskId:s.task.id,revision:s.task.revision});
   else if(s.kind==='skill-theory'&&s.skill){const {skillId,contentDigest,blockIndex,blockSha256}=s.skill;steps.push({...b,kind:s.kind,skillId,contentDigest,blockIndex,blockSha256});}
   else if(s.kind==='teacher-pdf-transcript'&&s.pdf){const {materialId,revision,fileSha256}=s.pdf.metadata;steps.push({...b,kind:s.kind,materialId,revision,fileSha256,text:s.pdf.text,transcriptSha256:s.pdf.transcriptSha256,declaredPages:s.pdf.declaredPages});}
   else if(s.source){const {materialId,revision,fileSha256,chunkIndex}=s.source;steps.push({...b,kind:'private-source',materialId,revision,fileSha256,chunkIndex});}
   else return null;
  }
  return {schemaVersion:1,title:title.trim(),minutes,steps};
 }
 async function preview(autoOpen=false){
  const plan=definition();if(disabled||work.current)return;
  if(!plan||!shared.validPlan(plan)){setError('Заполните название, содержание и время каждого этапа. Общая длительность до 240 минут.');return;}
  const ctrl=new AbortController();work.current=ctrl;setBusy(true);onBusy(true);setError('');setCandidate(null);
  try{const r=await api.preview(plan,ctrl.signal);if(!ctrl.signal.aborted){if(autoOpen){onOpen(r.document,{definition:plan,definitionSha256:r.definitionSha256,documentSha256:r.documentSha256});return;}setCandidate({...r,definition:plan});setPreviewPage((quick&&r.document.pages.find(p=>p.blocks.some(b=>b.type==='math-sort'))||r.document.pages[0]!).id);}}
  catch(e){if(!ctrl.signal.aborted)setError(shared.planError(e));}
  finally{if(work.current===ctrl){work.current=null;onBusy(false);if(!ctrl.signal.aborted)setBusy(false);}}
 }
 // A quick named recipe can go directly to real server compilation; unknown
 // topics and unselected sources stay editable, without fabricated content.
 useEffect(()=>{if(quick&&shared.quickSupported(quick.topic)&&quick.source==='none')void preview(true);},[]);
 return <div className="tas-studio-compose-plan" data-studio-quick-plan={quick?"":undefined}>
  {quick?<p>{shared.quickSupported(quick.topic)?'Авторский шаблон.':'Для этой темы нет готового шаблона: добавьте свои этапы.'}{quick.source!=='none'?' Выберите материал перед сборкой.':''} Проверьте содержание перед сохранением.</p>:<p>Задайте тему и этапы. Сборка без ИИ, сохранение и публикация отдельно.</p>}
  {quick&&busy&&<LoadingState variant="cards">Собираем урок…</LoadingState>}
  {(!quick||!busy&&!candidate)&&
  <><label>Тема урока<input maxLength={140} disabled={disabled} value={title} onChange={e=>{setTitle(e.target.value);setCandidate(null);}} placeholder="Площади треугольников"/></label>
  <div className="tas-studio-actions"><strong>{stages.length} этапов · {minutes} мин</strong><small>До 16 этапов и 240 минут</small></div>
  <div className="tas-studio-compose-plan-list" aria-label="Этапы урока">{stages.map((s,i)=><Button key={s.id} disabled={disabled} aria-current={i===active?'step':undefined} onClick={()=>setActive(i)}>{i+1}. {stageKind[s.kind]} · {s.minutes} мин</Button>)}</div>
  {current&&<section key={current.id} className="tas-studio-panel" aria-label="Настройка этапа">
   <div className="tas-studio-actions"><h3>{stageKind[current.kind]}</h3><div className="tas-studio-actions"><IconButton icon="left" label="Переместить этап раньше" disabled={disabled||active===0} onClick={()=>move(-1)}/><IconButton icon="right" label="Переместить этап позже" disabled={disabled||active===stages.length-1} onClick={()=>move(1)}/><Button disabled={disabled||stages.length===1} onClick={remove}>Убрать этап</Button></div></div>
   <label>Длительность, мин<input disabled={disabled} type="number" min={1} max={240} step={1} value={current.minutes||''} onChange={e=>update({minutes:Number(e.target.value)})}/></label>
   {current.kind==='theory'&&<label>Текст объяснения<textarea disabled={disabled} rows={5} maxLength={8000} value={current.text} onChange={e=>update({text:e.target.value})}/></label>}
   {current.kind==='template'&&<><label>Механика<TasSelect value={current.template} disabled={disabled} onChange={e=>{const template=e.target.value as GenerationTemplate;update({template,fields:generationInitial(template)});}}>{shared.generationTemplates.map(t=><option key={t} value={t}>{templateLabel[t]}</option>)}</TasSelect></label><fieldset disabled={disabled} className="tas-studio-plan-fields"><TemplateFields template={current.template} value={current.fields} onChange={fields=>update({fields})}/></fieldset></>}
   {current.kind==='private-source'&&(current.source?<div className="tas-studio-compose-source-part"><strong>{current.source.title} · версия {current.source.revision} · фрагмент {current.source.chunkIndex+1}</strong><p>{current.source.text}</p><Button disabled={disabled} onClick={()=>update({source:null})}>Выбрать другой фрагмент</Button></div>:<SourceChooser shared={shared} host={host} api={api} disabled={busy} onBusy={sourceWork} onSelect={source=>update({source})}/>)}
   {current.kind==='practice-task'&&(current.task?<div className="tas-studio-compose-source-part"><strong>№ {current.task.number} · {current.task.topic} · версия {current.task.revision}</strong><p>{current.task.statement.map(b=>b.type==='text'?b.text:'').join('\n')}</p><Button disabled={disabled} onClick={()=>update({task:null})}>Выбрать другое задание</Button></div>:<TaskChooser host={host} initialExam={quick?.program} disabled={disabled} onSelect={task=>update({task})}/>)}
   {current.kind==='skill-theory'&&(current.skill?<div className="tas-studio-compose-source-part"><strong>{current.skill.title} · блок {current.skill.blockIndex+1}</strong><small>Источник: {current.skill.provider} · нужна методическая проверка</small><p>{current.skill.text}</p><Button disabled={disabled} onClick={()=>update({skill:null})}>Выбрать другой блок</Button></div>:<SkillChooser shared={shared} host={host} api={api} disabled={disabled} onSelect={skill=>update({skill})}/>)}
   {current.kind==='teacher-pdf-transcript'&&<StudioPdfTranscriptChooser shared={shared} host={host} api={api} selection={current.pdf} disabled={busy} onBusy={sourceWork} onInvalidate={()=>update({pdf:null})} onSelect={pdf=>update({pdf})}/>}
   {current.kind==='native-game'&&<NativeGameStage shared={shared} Fields={GameFields} game={current.game} disabled={disabled} onChange={game=>update({game})}/>}
   {current.kind==='native-game-version'&&<NativeGameVersionStage shared={shared} api={studioApi} lessons={lessons} value={current.gameVersion} disabled={busy} onBusy={sourceWork} onChange={gameVersion=>update({gameVersion})}/>}
   {current.kind==='studio-version'&&(lessons===null?<LoadingState>Загружаем опубликованные уроки…</LoadingState>:<><label>Урок<TasSelect value={current.lessonId} disabled={disabled} onChange={e=>{const lesson=lessons.find(l=>l.id===e.target.value);update({lessonId:e.target.value,version:lesson?.latestVersion??1});}}><option value="">Выберите опубликованный урок</option>{lessons.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</TasSelect></label>{current.lessonId&&<label>Версия<input type="number" min={1} max={lessons.find(l=>l.id===current.lessonId)?.latestVersion??1} disabled={disabled} value={current.version||''} onChange={e=>update({version:Number(e.target.value)})}/></label>}<p>Используется выбранная неизменяемая версия; медиа пока не копируются.</p></>)}
  </section>}
  <div className="tas-studio-compose-add-block"><label>Новый этап<TasSelect disabled={disabled||stages.length>=16} value={kind} onChange={e=>setKind(e.target.value as StageKind)}>{Object.entries(stageKind).map(([id,label])=><option key={id} value={id}>{label}</option>)}</TasSelect></label><Button disabled={disabled||stages.length>=16} onClick={add}>Добавить этап</Button></div>
  {error&&<ErrorState>{error}</ErrorState>}
  <Button variant="primary" disabled={disabled} onClick={()=>void preview()}>{busy?'Собираем…':'Предпросмотр структуры'}</Button></>}
  {candidate&&<section className="tas-studio-panel tas-studio-quick-review" aria-label="Проверка структуры">
   <div className="tas-studio-actions"><h3>Урок готов к проверке</h3>{quick&&<Button onClick={()=>setCandidate(null)}>Изменить этапы</Button>}</div><p>{candidate.document.pages.length} сцен · {candidate.minutes} мин. Материалы и математику нужно проверить перед публикацией. Связь с источниками фиксируется только после явного сохранения неизменённого урока с подтверждением проверки.</p>
   {candidate.sourcePins.length>0&&<details><summary>Подтверждённые версии источников</summary><ul>{candidate.sourcePins.map(p=><li key={p.stepId}>{stageKind[p.kind as StageKind]??p.kind} {p.revision!==null?' · версия '+p.revision:''}{p.chunkIndex!=null?' · фрагмент '+(p.chunkIndex+1):''}{p.blockIndex!=null?' · блок '+(p.blockIndex+1)+(p.kind==='native-game-version'?' · точная версия':' · импорт, требует проверки'):''}{p.reviewStatus==='teacher-transcript-unverified'?' · PDF, транскрипция учителя, эквивалентность не подтверждена':''}</li>)}</ul></details>}
   <shared.StudioRenderer document={candidate.document} mode="teacher-preview" pageId={previewPage} onPage={setPreviewPage}/>
   <Button variant="primary" onClick={()=>onOpen(candidate.document,{definition:candidate.definition,definitionSha256:candidate.definitionSha256,documentSha256:candidate.documentSha256})}>Открыть черновик</Button>
  </section>}
 </div>;
}
