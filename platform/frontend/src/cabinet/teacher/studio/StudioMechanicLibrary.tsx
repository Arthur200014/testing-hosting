import {useEffect,useMemo,useRef,useState} from 'react';
import {Button} from '../../shared/Button';
import type {StudioAuthorBridge} from './StudioAuthorBridge';
import type {StudioDocument} from '../../shared/studio/document';
import type {ScenePreset,ScenePresetId} from './studio-composition';
import type {LibraryFilter} from './studio-library-preview';

export function StudioMechanicPreview({preset,available,shared}:{shared:StudioAuthorBridge;preset:ScenePreset;available:boolean}){
 const demo=useMemo(()=>available?shared.createMechanicDemo(preset):null,[preset,available]),[reset,setReset]=useState(0);
 return <section className="tas-mechanic-preview" aria-label="Демонстрация механики" data-studio-mechanic-preview={preset.id}>
  <shared.StudioMechanicThumbnail kind={preset.id}/>
  <header><small>{preset.category==='Игра'?'Учебная игра':preset.category}</small><h3>{preset.title}</h3><p>{shared.mechanismPurpose[preset.id]}</p></header>
  {!available?<div className="tas-mechanic-unavailable"><strong>Запланировано</strong><p>Механика ещё не подключена к движку. Создание и запуск недоступны.</p></div>
  :demo?<><div className="tas-mechanic-demo-frame tas-scroll-region" tabIndex={0} role="region" aria-label="Интерактивный пример" key={preset.id+':'+reset}><shared.StudioRenderer document={demo} mode="teacher-preview"/></div><div className="tas-studio-actions"><small>Учебный пример. Ответы не сохраняются.</small><Button onClick={()=>setReset(n=>n+1)}>Начать демо заново</Button></div></>
  :<p>{preset.id==='material'?'Файл будет выбран в новом уроке из вашей библиотеки. Здесь нет вымышленного документа.':'Для этой механики пока нет проверенного демонстрационного примера.'}</p>}
 </section>;
}
export function StudioPresetLibrary({document,onChoose,shared}:{shared:StudioAuthorBridge;document?:StudioDocument;onChoose:(id:ScenePresetId)=>void}){
 const [filter,setFilter]=useState<LibraryFilter>('all'),[query,setQuery]=useState(''),[selected,setSelected]=useState<ScenePresetId|null>(null);
 const grid=useRef<HTMLElement>(null),back=useRef<HTMLButtonElement>(null),restore=useRef<ScenePresetId|null>(null);
 const rows=shared.libraryPresets(filter,query),checked=rows.find(p=>p.preset.id===selected);
 useEffect(()=>{
  if(checked)back.current?.focus();
  else if(restore.current){grid.current?.querySelector<HTMLButtonElement>('[data-mechanic-inspect="'+restore.current+'"]')?.focus();restore.current=null;}
 },[selected]);
 function browse(next:LibraryFilter){setFilter(next);setSelected(null);restore.current=null;}
 function canChoose(preset:ScenePreset,available:boolean){return available&&(!document||shared.mayAppendBlocks(document,preset.slots));}
 function choose(preset:ScenePreset,available:boolean,detail=false){
  const eligible=canChoose(preset,available);
  return <Button data-studio-scene-preset={preset.id} variant={detail?'primary':'secondary'} disabled={!eligible} aria-label={'Выбрать: '+preset.title} onClick={()=>onChoose(preset.id)}>{eligible?detail?'Добавить в урок':'Выбрать':available?'Лимит':'Скоро'}</Button>;
 }
 return <div className="tas-mechanic-library" data-studio-preset-library="">
  <div className="tas-mechanic-filters" aria-label="Тип механики">
   {([['all','Все'],['tools','Сцены и инструменты'],['games','Игры']] as const).map(([id,label])=><Button key={id} aria-pressed={filter===id} onClick={()=>browse(id)}>{label}</Button>)}
   <input aria-label="Найти механику" value={query} onChange={e=>{setQuery(e.target.value);setSelected(null);restore.current=null;}} placeholder="Найти механику"/>
  </div>
  {checked?<div className="tas-mechanic-detail"><Button ref={back} variant="ghost" onClick={()=>{restore.current=checked.preset.id;setSelected(null);}}>← К механикам</Button>
   <StudioMechanicPreview shared={shared} key={checked.preset.id} preset={checked.preset} available={checked.available}/>{choose(checked.preset,checked.available,true)}
  </div>:<nav ref={grid} className="tas-mechanic-list tas-scroll-region" aria-label="Механики">
   {rows.map(({preset,available})=><article className="tas-mechanic-row" key={preset.id}>
    <Button className="tas-mechanic-inspect" data-mechanic-inspect={preset.id} aria-label={'Посмотреть: '+preset.title} onClick={()=>setSelected(preset.id)}><shared.StudioMechanicThumbnail kind={preset.id}/><span><strong>{preset.title}</strong><small>{available?preset.description:'Запланировано · пока недоступно'}</small></span></Button>
    <div className="tas-mechanic-card-footer"><small>{preset.category}</small>{choose(preset,available)}</div>
   </article>)}
   {!rows.length&&<p>Механики не найдены. <Button onClick={()=>{browse('all');setQuery('');}}>Сбросить</Button></p>}
  </nav>}
 </div>;
}
