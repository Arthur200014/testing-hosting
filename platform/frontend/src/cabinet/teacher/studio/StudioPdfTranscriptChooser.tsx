import {useCallback,useEffect,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import {TasSelect} from '../../shared/TasSelect';
import {ErrorState,LoadingState} from '../../shared/ReadState';
import type {TeacherCabinetController} from '../mount-controller';
import type {StudioAuthorBridge} from './StudioAuthorBridge';
import type {PdfTranscriptMetadata,StudioPlanApi} from './studio-plan-api';

type PdfMaterial={id:string;fileId:string;title:string;revision:number;sizeBytes:number};
export type PdfChoice={material:PdfMaterial;metadata:PdfTranscriptMetadata;text:string;transcriptSha256:string;declaredPages:number};
export function StudioPdfTranscriptChooser({host,api,shared,selection,onSelect,onInvalidate,onBusy,disabled}:{host:TeacherCabinetController;api:StudioPlanApi;shared:StudioAuthorBridge;selection:PdfChoice|null;onSelect:(source:PdfChoice)=>void;onInvalidate:()=>void;onBusy:(busy:boolean)=>void;disabled:boolean}){
 const [rows,setRows]=useState<PdfMaterial[]|null>(null),[cursors,setCursors]=useState<(string|undefined)[]>([undefined]),[next,setNext]=useState<string|null>(null),[reload,setReload]=useState(0);
 const [selected,setSelected]=useState(selection?.material.id??''),[row,setRow]=useState<PdfMaterial|null>(selection?.material??null),[meta,setMeta]=useState<PdfTranscriptMetadata|null>(selection?.metadata??null),[text,setText]=useState(selection?.text??''),[pages,setPages]=useState(selection?.declaredPages??1),[reviewed,setReviewed]=useState(false),[verified,setVerified]=useState(!!selection);
 const [proposal,setProposal]=useState<{text:string;pages:number;totalPages:number;limited:boolean}|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[uploadOpen,setUploadOpen]=useState(false),[file,setFile]=useState<File|null>(null),[title,setTitle]=useState('');
 const work=useRef<AbortController|null>(null),uploadId=useRef<string|null>(null),alive=useRef(true),cache=useRef<{sha:string;blob:Blob}|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;work.current?.abort();cache.current=null;onBusy(false);};},[]);
 const cursor=cursors.at(-1),locked=disabled||busy;
 useEffect(()=>{
  if(meta)return;
  const ctrl=new AbortController();setRows(null);setError('');setSelected('');
  void host.typedReads().getMaterialPage({pageSize:30,...(cursor?{cursor}:{})},ctrl.signal).then(result=>{
   if(ctrl.signal.aborted)return;setRows(result.items.flatMap(r=>r.canManage&&r.contentType==='application/pdf'&&r.fileId&&shared.validStudioMediaId(r.fileId)&&r.sizeBytes!==null&&r.sizeBytes>=5&&r.sizeBytes<=shared.PDF_SOURCE_MAX_BYTES?[{id:r.id,fileId:r.fileId,title:r.title,revision:r.revision,sizeBytes:r.sizeBytes}]:[]));setNext(result.nextCursor);
  },()=>{if(!ctrl.signal.aborted)setError('Не удалось загрузить личные материалы.');});
  return()=>ctrl.abort();
 },[host,shared,cursor,reload,!!meta]);
 function begin(){if(work.current||locked)return null;const ctrl=new AbortController();work.current=ctrl;setBusy(true);onBusy(true);setError('');return ctrl;}
 function end(ctrl:AbortController){if(work.current===ctrl){work.current=null;onBusy(false);if(alive.current)setBusy(false);}}
 function clear(){cache.current=null;setMeta(null);setRow(null);setText('');setPages(1);setReviewed(false);setVerified(false);setProposal(null);onInvalidate();}
 function edit(){setReviewed(false);onInvalidate();}
 async function choose(){
  const item=rows?.find(x=>x.id===selected);if(!item)return;const ctrl=begin();if(!ctrl)return;
  try{const value=await api.pdfMetadata(item.id,item.revision,ctrl.signal);if(value.sizeBytes!==item.sizeBytes)throw Error('Размер изменился.');if(!ctrl.signal.aborted){cache.current=null;setRow(item);setMeta(value);setVerified(false);setReviewed(false);setText('');setPages(1);setProposal(null);onInvalidate();}}
  catch(e){if(!ctrl.signal.aborted)setError(shared.planError(e));}
  finally{end(ctrl);}
 }
 const readVerified=useCallback(async(fileId:string,signal?:AbortSignal)=>{
  if(!meta||!row||row.fileId!==fileId)throw Error('Не выбран PDF.');
  signal?.throwIfAborted();if(cache.current?.sha===meta.fileSha256)return cache.current.blob;
  const blob=await host.readProtectedBlob(fileId,signal);
  const original=await shared.verifiedPdfBlob(blob,meta,signal);
  if(alive.current&&!signal?.aborted){cache.current={sha:meta.fileSha256,blob:original};setVerified(true);}
  return original;
 },[host,meta,row,shared]);
 async function verify(){
  if(!row||!meta)return;const ctrl=begin();if(!ctrl)return;
  try{await readVerified(row.fileId,ctrl.signal);}catch{if(!ctrl.signal.aborted)setError('Не удалось подтвердить оригинал PDF. Выберите актуальный файл.');}
  finally{end(ctrl);}
 }
 async function extract(){
  if(!row||!meta)return;const ctrl=begin();if(!ctrl)return;
  try{
   const result=await shared.extractPdfText(signal=>readVerified(row.fileId,signal),ctrl.signal);
   if(ctrl.signal.aborted)return;
   setProposal(result);setPages(Math.max(1,Math.min(8,result.pages)));edit();
   // Do not silently truncate a proposal. Long text remains available for an
   // explicit teacher selection; no claim that it matches figures or layout.
   if(result.text.length<=shared.PDF_TRANSCRIPT_MAX_CHARACTERS)setText(result.text);
   else setText('');
  }catch{if(!ctrl.signal.aborted)setError('Не удалось получить текстовый черновик. Можно сверить оригинал и переписать текст вручную; OCR не используется.');}
  finally{end(ctrl);}
 }
 async function confirm(){
  if(!row||!meta||!verified||!reviewed||!text.trim()||text.length>shared.PDF_TRANSCRIPT_MAX_CHARACTERS||!Number.isInteger(pages)||pages<1||pages>8)return;
  const ctrl=begin();if(!ctrl)return;
  try{
   const digest=await shared.transcriptSha256(text);
   if(!shared.validPlan({schemaVersion:1,title:'Проверка',minutes:1,steps:[{id:'pdf-review',minutes:1,kind:'teacher-pdf-transcript',materialId:meta.materialId,revision:meta.revision,fileSha256:meta.fileSha256,text,transcriptSha256:digest,declaredPages:pages}]})){setError('Проверьте транскрипцию: нужен обычный текст без HTML и ссылок, до 8000 знаков.');return;}
   if(!ctrl.signal.aborted)onSelect({material:row,metadata:meta,text,transcriptSha256:digest,declaredPages:pages});
  }
  catch{if(!ctrl.signal.aborted)setError('Не удалось подтвердить SHA-256 транскрипции.');}
  finally{end(ctrl);}
 }
 async function upload(){
  if(!file||!title.trim())return;
  if(!/\.pdf$/i.test(file.name)||file.size<5||file.size>shared.PDF_SOURCE_MAX_BYTES){setError('Выберите PDF до 5 МБ.');return;}
  const ctrl=begin();if(!ctrl)return;
  try{await host.upload({file,title:title.trim(),requestId:uploadId.current??(uploadId.current=crypto.randomUUID())});if(!ctrl.signal.aborted){setFile(null);setTitle('');setUploadOpen(false);uploadId.current=null;setCursors([undefined]);setReload(n=>n+1);}}
  catch{if(!ctrl.signal.aborted)setError('Не удалось подтвердить загрузку PDF. Повторите с тем же файлом.');}
  finally{end(ctrl);}
 }
 return <section className="tas-studio-compose-source" aria-label="Транскрипция PDF">
  <p>Оригинал привязывается по SHA-256. Текст — транскрипция учителя. Даже если встроенный текст PDF извлечён в браузере, совпадение с оригиналом, рисунками и формулами сервером не подтверждается. OCR нет.</p>
  {error&&<ErrorState>{error}</ErrorState>}
  {selection?<div className="tas-studio-compose-source-part"><strong>{selection.material.title} · PDF · заявлено страниц: {selection.declaredPages}</strong><p>Транскрипция проверена учителем, эквивалентность оригиналу не установлена.</p><p>{selection.text}</p><Button disabled={locked} onClick={edit}>Изменить транскрипцию</Button><Button disabled={locked} onClick={clear}>Выбрать другой PDF</Button></div>
  :!meta?<>{rows===null&&!error?<LoadingState>Загружаем файлы…</LoadingState>:rows&&<>
   <label>Личный PDF<TasSelect disabled={locked} value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Выберите PDF</option>{rows.map(material=><option key={material.id} value={material.id}>{material.title}</option>)}</TasSelect></label>{!rows.length&&<p>На этой странице нет личных PDF до 5 МБ.</p>}
   {(next||cursors.length>1)&&<div className="tas-studio-actions"><Button disabled={locked||cursors.length===1} onClick={()=>setCursors(v=>v.slice(0,-1))}>Предыдущие файлы</Button><Button disabled={locked||!next} onClick={()=>setCursors(v=>[...v,next!])}>Следующие файлы</Button></div>}
   <Button disabled={locked||!selected} onClick={()=>void choose()}>Подтвердить выбор PDF</Button>
  </>}
  <Button disabled={locked} onClick={()=>setUploadOpen(v=>!v)}>{uploadOpen?'Закрыть загрузку':'Загрузить PDF'}</Button>
  {uploadOpen&&<div className="tas-studio-compose-source"><label>PDF-файл<input type="file" accept=".pdf,application/pdf" disabled={locked} onChange={e=>{const f=e.target.files?.[0]??null;setFile(f);setTitle(f?.name.replace(/\.pdf$/i,'')??'');uploadId.current=null;}}/></label><label>Название файла<input disabled={locked} maxLength={250} value={title} onChange={e=>{setTitle(e.target.value);uploadId.current=null;}}/></label><Button disabled={locked||!file||!title.trim()} onClick={()=>void upload()}>Загрузить в библиотеку</Button></div>}</>
  :row&&<>
   <div className="tas-studio-compose-source-part"><strong>{row.title} · редакция {meta.revision}</strong><p>{verified?'Оригинал подтверждён: размер и SHA-256 совпадают.':'Пока подтверждены только метаданные PDF. Проверьте байты оригинала.'}</p>
    <div className="tas-studio-actions"><Button disabled={locked||verified} onClick={()=>void verify()}>Проверить оригинал</Button><Button disabled={locked} onClick={()=>void extract()}>{busy?'Проверяем…':'Предложить встроенный текст'}</Button><Button disabled={locked} onClick={clear}>Выбрать другой PDF</Button></div>
    <shared.PdfPreview fileId={row.fileId} read={readVerified}/>
   </div>
   {proposal&&<div className="tas-studio-compose-source-part"><strong>Необработанный текстовый черновик</strong><p>Браузер прочитал {proposal.pages} из {proposal.totalPages} страниц{proposal.limited?' (ограничено)':''}. Это не OCR и не проверка содержания.</p>
    {!proposal.text?<p>Нет встроенного текста. Перепишите нужный фрагмент вручную после просмотра оригинала.</p>:proposal.text.length>shared.PDF_TRANSCRIPT_MAX_CHARACTERS?<details><summary>Посмотреть полный черновик и выбрать фрагмент (не более 8000 знаков)</summary><textarea readOnly rows={8} value={proposal.text}/></details>:null}
   </div>}
   <label>Текст транскрипции<textarea aria-label="Текст транскрипции" rows={7} maxLength={shared.PDF_TRANSCRIPT_MAX_CHARACTERS} disabled={locked} value={text} onChange={e=>{setText(e.target.value);edit();}} placeholder="Вставьте или перепишите проверенный фрагмент"/></label>
   <small>{text.length} / {shared.PDF_TRANSCRIPT_MAX_CHARACTERS} знаков</small>
   <label>Заявленное число сверенных страниц<input type="number" min={1} max={8} step={1} disabled={locked} value={pages||''} onChange={e=>{setPages(Number(e.target.value));edit();}}/></label>
   <p>Число страниц заявляет учитель; сервер не подтверждает его или полноту текста.</p>
   <label className="tas-studio-check"><input type="checkbox" checked={reviewed} disabled={locked||!verified||!text.trim()} onChange={e=>setReviewed(e.target.checked)}/>Я сверил текст с оригиналом и понимаю, что совпадение не подтверждено сервером</label>
   <Button variant="primary" disabled={locked||!verified||!reviewed||!text.trim()||!Number.isInteger(pages)||pages<1||pages>8} onClick={()=>void confirm()}>Использовать транскрипцию</Button>
  </>}
 </section>;
}
