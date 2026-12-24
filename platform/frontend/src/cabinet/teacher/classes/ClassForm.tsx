import {TasSelect} from '../../shared/TasSelect';
import {useEffect,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import {COVER_LABELS,coverValue} from './model.js';
import {Sheet} from './Sheet.js';
import type {ClassCard,ClassCommands,ClassesData,ClassKind,Cover,GroupInput,NewStudentInput,SavedClass,SettingsInput} from './types.js';

const studentFields=[['grade','Класс'],['targetScore','Целевой балл'],['targetGrade','Целевая оценка'],
  ['initialScore','Исходный балл'],['initialPrimaryScore','Исходный первичный балл'],
  ['initialGrade','Исходная оценка'],['parentName','Имя родителя']] as const;
const contactFields=[['contactPhone','Телефон'],['contactMessenger','Мессенджер'],['contactSource','Источник']] as const;
const val=(form:FormData,key:string)=>String(form.get(key)??'').trim();
const optional=(form:FormData,key:string)=>val(form,key)||null;

export function ClassForm({kind,data,initialMembershipId,existing,commands,onClose,onChooseFormat,onSaved,onStudentCreated}:
  {kind:ClassKind;data:ClassesData;initialMembershipId?:string;existing?:ClassCard;commands:ClassCommands;onClose:()=>void;
   onChooseFormat?:()=>void;onSaved:(item:SavedClass)=>void;onStudentCreated:()=>void}) {
  const saved=existing?.saved, alive=useRef(false), busyGuard=useRef(false);
  const recovered=useRef<string|null>(null);
  const [mode,setMode]=useState<'existing'|'new'>('existing');
  const [membershipId,setMembershipId]=useState(initialMembershipId??'');
  const [members,setMembers]=useState(()=>new Set(existing?.members.map(m=>m.membershipId)));
  const [covered,setCover]=useState<Cover>(coverValue(saved?.coverStyle));
  const [durationOn,setDurationOn]=useState(saved?.durationMinutes!=null);
  const [priceOn,setPriceOn]=useState(saved?.priceAmount!=null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[partial,setPartial]=useState(false),[confirmClose,setConfirmClose]=useState(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const close=()=>{if(busyGuard.current)return;if(partial&&!confirmClose){setConfirmClose(true);return;}onClose();};
  const isEdit=Boolean(existing?.target), isGroup=kind==='group';
  const unavailableMembers=existing?.members.filter(m=>!data.students.some(s=>s.membershipId===m.membershipId))??[];
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busyGuard.current||!event.currentTarget.reportValidity())return;
    const form=new FormData(event.currentTarget), title=val(form,'title');
    const duration=durationOn?Number(val(form,'duration')):null;
    const price=priceOn?Number(val(form,'price')):null;
    const currency=val(form,'currency') as NonNullable<SettingsInput['priceCurrency']>;
    const basis=val(form,'basis') as NonNullable<SettingsInput['priceBasis']>;
    const capacity=Number(val(form,'capacity'));
    const studentName=val(form,'studentName'), programId=val(form,'studentProgram');
    const notes=[...contactFields.map(([key,label])=>val(form,key)?label+': '+val(form,key):''),val(form,'notes')].filter(Boolean).join('\n');
    if(!title||title.length>50){setError('Введите название от 1 до 50 символов.');return;}
    if(duration!=null&&(!Number.isInteger(duration)||duration<15||duration>240||duration%5)){setError('Укажите длительность от 15 до 240 минут с шагом 5.');return;}
    if(price!=null&&(!Number.isFinite(price)||price<0||price>10_000_000||Math.abs(price*100-Math.round(price*100))>0.0001||!['RUB','EUR','USD'].includes(currency)||!['lesson','month'].includes(basis))){setError('Проверьте цену, валюту и период оплаты.');return;}
    if(isGroup&&(!Number.isInteger(capacity)||capacity<1||capacity>20||members.size>capacity)){
      setError('Укажите от 1 до 20 мест. Мест не может быть меньше, чем участников.');return;
    }
    if(!isGroup&&!isEdit&&!recovered.current){
      if(mode==='existing'&&!data.students.some(s=>s.membershipId===membershipId)){setError('Выберите ученика.');return;}
      if(mode==='new'&&(!studentName||!data.programs.some(p=>p.id===programId)||notes.length>4096)){
        setError('Проверьте имя и программу ученика. Заметки с контактами: не более 4096 символов.');return;
      }
    }
    const settings:SettingsInput={title,description:val(form,'description'),coverStyle:covered,
      durationMinutes:duration,priceAmount:price,priceCurrency:priceOn?currency:null,priceBasis:priceOn?basis:null,
      allowLessonChat:saved?.allowLessonChat??false,allowPrivateMessages:saved?.allowPrivateMessages??false};
    busyGuard.current=true;setBusy(true);setError('');setConfirmClose(false);
    try {
      let result:SavedClass;
      if(isGroup) {
        const input:GroupInput={kind:'group',...settings,memberIds:[...members],capacity,autoApproveInvites:form.has('autoApproveInvites')};
        result=existing?.target?await commands.edit(existing.target,input):await commands.create(input);
      } else if(existing?.target) {
        result=await commands.edit(existing.target,{kind:'individual',...settings});
      } else {
        let memberId=recovered.current??membershipId;
        if(!recovered.current&&mode==='new'){
          const profile={grade:optional(form,'grade'),targetScore:optional(form,'targetScore'),targetGrade:optional(form,'targetGrade'),
            initialScore:optional(form,'initialScore'),initialPrimaryScore:optional(form,'initialPrimaryScore'),initialGrade:optional(form,'initialGrade'),
            parentName:optional(form,'parentName'),notes:notes||null} satisfies NewStudentInput['profile'];
          const pupil=await commands.createStudent({studentName,programId,profile});
          if(!alive.current)return;
          if(!pupil.membershipId)throw new Error('Не получен идентификатор ученика. Обновите список учеников.');
          recovered.current=pupil.membershipId;memberId=pupil.membershipId;setPartial(true);onStudentCreated();
        }
        result=await commands.create({kind:'individual',...settings,studentMembershipId:memberId});
      }
      if(alive.current)onSaved(result);
    } catch (reason) {
      if(alive.current)setError(reason instanceof Error?reason.message:'Не удалось сохранить класс. Попробуйте ещё раз.');
    } finally {busyGuard.current=false;if(alive.current)setBusy(false);}
  }
  return <Sheet title={isEdit?'Изменить класс':isGroup?'Создать групповой класс':'Создать индивидуальный класс'} onClose={close} busy={busy}>
    <form className="tas-class-form" onSubmit={submit}>
      {onChooseFormat&&!partial&&<button className="tas-class-format-return" type="button" onClick={onChooseFormat} disabled={busy}>← К выбору формата</button>}
      <fieldset disabled={busy}>
        <label>Название класса<input name="title" autoFocus required maxLength={50} defaultValue={saved?.title??''}/></label>
        {!isGroup&&!isEdit&&!partial?<><label>Ученик<TasSelect aria-label="Как добавить ученика" value={mode} onChange={e=>setMode(e.currentTarget.value==='new'?'new':'existing')}>
          <option value="existing">Из списка</option><option value="new" disabled={!data.programs.length}>Новый ученик</option>
        </TasSelect></label>
        {mode==='existing'?<label>Выберите ученика<TasSelect name="studentMembershipId" value={membershipId} required onChange={e=>setMembershipId(e.currentTarget.value)}>
          <option value="">Не выбран</option>{data.students.map(s=><option key={s.membershipId} value={s.membershipId}>{s.studentName} · {s.programName}</option>)}
        </TasSelect></label>:<>
          <label>Имя ученика<input name="studentName" required maxLength={200}/></label>
          <label>Программа<TasSelect name="studentProgram" required defaultValue=""><option value="">Выберите программу</option>{data.programs.map(p=><option key={p.id} value={p.id}>{p.displayName}</option>)}</TasSelect></label>
          <details><summary>Профиль и контакты ученика</summary><div className="tas-class-form-grid">{[...studentFields,...contactFields].map(([key,label])=><label key={key}>{label}<input name={key} maxLength={200}/></label>)}</div><label>Заметки<textarea name="notes" maxLength={4096}/></label></details>
        </>}</>:null}
        {partial?<p role="status">Ученик уже добавлен. Повторное сохранение не создаст второго ученика.</p>:null}
        {isGroup?<><label>Количество мест<input name="capacity" type="number" min={Math.max(1,members.size)} max={20} required defaultValue={existing?.capacity??8}/></label>
          <details open><summary>Выбрать участников · {members.size}</summary><div className="tas-class-member-picker">
            {data.students.map(s=><label className="tas-class-check" key={s.membershipId}>
              <input type="checkbox" checked={members.has(s.membershipId)} onChange={e=>{const checked=e.currentTarget.checked;setMembers(current=>{const next=new Set(current);if(checked)next.add(s.membershipId);else next.delete(s.membershipId);return next;});}}/>{s.studentName} · {s.programName}
            </label>)}
            {unavailableMembers.map(s=><label className="tas-class-check" key={s.membershipId}><input type="checkbox" checked disabled/>{s.name} · уже в классе</label>)}
            {!data.students.length&&!unavailableMembers.length?<p>В списке пока нет учеников.</p>:null}
          </div></details><label className="tas-class-check"><input name="autoApproveInvites" type="checkbox" defaultChecked={existing?.autoApproveInvites??false}/>Подтверждать заявки по ссылке автоматически</label></>:null}
        <label>Описание <span>(необязательно)</span><textarea name="description" rows={2} maxLength={200} defaultValue={saved?.description??''}/></label>
        <div className="tas-class-cover" role="group" aria-label="Обложка">{Object.entries(COVER_LABELS).map(([id,label])=><button type="button" key={id} data-cover={id} aria-pressed={covered===id} onClick={()=>setCover(coverValue(id))}>{label}</button>)}</div>
        <details>
          <summary>Длительность и стоимость</summary>
          <label className="tas-class-check"><input type="checkbox" checked={durationOn} onChange={e=>setDurationOn(e.currentTarget.checked)}/>Указать длительность</label>
          {durationOn?<label>Минуты<input type="number" name="duration" min={15} max={240} step={5} defaultValue={saved?.durationMinutes??60} required/></label>:null}
          <label className="tas-class-check"><input type="checkbox" checked={priceOn} onChange={e=>setPriceOn(e.currentTarget.checked)}/>Указать стоимость</label>
          {priceOn?<div className="tas-class-form-grid">
          <label>Сумма<input type="number" name="price" min={0} max={10_000_000} step="0.01" defaultValue={saved?.priceAmount??''} required/></label>
          <label>Валюта<TasSelect name="currency" defaultValue={saved?.priceCurrency??'RUB'}><option>RUB</option><option>EUR</option><option>USD</option></TasSelect></label>
          <label>Период<TasSelect name="basis" defaultValue={saved?.priceBasis??'lesson'}><option value="lesson">За занятие</option><option value="month">За месяц</option></TasSelect></label>
          </div>:null}
        </details>
      </fieldset>
      {error?<p className="tas-class-error" role="alert">{error}</p>:null}
      {confirmClose?<p role="alert">Ученик останется в кабинете, но класс не будет создан. Нажмите «Закрыть» ещё раз, чтобы выйти.</p>:null}
      <div className="tas-classes-actions"><button type="button" onClick={close} disabled={busy}>{confirmClose?'Закрыть':'Отмена'}</button>
        <button className="tas-class-primary" type="submit" disabled={busy}>{busy?'Сохраняется…':isEdit?'Сохранить':'Создать класс'}</button></div>
    </form>
  </Sheet>;
}
