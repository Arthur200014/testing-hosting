import {localZone} from '../../shared/local-time';
import {FormHeading} from '../../shared/FormPresentation';
import {useEffect,useId,useMemo,useRef,useState,type ReactNode} from 'react';
import {Button,IconButton} from '../../shared/Button';
import {DataProgress} from '../../shared/data-motion';
import {LoadingState,ErrorState,useReadReveal} from '../../shared/ReadState';
import {useNativeDialog} from '../../shared/useNativeDialog';
import {createWorkspaceUsageApi,type FeatureControlChange,type FeatureControls,type WorkspaceUsage as Usage} from './usage-api';
import type {TeacherProfileHost} from '../profile/contracts';

const countFmt=new Intl.NumberFormat('ru-RU');
const decimalFmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const timeFmt=new Intl.DateTimeFormat('ru-RU',{timeZone:localZone,dateStyle:'medium',timeStyle:'short'});
const count=(n:number)=>countFmt.format(n);
const size=(n:number)=>n===0?'0 Б':n<1024?count(n)+' Б':n<1024*1024?decimalFmt.format(n/1024)+' КБ':decimalFmt.format(n/(1024*1024))+' МБ';
type Feature='homework'|'studio';
const featureName={homework:'проверку',studio:'создание уроков'} as const;
const featureTitle={homework:'Числовая проверка ДЗ',studio:'Создание уроков по шаблонам'} as const;
function Panel({title,children}:{title:string;children:ReactNode}){
 const id=useId();return <section className="tap-panel" data-tas-surface aria-labelledby={id}><h2 id={id}>{title}</h2>{children}</section>;
}
function Gauge({label,used,limit,bytes=false,note}:{label:string;used:number;limit:number;bytes?:boolean;note?:string}){
 const format=bytes?size:count;
 return <div style={{display:'grid',gap:6,minWidth:0}}>
  <div style={{display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap',alignItems:'baseline'}}><span>{label}</span><strong>{format(used)} / {format(limit)}</strong></div>
  <DataProgress motionKey={"teacher-usage:"+label} label={label} max={limit} value={Math.min(used,limit)} style={{color:used>=limit?"var(--tas-late)":"var(--tas-primary)"}} className="tas-usage-progress"/>
  {note&&<small className="tap-muted">{note}</small>}
  {used>=limit&&<small>Лимит достигнут.</small>}
 </div>;
}
function Overview({usage}: {usage:Usage}){
 const {ai,studio,storage,features}=usage;
 const labels:readonly [keyof Usage['features'],string][]=[['studio','Редактор Studio'],['localHomeworkEvaluation','Локальная числовая рекомендация'],['localLessonGeneration','Локальный конструктор уроков'],['libraryDirectS3','Приватное файловое хранилище'],['homeworkAttachments','Фото и PDF в ДЗ'],['inAppReminders','Напоминания в кабинете'],['recordingAvailable','Запись звонков'],['externalAi','Внешние ИИ-провайдеры'],['externalReminders','Внешние уведомления'],['saasBillingEnabled','Платные тарифы TAS']];
 return <>
  <Panel title="Локальный помощник">
   <p>{ai.available?'Локальный помощник доступен.':'Локальный помощник сейчас недоступен.'} Внешние ИИ-вызовы не используются.</p>
   <div style={{display:'grid',gap:16}}>
    <Gauge label="Принято запросов за сутки" used={ai.acceptedToday} limit={ai.dailyLimit} note={'Учёт за '+ai.budgetDayUtc+' (UTC). Считаются принятые, а не только завершённые запросы.'}/>
    <Gauge label="Создание уроков за сутки" used={ai.generationToday} limit={ai.generationDailyLimit} note="Эти запросы уже входят в общий дневной лимит."/>
    <Gauge label="Незавершённые запросы" used={ai.outstanding} limit={ai.outstandingLimit}/>
    <Gauge label="Незавершённое создание уроков" used={ai.generationOutstanding} limit={ai.generationOutstandingLimit}/>
   </div>
   <p className="tap-muted">Зарезервировано внешних токенов: {count(ai.reservedTokens)}. {ai.reservedCostMicros===0?'Резерв внешних затрат — 0.':'Резерв внешнего использования: '+count(ai.reservedCostMicros)+' микроединиц.'} Платные тарифы здесь не подключаются.</p>
  </Panel>
  <Panel title="Хранилище">
   <div style={{display:'grid',gap:16}}>
    <Gauge label="Общий объём файлов" used={storage.combinedBytes} limit={storage.combinedLimitBytes} bytes note={'Библиотека: '+size(storage.libraryBytes)+' · Вложения ДЗ: '+size(storage.homeworkReservedBytes)}/>
    <Gauge label="Учтённые вложения ДЗ" used={storage.homeworkReservedBytes} limit={storage.homeworkLimitBytes} bytes note="В текущий лимит входят неподтверждённые и ранее удалённые резервы, пока они учтены сервером."/>
    <Gauge label="Резервы вложений" used={storage.homeworkReservations} limit={storage.homeworkReservationLimit}/>
   </div>
   <p className="tap-muted">Максимальный размер одного файла: {size(storage.maxFileBytes)}.</p>
  </Panel>
  <Panel title="Studio">
   <Gauge label="Уроки в пространстве" used={studio.lessonCount} limit={studio.lessonLimit}/>
   <p className="tap-muted">До {count(studio.versionsPerLesson)} опубликованных версий на урок.</p>
  </Panel>
  <Panel title="Доступность функций">
   <dl style={{display:'grid',gap:10,margin:0}}>{labels.map(([key,label])=><div key={key} style={{display:'flex',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}><dt>{label}</dt><dd style={{margin:0,fontWeight:600,color:features[key]?'var(--tas-ok)':'var(--tas-muted)'}}>{features[key]?'Доступно':'Недоступно'}</dd></div>)}</dl>
  </Panel>
 </>;
}
function PauseDialog({feature,close,confirm}:{feature:Feature;close:()=>void;confirm:()=>void}){
 const ref=useRef<HTMLDialogElement>(null),id=useId();useNativeDialog(ref);
 return <dialog ref={ref} className="tap-dialog" aria-labelledby={id} onCancel={event=>{event.preventDefault();close();}}>
  <header style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8}}><FormHeading icon="settings" title={'Приостановить '+featureName[feature]+'?'} id={id}/><IconButton icon="close" label="Закрыть" onClick={close}/></header>
  <p>Новые запросы этой функции будут отклоняться. Незавершённые запросы только этой функции (в очереди и в обработке) отменятся. Уже готовые рекомендации, сохранённые оценки, черновики, опубликованные уроки и история останутся.</p>
  <p>Использованный лимит не возвращается. При возобновлении можно отправлять новые запросы; отменённые автоматически не запустятся.</p>
  <div className="tap-actions"><Button onClick={close}>Отмена</Button><Button variant="danger" onClick={confirm}>Приостановить</Button></div>
 </dialog>;
}
export function WorkspaceUsage({host,onBusy}:{host:TeacherProfileHost;onBusy:(busy:boolean)=>void}){
 const request=useRef(host);request.current=host;
 const api=useMemo(()=>createWorkspaceUsageApi((path,opts)=>request.current.request(path,opts)),[]);
 const [usage,setUsage]=useState<Usage|null>(null),[controls,setControls]=useState<FeatureControls|null>(null),[usageError,setUsageError]=useState(''),[controlError,setControlError]=useState('');
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[pause,setPause]=useState<Feature|null>(null),[pending,setPending]=useState<FeatureControlChange|null>(null);
 const controlsRef=useRef<HTMLDivElement>(null),usageRef=useRef<HTMLDivElement>(null);
 useReadReveal(controls?'ready':controlError?'error':'loading',controlsRef);
 useReadReveal(usage?'ready':usageError?'error':'loading',usageRef);
 const read=useRef<AbortController|null>(null),change=useRef<AbortController|null>(null),alive=useRef(true);
 useEffect(()=>{
  alive.current=true;const unregister=host.registerDepartureGuard?.(()=>!change.current);void refresh();
  return()=>{alive.current=false;read.current?.abort();change.current?.abort();unregister?.();onBusy(false);};
 },[]);
 async function refresh(){
  if(host.role!=='owner'||change.current)return;
  read.current?.abort();const controller=new AbortController();read.current=controller;setLoading(true);setUsageError('');setControlError('');
  const [u,c]=await Promise.allSettled([api.usage(controller.signal),api.controls(controller.signal)]);
  if(!alive.current||controller.signal.aborted)return;
  if(u.status==='fulfilled')setUsage(u.value);else{setUsage(null);setUsageError('Не удалось получить фактические показатели использования.');}
  if(c.status==='fulfilled')setControls(c.value);else{setControls(null);setControlError('Не удалось подтвердить настройки функций.');}
  if(read.current===controller){read.current=null;setLoading(false);}
 }
 function toggle(feature:Feature){
  if(!controls||busy||loading||pending)return;
  const enabled=feature==='homework'?controls.homeworkEnabled:controls.studioEnabled;
  if(enabled)setPause(feature);else void apply(makeChange(feature,true));
 }
 function makeChange(feature:Feature,enabled:boolean):FeatureControlChange{
  if(!controls)throw Error('Настройки недоступны.');
  return {operationId:crypto.randomUUID(),expectedRevision:controls.revision,homeworkEnabled:feature==='homework'?enabled:controls.homeworkEnabled,studioEnabled:feature==='studio'?enabled:controls.studioEnabled};
 }
 async function apply(input:FeatureControlChange){
  if(host.role!=='owner'||change.current)return;
  const controller=new AbortController();change.current=controller;read.current?.abort();read.current=null;setLoading(false);setPending(input);setBusy(true);onBusy(true);setNotice('');
  try{
   const value=await api.change(input,controller.signal);if(!alive.current||controller.signal.aborted)return;
   setControls(value);setPending(null);setNotice('Настройки функций сохранены.');
  }catch(caught){
   if(!alive.current||controller.signal.aborted)return;
   const status=(caught as {status?:number})?.status;
   if(status&&status<500){setPending(null);setNotice(status===409?'Настройки уже изменились. Загружаем актуальные данные.':'Не удалось изменить настройки.');}
   else setNotice('Не удалось подтвердить изменение. Повторите тот же запрос или проверьте текущее состояние.');
  }finally{
   if(change.current===controller){change.current=null;onBusy(false);if(alive.current&&!controller.signal.aborted){setBusy(false);void refresh();}}
  }
 }
 if(host.role!=='owner')return null;
 const blocked=busy||loading||pending!==null;
 return <div data-tas-workspace-usage style={{display:'grid',gap:14,minWidth:0}}>
  <div className="tap-actions"><Button disabled={busy||loading} onClick={()=>void refresh()}>{loading?'Обновляем…':'Обновить использование'}</Button>{usage&&<small className="tap-muted">Данные на {timeFmt.format(new Date(usage.asOf))}</small>}</div>
  <Panel title="Управление локальными функциями">
   {controlError?<ErrorState>{controlError}</ErrorState>:!controls?<LoadingState variant="list" rows={2}>Загружаем настройки…</LoadingState>:<>
    {!controls.localAvailable&&<p className="tap-muted">Локальный помощник выключен на сервере. Настройки владельца сохраняются, но сами по себе не подключают провайдера.</p>}
    <div ref={controlsRef} style={{display:'grid',gap:12}}>{(['homework','studio'] as const).map(feature=>{
     const enabled=feature==='homework'?controls.homeworkEnabled:controls.studioEnabled;
     return <div key={feature} data-tas-feature-control={feature} style={{display:'flex',gap:10,alignItems:'center',justifyContent:'space-between',flexWrap:'wrap'}}>
      <div><strong>{featureTitle[feature]}</strong><p className="tap-muted">{enabled?'Разрешено владельцем':'Приостановлено владельцем'}</p></div>
      <Button disabled={blocked} variant={enabled?'secondary':'primary'} onClick={()=>toggle(feature)}>{(enabled?'Приостановить ':'Возобновить ')+featureName[feature]}</Button>
     </div>;
    })}</div>
    <p className="tap-muted">Уже созданное содержимое и результаты сохраняются. Настройки применяются ко всему рабочему пространству.</p>
    <details><summary>История изменений</summary>{controls.recent.length?<ul style={{display:'grid',gap:10,paddingInlineStart:20}}>{controls.recent.map(event=><li key={event.revision}><strong>{timeFmt.format(new Date(event.changedAt))}</strong><br/><small>Проверка: {event.homeworkEnabled?'разрешена':'приостановлена'} · Уроки: {event.studioEnabled?'разрешены':'приостановлены'}</small><br/><small>Отменено проверок: {count(event.cancelledHomework)} · Отменено созданий: {count(event.cancelledStudio)}</small></li>)}</ul>:<p>Настройки пока не менялись.</p>}</details>
   </>}
   {pending&&<Button disabled={busy||loading} onClick={()=>void apply(pending)}>Повторить изменение</Button>}
   {notice&&<p role="status">{notice}</p>}
  </Panel>
  {usageError?<ErrorState>{usageError}</ErrorState>:usage?<div ref={usageRef} style={{display:'grid',gap:14}}><Overview usage={usage}/></div>:<LoadingState variant="list" rows={4}>Загружаем использование…</LoadingState>}
  {pause&&<PauseDialog feature={pause} close={()=>setPause(null)} confirm={()=>{const input=makeChange(pause,false);setPause(null);void apply(input);}}/>}
 </div>;
}
