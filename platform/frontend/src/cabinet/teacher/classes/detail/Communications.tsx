import {TasSelect} from '../../../shared/TasSelect';
import {useRef,useState} from 'react';
import type {ClassAnnouncementView} from '../../../../../../contracts/teacher-read.generated';
import {Sheet} from '../Sheet.js';
import type {ClassCard} from '../types.js';
import type {ClassDetailReads,ClassDetailTransport,RepresentativeRead} from './contract.js';
import {classKey,formValue,isId,moscowLabel} from './contract.js';
import {LoadState,useScoped,useWrite} from './shared.js';
import type {FormControl} from './shared.js';

export function Announcements({item,reads,transport,form,onClose}:{item:ClassCard;reads?:ClassDetailReads;transport:ClassDetailTransport;form:FormControl;onClose:()=>void}) {
 const target=item.target!, path='class-announcements/'+target.kind+'/'+encodeURIComponent(target.id);
 const write=useWrite(form.busy);
 const remote=useScoped({key:classKey(target)+' announcements',load:signal=>reads?reads.listClassAnnouncements(target.kind,target.id,signal):
   transport.read<ClassAnnouncementView[]>('teacher/'+path,signal)});
 const [changes,setChanges]=useState<ReadonlyMap<string,ClassAnnouncementView|null>>(()=>new Map()),[withdraw,setWithdraw]=useState(''),[note,setNote]=useState('');
 const rows=new Map((remote.data??[]).map(row=>[row.id,row]));
 for(const [id,value] of changes){if(value)rows.set(id,value);else rows.delete(id);}
 return <Sheet title="Объявления класса" busy={write.busy} onClose={onClose}>
  <LoadState {...remote} variant="list" rows={3}/>
  {remote.data?<form className="tas-class-detail-form tcF" onChange={()=>form.dirty(true)} onSubmit={event=>{
   event.preventDefault();
   const element=event.currentTarget, values=new FormData(element), title=formValue(values,'title'),body=formValue(values,'body');
   if(!title||title.length>120||!body||body.length>4000){write.setError('Введите заголовок и текст объявления.');return;}
   void write.run(()=>transport.mutation<ClassAnnouncementView>('classAnnouncement:'+target.id,path,()=>({title,body})),published=>{
    if(!isId(published.id))throw new Error('Сервер не подтвердил публикацию.');
    setChanges(current=>new Map(current).set(published.id,published));element.reset();form.dirty(false);setNote('Объявление опубликовано.');
   });
  }}><fieldset disabled={write.busy}>
   <label>Заголовок<input name="title" maxLength={120} required/></label>
   <label>Текст<textarea name="body" maxLength={4000} rows={4} required/></label>
   <button className="tas-class-primary tcB" type="submit">Опубликовать в классе</button>
  </fieldset></form>:null}
  {write.error?<p role="alert">{write.error}</p>:null}{note?<p role="status">{note}</p>:null}
  {rows.size?<ul className="tcd-list tcL">{[...rows.values()].sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).slice(0,50).map(row=><li key={row.id}>
   <div><strong>{row.title}</strong><p className="tcd-long tcLg">{row.body}</p><span>{moscowLabel(row.publishedAt)}</span></div>
   {withdraw===row.id?<div className="tcd-row tcRw">
    <button type="button" disabled={write.busy} onClick={()=>setWithdraw('')}>Оставить</button>
    <button type="button" disabled={write.busy} onClick={()=>void write.run(()=>transport.postEmpty('teacher/'+path+'/'+encodeURIComponent(row.id)+'/withdraw'),
      ()=>{setChanges(current=>new Map(current).set(row.id,null));setWithdraw('');setNote('Объявление снято с публикации.');})}>Подтвердить</button>
   </div>:<button type="button" disabled={write.busy||!isId(row.id)} onClick={()=>setWithdraw(row.id)}>Снять с публикации</button>}
  </li>)}</ul>:remote.data?<p>Объявлений пока нет.</p>:null}
 </Sheet>;
}
const statusText:Record<string,string>={pending:'Ожидает входа',active:'Доступ открыт',expired:'Срок истёк',revoked:'Доступ закрыт'};
type RepDraft=Readonly<{membershipId:string;name:string;requestId:string;code:string}>;
export function Representatives({item,transport,form,onClose}:{item:ClassCard;transport:ClassDetailTransport;form:FormControl;onClose:()=>void}) {
 const target=item.target!, path='teacher/class-representatives/'+target.kind+'/'+encodeURIComponent(target.id);
 const write=useWrite(form.busy);
 const remote=useScoped({key:classKey(target)+' reps',load:signal=>transport.read<RepresentativeRead[]>(path,signal)});
 const [changes,setChanges]=useState<ReadonlyMap<string,RepresentativeRead>>(()=>new Map()),[closeId,setCloseId]=useState('');
 const [link,setLink]=useState<{url:string;row:RepresentativeRead}|null>(null),[note,setNote]=useState('');
 const draft=useRef<RepDraft|null>(null),input=useRef<HTMLInputElement>(null);
 const pupils=item.members.filter(x=>x.approved),rows=new Map((remote.data??[]).map(x=>[x.id,x]));
 for(const [id,value] of changes)rows.set(id,value);
 return <Sheet title="Представители класса" busy={write.busy} onClose={onClose}>
  <p>Ссылка создаётся только для выбранного ученика. Платформа никому её не отправляет.</p>
  <LoadState {...remote} variant="list" rows={2}/>
  {remote.data&&pupils.length?<form className="tas-class-detail-form tcF" onChange={()=>form.dirty(true)} onSubmit={event=>{
   event.preventDefault();
   const element=event.currentTarget,d=new FormData(element),membershipId=formValue(d,'member'),name=formValue(d,'name');
   if(!pupils.some(x=>x.membershipId===membershipId)||!name||name.length>100){write.setError('Выберите ученика и укажите имя представителя.');return;}
   if(draft.current&&(draft.current.membershipId!==membershipId||draft.current.name!==name)){
    write.setError('Предыдущий запрос не подтверждён. Повторите отправку с теми же данными или обновите список.');return;
   }
   const safeDraft=draft.current??{requestId:crypto.randomUUID(),membershipId,name,
    code:Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('')};
   draft.current=safeDraft;
   void write.run(async()=>{
     try{return await transport.api<RepresentativeRead>(path,{method:'POST',body:safeDraft});}
     catch(reason){
       if(typeof reason==='object'&&reason!==null&&'status' in reason&&typeof reason.status==='number'&&reason.status<500)draft.current=null;
       throw reason;
     }
   },result=>{
     if(!isId(result.id)||result.membershipId!==membershipId||!Number.isFinite(Date.parse(result.expiresAt)))throw new Error('Сервер вернул неполное приглашение.');
     const url=new URL('./student.html',window.location.href);url.hash='representative='+safeDraft.code;
     setLink({url:url.href,row:result});setChanges(current=>new Map(current).set(result.id,result));draft.current=null;
     element.reset();form.dirty(false);setNote('Ссылка создана.');setTimeout(()=>input.current?.select(),0);
   });
  }}><fieldset disabled={write.busy}>
   <label>Ученик<TasSelect name="member" defaultValue={pupils.length===1?pupils[0].membershipId:''} required>
    <option value="">Выберите ученика</option>{pupils.map(x=><option key={x.membershipId} value={x.membershipId}>{x.name}</option>)}
   </TasSelect></label><label>Имя представителя<input name="name" required maxLength={100}/></label>
   <button className="tas-class-primary tcB" type="submit">Создать ссылку</button>
  </fieldset></form>:remote.data?<p>В классе нет подтверждённых учеников.</p>:null}
  {link?<><label>Ссылка для представителя<input ref={input} value={link.url} readOnly autoComplete="off" spellCheck={false}/></label>
   <p>{link.row.name} · действует до {moscowLabel(link.row.expiresAt)}</p>
   <button type="button" onClick={()=>void (async()=>{
    if(!Number.isFinite(Date.parse(link.row.expiresAt))||Date.parse(link.row.expiresAt)<=Date.now()){setLink(null);setNote('Срок ссылки истёк.');return;}
    try {await navigator.clipboard.writeText(link.url);setNote('Ссылка скопирована.');}
    catch {input.current?.focus();input.current?.select();setNote('Скопируйте выделенную ссылку вручную.');}
   })()}>Скопировать ссылку</button></>:null}
  {write.error?<p role="alert">{write.error}</p>:null}{note?<p role="status">{note}</p>:null}
  {rows.size?<ul className="tcd-list tcL">{[...rows.values()].slice(0,50).map(row=><li key={row.id}>
   <div><strong>{row.name}</strong><span>{pupils.find(p=>p.membershipId===row.membershipId)?.name??'Ученик'} · {statusText[row.status]??row.status}</span></div>
   {closeId===row.id?<div className="tcd-row tcRw"><button type="button" disabled={write.busy} onClick={()=>setCloseId('')}>Отмена</button>
    <button type="button" disabled={write.busy} onClick={()=>void write.run(()=>transport.postEmpty(path+'/'+encodeURIComponent(row.id)+'/revoke'),()=>{
     setChanges(current=>new Map(current).set(row.id,{...row,status:'revoked'}));if(link?.row.id===row.id)setLink(null);
     setCloseId('');setNote('Доступ закрыт.');
    })}>Подтвердить</button></div>:['active','pending'].includes(row.status)?<button type="button" disabled={write.busy||!isId(row.id)} onClick={()=>setCloseId(row.id)}>Закрыть доступ</button>:null}
  </li>)}</ul>:remote.data?<p>Приглашений пока нет.</p>:null}
 </Sheet>;
}
