import {noticeReadState} from '../../shared/ReadState';
import {useSectionMotion} from '../../shared/motion';
import {TasSelect} from '../../shared/TasSelect';
import {ActionIcon} from "../../action-icon";
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {useFloatingFilters} from '../../shared/useFloatingFilters';
import type {ClassCard,ClassCommands,ClassesData,ClassesPolicy,ClassNavigation,ClassKind,Format,ReadStatus,SavedClass} from './types.js';
import {buildClasses,CLASS_FORMATS,filterClasses,FORMAT_LABELS,formatLesson,initials,plural,todayLesson} from './model.js';
import type {ClassesFilters} from './model.js';
import {ClassForm} from './ClassForm.js';
import {InviteSheet} from './InviteSheet.js';
import {Sheet} from './Sheet.js';
import {ClassStatistics,type ClassStatisticsOptions} from './ClassStatistics.js';
import './classes.css';

const defaultFilters:ClassesFilters={query:'',archived:false,format:'all',program:'',schedule:'all',sort:'nearest'};
const pageSize=6;
type Modal = {type:'choose'}|{type:'create';kind:ClassKind;membershipId?:string}|{type:'detail'|'edit'|'archive';key:string}|{type:'invite';key:string;membershipId?:string}|{type:'approve';key:string;membershipId:string}|null;
export type TeacherClassesRouteProps=Readonly<{
  scopeKey:string;data:ClassesData;status:ReadStatus;policy:ClassesPolicy;
  commands?:ClassCommands;navigation?:ClassNavigation;
  onRefresh:()=>void|Promise<void>;
  onRetry?:()=>void;
  now?:number;
  statistics?:ClassStatisticsOptions;
}>;
const writtenKey=(x:SavedClass)=>('members' in x?'group:':'individual:')+x.id;
function classDate(item:ClassCard, now:number) {
  const next=item.nearest&&formatLesson(item.nearest.lessonAt);
  return next ? (todayLesson(item.nearest!.lessonAt,now)?'Сегодня':next.day)+' · '+next.time+' МСК' : 'Нет ближайшего занятия';
}
function subtitle(item:ClassCard) {
  if(item.format==='individual')return [item.members[0]?.name!==item.title?item.members[0]?.name:null,...item.programs].filter(Boolean).join(' · ');
  const count=item.members.filter(m=>m.approved).length;
  return [plural(count,'ученик','ученика','учеников'),item.programs.length===1?item.programs[0]:null].filter(Boolean).join(' · ');
}

export function TeacherClassesRoute(props:TeacherClassesRouteProps){
  return <ClassesPage key={props.scopeKey} {...props}/>;
}
function ClassesPage({data,status,policy,commands,navigation={},onRefresh,onRetry,statistics,now=Date.now()}:TeacherClassesRouteProps) {
  const [statsOpen,setStatsOpen]=useState(false),[statsVisited,setStatsVisited]=useState(false);
  const [filters,setFilters]=useState<ClassesFilters>(defaultFilters);
  const modeRef=useRef<HTMLElement>(null);useSectionMotion(statsOpen?'statistics':filters.archived?'archive':'active',modeRef,{kind:'panel'});
  const [advancedFilters,setAdvancedFilters]=useState(false),advancedId=useId();
  const floatingFilters=useFloatingFilters(advancedFilters,setAdvancedFilters,690);
  const [visible,setVisible]=useState<Partial<Record<Format,number>>>({});
  const [modal,setModal]=useState<Modal>(null);
  const [notice,setNotice]=useState(''),[archiveError,setArchiveError]=useState(''),[archiveBusy,setArchiveBusy]=useState(false);
  const [writes,setWrites]=useState<ReadonlyMap<string,SavedClass>>(()=>new Map());
  const alive=useRef(false), archiving=useRef(false), refreshGeneration=useRef(0);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const merged=useMemo<ClassesData>(()=>{
    const classes=new Map(data.classes.map(x=>[x.id,x])),groups=new Map(data.groups.map(x=>[x.id,x]));
    for(const write of writes.values()){
      if('members' in write){if((groups.get(write.id)?.revision??0)<write.revision)groups.set(write.id,write);}
      else if((classes.get(write.id)?.revision??0)<write.revision)classes.set(write.id,write);
    }
    return {...data,classes:[...classes.values()],groups:[...groups.values()]};
  },[data,writes]);
  const cards=useMemo(()=>buildClasses(merged,now,policy.includeLegacy),[merged,now,policy.includeLegacy]);
  const row=modal&&'key' in modal?cards.find(x=>x.key===modal.key)??null:null;
  const filtered=filterClasses(cards,filters.archived?{...filters,sort:'name'}:filters,now);
  const unlinked=filtered.filter(x=>!x.target).length, savedCount=filtered.length-unlinked;
  const programs=[...new Set(cards.filter(x=>x.archived===filters.archived).flatMap(x=>x.programs))].sort((a,b)=>a.localeCompare(b,'ru-RU'));
  const close=()=>setModal(null);
  const canCreate=policy.create&&!!commands;
  const canInvite=policy.invite&&!!commands;
  const canManage=policy.manage&&!!commands;
  const setFilter=<K extends keyof ClassesFilters>(key:K,value:ClassesFilters[K])=>{
    setFilters(current=>({...current,[key]:value}));setVisible({});
  };
  const filterActive=filters.query||filters.format!=='all'||filters.program||filters.schedule!=='all'||(!filters.archived&&filters.sort!=='nearest');
  const resetFilters=()=>{setFilters({...defaultFilters,archived:filters.archived});setVisible({});};
  const switchTab=(archived:boolean)=>{
    setStatsOpen(false);
    setFilters({...defaultFilters,archived,query:filters.query});
    setVisible({});setModal(null);setNotice('');
  };
  function refreshAfterWrite(keepNotice?:string) {
    const generation=++refreshGeneration.current;
    void Promise.resolve().then(onRefresh).catch(()=>{
      if(alive.current&&generation===refreshGeneration.current)setNotice((keepNotice??'Изменение сохранено.')+' Не удалось обновить список.');
    });
  }
  function save(item:SavedClass, message:string) {
    setWrites(current=>new Map(current).set(writtenKey(item),item));
    setModal(null);
    if(item.isArchived!==filters.archived){setFilters({...defaultFilters,archived:item.isArchived});setVisible({});}
    setNotice(message);
    refreshAfterWrite(message);
  }
  async function finishApproval() {
    if(!commands||!row?.target||!canManage||modal?.type!=='approve'||archiving.current)return;
    const member=row.members.find(x=>x.membershipId===modal.membershipId);
    if(!member||member.approved)return;
    archiving.current=true;setArchiveBusy(true);setArchiveError('');
    try {
      const updated=await commands.approve(row.target,member.membershipId);
      if(alive.current)save(updated,'Участник подтверждён.');
    }catch(reason){if(alive.current)setArchiveError(reason instanceof Error?reason.message:'Не удалось подтвердить участника.');}
    finally{archiving.current=false;if(alive.current)setArchiveBusy(false);}
  }
  async function finishArchive() {
    if(!commands||!row?.target||!canManage||archiving.current)return;
    archiving.current=true;setArchiveBusy(true);setArchiveError('');
    try {
      const updated=await commands.archive(row.target,!row.archived);
      if(alive.current)save(updated,row.archived?'Класс восстановлен.':'Класс перемещён в архив.');
    }catch(reason){if(alive.current)setArchiveError(reason instanceof Error?reason.message:'Не удалось изменить статус класса.');}
    finally{archiving.current=false;if(alive.current)setArchiveBusy(false);}
  }
  return <section ref={modeRef} className="tas-classes" aria-label="Мои классы">
    <header className="tas-classes-hero"><div><h1>Мои классы</h1><p>Класс — занятия одного ученика или группы, их расписание и материалы.</p></div>
      {canCreate?<button className="tas-class-primary" type="button" onClick={()=>setModal({type:'choose'})}>+ Создать класс</button>:null}
    </header>
    <div role="group" aria-label="Раздел классов" className="tas-classes-tabs">
      <button type="button" aria-pressed={!statsOpen&&!filters.archived} onClick={()=>switchTab(false)}>Активные</button>
      {statistics?<button type="button" aria-pressed={statsOpen} onClick={()=>{setStatsVisited(true);setStatsOpen(true);setModal(null);}}>Статистика</button>:navigation.stats?<button type="button" onClick={navigation.stats}>Статистика</button>:null}
      <button type="button" aria-pressed={!statsOpen&&filters.archived} onClick={()=>switchTab(true)}>Архив</button>
    </div>
    {notice?<p role="status" className="tas-classes-notice" data-tas-read-state={noticeReadState(notice)}>{notice}</p>:null}
    {status==='loading'?<p className="tas-classes-state" role="status" data-tas-surface="" data-tas-read-state="loading">Загружаем классы…</p>:null}
    {status==='error'?<div className="tas-classes-state" role="alert" data-tas-surface="" data-tas-read-state="error">Не удалось загрузить классы.
      <button type="button" onClick={()=>onRetry?onRetry():void Promise.resolve().then(onRefresh).catch(()=>{})}>Повторить</button>
    </div>:null}
    {status==='ready'&&statistics&&statsVisited?<ClassStatistics data={merged} options={statistics} includeLegacy={policy.includeLegacy}
      navigation={navigation} query={filters.query} setQuery={query=>setFilter('query',query)} active={statsOpen} now={now}/>:null}
    {status==='ready'&&!statsOpen?<><div ref={floatingFilters.anchor} onKeyDown={floatingFilters.onKeyDown} className="tas-classes-filter tas-filter-anchor" data-expanded={advancedFilters}>
      <label className="tas-classes-query"><span>Поиск</span><input type="search" placeholder="Класс, ученик или программа" value={filters.query} onChange={e=>setFilter('query',e.currentTarget.value)}/></label>
      <button ref={floatingFilters.toggle} type="button" className="tas-class-filter-toggle" aria-expanded={advancedFilters} aria-controls={advancedId} onClick={()=>setAdvancedFilters(v=>!v)}>Фильтры{(filters.format!=='all'||filters.program||filters.schedule!=='all'||(!filters.archived&&filters.sort!=='nearest'))?' •':''}</button>
      <div id={advancedId} className="tas-class-advanced tas-filter-float">
      <label>Формат<TasSelect value={filters.format} onChange={e=>setFilter('format',e.currentTarget.value as ClassesFilters['format'])}><option value="all">Все форматы</option>{CLASS_FORMATS.map(k=><option key={k} value={k}>{FORMAT_LABELS[k]}</option>)}</TasSelect></label>
      <label>Программа<TasSelect value={filters.program} onChange={e=>setFilter('program',e.currentTarget.value)}><option value="">Все программы</option>{programs.map(p=><option key={p} value={p}>{p}</option>)}</TasSelect></label>
      {!filters.archived?<label>Занятия<TasSelect value={filters.schedule} onChange={e=>setFilter('schedule',e.currentTarget.value as ClassesFilters['schedule'])}><option value="all">Любые даты</option><option value="today">Сегодня</option><option value="none">Не запланированы</option></TasSelect></label>:null}
      <label>Порядок<TasSelect value={filters.archived&&filters.sort==='nearest'?'name':filters.sort} onChange={e=>setFilter('sort',e.currentTarget.value as ClassesFilters['sort'])}>{!filters.archived?<option value="nearest">Ближайшие</option>:null}<option value="name">По названию</option></TasSelect></label>
      </div>
    </div>
    <div className="tas-classes-filter-status"><p role="status">{plural(savedCount,'класс','класса','классов')}{unlinked>0?' · '+plural(unlinked,'ученик','ученика','учеников')+' без класса':''}{filterActive?' по фильтрам':''}</p>{filterActive&&<button type="button" onClick={resetFilters}>Сбросить фильтры</button>}</div>
    {!filtered.length?<div className="tas-classes-state" data-tas-read-state="empty" data-tas-surface=""><strong>{filterActive?'Классы не найдены':filters.archived?'Архив пуст':'Активных классов пока нет'}</strong>
      {!filterActive&&!filters.archived&&canCreate?<button type="button" onClick={()=>setModal({type:'choose'})}>Создать первый класс</button>:null}
    </div>:null}
    {CLASS_FORMATS.map(format=>{
      const list=filtered.filter(x=>x.format===format), limit=visible[format]??pageSize;
      return list.length?<section className="tas-classes-lane" key={format} aria-label={FORMAT_LABELS[format]}>
        <h2>{FORMAT_LABELS[format]} <span>{list.length}</span></h2>
        <div className="tas-classes-grid">{list.slice(0,limit).map(item=><article className="tas-class-card" data-class-state={item.archived?'archived':item.nearest&&todayLesson(item.nearest.lessonAt,now)?'today':item.nearest?'scheduled':'unscheduled'} data-tas-surface="" key={item.key}>
          <div className="tas-class-card-title"><span className="tas-class-avatar" aria-hidden="true" data-cover={item.coverStyle}>{initials(item.title)}</span>
            <div><h3 title={item.title}>{item.title}</h3>{subtitle(item)?<p title={subtitle(item)}>{subtitle(item)}</p>:null}</div>
          </div>
          <div className="tas-class-card-bottom"><div><span className="tas-class-muted">{item.archived?'Статус':!item.target?'Без оформленного класса':item.nearest?'Ближайшее занятие':'Расписание'}</span>
            <strong className="tas-class-card-date"><span aria-hidden="true" className="tas-class-schedule-dot"/>{item.archived?'В архиве':item.nearest?classDate(item,now):'Не запланировано'}</strong></div>
            <button type="button" aria-label={'Открыть: '+item.title} onClick={()=>setModal({type:'detail',key:item.key})}>Открыть <span aria-hidden="true">↗</span></button>
          </div>
        </article>)}</div>
        {list.length>limit?<button type="button" onClick={()=>setVisible(current=>({...current,[format]:limit+pageSize}))}>Показать ещё · {list.length-limit}</button>:null}
      </section>:null;
    })}</>:null}
    {modal?.type==='choose'&&canCreate?<Sheet title="Создать класс" onClose={close}>
      <div className="tas-class-choice">
        <button type="button" onClick={()=>setModal({type:'create',kind:'individual'})}><strong>Индивидуальный</strong><span>Один ученик</span></button>
        <button type="button" onClick={()=>setModal({type:'create',kind:'group'})}><strong>Групповой</strong><span>Несколько учеников; для пары укажите 2 места</span></button>
        {navigation.schedule?<button type="button" onClick={()=>{close();navigation.schedule?.({});}}><strong>Разовое занятие</strong><span>Перейти в расписание, не создавая класс</span></button>:null}
      </div>
    </Sheet>:null}
    {modal?.type==='create'&&canCreate?<ClassForm key={modal.kind+':'+(modal.membershipId??'')} kind={modal.kind} data={data} initialMembershipId={modal.membershipId}
      commands={commands!} onClose={close} onChooseFormat={modal.membershipId?undefined:()=>setModal({type:'choose'})} onStudentCreated={()=>refreshAfterWrite('Ученик добавлен.')} onSaved={item=>save(item,'Класс создан.')}/>:null}
    {modal?.type==='edit'&&row?.target&&canManage?<ClassForm key={row.key} kind={row.target.kind} data={data} existing={row}
      commands={commands!} onClose={()=>setModal({type:'detail',key:row.key})} onStudentCreated={()=>{}} onSaved={item=>save(item,'Класс обновлён.')}/>:null}
    {modal?.type==='invite'&&row?.target&&canInvite?<InviteSheet key={row.key+':'+(modal.membershipId??'')} item={row} commands={commands!} data={data}
      membershipId={modal.membershipId} onClose={()=>setModal({type:'detail',key:row.key})} onChanged={()=>refreshAfterWrite()}/>:null}
    {modal?.type==='archive'&&row?.target&&canManage?<Sheet title={row.archived?'Восстановить класс?':'Переместить класс в архив?'} busy={archiveBusy} onClose={()=>setModal({type:'detail',key:row.key})}>
      <p>{row.title}</p>{!row.archived?<p>Класс больше не будет виден среди активных. Его можно восстановить из архива.</p>:null}
      {archiveError?<p role="alert" className="tas-class-error">{archiveError}</p>:null}
      <div className="tas-classes-actions"><button type="button" disabled={archiveBusy} onClick={()=>setModal({type:'detail',key:row.key})}>Отмена</button>
      <button type="button" className="tas-class-primary" disabled={archiveBusy} onClick={()=>void finishArchive()}>{archiveBusy?'Подождите…':row.archived?'Восстановить':'В архив'}</button></div>
    </Sheet>:null}
    {modal?.type==='approve'&&row?.target&&canManage?<Sheet title="Подтвердить участника?" busy={archiveBusy} onClose={()=>setModal({type:'detail',key:row.key})}>
      <p>{row.members.find(m=>m.membershipId===modal.membershipId)?.name}</p>
      {archiveError?<p role="alert" className="tas-class-error">{archiveError}</p>:null}
      <div className="tas-classes-actions">
        <button type="button" disabled={archiveBusy} onClick={()=>setModal({type:'detail',key:row.key})}>Отмена</button>
        <button type="button" className="tas-class-primary" disabled={archiveBusy} onClick={()=>void finishApproval()}>{archiveBusy?'Подождите…':'Подтвердить'}</button>
      </div>
    </Sheet>:null}
    {modal?.type==='detail'&&row?<Sheet title={row.title} onClose={close}>
      {row.description?<p className="tas-class-description">{row.description}</p>:null}
      <div className="tas-class-next"><div><h3>{row.archived?'Статус':'Ближайшее занятие'}</h3><span>{row.archived?'В архиве':classDate(row,now)}</span></div>
        {row.nearest&&navigation.lesson?<button className="tas-class-primary" type="button" onClick={()=>{close();navigation.lesson?.(row.nearest!.id,row.target);}}>Открыть занятие</button>
        :!row.archived&&navigation.schedule?<button type="button" onClick={()=>{close();navigation.schedule?.({classId:row.target?.id,classKind:row.target?.kind,memberIds:row.members.filter(m=>m.approved).map(m=>m.membershipId)});}}>Запланировать</button>:null}
      </div>
      <h3>{row.format==='individual'?'Ученик':'Участники'} {row.capacity!=null?<small>· {row.members.filter(m=>m.approved).length} из {row.capacity} допущены</small>:null}</h3>
      {row.members.length?<ul className="tas-class-roster">{row.members.map(member=><li key={member.membershipId}>
        <div>{navigation.student?<button type="button" onClick={()=>{close();navigation.student?.(member.membershipId,row.target);}}>{member.name} ↗</button>:<strong>{member.name}</strong>}
        {member.programName?<span>{member.programName}</span>:null}</div>
        {row.format!=='individual'?<span>{member.approved?'Допущен':'Ожидает подтверждения'}</span>:null}
        {row.target?.kind==='group'&&!row.archived&&canManage&&!member.approved?<button type="button" aria-label={'Подтвердить: '+member.name} onClick={()=>{setArchiveError('');setModal({type:'approve',key:row.key,membershipId:member.membershipId});}}>Подтвердить</button>:null}
        {row.target?.kind==='group'&&!row.archived&&canInvite?<button type="button" aria-label={'Пригласить: '+member.name} onClick={()=>setModal({type:'invite',key:row.key,membershipId:member.membershipId})}>Пригласить</button>:null}
      </li>)}</ul>:<p>В классе пока нет учеников.</p>}
      <div className="tas-classes-actions">
        {row.target&&navigation.classDetail?<button type="button" onClick={()=>{close();navigation.classDetail?.(row.target!,'summary');}}>Все разделы класса ↗</button>:null}
        {!row.target&&row.membershipId&&navigation.legacyPupil?<button type="button" onClick={()=>{close();navigation.legacyPupil?.(row.membershipId!);}}>История и ДЗ ↗</button>:null}
        {!row.archived&&row.target&&policy.board&&navigation.board?<button type="button" onClick={()=>{close();navigation.board?.(row.target!);}}>Доска ↗</button>:null}
        {!row.archived&&row.target&&canInvite?<button type="button" onClick={()=>setModal({type:'invite',key:row.key})}>Создать ссылку</button>:null}
        {!row.archived&&row.target&&canManage?<button type="button" className="tas-action-icon" aria-label="Изменить" title="Изменить" onClick={()=>setModal({type:'edit',key:row.key})}><ActionIcon name="edit"/></button>:null}
        {row.target&&canManage?<button type="button" onClick={()=>{setArchiveError('');setModal({type:'archive',key:row.key});}}>{row.archived?'Восстановить':'В архив'}</button>:null}
        {!row.target&&canCreate&&row.membershipId?<button type="button" onClick={()=>setModal({type:'create',kind:'individual',membershipId:row.membershipId!})}>Создать класс</button>:null}
      </div>
    </Sheet>:null}
  </section>;
}
