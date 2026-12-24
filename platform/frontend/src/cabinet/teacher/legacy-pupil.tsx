import {TasSelect} from '../shared/TasSelect';
import {useEffect,useRef,useState} from 'react';
import type {NativeAssignmentView,NativeTaskView,TeacherClassView,TeacherLessonView,TeacherStudentView} from '../../../../contracts/teacher-read.generated';
import type {TeacherCabinetController,TeacherSnapshot} from './mount-controller';
import {useLeaveGuard} from './leave-guard';
import {calendarDefaultPlanSeed} from './calendar-data';
import './legacy-pupil.css';
const rows=<T,>(value:unknown):T[]=>Array.isArray(value)?value as T[]:[];
const origin=(id:string)=>({classId:id,classKind:'individual' as const,legacy:true,tab:'summary'});
const date=(v:string)=>Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'medium',timeStyle:'short'}).format(new Date(v)):'Дата не указана';
function pupil(s:TeacherSnapshot,id:string){
 if(!s.scope||s.scope.restricted||!Array.isArray(s.data.students)||!Array.isArray(s.data.classes))return null;
 if(rows<TeacherClassView>(s.data.classes).some(c=>c.studentMembershipId===id))return null;
 return rows<TeacherStudentView>(s.data.students).find(r=>r.membershipId===id)??null;
}
type Command={id:string;kind:'template'|'assign';path:string;body:Record<string,unknown>};
export function LegacyPupil({s,c,id}:{s:TeacherSnapshot;c:TeacherCabinetController;id:string}){
 const selection=pupil(s,id), scope=c.scopeKey();
 const [completed,setCompleted]=useState(false),[active,setActive]=useState<'history'|'homework'>('history');
 const [task,setTask]=useState(''),[deadline,setDeadline]=useState('24'),[title,setTitle]=useState(''),[prompt,setPrompt]=useState('');
 const [creating,setCreating]=useState(false),[busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[load,setLoad]=useState<'idle'|'loading'|'ready'|'error'>('idle');
 const pending=useRef<Command|null>(null),inFlight=useRef(false),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const dirty=!!task||deadline!=='24'||Boolean(title||prompt);
 const guard=()=>!inFlight.current&&!locked&&(!dirty||window.confirm('Отменить несохранённое домашнее задание?'));
 useLeaveGuard(c.registerLeaveGuard,guard);
 const live=()=>{const current=c.getSnapshot(),now=pupil(current,id);if(c.scopeKey()!==scope||!now||current.feature?.kind!=='class'||current.feature.target.classId!==id||!current.feature.target.legacy)throw Error('Карточка ученика больше недоступна.');return now;};
 async function refreshHomework(){setLoad('loading');try{live();await Promise.all(['nativeTasks','nativeAssignments'].map(key=>c.featureRead(key,true)));live();if(mounted.current)setLoad('ready');}catch{if(mounted.current)setLoad('error');}}
 async function change(to:'history'|'homework'){if(to===active||!guard())return;setTask('');setDeadline('24');setTitle('');setPrompt('');setCreating(false);setError('');setActive(to);if(to==='homework')await refreshHomework();}
 async function navigate(action:()=>Promise<unknown>){setError('');try{live();await action();}catch{if(mounted.current)setError('Не удалось открыть выбранное действие.');}}
 async function save(kind:'template'|'assign'){
  if(inFlight.current)return;setError('');setNotice('');inFlight.current=true;setBusy(true);let attempted=false;
  try{
   const before=live();
   // Re-check the actual scoped membership and absence of an individual class, including archived ones.
   await Promise.all(['students','classes'].map(key=>c.featureRead(key,true)));const member=live();if(before.programId!==member.programId)throw Error('Программа ученика изменилась.');
   let command=pending.current;
   if(!command){
    if(kind==='template'){
      const a=title.trim(),b=prompt.trim();if(!a||a.length>200||!b||b.length>10000)throw Error('Укажите название и условие шаблона.');
      command={id:crypto.randomUUID(),kind,path:'homework/native/tasks',body:{programId:member.programId,title:a,prompt:b}};
    }else{
      await c.featureRead('nativeTasks',true);live();const target=rows<NativeTaskView>(c.getSnapshot().data.nativeTasks).find(x=>x.id===task&&x.programId===member.programId);
      if(!target||!['24','48','72'].includes(deadline))throw Error('Выберите шаблон программы ученика и срок.');
      command={id:crypto.randomUUID(),kind,path:'homework/native/assignments',body:{taskId:target.id,membershipIds:[member.membershipId],deadlineHours:Number(deadline)}};
    }
   }
   if(command.kind!==kind)throw Error('Сначала завершите предыдущую операцию.');
   pending.current=command;attempted=true;
   const result=await c.authorizedMutation<{id?:string}>('legacy:'+id+':'+command.id,command.path,()=>command!.body);
   pending.current=null;setLocked(false);setNotice(kind==='assign'?'Домашнее задание назначено.':'Шаблон создан.');
   // A confirmed write is never repeated because the read refresh fails.
   setTask('');setDeadline('24');setTitle('');setPrompt('');setCreating(false);if(kind==='template'&&typeof result?.id==='string')setTask(result.id);
   c.invalidate(kind==='assign'?['nativeAssignments']:['nativeTasks']);await refreshHomework();
  }catch(cause){const retry=Boolean((cause as {retrySameRequest?:boolean})?.retrySameRequest)||(!attempted&&pending.current!==null);setLocked(retry);if(!retry)pending.current=null;setError(retry?'Запись не подтверждена. Повторите с прежними данными.':cause instanceof Error?cause.message:'Не удалось сохранить.');}
  finally{inFlight.current=false;if(mounted.current)setBusy(false);}
 }
 if(!selection)return <section aria-label="Ученик без класса"><p role="status" data-tas-read-state={s.status==='loading'?'loading':undefined}>{s.status==='loading'?'Загружаем карточку…':'Карточка больше недоступна.'}</p><button type="button" onClick={()=>void c.studentAction({kind:'card',membershipId:id,tab:'classes'})}>К карточке ученика</button></section>;
 const lessons=rows<TeacherLessonView>(s.data.lessons).filter(l=>!l.individualClassId&&!l.groupClassId&&l.participants.some(p=>p.membershipId===id)&&(!completed||!!l.completedAt)).sort((a,b)=>Date.parse(b.lessonAt)-Date.parse(a.lessonAt));
 const templates=rows<NativeTaskView>(s.data.nativeTasks).filter(x=>x.programId===selection.programId);
 const assignments=rows<NativeAssignmentView>(s.data.nativeAssignments).filter(x=>x.membershipId===id&&x.programId===selection.programId&&!x.individualClassId&&!x.groupClassId).sort((a,b)=>Date.parse(b.assignedAt)-Date.parse(a.assignedAt));
 const lockedKind=pending.current?.kind;
 return <section className="tas-legacy-pupil" data-tas-legacy-pupil={id}>
  <header data-tas-surface><button type="button" onClick={()=>void navigate(()=>c.studentAction({kind:'card',membershipId:id,tab:'classes'}))}>К карточке ученика</button><h1>{selection.studentName}</h1><p>{selection.programName} · Индивидуальное обучение без оформленного класса</p><p>История сохраняется. Класс не создаётся автоматически.</p><div className="tas-legacy-actions"><button type="button" onClick={()=>void navigate(()=>c.scheduleLegacyPupil(id,calendarDefaultPlanSeed(s.today)))}>Запланировать</button><button type="button" onClick={()=>void navigate(()=>c.showFeature({kind:'create-class-for-student',membershipId:id,pricing:{amount:'',currency:'RUB',duration:''}},'overview'))}>Создать класс</button>{s.scope?.financeRead&&<button type="button" onClick={()=>void navigate(()=>c.studentAction({kind:'invoices',membershipId:id}))}>Счета ученика</button>}</div></header>
  <nav className="tas-legacy-actions" aria-label="Разделы ученика"><button type="button" aria-pressed={active==='history'} onClick={()=>void change('history')}>История занятий</button><button type="button" aria-pressed={active==='homework'} onClick={()=>void change('homework')}>Домашние задания</button><button type="button" onClick={()=>void navigate(()=>c.openStudentFromClass(id,origin(id),'results'))}>Результаты ученика</button></nav>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {active==='history'?<section data-tas-surface><h2>История занятий</h2><label><input type="checkbox" checked={completed} onChange={e=>setCompleted(e.target.checked)}/> Только завершённые</label>{s.status==='error'?<p role="alert" data-tas-read-state="error">История недоступна. <button onClick={()=>void c.refresh(true)}>Повторить</button></p>:s.status==='loading'?<p role="status" data-tas-read-state="loading">Загружаем историю…</p>:lessons.length?<ul>{lessons.map(l=><li key={l.id}><div><strong>{date(l.lessonAt)}</strong><small>{l.completedAt?'Завершено':'Не завершено'}</small></div><button type="button" onClick={()=>void navigate(()=>c.openLesson(l.id))}>Открыть занятие</button></li>)}</ul>:<p>Занятий без оформленного класса нет.</p>}</section>:
  <section data-tas-surface><h2>Домашние задания · {selection.studentName}</h2><button type="button" onClick={()=>void navigate(()=>c.openStudentFromClass(id,origin(id),'tasks'))}>Вся история работ и проверка</button>
   {load==='loading'?<p role="status" data-tas-read-state="loading">Загружаем задания…</p>:load==='error'?<p role="alert" data-tas-read-state="error">Задания недоступны. <button type="button" onClick={()=>void refreshHomework()}>Повторить</button></p>:load==='ready'?<>
   <h3>Последние назначения</h3>{assignments.length?<ul>{assignments.map(a=><li key={a.id}><div><strong>{a.title}</strong><small>{a.submittedAt?(a.scorePercent==null?'На проверке':`${a.scorePercent}%`):'Назначено'} · до {date(a.deadlineAt)}</small></div></li>)}</ul>:<p>В текущей выборке нет назначений без класса.</p>}
   <h3>Назначить этому ученику</h3><p>Получатель: {selection.studentName} · {selection.programName}</p>
   {creating?<form onSubmit={e=>{e.preventDefault();void save('template');}}><fieldset disabled={busy||locked}><label>Название шаблона<input value={title} required maxLength={200} onChange={e=>setTitle(e.target.value)}/></label><label>Условие<textarea value={prompt} required maxLength={10000} onChange={e=>setPrompt(e.target.value)}/></label></fieldset><div className="tas-legacy-actions"><button type="submit" disabled={busy||locked&&lockedKind!=='template'}>{locked?'Повторить':'Создать шаблон'}</button><button type="button" disabled={busy||locked} onClick={()=>{if(!title&&!prompt||window.confirm('Отменить черновик шаблона?')){setCreating(false);setTitle('');setPrompt('');}}}>Отмена</button></div></form>:
   <form onSubmit={e=>{e.preventDefault();void save('assign');}}><fieldset disabled={busy||locked}><label>Шаблон<TasSelect required value={task} onChange={e=>setTask(e.target.value)}><option value="">Выберите шаблон</option>{templates.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</TasSelect></label><label>Срок<TasSelect value={deadline} onChange={e=>setDeadline(e.target.value)}><option value="24">24 часа</option><option value="48">48 часов</option><option value="72">72 часа</option></TasSelect></label></fieldset><div className="tas-legacy-actions"><button type="submit" disabled={busy||!task||locked&&lockedKind!=='assign'}>{locked?'Повторить':'Назначить ДЗ'}</button><button type="button" disabled={busy||locked} onClick={()=>{setTask('');setDeadline('24');}}>Отмена</button><button type="button" disabled={busy||locked} onClick={()=>setCreating(true)}>Новый шаблон</button></div></form>}</>:null}
  </section>}
 </section>;
}
