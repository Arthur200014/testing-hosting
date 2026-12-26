import {noticeReadState} from '../../shared/ReadState';
import {TasSelect} from '../../shared/TasSelect';
import {ActionIcon} from "../../action-icon";
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type MutableRefObject} from 'react';
import {ChapterTitle} from '../../shared/ChapterTitle';
import type {ClassCard,ClassCommands,ClassesData,ClassesPolicy,ClassNavigation,Format,ReadStatus,SavedClass} from './types.js';
import {buildClasses,CLASS_FORMATS,filterClasses,FORMAT_LABELS,formatLesson,initials,plural,todayLesson} from './model.js';
import type {ClassesFilters} from './model.js';
import {ClassForm} from './ClassForm.js';
import './classes.css';

const defaultFilters:ClassesFilters={query:'',program:''};
const pageSize=6;
export type ClassCatalogPosition={filters:ClassesFilters;visible:Partial<Record<Format,number>>;focusKey?:string};
export type TeacherClassesRouteProps=Readonly<{
  scopeKey:string;data:ClassesData;status:ReadStatus;policy:ClassesPolicy;
  commands?:ClassCommands;navigation?:ClassNavigation;
  onRefresh:()=>void|Promise<void>;
  onRetry?:()=>void;
  now?:number;position?:MutableRefObject<ClassCatalogPosition|null>;choice?:{keys:readonly string[];onClear:()=>void};
}>;
const writtenKey=(x:SavedClass)=>('members' in x?'group:':'individual:')+x.id;
const memberColors=['mint','lavender','sky','peach'] as const;
function PeopleGlyph({format}:{format:Format}){
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx={format==='individual'?12:9} cy="8" r="3"/><path d={format==='individual'?'M5 20v-1a7 5 0 0 1 14 0v1':'M2 19v-1a7 5 0 0 1 14 0v1'}/>{format!=='individual'&&<path d="M16 5.2a3 3 0 0 1 0 5.6m3 2.4a4.2 4.2 0 0 1 3 4v1"/>}{format==='group'&&<path d="M20 5.7a2.1 2.1 0 0 1 .8 3.6"/>}</svg>;
}
function ClassCardView({item,now,grades,open}:{item:ClassCard;now:number;grades:ReadonlyMap<string,string|null>;open?:()=>void}){
  const approved=item.members.filter(m=>m.approved),today=!!item.nearest&&todayLesson(item.nearest.lessonAt,now);
  const next=item.nearest&&formatLesson(item.nearest.lessonAt),gradeValues=approved.map(member=>grades.get(member.membershipId)?.trim()||'');
  const grade=gradeValues.length&&gradeValues.every(g=>g&&g===gradeValues[0])?gradeValues[0]:'';
  const displayGrade=/^\d{1,2}$/.test(grade)?grade+' класс':grade;
  const program=item.programs.length===1?item.programs[0]:item.programs.length>1?'Разные программы':'';
  return <article className="tas-class-card" data-class-format={item.format} data-class-state={item.archived?'archived':today?'today':next?'scheduled':'unscheduled'} data-tas-surface="" aria-label={item.title}>
    <div className="tcl-title"><span className="tcl-avatars" aria-hidden="true">{approved.length?approved.slice(0,3).map((member,index)=><span className="tas-class-avatar tcAv" key={member.membershipId} data-cover={index===0?item.coverStyle:memberColors[(index+1)%memberColors.length]}>{initials(member.name)}</span>):<span className="tas-class-avatar tcAv"><PeopleGlyph format={item.format}/></span>}</span>
      <div><h3 title={item.title}>{item.title}</h3>
        <p className="tcl-meta">{program&&<span className="tcl-program" title={item.programs.join(' · ')}>{program}</span>}{displayGrade&&<span>{displayGrade}</span>}{item.format==='individual'&&approved[0]?.name!==item.title&&<span>{approved[0]?.name}</span>}{item.format!=='individual'&&<span>{plural(approved.length,'ученик','ученика','учеников')}</span>}</p>
      </div>
    </div>
    <div className="tcl-bottom"><div className="tcl-timing">
      <span className="tcl-time-icon" aria-hidden="true"><ActionIcon name="calendar"/></span><div>{!item.archived&&next&&<span className="tas-class-muted">{(today?'Сегодня':next.day)}</span>}
      <strong className="tcl-date">{item.archived?'В архиве':next?next.time:'Не запланировано'}</strong></div></div>
      <button type="button" data-class-open={item.key} aria-label={'Открыть: '+item.title} onClick={open} disabled={!open}>Открыть <ActionIcon name="open"/></button>
    </div>
  </article>;
}

export function TeacherClassesRoute(props:TeacherClassesRouteProps){
  return <ClassesPage key={props.scopeKey} {...props}/>;
}
function ClassesPage({data,status,policy,commands,navigation={},onRefresh,onRetry,now=Date.now(),position,choice}:TeacherClassesRouteProps) {
  const [filters,setFilters]=useState<ClassesFilters>(()=>position?.current?.filters??defaultFilters);
  const [visible,setVisible]=useState<Partial<Record<Format,number>>>(()=>position?.current?.visible??{});
  const [creating,setCreating]=useState(false),[notice,setNotice]=useState('');
  const [writes,setWrites]=useState<ReadonlyMap<string,SavedClass>>(()=>new Map());
  const catalog=useRef<HTMLElement>(null),alive=useRef(false),refreshGeneration=useRef(0);
  useLayoutEffect(()=>{
    const saved=position?.current;
    if(!saved?.focusKey||status!=='ready'||!catalog.current)return;
    const origin=catalog.current.querySelector<HTMLButtonElement>('[data-class-open="'+CSS.escape(saved.focusKey)+'"]');
    (origin??catalog.current.querySelector<HTMLInputElement>('input[type=search]'))?.focus({preventScroll:true});
    delete saved.focusKey;
  },[position,status]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const merged=useMemo<ClassesData>(()=>{
    const classes=new Map(data.classes.map(x=>[x.id,x])),groups=new Map(data.groups.map(x=>[x.id,x]));
    for(const write of writes.values()){
      if('members' in write){if((groups.get(write.id)?.revision??0)<write.revision)groups.set(write.id,write);}
      else if((classes.get(write.id)?.revision??0)<write.revision)classes.set(write.id,write);
    }
    return {...data,classes:[...classes.values()],groups:[...groups.values()]};
  },[data,writes]);
  const cards=useMemo(()=>buildClasses(merged,now,false).filter(x=>!choice?.keys.length||choice.keys.includes(x.key)),[merged,now,choice]);
  const filtered=filterClasses(cards,filters);
  const grades=useMemo(()=>new Map(merged.students.map(student=>[student.membershipId,student.grade])),[merged.students]);
  const programs=[...new Set(cards.filter(x=>!x.archived||filters.query.trim()).flatMap(x=>x.programs))].sort((a,b)=>a.localeCompare(b,'ru-RU'));
  const close=()=>setCreating(false);
  const canCreate=policy.create&&!!commands;
  const storePosition=(filtersValue:ClassesFilters,visibleValue:Partial<Record<Format,number>>,focusKey?:string)=>{
    if(position)position.current={filters:filtersValue,visible:visibleValue,focusKey};
  };
  const setFilter=<K extends keyof ClassesFilters>(key:K,value:ClassesFilters[K])=>{
    const next={...filters,[key]:value};
    storePosition(next,{});setFilters(next);setVisible({});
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
    setCreating(false);
    setNotice(message);
    refreshAfterWrite(message);
  }
  return <section ref={catalog} className="tas-classes tcC" aria-label="Мои классы">
    <header className="tas-classes-hero" data-tas-surface=""><ChapterTitle icon="classes" tone="lesson">Мои классы</ChapterTitle>
      {canCreate?<button className="tas-class-primary tcB" type="button" onClick={()=>setCreating(true)}>+ Создать класс</button>:null}
    </header>
    {choice&&<p role="status" className="tcl-notice">{choice.keys.length?'У занятия несколько возможных классов. Выберите нужный.':'Занятие не связано с сохранённым классом. Выберите класс из списка.'} {choice.keys.length>0&&<button type="button" onClick={choice.onClear}>Все классы</button>}</p>}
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
    {!filtered.length?<div className="tas-classes-state" data-tas-read-state="empty" data-tas-surface=""><strong>{filterActive?'Классы не найдены':'Классов пока нет'}</strong>{!filterActive&&canCreate?<button type="button" onClick={()=>setCreating(true)}>Создать первый класс</button>:null}</div>:null}
    {filtered.length>0&&<div className="tcl-lanes">{CLASS_FORMATS.map(format=>{
      const list=filtered.filter(x=>x.format===format),limit=visible[format]??pageSize;
      if(!list.length)return null;
      return <section className="tas-classes-lane" data-class-format={format} key={format} aria-label={FORMAT_LABELS[format]}>
        <header className="tcl-head"><span className="tcl-glyph"><PeopleGlyph format={format}/></span><h2>{FORMAT_LABELS[format]}</h2></header>
        <div className="tas-classes-grid">{list.slice(0,limit).map(item=><ClassCardView key={item.key} item={item} now={now} grades={grades} open={item.target&&navigation.classDetail?()=>{
          storePosition(filters,visible,item.key);navigation.classDetail?.(item.target!,'summary');
        }:undefined}/>)}</div>
        {list.length>limit&&<button type="button" onClick={()=>{const next={...visible,[format]:limit+pageSize};storePosition(filters,next);setVisible(next);}}>Показать ещё · {list.length-limit}</button>}
      </section>;
    })}</div>}</>:null}
    {creating&&canCreate?<ClassForm data={data} commands={commands!} onClose={close} onSaved={item=>save(item,'Класс создан.')}/>:null}
  </section>;
}
