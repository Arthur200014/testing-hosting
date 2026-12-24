import {useEffect,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import {Icon} from '../../shared/Icon';
import {TasSelect} from '../../shared/TasSelect';
import {coverValue} from './model.js';
import {Sheet} from './Sheet.js';
import type {ClassCard,ClassCommands,ClassesData,ClassKind,GroupInput,SavedClass,SettingsInput} from './types.js';
import './class-form.css';

const durationOptions=[45,60,90,120] as const;
const val=(form:FormData,key:string)=>String(form.get(key)??'').trim();
type DurationKey=typeof durationOptions[number]|'custom'|'unset';
type Basis=NonNullable<SettingsInput['priceBasis']>;

export function ClassForm({kind:initialKind='individual',data,initialMembershipId,existing,commands,onClose,onSaved}:
  {kind?:ClassKind;data:ClassesData;initialMembershipId?:string;existing?:ClassCard;commands:ClassCommands;
   onClose:()=>void;onSaved:(item:SavedClass)=>void}) {
  const saved=existing?.saved, alive=useRef(false), busyGuard=useRef(false);
  const isEdit=Boolean(existing?.target), fixedKind=isEdit||Boolean(initialMembershipId);
  const [kind,setKind]=useState<ClassKind>(initialKind);
  const [members,setMembers]=useState(()=>new Set(existing?.members.map(m=>m.membershipId)));
  const previousDuration=saved?.durationMinutes;
  const [durationKey,setDurationKey]=useState<DurationKey>(()=>previousDuration==null?'unset':durationOptions.find(n=>n===previousDuration)??'custom');
  const [customDuration,setCustomDuration]=useState(()=>String(previousDuration??60));
  const [basis,setBasis]=useState<Basis>(saved?.priceBasis==='month'?'month':'lesson');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const close=()=>{if(!busyGuard.current)onClose();};
  const isGroup=kind==='group';
  const linkedStudent=initialMembershipId?data.students.find(s=>s.membershipId===initialMembershipId):null;
  const unavailableMembers=existing?.members.filter(m=>!data.students.some(s=>s.membershipId===m.membershipId))??[];
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busyGuard.current||!event.currentTarget.reportValidity())return;
    const form=new FormData(event.currentTarget), title=val(form,'title');
    const duration=durationKey==='unset'?null:durationKey==='custom'?Number(customDuration):durationKey;
    const priceValue=val(form,'price'),price=priceValue===''?null:Number(priceValue);
    const currency=val(form,'currency') as NonNullable<SettingsInput['priceCurrency']>;
    const capacity=Number(val(form,'capacity'));
    if(!title||title.length>50){setError('Введите название от 1 до 50 символов.');return;}
    if(duration!=null&&(!Number.isInteger(duration)||duration<15||duration>240||duration%5)){setError('Укажите длительность от 15 до 240 минут с шагом 5.');return;}
    if(price!=null&&(!Number.isFinite(price)||price<0||price>10_000_000||Math.abs(price*100-Math.round(price*100))>0.0001||!['RUB','EUR','USD'].includes(currency))){setError('Проверьте цену и валюту.');return;}
    if(isGroup&&(!Number.isInteger(capacity)||capacity<1||capacity>20||members.size>capacity)){
      setError('Укажите от 1 до 20 мест. Мест не может быть меньше, чем участников.');return;
    }
    if(initialMembershipId&&!linkedStudent){setError('Ученик недоступен. Обновите список.');return;}
    const settings:SettingsInput={title,description:val(form,'description'),coverStyle:coverValue(saved?.coverStyle),
      durationMinutes:duration,priceAmount:price,priceCurrency:price==null?null:currency,priceBasis:price==null?null:basis,
      allowLessonChat:saved?.allowLessonChat??false,allowPrivateMessages:saved?.allowPrivateMessages??false};
    busyGuard.current=true;setBusy(true);setError('');
    try {
      let result:SavedClass;
      if(isGroup) {
        const input:GroupInput={kind:'group',...settings,memberIds:[...members],capacity,autoApproveInvites:form.has('autoApproveInvites')};
        result=existing?.target?await commands.edit(existing.target,input):await commands.create(input);
      } else if(existing?.target) {
        result=await commands.edit(existing.target,{kind:'individual',...settings});
      } else {
        result=await commands.create({kind:'individual',...settings,...(initialMembershipId?{studentMembershipId:initialMembershipId}:{})});
      }
      if(alive.current)onSaved(result);
    } catch (reason) {
      if(alive.current)setError(reason instanceof Error?reason.message:'Не удалось сохранить класс. Попробуйте ещё раз.');
    } finally {busyGuard.current=false;if(alive.current)setBusy(false);}
  }
  return <Sheet title={isEdit?'Изменить класс':'Создать класс'} icon="classes" onClose={close} busy={busy}>
    <form className="tas-class-form" onSubmit={submit}>
      <fieldset disabled={busy}>
        {!fixedKind&&<div className="tas-class-kind" role="group" aria-label="Формат класса">
          <button type="button" aria-pressed={!isGroup} onClick={()=>setKind('individual')}><Icon name="students"/><strong>Индивидуальный</strong></button>
          <button type="button" aria-pressed={isGroup} onClick={()=>setKind('group')}><Icon name="classes"/><strong>Групповой</strong></button>
        </div>}
        <label>Название класса<input name="title" autoFocus required maxLength={50} defaultValue={saved?.title??''}/></label>
        {linkedStudent&&<p className="tas-class-muted">Ученик: <strong>{linkedStudent.studentName}</strong></p>}
        {isGroup&&<label>Количество мест<input name="capacity" type="number" min={Math.max(1,members.size)} max={20} required defaultValue={existing?.capacity??8}/></label>}
        {isGroup&&isEdit&&<details><summary>Участники · {members.size}</summary><div className="tas-class-member-picker">
          {data.students.map(s=><label className="tas-class-check" key={s.membershipId}>
            <input type="checkbox" checked={members.has(s.membershipId)} onChange={e=>{const checked=e.currentTarget.checked;setMembers(current=>{const next=new Set(current);if(checked)next.add(s.membershipId);else next.delete(s.membershipId);return next;});}}/>{s.studentName} · {s.programName}
          </label>)}
          {unavailableMembers.map(s=><label className="tas-class-check" key={s.membershipId}><input type="checkbox" checked disabled/>{s.name} · уже в классе</label>)}
          {!data.students.length&&!unavailableMembers.length?<p>В списке пока нет учеников.</p>:null}
        </div></details>}
        <section className="tas-class-lesson-settings" aria-label="Длительность и стоимость">
          <div className="tas-class-setting"><h3>Длительность</h3>
            <div className="tas-class-presets" role="group" aria-label="Длительность занятия">
              {durationOptions.map(minutes=><button type="button" key={minutes} aria-pressed={durationKey===minutes} onClick={()=>setDurationKey(minutes)}>{minutes} мин</button>)}
              <button type="button" aria-pressed={durationKey==='custom'} onClick={()=>setDurationKey('custom')}>Другая</button>
              <button type="button" aria-pressed={durationKey==='unset'} onClick={()=>setDurationKey('unset')}>Не задана</button>
            </div>
            {durationKey==='custom'&&<label>Минуты<input type="number" name="duration" min={15} max={240} step={5} value={customDuration} onChange={event=>setCustomDuration(event.currentTarget.value)} required/></label>}
          </div>
          <div className="tas-class-setting"><h3>Стоимость <span>(необязательно)</span></h3>
            <div className="tas-class-price-fields"><label>Сумма<input type="number" name="price" min={0} max={10_000_000} step="0.01" defaultValue={saved?.priceAmount??''}/></label>
              <label>Валюта<TasSelect name="currency" defaultValue={saved?.priceCurrency??'RUB'}><option>RUB</option><option>EUR</option><option>USD</option></TasSelect></label></div>
            <div className="tas-class-presets" role="group" aria-label="Период оплаты">
              <button type="button" aria-pressed={basis==='lesson'} onClick={()=>setBasis('lesson')}>За занятие</button>
              <button type="button" aria-pressed={basis==='month'} onClick={()=>setBasis('month')}>За месяц</button>
            </div>
          </div>
        </section>
        <label>Описание <span>(необязательно)</span><textarea name="description" rows={2} maxLength={200} defaultValue={saved?.description??''}/></label>
        {isGroup&&<label className="tas-class-check"><input name="autoApproveInvites" type="checkbox" defaultChecked={existing?.autoApproveInvites??false}/>Подтверждать заявки по ссылке автоматически</label>}
        {!isEdit&&!initialMembershipId&&<p className="tas-class-invite-hint"><Icon name="link"/>После создания класса скопируйте ссылку. Ученики сами заполнят данные при регистрации.</p>}
      </fieldset>
      {error?<p className="tas-class-error" role="alert">{error}</p>:null}
      <div className="tas-classes-actions"><button type="button" onClick={close} disabled={busy}>Отмена</button>
        <button className="tas-class-primary" type="submit" disabled={busy}>{busy?'Сохраняется…':isEdit?'Сохранить':'Создать класс'}</button></div>
    </form>
  </Sheet>;
}
