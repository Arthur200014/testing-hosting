import {useRef} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {StudioMechanicThumbnail} from './StudioMechanicThumbnail';
import {studioRegistry,type StudioDocument,type StudioPage,type StudioBlockType} from '../../shared/studio/document';
import {activeScenePresets,sceneName,slotName,mayAppendBlocks} from './studio-composition';

export {StudioPresetLibrary} from './StudioAuthorLoader';
export function StudioSceneList({document,pageId,onSelect,onNew,onPreset,onMove,onCopy,onRemove,onReorder,disabled}:{document:StudioDocument;pageId:string;onSelect:(pageId:string)=>void;onNew:()=>void;onPreset:()=>void;onMove:(offset:-1|1)=>void;onCopy:()=>void;onRemove:()=>void;onReorder:(pageId:string,targetId:string)=>void;disabled:boolean;}){
 const index=Math.max(0,document.pages.findIndex(page=>page.id===pageId)),page=document.pages[index]!,drag=useRef<string|null>(null);
 return <section className="tas-studio-compose-scenes" aria-label="Структура урока">
  <div className="tas-studio-compose-scenes-heading"><h2>Сцены</h2><small>{document.pages.length} / 16</small></div>
  <nav className="tas-studio-compose-scene-list tas-scroll-region" aria-label="Сцены урока" tabIndex={document.pages.length>4?0:undefined}>
   {document.pages.map((item,i)=><Button key={item.id} className="tas-studio-compose-scene" disabled={disabled} aria-current={item.id===pageId?'page':undefined} aria-label={'Страница '+(i+1)+' · '+sceneName(item)} data-studio-author-page={item.id} onClick={()=>onSelect(item.id)} draggable={!disabled&&document.pages.length>1}
    onDragStart={e=>{if(disabled){e.preventDefault();return;}drag.current=item.id;e.dataTransfer.setData('application/x-tas-scene','scene');e.dataTransfer.effectAllowed='move';}}
    onDragOver={e=>{if(!disabled&&drag.current&&drag.current!==item.id){e.preventDefault();e.dataTransfer.dropEffect='move';}}}
    onDrop={e=>{const from=drag.current;drag.current=null;if(!disabled&&from&&from!==item.id){e.preventDefault();onReorder(from,item.id);}}} onDragEnd={()=>{drag.current=null;}}>
    <span className="tas-studio-compose-scene-number">{i+1}</span><StudioMechanicThumbnail className="tas-studio-scene-art" kind={activeScenePresets().find(p=>p.slots.length===item.blocks.length&&p.slots.every((type,j)=>type===item.blocks[j]?.type))?.id??'explanation'}/><span className="tas-studio-compose-scene-details"><strong>{sceneName(item)}</strong><small>{item.blocks.length} {item.blocks.length===1?'блок':item.blocks.length<5?'блока':'блоков'}</small></span>
   </Button>)}
  </nav>
  <div className="tas-studio-compose-scene-actions">
   <IconButton label="Переместить сцену раньше" icon="left" disabled={disabled||index===0} onClick={()=>onMove(-1)}/>
   <IconButton label="Переместить сцену позже" icon="right" disabled={disabled||index===document.pages.length-1} onClick={()=>onMove(1)}/>
   <IconButton icon="copy" label="Дублировать" disabled={disabled||!mayAppendBlocks(document,page.blocks.map(b=>b.type))} onClick={onCopy}/>
   <IconButton icon="trash" tone="danger" label={'Удалить страницу '+(index+1)} disabled={disabled||document.pages.length===1} onClick={onRemove}/>
  </div>
  <Button disabled={disabled||!mayAppendBlocks(document,['theory'])} onClick={onNew}>Добавить страницу</Button>
  <Button variant="secondary" disabled={disabled||document.pages.length>=16} onClick={onPreset}>Библиотека сцен</Button>
 </section>;
}
export function StudioSlotSummary({page,activeId}:{page:StudioPage;activeId:string}){
 return <div className="tas-studio-compose-slotmap" aria-label="Порядок блоков сцены">{page.blocks.map((block,i)=><span key={block.id} className="tas-studio-compose-slot-chip" data-active={activeId===block.id||undefined} title={studioRegistry[block.type as StudioBlockType]?.label}>{i+1} {slotName(block.type)}</span>)}</div>;
}
