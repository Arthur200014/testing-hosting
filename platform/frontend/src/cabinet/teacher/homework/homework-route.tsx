import {localZone} from '../../shared/local-time';
import {ChapterTitle} from '../../shared/ChapterTitle';
import {RouteSearch} from '../route-search';
import {FormHeading,FormChoices} from '../../shared/FormPresentation';
import {TeacherHomeworkAttachment} from './TeacherHomeworkAttachment';
import {NumericReviewPanel,NumericRubricChoice,NumericRubricEditor} from './numeric-review-ui';
import {reviewFeedback,type GradeReviewContext,type NumericReviewApi} from './numeric-review-api';
import {noticeReadState} from '../../shared/ReadState';
import {useSectionMotion} from '../../shared/motion';
import {useReadReveal} from '../../shared/ReadState';
import {DateReadout} from '../../shared/DateReadout';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {TasSelect} from '../../shared/TasSelect';
import {IconButton} from '../../shared/Button';
import {Icon} from '../../shared/Icon';
import {RouteTabs,RouteTabPanel} from '../../shared/RouteTabs';
import {useCallback,useEffect,useId,useRef,useState,useSyncExternalStore} from 'react';
import {useFloatingFilters} from '../../shared/useFloatingFilters';
import type {FormEvent,ReactNode} from 'react';
import {audiences, draftRecipient,gradeValue,lessonAudience,localDate,newDraft,stages,validateComposeRecipient,validateComposeContent} from './homework-data';
import type {AdminDraft,Card,Draft,HomeworkRouteIntent,RecipientKind,Scope,Stage,TeacherHomeworkController,WorkRow} from './homework-data';
import {NativeHomeworkReview} from './NativeHomeworkReview';
import {NativeBankBuilder} from './NativeBankBuilder';
import {defaultPolicy,deadlinePayload,type SavedBankSet} from './homework-data';
import {SavedSetEditor,type SetIntent} from './SavedSetEditor';
import './saved-sets.css';
import './homework-route.css';

const rowStates:Record<WorkRow['status'],string>={
  late:'Просрочено',working:'В работе',waiting:'Ожидает сдачи',review:'На проверке',
  checked:'Проверено','external-complete':'Сдано · внешнее ДЗ',
};
const dateFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:localZone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const date=(v:string|null|undefined)=>v&&Number.isFinite(Date.parse(v))?dateFormat.format(Date.parse(v)):'Дата не указана';
const safeExternal=(value:string)=>{try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:undefined;}catch{return undefined;}};
const limit=6;
const workTextClass='tas-dz-text';
const tabs=[{id:'all',label:'По этапам'},{id:'templates',label:'Шаблоны'},{id:'external',label:'Внешний каталог'},{id:'history',label:'История сдач'}] as const;
const deadlines=[[24,'24 часа'],[48,'48 часов'],[72,'72 часа']] as const;
const stageIcons={waiting:'calendar',review:'task',checked:'results'} as const;
const stageTitles={waiting:'Ожидают сдачи',review:'Работы на проверку',checked:'Проверенные работы'} as const;
const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(x=>x[0]??'').join('').toLocaleUpperCase('ru')||'У';
// Only actual assignment context, not guessed class membership or external legacy rows.
const workClass=(r:WorkRow)=>r.source==='native'?(r.groupClassId?'group:'+r.groupClassId:r.individualClassId?'individual:'+r.individualClassId:''):'';
type HomeworkContext={classId?:string|null;classKind?:'individual'|'group'|null;membershipId?:string|null;participantIds?:readonly string[];programId?:string|null;number?:number|null;label?:string|null;track?:{exam:string;subject:string}|null};
type Props={ controller:TeacherHomeworkController; context?:HomeworkContext|null; intent?:HomeworkRouteIntent; onBusyChange?:(busy:boolean)=>void;templateOnly?:boolean;onTemplateDone?:(saved:boolean)=>void;registerLeaveGuard?:(guard:()=>boolean)=>(()=>void)|void };
type DialogChoice = {kind:'direct';id:string;readonly:boolean}|{kind:'rubric';taskId:string}|{kind:'detail';key:string}|{kind:'compose';draft:Draft}|{kind:'admin';draft:AdminDraft};
const adminTitles={catalog:'Добавить внешнюю работу',template:'Создать шаблон','native-bulk':'Назначить встроенное ДЗ ученикам','external-bulk':'Назначить внешнее ДЗ ученикам'} as const;

function Drawer({label,close,busy,children,wide=false,compose=false}:{label:string;close:()=>void;busy:boolean;children:ReactNode;wide?:boolean;compose?:boolean}) {
  const node=useRef<HTMLDialogElement>(null);
  const title=useId();
  useNativeDialog(node);
  return <dialog ref={node} data-tas-form-drawer="" className={"tas-dz-drawer"+(wide?" tas-dz-drawer--wide":"")+(compose?" tas-dz-compose-dialog":"")} aria-labelledby={title} aria-busy={busy}
    onCancel={e=>{e.preventDefault();close();}}>
    <header className="tdz-drawer-head"><FormHeading icon="homework" title={label} id={title}/><IconButton className="tdz-close" icon="close" label="Закрыть" onClick={close} disabled={busy}/></header>
    <div className="tas-dz-drawer-body">{children}</div>
  </dialog>;
}

export function TeacherHomeworkRoute(props:Props){
  return <HomeworkWorkspace key={props.controller.scopeId} {...props}/>;
}
function HomeworkWorkspace({controller,intent,onBusyChange,registerLeaveGuard,templateOnly,onTemplateDone,context}:Props) {
  const {data,status,cards,unavailable}=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
  const modern=Boolean(controller.bankTransport&&!controller.lesson&&!templateOnly);
  const [scope,setScope]=useState<Scope>(modern?'templates':'all'),[query,setQuery]=useState(''),[onlyLate,setOnlyLate]=useState(false);
  const [stage,setStage]=useState<Stage>('review'),[classFilter,setClassFilter]=useState('');
  const tabPrefix=useId();
  const panelRef=useRef<HTMLElement>(null);useSectionMotion(scope==='all'?scope+':'+stage:scope,panelRef,{kind:'panel'});useReadReveal(status,panelRef);
  const [pages,setPages]=useState<Record<string,number>>({});
  useSectionMotion(JSON.stringify(pages),panelRef,{kind:'panel'});
  const [adminExpanded,setAdminExpanded]=useState(false),[mobileFilters,setMobileFilters]=useState(false);
  const mobileFilterId=useId(),floatingFilters=useFloatingFilters(mobileFilters,setMobileFilters,500);
  const [dialog,setDialog]=useState<DialogChoice|null>(null);
  const [contextFilter,setContextFilter]=useState(true);
  const [contextRecipient,setContextRecipient]=useState<{recipientKind?:RecipientKind;recipientId?:string}|null>(null);
  const [editor,setEditor]=useState<SetIntent|null>(null),[editorDirty,setEditorDirty]=useState(false),[versions,setVersions]=useState(false);
  const editorBusy=useCallback((value:boolean)=>{busyRef.current=value;setBusy(value);},[]);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
  const [reviewDirty,setReviewDirty]=useState(false);
  const [locked,setLocked]=useState(false),[unconfirmed,setUnconfirmed]=useState(false);
  const [memberId,setMemberId]=useState(''),[gradeScore,setGradeScore]=useState(''),[feedback,setFeedback]=useState(''),[gradeReview,setGradeReview]=useState<GradeReviewContext|null>(null);
  const handledIntent=useRef(''),busyRef=useRef(false),mounted=useRef(false);
  const nested=controller.lesson,readonly=Boolean(nested&&!nested.writable);
  const leaveRef=useRef<()=>boolean>(()=>true);
  leaveRef.current=()=>!busyRef.current&&!unconfirmed&&!reviewDirty&&!editorDirty;
  useEffect(()=>registerLeaveGuard?.(()=>leaveRef.current()),[registerLeaveGuard]);
  useEffect(()=>{controller.start();mounted.current=true;return ()=>{mounted.current=false;};},[controller]);
  useEffect(()=>{onBusyChange?.(busy);return ()=>onBusyChange?.(false);},[busy,onBusyChange]);
  const start=(next:DialogChoice)=>{
    setDialog(next);setError('');setLocked(false);setUnconfirmed(false);
    setGradeScore('');setFeedback('');setGradeReview(null);setNotice('');
  };
  useEffect(()=>{
    if(!intent||busyRef.current||status!=='ready'&&!(intent.kind==='open'&&intent.structured&&status==='error'))return;
    const cursor=intent.kind==='open'?['open',intent.key,intent.memberId,intent.eventId].join(':'):intent.kind+':'+intent.key;
    if(handledIntent.current===cursor)return;
    handledIntent.current=cursor;
    if(intent.kind==='open'){
      const card=cards.find(c=>c.key===intent.key||c.rows.some(r=>r.id===intent.key||r.key===intent.key));
      if(!card){if(intent.structured&&controller.workRequest&&controller.bankTransport){start({kind:'direct',id:intent.key,readonly:Boolean(intent.readonly)});return;}setNotice('Задание недоступно в списке последних назначений.');return;}
      if(intent.structured&&intent.readonly){start({kind:'direct',id:intent.key,readonly:true});return;}start({kind:'detail',key:card.key});setMemberId(intent.memberId||'');
    }else if(intent.kind==='create-template'){
      if(modern)setEditor({kind:'create'});else beginAdmin('template');
    }else{
      if(readonly)return;
      const draft=newDraft({recipientKind:nested?.classKind??intent.recipientKind??(controller.restricted?'individual':'student'),
        recipientId:nested?.classId??intent.recipientId,selectedId:intent.templateId});
      if(!intent.templateId&&modern){setContextRecipient({recipientKind:intent.recipientKind,recipientId:intent.recipientId});setScope('templates');return;}
      if(!intent.templateId&&controller.bankTransport)draft.mode=nested?'template':'bank';
      if(nested){const people=lessonAudience(data,nested);draft.lessonMemberIds=people.length===1?people.map(x=>x.membershipId):[];}
      start({kind:'compose',draft});
    }
  },[cards,intent,status,controller]);
  const begin=(selectedId?:string,mode:Draft['mode']='template')=>{
    if(readonly)return;
    const draft=newDraft({recipientKind:nested?.classKind??contextRecipient?.recipientKind??(contextFilter?context?.classKind:null)??(controller.restricted?'individual':'student'),recipientId:nested?.classId??contextRecipient?.recipientId??(contextFilter?context?.classId??context?.membershipId:null)??undefined,selectedId});
    if(selectedId&&data.nativeTasks.some(r=>r.id===selectedId&&r.structured)&&!controller.canAssignPupils&&draft.recipientKind==='student'){draft.recipientKind='individual';draft.recipientId='';}
    if(nested)draft.lessonMemberIds=lessonAudience(data,nested).length===1?lessonAudience(data,nested).map(x=>x.membershipId):[];
    start({kind:'compose',draft:selectedId?{...draft,mode}:controller.bankTransport?{...draft,mode:nested?'template':'bank'}:draft});
  };
  function beginAdmin(kind:AdminDraft['kind']){
    if(controller.restricted||nested)return;
    const id=crypto.randomUUID();
    const draft:AdminDraft=kind==='catalog'?{id,kind,programId:'',taskNumber:'',name:'',url:''}:
      kind==='template'?{id,kind,programId:'',title:'',prompt:''}:{id,kind,taskId:'',membershipIds:[],deadlineHours:24,assignedAt:localDate()};
    start({kind:'admin',draft});
  }
  const mainAction=useRef<HTMLButtonElement>(null), root=useRef<HTMLDivElement>(null);
  const finishClose=(reconciled=false)=>{
    if(dialog?.kind==='compose'&&!controller.abandon(dialog.draft.id,reconciled))return;
    if(reconciled){setUnconfirmed(false);setLocked(false);setNotice('Список обновлён. Проверьте, сохранилась ли запись.');}
    const key=dialog?.kind==='detail'?dialog.key:null;
    setDialog(null);setError('');
    if(templateOnly){onTemplateDone?.(false);return;}
    if(key){
      const refreshed=cards.find(card=>card.key===key);
      if(refreshed&&(scope==='all'||modern&&stages.some(s=>s.id===scope))){setStage(refreshed.stage);if(modern)setScope(refreshed.stage);}
      requestAnimationFrame(()=>{
      const target=root.current?.querySelector<HTMLButtonElement>('[data-tas-homework-card="'+CSS.escape(key)+'"] button');
      (target||root.current?.querySelector<HTMLButtonElement>('.tas-dz-stage-tabs button[aria-pressed=true]')||mainAction.current)?.focus({preventScroll:true});
      });
    }
  };
  const close=()=>{
    if(busyRef.current)return;if(reviewDirty){setNotice('Сохраните проверку или отмените несохранённые изменения.');return;}
    if(!unconfirmed){finishClose();return;}
    // An ambiguous write is not replayed or discarded by closing. Refresh its
    // authoritative list first; the existing retry remains available on failure.
    if(!dialog||dialog.kind==='rubric'||dialog.kind==='direct')return;
    const required=dialog.kind==='detail'?['nativeAssignments']:
      dialog.kind==='compose'?dialog.draft.mode==='external'?['assignments']:
        (dialog.draft.mode==='new'||dialog.draft.mode==='bank')?['nativeAssignments','nativeTasks']:['nativeAssignments']:
      dialog.draft.kind==='catalog'?['catalog']:dialog.draft.kind==='template'?['nativeTasks']:
        dialog.draft.kind==='native-bulk'?['nativeAssignments']:['assignments'];
    busyRef.current=true;setBusy(true);
    void (async()=>{
      try{
        await controller.refresh();
        const latest=controller.getSnapshot();
        if(latest.status!=='ready'||required.some(key=>latest.unavailable.includes(key)))throw Error();
        if(mounted.current)finishClose(true);
      }catch{if(mounted.current)setError('Не удалось проверить сохранение. Повторите запись с прежними данными или попробуйте закрыть позже.');}
      finally{busyRef.current=false;if(mounted.current)setBusy(false);}
    })();
  };
  const write=async(task:()=>Promise<void>,success:string,after:()=>void)=>{
    if(busyRef.current)return;
    setError('');busyRef.current=true;setBusy(true);
    try{
      await task();
      if(!mounted.current)return;
      setNotice(success);setLocked(false);setUnconfirmed(false);after();
    }catch(cause){
      if(!mounted.current)return;
      const err=cause as Error & {locked?:boolean;retrySameRequest?:boolean;canAbandon?:boolean};
      setError(err?.message||'Действие не выполнено. Повторите ещё раз.');
      setLocked(Boolean(err?.locked||err?.retrySameRequest||dialog?.kind==='compose'&&locked));setUnconfirmed(Boolean(err?.retrySameRequest||err?.canAbandon||dialog?.kind==='compose'&&unconfirmed));
    }finally{
      busyRef.current=false;if(mounted.current)setBusy(false);
    }
  };
  const selectScope=(next:Scope)=>{setScope(modern&&next==='all'?'waiting':next);if(modern&&stages.some(s=>s.id===next))setStage(next as Stage);setOnlyLate(false);setQuery('');setClassFilter('');setPages({});};
  const filter=query.trim().toLocaleLowerCase('ru');
  const searchHit=(...values:string[])=>!filter||values.some(v=>v.toLocaleLowerCase('ru').includes(filter));
  const assignedClasses=new Set(cards.flatMap(c=>c.rows.map(workClass)));
  const classOptions=[...data.classes.map(c=>({id:'individual:'+c.id,title:c.title||c.studentName})),...data.groups.map(c=>({id:'group:'+c.id,title:c.title}))].filter(c=>assignedClasses.has(c.id));
  const selectedClass=classOptions.some(c=>c.id===classFilter)?classFilter:'';
  const matching=cards.filter(c=>(!selectedClass||c.rows.some(r=>workClass(r)===selectedClass))&&searchHit(c.title,c.label,...c.rows.map(r=>r.name)));
  const shown=matching.filter(c=>!onlyLate||c.late>0);
  const stageItems=shown.filter(c=>c.stage===stage);
  const toggleLate=()=>{
    const next=!onlyLate;
    setOnlyLate(next);setPages({});
    if(next&&!modern&&!matching.some(c=>c.stage===stage&&c.late>0)){
      const first=stages.find(s=>matching.some(c=>c.stage===s.id&&c.late>0));
      if(first)setStage(first.id);
    }
  };
  const detail=dialog?.kind==='detail'?cards.find(c=>c.key===dialog.key):undefined;
  const selected=detail?.rows.find(r=>r.id===memberId)||detail?.rows.find(r=>r.status==='review')||detail?.rows[0];
  const structured=Boolean(selected?.source==='native'&&(selected as typeof selected & {structured?:boolean}).structured);
  const editDraft=(changes:Partial<Draft>)=>{
    if(dialog?.kind!=='compose'||busyRef.current||locked)return;
    setDialog({...dialog,draft:{...dialog.draft,...changes}});setError('');
  };
  const pageOf=<T,>(items:T[],key:string)=>items.slice(Math.min(pages[key]||0,Math.max(0,Math.ceil(items.length/limit)-1))*limit,
    (Math.min(pages[key]||0,Math.max(0,Math.ceil(items.length/limit)-1))+1)*limit);
  const pager=(total:number,key:string)=>{
    const count=Math.ceil(total/limit),page=Math.min(pages[key]||0,count-1);
    return count>1?<nav className="tdz-pager" aria-label="Страницы списка"><IconButton icon="left" label="Предыдущая страница" disabled={page===0} onClick={()=>setPages(p=>({...p,[key]:page-1}))}/><span>{page+1} / {count}</span><IconButton icon="right" label="Следующая страница" disabled={page===count-1} onClick={()=>setPages(p=>({...p,[key]:page+1}))}/></nav>:null;
  };
  const renderCard=(c:Card)=><li key={c.key} data-tas-homework-card={c.key} data-tas-surface data-stage={c.stage}>
    <button className="tas-dz-card" type="button" onClick={()=>{start({kind:'detail',key:c.key});setMemberId('');}}>
      <span className="tdz-identity"><span className="tdz-avatars" aria-hidden="true">{c.rows.slice(0,2).map(r=><span key={r.key}>{initials(r.name)}</span>)}</span><span className="tdz-person"><strong>{c.label}</strong>
        <span className="tdz-owner">{c.rows.length>1?c.rows.slice(0,2).map(r=>r.name).join(' · ')+(c.rows.length>2?` +${c.rows.length-2}`:''):c.source==='external'?(c.stage==='checked'?'Внешняя сдача':'Внешнее ДЗ'):data.students.find(s=>s.membershipId===c.rows[0]?.membershipId)?.programName||null}</span></span>
      </span>
      <span className="tdz-task"><strong>{c.title}</strong>
        {c.rows[0]?.source==='native'&&c.rows[0].prompt&&<span className="tdz-prompt">{c.rows[0].prompt.slice(0,220)}{c.rows[0].prompt.length>220?'…':''}</span>}
      </span>
      <span className="tdz-foot">
        <span className="tdz-tag">{c.stage==='review'?'На проверке':c.stage==='waiting'?'Ожидает сдачи':c.source==='external'?'Сдано':'Проверено'}</span>
        <span>{c.rows.length>1?`Сдано ${c.submitted} из ${c.rows.length}`:c.stage==='waiting'?`Срок: ${date(c.date)}`:`${c.rows[0]?.submittedAt?'Сдано':'Назначено'}: ${date(c.date)}`}</span>
        {c.late>0&&<span className="tdz-late">{c.rows.length>1?`Просрочено: ${c.late}`:'Просрочено'}</span>}
        {c.stage==='review'&&c.rows.length>1&&<span>Проверить: {c.review}</span>}
        {c.stage==='checked'&&c.rows.length===1&&c.rows[0].scorePercent!=null&&<span className="tdz-result">{c.rows[0].scorePercent}%</span>}
      </span>
      <span className="tdz-cta">{c.stage==='review'&&!readonly?'Проверить':c.stage==='checked'?'Результат':'Открыть'} <Icon name="open"/></span>
    </button>
  </li>;
  const checklist=scope==='all'||stages.some(s=>s.id===scope);
  const scopeTab=scope==='templates'||scope==='external'||scope==='history'?scope:modern?(scope==='all'?stage:scope):'all';
  const sections=(modern?[{id:'templates',label:'Наборы'},{id:'waiting',label:'Назначено'},{id:'review',label:'На проверку'},{id:'checked',label:'Проверено'},{id:'external',label:'Внешний каталог'},{id:'history',label:'История сдач'}] as const:tabs).filter(t=>(!nested||t.id==='all'||t.id==='templates')&&!(controller.restricted&&t.id==='external'));
  const templateRows=data.nativeTasks.filter(r=>searchHit(r.title,r.prompt));
  const contextAudience=contextRecipient?.recipientKind&&contextRecipient.recipientId?audiences(data,contextRecipient.recipientKind).find(a=>a.id===contextRecipient.recipientId):undefined;
  const contextProgram=context?.programId??contextAudience?.programId;
  const contextLabel=context?.label??contextAudience?.label;
  const currentSets=(data.nativeTasks as SavedBankSet[]).filter(r=>r.isCurrent!==false&&r.structured&&(!contextFilter||!contextProgram||r.programId===contextProgram));
  const activeSet=dialog?.kind==='compose'&&dialog.draft.mode==='template'?(data.nativeTasks as SavedBankSet[]).find(t=>t.id===dialog.draft.selectedId&&t.structured):undefined;
  const closeEditor=()=>{setEditor(null);setEditorDirty(false);requestAnimationFrame(()=>mainAction.current?.focus({preventScroll:true}));};
  const catalogRows=data.catalog.filter(r=>searchHit(r.name,String(r.taskNumber)));
  const nativeHistory=cards.flatMap(c=>c.source==='native'?c.rows.filter(r=>r.submittedAt&&searchHit(r.name,c.title)).map(r=>({card:c,row:r})):[]).sort((a,b)=>(b.row.submittedAt??'').localeCompare(a.row.submittedAt??''));
  const history=data.submissions.filter(r=>searchHit(data.students.find(s=>s.membershipId===r.membershipId)?.studentName??'Ученик',
    data.assignments.find(a=>a.id===r.assignmentId)?.name??'Внешнее ДЗ'));
  const loadError=(resources:string[])=>unavailable.some(k=>resources.includes(k))?<p role="alert" className="tdz-msg" data-tas-read-state="error">Не удалось загрузить часть данных. <button type="button" onClick={()=>void controller.refresh()}>Повторить</button></p>:null;
  if(editor)return <div className="tas-dz tas-dz-editor-wrapper" data-tas-react-teacher-homework><SavedSetEditor key={editor.kind+('source' in editor?editor.source.id:'')} context={contextFilter&&editor.kind==='create'?{...context,programId:contextProgram}:null} controller={controller} intent={editor} onClose={closeEditor} onSaved={saved=>{closeEditor();selectScope('templates');setNotice('Набор сохранён.');}} onAssign={saved=>{closeEditor();begin(saved.id);}} onIntent={setEditor} onDirty={setEditorDirty} onBusy={editorBusy}/></div>;
  return <div ref={root} className="tas-dz" data-tas-react-teacher-homework>
    {!templateOnly&&<>
    <header className="tdz-head"><div><ChapterTitle icon="navHomework" tone="review">{nested?'ДЗ занятия':'Домашние задания'}</ChapterTitle></div>
      {!readonly&&<button ref={mainAction} className="tdz-primary" type="button" disabled={status==='loading'} onClick={()=>modern?setEditor({kind:'create'}):begin()}>{modern?' + Создать набор':'Назначить ДЗ'}</button>}</header>
    <RouteTabs prefix={tabPrefix} tabs={sections} active={scopeTab} select={selectScope} label="Разделы домашних заданий" className="tdz-tabs"/>
    {sections.map(t=><RouteTabPanel key={t.id} prefix={tabPrefix} tab={t.id} active={t.id===scopeTab} className="tdz-panel">
    {t.id===scopeTab&&<>
    {status==='ready'&&checklist&&!modern&&<nav className="tas-dz-stage-tabs" aria-label="Этапы сдачи">
        {stages.map(s=><button type="button" key={s.id} data-stage={s.id} aria-pressed={stage===s.id} aria-controls="tas-dz-current-stage" onClick={()=>setStage(s.id)}>
          <span className="tdz-icon"><Icon name={stageIcons[s.id]}/></span><span className="tdz-label"><strong>{s.name}</strong></span><span className="tdz-count" aria-label={`Назначений: ${shown.filter(c=>c.stage===s.id).length}`}>{shown.filter(c=>c.stage===s.id).length}</span>
        </button>)}
      </nav>}
    <div ref={floatingFilters.anchor} onKeyDown={floatingFilters.onKeyDown} className="tdz-toolbar tas-filter-anchor"><RouteSearch aria-label="Поиск" value={query} placeholder={modern&&scope==='templates'?'Название набора или программа':'Ученик или задание'} onChange={e=>{setQuery(e.currentTarget.value);setPages({});}}/>
      {checklist&&<button ref={floatingFilters.toggle} type="button" className="tas-dz-filter-toggle" aria-expanded={mobileFilters} aria-controls={mobileFilterId} onClick={()=>setMobileFilters(v=>!v)}>Фильтры{onlyLate||selectedClass?' •':''}</button>}
      <div id={mobileFilterId} className="tdz-filters tas-filter-float" data-expanded={mobileFilters}>
      {checklist&&!nested&&classOptions.length>0&&<label className="tdz-class"><TasSelect aria-label="Класс" value={selectedClass} onChange={e=>{setClassFilter(e.currentTarget.value);setPages({});}}><option value="">Все классы</option>{classOptions.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</TasSelect></label>}
      {checklist&&<button type="button" aria-pressed={onlyLate} onClick={toggleLate}>Только просроченные{status==='ready'&&<span className="tas-dz-filter-count" aria-hidden="true"> {matching.reduce((n,c)=>n+c.late,0)}</span>}</button>}
      </div>
    </div>
    {status==='ready'&&!nested&&!controller.restricted&&(scope==='all'||modern&&scope==='waiting')&&<details className="tdz-actions" open={adminExpanded} onToggle={e=>setAdminExpanded(e.currentTarget.open)}><summary>Дополнительные действия</summary>
      <div className="tas-dz-form-actions"><button type="button" onClick={()=>beginAdmin('template')}>Создать шаблон</button>
      <button type="button" onClick={()=>beginAdmin('native-bulk')}>Назначить встроенное ДЗ ученикам</button>
      <button type="button" onClick={()=>beginAdmin('external-bulk')}>Назначить внешнее ДЗ ученикам</button></div></details>}
    {notice&&<p role="status" className="tdz-msg" data-tas-read-state={noticeReadState(notice)}>{notice}</p>}
    {status==='loading'&&<p role="status" className="tdz-msg" data-tas-read-state="loading">Загружаем задания…</p>}
    {status==='error'&&<p role="alert" className="tdz-msg" data-tas-read-state="error">Не удалось загрузить задания. <button type="button" onClick={()=>void controller.refresh()}>Повторить</button></p>}
    {status==='ready'&&checklist&&<>
      <section ref={panelRef} id="tas-dz-current-stage" className="tas-dz-stage" data-stage={stage} aria-labelledby="tas-dz-stage-title">
        <h2 id="tas-dz-stage-title" className="tdz-sr-only">{stageTitles[stage]}</h2>{stage==='review'&&stageItems.some(c=>c.review>1)&&<p className="tdz-feed-count">Ответов к проверке: {stageItems.reduce((n,c)=>n+c.review,0)}</p>}
        {stageItems.length?<ul>{pageOf(stageItems,stage).map(renderCard)}</ul>:
          <div className="tdz-empty" data-tas-read-state="empty"><p>{filter||onlyLate||selectedClass?'Нет заданий по выбранным фильтрам':stage==='review'?'Нет работ, ожидающих проверки':stage==='waiting'?'Нет назначений, ожидающих сдачи':'Проверенных работ пока нет'}</p>{filter||onlyLate||selectedClass?<button type="button" onClick={()=>{setQuery('');setOnlyLate(false);setClassFilter('');setPages({});}}>Сбросить фильтры</button>:stage==='waiting'&&!readonly?<button type="button" onClick={()=>begin()}>Назначить задание</button>:null}</div>}
        {pager(stageItems.length,stage)}
      </section>
      <details className="tdz-limits"><summary>О фильтрах и счётчиках</summary><p>Счётчики этапов — назначения, не ответы: групповое назначение считается один раз. Просроченные — отдельные несданные работы учеников. {nested?'Показаны до 300 последних назначений занятия.':'Показаны до 300 последних заданий учеников и внешние ДЗ. Фильтр класса учитывает только назначения через выбранный класс. Внешние сдачи не требуют ручной проверки.'}</p></details>
    </>}
    {modern&&scope==='templates'&&contextLabel&&contextFilter&&<div className="tse-context-banner"><strong>{contextLabel}</strong><button type="button" onClick={()=>{setContextFilter(false);setContextRecipient(null);}}>Все наборы</button></div>}
    {status==='ready'&&scope==='templates'&&modern&&<SavedSetCatalog panelRef={panelRef} sets={currentSets} all={data.nativeTasks as SavedBankSet[]} programs={data.programs} filter={filter} pageOf={pageOf} pager={pager} versions={versions} setVersions={setVersions} onIntent={setEditor} onAssign={r=>begin(r.id)} onLegacy={()=>beginAdmin('template')} onOneOff={mode=>{start({kind:'compose',draft:{...newDraft({recipientKind:controller.restricted?'individual':'student'}),mode}})}} onLegacyRubric={r=>start({kind:'rubric',taskId:r.id})} assistant={Boolean(controller.assistant)} restricted={controller.restricted} loadError={loadError(['nativeTasks'])}/>}
    {status==='ready'&&scope==='templates'&&!modern&&<section ref={panelRef} data-tas-surface className="tas-dz-list">
      <div className="tdz-feed-head"><h2 className="tdz-sr-only">Шаблоны заданий</h2>{!nested&&!controller.restricted&&<button type="button" onClick={()=>beginAdmin('template')}>Создать шаблон</button>}</div>{loadError(['nativeTasks'])}
      {pageOf(templateRows,'templates').map(r=><article key={r.id}><div><strong>{r.title}</strong><p>{r.prompt.slice(0,160)}{r.prompt.length>160?'…':''}</p></div>{!readonly&&<div className="tas-dz-form-actions">{controller.assistant&&<button type="button" onClick={()=>start({kind:'rubric',taskId:r.id})}>Критерии проверки</button>}<button type="button" onClick={()=>begin(r.id)}>Назначить</button></div>}</article>)}
      {!templateRows.length&&!unavailable.includes('nativeTasks')&&<p className="tdz-empty" data-tas-read-state="empty">Нет подходящих шаблонов.</p>}{pager(templateRows.length,'templates')}
    </section>}
    {status==='ready'&&scope==='external'&&<section ref={panelRef} data-tas-surface className="tas-dz-list">
      <div className="tdz-feed-head"><h2 className="tdz-sr-only">Внешний каталог</h2><button type="button" onClick={()=>beginAdmin('catalog')}>Добавить внешнюю работу</button></div>{loadError(['catalog'])}
      {pageOf(catalogRows,'external').map(r=><article key={r.id}><div><strong>{r.name}</strong><p>Задание №{r.taskNumber}</p>{safeExternal(r.url)&&<a href={safeExternal(r.url)} target="_blank" rel="noopener noreferrer">Открыть материал ↗</a>}</div>{r.isActive&&<button type="button" onClick={()=>begin(r.id,'external')}>Назначить</button>}</article>)}
      {!catalogRows.length&&!unavailable.includes('catalog')&&<p className="tdz-empty" data-tas-read-state="empty">Нет подходящих внешних работ.</p>}{pager(catalogRows.length,'external')}
    </section>}
    {status==='ready'&&scope==='history'&&<section ref={panelRef} data-tas-surface className="tas-dz-list">
      <h2 className="tdz-sr-only">История внешних сдач</h2>{loadError(['submissions'])}
      {pageOf(nativeHistory,'native-history').map(({card,row})=><article key={row.id}><div><strong>{card.title}</strong><p>{row.name} · {date(row.submittedAt)} · {rowStates[row.status]}</p></div><button type="button" onClick={()=>{start({kind:'detail',key:card.key});setMemberId(row.id);}}>{row.scorePercent==null?'Проверить':row.scorePercent+'%'}</button></article>)}{pager(nativeHistory.length,'native-history')}
      {pageOf(history,'history').map(r=><article key={r.id}><div><strong>{data.assignments.find(a=>a.id===r.assignmentId)?.name||'Внешнее ДЗ'}</strong>
        <p>{data.students.find(s=>s.membershipId===r.membershipId)?.studentName||'Ученик'} · {date(r.completedAt)}{r.isLate?' · с опозданием':''}</p></div><strong>{r.scorePercent}%</strong></article>)}
      {!nativeHistory.length&&!history.length&&!unavailable.includes('submissions')&&<p className="tdz-empty" data-tas-read-state="empty">Сдач пока нет.</p>}{pager(history.length,'history')}
    </section>}
    </>}
    </RouteTabPanel>)}
    </>}
    {templateOnly&&!dialog&&<Drawer close={close} busy={false} label="Создать шаблон">{status==='error'?<p role="alert" data-tas-read-state="error">Не удалось загрузить список программ. <button type="button" onClick={()=>void controller.refresh()}>Повторить</button></p>:<p role="status" data-tas-read-state="loading">Загружаем форму…</p>}</Drawer>}
    {dialog?.kind==='direct'&&controller.workRequest&&controller.bankTransport&&<Drawer close={close} busy={busy} label="Домашнее задание" wide>
      {notice&&<p role="status">{notice}</p>}
      <NativeHomeworkReview key={dialog.id} id={dialog.id} request={controller.workRequest} transport={controller.bankTransport} readonly={readonly||dialog.readonly} showTitle onDirty={setReviewDirty} onSaved={()=>void controller.refreshStructured()} attachments={controller.attachments?<TeacherHomeworkAttachment assignmentId={dialog.id} transport={controller.attachments}/>:null} onBusy={value=>{busyRef.current=value;setBusy(value);}}/>
    </Drawer>}
    {dialog?.kind==='detail'&&<Drawer close={close} busy={busy} label="Домашнее задание" wide={structured}>
      {error&&<p role="alert" className="tdz-msg">{error}</p>}
      {notice&&<p role="status" className="tdz-msg" data-tas-read-state={noticeReadState(notice)}>{notice}</p>}
      {selected&&detail?<><h3>{detail.title}</h3>
        {detail.rows.length>1?<label><span>Ученик</span><TasSelect value={selected.id} disabled={busy||locked||reviewDirty}
          onChange={e=>{setMemberId(e.currentTarget.value);setGradeScore('');setFeedback('');setGradeReview(null);setError('');}}>
          {detail.rows.map(r=><option key={r.id} value={r.id}>{r.name} · {rowStates[r.status]}</option>)}</TasSelect></label>:<p>{selected.name}</p>}
        <p><strong>{rowStates[selected.status]}</strong>{selected.completedLate?' · Сдано с опозданием':''}</p>
        <p className="tdz-dim">Срок: {date(selected.deadlineAt)}</p>
        {selected.source==='native'&&structured?controller.workRequest&&controller.bankTransport?<NativeHomeworkReview key={selected.id} id={selected.id} request={controller.workRequest} transport={controller.bankTransport} readonly={readonly} onSaved={()=>void controller.refreshStructured()} onDirty={setReviewDirty} attachments={controller.attachments&&selected.submittedAt?<TeacherHomeworkAttachment key={selected.id} assignmentId={selected.id} transport={controller.attachments}/>:null} onBusy={value=>{busyRef.current=value;setBusy(value);}}/>:<p role="alert">Проверка структурированной работы недоступна.</p>:selected.source==='native'?<>
          <h4>Условие</h4><p className={workTextClass}>{selected.prompt}</p>
          {selected.submittedAt&&<><h4>Ответ ученика</h4><p className={workTextClass}>{selected.answer||'Текст ответа не добавлен.'}</p>{controller.attachments&&<TeacherHomeworkAttachment key={selected.id} assignmentId={selected.id} transport={controller.attachments}/>}</>}
          {(selected.status==='review'&&!readonly||selected.status==='checked'&&!!selected.answer?.trim())&&controller.assistant&&<NumericReviewPanel key={selected.id+':'+selected.status} api={controller.assistant} assignmentId={selected.id} historical={selected.status==='checked'} disabled={busy||locked||readonly||selected.status==='checked'||!selected.answer?.trim()}
           choice={gradeReview}
           onUse={job=>{
            const evidence=job.evidence;
            if(!evidence||evidence.suggestedScorePercent===null)return;
            setGradeScore(String(evidence.suggestedScorePercent));setFeedback(reviewFeedback(evidence));setGradeReview({assignmentId:selected.id,evaluationId:job.id,proposedScore:evidence.suggestedScorePercent,use:'applied'});setError('');
           }}
           onReject={job=>{
            if(!job.evidence)return;
            if(gradeReview?.evaluationId===job.id&&gradeReview.use==='applied'&&gradeScore===String(job.evidence.suggestedScorePercent)&&feedback===reviewFeedback(job.evidence)){
             setGradeScore('');setFeedback('');
            }
            setGradeReview({assignmentId:selected.id,evaluationId:job.id,proposedScore:job.evidence.suggestedScorePercent,use:'rejected'});setError('');
           }}/>}
          {selected.status==='review'&&!readonly&&<form className="tas-dz-form" onSubmit={(e)=>{
            e.preventDefault();try{gradeValue(gradeScore,feedback);}catch(cause){setError((cause as Error).message);return;}
            const review=gradeReview?.assignmentId===selected.id?{evaluationId:gradeReview.evaluationId,decision:gradeReview.use==='applied'&&Number(gradeScore)===gradeReview.proposedScore?'accepted' as const:'overridden' as const}:undefined;
            void write(()=>controller.grade(selected.id,gradeScore,feedback,review),'Оценка сохранена.',()=>{setGradeScore('');setFeedback('');setGradeReview(null);setMemberId(selected.id);});
          }}>
            <label><span>Оценка, %</span><input required type="number" inputMode="numeric" min="0" max="100" step="1" value={gradeScore}
              disabled={busy||locked} onChange={e=>{setGradeScore(e.currentTarget.value);}}/></label>
            <label><span>Комментарий</span><textarea rows={3} maxLength={2000} value={feedback} disabled={busy||locked} onChange={e=>{setFeedback(e.currentTarget.value);}}/></label>
            <div className="tas-dz-form-actions tdz-grade-actions"><button type="button" disabled={busy||locked} onClick={()=>{setGradeScore('');setFeedback('');setGradeReview(null);setError('');}}>Сбросить</button>
              <button type="submit" className="tdz-primary" disabled={busy}>{busy?'Сохраняем…':locked?'Повторить проверку':'Сохранить оценку'}</button></div>
          </form>}
          {selected.scorePercent!=null&&<div className="tdz-grade"><strong>{selected.scorePercent}%</strong>{selected.teacherFeedback&&<p className={workTextClass}>{selected.teacherFeedback}</p>}</div>}
        </>:<p>Внешняя работа. Её результат доступен в истории, ручная проверка не нужна. {safeExternal(selected.url)&&<a href={safeExternal(selected.url)} target="_blank" rel="noopener noreferrer">Открыть материал ↗</a>}</p>}
      </>:<p role="status" data-tas-read-state={status==='loading'?'loading':undefined}>{status==='loading'?'Обновляем ответ…':'Ответ недоступен. Проверьте последние назначения.'}</p>}
    </Drawer>}
    {dialog?.kind==='rubric'&&controller.assistant&&<Drawer close={close} busy={busy||unconfirmed} label="Критерии проверки">
     <NumericRubricEditor key={dialog.taskId} api={controller.assistant} taskId={dialog.taskId} title={data.nativeTasks.find(row=>row.id===dialog.taskId)?.title??'Шаблон'}
      onBusy={value=>{busyRef.current=value;setBusy(value);}} onUnconfirmed={setUnconfirmed}/>
    </Drawer>}
    {dialog?.kind==='compose'&&<Drawer close={close} busy={busy} label="Назначить ДЗ" compose wide={dialog.draft.mode==='bank'}>
      {error&&<p role="alert" className="tdz-msg">{error}</p>}
      {loadError(['students','groups','classes','nativeTasks','catalog'])}
      {activeSet?<AssignSavedSet key={dialog.draft.id} source={activeSet} draft={dialog.draft} controller={controller} cancel={close} disabled={busy||locked} busy={busy} retry={locked} edit={editDraft} submit={e=>{e.preventDefault();void write(()=>controller.dispatch(dialog.draft),'ДЗ назначено.',()=>{setDialog(null);selectScope('all');setStage('waiting');requestAnimationFrame(()=>mainAction.current?.focus());});}}/>:<Compose key={dialog.draft.id} draft={dialog.draft} controller={controller} disabled={busy||locked} busy={busy} retry={locked} edit={editDraft}
        submit={e=>{e.preventDefault();void write(()=>controller.dispatch(dialog.draft),'ДЗ назначено.',()=>{setDialog(null);selectScope('all');setStage('waiting');requestAnimationFrame(()=>mainAction.current?.focus());});}}/>}
    </Drawer>}
    {dialog?.kind==='admin'&&!controller.restricted&&<Drawer close={close} busy={busy} label={adminTitles[dialog.draft.kind]}>
      {error&&<p role="alert" className="tdz-msg">{error}</p>}
      <AdminForm draft={dialog.draft} data={data} assistant={controller.assistant} busy={busy} locked={locked}
        update={draft=>{setDialog({kind:'admin',draft});setError('');}}
        submit={e=>{
          e.preventDefault();
          const draft=dialog.draft;
          const message=draft.kind==='template'?'Шаблон создан.':draft.kind==='catalog'?'Работа добавлена в каталог.':'ДЗ назначено.';
          void write(()=>controller.runAdmin(draft),message,()=>{setDialog(null);if(templateOnly){onTemplateDone?.(true);return;}if(draft.kind==='catalog')selectScope('external');else if(draft.kind==='template')selectScope('templates');else selectScope('all');requestAnimationFrame(()=>mainAction.current?.focus({preventScroll:true}));});
        }}/>
    </Drawer>}
  </div>;
}

function Compose({draft,controller,disabled,busy,retry,edit,submit}:{
  draft:Draft;controller:TeacherHomeworkController;disabled:boolean;busy:boolean;retry:boolean;edit:(delta:Partial<Draft>)=>void;submit:(e:FormEvent)=>void;
}){
  const [validation,setValidation]=useState(''),[bankPending,setBankPending]=useState(false),[mobilePane,setMobilePane]=useState<'bank'|'selection'>('bank');
  const touched=useRef(false),heading=useRef<HTMLHeadingElement>(null);
  const {data}=controller.getSnapshot();
  const options=audiences(data,draft.recipientKind);
  const scoped=controller.lesson;
  const scopedPupils=scoped?lessonAudience(data,scoped):[];
  const recipient=draftRecipient(data,draft,scoped);
  const tasks=draft.mode==='external'
    ?data.catalog.filter(t=>t.isActive&&t.programId===recipient?.programId).map(t=>({id:t.id,label:t.name,prompt:'',structured:false}))
    :(data.nativeTasks as SavedBankSet[]).filter(t=>t.programId===recipient?.programId&&(t.isCurrent!==false||t.id===draft.selectedId)).map(t=>({id:t.id,label:t.title,prompt:t.prompt,structured:Boolean(t.structured)}));
  const chosen=tasks.find(t=>t.id===draft.selectedId);
  const correctRecipient=Boolean(recipient&&!recipient.disabled);
  const initialStep=():1|2|3=>{
    try{const target=validateComposeRecipient(data,draft,controller.restricted,scoped);
      if(draft.mode==='new'||!draft.selectedId)return 2;
      try{validateComposeContent(data,draft,target);return 3;}catch{return 2;}
    }catch{return 1;}
  };
  const [step,setStep]=useState<1|2|3>(initialStep);
  // A contextual template may arrive after the initial feed. Never auto-advance after user input.
  useEffect(()=>{if(!touched.current&&!retry){const next=initialStep();if(next>step)setStep(next);}},[data,step,retry]);
  useEffect(()=>{heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'nearest'});},[step]);
  const change=(delta:Partial<Draft>)=>{touched.current=true;setValidation('');edit(delta);};
  const goBack=()=>{if(disabled||step===1||step===2&&bankPending)return;touched.current=true;setValidation('');setStep(step===3?2:1);};
  const advance=(event:FormEvent)=>{
    event.preventDefault();if(busy||step===2&&bankPending)return;
    touched.current=true;setValidation('');
    // A locked final retry must use the unchanged fingerprint and let the existing controller
    // resolve partial/unknown writes; it must not be redirected to editable steps.
    if(retry&&step===3){submit(event);return;}
    try{
      const target=validateComposeRecipient(data,draft,controller.restricted,scoped);
      if(step===1){setStep(2);return;}
      validateComposeContent(data,draft,target);
      if(step===2){setStep(3);return;}
      if(![24,48,72].includes(draft.deadlineHours))throw Error('Выберите срок сдачи.');
      deadlinePayload(draft,Date.now(),draft.mode==='bank'||Boolean(chosen?.structured));submit(event);
    }catch(cause){setValidation(cause instanceof Error?cause.message:'Проверьте данные задания.');}
  };
  const stepNames=['Получатели','Задание','Срок и проверка'],progressNames=['Кому','Задание','Срок'];
  const memberNames=recipient?.memberIds.map(id=>data.students.find(p=>p.membershipId===id)?.studentName??'Ученик')??[];
  const taskTitle=draft.mode==='new'||draft.mode==='bank'?draft.title.trim():chosen?.label;
  return <form className={"tas-dz-form tdz-compose"+(draft.mode==='bank'?' tdz-compose-bank':'')} data-dz-step={step} onSubmit={advance}>
    <ol className="tdz-steps" role="list" aria-label="Шаги назначения">{progressNames.map((name,i)=><li key={name} aria-current={step===i+1?'step':undefined}>{step===i+1?<strong>{i+1}. {name}</strong>:i+1+'. '+name}</li>)}</ol>
    <h3 className="tdz-sr-only" ref={heading} tabIndex={-1}>{step}. {stepNames[step-1]}</h3>
    {validation&&<p role="alert" className="tdz-msg">{validation}</p>}
    {step===1&&<fieldset disabled={disabled}>
      <legend className="tdz-sr-only">Для кого</legend>
      {scoped?<>{scopedPupils.map(pupil=><label key={pupil.membershipId} className="tdz-scope"><input type="checkbox" checked={(draft.lessonMemberIds??[]).includes(pupil.membershipId)}
        onChange={event=>change({lessonMemberIds:event.currentTarget.checked?[...(draft.lessonMemberIds??[]),pupil.membershipId]:(draft.lessonMemberIds??[]).filter(id=>id!==pupil.membershipId)})}/>{pupil.studentName}</label>)}
        {!scopedPupils.length&&<p>Нет доступных участников занятия.</p>}
        {(draft.lessonMemberIds?.length??0)>0&&!correctRecipient&&<p className="tdz-dim">Выберите участников одной программы.</p>}</>:<>
      <FormChoices<RecipientKind> label="Тип получателя" value={draft.recipientKind} options={controller.restricted?[['individual','Индив. класс'],['group','Группа']]:[['student','Ученик'],['individual','Индив. класс'],['group','Группа']]} onChange={recipientKind=>change({recipientKind,recipientId:''})}/>
      <label><span>Получатель</span><TasSelect aria-label="Получатель" required value={draft.recipientId} onChange={e=>change({recipientId:e.currentTarget.value})}>
        <option value="">Выберите получателя</option>{options.map(r=><option key={r.id} value={r.id} disabled={r.disabled}>{r.label}{r.reason?' · '+r.reason:''}</option>)}
      </TasSelect></label></>}
    </fieldset>}
    {step>=2&&<fieldset className="tdz-compose-content" hidden={step!==2} disabled={disabled||step!==2}>
      <legend className="tdz-sr-only">Содержание</legend>
      <div className="tdz-compose-content-head"><label><span>Источник задания</span><TasSelect value={draft.mode} onChange={e=>change({mode:e.currentTarget.value as Draft['mode'],selectedId:'',rubricVersion:null})}>
        {controller.bankTransport&&<option value="bank">Из банка задач</option>}<option value="new">Новое задание</option><option value="template">Из шаблона</option>{!scoped&&!controller.restricted&&<option value="external">Из внешнего каталога</option>}
      </TasSelect></label>
      {draft.mode==='bank'&&controller.bankTransport&&<label><span>Название задания</span><input required maxLength={200} placeholder="Название задания" value={draft.title} onChange={e=>change({title:e.currentTarget.value})}/></label>}</div>
      {draft.mode==='bank'&&controller.bankTransport?<>
        <NativeBankBuilder mobilePane={mobilePane} onMobilePane={setMobilePane} onPendingChange={setBankPending} transport={controller.bankTransport} items={draft.bankItems??[]} onChange={(bankItems,bankPoints)=>change({bankItems,...(bankPoints?{bankPoints}:{})})} points={draft.bankPoints??{}} onPoints={bankPoints=>change({bankPoints})} programName={data.programs.find(p=>p.id===recipient?.programId)?.displayName}/>
      </>:draft.mode==='new'?<>
        <label><span>Название задания</span><input required maxLength={200} value={draft.title} onChange={e=>change({title:e.currentTarget.value})}/></label>
        {draft.tasks.map((t,i)=><div className="tdz-block" key={i}>
          <label><span>Условие {draft.tasks.length>1?i+1:''}</span><textarea aria-label={draft.tasks.length>1?'Условие '+(i+1):'Условие'} required maxLength={10000} rows={4} value={t.prompt}
            onChange={e=>change({tasks:draft.tasks.map((item,k)=>k===i?{...item,prompt:e.currentTarget.value}:item)})}/></label>
          {t.links.map((v,j)=><label key={j}><span>Ссылка на материал{t.links.length>1?' '+(j+1):''} (необязательно)</span>
            <input type="url" maxLength={2048} value={v} onChange={e=>change({tasks:draft.tasks.map((item,k)=>k===i?{...item,links:item.links.map((link,n)=>n===j?e.currentTarget.value:link)}:item)})}/></label>)}
          <div className="tas-dz-form-actions">{t.links.length<10&&<button type="button" onClick={()=>change({tasks:draft.tasks.map((item,k)=>k===i?{...item,links:[...item.links,'']}:item)})}>Добавить ссылку</button>}
            {i>0&&<button type="button" onClick={()=>change({tasks:draft.tasks.filter((_,k)=>k!==i)})}>Убрать условие {i+1}</button>}</div>
        </div>)}
        {draft.tasks.length<20&&<button type="button" onClick={()=>change({tasks:[...draft.tasks,{prompt:'',links:['']}]})}>Добавить условие</button>}
        <p className="tdz-dim">Условия и ссылки сохраняются как один шаблон. Ученик отправляет один ответ.</p>
      </>:<><label><span>{draft.mode==='template'?'Шаблон':'Внешняя работа'}</span><TasSelect aria-label={draft.mode==='template'?'Шаблон':'Внешняя работа'} required value={chosen?.id||''} onChange={e=>change({selectedId:e.currentTarget.value,rubricVersion:null})}>
        <option value="">Выберите работу</option>{tasks.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
      </TasSelect></label>{!tasks.length&&<p className="tdz-dim">Для этой программы пока нет подходящих работ.</p>}{chosen?.prompt&&<p className={workTextClass}>{chosen.prompt}</p>}</>}
    </fieldset>}
    {step===3&&<fieldset className="tdz-compose-settings" disabled={disabled}>
      <legend className="tdz-sr-only">Проверьте назначение</legend>
      <div className="tdz-compose-review"><div className="tdz-block" role="group" aria-label="Получатели"><strong>{recipient?.label??'Получатель недоступен'}</strong>
        <span>Участников: {recipient?.memberIds.length??0}</span>
        {memberNames.length>3?<details><summary>Список участников</summary><ul>{memberNames.map((name,i)=><li key={recipient!.memberIds[i]}>{name}</li>)}</ul></details>:memberNames.length>0&&!(memberNames.length===1&&memberNames[0]===recipient?.label)&&<p>{memberNames.join(', ')}</p>}
      </div>
      <div className="tdz-block" role="group" aria-label="Задание"><strong>{taskTitle||'Задание недоступно'}</strong><span>{draft.mode==='new'?'Новое задание · условий: '+draft.tasks.length:draft.mode==='bank'?'Из банка задач · '+(draft.bankItems?.length??0)+' заданий · '+(draft.bankItems??[]).reduce((n,t)=>n+(draft.bankPoints?.[t.id]??1),0)+' баллов':draft.mode==='template'?'Из шаблона':'Из внешнего каталога'}</span>
        {draft.mode==='new'?<details><summary>Просмотреть условия</summary>{draft.tasks.map((t,i)=><div key={i}><p className={workTextClass}>{t.prompt}</p>{t.links.filter(x=>x.trim()).map((link,j)=><p key={j} className="tdz-dim">{link}</p>)}</div>)}</details>:chosen?.prompt&&<details><summary>Просмотреть условие</summary><p className={workTextClass}>{chosen.prompt}</p></details>}
      </div>
      </div>
      {!retry&&!correctRecipient&&<p role="status">Получатель изменился. Вернитесь к первому шагу.</p>}
      {!retry&&draft.mode!=='new'&&draft.mode!=='bank'&&!chosen&&<p role="status">Выберите доступное задание на предыдущем шаге.</p>}
      {draft.mode==='template'&&chosen&&!chosen.structured&&controller.assistant&&<NumericRubricChoice key={chosen.id} api={controller.assistant} taskId={chosen.id} value={draft.rubricVersion} onChange={rubricVersion=>change({rubricVersion})}/>}
      <div className="tdz-compose-deadline"><div><strong>Срок сдачи</strong><FormChoices label="Срок сдачи" value={draft.deadlineHours} options={deadlines} onChange={deadlineHours=>change({deadlineHours,deadlineAtLocal:undefined})}/></div>
      {draft.mode==='bank'&&<label><span>Или точная дата и время</span><input type="datetime-local" value={draft.deadlineAtLocal??''} min={localDate()} onChange={e=>change({deadlineAtLocal:e.currentTarget.value})}/></label>}</div>
      {draft.mode==='bank'&&<>
      <div className="tdz-compose-policy"><label><span>Когда показать решения</span><TasSelect value={(draft.policy??defaultPolicy).reveal} onChange={e=>change({policy:{...defaultPolicy,...draft.policy,reveal:e.currentTarget.value as typeof defaultPolicy.reveal}})}><option value="afterSubmission">После сдачи</option><option value="afterGrading">После проверки</option><option value="afterDeadline">После срока</option><option value="never">Не показывать</option></TasSelect></label>
      {(recipient?.memberIds.length??0)>1&&<label><span>Вариант для группы</span><TasSelect value={draft.variantMode??'same'} onChange={e=>change({variantMode:e.currentTarget.value as 'same'|'equivalent'})}><option value="same">Одинаковый для всех</option><option value="equivalent">Персональные равнозначные варианты</option></TasSelect></label>}</div>
      <details className="tdz-compose-extras"><summary>Дополнительные настройки{draft.policy?.timerMinutes?` · ${draft.policy.timerMinutes} мин`: ''}{(draft.policy??defaultPolicy).allowLate!==defaultPolicy.allowLate?' · срок изменён':''}{(draft.policy??defaultPolicy).allowResubmission!==defaultPolicy.allowResubmission?' · повторная сдача':''}</summary><div>
      <label><span>Таймер, минут (необязательно)</span><input type="number" min={1} max={600} onInvalid={event=>{const disclosure=event.currentTarget.closest('details');if(disclosure)disclosure.open=true;}} value={draft.policy?.timerMinutes??''} onChange={e=>change({policy:{...defaultPolicy,...draft.policy,timerMinutes:e.currentTarget.value?Number(e.currentTarget.value):undefined}})}/></label>
      <label className="tdz-scope"><input type="checkbox" checked={(draft.policy??defaultPolicy).allowLate} onChange={e=>change({policy:{...defaultPolicy,...draft.policy,allowLate:e.currentTarget.checked}})}/>Разрешить сдачу после срока</label>
      <label className="tdz-scope"><input type="checkbox" checked={(draft.policy??defaultPolicy).allowResubmission} onChange={e=>change({policy:{...defaultPolicy,...draft.policy,allowResubmission:e.currentTarget.checked}})}/>Разрешать повторную сдачу по решению учителя</label>
      </div></details>
      </>}
    </fieldset>}
    <div className="tas-dz-form-actions tdz-wizard-actions">
      {step===2&&draft.mode==='bank'&&<button type="button" className="tdz-compose-footer-count" aria-live="polite" onClick={event=>{const form=event.currentTarget.closest('form');const narrow=window.matchMedia('(max-width:850px)').matches;const next=narrow&&mobilePane==='selection'?'bank':'selection';if(narrow)setMobilePane(next);requestAnimationFrame(()=>{const target=form?.querySelector<HTMLElement>(next==='selection'?'[data-tas-selected-pins]':'.tdz-native-bank');target?.focus({preventScroll:true});});}}><span className="tdz-compose-count-desktop">Выбрано: {draft.bankItems?.length??0}</span><span className="tdz-compose-count-mobile">{mobilePane==='selection'?'К заданиям':'Выбрано: '+(draft.bankItems?.length??0)}</span></button>}
      {step>1&&<button type="button" disabled={disabled||step===2&&bankPending} onClick={goBack}>Назад</button>}
      <button type="submit" className="tdz-primary" disabled={busy||step===1&&!correctRecipient||step===2&&draft.mode==='bank'&&(bankPending||!(draft.bankItems?.length))||step===3&&(!correctRecipient||!retry&&draft.mode!=='new'&&draft.mode!=='bank'&&!chosen)}>
        {busy?'Отправляем…':retry?'Повторить отправку':step===1?'Далее: задание':step===2?'Далее: срок':draft.mode==='new'||draft.mode==='bank'?'Создать и назначить':'Назначить ДЗ'}
      </button>
    </div>
  </form>;
}


function AdminForm({draft,data,assistant,busy,locked,update,submit}:{
  draft:AdminDraft;data:ReturnType<TeacherHomeworkController['getSnapshot']>['data'];assistant?:NumericReviewApi;busy:boolean;locked:boolean;
  update:(draft:AdminDraft)=>void;submit:(event:FormEvent)=>void;
}){
  const [query,setQuery]=useState('');
  const program=(d:Extract<AdminDraft,{kind:'catalog'|'template'}>)=><label><span>Программа</span>
    <TasSelect aria-label="Программа" required value={d.programId} onChange={e=>update({...d,programId:e.currentTarget.value})}><option value="">Выберите программу</option>
      {data.programs.map(p=><option key={p.id} value={p.id}>{p.displayName}</option>)}</TasSelect></label>;
  let inputs:ReactNode, canSubmit=true;
  if(draft.kind==='catalog'){
    inputs=<>{program(draft)}
      <label><span>Номер задания</span><input type="number" step={1} min={1} max={1000} required value={draft.taskNumber} onChange={e=>update({...draft,taskNumber:e.currentTarget.value})}/></label>
      <label><span>Название</span><input required maxLength={200} value={draft.name} onChange={e=>update({...draft,name:e.currentTarget.value})}/></label>
      <label><span>Ссылка на готовую работу (HTTPS)</span><input type="url" required maxLength={2048} pattern="https://.*" value={draft.url} onChange={e=>update({...draft,url:e.currentTarget.value})}/></label></>;
  }else if(draft.kind==='template'){
    inputs=<>{program(draft)}
      <label><span>Название</span><input required maxLength={200} value={draft.title} onChange={e=>update({...draft,title:e.currentTarget.value})}/></label>
      <label><span>Условие задания</span><textarea required maxLength={10000} rows={7} value={draft.prompt} onChange={e=>update({...draft,prompt:e.currentTarget.value})}/></label>
      <p className="tdz-dim">Шаблон появится в списке. Ученикам ничего не отправится.</p></>;
  }else{
    const options=draft.kind==='native-bulk'?data.nativeTasks.map(t=>({id:t.id,label:t.title,programId:t.programId})):
      data.catalog.filter(t=>t.isActive).map(t=>({id:t.id,label:t.name,programId:t.programId}));
    const choice=options.find(t=>t.id===draft.taskId);
    const members=data.students.filter(s=>choice?.programId===s.programId);
    const visible=members.filter(s=>s.studentName.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))||draft.membershipIds.includes(s.membershipId));
    canSubmit=Boolean(choice&&draft.membershipIds.length);
    inputs=<><label><span>Задание</span><TasSelect aria-label="Задание" required value={draft.taskId} onChange={e=>{setQuery('');update({...draft,taskId:e.currentTarget.value,membershipIds:[],rubricVersion:null});}}>
      <option value="">Выберите задание</option>{options.map(t=><option key={t.id} value={t.id}>{t.label} · {data.programs.find(p=>p.id===t.programId)?.displayName||'Программа'}</option>)}</TasSelect></label>
      {choice&&<fieldset className="tdz-bulk"><legend>Ученики той же программы</legend><label><span>Поиск ученика</span><input type="search" value={query} onChange={e=>setQuery(e.currentTarget.value)}/></label>
        <p className="tdz-dim">Выбрано: {draft.membershipIds.length} из {members.length}</p>
        <div className="tas-dz-bulk-list">{visible.map(s=><label key={s.membershipId}><input type="checkbox" checked={draft.membershipIds.includes(s.membershipId)}
          disabled={draft.membershipIds.length>=100&&!draft.membershipIds.includes(s.membershipId)}
          onChange={e=>update({...draft,membershipIds:e.currentTarget.checked?[...draft.membershipIds,s.membershipId]:draft.membershipIds.filter(id=>id!==s.membershipId)})}/>{s.studentName}</label>)}</div>
        {!visible.length&&<p className="tdz-empty" data-tas-read-state="empty">Не найдено подходящих учеников.</p>}</fieldset>}
      {draft.kind==='native-bulk'&&choice&&assistant&&<NumericRubricChoice key={choice.id} api={assistant} taskId={choice.id} value={draft.rubricVersion} onChange={rubricVersion=>update({...draft,rubricVersion})}/>}
      {draft.kind==='external-bulk'&&<label><span>Дата назначения (местное время)</span><input type="datetime-local" aria-label="Дата назначения (местное время)" required value={draft.assignedAt} onChange={e=>update({...draft,assignedAt:e.currentTarget.value})}/><DateReadout value={draft.assignedAt} mode="local"/></label>}
      <div>Срок сдачи<FormChoices label="Срок сдачи" value={draft.deadlineHours} options={deadlines} onChange={deadlineHours=>update({...draft,deadlineHours})}/></div>
    </>;
  }
  return <form className="tas-dz-form" onSubmit={submit}><fieldset disabled={busy||locked}><legend className="tdz-sr-only">Параметры</legend>{inputs}</fieldset>
    <button type="submit" className="tdz-primary" disabled={busy||!canSubmit}>{busy?'Сохраняем…':locked?'Повторить':draft.kind==='catalog'?'Добавить в каталог':draft.kind==='template'?'Создать шаблон':'Назначить выбранным'}</button>
  </form>;
}

type CatalogProps={panelRef:React.RefObject<HTMLElement>;sets:SavedBankSet[];all:SavedBankSet[];programs:ReturnType<TeacherHomeworkController['getSnapshot']>['data']['programs'];filter:string;pageOf:<T>(items:T[],key:string)=>T[];pager:(count:number,key:string)=>ReactNode;versions:boolean;setVersions:(v:boolean)=>void;onIntent:(i:SetIntent)=>void;onAssign:(r:SavedBankSet)=>void;onLegacy:()=>void;onOneOff:(mode:'new'|'bank')=>void;onLegacyRubric:(r:SavedBankSet)=>void;assistant:boolean;restricted:boolean;loadError:ReactNode};
function SavedSetCatalog({panelRef,sets,all,programs,filter,pageOf,pager,versions,setVersions,onIntent,onAssign,onLegacy,onOneOff,onLegacyRubric,assistant,restricted,loadError}:CatalogProps){
 const name=(r:SavedBankSet)=>programs.find(p=>p.id===r.programId)?.displayName??'Программа недоступна';
 const match=(r:SavedBankSet)=>!filter||[r.title,r.prompt,name(r)].some(x=>x.toLocaleLowerCase('ru').includes(filter));
 const rows=sets.filter(match),legacy=all.filter(r=>!r.structured&&match(r)),history=all.filter(r=>r.structured&&r.isCurrent===false&&match(r));
 return <section ref={panelRef} className="tse-catalog" aria-label="Сохранённые наборы">
 {loadError}<div className="tse-catalog-tools"><span className="tse-catalog-note">{rows.length} {new Intl.PluralRules('ru').select(rows.length)==='one'?'набор':new Intl.PluralRules('ru').select(rows.length)==='few'?'набора':'наборов'} · готовые работы можно назначать повторно</span>{history.length>0&&<button type="button" aria-pressed={versions} onClick={()=>setVersions(!versions)}>История версий</button>}</div>
 <div className="tse-catalog-table"><div className="tse-catalog-table-head"><span>Название</span><span>Программа</span><span>Создан</span><span>Действия</span></div>
 {pageOf(rows,'sets').map(r=><article className="tse-catalog-row" key={r.id} data-tas-saved-set={r.id}>
 <button className="tse-catalog-open" type="button" onClick={()=>onIntent({kind:'view',source:r})}><span className="tse-catalog-icon"><Icon name="homework"/></span><span className="tse-catalog-title"><strong>{r.title}</strong><small>{r.items?.length??0} заданий · {(r.items??[]).reduce((n,t)=>n+(t.maxPoints??1),0)} баллов</small></span></button>
 <span className="tse-catalog-chip">{name(r)}</span><span className="tse-catalog-date">{date(r.createdAt)}</span>
 <div className="tse-catalog-actions">{r.canEdit&&<button type="button" className="tse-edit-action" aria-label={'Редактировать '+r.title} onClick={()=>onIntent({kind:'edit',source:r})}><Icon name="edit"/> Редактировать</button>}<button type="button" onClick={()=>onAssign(r)}>Назначить</button><details className="tse-catalog-menu"><summary aria-label={'Действия: '+r.title}>⋯</summary><div><button type="button" onClick={()=>onIntent({kind:'duplicate',source:r})}>Дублировать</button></div></details></div></article>)}
 {!rows.length&&!loadError&&<div className="tse-catalog-empty"><h2>{filter?'Наборы не найдены':'Создайте первый набор'}</h2><p>{filter?'Попробуйте другое название.':'Добавьте задачи из банка и сохраните набор. Его можно будет назначать снова.'}</p>{!filter&&<button type="button" className="tse-primary" onClick={()=>onIntent({kind:'create'})}>Создать набор</button>}</div>}
 </div>{pager(rows.length,'sets')}
 {versions&&history.length>0&&<div className="tse-catalog-history"><strong>Предыдущие версии</strong>{pageOf(history,'set-history').map(r=><div key={r.id}><button type="button" onClick={()=>onIntent({kind:'view',source:r})}>{r.title}</button><span>{date(r.createdAt)} · {r.items?.length??0} задач</span><button type="button" onClick={()=>onIntent({kind:'duplicate',source:r})}>Копировать</button></div>)}{pager(history.length,'set-history')}</div>}
 {(legacy.length>0||!restricted)&&<details className="tse-catalog-history"><summary>Текстовые шаблоны и разовые задания</summary><button type="button" onClick={()=>onOneOff('new')}>Назначить разовое задание</button><button type="button" onClick={()=>onOneOff('bank')}>Назначить разовое из банка</button>{!restricted&&<button type="button" onClick={onLegacy}>Создать текстовый шаблон</button>}{pageOf(legacy,'legacy-sets').map(r=><article key={r.id}><strong>{r.title}</strong><span>{name(r)}</span>{assistant&&<button type="button" onClick={()=>onLegacyRubric(r)}>Критерии проверки</button>}<button type="button" onClick={()=>onAssign(r)}>Назначить</button></article>)}{pager(legacy.length,'legacy-sets')}</details>}
 </section>;
}
function AssignSavedSet({source,draft,controller,disabled,busy,retry,edit,submit,cancel}:{source:SavedBankSet;draft:Draft;controller:TeacherHomeworkController;disabled:boolean;busy:boolean;retry:boolean;edit:(d:Partial<Draft>)=>void;submit:(e:FormEvent)=>void;cancel:()=>void}){
 const {data}=controller.getSnapshot(),lesson=controller.lesson;
 const [validation,setValidation]=useState(''),[custom,setCustom]=useState(!!draft.deadlineAtLocal),[search,setSearch]=useState('');
 const people=lesson?lessonAudience(data,lesson).filter(p=>p.programId===source.programId):[];
 const options=audiences(data,draft.recipientKind).filter(p=>p.programId===source.programId);
 const picked=draft.bulkMemberIds??(draft.recipientKind==='student'&&draft.recipientId?[draft.recipientId]:[]),selected=draftRecipient(data,draft,lesson),valid=selected?.programId===source.programId&&!selected?.disabled;
 const change=(d:Partial<Draft>)=>{setValidation('');edit(d)};
 return <form className="tas-dz-form tse-assign" onSubmit={e=>{e.preventDefault();try{const target=validateComposeRecipient(data,draft,controller.restricted,lesson);validateComposeContent(data,draft,target);deadlinePayload(draft,Date.now(),true);submit(e)}catch(cause){setValidation((cause as Error).message)}}}>
 <div className="tse-assign-summary"><span className="tse-catalog-icon"><Icon name="homework"/></span><div><strong>{source.title}</strong><p>{source.items?.length??0} задач · {data.programs.find(p=>p.id===source.programId)?.displayName??'Программа'}</p></div></div>
 {validation&&<p role="alert">{validation}</p>}
 <fieldset disabled={disabled}>
 <legend>Получатель</legend>{lesson?<>{people.map(p=><label key={p.membershipId} className="tdz-scope"><input type="checkbox" checked={(draft.lessonMemberIds??[]).includes(p.membershipId)} onChange={e=>change({lessonMemberIds:e.currentTarget.checked?[...(draft.lessonMemberIds??[]),p.membershipId]:(draft.lessonMemberIds??[]).filter(id=>id!==p.membershipId)})}/>{p.studentName}</label>)}{!people.length&&<p>Нет участников этой программы.</p>}</>:<>
 <FormChoices<RecipientKind> label="Тип получателя" value={draft.recipientKind} options={!controller.canAssignPupils?[['individual','Индив. класс'],['group','Группа']]:[['student','Ученик'],['individual','Индив. класс'],['group','Группа']]} onChange={recipientKind=>change({recipientKind,recipientId:'',bulkMemberIds:undefined})}/>
 {draft.recipientKind==='student'&&controller.canAssignPupils?<div className="tse-member-picker"><RouteSearch aria-label="Найти ученика" placeholder="Найти ученика" value={search} onChange={e=>setSearch(e.currentTarget.value)}/><div className="tse-member-chips">{picked.map(id=><button type="button" key={id} disabled={disabled} onClick={()=>change({recipientId:'',bulkMemberIds:picked.filter(p=>p!==id)})}>{options.find(p=>p.id===id)?.label??id} ×</button>)}</div><div className="tse-member-list" role="group" aria-label="Ученики программы">{options.filter(p=>p.label.toLocaleLowerCase('ru').includes(search.toLocaleLowerCase('ru'))&&!picked.includes(p.id)).map(p=><button type="button" key={p.id} disabled={disabled||p.disabled||picked.length>=100} onClick={()=>change({recipientId:'',bulkMemberIds:[...picked,p.id]})}>＋ {p.label}</button>)}</div></div>:<label><span>Получатель</span><TasSelect aria-label="Получатель" value={draft.recipientId} required onChange={e=>change({recipientId:e.currentTarget.value})}><option value="">Выберите получателя</option>{options.map(p=><option key={p.id} value={p.id} disabled={p.disabled}>{p.label}</option>)}</TasSelect></label>}{!options.length&&<p>Нет получателей этой программы.</p>}</>}
 {selected&&valid&&<p className="tdz-dim">Получателей: {selected.memberIds.length}</p>}
 <div><strong>Срок сдачи</strong><FormChoices label="Срок сдачи" value={custom?0:draft.deadlineHours} options={[[24,'1 день'],[48,'2 дня'],[72,'3 дня'],[0,'Дата']] as const} onChange={(v:0|24|48|72)=>{setCustom(v===0);if(v)change({deadlineHours:v,deadlineAtLocal:undefined})}}/></div>
 {custom&&<label><span>Дата и время сдачи</span><input type="datetime-local" required min={localDate()} value={draft.deadlineAtLocal??''} onChange={e=>change({deadlineAtLocal:e.currentTarget.value})}/><DateReadout value={draft.deadlineAtLocal??''} mode="local"/></label>}
 {(selected?.memberIds.length??0)>1&&<details><summary>Дополнительные настройки</summary><label><span>Вариант для группы</span><TasSelect value={draft.variantMode??'same'} onChange={e=>change({variantMode:e.currentTarget.value as 'same'|'equivalent'})}><option value="same">Одинаковый для всех</option><option value="equivalent">Персональные равнозначные варианты</option></TasSelect></label></details>}
 <p className="tse-due-summary">Сдать до: {custom?draft.deadlineAtLocal&&Number.isFinite(Date.parse(draft.deadlineAtLocal))?date(draft.deadlineAtLocal):'выберите дату':date(new Date(Date.now()+draft.deadlineHours*3600000).toISOString())}</p></fieldset><footer className="tas-dz-form-actions tdz-wizard-actions"><button type="button" onClick={cancel} disabled={busy}>Отмена</button><button type="submit" className="tdz-primary" disabled={busy||!valid||custom&&!draft.deadlineAtLocal}>{busy?'Назначаем…':retry?'Повторить отправку':(selected?.memberIds.length??0)>1?'Назначить '+selected!.memberIds.length+' ученикам':'Назначить ДЗ'}</button></footer>
 </form>;
}
