import {localZone} from '../../shared/local-time';
import {BackButton} from '../../shared/BackButton';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {ErrorState,LoadingState} from '../../shared/ReadState';
import {TasSelect} from '../../shared/TasSelect';
import type {TeacherCabinetController} from '../mount-controller';
import {studioError} from './studio-api';
import {StudioBankAssessment} from './StudioBankAssessment';
import {createStudioHistoryApi,type StudioHistoryApi,type StudioHistoryClassKind,type StudioHistoryDetail,type StudioHistoryRow} from './studio-history-api';

type RosterClass={id:string;kind:StudioHistoryClassKind;title:string;names:ReadonlyMap<string,string>};
type Read<T>={status:'loading'}|{status:'error';message:string}|{status:'ready';value:T};
type Page=Awaited<ReturnType<StudioHistoryApi['list']>>;
type Props={host:TeacherCabinetController;studioLessonId?:string};
const size=10;
const key=(row:RosterClass)=>row.kind+':'+row.id;
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:localZone});
const when=(value:string)=>date.format(new Date(value));
const labels={assigned:'Ожидает выполнения',draft:'В работе',submitted:'Сдано'} as const;
const points=(row:StudioHistoryRow)=>row.status==='submitted'?
 (row.maxPoints===0?'Без балльной оценки':`Баллы: ${row.points} из ${row.maxPoints}`):'Результата пока нет';
const pupil=(row:StudioHistoryRow,target:RosterClass)=>target.names.get(row.recipientMembershipId)??'Ученик вне текущего состава класса';
const errorMessage=(error:unknown,fallback:string)=>((error as {status?:number})?.status===404?
 'Класс, назначение или версия больше недоступны.':studioError(error,fallback));

function HistoryDetail({host,api,row,target,onBack}:{host:TeacherCabinetController;api:StudioHistoryApi;row:StudioHistoryRow;target:RosterClass;onBack:()=>void}){
 const [state,setState]=useState<Read<StudioHistoryDetail>>({status:'loading'}),[retry,setRetry]=useState(0);
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus({preventScroll:true});},[]);
 useEffect(()=>{
  const controller=new AbortController();
  setState({status:'loading'});
  void api.detail(row,controller.signal).then(value=>{if(!controller.signal.aborted)setState({status:'ready',value});},
   error=>{if(!controller.signal.aborted)setState({status:'error',message:errorMessage(error,'Не удалось загрузить подробности назначения.')});});
  return()=>controller.abort();
 },[api,row,retry]);
 return <section className="tas-studio-panel" aria-label="Подробности назначения">
  <header className="tas-studio-actions"><h3 tabIndex={-1} ref={heading}>Подробности назначения</h3><BackButton label="К списку назначений" onBack={onBack}/></header>
  {state.status==='loading'&&<LoadingState variant="list" rows={3}>Загружаем результат и сохранённую версию…</LoadingState>}
  {state.status==='error'&&<ErrorState>{state.message} <Button onClick={()=>setRetry(n=>n+1)}>Повторить</Button></ErrorState>}
  {state.status==='ready'&&<>
   <div><h3>{state.value.row.title}</h3><p>{pupil(state.value.row,target)} · Версия {state.value.row.version}</p></div>
   <div className="tas-studio-block">
    <strong>{labels[state.value.row.status]} · {points(state.value.row)}</strong>
    <p>Назначено {when(state.value.row.createdAt)}{state.value.row.submittedAt&&' · Сдано '+when(state.value.row.submittedAt)}</p>
    <p>Показана та версия, которую получил ученик. Редактирование черновика не меняет этот результат.</p>
   </div>
   {state.value.questions.length>0?<><h3>Ответы ученика</h3><ul className="tas-studio-rows">{state.value.questions.map((q,i)=><li key={q.id}>
    <strong>{i+1}. {q.prompt}</strong><p>{q.answer===null?'Ответ не введён':'Ответ: '+String(q.answer).replace('.',',')}</p>
   </li>)}</ul></>:<p>В этом уроке нет числовых вопросов.</p>}
   <StudioBankAssessment host={host} row={state.value.row}/>
  </>}
 </section>;
}

export function StudioHistory(props:Props){
 // The controller can be reused on route changes. Discard cached material and
 // abort pending requests when the authenticated tenant/teacher changes.
 return <History key={props.host.scopeKey()+':'+(props.studioLessonId??'all')} {...props}/>;
}
function History({host,studioLessonId}:Props){
 const api=useMemo(()=>createStudioHistoryApi(host.authorizedRequest),[host]);
 const [classes,setClasses]=useState<Read<RosterClass[]>>({status:'loading'}),[classRetry,setClassRetry]=useState(0);
 const [selectedClass,setSelectedClass]=useState(''),[offset,setOffset]=useState(0),[localPage,setLocalPage]=useState(0),[revision,setRevision]=useState(0);
 const [history,setHistory]=useState<{scope:string;read:Read<Page>}>({scope:'',read:{status:'loading'}});
 const [selected,setSelected]=useState<StudioHistoryRow|null>(null);
 const list=useRef<HTMLUListElement>(null),returnFocus=useRef('');
 useEffect(()=>{
  const controller=new AbortController();
  setClasses({status:'loading'});
  void Promise.resolve().then(()=>{
   const reads=host.typedReads();
   return Promise.all([reads.listClasses(controller.signal),reads.listGroups(controller.signal)]);
  }).then(([individual,group])=>{
   if(controller.signal.aborted)return;
   const classes:RosterClass[]=[
    ...individual.filter(c=>!c.isArchived).map(c=>({id:c.id,title:c.title,kind:'individual' as const,names:new Map(c.studentMembershipId&&c.studentName?[[c.studentMembershipId,c.studentName]]:[])})),
    ...group.filter(c=>!c.isArchived).map(c=>({id:c.id,title:c.title,kind:'group' as const,names:new Map(c.members.filter(m=>m.isApproved).map(m=>[m.membershipId,m.studentName]))})),
   ];
   setClasses({status:'ready',value:classes.sort((a,b)=>a.title.localeCompare(b.title,'ru-RU'))});
   setSelectedClass(current=>classes.some(c=>key(c)===current)?current:'');
  },error=>{if(!controller.signal.aborted)setClasses({status:'error',message:errorMessage(error,'Не удалось загрузить доступные классы.')});});
  return()=>controller.abort();
 },[host,classRetry]);
 const target=classes.status==='ready'?classes.value.find(c=>key(c)===selectedClass):undefined;
 const classId=target?.id??'',classKind=target?.kind??'individual';
 const scope=selectedClass+':'+offset+':'+revision;
 useEffect(()=>{
  if(!classId)return;
  const controller=new AbortController();
  setHistory({scope,read:{status:'loading'}});
  void api.list(classKind,classId,offset,studioLessonId,controller.signal).then(value=>{
   if(!controller.signal.aborted)setHistory({scope,read:{status:'ready',value}});
  },error=>{
   if(!controller.signal.aborted)setHistory({scope,read:{status:'error',message:errorMessage(error,'Не удалось загрузить назначения.') }});
  });
  return()=>controller.abort();
 },[api,classId,classKind,offset,studioLessonId,scope]);
 useEffect(()=>{
  if(!selected&&returnFocus.current&&list.current){
   [...list.current.querySelectorAll<HTMLButtonElement>('[data-studio-history-row]')].find(x=>x.dataset.studioHistoryRow===returnFocus.current)?.focus();
   returnFocus.current='';
  }
 },[selected,history]);
 const read=history.scope===scope?history.read:{status:'loading' as const};
 const changeClass=(value:string)=>{setSelectedClass(value);setOffset(0);setLocalPage(0);setSelected(null);returnFocus.current='';};
 if(classes.status==='loading')return <LoadingState variant="list" rows={3}>Загружаем классы…</LoadingState>;
 if(classes.status==='error')return <ErrorState>{classes.message} <Button onClick={()=>{changeClass('');setClassRetry(n=>n+1);}}>Повторить</Button></ErrorState>;
 if(!classes.value.length)return <p>Нет доступных классов.</p>;
 const openDetail=(row:StudioHistoryRow)=>{returnFocus.current=row.id;setSelected(row);};
 if(selected&&target)return <HistoryDetail key={selected.id} host={host} api={api} row={selected} target={target} onBack={()=>setSelected(null)}/>;
 const current=read.status==='ready'?Math.min(localPage,Math.max(0,Math.ceil(read.value.items.length/size)-1)):0;
 const visible=read.status==='ready'?read.value.items.slice(current*size,(current+1)*size):[];
 const canNext=read.status==='ready'&&((current+1)*size<read.value.items.length||read.value.nextOffset!==null);
 return <section className="tas-studio-panel" aria-label="Назначения и результаты Studio" data-studio-history>
  <p>{studioLessonId&&'Включены предыдущие версии урока. '}Результаты не меняют оценки в основном журнале.</p>
  <div className="tas-studio-actions">
   <label><TasSelect aria-label="Класс в истории" value={selectedClass} onChange={e=>changeClass(e.currentTarget.value)}>
    <option value="">Выберите класс</option>{classes.value.map(c=><option key={key(c)} value={key(c)}>{c.title} · {c.kind==='group'?'Групповой':'Индивидуальный'}</option>)}
   </TasSelect></label>
   {target&&<Button disabled={read.status==='loading'} onClick={()=>setRevision(n=>n+1)}>Обновить результаты</Button>}
  </div>
  {target&&read.status==='loading'&&<LoadingState variant="list" rows={3}>Загружаем назначения…</LoadingState>}
  {target&&read.status==='error'&&<ErrorState>{read.message} <Button onClick={()=>setRevision(n=>n+1)}>Повторить</Button></ErrorState>}
  {target&&read.status==='ready'&&<>
   {visible.length>0?<ul className="tas-studio-rows" ref={list}>{visible.map(row=><li key={row.id} className="tas-studio-actions">
    <div><strong>{row.title}</strong><p>{pupil(row,target)} · Версия {row.version}</p><p>Назначено {when(row.createdAt)}</p></div>
    <div><strong data-studio-state={row.status}>{labels[row.status]}</strong>{row.status==='submitted'&&<p>{points(row)}</p>}</div>
    <IconButton icon="open" data-studio-history-row={row.id} label={'Подробности: '+row.title+' · '+pupil(row,target)+' · Версия '+row.version} onClick={()=>openDetail(row)}/>
   </li>)}</ul>:<p>В выбранном классе пока нет {studioLessonId?'назначений этого урока':'назначенных уроков Studio'}.</p>}
   {(offset>0||read.value.nextOffset!==null||read.value.items.length>size)&&<nav className="tas-studio-actions" aria-label="Страницы назначений">
    <Button disabled={offset===0&&current===0} onClick={()=>{if(current>0)setLocalPage(current-1);else{setOffset(Math.max(0,offset-30));setLocalPage(2);}}}>Предыдущая</Button>
    <span>{visible.length?offset+current*size+1+'–'+(offset+current*size+visible.length):'Нет записей на странице'}</span>
    <Button disabled={!canNext} onClick={()=>{if((current+1)*size<read.value.items.length)setLocalPage(current+1);else if(read.value.nextOffset!==null){setOffset(read.value.nextOffset);setLocalPage(0);}}}>Следующая</Button>
   </nav>}
  </>}
 </section>;
}
