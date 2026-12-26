import {localZone} from '../../shared/local-time';
import {TasSelect} from '../../shared/TasSelect';
import {useEffect,useRef,useState} from 'react';
import {Sheet} from './Sheet.js';
import type {ClassCard,ClassCommands,ClassesData,InviteResult} from './types.js';

function inviteAddress(value:InviteResult,now=Date.now()) {
  if(!/^[a-f0-9]{64}$/i.test(value.code)||!Number.isFinite(Date.parse(value.expiresAt))||Date.parse(value.expiresAt)<=now||
      !Number.isInteger(value.revision)||value.revision<1)return '';
  const url=new URL('./student.html',window.location.href);
  url.hash='invite='+value.code;
  return url.href;
}
const expiryFmt=new Intl.DateTimeFormat('ru-RU',{timeZone:localZone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
export function InviteSheet({item,commands,data,membershipId,onClose,onChanged}:
 {item:ClassCard;commands:ClassCommands;data:ClassesData;membershipId?:string;onClose:()=>void;onChanged:()=>void}) {
  const request=useRef(false), alive=useRef(false), input=useRef<HTMLInputElement>(null), revision=useRef(item.target?.revision);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState(''),[confirm,setConfirm]=useState(false),[revoked,setRevoked]=useState(false);
  const [programId,setProgramId]=useState(()=>data.programs.find(p=>item.programs.length===1&&p.displayName===item.programs[0])?.id??(data.programs.length===1?data.programs[0].id:''));
  const [invite,setInvite]=useState<InviteResult|null>(null);
  const target=item.target, chooseProgram=!!target&&!membershipId&&(target.kind==='group'||item.membershipId===null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const address=invite?inviteAddress(invite):'';
  const existing=!revoked&&item.saved?.invitationStatus==='pending'&&(!item.saved?.invitationExpiresAt||Date.parse(item.saved.invitationExpiresAt)>Date.now());
  const canRevoke=!!invite||existing&&!membershipId;
  async function change(action:'create'|'revoke') {
    if(request.current||!target||target.archived||!revision.current)return;
    if(action==='create'&&chooseProgram&&data.programs.length&&!data.programs.some(p=>p.id===programId)){setError('Выберите программу для ссылки.');return;}
    request.current=true;setBusy(true);setError('');setNote('');setConfirm(false);
    const fresh={...target,revision:Math.max(target.revision,revision.current)};
    try {
      if(action==='create'){
        const result=await commands.invite({target:fresh,...(chooseProgram&&programId?{programId}:{}),...(membershipId?{membershipId}:{})});
        if(!alive.current)return;
        if(!inviteAddress(result))throw new Error('Ссылка не получена или срок её действия истёк.');
        revision.current=result.revision;setInvite(result);setRevoked(false);
      }else{
        await commands.revoke({target:fresh,...(membershipId?{membershipId}:{})});
        if(!alive.current)return;
        setInvite(null);setRevoked(true);setNote('Ссылка отозвана.');
      }
      onChanged();
    }catch(reason){if(alive.current)setError(reason instanceof Error?reason.message:'Не удалось изменить приглашение.');}
    finally{request.current=false;if(alive.current)setBusy(false);}
  }
  async function copy() {
    if(!invite||!inviteAddress(invite)){setError('Срок ссылки истёк. Создайте новую.');return;}
    try {await navigator.clipboard.writeText(inviteAddress(invite));if(alive.current)setNote('Ссылка скопирована.');}
    catch {if(alive.current){input.current?.focus();input.current?.select();setNote('Скопируйте выделенную ссылку вручную.');}}
  }
  return <Sheet title="Приглашение в класс" icon="link" busy={busy} onClose={onClose}>
    <p><strong>{item.title}</strong>{membershipId?<> · {item.members.find(m=>m.membershipId===membershipId)?.name}</>:null}</p>
    <p>Платформа создаст ссылку, но никому её не отправит.</p>
    {chooseProgram&&data.programs.length?<label>Программа<TasSelect value={programId} disabled={busy} onChange={e=>setProgramId(e.currentTarget.value)}>
      <option value="">Выберите программу</option>{data.programs.map(p=><option key={p.id} value={p.id}>{p.displayName}</option>)}
    </TasSelect></label>:null}
    {invite&&address?<><label>Ссылка для ученика<input ref={input} value={address} readOnly autoComplete="off" spellCheck={false}/></label>
      <p className="tas-class-muted">Действует до {expiryFmt.format(Date.parse(invite.expiresAt))}.</p>
      <button type="button" onClick={()=>void copy()}>Скопировать ссылку</button></>:null}
    {error?<p role="alert" className="tas-class-error">{error}</p>:null}
    {note?<p role="status">{note}</p>:null}
    {confirm?<p role="alert">Старая ссылка перестанет работать. Отозвать её?</p>:null}
    <div className="tas-classes-actions">
      {canRevoke?<button type="button" disabled={busy} onClick={()=>confirm?void change('revoke'):setConfirm(true)}>{confirm?'Подтвердить отзыв':'Отозвать ссылку'}</button>:null}
      <button type="button" className="tas-class-primary tcB" disabled={busy||chooseProgram&&!!data.programs.length&&!programId} onClick={()=>void change('create')}>
        {busy?'Подождите…':invite||existing?'Создать новую ссылку':'Создать ссылку'}
      </button>
    </div>
  </Sheet>;
}
