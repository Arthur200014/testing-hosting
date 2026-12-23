import type {TeacherEntryOwner,TeacherAuthActions,TeacherAuthResult,SignInFields,TeacherPublicWrite} from './contracts';

const cancelled={kind:'cancelled'} as const;
const enter={kind:'entered'} as const;
const statusOf=(e:unknown)=>typeof e==='object'&&!!e&&'status' in e&&typeof e.status==='number'?e.status:undefined;
const errorText=(e:unknown)=>statusOf(e)===429?'Слишком много попыток. Попробуйте позже.':
  e instanceof Error?e.message:'Не удалось выполнить действие. Попробуйте ещё раз.';

/** Existing controller remains the sole session/credential/API owner.
 * These are sequencing adapters, not another fetcher or session store. */
export function createTeacherAuthActions<S>(owner:TeacherEntryOwner<S>):TeacherAuthActions{
  async function signIn(fields:SignInFields,active:()=>boolean):Promise<TeacherAuthResult>{
    if(!active())return cancelled;
    try{
      const answer=await owner.startTeacherSession(fields);
      if(!active())return cancelled;
      if(answer.kind==='workspaces'){
        const rows=answer.rows.filter(r=>typeof r.slug==='string'&&r.slug.trim()&&
          (r.role==='owner'||r.role==='teacher'));
        return rows.length?{kind:'workspace-choices',rows}:{kind:'error',message:'Нет доступных рабочих пространств.'};
      }
      await owner.enterTeacherSession(answer.session);
      return enter;
    }catch(error){return active()?{kind:'error',message:errorText(error)}:cancelled;}
  }
  async function submit(input:TeacherPublicWrite,active:()=>boolean):Promise<TeacherAuthResult>{
    if(!active())return cancelled;
    const {email,password}=input.body;
    const accept=input.path==='teacher-invitation-acceptance';
    try{await owner.publicWrite(input);}
    catch(error){
      if(!active())return cancelled;
      const status=statusOf(error);
      if(status===undefined||status>=500){
        return {kind:'show-login',email,message:accept?
          'Не удалось подтвердить принятие приглашения. Сначала попробуйте войти.':
          'Не удалось подтвердить создание аккаунта. Сначала попробуйте войти.'};
      }
      return {kind:'error',message:accept&&status===404?'Проверьте пространство, почту и срок действия кода.':
        !accept&&status===409?'Если у вас уже есть аккаунт, войдите с обычным паролем.':
        input.path==='teacher-registrations'&&status===401?'Проверьте код подтверждения и пространство.':errorText(error)};
    }
    if(!active())return cancelled;
    if(accept)return {kind:'show-login',email,message:'Доступ открыт. Войдите со своим паролем.'};
    const workspace=input.path==='teacher-registrations'?input.body.workspace:undefined;
    const attempted=await signIn({email,password,workspace},active);
    // Registration is confirmed. Never repeat it because follow-up sign-in failed.
    return attempted.kind==='entered'||attempted.kind==='cancelled'?attempted:
      {kind:'show-login',email,message:'Аккаунт создан. Войдите с выбранной почтой и паролем.'};
  }
  return {
    signIn,
    register:(body,active)=>submit({path:'teacher-signups',body},active),
    claim:(body,active)=>submit({path:'teacher-registrations',body},active),
    acceptInvitation:(body,active)=>submit({path:'teacher-invitation-acceptance',body},active),
  };
}
