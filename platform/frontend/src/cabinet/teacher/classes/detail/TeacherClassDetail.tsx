import {noticeReadState} from '../../../shared/ReadState';
import {useSectionMotion} from '../../../shared/motion';
import {LoadingState,useReadReveal} from '../../../shared/ReadState';
import {useEffect,useRef,useState} from 'react';
import {BackButton} from '../../../shared/BackButton';
import {Icon} from '../../../shared/Icon';
// @ts-expect-error Use the existing homework recipient eligibility (both classic and React).
import {homeworkAudienceOptions} from '../../../../../../teacher-homework.mjs';
import {ClassForm} from '../ClassForm.js';
import {InviteSheet} from '../InviteSheet.js';
import {Sheet} from '../Sheet.js';
import {buildClasses,initials} from '../model.js';
import type {ClassCard,SavedClass} from '../types.js';
import {ClassSchedule} from './Schedule.js';
import {ClassCurriculum,ClassHomework,ClassMaterials} from './Content.js';
import {Announcements,Representatives} from './Communications.js';
import {classKey,classTabs,isId,moscowLabel,owns} from './contract.js';
import type {ClassDetailTab,TeacherClassDetailProps} from './contract.js';
import {DetailPanel,LoadState,refresh,useScoped,useWrite} from './shared.js';
import type {FormControl} from './shared.js';
import '../classes.css';
import './detail.css';

type Open={kind:'edit'|'archive'|'announcements'|'representatives'}|{kind:'invite';membershipId?:string}|{kind:'approve';membershipId:string}|null;
const validTab=(value:unknown):ClassDetailTab=>classTabs.find(([id])=>id===value)?.[0]??'summary';
const newEmpty={};
function MoreMenu({label,children}:{label:string;children:import('react').ReactNode}){
 const ref=useRef<HTMLDetailsElement>(null);
 return <details ref={ref} className="tcd-menu tcM" onKeyDown={e=>{if(e.key==='Escape'&&ref.current?.open){e.stopPropagation();ref.current.open=false;ref.current.querySelector('summary')?.focus();}}}>
  <summary className="tcd-icon tcIc" aria-label={label} title={label}><svg className="tas-action-glyph" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg></summary>
  <div className="tcd-row tcRw" onClick={e=>{if((e.target as HTMLElement).closest('button')&&ref.current){ref.current.open=false;ref.current.querySelector('summary')?.focus({preventScroll:true});}}}>{children}</div>
 </details>;
}

function price(item:ClassCard):string {
 const saved=item.saved;
 if(saved?.priceAmount==null||!saved.priceCurrency)return 'Стоимость не задана.';
 return new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(saved.priceAmount)+' '+saved.priceCurrency+
  (saved.priceBasis==='month'?' в месяц':' за занятие');
}
const inviteStatus=(item:ClassCard)=>{
 const one=item.saved, date=one?.invitationExpiresAt;
 return one?.invitationStatus==='pending'?(date&&Date.parse(date)<=Date.now()?'Срок истёк':'Приглашение активно'+(date?' · до '+moscowLabel(date):'')):
   one?.invitationStatus==='accepted'?'Принято учеником':one?.invitationStatus==='revoked'?'Отозвано':'Не создано';
};
export function TeacherClassDetail(props:TeacherClassDetailProps){
 return <Detail key={props.scopeKey+'::'+classKey(props.target)} {...props}/>;
}
function Detail({data,cached=newEmpty,status,scopeKey,target:requested,policy,reads,writes,transport,commands,navigation,
 initialTab,onRosterChanged,onRefresh,onDirtyChange,onBusyChange}:TeacherClassDetailProps){
 const [tab,setTab]=useState<ClassDetailTab>(validTab(initialTab)),[opened,setOpened]=useState<Open>(null);
 const [overlay,setOverlay]=useState<SavedClass|null>(null),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0);
 const busyRef=useRef(false),dirtyRef=useRef(false);
 useEffect(()=>{if(!busyRef.current){setTab(validTab(initialTab));setOpened(null);}},[initialTab]);
 const form:FormControl={
  dirty(value){if(value!==dirtyRef.current){dirtyRef.current=value;onDirtyChange?.(value);}},
  busy(value){if(value!==busyRef.current){busyRef.current=value;onBusyChange?.(value);}},
  discard(){if(busyRef.current)return false;form.dirty(false);return true;},
 };
 useEffect(()=>()=>{if(dirtyRef.current)onDirtyChange?.(false);if(busyRef.current)onBusyChange?.(false);},[]);
 const writer=useWrite(form.busy);
 const roots={classes:data.classes.map(x=>overlay&&requested.kind==='individual'&&x.id===overlay.id&&x.revision<overlay.revision&&'studentMembershipId' in overlay?overlay:x),
  groups:data.groups.map(x=>overlay&&requested.kind==='group'&&x.id===overlay.id&&x.revision<overlay.revision&&'members' in overlay?overlay:x)};
 const item=isId(requested.id)?buildClasses({...data,...roots},Date.now(),false).find(x=>x.target?.id===requested.id&&x.target.kind===requested.kind):undefined;
 // Once the scoped class exists, its heading and section controls should not
 // disappear while a section loads an independent, narrower read.
 const target=item?.target, contextReady=!!target;
 const heading=useRef<HTMLHeadingElement>(null),focused=useRef(false);
 useEffect(()=>{
  if(contextReady&&!focused.current){focused.current=true;heading.current?.focus({preventScroll:true});}
 },[contextReady]);
 const showTab=tab==='payment'&&!policy.finance?'summary':tab;
 const tabRef=useRef<HTMLElement>(null);useSectionMotion(showTab,tabRef,{kind:'panel'});
 const wantRules=contextReady&&showTab==='summary';
 const wantMaterials=contextReady&&showTab==='materials';
 const wantProgram=contextReady&&showTab==='program';
 const wantLibrary=(wantMaterials||wantProgram)&&policy.materials;
 const wantHomework=contextReady&&showTab==='homework';
 const k=scopeKey+'::'+classKey(requested);
 const rules=useScoped({key:k+' rules',cached:cached.rules,load:wantRules&&reads?s=>reads.listScheduleRules(s):undefined});
 const materials=useScoped({key:k+' material',cached:cached.attachments,load:wantMaterials&&reads?s=>reads.listClassMaterials(s):undefined});
 const library=useScoped({key:k+' library',cached:cached.materials,load:wantLibrary&&reads?s=>reads.listMaterials(s):undefined});
 const topics=useScoped({key:k+' topics',cached:cached.topics,load:wantProgram&&reads?s=>reads.listClassTopics(s):undefined});
 const topicMaterials=useScoped({key:k+' topicMat',cached:cached.topicMaterials,load:wantProgram&&reads?s=>reads.listTopicMaterials(s):undefined});
 const topicTasks=useScoped({key:k+' topicTasks',cached:cached.topicTasks,load:wantProgram&&reads?s=>reads.listTopicTasks(s):undefined});
 const templates=useScoped({key:k+' templates',cached:cached.templates,load:wantProgram&&policy.homework&&reads?s=>reads.listNativeTasks(s):undefined});
 const hw=useScoped({key:k+' homework',version:revision,cached:cached.homework?.key===classKey(requested)?cached.homework.rows:undefined,
  load:wantHomework&&reads?s=>requested.kind==='group'?reads.listGroupHomework(requested.id,s):reads.listClassHomework(requested.id,s):undefined});
 const tabReads=showTab==='summary'?[rules]:showTab==='materials'?[materials,...(wantLibrary?[library]:[])]:showTab==='program'?[topics,topicMaterials,topicTasks,...(wantLibrary?[library]:[]),...(policy.homework?[templates]:[])]:showTab==='homework'?[hw]:[];
 const firstPending=contextReady&&tabReads.some(r=>r.loading&&!r.data);
 useReadReveal(!contextReady?status:firstPending?'loading':tabReads.some(r=>r.error&&!r.data)?'error':'ready',tabRef,showTab);
 function switchTab(next:ClassDetailTab) {
   if(!target||next===showTab||!form.discard())return;
   setOpened(null);setTab(next);navigation.tabChanged?.(target,next);
 }
 function updated(value:SavedClass, label:string) {
   if(!target||target.id!==value.id||target.kind!==('members' in value?'group':'individual'))throw new Error('Сервер вернул данные другого класса.');
   setOverlay(value);setOpened(null);setNotice(label);form.dirty(false);
   onRosterChanged?.(value);refresh([target.kind==='group'?'groups':'classes'],onRefresh);
 }
 const doneBack=()=>{if(form.discard())navigation.back();};
 const backLabel=navigation.backLabel??'К списку классов';
 const back=<div className="tcd-back tcBk"><BackButton label={backLabel} onBack={doneBack} disabled={writer.busy}/></div>;
 if(!item||!target)return <section ref={tabRef} className="tas-class-detail tcd-detail tcD tcd-root tcR" data-tas-nested-page={classKey(requested)} aria-label="Класс">
  {back}
  <DetailPanel title={status==='loading'?'Открываем класс':'Класс недоступен'}>
   {status==='loading'?<LoadingState variant="cards" rows={2}>Загружаем данные…</LoadingState>:<p role={status==='error'?'alert':'status'} data-tas-read-state={status==='error'?'error':undefined}>{status==='error'?'Не удалось получить данные класса.':'Класс не найден или нет доступа.'}</p>}
   {status==='error'&&onRefresh?<button type="button" onClick={()=>refresh(['classes','groups','students','lessons'],onRefresh)}>Повторить</button>:null}
  </DetailPanel>
 </section>;
 const saved=item.saved!;
 const group=target.kind==='group', managed=policy.manage&&!!commands, editable=managed&&!item.archived;
 const canInvite=policy.invite&&!!commands&&!item.archived, awaitingStudent=!group&&!item.membershipId;
 const ownedRules=(rules.data??[]).filter(row=>row.classId===target.id&&row.classKind===target.kind);
 const ownedLessons=data.lessons.filter(row=>owns(target,row)||target.kind==='individual'&&item.membershipId&&!row.individualClassId&&!row.groupClassId&&row.participants.some(x=>x.membershipId===item.membershipId));
 const names=new Map(item.members.map(m=>[m.membershipId,m.name]));
 const programIds=new Set(data.students.filter(s=>names.has(s.membershipId)&&item.members.some(m=>m.membershipId===s.membershipId&&m.approved)).map(x=>x.programId));
 if('programId' in saved&&saved.programId)programIds.add(saved.programId);
 const canOpenBoard=policy.board&&!item.archived&&!!navigation.board;
 const canAnnounce=policy.announcements&&!item.archived&&!!transport;
 const edit=()=>setOpened({kind:'edit'}), openInvite=(membershipId?:string)=>setOpened({kind:'invite',...(membershipId?{membershipId}:{})});
 const canRepresent=policy.representatives&&!awaitingStudent&&!item.archived&&!!transport;
 const canAssign=policy.homework&&!item.archived&&!!navigation.assign&&
  (homeworkAudienceOptions(data,target.kind) as {id:string;disabled:boolean}[]).some(a=>a.id===target.id&&!a.disabled);
 const roster=<section className="tcd-panel tcP tcd-roster tcS" data-tas-tone="results" aria-label={group?'Участники класса':'Ученик'}>
   <div className="tcd-row tcRw tcd-lessons-toolbar tcBr">
    <h3>{group?'Участники':'Ученик'}{group?' · '+item.members.length+' из '+item.capacity:null}</h3>
    <div className="tcd-row tcRw">
     {group&&editable?<button type="button" onClick={edit}>Изменить состав</button>:null}
    </div>
   </div>
   {item.members.length?<ul className="tcd-list tcL">{item.members.map(m=><li key={m.membershipId}><div className="tcd-identity tcU">
    <i aria-hidden="true">{initials(m.name)}</i><div>{navigation.student?<button type="button" className="tcd-text tcTx" onClick={()=>navigation.student?.(m.membershipId,target)}>{m.name} ↗</button>:<strong>{m.name}</strong>}
    <span>{m.programName}{group?' · '+(m.approved?'Допущен':'Ожидает подтверждения'):''}</span></div></div>
    <div className="tcd-row tcRw">
    {navigation.studentProfile?<button type="button" aria-label={'Профиль ученика: '+m.name} onClick={()=>{if(form.discard())navigation.studentProfile?.(m.membershipId,target);}}>Профиль</button>:null}
    {(group&&((editable&&!m.approved)||canInvite)||m.approved&&navigation.studentLearning)?<MoreMenu label={'Действия ученика: '+m.name}>
     {m.approved&&navigation.studentLearning?<><button type="button" aria-label={'ДЗ ученика: '+m.name} onClick={()=>{if(form.discard())navigation.studentLearning?.(m.membershipId,target,'tasks',showTab);}}>ДЗ</button><button type="button" aria-label={'Результаты ученика: '+m.name} onClick={()=>{if(form.discard())navigation.studentLearning?.(m.membershipId,target,'results',showTab);}}>Результаты</button></>:null}
     {group&&editable&&!m.approved?<button type="button" onClick={()=>{writer.setError('');setOpened({kind:'approve',membershipId:m.membershipId});}}>Подтвердить</button>:null}
     {group&&canInvite?<button type="button" onClick={()=>openInvite(m.membershipId)}>Личная ссылка</button>:null}
    </MoreMenu>:null}
   </div>
   </li>)}</ul>:<p>{awaitingStudent?'Ученик появится после регистрации по ссылке.':'В классе пока нет учеников.'}</p>}
   {policy.invite&&!group&&saved.invitationStatus?<p>{inviteStatus(item)}</p>:null}
 </section>;
 return <section ref={tabRef} className="tas-class-detail tcd-detail tcD tcd-root tcR" data-tas-nested-page={classKey(requested)} aria-label="Класс">
  <header className="tcd-hero tcH" data-tas-surface="">
   <div className="tcd-title tcI">
    <BackButton iconOnly label={backLabel} onBack={doneBack} disabled={writer.busy}/>
    <i aria-hidden="true">{initials(item.title)}</i>
    <div><h1 ref={heading} tabIndex={-1}>{item.title}</h1>
     <p>{item.format==='pair'?'Парный класс':group?'Групповой класс':'Индивидуальный класс'}{saved.durationMinutes!=null?' · '+saved.durationMinutes+' мин':''}</p>
     {item.programs.length&&(group||!item.members.length||item.programs.some(p=>p!==item.members[0].programName))?<p>{item.programs.join(', ')}</p>:null}
     {item.description?<p className="tcd-description tcDe">{item.description}</p>:null}
     {group?<p>{item.autoApproveInvites?'Вход по ссылке сразу':'Вход по ссылке с подтверждением'}</p>:null}
    </div>
   </div>
   <div className="tcd-hero-actions tcX">
    {canOpenBoard?<button type="button" className="tcd-row tcRw" onClick={()=>navigation.board?.(target)}><Icon name="boards"/>Доска</button>:null}
    {canInvite?<button type="button" aria-label="Пригласить ученика" onClick={()=>openInvite()}>Пригласить</button>:null}
    {managed||canAnnounce||navigation.contextRoute&&!item.archived?<MoreMenu label="Действия с классом">
     {navigation.contextRoute&&!item.archived?(['practice','library','studio','results'] as const).map((route,i)=><button key={route} type="button" onClick={()=>{if(form.discard())navigation.contextRoute?.(route,target);}}>{['Практика','Библиотека','Студия','Результаты'][i]}</button>):null}
     {canAnnounce?<button type="button" onClick={()=>setOpened({kind:'announcements'})}>Объявления</button>:null}
     {editable?<button type="button" onClick={edit}>Редактировать</button>:null}
     {managed?<button type="button" onClick={()=>{writer.setError('');setOpened({kind:'archive'});}}>{item.archived?'Восстановить':'В архив'}</button>:null}
    </MoreMenu>:null}
   </div>
  </header>
  <nav className="tcd-tabs tcT" aria-label="Разделы класса">
   {classTabs.filter(([id])=>id!=='payment'||policy.finance).map(([id,label])=><button type="button" key={id}
     aria-current={showTab===id?'page':undefined} onClick={()=>switchTab(id)}>{label}</button>)}
  </nav>
  {item.archived?<p role="status">Класс в архиве. Сохранённая история остаётся доступной.</p>:null}
  {notice?<p role="status" data-tas-read-state={noticeReadState(notice)}>{notice}</p>:null}
  {showTab==='summary'?<section className="tcd-overview tcO" aria-label="Обзор класса">
    <ClassSchedule item={item} lessons={ownedLessons} rules={ownedRules} navigation={navigation} transport={transport}
      allow={policy.planning&&!awaitingStudent} rulesStatus={rules.data?'ready':rules.loading?'loading':'unavailable'}
      rulesNotice={rules.loading||rules.error||!rules.available?<LoadState {...rules} variant="list" rows={2}/>:undefined} onRefresh={onRefresh} form={form}
      onAssign={canAssign?()=>{if(form.discard())navigation.assign?.(target);}:undefined}
      onRepresentatives={canRepresent?()=>{if(form.discard())setOpened({kind:'representatives'});}:undefined} roster={roster}/>
  </section>:null}
  {showTab==='materials'?<>
    <LoadState {...materials} variant="cards" rows={3}/>{wantLibrary&&(!library.data||library.error)?<LoadState {...library}/>:null}
    {materials.data?<ClassMaterials item={item} links={materials.data} library={library.data??[]} writable={policy.materials}
      transport={transport} download={navigation.download} onRefresh={onRefresh} form={form}/>:null}
  </>:null}
  {showTab==='program'?<>
    <LoadState {...topics} variant="list" rows={3}/>{wantLibrary&&(!library.data||library.error)?<LoadState {...library}/>:null}
    {topicMaterials.loading||topicMaterials.error?<LoadState {...topicMaterials}/>:null}
    {topicTasks.loading||topicTasks.error?<LoadState {...topicTasks}/>:null}
    {templates.error?<LoadState {...templates}/>:null}
    {topics.data?<ClassCurriculum item={item} topics={topics.data} materials={topicMaterials.data??[]} tasks={topicTasks.data??[]}
      library={library.data??[]} templates={templates.data??[]} allowedPrograms={programIds} writable={policy.curriculum} transport={transport}
      navigation={policy.homework?navigation:{...navigation,assign:undefined}} onRefresh={onRefresh} form={form}/>:null}
  </>:null}
  {showTab==='homework'?<><LoadState {...hw} variant="list" rows={4}/>
   {hw.data?<ClassHomework target={target} rows={hw.data.filter(row=>owns(target,row))} names={names} writable={policy.homework&&!item.archived}
    navigation={navigation} transport={transport} form={form} reload={()=>{setRevision(n=>n+1);refresh([(group?'groupHomework:':'classHomework:')+target.id,'nativeAssignments'],onRefresh);}}/>:null}
  </>:null}
  {showTab==='payment'&&policy.finance?<DetailPanel title="Оплата">
   <p>{price(item)}</p><p>Это условие оплаты класса. Счета и поступления учитываются отдельно.</p>
   {navigation.invoices?<button type="button" onClick={()=>navigation.invoices?.(group?undefined:item.membershipId??undefined,target)}>{group?'Открыть счета':'Счета ученика'} ↗</button>:null}
  </DetailPanel>:null}
  {opened?.kind==='edit'&&editable?<ClassForm kind={target.kind} data={data} existing={item} commands={commands!}
   onClose={()=>setOpened(null)} onSaved={result=>updated(result,'Класс обновлён.')}/>:null}
  {opened?.kind==='invite'&&canInvite?<InviteSheet item={item} data={data} commands={commands!} membershipId={opened.membershipId}
    onClose={()=>setOpened(null)} onChanged={()=>refresh([group?'groups':'classes'],onRefresh)}/>:null}
  {opened?.kind==='archive'&&managed?<Sheet drawer={false} title={item.archived?'Восстановить класс?':'Переместить класс в архив?'} busy={writer.busy} onClose={()=>setOpened(null)}>
   <p>Ученик, занятия и история не удаляются.</p>{writer.error?<p role="alert">{writer.error}</p>:null}
   <button type="button" disabled={writer.busy} className="tas-class-primary tcB" onClick={()=>void writer.run(
     ()=>commands!.archive(target,!item.archived),result=>updated(result,item.archived?'Класс восстановлен.':'Класс перемещён в архив.'))}>
     {item.archived?'Восстановить':'В архив'}
   </button>
  </Sheet>:null}
  {opened?.kind==='approve'&&group&&editable&&item.members.some(m=>m.membershipId===opened.membershipId&&!m.approved)?
   <Sheet drawer={false} title="Подтвердить участника?" busy={writer.busy} onClose={()=>setOpened(null)}>
    <p>{names.get(opened.membershipId)}</p>{writer.error?<p role="alert">{writer.error}</p>:null}
    <button type="button" className="tas-class-primary tcB" disabled={writer.busy} onClick={()=>void writer.run(
     ()=>commands!.approve(target,opened.membershipId),result=>updated(result,'Участник подтверждён.'))}>Подтвердить</button>
   </Sheet>:null}
  {opened?.kind==='announcements'&&canAnnounce?<Announcements item={item} reads={reads} transport={transport!} form={form} onClose={()=>form.discard()&&setOpened(null)}/>:null}
  {opened?.kind==='representatives'&&policy.representatives&&!item.archived&&transport?
   <Representatives item={item} transport={transport} form={form} onClose={()=>form.discard()&&setOpened(null)}/>:null}
 </section>;
}
