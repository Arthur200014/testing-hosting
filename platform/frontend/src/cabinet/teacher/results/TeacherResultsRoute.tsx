import {LoadingState} from '../../shared/ReadState';
import {ChapterTitle} from '../../shared/ChapterTitle';
import {DataNumber} from '../../shared/data-motion';
import {TasSelect} from '../../shared/TasSelect';
import {ActionIcon} from "../../action-icon";
import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {RouteTabs} from '../../shared/RouteTabs';
import {Icon} from '../../shared/Icon';
import {Chart} from './Chart.js';
import {MockTasks} from './MockTasks.js';
import type {MockTasksReader} from './MockTasks.js';
import {HomeworkPanel,Journal,NumberPanel,Pager,ResultSheet} from './Panels.js';
import {classChoices,formatResultDate,homeworkRows,isExamProgram,moscowDay,numberMarks,periodStart,resultRows,trendMocks,trendTests} from './model.js';
import type {HomeworkRow,Period,ResultsReadClient,ResultsRoster} from './model.js';
import {useResults} from './useResults.js';
import './results.css';

export type ResultsNavigation=Readonly<{
  pupilResults?(membershipId:string):void;
  pupilReport?(membershipId:string):void;
  mockTasks?(membershipId:string,mockId:string,mockDate:string):void;
  homework?(assignment:Pick<HomeworkRow,'id'|'source'|'membershipId'|'structured'>):void;
  canOpenHomework?(assignment:Pick<HomeworkRow,'id'|'source'|'membershipId'|'structured'>):boolean;
  selectionChanged?(membershipId:string):void;
}>;
export type TeacherResultsRouteProps=Readonly<{
  scopeKey:string; data:ResultsRoster; status:'loading'|'ready'|'error'; readClient:ResultsReadClient & Partial<MockTasksReader>;
  policy:Readonly<{workspaceJournal:boolean;practice:boolean}>;
  navigation?:ResultsNavigation;
  initialMembershipId?:string;
  initialClassKey?:string;
  contextLabel?:string;
  onRetryRoster?:()=>void;
  now?:number;
}>;
type Detail={type:'record';id:string}|{type:'number';number:number};
const periods={all:'За всё время','30':'30 дней','90':'90 дней','180':'180 дней'} satisfies Record<Period,string>;
const defaultNav={};
type WorkspaceTab='progress'|'homework'|'numbers';
type ChartTab='mock'|'test';
// Keep inactive content mounted (filter state, scroll and chart evidence); only
// the visible tab takes focus. Use one DOM contract across both levels.
function Pane({tab,active,series=false,className,children}:{tab:WorkspaceTab|ChartTab;active:WorkspaceTab|ChartTab;series?:boolean;className?:string;children:ReactNode}){
 const prefix=series?'results-series':'results-workspace', Tag=series?'section':'div',selected=tab===active;
 return <Tag id={prefix+'-panel-'+tab} role="tabpanel" aria-labelledby={prefix+'-tab-'+tab} hidden={!selected} tabIndex={selected?0:undefined} className={className}>{children}</Tag>;
}

export function TeacherResultsRoute(props:TeacherResultsRouteProps) {
 // Key restricts old data/rendering to the current authenticated workspace and role.
 return <ResultsPage key={props.scopeKey} {...props}/>;
}
function ResultsPage({data,status,readClient,policy,navigation=defaultNav,initialMembershipId='',initialClassKey='',contextLabel,onRetryRoster,now=Date.now(),scopeKey}:TeacherResultsRouteProps) {
 const [selected,setSelected]=useState(initialMembershipId),[classId,setClassId]=useState(initialClassKey),[period,setPeriod]=useState<Period>('all');
 const [monthly,setMonthly]=useState(true),[revision,setRevision]=useState(0),[details,setDetail]=useState<Detail|null>(null);
 const [rosterPage,setRosterPage]=useState(0);
 const [view,setView]=useState<WorkspaceTab>('progress'),[chart,setChart]=useState<ChartTab>('mock'),[filtersOpen,setFiltersOpen]=useState(!initialMembershipId&&!initialClassKey);
 useEffect(()=>{setSelected(initialMembershipId);setClassId(initialClassKey);setFiltersOpen(!initialMembershipId&&!initialClassKey);setDetail(null);},[initialMembershipId,initialClassKey]);
 const filters=useMemo(()=>classChoices(data),[data]);
 const activeClass=filters.find(x=>x.key===classId);
 const classScope=activeClass?new Set(activeClass.members):null;
 const roster=data.students.filter(x=>(!classId||activeClass!==undefined)&&(classScope===null||classScope.has(x.membershipId)))
   .sort((a,b)=>a.studentName.localeCompare(b.studentName,'ru-RU'));
 const member=roster.find(x=>x.membershipId===selected);
 const ready=status==='ready';
 const invalid=ready&&(!!classId&&!activeClass||!!selected&&!member);
 const workspace=ready&&!invalid&&policy.workspaceJournal;
 const from=periodStart(period,now),to=moscowDay(now);
 const {sources,pending,failed}=useResults(readClient,workspace,workspace&&policy.practice,member?.membershipId??'',from,revision);
 const allowed=new Set(member?[member.membershipId]:roster.map(x=>x.membershipId));
 const names=new Map(roster.map(x=>[x.membershipId,x.studentName]));
 const rows=workspace?resultRows(sources,allowed,from,to):[];
 const markList=member?numberMarks(rows,member.programCode,member.programName):[];
 const mock=trendMocks(rows), tests=trendTests(rows,monthly);
 const exam=Boolean(member&&isExamProgram(member.programCode,member.programName));
 const showMock=Boolean(exam||sources.mocks.value?.some(row=>row.membershipId===selected)||sources.sessions.value?.some(row=>row.membershipId===selected));
 const activeView=view==='numbers'&&!markList.length?'progress':view;
 const activeChart=showMock?chart:'test';
 const workspaceTabs=[{id:'progress' as const,label:'Прогресс',icon:<Icon name="navReport"/>},{id:'homework' as const,label:'ДЗ',icon:<Icon name="task"/>},...(markList.length?[{id:'numbers' as const,label:'По номерам',icon:<Icon name="grid"/>}]:[])];
 const seriesTabs=[...(showMock?[{id:'mock' as const,label:'Пробники'}]:[]),{id:'test' as const,label:'Тесты'}];
 const tasks=member?homeworkRows(sources,member,from,to,now):[];
 const chosenRow=details?.type==='record'?rows.find(x=>x.id===details.id):null;
 const selectedMark=details?.type==='number'?markList.find(x=>x.number===details.number):null;
 const inFlight=(source:typeof failed[number])=>pending&&['idle','loading'].includes(sources[source].status);
 const readError=(...names:typeof failed)=>names.some(key=>failed.includes(key));
 const testsError=readError('tests','live'),hwError=readError('native','imported');
 const scoredRecords=rows.filter(x=>x.kind==='test'&&x.score!==null).length;
 const scopePrefix=(member?.membershipId??classId)+':'+period;
 const motionScope='teacher-results:'+scopeKey+':'+scopePrefix;
 function changePupil(id:string) {
   setSelected(id);setDetail(null);navigation.selectionChanged?.(id);
 }
 const journal=<Journal key={scopePrefix+'-journal'} rows={rows} names={names} showMember={!member} busy={pending} partial={readError('tests','live','mocks','sessions','practice')}
    practiceStatus={sources.practice.status} practiceEnabled={sources.practice.value?.enabled??false} practiceTruncated={sources.practice.value?.truncated??false}
    onOpen={row=>setDetail({type:'record',id:row.id})}/>;
 const actualRosterPage=Math.min(rosterPage,Math.max(0,Math.ceil(roster.length/10)-1));
 return <section className="tas-results" aria-label="Результаты">
  <header className="tr-hero"><div><ChapterTitle icon="results" tone="results">Результаты</ChapterTitle></div>
    {workspace&&member&&navigation.pupilReport?<button type="button" className="tr-primary" onClick={()=>navigation.pupilReport?.(member.membershipId)}>Отчёт ученика ↗</button>:null}
  </header>
  {status==='loading'?<LoadingState variant="list">Загружаем список учеников…</LoadingState>:null}
  {status==='error'?<div className="tr-empty" role="alert" data-tas-read-state="error">Не удалось загрузить список учеников. {onRetryRoster?<button type="button" onClick={onRetryRoster}>Повторить</button>:null}</div>:null}
  {invalid?<p role="alert">Выбранный класс или ученик больше недоступен. <button type="button" onClick={()=>{setClassId('');changePupil('');setFiltersOpen(true)}}>Сбросить контекст</button></p>:null}
  {ready&&!workspace&&!invalid?<section className="tas-results-panel" data-tas-surface="" aria-label="Доступные ученики">
    <header className="tr-head"><div><h2>Ученики</h2><p>История доступна по ученикам назначенных классов.</p></div></header>
    {roster.length?<div className="tas-results-roster">{roster.slice(actualRosterPage*10,(actualRosterPage+1)*10).map(p=>
      <article key={p.membershipId} className="tr-roster"><div><h3>{p.studentName}</h3><span>{p.programName}</span></div>
      {navigation.pupilResults?<button type="button" onClick={()=>navigation.pupilResults?.(p.membershipId)}>Открыть результаты ↗</button>:null}</article>)}</div>
    :<p className="tr-empty">Нет доступных учеников.</p>}
    <Pager page={actualRosterPage} total={roster.length} size={10} onChange={setRosterPage} label="Страницы списка учеников"/>
  </section>:null}
  {workspace?<><div className="tr-filters" data-context={!!initialMembershipId||!!initialClassKey} data-collapsible={!!member||!!activeClass} data-expanded={filtersOpen}>
    {member||activeClass?<button className="tr-filter-btn" type="button" aria-label="Фильтры результатов" aria-expanded={filtersOpen} aria-controls="results-filters" onClick={()=>setFiltersOpen(v=>!v)}><span>{contextLabel|| (initialMembershipId||initialClassKey?"Контекст":"Фильтры")} <small>{[activeClass?.title,member?.studentName,periods[period]].filter(Boolean).join(' · ')}</small></span><ActionIcon name={filtersOpen?'close':'settings'}/></button>:null}
    <div id="results-filters" className="tas-results-filters">
    {filters.length?<label><TasSelect aria-label="Класс" value={activeClass?.key??''} onChange={e=>{setClassId(e.currentTarget.value);changePupil('');}}>
      <option value="">Все классы</option>{filters.map(x=><option key={x.key} value={x.key}>{x.title}</option>)}
    </TasSelect></label>:null}
    <label className="tr-pupil-filter"><TasSelect aria-label="Ученик" value={member?.membershipId??''} onChange={e=>changePupil(e.currentTarget.value)}>
      <option value="">Все ученики</option>{roster.map(x=><option key={x.membershipId} value={x.membershipId}>{x.studentName} · {x.programName}</option>)}
    </TasSelect></label>
    <label><TasSelect aria-label="Период" value={period} onChange={e=>{setPeriod(e.currentTarget.value as Period);setDetail(null);}}>
      {(['all','30','90','180'] as const).map(x=><option key={x} value={x}>{periods[x]}</option>)}
    </TasSelect></label>
  </div></div>
  {failed.length?<div className="tr-warning" role="status"><span>Часть источников пока недоступна.</span>
    <button type="button" className="tas-action-icon" aria-label="Обновить" title="Обновить" onClick={()=>setRevision(n=>n+1)}><ActionIcon name="refresh"/></button></div>:null}
  {member?<div className="tr-sections">
    <header className="tr-member"><h2>{member.studentName}</h2></header>
    <RouteTabs prefix="results-workspace" tabs={workspaceTabs} active={activeView} select={setView} label="Разделы результатов" className="tr-workspaces"/>
    <Pane tab="progress" active={activeView}>
    <section className="tas-results-panel tr-progress" data-tas-surface="" data-tas-tone="results" aria-labelledby="results-progress-heading">
      <header className="tr-head"><div><h2 id="results-progress-heading">Прогресс занятий</h2></div>
        <RouteTabs prefix="results-series" tabs={seriesTabs} active={activeChart} select={setChart} label="Что сравнить" className="tr-series-tabs"/>
      </header>
    {showMock?<Pane series tab="mock" active={activeChart} className="tas-results-mock">
      <header className="tr-head"><div><h3 id="results-mock-heading" tabIndex={-1}>Первичные баллы</h3></div>
      </header>
      <div className="tr-mock-lead"><div className="tr-lead" data-chart-loading={inFlight('mocks')||undefined}>
        {mock.latest?<><p className="tr-figure"><strong><DataNumber value={mock.latest.value} motionKey={motionScope+':mock-score'}/></strong><span> / {mock.max}</span></p>
          <p>Последний пробник · {formatResultDate(mock.latest.when)}</p>
          {mock.points.length>1&&mock.points[0].value!==mock.latest.value?<p className="tr-delta">
            {mock.latest.value>mock.points[0].value?'+':''}{mock.latest.value-mock.points[0].value} б. с {formatResultDate(mock.points[0].when,true)}
          </p>:null}</>:null}
      </div>
      <Chart key={scopePrefix+'-mock'} motionKey={motionScope+':mock-line'} busy={inFlight('mocks')} error={readError('mocks')} points={mock.points} max={mock.max??1} kind="mock" onSelect={p=>setDetail({type:'record',id:p.id})}/>
      </div>
      {mock.omitted?<p className="tr-muted">На графике шкала последнего пробника. Работ с другой шкалой в истории: {mock.omitted}.</p>:null}
    </Pane>:null}
    <Pane series tab="test" active={activeChart} className="tr-tests">
      <header className="tr-head"><div><h3 id="results-tests-heading" tabIndex={-1}>Динамика тестов</h3>
      {monthly?<p>Среднее по месяцам · до 6 месяцев с данными</p>:scoredRecords>30?<p>Последние 30 попыток</p>:null}</div>
        <div className="tr-test-toggle" role="group" aria-label="Вид графика тестов">
          <button type="button" aria-pressed={monthly} onClick={()=>setMonthly(true)}>По месяцам</button>
          <button type="button" aria-pressed={!monthly} onClick={()=>setMonthly(false)}>Попытки</button>
        </div>
      </header>
      <div className="tas-results-test-surface">
        <div className="tas-results-test-lead tr-lead" data-chart-loading={(inFlight('tests')||inFlight('live'))||undefined}>{tests.length>0?<><p className="tr-figure"><strong><DataNumber value={tests[tests.length-1].value} motionKey={motionScope+':test-score:'+monthly}/></strong><span>%</span></p><p>{monthly?'Среднее за месяц':'Последняя попытка'}<small>{monthly?tests[tests.length-1].label:formatResultDate(tests[tests.length-1].when)}</small></p></>:null}</div>
        <Chart key={scopePrefix+'-test-'+monthly} motionKey={motionScope+':test-line:'+monthly} points={tests}
        max={100} kind="test" busy={inFlight('tests')||inFlight('live')} error={testsError} monthly={monthly}
        onSelect={monthly?undefined:p=>setDetail({type:'record',id:p.id})}/></div>
    </Pane>
    </section>
  {journal}
    </Pane>
    {markList.length?<Pane tab="numbers" active={activeView}>
      <NumberPanel key={scopePrefix+'-numbers'} motionKey={motionScope+':number'} marks={markList} error={testsError} onOpen={mark=>setDetail({type:'number',number:mark.number})}/>
    </Pane>:null}
    <Pane tab="homework" active={activeView}>
      <HomeworkPanel key={scopePrefix+'-homework'} motionKey={motionScope+':homework-stack'} rows={tasks} pending={inFlight('native')||inFlight('imported')}
      error={hwError} canOpen={navigation.canOpenHomework} truncated={sources.native.value?.truncated??false} onOpen={navigation.homework?row=>navigation.homework?.({id:row.id,source:row.source,membershipId:row.membershipId,structured:row.structured}):undefined}/>
    </Pane>
  </div>:<><p className="tr-hint">{roster.length?'Выберите ученика, чтобы открыть его прогресс и домашние задания.':'В выбранном классе нет доступных учеников.'}</p>
  {journal}
  </>}
  </>:null}
  {workspace&&chosenRow?<ResultSheet title={chosenRow.title} onClose={()=>setDetail(null)}>
    <p>{chosenRow.source} · {formatResultDate(chosenRow.when)}</p>
    <dl><dt>Ученик</dt><dd>{names.get(chosenRow.membershipId)}</dd><dt>Результат</dt><dd>{chosenRow.score===null?'Без оценки':chosenRow.score+'%'}</dd>
      {chosenRow.detail?<><dt>Подробности</dt><dd>{chosenRow.detail}</dd></>:null}
    </dl>
    {chosenRow.kind==='mock'&&chosenRow.mockId&&navigation.mockTasks?<button type="button" onClick={()=>{setDetail(null);navigation.mockTasks?.(chosenRow.membershipId,chosenRow.mockId!,chosenRow.when);}}>Задания пробника ↗</button>
     :chosenRow.kind==='mock'&&readClient.getPupilHistoryMockTasks?
      <MockTasks key={chosenRow.id} reader={readClient as MockTasksReader} row={chosenRow} programId={roster.find(x=>x.membershipId===chosenRow.membershipId)?.programId??''}/>:null}
  </ResultSheet>:null}
  {workspace&&selectedMark?<ResultSheet title={'Задание № '+selectedMark.number} onClose={()=>setDetail(null)}>
    {selectedMark.score===null?<p>{selectedMark.evidence.length?'Есть попытки без оценки.':'Нет оценённых тестов по этому номеру за выбранный период.'}</p>:<p>{selectedMark.label} · лучший результат <strong>{selectedMark.score}%</strong> · оценённых попыток: {selectedMark.count}</p>}
      {selectedMark.evidence.length?<ul className="tr-evidence">{selectedMark.evidence.slice(0,10).map(row=><li key={row.id}><span>{formatResultDate(row.when)} · {row.title}</span><strong>{row.score===null?'Без оценки':row.score+'%'}</strong></li>)}</ul>:null}
      {selectedMark.evidence.length>10?<p className="tr-muted">Показано 10 последних попыток. Остальные доступны в истории.</p>:null}
  </ResultSheet>:null}
 </section>;
}
