import {TelegramLoginButton} from '../../shared/TelegramAccount';
import {EntryLoading,EntryBusyMark} from '../../shared/EntryLoading';
import {TasSelect} from '../../shared/TasSelect';
import {useEntryMotion} from '../../shared/entry-motion';
import {useEffect,useId,useRef,useState,type FormEvent,type ReactNode} from 'react';
import type {TeacherAuthActions,TeacherAuthResult,TeacherWorkspaceChoice} from './contracts';
import './teacher-auth-entry.css';

type Mode='login'|'signup'|'claim'|'invite';
type Restoration='restoring'|'restore-error'|'sign-in';
export type TeacherAuthEntryProps=Readonly<{
  scopeKey:string;phase:Restoration;actions:TeacherAuthActions;
  /** True only after the actual cabinet has verified the separately admitted deep link. */
  formula17?:boolean;
  allowSignup?:boolean;allowClaim?:boolean;allowInvite?:boolean;
  sessionNotice?:string;onRestoreRetry:()=>void;
  /** Existing owner says false immediately on logout/scope change, before a stale reply can mount. */
  canCommit:()=>boolean;
}>;
const field=(data:FormData,key:string)=>String(data.get(key)??'');
const busyText:Record<Mode,string>={login:'Входим…',signup:'Создаём аккаунт…',claim:'Подключаем кабинет…',invite:'Принимаем приглашение…'};
const buttonText:Record<Mode,string>={login:'Войти',signup:'Создать аккаунт',claim:'Подключить кабинет',invite:'Принять приглашение'};
function ScopedEntry({host}:{host:TeacherAuthEntryProps}){
  const [mode,setMode]=useState<Mode>('login'),[choices,setChoices]=useState<readonly TeacherWorkspaceChoice[]>([]);
  const [email,setEmail]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState('');
  const [busy,setBusy]=useState(false),[focusRequest,setFocusRequest]=useState(0);
  const pending=useRef(false),active=useRef(true),focusPassword=useRef(false);
  const current=useRef(host);current.current=host;
  const title=useId(),stateError=useRef<HTMLParagraphElement>(null),formRef=useRef<HTMLFormElement>(null);
  const workspaceSelect=useRef<HTMLSelectElement>(null);
  const {headingRoot,...stepMotion}=useEntryMotion(host.phase==='sign-in'?(choices.length?'choose-workspace':mode):host.phase,busy);
  useEffect(()=>{
    active.current=true;
    return ()=>{active.current=false;};
  },[]);
  useEffect(()=>{if(error)stateError.current?.focus();},[error]);
  useEffect(()=>{if(choices.length)workspaceSelect.current?.focus();},[choices]);
  useEffect(()=>{
    if(host.phase!=='sign-in')return;
    const node=formRef.current?.querySelector<HTMLInputElement>(focusPassword.current?'input[name="password"]':'input:not([type="hidden"])');
    focusPassword.current=false;node?.focus();
  },[mode,host.phase,focusRequest]);
  function transition(next:Mode){
    if(pending.current||host.phase!=='sign-in')return;
    setError('');focusPassword.current=false;setNotice('');setChoices([]);setMode(next);
  }
  function showLogin(result:Extract<TeacherAuthResult,{kind:'show-login'}>){
    focusPassword.current=true;setEmail(result.email);setError('');setNotice(result.message);setChoices([]);setMode('login');setFocusRequest(k=>k+1);
  }
  function stillActive(){return active.current&&current.current.phase==='sign-in'&&current.current.canCommit();}
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const form=e.currentTarget;
    if(pending.current||!stillActive()||!form.reportValidity())return;
    const data=new FormData(form),email=field(data,'email').trim(),password=field(data,'password'),
      workspace=field(data,'workspace').trim();
    if((mode==='signup'||mode==='claim')&&password!==field(data,'confirmPassword')){
      setError('Пароли не совпадают.');return;
    }
    if(mode==='invite'&&!/^[a-f0-9]{48}$/i.test(field(data,'code').trim())){
      setError('Проверьте код приглашения: в нём 48 символов.');return;
    }
    const action=host.actions;
    pending.current=true;setBusy(true);setError('');setNotice('');
    let preserveLoginPassword=false;
    try{
      const result=await (mode==='login'?action.signIn({email,password,workspace:choices.length?workspace:undefined},stillActive):
        mode==='signup'?action.register({email,password},stillActive):
        mode==='claim'?action.claim({email,password,workspace,claimCode:field(data,'claimCode').trim()},stillActive):
        action.acceptInvitation({email,password,workspace,code:field(data,'code').trim()},stillActive));
      if(!stillActive())return;
      if(result.kind==='workspace-choices'&&mode==='login'){
        preserveLoginPassword=true;setChoices(result.rows);return;
      }
      if(result.kind==='error'){setChoices([]);setError(result.message);}
      else if(result.kind==='show-login')showLogin(result);
    }catch{
      if(stillActive())setError('Не удалось завершить действие. Попробуйте войти или обновить страницу.');
    }finally{
      if(!preserveLoginPassword)for(const input of form.querySelectorAll<HTMLInputElement>('input[type=password]'))input.value='';
      pending.current=false;
      if(active.current)setBusy(false);
    }
  }
  const header:Record<Mode,string>={
    login:host.formula17?'Кухня формул · №17':'Ваши занятия в одном месте',
    signup:'Создайте аккаунт преподавателя',claim:'Подключение кабинета',invite:'Вход по приглашению',
  };
  if(host.phase==='restoring')return <EntryLoading headingRef={headingRoot}/>;
  if(host.phase!=='sign-in')return <main ref={headingRoot} {...stepMotion} className="tas-teacher-entry" aria-labelledby={title}>
    <section className="tae-panel" data-tas-surface>
      <p className="tae-brand">Teacher AI Student</p><h1 id={title}>Не удалось восстановить вход</h1>
      <><p role="alert">{host.sessionNotice||'Проверьте подключение и повторите попытку.'}</p><button className="tae-primary" onClick={host.onRestoreRetry}>Повторить</button></>
    </section>
  </main>;

  const login=mode==='login',setup=mode==='signup'||mode==='claim';
  const passwordInput=<label>{setup?'Новый пароль, от 16 символов':'Пароль'}
    <input name="password" type="password" required minLength={setup?16:undefined} maxLength={1024}
      autoComplete={setup?'new-password':'current-password'} onInput={()=>{if(login&&choices.length)setChoices([]);}}/>
  </label>;
  let fields:ReactNode;
  if(login)fields=<><label>Почта преподавателя<input name="email" type="email" required autoComplete="username" maxLength={320}
    value={email} onChange={event=>{setEmail(event.target.value);if(choices.length)setChoices([]);}}/></label>{passwordInput}
    {choices.length>0&&<label>Выберите кабинет<TasSelect name="workspace" ref={workspaceSelect} data-tas-select-native required>
      {choices.map(row=><option key={row.slug} value={row.slug}>{row.slug} · {row.role==='owner'?'владелец':'преподаватель'}</option>)}
    </TasSelect></label>}</>;
  else fields=<>
    {mode==='claim'&&<p className="tae-muted">Введите данные кабинета с импортированными учениками и код, который выдал администратор.</p>}
    {(mode==='claim'||mode==='invite')&&<label>{mode==='claim'?'Пространство с импортированными учениками':'Пространство'}
      <input name="workspace" required defaultValue={mode==='claim'?'tas-main':undefined} autoComplete="organization" spellCheck={false}/></label>}
    <label>{mode==='invite'?'Почта из приглашения':'Ваша почта'}<input name="email" type="email" required autoComplete="username" maxLength={320}/></label>
    {mode==='invite'&&<label>Код приглашения<input name="code" type="password" required autoComplete="off" maxLength={48} spellCheck={false}/></label>}
    {passwordInput}
    {setup&&<label>Повторите пароль<input name="confirmPassword" type="password" required minLength={16} maxLength={1024} autoComplete="new-password"/></label>}
    {mode==='claim'&&<label>Код подтверждения владельца<input name="claimCode" type="password" required minLength={24} autoComplete="off" spellCheck={false}/></label>}
    {mode==='invite'&&<p className="tae-muted">Если у вас уже есть аккаунт, используйте его пароль. Для нового аккаунта придумайте пароль от 16 символов.</p>}
  </>;
  return <main ref={headingRoot} {...stepMotion} className="tas-teacher-entry" aria-labelledby={title}>
    <section className="tae-panel" data-tas-surface>
      <p className="tae-brand">Teacher AI Student <span>Кабинет преподавателя</span></p>
      <h1 id={title}>{header[mode]}</h1>
      {login&&<p className="tae-muted">{host.formula17?'Войдите как преподаватель TAS, чтобы открыть или создать занятие.':'Войдите в кабинет, чтобы работать с учениками и занятиями.'}</p>}
      {error&&<p role="alert" ref={stateError} tabIndex={-1} className="tae-notice">{error}</p>}
      {(notice||host.sessionNotice)&&!error&&<p role="status" className="tae-notice">{notice||host.sessionNotice}</p>}
      <form ref={formRef} key={mode} onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy}>{fields}<button type="submit" className="tae-primary">{busy?<><EntryBusyMark/>{busyText[mode]}</>:buttonText[mode]}</button></fieldset>
      </form>
      {login&&!choices.length&&<TelegramLoginButton role="teacher" disabled={busy}/>}
      <nav className="tae-nav" aria-label="Другие способы входа">
        {mode!=='login'&&<button disabled={busy} onClick={()=>transition('login')}>Вернуться ко входу</button>}
        {host.allowSignup!==false&&mode!=='signup'&&<button disabled={busy} onClick={()=>transition('signup')}>Зарегистрироваться</button>}
        {host.allowInvite!==false&&mode!=='invite'&&<button disabled={busy} onClick={()=>transition('invite')}>Войти по приглашению</button>}
        {host.allowClaim!==false&&mode!=='claim'&&<button disabled={busy} onClick={()=>transition('claim')}>Подключить импортированный кабинет</button>}
      </nav>
      <footer className="tae-footer"><a href="./">О платформе</a><a href="./student.html">Кабинет ученика</a></footer>
    </section>
  </main>;
}
export function TeacherAuthEntry(props:TeacherAuthEntryProps){
  return <ScopedEntry key={props.scopeKey} host={props}/>;
}
