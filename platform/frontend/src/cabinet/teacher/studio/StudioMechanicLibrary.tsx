import {useMemo,useState} from 'react';
import {Button} from '../../shared/Button';
import type {StudioAuthorBridge} from './StudioAuthorBridge';
import type {StudioDocument} from '../../shared/studio/document';
import type {ScenePreset,ScenePresetId} from './studio-composition';
import type {LibraryFilter} from './studio-library-preview';

function MechanicThumbnail({preset}:{preset:ScenePreset}){
 const id=preset.id;
 return <span aria-hidden="true" className="tas-mechanic-thumb" data-mechanic-kind={id}>
  {id==='pairs'?<svg viewBox="0 0 120 68"><g fill="var(--tas-surface)" stroke="var(--tas-line)"><rect x="6" y="6" width="36" height="23" rx="5"/><rect x="6" y="39" width="36" height="23" rx="5"/><rect x="78" y="6" width="36" height="23" rx="5"/><rect x="78" y="39" width="36" height="23" rx="5"/></g><g stroke="var(--tas-accent)" fill="none" strokeWidth="2.7"><path d="M42 17C62 17 58 51 78 51"/><path d="M42 51C62 51 58 17 78 17"/></g><g fill="var(--tas-ink)" textAnchor="middle" fontSize="12"><text x="24" y="21">A</text><text x="24" y="54">B</text><text x="96" y="21">2</text><text x="96" y="54">1</text></g></svg>
  :id==='maze'?<svg viewBox="0 0 120 68"><path fill="none" stroke="var(--tas-accent)" strokeWidth="2.5" d="M13 44 57 19 105 44" strokeDasharray="4 3"/><path fill="none" stroke="var(--tas-muted)" d="M57 19v39l-29-7"/><g fill="var(--tas-surface)" stroke="var(--tas-line)"><circle cx="13" cy="44" r="10"/><circle cx="57" cy="19" r="11"/><circle cx="105" cy="44" r="10"/><circle cx="57" cy="58" r="8"/></g><g fill="var(--tas-ink)" textAnchor="middle" fontSize="11"><text x="13" y="48">1</text><text x="57" y="23">?</text><text x="105" y="48">2</text><text x="57" y="62">!</text></g></svg>
  :id==='detective'||id==='proof'||id==='proof-bridge'?<svg viewBox="0 0 120 68"><g fill="var(--tas-surface)" stroke="var(--tas-line)"><rect x="7" y="5" width="106" height="15" rx="4"/><rect x="7" y="27" width="106" height="15" rx="4"/><rect x="7" y="49" width="106" height="15" rx="4"/></g><g fill="var(--tas-ink)" fontSize="10"><text x="14" y="16">1</text><text x="14" y="38">2</text><text x="14" y="60">3</text></g><path stroke="var(--tas-muted)" strokeWidth="2" d="M28 12h51M28 34h51M28 56h51"/>{id==='detective'?<g stroke="var(--tas-accent)" strokeWidth="2.5" fill="none"><circle cx="97" cy="34" r="9"/><path d="m93 30 8 8m0-8-8 8"/></g>:<path stroke="var(--tas-accent)" strokeWidth="2.5" d="m88 12 4 4 8-8m-12 26 4 4 8-8" fill="none"/>}</svg>
  :id==='math-sort'?<svg viewBox="0 0 120 68"><g stroke="var(--tas-line)" fill="var(--tas-surface)"><rect x="9" y="6" width="43" height="15" rx="4"/><rect x="67" y="6" width="43" height="15" rx="4"/><path d="M6 38h51l-5 24H11zM63 38h51l-5 24H68z"/></g><path stroke="var(--tas-accent)" strokeWidth="2" fill="none" d="M30 22v13m-4-4 4 4 4-4M88 22v13m-4-4 4 4 4-4"/><g fill="var(--tas-ink)" textAnchor="middle" fontSize="12"><text x="30" y="17">x²</text><text x="88" y="17">2x</text></g></svg>
  :id==='factory'?<svg viewBox="0 0 120 68"><g stroke="var(--tas-line)" fill="var(--tas-surface)"><rect x="7" y="8" width="39" height="52" rx="4"/><rect x="66" y="8" width="47" height="24" rx="4"/><rect x="66" y="38" width="47" height="22" rx="4"/></g><g fill="var(--tas-ink)" fontSize="11" textAnchor="middle"><text x="27" y="37">A3</text><text x="89" y="24">2×A4</text><text x="89" y="52">₽</text></g><path stroke="var(--tas-accent)" strokeWidth="2" fill="none" d="M46 34h14l-5-5m5 5-5 5"/></svg>
  :id==='safe'?<svg viewBox="0 0 120 68"><rect x="8" y="7" width="104" height="54" rx="8" fill="var(--tas-surface)" stroke="var(--tas-line)"/><g fill="var(--tas-surface-raised)" stroke="var(--tas-line)"><rect x="19" y="20" width="24" height="27" rx="5"/><rect x="48" y="20" width="24" height="27" rx="5"/><rect x="77" y="20" width="24" height="27" rx="5"/></g><g fill="var(--tas-ink)" fontSize="18" textAnchor="middle"><text x="31" y="39">?</text><text x="60" y="39">?</text><text x="89" y="39">?</text></g></svg>
  :id==='parameter'?<svg viewBox="0 0 120 68"><g stroke="var(--tas-muted)" strokeWidth="1.3"><path d="M8 57h103M60 4v57"/></g><path d="M18 7Q60 102 102 7" fill="none" stroke="var(--tas-accent)" strokeWidth="3"/><path d="M10 35h101" stroke="var(--tas-ink)" strokeWidth="1.8" strokeDasharray="5 3"/><circle cx="39" cy="35" r="3.5" fill="var(--tas-accent)"/><circle cx="81" cy="35" r="3.5" fill="var(--tas-accent)"/></svg>
  :id==='planar'||id==='spatial'?<svg viewBox="0 0 120 68"><path stroke="var(--tas-accent)" strokeWidth="2.8" fill="none" d={id==='planar'?'M12 56 60 8 108 56Z':'M24 50V20L42 7H91V37L73 50H24ZM24 20H73L91 7M73 20V50'}/>{id==='planar'?<path d="M60 8v48" stroke="var(--tas-muted)" strokeWidth="1.8" strokeDasharray="4 3"/>:<path stroke="var(--tas-muted)" strokeDasharray="4 3" fill="none" d="M24 50 42 37H91M42 7V37"/>}</svg>
  :id==='material'?<svg viewBox="0 0 120 68"><path d="M14 5h57l19 18v40H14Z" fill="var(--tas-surface)" stroke="var(--tas-line)"/><path d="M71 5v18h19M23 33h58M23 42h58M23 51h42" fill="none" stroke="var(--tas-muted)" strokeWidth="2"/><rect x="77" y="35" width="36" height="24" rx="4" fill="var(--tas-surface-raised)" stroke="var(--tas-line)"/><text x="95" y="51" fill="var(--tas-accent)" textAnchor="middle" fontSize="12">x=?</text></svg>
  :<span className="tas-mechanic-equation">{id==='explanation'?<>S = a · b<span>3 · 4 = 12</span></>:id==='guided-check'?<>P = 4a<span>28 ÷ 4 = <b>?</b></span></>:<>P = 24<span>a = <b>?</b></span></>}</span>}
 </span>;
}
export function StudioMechanicPreview({preset,available,shared}:{shared:StudioAuthorBridge;preset:ScenePreset;available:boolean}){
 const demo=useMemo(()=>available?shared.createMechanicDemo(preset):null,[preset,available]),[reset,setReset]=useState(0);
 return <section className="tas-mechanic-preview" aria-label="Демонстрация механики" data-studio-mechanic-preview={preset.id}>
  <header><small>{preset.category==='Игра'?'Учебная игра':'Инструмент сцены'}</small><h3>{preset.title}</h3><p>{shared.mechanismPurpose[preset.id]}</p></header>
  {!available?<div className="tas-mechanic-unavailable"><MechanicThumbnail preset={preset}/><strong>Запланировано</strong><p>Механика ещё не подключена к движку. Создание и запуск недоступны.</p></div>
  :demo?<><div className="tas-mechanic-demo-frame tas-scroll-region" tabIndex={0} role="region" aria-label="Интерактивный пример" key={preset.id+':'+reset}><shared.StudioRenderer document={demo} mode="teacher-preview"/></div><div className="tas-studio-actions"><small>Учебный пример. Ответы не сохраняются.</small><Button onClick={()=>setReset(n=>n+1)}>Начать демо заново</Button></div></>
  :<div className="tas-mechanic-unavailable"><MechanicThumbnail preset={preset}/><p>{preset.id==='material'?'Файл будет выбран в новом уроке из вашей библиотеки. Здесь нет вымышленного документа.':'Для этой механики пока нет проверенного демонстрационного примера.'}</p></div>}
 </section>;
}
export function StudioPresetLibrary({document,onChoose,shared}:{shared:StudioAuthorBridge;document?:StudioDocument;onChoose:(id:ScenePresetId)=>void}){
 const [filter,setFilter]=useState<LibraryFilter>('all'),[query,setQuery]=useState(''),[selected,setSelected]=useState<ScenePresetId>('guided-check');
 const rows=shared.libraryPresets(filter,query),checked=rows.find(p=>p.preset.id===selected)??rows[0];
 return <div className="tas-mechanic-library" data-studio-preset-library="">
  <p>Инструменты объясняют тему. Игры заставляют решать задачи, а не просто нажимать кнопки.</p>
  <div className="tas-mechanic-filters" aria-label="Тип механики">
   {([['all','Все'],['tools','Сцены и инструменты'],['games','Игры']] as const).map(([id,label])=><Button key={id} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</Button>)}
   <details><summary>Поиск</summary><label>Найти механику<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Название или действие"/></label></details>
  </div>
  <p className="tas-mechanic-list-hint" aria-hidden="true">Листайте механики · {rows.length} вариантов</p>
  <div className="tas-mechanic-layout">
   <nav className="tas-mechanic-list tas-scroll-region" aria-label="Механики" tabIndex={0}>
    {rows.map(({preset,available})=>{
     const eligible=available&&(!document||shared.mayAppendBlocks(document,preset.slots));
     return <article className="tas-mechanic-row" data-active={checked?.preset.id===preset.id||undefined} key={preset.id}>
      <Button className="tas-mechanic-inspect" aria-pressed={checked?.preset.id===preset.id} aria-label={'Посмотреть: '+preset.title} onClick={()=>setSelected(preset.id)}><MechanicThumbnail preset={preset}/><span><strong>{preset.title}</strong><small>{available?preset.description:'Запланировано · пока недоступно'}</small></span></Button>
      <Button data-studio-scene-preset={preset.id} disabled={!eligible} aria-label={'Выбрать: '+preset.title} onClick={()=>onChoose(preset.id)}>{eligible?'Выбрать':available?'Лимит':'Скоро'}</Button>
     </article>;
    })}
    {!rows.length&&<p>Механики не найдены. <Button onClick={()=>{setFilter('all');setQuery('');}}>Сбросить</Button></p>}
   </nav>
   {checked&&<StudioMechanicPreview shared={shared} key={checked.preset.id} preset={checked.preset} available={checked.available}/>}
  </div>
 </div>;
}
