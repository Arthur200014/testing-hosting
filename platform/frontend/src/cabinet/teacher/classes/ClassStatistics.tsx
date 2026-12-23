import {DataFill,DataNumber} from '../../shared/data-motion';
import {TasSelect} from '../../shared/TasSelect';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {NativeAssignmentView,TeacherHomeworkAssignmentView,TeacherGroupClassView} from '../../../../../contracts/teacher-read.generated';
// @ts-expect-error Use the existing native statistics model, not a second formula or the HTML renderer.
import {buildClassStats,classStatsViewModel} from '../../../../../teacher-class-stats.mjs';
import type {ClassNavigation,ClassesData,ClassTarget} from './types';
import './class-statistics.css';

type StatsType='all'|'individual'|'group';
type StatsSort='attention'|'name';
type UI={month:string;type:StatsType;sort:StatsSort;query:string;attention:boolean;page:number;selected:string;memberPage:number};
type Meter={value:string;width:number;label:string};
type Pager={page:number;pages:number;text:string};
type Row={id:string;title:string;subtitle:string;attendance:Meter;homework:Meter;active:boolean};
type ClassDetail={id:string;title:string;subtitle:string;attendance:Meter;attendanceNote:string;homework:Meter;homeworkNote:string;lessonNote:string;insight:string;
  members:readonly {id:string;name:string;canOpen:boolean;subtitle:string}[];pager:Pager|null};
type View={monthLabel:string;nextDisabled:boolean;total:number;kpis:readonly {label:string;value:string;detail:string}[];rows:readonly Row[];pager:Pager;detail:ClassDetail|null;caption:string};
type ReadInput=Pick<ClassesData,'students'|'lessons'> & {
  assignments?:readonly TeacherHomeworkAssignmentView[];
  nativeAssignments?:readonly NativeAssignmentView[];
};
type ScopeRow={id:string;title:string;kind:'individual'|'group';persistent:boolean;studentMembershipId?:string;
  student?:{studentName:string};members?:TeacherGroupClassView['members'];target:ClassTarget|null};

export type ClassStatisticsOptions=Readonly<{
  today:string;
  assignments?:ReadInput['assignments'];
  nativeAssignments?:ReadInput['nativeAssignments'];
  readHomework(force:boolean):Promise<void>;
  openLegacy?(membershipId:string):void;
}>;
const monthLabel=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'});
const pageStart={page:1,selected:'',memberPage:1};
const baseFilters={type:'all' as const,sort:'attention' as const,attention:false};
function shiftMonth(value:string,delta:-1|1){
 const [year,month]=value.split('-').map(Number);
 return new Date(Date.UTC(year,month-1+delta,1,12)).toISOString().slice(0,7);
}
// Same active-class and unlinked imported-pupil projection as teacher.html.
// An archived persisted class still suppresses its legacy replacement.
function scopeRows(data:ClassesData,includeLegacy:boolean):ScopeRow[]{
 const roster=new Map(data.students.map(s=>[s.membershipId,s])), saved=new Set(data.classes.map(x=>x.studentMembershipId));
 return [
  ...data.classes.filter(c=>!c.isArchived).map(c=>({
   id:c.id,title:c.title,kind:'individual' as const,persistent:true,studentMembershipId:c.studentMembershipId,
   student:roster.get(c.studentMembershipId)??{studentName:c.studentName},
   target:{key:'individual:'+c.id,id:c.id,kind:'individual' as const,revision:c.revision,title:c.title,archived:false},
  })),
  ...(includeLegacy?data.students.filter(s=>!saved.has(s.membershipId)).map(s=>({
   id:s.membershipId,title:[s.studentName,s.grade,s.targetScore].filter(Boolean).join(' · '),
   kind:'individual' as const,persistent:false,studentMembershipId:s.membershipId,student:s,target:null,
  })):[]),
  ...data.groups.filter(g=>!g.isArchived).map(g=>({
   id:g.id,title:g.title,kind:'group' as const,persistent:true,members:g.members,
   target:{key:'group:'+g.id,id:g.id,kind:'group' as const,revision:g.revision,title:g.title,archived:false},
  })),
 ];
}
function StatMeter({value,label,note,motionKey}:{value:Meter;label:string;note?:string;motionKey:string}){
 const caption=note??value.label;
 return <span className="tas-class-stat-meter" data-stat-metric={label}>
  <span>{label}</span><strong aria-label={value.value==='—'?'Нет данных':undefined}>{value.value}</strong>
  {value.value!=='—'?<span className="tas-class-stat-track" aria-hidden="true"><DataFill amount={value.width} motionKey={motionKey}/></span>:null}
  {caption?<small>{caption}</small>:null}
 </span>;
}
function StatPager({pager,onPage,label}:{pager:Pager;onPage:(next:number)=>void;label:string}){
 if(pager.pages<2)return null;
 return <nav className="tas-class-stat-pager" aria-label={label}>
  <small>{pager.text}</small>
  <div><button type="button" aria-label="Предыдущая страница" onClick={()=>onPage(pager.page-1)} disabled={pager.page<=1}>‹</button>
   <span>{pager.page} / {pager.pages}</span>
   <button type="button" aria-label="Следующая страница" onClick={()=>onPage(pager.page+1)} disabled={pager.page>=pager.pages}>›</button></div>
 </nav>;
}

export function ClassStatistics({data,options,includeLegacy,navigation,query,setQuery,active,now}:{
 data:ClassesData;options:ClassStatisticsOptions;includeLegacy:boolean;navigation:ClassNavigation;
 query:string;setQuery:(value:string)=>void;active:boolean;now:number;
}){
 const [ui,setUI]=useState<Omit<UI,'query'>>(()=>({month:options.today.slice(0,7),...baseFilters,...pageStart}));
 const [loading,setLoading]=useState<'loading'|'ready'|'error'>('loading');
 const [reload,retry]=useState(0);
 const queryField=useRef<HTMLInputElement>(null),detail=useRef<HTMLElement>(null),list=useRef<HTMLElement>(null);
 const focusDetail=useRef(false);
 const {readHomework,assignments,nativeAssignments}=options;
 useEffect(()=>{
  if(!active)return;
  let live=true;
  setLoading('loading');
  void readHomework(reload>0).then(()=>{if(live)setLoading('ready');},()=>{if(live)setLoading('error');});
  return()=>{live=false;};
 },[active,readHomework,reload]);
 const scoped=useMemo(()=>scopeRows(data,includeLegacy),[data,includeLegacy]);
 const filter={...ui,query};
 const viewDate=new Date(now),currentMonth=monthLabel.format(viewDate);
 const input:ReadInput={students:data.students,lessons:data.lessons,
  assignments:loading==='ready'?assignments:undefined,nativeAssignments:loading==='ready'?nativeAssignments:undefined};
 const statsModel=buildClassStats(scoped,input,filter,viewDate);
 const view=classStatsViewModel(statsModel,filter) as View;
 const motionScope='class-statistics:'+ui.month;
 const kpiValues=[statsModel.summary.classes,statsModel.summary.attendance,statsModel.summary.homework,statsModel.summary.attention] as (number|null)[];
 const selected=view.detail, owner=selected?scoped.find(row=>row.id===selected.id):undefined;
 useEffect(()=>{
  if(focusDetail.current){focusDetail.current=false;detail.current?.focus();}
 },[selected?.id,selected?.pager?.page]);
 const change=(patch:Partial<UI>)=>setUI(value=>({...value,...pageStart,...patch}));
 const reset=()=>{setQuery('');change(baseFilters);queryField.current?.focus();};
 const openClass=()=>{
  if(owner?.target)navigation.classDetail?.(owner.target,'summary');
  else if(owner&&!owner.persistent)options.openLegacy?.(owner.id);
 };
 const openPupil=(id:string)=>navigation.student?.(id,owner?.target??null);

 return <section className="tas-class-statistics" aria-label="Статистика классов" hidden={!active}>
  <header className="tas-class-stat-head">
   <div><h2>Как идут занятия</h2><p>Месячная сводка активных классов · МСК</p></div>
   <div className="tas-class-stat-month">
    <button type="button" aria-label="Предыдущий месяц" disabled={ui.month<='1900-01'} onClick={()=>change({month:shiftMonth(ui.month,-1)})}>‹</button>
    <strong aria-live="polite">{view.monthLabel}</strong>
    <button type="button" aria-label="Следующий месяц" disabled={view.nextDisabled||ui.month>=currentMonth} onClick={()=>change({month:shiftMonth(ui.month,1)})}>›</button>
   </div>
  </header>
  <div className="tas-class-stat-summary" data-tas-surface="">
   {view.kpis.map((k,i)=><div key={k.label} data-stat-summary={k.label}><span>{k.label}</span><strong><DataNumber value={kpiValues[i]} motionKey={motionScope+':kpi:'+i} format={n=>String(Math.round(n))+(i===1||i===2?'%':'')}/></strong><small>{k.detail}</small></div>)}
  </div>
  {loading==='loading'?<p className="tas-class-stat-caption" role="status" data-tas-read-state="loading">Загружаем данные ДЗ…</p>:null}
  {loading==='error'||loading==='ready'&&(!assignments||!nativeAssignments)?
   <div className="tas-class-stat-message"><p role="status">Данные ДЗ недоступны. Посещаемость по-прежнему видна.</p><button type="button" onClick={()=>retry(x=>x+1)}>Повторить загрузку ДЗ</button></div>:null}
  <div className="tas-class-stat-tools" data-tas-surface="">
   <label>Поиск класса<input ref={queryField} type="search" value={query} placeholder="Название или ученик" onChange={event=>{setQuery(event.currentTarget.value);change({});}}/></label>
   <label>Тип класса<TasSelect value={ui.type} onChange={event=>change({type:event.currentTarget.value as StatsType})}>
    <option value="all">Все классы</option><option value="individual">Индивидуальные</option><option value="group">Групповые</option>
   </TasSelect></label>
   <label>Сортировка<TasSelect value={ui.sort} onChange={event=>change({sort:event.currentTarget.value as StatsSort})}>
    <option value="attention">Сначала требуют внимания</option><option value="name">По названию</option>
   </TasSelect></label>
   <button type="button" aria-pressed={ui.attention} onClick={()=>change({attention:!ui.attention})}>Только с пропусками или просрочками</button>
  </div>
  <div className="tas-class-stat-results">
   <section ref={list} className="tas-class-stat-list" data-tas-surface="" aria-label="Классы в статистике" tabIndex={-1}>
    <h3>Классы <small>· {view.total}</small></h3>
    {view.rows.map(row=><button type="button" key={row.id} className="tas-class-stat-row" data-stat-class={row.id}
     aria-pressed={row.active} onClick={()=>{if(row.active){detail.current?.focus();return;}focusDetail.current=true;setUI(value=>({...value,selected:row.id,memberPage:1}));}}>
     <span className="tas-class-stat-name"><strong>{row.title}</strong><small>{row.subtitle}</small></span>
     <StatMeter motionKey={motionScope+':row:'+row.id+':attendance'} value={row.attendance} label="Посещение"/><StatMeter motionKey={motionScope+':row:'+row.id+':homework'} value={row.homework} label="ДЗ"/>
    </button>)}
    {!view.rows.length?<div className="tas-class-stat-empty"><p>Классы не найдены.</p>
     {query||ui.type!=='all'||ui.attention?<button type="button" onClick={reset}>Сбросить фильтры</button>:null}
    </div>:null}
    <StatPager pager={view.pager} label="Страницы классов" onPage={page=>change({page})}/>
   </section>
   {selected?<section ref={detail} className="tas-class-stat-detail" data-tas-surface="" tabIndex={-1} aria-label="Статистика выбранного класса">
    <header><span>Выбранный класс</span><h3>{selected.title}</h3><p>{selected.subtitle}</p></header>
    <div className="tas-class-stat-detail-metrics"><StatMeter motionKey={motionScope+':detail:'+selected.id+':attendance'} value={selected.attendance} label="Посещение" note={selected.attendanceNote}/>
     <StatMeter motionKey={motionScope+':detail:'+selected.id+':homework'} value={selected.homework} label="Сдано ДЗ" note={selected.homeworkNote}/></div>
    <p>{selected.lessonNote} · {selected.insight}</p>
    <h4>Ученики</h4>
    {selected.members.length?<ul>{selected.members.map(m=><li key={m.id}>
     {m.canOpen&&navigation.student?<button type="button" onClick={()=>openPupil(m.id)}><strong>{m.name}</strong><small>{m.subtitle}</small></button>:
      <div><strong>{m.name}</strong><small>{m.subtitle}</small></div>}
    </li>)}</ul>:<p>Нет допущенных участников.</p>}
    {selected.pager?<StatPager pager={selected.pager} label="Страницы учеников" onPage={memberPage=>{
     focusDetail.current=true;setUI(value=>({...value,memberPage}));
    }}/>:null}
    <div className="tas-class-stat-detail-actions">
     {owner&&(owner.target?navigation.classDetail:options.openLegacy)?<button type="button" className="tas-class-primary" onClick={openClass}>Открыть класс</button>:null}
     <button type="button" onClick={()=>list.current?.focus()}>К списку классов</button>
    </div>
   </section>:null}
  </div>
  <p className="tas-class-stat-caption">{view.caption}</p>
 </section>;
}
