import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import type {ReactNode} from 'react';
type Row=Readonly<{key:string;title:string;kind:'task'|'file'|'link';caption:string}>;
type Page=Readonly<{key:string;total:number;pages:number;page:number;start:number;size:number}>;
type Results=Readonly<{total:number;rows:readonly Row[];cursor:Readonly<{index:number;next:boolean}>|null;page:Page|null}>;
type Folders=Readonly<{title:string;rename:boolean;folders:readonly Readonly<{id:string;label:string;active:boolean;custom:boolean}>[]}>;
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
