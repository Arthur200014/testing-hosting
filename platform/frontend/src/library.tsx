import {TasSelect} from './cabinet/shared/TasSelect';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import type {ReactNode} from 'react';
type Row=Readonly<{key:string;title:string;kind:'task'|'file'|'link';caption:string}>;
type Page=Readonly<{key:string;total:number;pages:number;page:number;start:number;size:number}>;
type Results=Readonly<{total:number;rows:readonly Row[];cursor:Readonly<{index:number;next:boolean}>|null;page:Page|null}>;
type Folders=Readonly<{title:string;rename:boolean;editor:Readonly<{title:string;rename:boolean}>|null;folders:readonly Readonly<{id:string;label:string;active:boolean;custom:boolean}>[]}>;
const paths={task:'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4',file:'M5 3h9l5 5v13H5zM14 3v6h5',link:'M10 13l4-4M9 15l-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 2 2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0'};
function Pager({m}:{m:Results}){
 const c=m.cursor,p=m.page;
 if(c)return <nav className="tas-collection-pager" data-tas-pager="library" aria-label="Страницы: Материалы"><span role="status">{m.total} материалов</span><div><button type="button" data-library-cursor="-1" aria-label="Предыдущая страница" disabled={c.index===0}>‹</button><strong>{c.index+1}</strong><button type="button" data-library-cursor="1" aria-label="Следующая страница" disabled={!c.next}>›</button></div></nav>;
 if(!p||p.pages<=1)return null;
 return <nav className="tas-collection-pager" data-tas-pager="library" aria-label="Страницы: Материалы"><span role="status">{p.start+1}–{Math.min(p.start+p.size,p.total)} из {p.total}</span><div><button type="button" data-tas-page="library" data-page={p.page-1} data-direction="-1" aria-label="Предыдущая страница" disabled={p.page===1}>‹</button><strong>{p.page} / {p.pages}</strong><button type="button" data-tas-page="library" data-page={p.page+1} data-direction="1" aria-label="Следующая страница" disabled={p.page===p.pages}>›</button></div></nav>;
}
function ResultsView({m}:{m:Results}){
 return <><p className="muted small" role="status">Найдено: {m.total}</p>{m.rows.length?m.rows.map(x=><article key={x.key} className="item work-library-row" data-library-entry={x.key}><span className="work-file-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[x.kind]}/></svg></span><div style={{minWidth:0,overflowWrap:'anywhere'}}><strong>{x.title}</strong><small>{x.caption}</small></div><button type="button" className="secondary small-button" data-library-preview={x.key}>Просмотреть</button></article>):<div className="empty">Ничего не найдено. Измените поиск или фильтры.</div>}<Pager m={m}/></>;
}
function FolderHeader({m}:{m:Folders}){return <><h2>{m.title}</h2><div className="row"><button type="button" className="secondary small-button" data-library-folder-create="">Создать папку</button>{m.rename?<button type="button" className="secondary small-button" data-library-folder-rename="">Переименовать папку</button>:null}</div></>;}
function FolderNav({m}:{m:Folders}){return <>{m.folders.map(f=><button key={f.id} type="button" className="secondary small-button" style={f.custom?{maxWidth:'100%',whiteSpace:'normal',overflowWrap:'anywhere'}:undefined} data-library-folder={f.id} aria-pressed={f.active}>{f.label}</button>)}</>;}
function mount(el:HTMLElement,marker:string,node:ReactNode):()=>void{
 const root=createRoot(el);try{flushSync(()=>root.render(node));el.setAttribute(marker,'1');}catch(error){root.unmount();throw error;}
 return ()=>{root.unmount();el.removeAttribute(marker);};
}
export const mountLibraryResults=(el:HTMLElement,m:Results)=>mount(el,'data-sa06-library-results',<ResultsView m={m}/>);
export const mountLibraryFolderHeader=(el:HTMLElement,m:Folders)=>mount(el,'data-sa06-library-folder-header',<FolderHeader m={m}/>);
export const mountLibraryFolders=(el:HTMLElement,m:Folders)=>mount(el,'data-sa06-library-folders',<FolderNav m={m}/>);

type Management=Readonly<{key:string;id:string;title:string;revision:number;folderId:string;file:boolean;manage:boolean;folders:readonly Readonly<{id:string;title:string}>[];links:readonly Readonly<{key:string;label:string}>[]}>;
function ManagementView({m}:{m:Management}){
 return <>{m.manage?<><form id="libraryRenameForm" className="stack" data-library-item={m.key} data-revision={m.revision}>
 <label>Название в библиотеке<input name="title" maxLength={250} required defaultValue={m.title}/></label>
 <p className="muted small">Меняется название в библиотеке, классах и кабинете ученика. Имя и содержимое файла сохраняются.</p>
 <div className="row"><button type="submit" className="primary">Сохранить название</button><button type="button" className="secondary" data-library-management-cancel="">Отмена</button></div>
 </form><form id="libraryMoveForm" className="stack" data-library-item={m.key} data-revision={m.revision}>
 <label>Папка<TasSelect name="folderId" defaultValue={m.folderId}><option value="">Без папки</option>{m.folders.map(f=><option key={f.id} value={f.id}>{f.title}</option>)}</TasSelect></label>
 <div className="row"><button type="submit" className="secondary">Переместить</button><button type="button" className="secondary" data-library-management-cancel="">Отмена</button></div>
 <p className="muted small">Перемещение сохраняет привязки и доступ учеников.</p></form></>:<p className="muted small">Материал другого преподавателя: изменять и удалять его нельзя.</p>}
 <h3>Где используется · {m.links.length}</h3>{m.links.length?m.links.map(l=><div key={l.key} className="item" data-material-binding={l.key}><span>{l.label}</span><button type="button" className="secondary small-button" data-library-unlink={l.key} data-material-id={m.id}>Отвязать</button></div>):<p className="muted small">Привязок нет.</p>}
 <p className="muted small">После отвязки доступ через выбранный класс, тему или занятие прекращается. Общий материал остаётся в библиотеке.</p>
 {m.manage?<><form id="libraryDeleteForm" data-library-item={m.key} data-revision={m.revision}><button type="submit" className="secondary" disabled={m.links.length>0}>{m.file?'Удалить неиспользуемый файл':'Удалить ссылку из библиотеки'}</button></form>{m.links.length?<p className="muted small">Удаление доступно после снятия всех привязок.</p>:null}</>:null}</>;
}
type Recordings=Readonly<{total:number;disabled:boolean;context:boolean;groups:readonly Readonly<{id:string;title:string;rows:readonly Readonly<{id:string;title:string;caption:string;access:string}>[]}>[];classes:readonly Readonly<{id:string;label:string;active:boolean}>[]}>;
function RecordingResults({m}:{m:Recordings}){
 return <><h3>Записи · {m.total}</h3>{m.total?m.groups.map(c=><section className="stack" key={c.id}><h3>{c.title} · {c.rows.length}</h3>{c.rows.map(r=><article key={r.id} className="item" data-recording-row={r.id}><div style={{minWidth:0,overflowWrap:'anywhere'}}><strong>{r.title}</strong><small>{r.caption}</small><small>{r.access}</small><div data-recording-source=""/></div><div className="row"><button type="button" className="secondary small-button" data-recording-open={r.id}>Получить ссылку</button><button type="button" className="secondary small-button" data-recording-edit={r.id} disabled={m.disabled}>Изменить</button></div></article>)}</section>):<p className="muted">Записей не найдено. Добавьте ссылку на запись конкретного занятия.</p>}</>;
}
function RecordingClasses({m}:{m:Recordings}){
 return <><h3>Классы</h3>{m.classes.map(c=><button key={c.id} type="button" className="secondary" style={c.id?{whiteSpace:'normal',overflowWrap:'anywhere'}:undefined} data-recording-class={c.id} disabled={m.context} aria-pressed={c.active}>{c.label}</button>)}<p className="muted small">Учитываются ссылки на записи. Размер видео у внешнего источника неизвестен.</p></>;
}
export const mountLibraryManagement=(el:HTMLElement,m:Management)=>mount(el,'data-sa06-library-management',<ManagementView m={m}/>);
export const mountRecordingResults=(el:HTMLElement,m:Recordings)=>mount(el,'data-sa06-recording-results',<RecordingResults m={m}/>);
export const mountRecordingClasses=(el:HTMLElement,m:Recordings)=>mount(el,'data-sa06-recording-classes',<RecordingClasses m={m}/>);

type Choice=Readonly<{key:string;label:string}>;
type Attachments=Readonly<{task:boolean;targets:readonly Choice[];destinations:readonly Choice[]}>;
function TargetSelect({choices}:{choices:readonly Choice[]}){return <TasSelect name="target" required defaultValue=""><option value="">Выберите место</option>{choices.map(t=><option key={t.key} value={t.key}>{t.label}</option>)}</TasSelect>;}
function AttachForm({m}:{m:Attachments}){return <><h3>Использовать готовое</h3><label>Куда прикрепить<TargetSelect choices={m.targets}/></label><p className="muted small">Добавляется привязка. Сам {m.task?'шаблон':'материал'} остаётся в библиотеке.</p><div className="row"><button type="submit" className="primary" disabled={!m.targets.length}>Прикрепить</button><button type="button" className="secondary" data-library-cancel="">Отмена</button></div>{m.targets.length?null:<p className="muted small">Нет подходящих мест для новой привязки.</p>}</>;}
function AssignJump({m}:{m:Attachments}){return <><h3>Назначить ученикам</h3><label>Класс или занятие<TargetSelect choices={m.destinations}/></label><button type="submit" className="secondary" disabled={!m.destinations.length}>Перейти к назначению</button><p className="muted small">Получателей и срок выберите на следующем экране.</p></>;}
function FolderForm({m}:{m:NonNullable<Folders['editor']>}){return <><label>{m.rename?'Название папки':'Новая папка'}<input name="title" maxLength={100} required defaultValue={m.title}/></label><div className="row"><button type="submit" className="primary">Сохранить папку</button><button type="button" className="secondary" data-library-folder-cancel="">Отмена</button></div></>;}
type Upload=Readonly<{selected:string|null;title:string;busy:boolean;error:string}>;
function UploadForm({m}:{m:Upload}){return <><p className="muted small">PDF, PNG, JPEG или TXT (UTF-8). До 5 МБ на файл, до 100 МБ файлов в пространстве.</p><label>Файл<input type="file" name="file" accept=".pdf,.png,.jpg,.jpeg,.txt" disabled={m.busy}/></label>{m.selected!==null?<p data-selected-upload="">{m.selected}</p>:null}<label>Название<input name="title" maxLength={250} required defaultValue={m.title} disabled={m.busy}/></label>{m.error?<p role="alert">{m.error}</p>:null}<div className="row"><button type="submit" className="primary" disabled={m.busy||m.selected===null}>{m.busy?'Загружаем…':'Загрузить в библиотеку'}</button><button type="button" className="secondary" data-file-upload-cancel="" disabled={m.busy}>Отмена</button></div><p className="muted small">После загрузки прикрепите файл к классу, теме или занятию. Доступ ученика появится после привязки.</p></>;}
type RecordingFormModel=Readonly<{editing:boolean;lessonId:string;locked:boolean;options:readonly Readonly<{id:string;label:string}>[];title:string;sourceUrl:string;until:string;available:boolean}>;
function RecordingForm({m}:{m:RecordingFormModel}){return <><h3>{m.editing?'Изменить запись':'Ссылка на запись'}</h3><label>Занятие<TasSelect name="lessonId" required disabled={m.locked} defaultValue={m.lessonId}><option value="">Выберите занятие</option>{m.options.map(l=><option key={l.id} value={l.id}>{l.label}</option>)}</TasSelect></label><label>Название<input name="title" required maxLength={250} defaultValue={m.title}/></label><label>HTTPS-ссылка на запись<input name="sourceUrl" type="url" required maxLength={2048} defaultValue={m.sourceUrl} placeholder="https://…"/></label><label>Выдавать ссылку до (МСК)<input name="accessUntil" type="datetime-local" defaultValue={m.until}/></label><p className="muted small">Пустой срок — без ограничения по времени. Срок ограничивает выдачу ссылки в платформе; уже полученную ссылку внешний сервис может продолжать открывать.</p><label className="row"><input name="isAvailable" type="checkbox" defaultChecked={m.available}/>Доступна ученикам занятия</label><div className="row"><button type="submit" className="primary">Сохранить запись</button><button type="button" className="secondary" data-recording-cancel="">Отмена</button></div></>;}
export const mountLibraryFolderForm=(el:HTMLElement,m:NonNullable<Folders['editor']>)=>mount(el,'data-sa06-library-folder-form',<FolderForm m={m}/>);
export const mountLibraryAttachForm=(el:HTMLElement,m:Attachments)=>mount(el,'data-sa06-library-attach-form',<AttachForm m={m}/>);
export const mountLibraryAssignForm=(el:HTMLElement,m:Attachments)=>mount(el,'data-sa06-library-assign-form',<AssignJump m={m}/>);
export const mountFileUploadForm=(el:HTMLElement,m:Upload)=>mount(el,'data-sa06-library-upload-form',<UploadForm m={m}/>);
export const mountRecordingForm=(el:HTMLElement,m:RecordingFormModel)=>mount(el,'data-sa06-recording-form',<RecordingForm m={m}/>);
