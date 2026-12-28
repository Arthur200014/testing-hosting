import {BackButton} from '../../shared/BackButton';
import {FormHeading} from '../../shared/FormPresentation';
import {noticeReadState} from '../../shared/ReadState';
import {useSectionMotion} from '../../shared/motion';
import {useReadReveal} from '../../shared/ReadState';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {TasSelect} from '../../shared/TasSelect';
import {ActionIcon} from '../../action-icon';
import {useEffect,useId,useRef,useState,useSyncExternalStore} from 'react';
import type {FormEvent,ReactNode} from 'react';
import {
  ATTENDANCE,REACTIONS,attendanceLabel,displayDate,lessonPhase,lessonPhaseNames,memberName,newCorrection,newResult,titleFor,
} from './lesson-journal-data';
import type {
  CorrectionDraft,JournalRecord,JournalWriteFailure,LessonNavigation,ResultDraft,TeacherLessonJournalController,
} from './lesson-journal-data';
import './lesson-journal.css';

const sectionNames = {
  materials:'Материалы',homework:'ДЗ',recordings:'Записи',program:'Программа',interactive:'Интерактивы',
} as const;
type Section = keyof typeof sectionNames;
type Editor={kind:'correction';draft:CorrectionDraft}|{kind:'result';draft:ResultDraft};
export type LessonIssueDraft={key:string;taskId:string;memberIds:string[];deadlineHours:24|48|72;deadlineAtLocal?:string};
export type LessonSavedSet={id:string;title:string;programId:string;structured?:boolean;isCurrent?:boolean};
type Feedback = {message:string;kind?:JournalWriteFailure['kind']};
export type TeacherLessonJournalProps={
  controller:TeacherLessonJournalController;
  onNavigate:(action:LessonNavigation)=>void|Promise<void>;
  sections?:Partial<Record<Section,(record:JournalRecord)=>ReactNode>>;
  linkedSections?:readonly Section[];
  initialSection?:Section;
  renderCallSlot?:(record:JournalRecord)=>ReactNode;
  savedSets?:readonly LessonSavedSet[];
  onIssueHomework?:(record:JournalRecord,draft:LessonIssueDraft,retry:boolean)=>Promise<void>;
  contextAction?:(record:JournalRecord,route:'practice'|'studio'|'library'|'results')=>Promise<void>;
  registerLeaveGuard?:(guard:()=>boolean)=>(()=>void)|void;
};
const reactionName=(value:string)=>Object.hasOwn(REACTIONS,value)?REACTIONS[value as keyof typeof REACTIONS]:'Отметка сохранена';

function EditorSheet({title,close,busy,children,correction=false}:{title:string;close:()=>void;busy:boolean;children:ReactNode;correction?:boolean}){
  const node=useRef<HTMLDialogElement>(null);
  const titleId=useId();
  useNativeDialog(node);
  return <dialog ref={node} data-tas-form-drawer="" className={"tas-lj-dialog"+(correction?" tas-lj-correction-workspace":"")} aria-labelledby={titleId} aria-busy={busy}
     onCancel={event=>{event.preventDefault();close();}}>
    <header><FormHeading icon="calendar" title={title} id={titleId}/><button type="button" aria-label="Закрыть" onClick={close} disabled={busy}>×</button></header>
    <div className="tas-lj-dialog-content">{children}</div>
  </dialog>;
}
export function TeacherLessonJournal(props:TeacherLessonJournalProps){
  return <LessonJournalView key={props.controller.scopeId+':'+props.controller.lessonId} {...props}/>;
}
function LessonJournalView({controller,onNavigate,sections,linkedSections,initialSection,renderCallSlot,registerLeaveGuard,savedSets,onIssueHomework,contextAction}:TeacherLessonJournalProps){
  const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
  const [active,setActive]=useState<Section|'journal'>(()=>initialSection&&sections?.[initialSection]?initialSection:'journal');
  const [opened,setOpened]=useState<Set<Section>>(()=>new Set(initialSection&&sections?.[initialSection]?[initialSection]:[]));
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),30000);return ()=>clearInterval(timer);},[]);
  const [editor,setEditor]=useState<Editor|null>(null);
  const [issue,setIssue]=useState<LessonIssueDraft|null>(null),[issueOnly,setIssueOnly]=useState<{draft:LessonIssueDraft;uncertain:boolean}|null>(null);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const [failure,setFailure]=useState<Feedback|null>(null),[refreshing,setRefreshing]=useState(false);
  const lock=useRef(false),opening=useRef(false),mounted=useRef(false),root=useRef<HTMLDivElement>(null);
  const tabRef=useRef<HTMLElement|null>(null);useSectionMotion(active,tabRef,{kind:'panel'});useReadReveal(state.record?'ready':state.status,root);
  useEffect(()=>{mounted.current=true;controller.start();return()=>{mounted.current=false;};},[controller]);
  const approveLeave=()=>!lock.current&&!refreshing&&failure?.kind!=='unknown'&&!issueOnly?.uncertain;
  const guard=useRef<()=>boolean>(()=>true);
  guard.current=approveLeave;
  useEffect(()=>registerLeaveGuard?.(()=>guard.current()),[registerLeaveGuard]);
  const presentation=state.record;
  const title=presentation?titleFor(presentation):'Журнал занятия';
  const restoreFocus=(form:Editor)=>{
    requestAnimationFrame(()=>{
      if(!root.current||!root.current.isConnected)return;
      const selector=form.kind==='correction'?'[data-lj-correct]':'[data-lj-result="'+CSS.escape(form.draft.membershipId)+'"]';
      (root.current.querySelector<HTMLButtonElement>(selector)||root.current.querySelector<HTMLButtonElement>('[data-lj-back]'))?.focus({preventScroll:true});
    });
  };
  const close=(form:Editor)=>{
    if(failure?.kind==='unknown'){setFailure({message:'Чтобы закрыть черновик, сначала проверьте состояние сохранения.',kind:'unknown'});return;}
    if(!approveLeave())return;
    setEditor(null);setFailure(null);setIssue(null);setIssueOnly(null);if(issueOnly)setNotice('Занятие сохранено. ДЗ не выдано.');restoreFocus(form);
  };
  const attempt=async(form:Editor,replay=false)=>{
    if(lock.current||refreshing)return;
    lock.current=true;setBusy(true);setFailure(null);setNotice('');
    try{
      if(issueOnly){
        const effective=controller.getSnapshot().record;
        if(!effective||!onIssueHomework)throw Error('Занятие больше недоступно.');
        try{await onIssueHomework(effective,issueOnly.draft,issueOnly.uncertain);if(!mounted.current)return;setIssueOnly(null);setIssue(null);setEditor(null);setNotice('Занятие сохранено. Домашнее задание выдано.');restoreFocus(form);}
        catch(cause){if(!mounted.current)return;const uncertain=Boolean((cause as {retrySameRequest?:boolean})?.retrySameRequest);setIssueOnly({...issueOnly,uncertain});setFailure({message:'Занятие уже сохранено. '+((cause as Error)?.message||'ДЗ не выдано. Повторите только выдачу.')});}
        return;
      }
      if(form.kind==='correction'&&issue&&(!onIssueHomework||!issue.taskId||!issue.memberIds.length)){setFailure({message:'Выберите готовый набор и получателей ДЗ.'});return;}
      if(form.kind==='correction'&&issue?.deadlineAtLocal&&(!Number.isFinite(Date.parse(issue.deadlineAtLocal))||Date.parse(issue.deadlineAtLocal)<=Date.now())){setFailure({message:'Укажите будущий срок сдачи.'});return;}
      const answer=form.kind==='correction'?await controller.saveCorrection(form.draft,replay):await controller.saveResult(form.draft,replay);
      if(!mounted.current)return;
      if(form.kind==='correction'&&issue&&onIssueHomework){
        const effective=controller.getSnapshot().record;
        setIssueOnly({draft:issue,uncertain:false});
        try{if(!effective)throw Error('Занятие недоступно для назначения.');await onIssueHomework(effective,issue,false);}
        catch(cause){if(!mounted.current)return;setIssueOnly({draft:issue,uncertain:Boolean((cause as {retrySameRequest?:boolean})?.retrySameRequest)});setFailure({message:'Занятие уже сохранено. '+((cause as Error)?.message||'ДЗ не выдано. Повторите только выдачу.')});return;}
        if(!mounted.current)return;setIssueOnly(null);setIssue(null);setEditor(null);setNotice('Занятие сохранено. Домашнее задание выдано.');restoreFocus(form);return;
      }
      setEditor(null);setFailure(null);
      const message=form.kind==='result'?'Результат сохранён.':form.draft.complete&&answer.saved.completedAt
        ?'Занятие завершено.':'Исправления сохранены.';
      setNotice(answer.invalidated?message:message+' Обновите расписание, чтобы увидеть изменения.');
      restoreFocus(form);
    }catch(cause){
      if(!mounted.current)return;
      const error=cause as JournalWriteFailure;
      setFailure({message:error?.message||'Не удалось сохранить.',kind:error?.kind});
      if(error?.kind==='denied'){setEditor(null);setNotice('Занятие или доступ к нему больше недоступны.');}
    }finally{
      lock.current=false;if(mounted.current)setBusy(false);
    }
  };
  const read=async(beforeReplay=false)=>{
    if(lock.current||refreshing)return;
    setRefreshing(true);
    try{
      if(beforeReplay){
        if(!await controller.refreshAfterUnknown()){setFailure({message:'Не удалось проверить сохранение. Повторите проверку позже.',kind:'unknown'});return;}
        if(!mounted.current)return;
        if(editor)restoreFocus(editor);
        setEditor(null);setFailure(null);setIssue(null);setIssueOnly(null);setNotice(issue?'Журнал обновлён. Проверьте занятие; ДЗ не отправлялось.':'Журнал обновлён. Проверьте текущее состояние занятия.');
      }else await controller.refresh();
    } finally {if(mounted.current)setRefreshing(false);}
  };
  const syncEditor=()=>{
    if(!editor||state.status!=='ready'||state.stale||!presentation||lock.current)return;
    if(editor.kind==='correction')setEditor({kind:'correction',draft:newCorrection(presentation.lesson)});
    else{
      const row=presentation.lesson.participants.find(p=>p.membershipId===editor.draft.membershipId);
      if(!row){setEditor(null);setNotice('Участник больше недоступен.');return;}
      setEditor({kind:'result',draft:newResult(presentation.lesson,row)});
    }
    setFailure(null);
  };
  const navigate=async(action:LessonNavigation)=>{
    if(opening.current||!approveLeave())return;
    opening.current=true;
    try{await onNavigate(action);}
    catch{if(mounted.current)setNotice('Не удалось открыть выбранный раздел. Повторите ещё раз.');}
    finally{opening.current=false;}
  };
  const changeSection=(section:Section|'journal')=>{
    if(editor||lock.current)return;
    if(section!=='journal'&&!sections?.[section]){if(linkedSections?.includes(section))void navigate({kind:section,lessonId:controller.lessonId});return;}
    setActive(section);
    if(section!=='journal')setOpened(previous=>new Set([...previous,section]));
  };
  const blockWrite=state.status!=='ready'||state.stale||busy||refreshing;
  const openCorrection=()=>{
    if(!presentation?.context.canEditAttendance||blockWrite)return;
    setIssue(null);setIssueOnly(null);setFailure(null);setEditor({kind:'correction',draft:newCorrection(presentation.lesson)});
  };
  const openResult=(id:string)=>{
    const row=presentation?.lesson.participants.find(p=>p.membershipId===id);
    if(!row||!presentation?.context.canEditResults||blockWrite)return;
    setFailure(null);setEditor({kind:'result',draft:newResult(presentation.lesson,row)});
  };
  const resultOrConflict=!issueOnly&&editor&&presentation&&editor.draft.expectedRevision!==presentation.lesson.revision;
  const editorError=failure?.message || (resultOrConflict?'Открыта более свежая версия. Черновик сохранён, но отправить его поверх новой записи нельзя.':'');
  const editBlocked=busy||refreshing||failure?.kind==='unknown'||failure?.kind==='conflict'||Boolean(resultOrConflict);
  const editAll=(next:Editor)=>{if(!editBlocked){setEditor(next);setFailure(null);}};
  const submit=(event:FormEvent)=>{event.preventDefault();if(editor&&(issueOnly||!resultOrConflict&&(!editBlocked||failure?.kind==='unknown')))void attempt(editor,failure?.kind==='unknown');};
  const goBack=()=>void navigate({kind:'back',lessonId:controller.lessonId});
  const getSections=Object.keys(sectionNames) as Section[];
  const enabledSections=getSections.filter(section=>sections?.[section]||linkedSections?.includes(section));
  return <div ref={root} className="tas-lj" data-tas-react-lesson-journal data-tas-nested-page={'lesson:'+controller.lessonId}>
    <nav className="tas-lj-path" aria-label="Путь к занятию"><BackButton label="Назад" iconOnly data-lj-back onBack={goBack}/>
      {presentation?.context.classId&&presentation.context.classKind&&presentation.context.canNavigateClass&&<button type="button"
        onClick={()=>void navigate({kind:'class',lessonId:controller.lessonId,classId:presentation.context.classId!,classKind:presentation.context.classKind!})}>К классу</button>}
      </nav>
    {notice&&<p role="status" className="tas-lj-message" data-tas-read-state={noticeReadState(notice)}>{notice}</p>}
    {state.status==='loading'&&<p role="status" className="tas-lj-message" data-tas-read-state="loading">Загружаем занятие…</p>}
    {state.status==='missing'&&<p role="alert" className="tas-lj-message">Занятие недоступно или больше не относится к вашему кабинету. <button type="button" onClick={()=>void read()}>Обновить</button></p>}
    {state.status==='error'&&<p role="alert" className="tas-lj-message">Не удалось обновить журнал. {state.stale?'Показана последняя известная запись. ':''}
      <button type="button" onClick={()=>void read()} disabled={refreshing}>Повторить</button></p>}
    {presentation&&(()=>{
      const {lesson,context}=presentation;
      const phase=lessonPhase(lesson,now);
      const beforeEnd=phase==='planned'||phase==='scheduledTime';
      const duration=lesson.participants.reduce((count,row)=>Math.max(count,row.durationMinutes),0);
      const attended=lesson.participants.filter(p=>p.attendanceStatus==='Present').length;
      const notMarked=lesson.participants.filter(p=>p.attendanceStatus==='Unknown').length;
      return <>
        <header className="tas-lj-header">
          <div><p>{displayDate(lesson.lessonAt)}{duration?' · '+duration+' мин':''}</p><h1>{title}</h1>
          <div className="tas-lj-meta"><span data-phase={phase}>{lessonPhaseNames[phase]}</span>{context.isArchived&&<span>Класс в архиве</span>}</div></div>
          <div className="tas-lj-actions">
            {context.canEditAttendance&&lesson.participants.length>0&&<button type="button" className={beforeEnd&&(context.canUseBoard||context.canUseCall)?undefined:'tas-lj-primary'} data-lj-correct
              disabled={blockWrite} onClick={openCorrection}>{phase==='complete'?'Исправить занятие':beforeEnd?'Посещаемость':'Посещаемость и завершение'}</button>}
            {contextAction&&!context.isArchived&&<details className="tas-lj-context-menu"><summary>Учебные инструменты</summary>{(['practice','library','studio','results'] as const).map((route,i)=><button type="button" key={route} onClick={()=>void contextAction(presentation,route).catch(()=>setNotice('Контекст занятия недоступен.'))}>{['Практика','Библиотека','Студия','Результаты'][i]}</button>)}</details>}{context.canUseBoard&&<button type="button" className={beforeEnd?'tas-lj-primary':undefined} data-lj-board onClick={()=>void navigate({kind:'board',lessonId:lesson.id})}>Доска</button>}
            {context.canUseCall&&!renderCallSlot&&!lesson.completedAt&&<button type="button" className={beforeEnd&&!context.canUseBoard?'tas-lj-primary':undefined} onClick={()=>void navigate({kind:'call',lessonId:lesson.id})}>Видеосвязь</button>}
          </div>
        </header>
        {context.canUseCall&&renderCallSlot&&!lesson.completedAt&&renderCallSlot(presentation)}
        {enabledSections.length>0&&<nav className="tas-lj-tabs" aria-label="Разделы занятия"><button type="button" aria-pressed={active==='journal'} onClick={()=>changeSection('journal')}>Журнал</button>
          {enabledSections.map(section=><button type="button" key={section} aria-pressed={sections?.[section]?active===section:undefined}
            onClick={()=>changeSection(section)}>{sectionNames[section]}</button>)}</nav>}
        <div ref={active==='journal'?node=>{tabRef.current=node;}:undefined} className="tas-lj-workspace" hidden={active!=='journal'}>
          <section className="tas-lj-panel" data-tas-surface aria-labelledby="tas-lj-people">
            <h2 id="tas-lj-people">Участники</h2>
            {lesson.participants.length!==1&&<p className="tas-lj-muted">{!lesson.participants.length?'В журнале нет участников.':notMarked===lesson.participants.length?'Посещаемость пока не отмечена.':`Присутствовали ${attended} из ${lesson.participants.length}${notMarked?' · Не отмечено: '+notMarked:''}`}</p>}
            {lesson.participants.length>0&&<ul className="tas-lj-people">
              {lesson.participants.map(row=>{
                const named=presentation.members.find(member=>member.membershipId===row.membershipId);
                const name=memberName(presentation,row.membershipId);
                return <li key={row.membershipId}><div className="tas-lj-person-info">
                  {named&&named.canOpenProfile!==false&&context.canNavigateStudent?
                    <button className="tas-lj-link" type="button" onClick={()=>void navigate({kind:'student',lessonId:lesson.id,membershipId:row.membershipId})}>{name}</button>:
                    <strong>{name}</strong>}
                  <p><b data-attendance={row.attendanceStatus}>{attendanceLabel(row.attendanceStatus)}</b>{lesson.participants.length>1&&<> · {row.durationMinutes} мин</>}</p>
                  {(row.reaction||row.feedback)&&<div className="tas-lj-person-result">
                    {row.reaction&&<strong>{reactionName(row.reaction)}</strong>}{row.feedback&&<p className="tas-lj-text">{row.feedback}</p>}</div>}
                </div>{named&&named.canOpenProfile!==false&&context.canNavigateStudent&&<button className="tas-action-icon" type="button" aria-label={'Результаты ученика: '+name} title={'Результаты ученика: '+name} onClick={()=>void navigate({kind:'student',lessonId:lesson.id,membershipId:row.membershipId,tab:'results'})}><ActionIcon name="report"/></button>}{context.canEditResults&&<button className="tas-action-icon" title={`Изменить результат: ${name}`} type="button" data-lj-result={row.membershipId}
                  aria-label={`Изменить результат: ${name}`} onClick={()=>openResult(row.membershipId)} disabled={blockWrite}><ActionIcon name="edit"/></button>}</li>;
              })}
            </ul>}
          </section>
          <aside className="tas-lj-panel" data-tas-surface aria-labelledby="tas-lj-history">
            <h2 id="tas-lj-history">История занятия</h2>
            {lesson.createdAt&&<div className="tas-lj-event"><strong>Создано</strong><span>{displayDate(lesson.createdAt)}</span></div>}
            {lesson.completedAt&&<div className="tas-lj-event"><strong>Завершено</strong><span>{displayDate(lesson.completedAt)}</span></div>}
          </aside>
        </div>
        {enabledSections.filter(section=>opened.has(section)&&sections?.[section]).map(section=>
          <section ref={active===section?node=>{tabRef.current=node;}:undefined} key={section} id={section==='materials'?'lessonMaterialSection':section==='homework'?'lessonHomeworkSection':undefined} className="tas-lj-section" hidden={active!==section} aria-label={sectionNames[section]}>{sections?.[section]?.(presentation)}</section>)}
        {editor&&<EditorSheet correction={editor.kind==='correction'} title={editor.kind==='correction'?'Занятие + ДЗ':'Результат ученика'} close={()=>close(editor)} busy={busy||refreshing}>
          {editorError&&<p role="alert" className="tas-lj-message">{editorError}</p>}
          {(failure?.kind==='conflict'||resultOrConflict)&&<div className="tas-lj-actions">
            <button type="button" onClick={()=>void read()} disabled={refreshing}>Загрузить текущую версию</button>
            <button type="button" disabled={refreshing||state.stale||state.status!=='ready'} onClick={syncEditor}>Заменить черновик</button></div>}
          {failure?.kind==='unknown'&&<button type="button" disabled={refreshing} onClick={()=>void read(true)}>Проверить состояние и закрыть</button>}
          <form onSubmit={submit} className="tas-lj-form">
            <fieldset disabled={editBlocked||Boolean(issueOnly)}>
              <legend className="tas-lj-sr-only">Изменения</legend>
              {editor.kind==='correction'?<CorrectionFields record={presentation} draft={editor.draft}
                edit={draft=>editAll({kind:'correction',draft})} savedSets={savedSets} issue={issue} setIssue={setIssue} canIssue={Boolean(onIssueHomework&&presentation.context.canEditResults&&!presentation.context.isArchived&&presentation.context.classId)}/>:<ResultFields record={presentation} draft={editor.draft}
                edit={draft=>editAll({kind:'result',draft})}/>}
            </fieldset>
            <div className="tas-lj-actions">
              <button type="submit" className="tas-lj-primary" disabled={busy||refreshing||failure?.kind==='conflict'||Boolean(resultOrConflict)||
                (state.stale&&failure?.kind!=='unknown')}>{busy?'Сохраняем…':issueOnly?'Повторить только выдачу ДЗ':failure?.kind==='unknown'?'Повторить сохранение':issue?'Сохранить занятие и выдать ДЗ':
                  editor.kind==='correction'?(editor.draft.complete?'Сохранить и завершить занятие':'Сохранить исправления'):'Сохранить результат'}</button>
              <button type="button" disabled={busy||refreshing||Boolean(issueOnly?.uncertain)} onClick={()=>close(editor)}>{issueOnly?'Закрыть без выдачи':'Отмена'}</button>
            </div>
          </form>
        </EditorSheet>}
      </>;
    })()}
  </div>;
}
function CorrectionFields({record,draft,edit,savedSets=[],issue,setIssue,canIssue}:{record:JournalRecord;draft:CorrectionDraft;edit:(draft:CorrectionDraft)=>void;savedSets?:readonly LessonSavedSet[];issue:LessonIssueDraft|null;setIssue:(draft:LessonIssueDraft|null)=>void;canIssue:boolean}){
  const patch=(id:string,fields:Partial<CorrectionDraft['participants'][number]>)=>edit({...draft,participants:draft.participants.map(p=>p.membershipId===id?{...p,...fields}:p)});
  const [topicDraft,setTopicDraft]=useState('');
  const sources=new Map(record.lesson.participants.map(p=>[p.membershipId,p]));
  const programIds=[...new Set(record.lesson.participants.map(p=>p.programId))];
  const selectedProgram=issue?.memberIds.length?[...new Set(issue.memberIds.map(id=>sources.get(id)?.programId))]:[];
  const choices=savedSets.filter(t=>t.isCurrent!==false&&t.structured===true&&selectedProgram.length===1&&t.programId===selectedProgram[0]);
  const [editingTime,setEditingTime]=useState(false);
  const durations=[...new Set(draft.participants.map(p=>p.durationMinutes))];
  const commonDuration=durations.length===1?durations[0]+' мин':'Разная длительность';
  const chooseIssue=(checked:boolean)=>setIssue(checked?{key:crypto.randomUUID(),taskId:'',memberIds:programIds.length===1?draft.participants.map(p=>p.membershipId):[],deadlineHours:24}:null);
  return <div className="tas-lj-correction-grid">
    <section className="tas-lj-correction-members" aria-label="Участники занятия">
      <div className="tas-lj-context-row"><h3>Участники · {draft.participants.length}</h3><button type="button" onClick={()=>edit({...draft,participants:draft.participants.map(p=>({...p,attendanceStatus:'Present'}))})}>Все присутствовали</button></div>
      <div className="tas-lj-member-scroll">
      {draft.participants.map(p=>{const original=sources.get(p.membershipId)?.attendanceStatus;
        return <fieldset key={p.membershipId} className="tas-lj-person-fields"><legend>{memberName(record,p.membershipId)}</legend>
          <label><span>Посещаемость</span><TasSelect value={p.attendanceStatus} onChange={e=>patch(p.membershipId,{attendanceStatus:e.currentTarget.value})}>
            {Object.entries(ATTENDANCE).map(([id,label])=><option key={id} value={id}>{label}</option>)}{original&&!Object.hasOwn(ATTENDANCE,original)&&<option value={original}>{attendanceLabel(original)}</option>}
          </TasSelect></label><details><summary>Индивидуальные параметры</summary><label><span>Продолжительность, мин</span><input type="number" step={1} min={1} max={1440} required value={p.durationMinutes} onChange={e=>patch(p.membershipId,{durationMinutes:e.currentTarget.value})}/></label>
          <label><span>Номера заданий</span><input value={p.taskNumbers} maxLength={2048} onChange={e=>patch(p.membershipId,{taskNumbers:e.currentTarget.value})}/></label></details>
          {issue&&programIds.length>1&&<label className="tas-lj-check"><input type="checkbox" checked={issue.memberIds.includes(p.membershipId)} onChange={e=>setIssue({...issue,taskId:'',memberIds:e.currentTarget.checked?[...issue.memberIds,p.membershipId]:issue.memberIds.filter(id=>id!==p.membershipId)})}/> Получит ДЗ</label>}
        </fieldset>;
      })}</div>
    </section>
    <section className="tas-lj-correction-settings" aria-label="Занятие и домашняя работа">
      <h3>Занятие</h3><div className="tas-lj-context-row"><strong>{displayDate(record.lesson.lessonAt)} · {commonDuration}</strong><button type="button" onClick={()=>setEditingTime(v=>!v)}>{editingTime?'Скрыть':'Изменить время'}</button></div>
      <div hidden={!editingTime}><label><span>Дата и время</span><input type="datetime-local" step="1" required value={draft.localDateTime} onChange={e=>edit({...draft,localDateTime:e.currentTarget.value})}/></label></div>
      <div className="tas-lj-topic-tools"><label><span>Номера для всех участников</span><input placeholder="Например: 6, 11" value={topicDraft} onChange={e=>setTopicDraft(e.currentTarget.value)} maxLength={2048}/></label><button type="button" disabled={!topicDraft.trim()} onClick={()=>{edit({...draft,participants:draft.participants.map(p=>({...p,taskNumbers:topicDraft.trim()}))});setTopicDraft('');}}>Применить ко всем</button></div>
      <p className="tas-lj-muted">Индивидуальные отметки можно изменить слева. Состав занятия и уже выданные ДЗ сохраняются.</p>
      {canIssue&&<section className="tas-lj-issue"><div className="tas-lj-context-row"><h3>Домашнее задание</h3><label className="tas-lj-check"><input type="checkbox" checked={!!issue} onChange={e=>chooseIssue(e.currentTarget.checked)}/>Выдать</label></div>
        {issue&&<><label><span>Готовый набор</span><TasSelect value={issue.taskId} onChange={e=>setIssue({...issue,taskId:e.currentTarget.value})} required><option value="">{selectedProgram.length!==1?'Выберите учеников одной программы':'Выберите набор'}</option>{choices.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</TasSelect></label>
        {choices.length===0&&selectedProgram.length===1&&<p>Для этой программы пока нет сохранённых наборов.</p>}
        <p>Получателей: {issue.memberIds.length}. ДЗ появится в кабинете ученика.</p><div role="group" aria-label="Срок сдачи" className="tas-lj-actions">{([24,48,72] as const).map(n=><button type="button" key={n} aria-pressed={issue.deadlineHours===n&&!issue.deadlineAtLocal} onClick={()=>setIssue({...issue,deadlineHours:n,deadlineAtLocal:undefined})}>+{n/24} {n===24?'день':'дня'}</button>)}</div><details><summary>Точная дата сдачи</summary><label><span>Дата и время сдачи</span><input type="datetime-local" value={issue.deadlineAtLocal??''} onChange={e=>setIssue({...issue,deadlineAtLocal:e.currentTarget.value||undefined})}/></label></details></>}
      </section>}
      {record.lesson.completedAt?<p className="tas-lj-muted">Занятие уже завершено. Сохранение не изменит отметку завершения.</p>:<label className="tas-lj-check"><input type="checkbox" checked={draft.complete} onChange={e=>edit({...draft,complete:e.currentTarget.checked})}/><span>Завершить занятие при сохранении</span></label>}
    </section>
  </div>;
}
function ResultFields({record,draft,edit}:{record:JournalRecord;draft:ResultDraft;edit:(draft:ResultDraft)=>void}){
  return <>
    <strong>{memberName(record,draft.membershipId)}</strong>
    <label><span>Отметка результата</span><TasSelect value={draft.reaction} onChange={e=>edit({...draft,reaction:e.currentTarget.value})}>
      <option value="">Не выбрана</option>{Object.entries(REACTIONS).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      {draft.reaction&&!Object.hasOwn(REACTIONS,draft.reaction)&&<option value={draft.reaction}>Старая отметка · выберите допустимый вариант</option>}
    </TasSelect></label>
    <label><span>Комментарий</span><textarea rows={5} maxLength={2000} value={draft.feedback} onChange={e=>edit({...draft,feedback:e.currentTarget.value})}/></label>
    <p className="tas-lj-muted">Это не меняет посещаемость и не завершает урок.</p>
  </>;
}
