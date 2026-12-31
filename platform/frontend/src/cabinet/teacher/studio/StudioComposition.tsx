import {Button,IconButton} from '../../shared/Button';
import {studioRegistry,type StudioDocument,type StudioPage,type StudioBlockType} from '../../shared/studio/document';
import {activeScenePresets,sceneName,slotName,mayAppendBlocks,type ScenePreset,type ScenePresetId} from './studio-composition';

function PresetThumbnail({preset}:{preset:ScenePreset}){
 return <span aria-hidden="true" className="tas-studio-compose-thumb" data-scene-kind={preset.category}>
  {preset.slots.map((type,index)=><span key={index} data-slot-kind={type} className="tas-studio-compose-thumb-slot">
   {type==='theory'?<span className="tas-studio-compose-thumb-lines"><i/><i/><i/></span>:type==='graph'?<svg viewBox="0 0 64 34"><path d="M4 28h56M32 2v29"/><path className="tas-studio-compose-curve" d="M8 5Q32 48 56 5"/></svg>:type==='geometry'||type==='geometry-3d'?<svg viewBox="0 0 64 34"><path className="tas-studio-compose-curve" d={type==='geometry'?'M12 30L32 4L52 30Z':'M15 27L36 27L49 17L49 5L28 5L15 15ZM15 15L36 15L49 5M36 15V27'}/></svg>:type==='matching'?<svg viewBox="0 0 64 34"><rect x="5" y="4" width="19" height="9" rx="3"/><rect x="5" y="21" width="19" height="9" rx="3"/><rect x="40" y="4" width="19" height="9" rx="3"/><rect x="40" y="21" width="19" height="9" rx="3"/><path className="tas-studio-compose-curve" d="M24 8L40 25M24 25L40 8"/></svg>:type==='maze'?<svg viewBox="0 0 64 34"><path className="tas-studio-compose-curve" d="M9 26L30 8L53 24" strokeDasharray="3 3"/><circle cx="9" cy="26" r="5"/><circle cx="30" cy="8" r="5"/><circle cx="53" cy="24" r="5"/></svg>:type==='drawing'?<svg viewBox="0 0 64 34"><path d="M5 8h54M5 17h54M5 26h54M12 3v28M32 3v28M52 3v28"/><path className="tas-studio-compose-curve" d="M10 25Q25 6 49 15"/></svg>:type==='numeric-question'?<span className="tas-studio-compose-thumb-answer">x = <span>?</span></span>:type==='media'?<svg viewBox="0 0 64 34"><rect x="10" y="3" width="44" height="28" rx="3"/><path d="M16 25L26 14L34 21L42 11L48 25Z"/><circle cx="21" cy="9" r="2"/></svg>:<span className="tas-studio-compose-thumb-lines"><i/><i/><i/></span>}
  </span>)}
 </span>;
}
export function StudioPresetLibrary({document,onChoose}:{document?:StudioDocument;onChoose:(id:ScenePresetId)=>void;}){
 const presets=activeScenePresets();
 return <div className="tas-studio-compose-presets" data-studio-preset-library="">
  <p>Выберите готовую структуру. Все блоки можно редактировать, добавлять и менять местами.</p>
  <div className="tas-studio-compose-preset-grid">{presets.map(preset=>{
   const eligible=!document||mayAppendBlocks(document,preset.slots);
   return <Button key={preset.id} className="tas-studio-compose-preset" data-studio-scene-preset={preset.id} disabled={!eligible} onClick={()=>onChoose(preset.id)}>
    <PresetThumbnail preset={preset}/><span className="tas-studio-compose-preset-title">{preset.title}</span><span className="tas-studio-compose-preset-description">{preset.description}</span><small>{eligible?preset.slots.length+' '+(preset.slots.length===1?'блок':'блока'):'Достигнут лимит урока'}</small>
   </Button>;
  })}</div>
 </div>;
}
export function StudioSceneList({document,pageId,onSelect,onNew,onPreset,onMove,onCopy,onRemove,disabled}:{document:StudioDocument;pageId:string;onSelect:(pageId:string)=>void;onNew:()=>void;onPreset:()=>void;onMove:(offset:-1|1)=>void;onCopy:()=>void;onRemove:()=>void;disabled:boolean;}){
 const index=Math.max(0,document.pages.findIndex(page=>page.id===pageId)),page=document.pages[index]!;
 return <aside className="tas-studio-compose-scenes" aria-label="Структура урока">
  <div className="tas-studio-compose-scenes-heading"><h2>Сцены</h2><small>{document.pages.length} / 16</small></div>
  <nav className="tas-studio-compose-scene-list tas-scroll-region" aria-label="Сцены урока">
   {document.pages.map((item,i)=><Button key={item.id} className="tas-studio-compose-scene" disabled={disabled} aria-current={item.id===pageId?'page':undefined} aria-label={'Страница '+(i+1)+' · '+sceneName(item)} data-studio-author-page={item.id} onClick={()=>onSelect(item.id)}>
    <span className="tas-studio-compose-scene-number">{i+1}</span><span className="tas-studio-compose-scene-details"><strong>{sceneName(item)}</strong><small>{item.blocks.length} {item.blocks.length===1?'блок':item.blocks.length<5?'блока':'блоков'}</small></span>
    <span className="tas-studio-compose-scene-preview" aria-hidden="true">{item.blocks.slice(0,5).map((b,j)=><i key={j} data-slot-kind={b.type}/>)}</span>
   </Button>)}
  </nav>
  <div className="tas-studio-compose-scene-actions">
   <IconButton label="Переместить сцену раньше" icon="left" disabled={disabled||index===0} onClick={()=>onMove(-1)}/>
   <IconButton label="Переместить сцену позже" icon="right" disabled={disabled||index===document.pages.length-1} onClick={()=>onMove(1)}/>
   <Button disabled={disabled||!mayAppendBlocks(document,page.blocks.map(b=>b.type))} onClick={onCopy}>Дублировать</Button>
   <IconButton icon="trash" tone="danger" label={'Удалить страницу '+(index+1)} disabled={disabled||document.pages.length===1} onClick={onRemove}/>
  </div>
  <Button disabled={disabled||!mayAppendBlocks(document,['theory'])} onClick={onNew}>Добавить страницу</Button>
  <Button variant="secondary" disabled={disabled||document.pages.length>=16} onClick={onPreset}>Библиотека сцен</Button>
 </aside>;
}
export function StudioSlotSummary({page,activeId}:{page:StudioPage;activeId:string}){
 return <div className="tas-studio-compose-slotmap" aria-label="Порядок блоков сцены">{page.blocks.map((block,i)=><span key={block.id} className="tas-studio-compose-slot-chip" data-active={activeId===block.id||undefined} title={studioRegistry[block.type as StudioBlockType]?.label}>{i+1} {slotName(block.type)}</span>)}</div>;
}
