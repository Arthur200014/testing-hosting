import {ChapterTitle} from '../../shared/ChapterTitle';
import {FormHeading} from '../../shared/FormPresentation';
import {TeacherReminders} from '../reminders/TeacherReminders';
import {WorkspaceUsage} from '../usage/WorkspaceUsage';
import {useSectionMotion} from '../../shared/motion';
import {useReadReveal} from '../../shared/ReadState';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {ActionIcon} from '../../action-icon';
import {useEffect,useId,useRef,useState,type FormEvent,type ReactNode,type RefObject} from 'react';
import {PROFILE,SETTINGS,TEAM,isBankLink,isId,localExpiry,normalizeLabel,roleName,validLabel,
  type NewInvitation,type TeacherProfileHost,type Settings,type TeacherProfile,type WorkspaceAccess} from './contracts';
import './profile-route.css';

type Tab='personal'|'reminders'|'payment'|'password'|'team'|'usage';
type Notice={text:string;error?:boolean};
type Confirm={question:string;label:string;accept:()=>void};
type Resource<T>={phase:'loading'|'ready'|'error';value?:T};
const EMPTY={phase:'loading'} as const;
const field=(form:HTMLFormElement,name:string)=>String(new FormData(form).get(name)??'');
const describe=(e:unknown)=>e instanceof Error?e.message:'Действие не выполнено. Попробуйте ещё раз.';
const isTooMany=(e:unknown)=>typeof e==='object'&&!!e&&'status' in e&&e.status===429;

function useResource<T>(enabled:boolean, path:string, host:RefObject<TeacherProfileHost>){
  const [state,set]=useState<Resource<T>>(EMPTY);
  const control=useRef<AbortController|null>(null);
  function refresh(){
    if(!enabled)return;
    control.current?.abort();
    const next=new AbortController();
    control.current=next;
    set(old=>({phase:'loading',value:old.value}));
    void host.current?.request<T>(path,{signal:next.signal}).then(value=>{
      if(!next.signal.aborted)set({phase:'ready',value});
    },()=>{
      if(!next.signal.aborted)set(old=>({phase:'error',value:old.value}));
    });
  }
  useEffect(()=>{
    if(enabled)refresh();else set(EMPTY);
    return ()=>control.current?.abort();
  },[enabled,path]);
  return [state,refresh] as const;
}

function Status({notice}:{notice:Notice|null}){
  return notice?<p className={notice.error?'tap-status tap-error':'tap-status'} role={notice.error?'alert':'status'} data-tas-read-state={notice.error?'error':'success'}>{notice.text}</p>:null;
}
function Panel({title,children,icon}:{title:string;children:ReactNode;icon?:'students'|'settings'|'invoices'|'calendar'}){
  const id=useId();
  return <section className="tap-panel" data-tas-surface aria-labelledby={id}>{icon?<FormHeading icon={icon} title={title} id={id}/>:<h2 id={id}>{title}</h2>}{children}</section>;
}
function Loading({title,retry,error}:{title:string;retry:()=>void;error:boolean}){
  return <Panel title={title}>{error?<><p role="alert" data-tas-read-state="error">Не удалось загрузить данные.</p><button onClick={retry}>Повторить</button></>:<p role="status" data-tas-read-state="loading">Загружаем данные…</p>}</Panel>;
}
function Confirmation({item,close}:{item:Confirm;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),id=useId();
  useNativeDialog(dialog);
  return <dialog ref={dialog} className="tap-dialog" aria-labelledby={id} onCancel={event=>{event.preventDefault();close();}} onClose={close}>
    <FormHeading icon="settings" title={item.question} id={id}/><div className="tap-actions">
      <button onClick={close} autoFocus>Отменить</button>
      <button className="tap-primary" onClick={()=>{close();item.accept();}}>{item.label}</button>
    </div>
  </dialog>;
}

function ScopedProfile({controller,initialTab,shellNavigation}:{controller:TeacherProfileHost;initialTab:Tab;shellNavigation?:boolean}){
  const host=useRef(controller);host.current=controller;
  const [tab,setTab]=useState<Tab>((initialTab==='team'||initialTab==='usage')&&controller.role!=='owner'?'personal':initialTab);
  const mounted=useRef(true),operation=useRef(false),dirtyNow=useRef(false);
  const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false);
  const [notice,setNotice]=useState<Notice|null>(null),[confirm,setConfirm]=useState<Confirm|null>(null);
  const [invitation,setInvitation]=useState<NewInvitation|null>(null),[formKey,resetForm]=useState(0);
  const [reminderRevision,setReminderRevision]=useState(0);
  const heading=useRef<HTMLHeadingElement>(null);
  const workRef=useRef<HTMLDivElement>(null);useSectionMotion(tab,workRef,{kind:'panel'});
  const [account,readAccount]=useResource<TeacherProfile>(true,PROFILE,host);
  const canOwn=controller.role==='owner'&&account.value?.role==='owner';
  const [settings,readSettings]=useResource<Settings>(tab==='reminders'||tab==='payment',SETTINGS,host);
  const [team,readTeam]=useResource<WorkspaceAccess>(canOwn&&tab==='team',TEAM,host);
  const activeResource=tab==='team'?team:tab==='reminders'||tab==='payment'?settings:account;useReadReveal(activeResource.value?'ready':activeResource.phase,workRef,tab);
  function touch(value:boolean){dirtyNow.current=value;setDirty(value);}
  function guard(){
    if(operation.current)return false;
    return !dirtyNow.current||window.confirm('Отменить несохранённый ввод?');
  }
  useEffect(()=>{
    mounted.current=true;
    const unregister=host.current.registerDepartureGuard?.(guard);
    return ()=>{mounted.current=false;unregister?.();};
  },[controller.registerDepartureGuard]);
  function leave(next:Tab){
    if(tab===next||((next==='team'||next==='usage')&&!canOwn)||operation.current)return;
    const change=()=>{
      setNotice(null);setInvitation(null);touch(false);resetForm(k=>k+1);setTab(next);
      requestAnimationFrame(()=>heading.current?.focus());
    };
    if(dirtyNow.current)setConfirm({question:'Отменить несохранённый ввод?',label:'Перейти без сохранения',accept:change});
    else change();
  }
  function finishEditing(){touch(false);resetForm(k=>k+1);}
  function showError(text:string){setNotice({error:true,text});}
  async function act(run:()=>Promise<unknown>,onDone:(value:unknown)=>void,onFinally?:()=>void){
    if(operation.current||!mounted.current)return;
    operation.current=true;setBusy(true);setNotice(null);
    try{const value=await run();if(mounted.current)onDone(value);}
    catch(error){if(mounted.current)showError(tab==='password'&&isTooMany(error)?'Слишком много попыток. Попробуйте позже.':describe(error));}
    finally{operation.current=false;if(mounted.current){onFinally?.();setBusy(false);}}
  }
  function clearPayment(){
    if(!settings.value?.paymentUrl||busy)return;
    setConfirm({question:'Очистить сохранённые реквизиты?',label:'Очистить',accept:()=>{
      void act(()=>host.current.request(SETTINGS+'/payment-details/clear',{method:'POST'}),()=>{
        finishEditing();readSettings();host.current.onSettingsChanged?.();
        setNotice({text:'Реквизиты очищены.'});
      });
    }});
  }
  async function copyRequisites(){
    const saved=settings.value;
    if(!saved?.paymentUrl)return;
    try{
      await navigator.clipboard.writeText([saved.paymentRecipient,saved.paymentBank,saved.paymentUrl].join('\n'));
      if(mounted.current)setNotice({text:'Сохранённые реквизиты скопированы.'});
    }catch{if(mounted.current)showError('Не удалось скопировать. Скопируйте реквизиты из полей вручную.');}
  }
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget;
    if(operation.current||!form.reportValidity())return;
    if(tab==='password'){
      const currentPassword=field(form,'currentPassword'),newPassword=field(form,'newPassword');
      if(newPassword!==field(form,'confirmPassword')){showError('Новые пароли не совпадают.');form.elements.namedItem('confirmPassword') instanceof HTMLElement&&(form.elements.namedItem('confirmPassword') as HTMLElement).focus();return;}
      if(currentPassword===newPassword){showError('Новый пароль должен отличаться от текущего.');return;}
      void act(()=>host.current.request(PROFILE+'/password',{method:'POST',body:{currentPassword,newPassword}}),
        ()=>{form.reset();finishEditing();host.current.onPasswordChanged('Пароль изменён. Войдите с новым паролем.');},
        ()=>{form.reset();touch(false);});
      return;
    }
    if(tab==='team'){
      if(!canOwn||team.phase!=='ready')return;
      const email=field(form,'email').trim();
      void act(()=>host.current.request<NewInvitation>(TEAM+'/invitations',{method:'POST',body:{email}}),data=>{
        // Display the returned code only once. Never store, replay or send it.
        const created=data as NewInvitation;
        if(!created||!isId(created.id)||!/^[a-f0-9]{48}$/i.test(created.code)){
          finishEditing();readTeam();showError('Приглашение могло сохраниться. Код не удалось показать. Проверьте список перед повторным созданием.');return;
        }
        setInvitation(created);
        finishEditing();readTeam();setNotice({text:'Код создан. Передайте его преподавателю лично.'});
      });
      return;
    }
    if(tab==='personal'){
      const name=normalizeLabel(field(form,'displayName'));
      if(!validLabel(name)){showError('Введите имя длиной от 1 до 120 символов.');return;}
      void act(()=>host.current.request(PROFILE,{method:'PATCH',body:{displayName:name}}),()=>{
        finishEditing();readAccount();host.current.onDisplayNameChanged?.(name);setNotice({text:'Имя сохранено.'});
      });
      return;
    }
    if(settings.phase!=='ready')return;
    if(tab==='reminders'){
      const body={lessonReminders:field(form,'lessonReminders')==='on',overdueInvoiceReminders:field(form,'overdueInvoiceReminders')==='on'};
      void act(()=>host.current.request(SETTINGS+'/reminders',{method:'PATCH',body}),()=>{
        finishEditing();readSettings();setReminderRevision(n=>n+1);host.current.onSettingsChanged?.();setNotice({text:'Напоминания сохранены.'});
      });
      return;
    }
    const body={recipient:field(form,'recipient').trim(),bank:field(form,'bank').trim(),url:field(form,'url').trim()};
    if(!validLabel(body.recipient)||!validLabel(body.bank)||!isBankLink(body.url)){
      showError('Укажите получателя, название банка и корректную HTTPS-ссылку на оплату.');return;
    }
    void act(()=>host.current.request(SETTINGS+'/payment-details',{method:'PATCH',body}),()=>{
      finishEditing();readSettings();host.current.onSettingsChanged?.();setNotice({text:'Реквизиты сохранены.'});
    });
  }
  function revoke(id:string,kind:'members'|'invitations'){
    if(!canOwn||team.phase!=='ready'||busy||!isId(id))return;
    const member=kind==='members';
    if(member?!team.value?.members.some(r=>r.id===id&&r.role==='teacher'&&r.isActive):!team.value?.invitations.some(r=>r.id===id))return;
    const text=member?'Закрыть доступ':'Отменить приглашение';
    setConfirm({question:member?'Закрыть доступ преподавателю к этому пространству?':'Отменить это приглашение?',label:text,accept:()=>{
      void act(()=>host.current.request(TEAM+'/'+kind+'/'+id+'/revoke',{method:'POST'}),()=>{
        if(invitation?.id===id)setInvitation(null);
        readTeam();setNotice({text:member?'Доступ закрыт.':'Приглашение отменено.'});
      });
    }});
  }
  const editing=(fields:ReactNode,label:string,ready=true)=>
    <form key={tab+':'+formKey} className="tap-form" onSubmit={submit} onChange={()=>touch(true)}>
      <fieldset disabled={busy||!ready}>{fields}
        <div className="tap-actions"><button type="submit" className="tap-primary">{busy?'Сохраняем…':label}</button>
        <button type="button" disabled={!dirty} onClick={()=>{finishEditing();setNotice(null);}}>Отменить</button></div>
      </fieldset>
    </form>;
  const listTabs=[['personal','Личные данные'],['reminders','Уведомления'],['payment','Реквизиты'],['password','Пароль'],...(canOwn?[['usage','Использование и лимиты']]:[]),...(canOwn&&!shellNavigation?[['team','Доступ команды']]:[])] as [Tab,string][];
  function teamView(){
    if(!canOwn)return <Panel title="Доступ команды"><p>Управление доступно только владельцу рабочего пространства.</p><button onClick={()=>leave('personal')}>В профиль</button></Panel>;
    if(!team.value&&!invitation)return <Loading title="Доступ команды" error={team.phase==='error'} retry={readTeam}/>;
    return <><Panel title="Преподаватели">
      {team.phase==='error'&&<div role="alert">Не удалось обновить список. <button onClick={readTeam}>Повторить загрузку</button></div>}
      {team.value?.members.length?<ul className="tap-list">{team.value.members.map(row=><li key={row.id}><div>
        <strong>{row.email}</strong><span>{roleName(row.role)} · <b data-access={row.isActive?'open':'closed'}>{row.isActive?'Доступ открыт':'Доступ закрыт'}</b></span>
      </div>{row.isActive&&row.role==='teacher'&&<button disabled={busy||team.phase!=='ready'} onClick={()=>revoke(row.id,'members')}>Закрыть доступ</button>}</li>)}</ul>:<p>Участников пока нет.</p>}
    </Panel><Panel title="Пригласить преподавателя" icon="students">
      {editing(<label>Почта преподавателя<input name="email" type="email" required maxLength={320} autoComplete="email"/></label>,'Создать приглашение',team.phase==='ready')}
    </Panel>{invitation&&<Panel title="Код для преподавателя">
      <p>{invitation.email} · до {localExpiry(invitation.expiresAt)}</p>
      <p className="tap-muted">Передайте название пространства и код лично. Код показывается только сейчас.</p>
      <label>Пространство<input readOnly value={account.value?.workspace??''}/></label>
      <label>Одноразовый код<input readOnly autoComplete="off" spellCheck={false} value={invitation.code}/></label>
      <button onClick={()=>setInvitation(null)}>Скрыть код</button>
    </Panel>}<Panel title="Ожидают принятия">
      {team.value?.invitations.length?<ul className="tap-list">{team.value.invitations.map(row=>
        <li key={row.id}><div><strong>{row.email}</strong><span>До {localExpiry(row.expiresAt)}</span></div>
        <button disabled={busy||team.phase!=='ready'} onClick={()=>revoke(row.id,'invitations')}>Отменить приглашение</button></li>)}</ul>:<p>Действующих приглашений нет.</p>}
    </Panel></>;
  }
  const s=settings.value;
  let content:ReactNode;
  if(!account.value||(tab==='personal'&&!dirty&&account.phase==='loading'))content=<Loading title="Профиль" error={account.phase==='error'} retry={readAccount}/>;
  else if(tab==='team')content=teamView();
  else if(tab==='usage')content=canOwn?<WorkspaceUsage host={controller} onBusy={value=>{operation.current=value;setBusy(value);}}/>:<Panel title="Использование и лимиты"><p>Доступно только владельцу рабочего пространства.</p></Panel>;
  else if(tab==='personal')content=<Panel title="Имя и почта" icon="students">
    {editing(<label>Имя в кабинете<input name="displayName" required autoComplete="name" maxLength={120} defaultValue={account.value.displayName??''}/></label>,'Сохранить',account.phase==='ready')}
    {account.phase==='error'&&<div role="alert">Не удалось обновить профиль. <button onClick={readAccount}>Повторить загрузку</button></div>}
    <p><strong>Почта для входа</strong><br/>{account.value.email}</p>
  </Panel>;
  else if(tab==='password')content=<Panel title="Смена пароля" icon="settings">
    <p className="tap-muted">Минимум 16 символов. После смены пароля войдите заново во всех рабочих пространствах.</p>
    {editing(<><label>Текущий пароль<input name="currentPassword" type="password" autoComplete="current-password" maxLength={1024} required/></label>
      <label>Новый пароль<input name="newPassword" type="password" autoComplete="new-password" minLength={16} maxLength={1024} required/></label>
      <label>Повторите новый пароль<input name="confirmPassword" type="password" autoComplete="new-password" minLength={16} maxLength={1024} required/></label></>,'Сменить пароль')}
  </Panel>;
  else if(!s||(!dirty&&settings.phase==='loading'))content=<Loading title={tab==='reminders'?'Встроенные напоминания':'Реквизиты для оплаты'} error={settings.phase==='error'} retry={readSettings}/>;
  else if(tab==='reminders')content=<Panel title="Встроенные напоминания" icon="calendar">
    <p className="tap-muted">Напоминания показываются в этом разделе. Почта, мессенджеры и уведомления браузера недоступны.</p>
    {settings.phase==='error'&&<div role="alert">Не удалось обновить настройки. <button onClick={readSettings}>Повторить загрузку</button></div>}
    {editing(<><label className="tap-choice"><input type="checkbox" name="lessonReminders" defaultChecked={s.lessonReminders}/>Занятие начнётся в ближайшие 30 минут</label>
      <label className="tap-choice"><input type="checkbox" name="overdueInvoiceReminders" defaultChecked={s.overdueInvoiceReminders}/>Есть просроченные счета</label></>,'Сохранить напоминания',settings.phase==='ready')}
  </Panel>;
  else content=<Panel title="Реквизиты для оплаты" icon="invoices">
    <p className="tap-muted">Укажите ссылку, выданную банком. Сохранённые реквизиты можно передать плательщику вручную.</p>
    {settings.phase==='error'&&<div role="alert">Не удалось обновить реквизиты. <button onClick={readSettings}>Повторить загрузку</button></div>}
    {editing(<><label>Получатель<input name="recipient" maxLength={120} required defaultValue={s.paymentRecipient??''}/></label>
      <label>Банк получателя<input name="bank" maxLength={120} required defaultValue={s.paymentBank??''}/></label>
      <label>Ссылка на оплату<input name="url" type="url" maxLength={500} required defaultValue={s.paymentUrl??''}/></label></>,'Сохранить реквизиты',settings.phase==='ready')}
    {s.paymentUrl&&<div className="tap-actions">
      <button className="tas-action-icon" aria-label="Скопировать сохранённые реквизиты" title="Скопировать сохранённые реквизиты" disabled={busy||settings.phase!=='ready'} onClick={()=>void copyRequisites()}><ActionIcon name="copy"/></button>
      <button disabled={busy||settings.phase!=='ready'} onClick={clearPayment}>Очистить реквизиты</button>
    </div>}
  </Panel>;
  return <section className="tas-account-route" aria-label="Профиль преподавателя">
    <header className="tap-heading"><ChapterTitle headingRef={heading} tabIndex={-1} icon={tab==='team'?'students':tab==='usage'?'navReport':'settings'} tone={tab==='usage'?'results':'neutral'}>{tab==='team'?'Доступ команды':tab==='usage'?'Использование и лимиты':'Профиль'}</ChapterTitle>
      {account.value&&<p>{roleName(account.value.role)} · {account.value.workspace}</p>}</header>
    {(!shellNavigation||initialTab!=='team')&&<nav className="tap-nav" aria-label="Разделы профиля">{listTabs.map(([id,text])=>
      <button key={id} disabled={busy} aria-current={tab===id?'page':undefined} onClick={()=>leave(id)}>{text}</button>)}</nav>}
    <Status notice={notice}/>
    <div className="tap-layout"><div ref={workRef} className="tap-work">{tab==='reminders'&&controller.reminderApi&&controller.onOpenReminder&&<TeacherReminders key={reminderRevision} api={controller.reminderApi} open={controller.onOpenReminder}/>} {content}</div><aside className="tas-account-context" aria-label="Сведения о кабинете">
      <Panel title="Кабинет ученика"><a href="./student.html" aria-label="Открыть кабинет ученика">Открыть</a></Panel>
      {controller.onSubscriptions&&<Panel title="Абонементы учеников">
      <button disabled={busy} aria-label="К абонементам" onClick={()=>{if(guard())controller.onSubscriptions?.();}}>Открыть</button></Panel>}
    </aside></div>
    {confirm&&<Confirmation item={confirm} close={()=>setConfirm(null)}/>}
  </section>;
}

export function TeacherProfileRoute({controller,initialTab='personal',shellNavigation}:{controller:TeacherProfileHost;initialTab?:Tab;shellNavigation?:boolean}){
  return <ScopedProfile key={controller.scopeKey+':'+controller.role+':'+initialTab} controller={controller} initialTab={initialTab} shellNavigation={shellNavigation}/>;
}
