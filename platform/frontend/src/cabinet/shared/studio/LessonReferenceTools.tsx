import {useEffect,useRef,useState} from 'react';
import {Button} from '../Button';
import {TasSelect} from '../TasSelect';
import {StudioMediaBlock,type StudioMediaReader} from './StudioMediaBlock';
import type {StudioSession} from './realtime-document';
import type {StudioRuntimeSnapshot} from './realtime-state';
import {buildLessonNotes,noteSurfaces,printLessonNotes} from './lesson-notes';
export function LessonReferenceTools({room,role,snapshot,readMedia,canExport}:{room:StudioSession;role:'teacher'|'student';snapshot:StudioRuntimeSnapshot;readMedia?:StudioMediaReader;canExport:()=>boolean}){
 const [page,setPage]=useState(''),[scene,setScene]=useState(''),[notice,setNotice]=useState('');
 const uri=useRef('');useEffect(()=>()=>{if(uri.current)URL.revokeObjectURL(uri.current);},[]);
 const pages=room.document.pages,selected=page==='@current'?snapshot.page:page||undefined;
 const references=pages.flatMap((p,i)=>p.blocks.flatMap(block=>block.type==='theory'||block.type==='media'?[{block,page:i+1}]:[]));
 const surfaces=noteSurfaces(room.document,snapshot,role).filter(s=>!selected||pages[s.parts.pageIndex]?.id===selected);
 const chosenScene=surfaces.some(s=>s.key===scene)?scene:'';
 function download(){
  setNotice('');if(!canExport()){setNotice('Дождитесь сохранения изменений.');return;}
  try{
   const notes=buildLessonNotes(room.document,room.version,snapshot,role,{pageId:selected,surface:chosenScene||undefined});
   const content=printLessonNotes(notes);if(uri.current)URL.revokeObjectURL(uri.current);
   const url=URL.createObjectURL(new Blob([content],{type:'text/html;charset=utf-8'}));uri.current=url;
   const link=document.createElement('a');link.href=url;link.download='Конспект Studio — версия '+room.version+'.html';document.body.append(link);link.click();link.remove();
   setNotice('Конспект скачан. Откройте файл и выберите «Печать» → «Сохранить как PDF».');
  }catch(e){setNotice(e instanceof Error?e.message:'Не удалось скачать конспект.');}
 }
 return <div data-studio-lesson-tools className="tas-studio-actions" style={{alignItems:'flex-start',flexWrap:'wrap'}}>
  <details aria-label="Формулы и материалы" className="tas-studio-panel" style={{minWidth:'min(100%,240px)',flex:1}}><summary>Формулы и материалы</summary>
   <p>Только теория и файлы из опубликованной версии {room.version}.</p>
   {references.length?references.map(({block,page})=><section key={block.id} style={{padding:8,borderTop:'1px solid var(--tas-line)',overflowWrap:'anywhere'}}><small>Страница {page}</small>{block.type==='theory'?<p style={{whiteSpace:'pre-wrap'}}>{block.config.text}</p>:<StudioMediaBlock block={block} read={readMedia} style={{}}/>}</section>):<p>В этом уроке нет добавленных справочных материалов.</p>}
  </details>
  <details aria-label="Конспект урока" className="tas-studio-panel" style={{minWidth:'min(100%,240px)',flex:1}}><summary>Конспект и рисунки</summary>
   <div style={{display:'grid',gap:8}}><label>Страницы<TasSelect value={page} onChange={e=>{setPage(e.currentTarget.value);setScene('');}}><option value="">Все страницы</option><option value="@current">Текущая страница</option>{pages.map((p,i)=><option key={p.id} value={p.id}>Страница {i+1}</option>)}</TasSelect></label>
   {surfaces.length>0&&<label>Сохранённые игровые этапы<TasSelect value={chosenScene} onChange={e=>setScene(e.currentTarget.value)}><option value="">Все доступные</option>{surfaces.map(({key,parts})=><option key={key} value={key}>Стр. {parts.pageIndex+1}, блок {parts.blockIndex+1}, этап {(parts.sceneIndex??0)+1}</option>)}</TasSelect></label>}
   <Button disabled={snapshot.status!=='ready'} onClick={download}>Скачать конспект для печати/PDF</Button>
   <small>Текст и общие рисунки{role==='student'?' + ваши личные рисунки':''}. Без оценок, закрытых ответов и внешних файлов.</small>
   {notice&&<p role="status">{notice}</p>}</div>
  </details>
 </div>;
}
