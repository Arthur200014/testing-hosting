import {DataNumber} from '../../shared/data-motion';
import {TasSelect} from '../../shared/TasSelect';
import {ActionIcon} from "../../action-icon";
import {useEffect,useMemo,useState,useRef} from 'react';
import type {MouseEvent} from 'react';
import {Chart} from './Chart.js';
import {MockTasks} from './MockTasks.js';
import type {MockTasksReader} from './MockTasks.js';
import {HomeworkPanel,Journal,NumberPanel,Pager,ResultSheet} from './Panels.js';
import {classChoices,formatResultDate,homeworkLabels,homeworkRows,isExamProgram,moscowDay,numberMarks,periodStart,resultRows,trendMocks,trendTests} from './model.js';
import type {HomeworkRow,NumberMark,Period,ResultRow,ResultsReadClient,ResultsRoster} from './model.js';
import {useResults} from './useResults.js';
import './results.css';

export type ResultsNavigation=Readonly<{
  pupilResults?(membershipId:string):void;
  pupilReport?(membershipId:string):void;
  mockTasks?(membershipId:string,mockId:string,mockDate:string):void;
  homework?(assignment:Pick<HomeworkRow,'id'|'source'|'membershipId'>):void;
  canOpenHomework?(assignment:Pick<HomeworkRow,'id'|'source'|'membershipId'>):boolean;
  selectionChanged?(membershipId:string):void;
}>;
export type TeacherResultsRouteProps=Readonly<{
  scopeKey:string; data:ResultsRoster; status:'loading'|'ready'|'error'; readClient:ResultsReadClient & Partial<MockTasksReader>;
  policy:Readonly<{workspaceJournal:boolean;practice:boolean}>;
  navigation?:ResultsNavigation;
  initialMembershipId?:string;
  onRetryRoster?:()=>void;
  now?:number;
}>;
type Detail={type:'record';id:string}|{type:'number';number:number};
const periods={all:'За всё время','30':'30 дней','90':'90 дней','180':'180 дней'} satisfies Record<Period,string>;
const defaultNav={};

export function TeacherResultsRoute(props:TeacherResultsRouteProps) {
 // Key restricts old data/rendering to the current authenticated workspace and role.
 return <ResultsPage key={props.scopeKey} {...props}/>;
}
function ResultsPage({data,status,readClient,policy,navigation=defaultNav,initialMembershipId='',onRetryRoster,now=Date.now(),scopeKey}:TeacherResultsRouteProps) {
 const [selected,setSelected]=useState(initialMembershipId),[classId,setClassId]=useState(''),[period,setPeriod]=useState<Period>('all');
 const [monthly,setMonthly]=useState(true),[revision,setRevision]=useState(0),[details,setDetail]=useState<Detail|null>(null);
 const [rosterPage,setRosterPage]=useState(0);
 const root=useRef<HTMLElement>(null);
 useEffect(()=>{setSelected(initialMembershipId);setDetail(null);},[initialMembershipId]);
 const filters=useMemo(()=>classChoices(data),[data]);
 const activeClass=filters.find(x=>x.key===classId);
 const classScope=activeClass?new Set(activeClass.members):null;
 const roster=data.students.filter(x=>classScope===null||classScope.has(x.membershipId))
   .sort((a,b)=>a.studentName.localeCompare(b.studentName,'ru-RU'));
 const member=roster.find(x=>x.membershipId===selected);
 const ready=status==='ready';
 const workspace=ready&&policy.workspaceJournal;
 const from=periodStart(period,now),to=moscowDay(now);
 const {sources,pending,failed}=useResults(readClient,workspace,workspace&&policy.practice,member?.membershipId??'',from,revision);
 const allowed=new Set(member?[member.membershipId]:roster.map(x=>x.membershipId));
 const names=new Map(roster.map(x=>[x.membershipId,x.studentName]));
 const rows=workspace?resultRows(sources,allowed,from,to):[];
 const markList=member?numberMarks(rows,member.programCode,member.programName):[];
 const mock=trendMocks(rows), tests=trendTests(rows,monthly);
 const exam=Boolean(member&&isExamProgram(member.programCode,member.programName));
 const showMock=Boolean(exam||sources.mocks.value?.some(row=>row.membershipId===selected)||sources.sessions.value?.some(row=>row.membershipId===selected));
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
 function jump(event:MouseEvent<HTMLAnchorElement>,id:string) {
   // Local jumps must not create foreign hash entries in the cabinet history.
   event.preventDefault();
   const target=root.current?.querySelector<HTMLElement>('#'+id);
   if(target){
     target.scrollIntoView({block:'start',behavior:'instant'});
     target.focus({preventScroll:true});
   }
 }
 const actualRosterPage=Math.min(rosterPage,Math.max(0,Math.ceil(roster.length/10)-1));
 return <section ref={root} className="tas-results" aria-label="Результаты">
  <header className="tas-results-hero"><div><h1>Результаты</h1><p>Пробники, тесты и история работ</p></div>
    {workspace&&member&&navigation.pupilReport?<button type="button" className="tas-results-primary" onClick={()=>navigation.pupilReport?.(member.membershipId)}>Отчёт ученика ↗</button>:null}
  </header>
  {status==='loading'?<p className="tas-results-empty" role="status" data-tas-read-state="loading">Загружаем список учеников…</p>:null}
  {status==='error'?<div className="tas-results-empty" role="alert" data-tas-read-state="error">Не удалось загрузить список учеников. {onRetryRoster?<button type="button" onClick={onRetryRoster}>Повторить</button>:null}</div>:null}
  {ready&&!workspace?<section className="tas-results-panel" data-tas-surface="" aria-label="Доступные ученики">
    <header className="tas-results-section-heading"><div><h2>Ученики</h2><p>История доступна по ученикам назначенных классов.</p></div></header>
    {roster.length?<div className="tas-results-roster">{roster.slice(actualRosterPage*10,(actualRosterPage+1)*10).map(p=>
      <article key={p.membershipId} className="tas-results-roster-row"><div><h3>{p.studentName}</h3><span>{p.programName}</span></div>
      {navigation.pupilResults?<button type="button" onClick={()=>navigation.pupilResults?.(p.membershipId)}>Открыть результаты ↗</button>:null}</article>)}</div>
    :<p className="tas-results-empty">Нет доступных учеников.</p>}
    <Pager page={actualRosterPage} total={roster.length} size={10} onChange={setRosterPage} label="Страницы списка учеников"/>
  </section>:null}
  {workspace?<><div className="tas-results-filters">
    {filters.length?<label>Класс<TasSelect value={activeClass?.key??''} onChange={e=>{setClassId(e.currentTarget.value);changePupil('');}}>
      <option value="">Все классы</option>{filters.map(x=><option key={x.key} value={x.key}>{x.title}</option>)}
    </TasSelect></label>:null}
    <label className="tas-results-pupil-filter">Ученик<TasSelect value={member?.membershipId??''} onChange={e=>changePupil(e.currentTarget.value)}>
      <option value="">Все ученики</option>{roster.map(x=><option key={x.membershipId} value={x.membershipId}>{x.studentName} · {x.programName}</option>)}
    </TasSelect></label>
    <label>Период<TasSelect value={period} onChange={e=>{setPeriod(e.currentTarget.value as Period);setDetail(null);}}>
      {(['all','30','90','180'] as const).map(x=><option key={x} value={x}>{periods[x]}</option>)}
    </TasSelect></label>
  </div>
  {activeClass?<p className="tas-results-muted">Класс ограничивает список учеников. Для выбранного ученика показаны его результаты по программе.</p>:null}
  {failed.length?<div className="tas-results-warning" role="status"><span>Часть источников пока недоступна.</span>
    <button type="button" className="tas-action-icon" aria-label="Обновить" title="Обновить" onClick={()=>setRevision(n=>n+1)}><ActionIcon name="refresh"/></button></div>:null}
  {member?<div className="tas-results-sections">
    <header className="tas-results-member"><div><p>Индивидуальные результаты</p><h2>{member.studentName}</h2><p>{member.programName} · {periods[period]}</p></div><nav aria-label="Разделы результатов">{showMock?<a href="#results-mock-heading" onClick={e=>jump(e,'results-mock-heading')}>Пробники</a>:null}<a href="#results-tests-heading" onClick={e=>jump(e,'results-tests-heading')}>Тесты</a>{markList.length?<a href="#results-numbers-heading" onClick={e=>jump(e,'results-numbers-heading')}>По номерам</a>:null}<a href="#results-homework-heading" onClick={e=>jump(e,'results-homework-heading')}>ДЗ</a></nav></header>
    {showMock?<section className="tas-results-panel tas-results-mock" data-tas-surface="" data-tas-tone="results" aria-labelledby="results-mock-heading">
      <header className="tas-results-section-heading"><div><h2 id="results-mock-heading" tabIndex={-1}>Пробники</h2><p>Первичные баллы по одной шкале</p></div>
      </header>
      <div className="tas-results-mock-lead"><div className="tas-results-chart-lead" data-chart-loading={inFlight('mocks')||undefined}>
        {mock.latest?<><p className="tas-results-figure"><strong><DataNumber value={mock.latest.value} motionKey={motionScope+':mock-score'}/></strong><span> / {mock.max}</span></p>
          <p>Последний пробник · {formatResultDate(mock.latest.when)}</p>
          {mock.points.length>1&&mock.points[0].value!==mock.latest.value?<p className="tas-results-delta">
            {mock.latest.value>mock.points[0].value?'+':''}{mock.latest.value-mock.points[0].value} б. с {formatResultDate(mock.points[0].when,true)}
          </p>:null}</>:inFlight('mocks')?null:<p className="tas-results-muted">Оценённого пробника нет</p>}
      </div>
      <Chart key={scopePrefix+'-mock'} motionKey={motionScope+':mock-line'} busy={inFlight('mocks')} error={readError('mocks')} points={mock.points} max={mock.max??1} kind="mock" onSelect={p=>setDetail({type:'record',id:p.id})}/>
      </div>
      {mock.omitted?<p className="tas-results-muted">На графике шкала последнего пробника. Работ с другой шкалой в истории: {mock.omitted}.</p>:null}
    </section>:null}
    <section className="tas-results-tests" aria-labelledby="results-tests-heading">
      <header className="tas-results-section-heading"><div><h2 id="results-tests-heading" tabIndex={-1}>Динамика тестов</h2>
      <p>{monthly?'Среднее оценённых работ по месяцам · до шести месяцев с данными':'Оценённые попытки' +(scoredRecords>30?' · последние 30':'')}</p></div>
        <div className="tas-results-test-toggle" role="group" aria-label="Вид графика тестов">
          <button type="button" aria-pressed={monthly} onClick={()=>setMonthly(true)}>По месяцам</button>
          <button type="button" aria-pressed={!monthly} onClick={()=>setMonthly(false)}>Попытки</button>
        </div>
      </header>
      <div className="tas-results-test-surface" data-tas-surface="" data-tas-tone="results">
        <div className="tas-results-test-lead tas-results-chart-lead" data-chart-loading={(inFlight('tests')||inFlight('live'))||undefined}>{tests.length>0?<><p className="tas-results-figure"><strong><DataNumber value={tests[tests.length-1].value} motionKey={motionScope+':test-score:'+monthly}/></strong><span>%</span></p><p>{monthly?'Среднее за последний месяц с данными':'Последняя оценённая попытка'}<small>{monthly?tests[tests.length-1].label:formatResultDate(tests[tests.length-1].when)}</small></p></>:null}</div>
        <Chart key={scopePrefix+'-test-'+monthly} motionKey={motionScope+':test-line:'+monthly} points={tests}
        max={100} kind="test" busy={inFlight('tests')||inFlight('live')} error={testsError} monthly={monthly}
        onSelect={monthly?undefined:p=>setDetail({type:'record',id:p.id})}/></div>
    </section>
    {markList.length?<NumberPanel key={scopePrefix+'-numbers'} motionKey={motionScope+':number'} marks={markList} error={testsError} onOpen={mark=>setDetail({type:'number',number:mark.number})}/>:null}
    <HomeworkPanel key={scopePrefix+'-homework'} motionKey={motionScope+':homework-stack'} rows={tasks} pending={inFlight('native')||inFlight('imported')}
      error={hwError} canOpen={navigation.canOpenHomework} truncated={sources.native.value?.truncated??false} onOpen={navigation.homework?row=>navigation.homework?.({id:row.id,source:row.source,membershipId:row.membershipId}):undefined}/>
  </div>:<p className="tas-results-overview-hint">{roster.length?'Выберите ученика в фильтре выше, чтобы открыть его прогресс, динамику тестов и домашние задания.':'В выбранном классе нет доступных учеников.'}</p>}
  <Journal key={scopePrefix+'-journal'} rows={rows} names={names} busy={pending} partial={readError('tests','live','mocks','sessions','practice')}
    practiceStatus={sources.practice.status} practiceEnabled={sources.practice.value?.enabled??false} practiceTruncated={sources.practice.value?.truncated??false}
    onOpen={row=>setDetail({type:'record',id:row.id})}/>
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
    {selectedMark.score===null?<p>Нет оценённых тестов по этому номеру за выбранный период.</p>:<>
      <p>{selectedMark.label} · лучший результат <strong>{selectedMark.score}%</strong></p><p>Оценённых попыток: {selectedMark.count}</p>
      <ul className="tas-results-evidence">{selectedMark.evidence.slice(0,10).map(row=><li key={row.id}><span>{formatResultDate(row.when)} · {row.title}</span><strong>{row.score}%</strong></li>)}</ul>
      {selectedMark.evidence.length>10?<p className="tas-results-muted">Показано 10 последних попыток. Остальные доступны в истории.</p>:null}
    </>}
  </ResultSheet>:null}
 </section>;
}
