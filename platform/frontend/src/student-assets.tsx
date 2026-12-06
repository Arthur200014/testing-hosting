import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
type Action=Readonly<{kind:'file';id:string;name:string}|{kind:'link';url:string}>;
type Assets=Readonly<{kind:'files';rows:readonly Readonly<{id:string;title:string;caption:string;action:Action|null}>[]}|{kind:'recordings';rows:readonly Readonly<{id:string;title:string;caption:string;until:string}>[]}|{kind:'announcements';rows:readonly Readonly<{id:string;title:string;caption:string;body:string}>[]}|{kind:'boards';rows:readonly Readonly<{id:string;title:string}>[]}>;
function AssetAction({a}:{a:Action|null}){if(!a)return null;return a.kind==='file'?<button type="button" className="secondary small-button" data-file-download={a.id} data-file-name={a.name}>Скачать файл</button>:<a className="link" href={a.url} target="_blank" rel="noopener noreferrer">Открыть</a>;}
function AssetRows({m}:{m:Assets}){
 if(m.kind==='files')return m.rows.length?<>{m.rows.map(x=><div className="card" key={x.id}><strong>{x.title}</strong><p>{x.caption}</p><AssetAction a={x.action}/></div>)}</>:<p className="muted">Доступных файлов пока нет.</p>;
 if(m.kind==='recordings')return m.rows.length?<>{m.rows.map(x=><article className="card" key={x.id} data-recording-row={x.id}><strong>{x.title}</strong><p>{x.caption}</p>{x.until?<p>{x.until}</p>:null}<button type="button" data-recording-open={x.id}>Получить ссылку</button><div data-recording-source=""/></article>)}</>:<p className="muted">Доступных записей пока нет.</p>;
 if(m.kind==='announcements')return m.rows.length?<>{m.rows.map(x=><article className="card" key={x.id}><h3>{x.title}</h3><small>{x.caption}</small><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{x.body}</p></article>)}</>:<p>Объявлений пока нет.</p>;
 return m.rows.length?<>{m.rows.map(x=><p key={x.id}><strong>{x.title}</strong>{' '}<button type="button" data-open-class-board={x.id}>Перейти на доску</button></p>)}</>:<p className="muted">Доски ваших классов появятся здесь.</p>;
}
export function mountStudentAssets(el:HTMLElement,m:Assets){const root=createRoot(el);try{flushSync(()=>root.render(<AssetRows m={m}/>));el.setAttribute('data-sa06-student-assets',m.kind);}catch(e){root.unmount();throw e;}return()=>{root.unmount();el.removeAttribute('data-sa06-student-assets');};}
