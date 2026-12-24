import {noticeReadState} from '../../../shared/ReadState';
import {useSectionMotion} from '../../../shared/motion';
import {useReadReveal} from '../../../shared/ReadState';
import {useEffect,useRef,useState} from 'react';
import {BackButton} from '../../../shared/BackButton';
import {ChapterTitle} from '../../../shared/ChapterTitle';
import {ClassForm} from '../ClassForm.js';
import {InviteSheet} from '../InviteSheet.js';
import {Sheet} from '../Sheet.js';
import {buildClasses,initials} from '../model.js';
import type {ClassCard,SavedClass} from '../types.js';
import {ClassSchedule,Upcoming,ruleLabel} from './Schedule.js';
import {ClassCurriculum,ClassHomework,ClassMaterials} from './Content.js';
import {Announcements,Representatives} from './Communications.js';
import {classKey,classTabs,isId,moscowLabel,owns} from './contract.js';
import type {ClassDetailTab,TeacherClassDetailProps} from './contract.js';
import {DetailPanel,LoadState,refresh,useScoped,useWrite} from './shared.js';
import type {FormControl} from './shared.js';
import '../classes.css';
import './detail.css';

type Open={kind:'edit'|'archive'|'announcements'|'representatives'}|{kind:'invite';membershipId?:string}|{kind:'approve';membershipId:string}|null;
const validTab=(value:ClassDetailTab|undefined)=>classTabs.some(([id])=>id===value)?value!:'summary';
const newEmpty={};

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
 useEffect(()=>{const next=validTab(initialTab);if(!dirtyRef.current&&!busyRef.current)setTab(next);},[initialTab]);
 const form:FormControl={
  dirty(value){if(value!==dirtyRef.current){dirtyRef.current=value;onDirtyChange?.(value);}},
  busy(value){if(value!==busyRef.current){busyRef.current=value;onBusyChange?.(value);}},
  discard(){if(busyRef.current)return false;if(dirtyRef.current&&!window.confirm('Выйти без сохранения изменений?'))return false;form.dirty(false);return true;},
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
 const wantRules=contextReady&&(showTab==='summary'||showTab==='schedule');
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
 const tabReads=showTab==='summary'||showTab==='schedule'?[rules]:showTab==='materials'?[materials,...(wantLibrary?[library]:[])]:showTab==='program'?[topics,topicMaterials,topicTasks,...(wantLibrary?[library]:[]),...(policy.homework?[templates]:[])]:showTab==='homework'?[hw]:[];
 const firstPending=contextReady&&tabReads.some(r=>r.loading&&!r.data);
 useReadReveal(firstPending?'loading':tabReads.some(r=>r.error&&!r.data)?'error':'ready',tabRef,showTab);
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
 const back=<div className="tcd-back"><BackButton label={backLabel} onBack={doneBack} disabled={writer.busy}/></div>;
 if(!item||!target)return <section ref={tabRef} className="tas-class-detail" data-tas-nested-page={classKey(requested)} aria-label="Класс">
  {back}
  <DetailPanel title={status==='loading'?'Открываем класс':'Класс недоступен'}>
   <p role={status==='error'?'alert':'status'} data-tas-read-state={status==='loading'?'loading':status==='error'?'error':undefined}>{status==='loading'?'Загружаем данные…':status==='error'?'Не удалось получить данные класса.':'Класс не найден или нет доступа.'}</p>
   {status==='error'&&onRefresh?<button type="button" onClick={()=>refresh(['classes','groups','students','lessons'],onRefresh)}>Повторить</button>:null}
  </DetailPanel>
 </section>;
 const saved=item.saved!;
 const group=target.kind==='group', managed=policy.manage&&!!commands, editable=managed&&!item.archived;
 const canInvite=policy.invite&&!!commands&&!item.archived, awaitingStudent=!group&&!item.membershipId;
 const ownedRules=(rules.data??[]).filter(row=>row.classId===target.id&&row.classKind===target.kind);
 const ownedLessons=data.lessons.filter(row=>owns(target,row)||target.kind==='individual'&&!row.individualClassId&&!row.groupClassId&&row.participants.some(x=>x.membershipId===item.membershipId));
 const names=new Map(item.members.map(m=>[m.membershipId,m.name]));
 const programIds=new Set(data.students.filter(s=>names.has(s.membershipId)&&item.members.some(m=>m.membershipId===s.membershipId&&m.approved)).map(x=>x.programId));
 if('programId' in saved&&saved.programId)programIds.add(saved.programId);
 const canOpenBoard=policy.board&&!item.archived&&!!navigation.board;
 const canAnnounce=policy.announcements&&!item.archived&&!!transport;
 const edit=()=>setOpened({kind:'edit'}), openInvite=(membershipId?:string)=>setOpened({kind:'invite',...(membershipId?{membershipId}:{})});
 const roster=<DetailPanel title={group?'Участники класса':'Ученик'} action={group&&editable?<button type="button" onClick={edit}>Изменить состав</button>:null}>
   {group?<p>{item.members.length} из {item.capacity} мест · допущены: {item.members.filter(x=>x.approved).length}</p>:null}
   {item.members.length?<ul className="tcd-list">{item.members.map(m=><li key={m.membershipId}><div className="tcd-identity">
    <i aria-hidden="true">{initials(m.name)}</i><div>{navigation.student?<button type="button" className="tcd-text" onClick={()=>navigation.student?.(m.membershipId,target)}>{m.name} ↗</button>:<strong>{m.name}</strong>}
    <span>{m.programName}{group?' · '+(m.approved?'Допущен':'Ожидает подтверждения'):''}</span></div></div>
    {(group||m.approved&&navigation.studentLearning)?<div className="tcd-row">
     {m.approved&&navigation.studentLearning?<><button type="button" aria-label={'ДЗ ученика: '+m.name} onClick={()=>{if(form.discard())navigation.studentLearning?.(m.membershipId,target,'tasks',showTab);}}>ДЗ</button><button type="button" aria-label={'Результаты ученика: '+m.name} onClick={()=>{if(form.discard())navigation.studentLearning?.(m.membershipId,target,'results',showTab);}}>Результаты</button></>:null}
     {group&&editable&&!m.approved?<button type="button" onClick={()=>{writer.setError('');setOpened({kind:'approve',membershipId:m.membershipId});}}>Подтвердить</button>:null}
     {group&&canInvite?<button type="button" onClick={()=>openInvite(m.membershipId)}>Личная ссылка</button>:null}
    </div>:null}
   </li>)}</ul>:<p>{awaitingStudent?'Ученик появится после регистрации по ссылке.':'В классе пока нет учеников.'}</p>}
 </DetailPanel>;
 return <section ref={tabRef} className="tas-class-detail" data-tas-nested-page={classKey(requested)} aria-label="Класс">
  {back}
  <header className="tcd-hero" data-tas-surface="">
   <div className="tcd-title"><ChapterTitle headingRef={heading} tabIndex={-1} icon="classes" tone="lesson">{item.title}</ChapterTitle>
    {item.description?<p className="tcd-description">{item.description}</p>:null}
   </div>
   <div className="tcd-hero-actions">
    {canInvite?<button type="button" className="tas-class-primary" onClick={()=>openInvite()}>Пригласить ученика</button>:null}
    {canOpenBoard?<button type="button" onClick={()=>navigation.board?.(target)}>Доска ↗</button>:null}
    {canAnnounce?<button type="button" onClick={()=>setOpened({kind:'announcements'})}>Объявления</button>:null}
    {managed?<details className="tcd-menu"><summary>Действия с классом</summary><div className="tcd-row">
     {editable?<button type="button" onClick={edit}>Редактировать</button>:null}
     <button type="button" onClick={()=>{writer.setError('');setOpened({kind:'archive'});}}>{item.archived?'Восстановить':'В архив'}</button>
    </div></details>:null}
   </div>
  </header>
  <nav className="tcd-tabs" aria-label="Разделы класса">
   {classTabs.filter(([id])=>id!=='payment'||policy.finance).map(([id,label])=><button type="button" key={id}
     aria-current={showTab===id?'page':undefined} onClick={()=>switchTab(id)}>{label}</button>)}
  </nav>
  {item.archived?<p role="status">Класс в архиве. Сохранённая история остаётся доступной.</p>:null}
  {notice?<p role="status" data-tas-read-state={noticeReadState(notice)}>{notice}</p>:null}
  {showTab==='summary'?<div className="tcd-summary">
    <Upcoming item={item} lessons={ownedLessons} navigation={policy.planning&&!awaitingStudent?navigation:{...navigation,schedule:undefined}} changeTab={()=>switchTab('schedule')}/>
    {roster}
    <DetailPanel title="Регулярные слоты"><LoadState {...rules}/>
     {rules.data?<ul className="tcd-list">{ownedRules.filter(x=>x.isActive).map(x=><li key={x.id}><strong>{ruleLabel(x)}</strong><span>{x.timeZoneId}</span></li>)}
       {!ownedRules.some(x=>x.isActive)?<li>Активных слотов пока нет.</li>:null}</ul>:null}
    </DetailPanel>
  </div>:null}
  {showTab==='schedule'?<>
   <LoadState {...rules}/>
   <ClassSchedule item={item} lessons={ownedLessons} rules={ownedRules} navigation={navigation} transport={transport} writes={writes}
     allow={policy.planning&&!awaitingStudent} rulesStatus={rules.data?'ready':rules.loading?'loading':'unavailable'} onRefresh={onRefresh} form={form}/>
  </>:null}
  {showTab==='materials'?<>
    <LoadState {...materials}/>{wantLibrary&&(!library.data||library.error)?<LoadState {...library}/>:null}
    {materials.data?<ClassMaterials item={item} links={materials.data} library={library.data??[]} writable={policy.materials}
      transport={transport} download={navigation.download} onRefresh={onRefresh} form={form}/>:null}
  </>:null}
  {showTab==='program'?<>
    <LoadState {...topics}/>{wantLibrary&&(!library.data||library.error)?<LoadState {...library}/>:null}
    {topicMaterials.loading||topicMaterials.error?<LoadState {...topicMaterials}/>:null}
    {topicTasks.loading||topicTasks.error?<LoadState {...topicTasks}/>:null}
    {templates.error?<LoadState {...templates}/>:null}
    {topics.data?<ClassCurriculum item={item} topics={topics.data} materials={topicMaterials.data??[]} tasks={topicTasks.data??[]}
      library={library.data??[]} templates={templates.data??[]} allowedPrograms={programIds} writable={policy.curriculum} transport={transport}
      navigation={policy.homework?navigation:{...navigation,assign:undefined}} onRefresh={onRefresh} form={form}/>:null}
  </>:null}
  {showTab==='homework'?<><LoadState {...hw}/>
   {hw.data?<ClassHomework target={target} rows={hw.data.filter(row=>owns(target,row))} names={names} writable={policy.homework&&!item.archived}
    navigation={navigation} transport={transport} form={form} reload={()=>{setRevision(n=>n+1);refresh([(group?'groupHomework:':'classHomework:')+target.id,'nativeAssignments'],onRefresh);}}/>:null}
  </>:null}
  {showTab==='payment'&&policy.finance?<DetailPanel title="Оплата">
   <p>{price(item)}</p><p>Это условие оплаты класса. Счета и поступления учитываются отдельно.</p>
   {navigation.invoices?<button type="button" onClick={()=>navigation.invoices?.(group?undefined:item.membershipId??undefined)}>{group?'Открыть счета':'Счета ученика'} ↗</button>:null}
  </DetailPanel>:null}
  {showTab==='information'?<>
   <DetailPanel title="О классе"><dl className="tcd-properties">
     <dt>Формат</dt><dd>{item.format==='pair'?'Парное обучение':group?'Групповое обучение':'Индивидуальное обучение'}</dd>
     <dt>Длительность</dt><dd>{saved.durationMinutes!=null?saved.durationMinutes+' мин':'Не задана'}</dd>
     {policy.finance?<><dt>Стоимость</dt><dd>{price(item)}</dd></>:null}
     {item.programs.length?<><dt>Программы</dt><dd>{item.programs.join(', ')}</dd></>:null}
     {group?<><dt>Допуск по ссылке</dt><dd>{item.autoApproveInvites?'Автоматический':'После подтверждения'}</dd></>:null}
     {item.description?<><dt>Описание</dt><dd className="tcd-long">{item.description}</dd></>:null}
   </dl>{editable?<button type="button" onClick={edit}>Редактировать класс</button>:null}</DetailPanel>
   {roster}
   {policy.invite?<DetailPanel title="Приглашение ученика">
    <p>{inviteStatus(item)}</p><p>Ссылка позволяет ученику войти в свой кабинет. Вы можете скопировать и передать её самостоятельно.</p>
    {canInvite?<button type="button" onClick={()=>openInvite()}>Управлять ссылкой</button>:null}
   </DetailPanel>:null}
   {policy.representatives&&!awaitingStudent&&!item.archived&&transport?<DetailPanel title="Представители">
    <p>Доступ представителя относится к конкретному ученику этого класса.</p>
    <button type="button" onClick={()=>setOpened({kind:'representatives'})}>Представители</button>
   </DetailPanel>:null}
  </>:null}
  {opened?.kind==='edit'&&editable?<ClassForm kind={target.kind} data={data} existing={item} commands={commands!}
   onClose={()=>setOpened(null)} onSaved={result=>updated(result,'Класс обновлён.')}/>:null}
  {opened?.kind==='invite'&&canInvite?<InviteSheet item={item} data={data} commands={commands!} membershipId={opened.membershipId}
    onClose={()=>setOpened(null)} onChanged={()=>refresh([group?'groups':'classes'],onRefresh)}/>:null}
  {opened?.kind==='archive'&&managed?<Sheet title={item.archived?'Восстановить класс?':'Переместить класс в архив?'} busy={writer.busy} onClose={()=>setOpened(null)}>
   <p>Ученик, занятия и история не удаляются.</p>{writer.error?<p role="alert">{writer.error}</p>:null}
   <button type="button" disabled={writer.busy} className="tas-class-primary" onClick={()=>void writer.run(
     ()=>commands!.archive(target,!item.archived),result=>updated(result,item.archived?'Класс восстановлен.':'Класс перемещён в архив.'))}>
     {item.archived?'Восстановить':'В архив'}
   </button>
  </Sheet>:null}
  {opened?.kind==='approve'&&group&&editable&&item.members.some(m=>m.membershipId===opened.membershipId&&!m.approved)?
   <Sheet title="Подтвердить участника?" busy={writer.busy} onClose={()=>setOpened(null)}>
    <p>{names.get(opened.membershipId)}</p>{writer.error?<p role="alert">{writer.error}</p>:null}
    <button type="button" className="tas-class-primary" disabled={writer.busy} onClick={()=>void writer.run(
     ()=>commands!.approve(target,opened.membershipId),result=>updated(result,'Участник подтверждён.'))}>Подтвердить</button>
   </Sheet>:null}
  {opened?.kind==='announcements'&&canAnnounce?<Announcements item={item} reads={reads} transport={transport!} form={form} onClose={()=>form.discard()&&setOpened(null)}/>:null}
  {opened?.kind==='representatives'&&policy.representatives&&!item.archived&&transport?
   <Representatives item={item} transport={transport} form={form} onClose={()=>form.discard()&&setOpened(null)}/>:null}
 </section>;
}
