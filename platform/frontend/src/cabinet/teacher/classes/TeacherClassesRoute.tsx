import {noticeReadState} from '../../shared/ReadState';
import {TasSelect} from '../../shared/TasSelect';
import {ActionIcon} from "../../action-icon";
import {useEffect,useMemo,useRef,useState} from 'react';
import type {ClassCard,ClassCommands,ClassesData,ClassesPolicy,ClassNavigation,Format,ReadStatus,SavedClass} from './types.js';
import {buildClasses,CLASS_FORMATS,filterClasses,FORMAT_LABELS,formatLesson,initials,plural,todayLesson} from './model.js';
import type {ClassesFilters} from './model.js';
import {ClassForm} from './ClassForm.js';
import {InviteSheet} from './InviteSheet.js';
import {Sheet} from './Sheet.js';
import './classes.css';

const defaultFilters:ClassesFilters={query:'',program:''};
const pageSize=6;
type Modal = {type:'create';membershipId?:string}|{type:'detail'|'edit'|'archive';key:string}|{type:'invite';key:string;membershipId?:string}|{type:'approve';key:string;membershipId:string}|null;
export type TeacherClassesRouteProps=Readonly<{
  scopeKey:string;data:ClassesData;status:ReadStatus;policy:ClassesPolicy;
  commands?:ClassCommands;navigation?:ClassNavigation;
  onRefresh:()=>void|Promise<void>;
  onRetry?:()=>void;
  now?:number;
}>;
const writtenKey=(x:SavedClass)=>('members' in x?'group:':'individual:')+x.id;
function classDate(item:ClassCard, now:number) {
  const next=item.nearest&&formatLesson(item.nearest.lessonAt);
  return next ? (todayLesson(item.nearest!.lessonAt,now)?'Сегодня':next.day)+' · '+next.time+' МСК' : 'Нет ближайшего занятия';
}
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
      <span className="tcl-time-icon" aria-hidden="true"><ActionIcon name="calendar"/></span><div>{!item.archived&&next&&<span className="tas-class-muted">{(today?'Сегодня':next.day)+' · МСК'}</span>}
      <strong className="tcl-date">{item.archived?'В архиве':next?next.time:'Не запланировано'}</strong></div></div>
      <button type="button" aria-label={'Открыть: '+item.title} onClick={open}>Открыть <ActionIcon name="open"/></button>
    </div>
  </article>;
}

export function TeacherClassesRoute(props:TeacherClassesRouteProps){
  return <ClassesPage key={props.scopeKey} {...props}/>;
}
function ClassesPage({data,status,policy,commands,navigation={},onRefresh,onRetry,now=Date.now()}:TeacherClassesRouteProps) {
  const [filters,setFilters]=useState<ClassesFilters>(defaultFilters);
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
  const cards=useMemo(()=>buildClasses(merged,now,false),[merged,now]);
  const row=modal&&'key' in modal?cards.find(x=>x.key===modal.key)??null:null;
  const filtered=filterClasses(cards,filters);
  const grades=useMemo(()=>new Map(merged.students.map(student=>[student.membershipId,student.grade])),[merged.students]);
  const programs=[...new Set(cards.filter(x=>!x.archived||filters.query.trim()).flatMap(x=>x.programs))].sort((a,b)=>a.localeCompare(b,'ru-RU'));
  const close=()=>setModal(null);
  const canCreate=policy.create&&!!commands;
  const canInvite=policy.invite&&!!commands;
  const canManage=policy.manage&&!!commands;
  const setFilter=<K extends keyof ClassesFilters>(key:K,value:ClassesFilters[K])=>{
    setFilters(current=>({...current,[key]:value}));setVisible({});
  };
  const filterActive=Boolean(filters.query.trim()||filters.program);
  function refreshAfterWrite(keepNotice?:string) {
    const generation=++refreshGeneration.current;
    void Promise.resolve().then(onRefresh).catch(()=>{
      if(alive.current&&generation===refreshGeneration.current)setNotice((keepNotice??'Изменение сохранено.')+' Не удалось обновить список.');
    });
  }
  function save(item:SavedClass, message:string) {
    setWrites(current=>new Map(current).set(writtenKey(item),item));
    setModal(null);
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
  return <section className="tas-classes" aria-label="Мои классы">
    <header className="tas-classes-hero" data-tas-surface=""><div><h1>Мои классы</h1></div>
      {canCreate?<button className="tas-class-primary" type="button" onClick={()=>setModal({type:'create'})}>+ Создать класс</button>:null}
    </header>
    {notice?<p role="status" className="tcl-notice" data-tas-read-state={noticeReadState(notice)}>{notice}</p>:null}
    {status==='loading'?<p className="tas-classes-state" role="status" data-tas-surface="" data-tas-read-state="loading">Загружаем классы…</p>:null}
    {status==='error'?<div className="tas-classes-state" role="alert" data-tas-surface="" data-tas-read-state="error">Не удалось загрузить классы.
      <button type="button" onClick={()=>onRetry?onRetry():void Promise.resolve().then(onRefresh).catch(()=>{})}>Повторить</button>
    </div>:null}
    {status==='ready'?<><div className="tas-classes-filter">
      <label className="tcl-query"><span className="tcl-sr-only">Поиск</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="5.6"/><path d="m15 15 4.5 4.5"/></svg><input type="search" placeholder="Найти класс" value={filters.query} onChange={e=>setFilter('query',e.currentTarget.value)}/></label>
      <label className="tcl-program-filter"><span className="tcl-sr-only">Программа</span><TasSelect value={filters.program} onChange={e=>setFilter('program',e.currentTarget.value)}><option value="">Все программы</option>{programs.map(p=><option key={p} value={p}>{p}</option>)}</TasSelect></label>
    </div>
    <p className="tcl-status" role="status">{plural(filtered.length,'класс','класса','классов')}</p>
    {!filtered.length?<div className="tas-classes-state" data-tas-read-state="empty" data-tas-surface=""><strong>{filterActive?'Классы не найдены':'Классов пока нет'}</strong>{!filterActive&&canCreate?<button type="button" onClick={()=>setModal({type:'create'})}>Создать первый класс</button>:null}</div>:null}
    {filtered.length>0&&<div className="tcl-lanes">{CLASS_FORMATS.map(format=>{
      const list=filtered.filter(x=>x.format===format),limit=visible[format]??pageSize;
      if(!list.length)return null;
      return <section className="tas-classes-lane" data-class-format={format} key={format} aria-label={FORMAT_LABELS[format]}>
        <header className="tcl-head"><span className="tcl-glyph"><PeopleGlyph format={format}/></span><h2>{FORMAT_LABELS[format]}</h2></header>
        <div className="tas-classes-grid">{list.slice(0,limit).map(item=><ClassCardView key={item.key} item={item} now={now} grades={grades} open={()=>setModal({type:'detail',key:item.key})}/>)}</div>
        {list.length>limit&&<button type="button" onClick={()=>setVisible(current=>({...current,[format]:limit+pageSize}))}>Показать ещё · {list.length-limit}</button>}
      </section>;
    })}</div>}</>:null}
    {modal?.type==='create'&&canCreate?<ClassForm key={modal.membershipId??'create'} data={data} initialMembershipId={modal.membershipId}
      commands={commands!} onClose={close} onSaved={item=>save(item,'Класс создан.')}/>:null}
    {modal?.type==='edit'&&row?.target&&canManage?<ClassForm key={row.key} kind={row.target.kind} data={data} existing={row}
      commands={commands!} onClose={()=>setModal({type:'detail',key:row.key})} onSaved={item=>save(item,'Класс обновлён.')}/>:null}
    {modal?.type==='invite'&&row?.target&&canInvite?<InviteSheet key={row.key+':'+(modal.membershipId??'')} item={row} commands={commands!} data={data}
      membershipId={modal.membershipId} onClose={()=>setModal({type:'detail',key:row.key})} onChanged={()=>refreshAfterWrite()}/>:null}
    {modal?.type==='archive'&&row?.target&&canManage?<Sheet title={row.archived?'Восстановить класс?':'Переместить класс в архив?'} busy={archiveBusy} onClose={()=>setModal({type:'detail',key:row.key})}>
      <p>{row.title}</p>{!row.archived?<p>Класс исчезнет из списка. Чтобы восстановить, найдите его по названию.</p>:null}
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
        :!row.archived&&navigation.schedule&&(row.format!=='individual'||!!row.membershipId)?<button type="button" onClick={()=>{close();navigation.schedule?.({classId:row.target?.id,classKind:row.target?.kind,memberIds:row.members.filter(m=>m.approved).map(m=>m.membershipId)});}}>Запланировать</button>:null}
      </div>
      <h3>{row.format==='individual'?'Ученик':'Участники'} {row.capacity!=null?<small>· {row.members.filter(m=>m.approved).length} из {row.capacity} допущены</small>:null}</h3>
      {row.members.length?<ul className="tas-class-roster">{row.members.map(member=><li key={member.membershipId}>
        <div>{navigation.student?<button type="button" onClick={()=>{close();navigation.student?.(member.membershipId,row.target);}}>{member.name} ↗</button>:<strong>{member.name}</strong>}
        {member.programName?<span>{member.programName}</span>:null}</div>
        {row.format!=='individual'?<span>{member.approved?'Допущен':'Ожидает подтверждения'}</span>:null}
        {row.target?.kind==='group'&&!row.archived&&canManage&&!member.approved?<button type="button" aria-label={'Подтвердить: '+member.name} onClick={()=>{setArchiveError('');setModal({type:'approve',key:row.key,membershipId:member.membershipId});}}>Подтвердить</button>:null}
        {row.target?.kind==='group'&&!row.archived&&canInvite?<button type="button" aria-label={'Пригласить: '+member.name} onClick={()=>setModal({type:'invite',key:row.key,membershipId:member.membershipId})}>Пригласить</button>:null}
      </li>)}</ul>:<p>{row.format==='individual'?'Ученик появится после регистрации по ссылке.':'В классе пока нет учеников.'}</p>}
      <div className="tas-classes-actions">
        {row.target&&navigation.classDetail?<button type="button" onClick={()=>{close();navigation.classDetail?.(row.target!,'summary');}}>Все разделы класса ↗</button>:null}
        {!row.archived&&row.target&&policy.board&&navigation.board?<button type="button" onClick={()=>{close();navigation.board?.(row.target!);}}>Доска ↗</button>:null}
        {!row.archived&&row.target&&canInvite?<button type="button" onClick={()=>setModal({type:'invite',key:row.key})}>Создать ссылку</button>:null}
        {!row.archived&&row.target&&canManage?<button type="button" className="tas-action-icon" aria-label="Изменить" title="Изменить" onClick={()=>setModal({type:'edit',key:row.key})}><ActionIcon name="edit"/></button>:null}
        {row.target&&canManage?<button type="button" onClick={()=>{setArchiveError('');setModal({type:'archive',key:row.key});}}>{row.archived?'Восстановить':'В архив'}</button>:null}
        {!row.target&&canCreate&&row.membershipId?<button type="button" onClick={()=>setModal({type:'create',membershipId:row.membershipId!})}>Создать класс</button>:null}
      </div>
    </Sheet>:null}
  </section>;
}
