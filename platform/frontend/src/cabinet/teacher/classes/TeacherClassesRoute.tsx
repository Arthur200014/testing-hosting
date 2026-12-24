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
const formatDescriptions:Record<Format,string>={individual:'Один ученик',pair:'Два ученика на одном уроке',group:'Общее расписание группы'};
const memberColors=['mint','lavender','sky','peach'] as const;
function PeopleGlyph({format}:{format:Format}){
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx={format==='individual'?12:9} cy="8" r="3"/><path d={format==='individual'?'M5 20v-1a7 5 0 0 1 14 0v1':'M2 19v-1a7 5 0 0 1 14 0v1'}/>{format!=='individual'&&<path d="M16 5.2a3 3 0 0 1 0 5.6m3 2.4a4.2 4.2 0 0 1 3 4v1"/>}{format==='group'&&<path d="M20 5.7a2.1 2.1 0 0 1 .8 3.6"/>}</svg>;
}
function ClassCardView({item,now,grades,open}:{item:ClassCard;now:number;grades:ReadonlyMap<string,string|null>;open:()=>void}){
  const approved=item.members.filter(m=>m.approved),today=!!item.nearest&&todayLesson(item.nearest.lessonAt,now);
  const next=item.nearest&&formatLesson(item.nearest.lessonAt),gradeValues=approved.map(member=>grades.get(member.membershipId)?.trim()||'');
  const grade=gradeValues.length&&gradeValues.every(g=>g&&g===gradeValues[0])?gradeValues[0]:'';
  const displayGrade=/^\d{1,2}$/.test(grade)?grade+' класс':grade;
  const program=item.programs.length===1?item.programs[0]:item.programs.length>1?'Разные программы':'';
  return <article className="tas-class-card" data-class-format={item.format} data-class-state={item.archived?'archived':today?'today':next?'scheduled':'unscheduled'} data-tas-surface="" aria-label={item.title}>
    <div className="tcl-title"><span className="tcl-avatars" aria-hidden="true">{approved.length?approved.slice(0,3).map((member,index)=><span className="tas-class-avatar" key={member.membershipId} data-cover={index===0?item.coverStyle:memberColors[(index+1)%memberColors.length]}>{initials(member.name)}</span>):<span className="tas-class-avatar"><PeopleGlyph format={item.format}/></span>}</span>
      <div><h3 title={item.title}>{item.title}</h3>
        <p className="tcl-meta">{program&&<span className="tcl-program" title={item.programs.join(' · ')}>{program}</span>}{displayGrade&&<span>{displayGrade}</span>}{item.format==='individual'&&approved[0]?.name!==item.title&&<span>{approved[0]?.name}</span>}{item.format!=='individual'&&<span>{plural(approved.length,'ученик','ученика','учеников')}</span>}</p>
      </div>
    </div>
    <div className="tcl-bottom"><div className="tcl-timing">
      <span className="tcl-time-icon" aria-hidden="true"><ActionIcon name="calendar"/></span><div><span className="tas-class-muted">{item.archived?'Статус':!item.target?'Без оформленного класса':next?'Ближайшее · '+(today?'Сегодня':next.day)+' · МСК':'Ближайшее занятие'}</span>
      <strong className="tcl-date">{item.archived?'В архиве':next?next.time:'Не запланировано'}</strong></div></div>
      <button type="button" aria-label={'Открыть: '+item.title} onClick={open}>Открыть <ActionIcon name="open"/></button>
    </div>
  </article>;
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
  const [visible,setVisible]=useState<Partial<Record<Format|'unlinked',number>>>({});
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
  const saved=filtered.filter(x=>x.target),unlinkedRows=filtered.filter(x=>!x.target),savedCount=saved.length;
  const uniqueStudents=new Set(saved.flatMap(x=>x.members.filter(m=>m.approved).map(m=>m.membershipId))).size;
  const activeCount=cards.filter(x=>x.target&&!x.archived).length;
  const todayCount=cards.filter(x=>x.target&&!x.archived&&x.nearest&&todayLesson(x.nearest.lessonAt,now)).length;
  const grades=useMemo(()=>new Map(merged.students.map(student=>[student.membershipId,student.grade])),[merged.students]);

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
    <header className="tas-classes-hero" data-tas-surface=""><div><span className="tcl-kicker"><PeopleGlyph format="group"/>Учебные пространства</span><h1>Мои классы</h1><p>Ученики и ближайшие занятия по форматам.</p></div>
      {canCreate?<button className="tas-class-primary" type="button" onClick={()=>setModal({type:'choose'})}>+ Создать класс</button>:null}
    </header>
    <div role="group" aria-label="Раздел классов" className="tas-classes-tabs">
      <button type="button" aria-pressed={!statsOpen&&!filters.archived} aria-label="Активные" onClick={()=>switchTab(false)}>Активные{status==='ready'&&<span className="tcl-count">{activeCount}</span>}</button>
      {statistics?<button type="button" aria-pressed={statsOpen} onClick={()=>{setStatsVisited(true);setStatsOpen(true);setModal(null);}}>Статистика</button>:navigation.stats?<button type="button" onClick={navigation.stats}>Статистика</button>:null}
      <button type="button" aria-pressed={!statsOpen&&filters.archived} onClick={()=>switchTab(true)}>Архив</button>
    </div>
    {notice?<p role="status" className="tcl-notice" data-tas-read-state={noticeReadState(notice)}>{notice}</p>:null}
    {status==='loading'?<p className="tas-classes-state" role="status" data-tas-surface="" data-tas-read-state="loading">Загружаем классы…</p>:null}
    {status==='error'?<div className="tas-classes-state" role="alert" data-tas-surface="" data-tas-read-state="error">Не удалось загрузить классы.
      <button type="button" onClick={()=>onRetry?onRetry():void Promise.resolve().then(onRefresh).catch(()=>{})}>Повторить</button>
    </div>:null}
    {status==='ready'&&statistics&&statsVisited?<ClassStatistics data={merged} options={statistics} includeLegacy={policy.includeLegacy}
      navigation={navigation} query={filters.query} setQuery={query=>setFilter('query',query)} active={statsOpen} now={now}/>:null}
    {status==='ready'&&!statsOpen?<><div ref={floatingFilters.anchor} onKeyDown={floatingFilters.onKeyDown} className="tas-classes-filter tas-filter-anchor" data-expanded={advancedFilters}>
      <div className="tcl-filter-surface" data-tas-surface="" aria-hidden="true"/>
      <label className="tcl-query"><span className="tcl-sr-only">Поиск</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="5.6"/><path d="m15 15 4.5 4.5"/></svg><input type="search" placeholder="Класс или ученик" value={filters.query} onChange={e=>setFilter('query',e.currentTarget.value)}/></label>
      <button ref={floatingFilters.toggle} type="button" className="tas-class-filter-toggle" aria-expanded={advancedFilters} aria-controls={advancedId} onClick={()=>setAdvancedFilters(v=>!v)}>Фильтры{(filters.format!=='all'||filters.program||filters.schedule!=='all'||(!filters.archived&&filters.sort!=='nearest'))?' •':''}</button>
      <div id={advancedId} className="tas-class-advanced tas-filter-float">
      {programs.length<=3&&programs.every(p=>p.length<=12)?<div className="tcl-program-filter" role="group" aria-label="Программа"><button type="button" aria-pressed={!filters.program} onClick={()=>setFilter('program','')}>Все программы</button>{programs.map(program=><button type="button" key={program} aria-pressed={filters.program===program} onClick={()=>setFilter('program',program)}>{program}</button>)}</div>:<label className="tcl-program-filter"><span className="tcl-sr-only">Программа</span><TasSelect value={filters.program} onChange={e=>setFilter('program',e.currentTarget.value)}><option value="">Все программы</option>{programs.map(p=><option key={p} value={p}>{p}</option>)}</TasSelect></label>}
      {!filters.archived?<label className="tcl-schedule-filter"><span className="tcl-sr-only">Занятия</span><TasSelect value={filters.schedule} onChange={e=>setFilter('schedule',e.currentTarget.value as ClassesFilters['schedule'])}><option value="all">Любые занятия</option><option value="today">Сегодня</option><option value="none">Не запланированы</option></TasSelect></label>:null}
      <label className="tcl-format-filter"><span className="tcl-sr-only">Формат</span><TasSelect value={filters.format} onChange={e=>setFilter('format',e.currentTarget.value as ClassesFilters['format'])}><option value="all">Все форматы</option>{CLASS_FORMATS.map(k=><option key={k} value={k}>{FORMAT_LABELS[k]}</option>)}</TasSelect></label>
      <label className="tcl-sort-filter"><span className="tcl-sr-only">Порядок</span><TasSelect value={filters.archived&&filters.sort==='nearest'?'name':filters.sort} onChange={e=>setFilter('sort',e.currentTarget.value as ClassesFilters['sort'])}>{!filters.archived?<option value="nearest">По ближайшему уроку</option>:null}<option value="name">По названию</option></TasSelect></label>
      </div>
      <div className="tcl-status"><p role="status"><strong>{plural(savedCount,'класс','класса','классов')}</strong> · {plural(uniqueStudents,'ученик','ученика','учеников')}{unlinkedRows.length>0?' · '+plural(unlinkedRows.length,'ученик','ученика','учеников')+' без класса':''}{filterActive?' по фильтрам':''}</p>
        {filterActive?<button type="button" onClick={resetFilters}>Сбросить фильтры</button>:!filters.archived&&todayCount>0?<button className="tcl-today" type="button" onClick={()=>setFilter('schedule','today')}>Сегодня: {plural(todayCount,'класс','класса','классов')} <ActionIcon name="open"/></button>:null}</div>
    </div>
    {!filtered.length?<div className="tas-classes-state" data-tas-read-state="empty" data-tas-surface=""><strong>{filterActive?'Классы не найдены':filters.archived?'Архив пуст':'Активных классов пока нет'}</strong>{!filterActive&&!filters.archived&&canCreate?<button type="button" onClick={()=>setModal({type:'choose'})}>Создать первый класс</button>:null}</div>:null}
    {savedCount>0&&<div className="tcl-lanes">{CLASS_FORMATS.filter(format=>filters.format==='all'||filters.format===format).map(format=>{
      const list=saved.filter(x=>x.format===format),limit=visible[format]??pageSize;
      return <section className="tas-classes-lane" data-class-format={format} key={format} aria-label={FORMAT_LABELS[format]}>
        <header className="tcl-head"><span className="tcl-glyph"><PeopleGlyph format={format}/></span><div><h2>{FORMAT_LABELS[format]} <span className="tcl-count">{list.length}</span></h2><p>{formatDescriptions[format]}</p></div></header>
        <div className="tas-classes-grid">{list.slice(0,limit).map(item=><ClassCardView key={item.key} item={item} now={now} grades={grades} open={()=>setModal({type:'detail',key:item.key})}/>)}
        {!list.length&&<p className="tcl-empty">{filterActive?'Нет подходящих классов':'Пока нет классов'}</p>}</div>
        {list.length>limit&&<button type="button" onClick={()=>setVisible(current=>({...current,[format]:limit+pageSize}))}>Показать ещё · {list.length-limit}</button>}
      </section>;
    })}</div>}
    {unlinkedRows.length>0&&<section className="tas-classes-lane tcl-unlinked" aria-label="Ученики без класса"><header className="tcl-head"><span className="tcl-glyph"><PeopleGlyph format="individual"/></span><div><h2>Ученики без класса <span className="tcl-count">{unlinkedRows.length}</span></h2><p>Их история и задания доступны.</p></div></header><div className="tas-classes-grid">{unlinkedRows.slice(0,visible.unlinked??pageSize).map(item=><ClassCardView key={item.key} item={item} now={now} grades={grades} open={()=>setModal({type:'detail',key:item.key})}/>)}</div>{unlinkedRows.length>(visible.unlinked??pageSize)&&<button type="button" onClick={()=>setVisible(current=>({...current,unlinked:(current.unlinked??pageSize)+pageSize}))}>Показать ещё · {unlinkedRows.length-(visible.unlinked??pageSize)}</button>}</section>}</>:null}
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
