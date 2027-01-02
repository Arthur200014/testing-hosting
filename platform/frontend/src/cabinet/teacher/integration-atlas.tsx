import {localZone} from '../shared/local-time';
import {usagePath,controlsPath} from './usage/usage-api';
import {ActionIcon} from "../action-icon";
import {useRef,useState,type ReactNode} from 'react';
import {mountCabinet} from '../bootstrap';
import {TeacherAuthEntry,createTeacherAuthActions} from './auth-entry';
import type {TeacherWorkspaceChoice} from './auth-entry/contracts';
import {TeacherBoardsRoute,personalBoardEntry,personalBoardPath,type ClassKind} from './boards';
import {TeacherProfileRoute,type Req,type TeacherProfileHost} from './profile';
import type {TeacherRoutePresenter} from './mount';
import type {TeacherCabinetController} from './mount-controller';
import './integration-atlas.css';

export type AtlasBoardEngine=Readonly<{
 enabled:boolean;openClass(id:string,kind:ClassKind,returnLabel:string,sourceSelector:string):boolean;
 openPersonal(id:string,title:string,sourceSelector:string,onClosed:(maySaveLater:boolean)=>void):boolean;
}>;
export type AtlasOptions=Readonly<{formula17?:boolean;board?:AtlasBoardEngine}>;

const reminderDay=new Intl.DateTimeFormat('sv-SE',{timeZone:localZone,year:'numeric',month:'2-digit',day:'2-digit'});
const profileReads=new Map([['teacher/profile','profile'],['teacher/profile/settings','profileSettings'],['teacher/workspace-access','workspaceAccess']]);
function profileWriteKey(path:string,method:string){
  if(method==='PATCH'&&path==='teacher/profile')return 'profile';
  if(method==='PATCH'&&/^teacher\/profile\/settings\/(reminders|payment-details)$/.test(path))return 'profileSettings';
  if(method==='POST'&&path==='teacher/profile/settings/payment-details/clear')return 'profileSettings';
  if(method==='POST'&&path==='teacher/profile/password')return 'password';
  if(method==='POST'&&/^teacher\/workspace-access\/(invitations|(?:invitations|members)\/[a-f0-9-]{36}\/revoke)$/i.test(path))return 'workspaceAccess';
  return null;
}
function profileHost(controller:TeacherCabinetController):TeacherProfileHost|null{
 const snapshot=controller.getSnapshot(),scope=snapshot.scope;
 if(!scope||(scope.role!=='owner'&&scope.role!=='teacher'))return null;
 const scopeKey=controller.scopeKey(),role=scope.role;
 const validate=(signal?:AbortSignal)=>{
  if(signal?.aborted)throw new DOMException('Запрос отменён','AbortError');
  if(controller.scopeKey()!==scopeKey||controller.getSnapshot().scope?.role!==role)throw Error('Сессия завершилась.');
 };
 const request:Req=async<T,>(path:string,options:Parameters<Req>[1]={})=>{
  const {method='GET',signal,body}=options;validate(signal);
  if(path===usagePath&&method==='GET'||path===controlsPath&&(method==='GET'||method==='PATCH')){
   if(role!=='owner')throw Error('Доступно только владельцу.');
   const value=await controller.authorizedRequest<T>(path,{method,signal,body});validate(signal);return value;
  }
  if(path==='teacher/telegram/account'&&method==='GET'||(path==='teacher/telegram/account/link'||path==='teacher/telegram/account/unlink')&&method==='POST'){
   const value=await controller.authorizedRequest<T>(path,{method,signal,body});validate(signal);return value;
  }
  if(method==='GET'){
   const key=profileReads.get(path);
   if(!key||(key==='workspaceAccess'&&role!=='owner'))throw Error('Доступ недоступен.');
   await controller.featureRead(key);
   validate(signal);
   const answer=controller.getSnapshot().data[key];
   if(answer===undefined||answer===null)throw Error('Не удалось загрузить данные.');
   return answer as T;
  }
  const key=profileWriteKey(path,method);
  if(!key||(key==='workspaceAccess'&&role!=='owner'))throw Error('Действие недоступно.');
  const result=await controller.authorizedRequest<T>(path,{method,signal,body});
  validate(signal);
  // Acknowledged writes, including password changes, may not be repeated in a read retry.
  if(key!=='password')controller.invalidate([key]);
  return result;
 };
 return {scopeKey,role,request,
  onPasswordChanged:message=>controller.endSession(message),
  onDisplayNameChanged:()=>{void controller.featureRead('profile').catch(()=>{});},
  onSubscriptions:!scope.restricted||scope.financeRead?()=>{void controller.navigate('subscriptions');}:undefined,
  reminderApi:controller.reminderApi,
  onOpenReminder:async row=>{
   validate();
   if(row.kind==='lesson')await controller.openLesson(row.sourceId,reminderDay.format(new Date(row.scheduledAt)),undefined,undefined,true);
   else {
    if(scope.restricted&&!scope.financeRead)throw Error('Финансы недоступны.');
    await controller.homeAction({kind:'overdue'});
   }
  },
  registerDepartureGuard:controller.registerLeaveGuard};
}

export function AtlasTeacherTools({controller,children}:{controller:TeacherCabinetController;children?:ReactNode}){
 const busyRef=useRef(false),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 async function refresh(){
  if(busyRef.current)return;busyRef.current=true;setBusy(true);setStatus('');
  try{await controller.refresh(true);}
  catch{setStatus('Не удалось обновить данные. Попробуйте ещё раз.');}
  finally{busyRef.current=false;setBusy(false);}
 }
 return <div className="tas-atlas-tools">
  <button type="button" className="tas-atlas-refresh tas-action-icon" aria-label={busy?'Обновляем…':'Обновить данные'} title={busy?'Обновляем…':'Обновить данные'} disabled={busy} onClick={()=>void refresh()}><ActionIcon name="refresh"/></button>
  <span className="tas-atlas-status" role="status">{status}</span>
  {children}
 </div>;
}

export function atlasPresenters(options:AtlasOptions={}){
 const authEntry:TeacherRoutePresenter=(snapshot,controller)=>{
  const scopeKey=controller.scopeKey();
  const actions=createTeacherAuthActions({
   async startTeacherSession(fields){
    const value=await controller.startTeacherSession(fields);
    if(value.kind==='session')return value;
    return {kind:'workspaces',rows:value.rows.filter((row):row is TeacherWorkspaceChoice=>row.role==='owner'||row.role==='teacher')};
   },
   enterTeacherSession:controller.enterTeacherSession,
   async publicWrite(input){await controller.publicWrite(input);},
  });
  return <TeacherAuthEntry scopeKey={scopeKey} phase={snapshot.phase==='error'?'restore-error':snapshot.phase==='restoring'?'restoring':'sign-in'}
    sessionNotice={snapshot.notice} formula17={options.formula17} actions={actions}
    onRestoreRetry={()=>void controller.retry()} canCommit={()=>controller.scopeKey()===scopeKey&&controller.canCommit()}/>;
 };
 const profile:TeacherRoutePresenter=(_snapshot,controller)=>{
  const host=profileHost(controller);
  return host?<TeacherProfileRoute shellNavigation controller={host}/>:null;
 };
 const workspaceAccess:TeacherRoutePresenter=(_snapshot,controller)=>{
  const host=profileHost(controller);
  return host?.role==='owner'?<TeacherProfileRoute shellNavigation controller={host} initialTab="team"/>:null;
 };
 const boards:TeacherRoutePresenter=(snapshot,controller)=>{
  const engine=options.board;
  const scopeKey=controller.scopeKey();
  const admitted=()=>controller.scopeKey()===scopeKey&&controller.getSnapshot().routeId==='boards'&&!!engine?.enabled;
  const data=snapshot.data.personalBoards;
  return <TeacherBoardsRoute host={{
   scopeKey,enabled:!!engine?.enabled,status:snapshot.status==='ready'&&!Array.isArray(data)?'error':snapshot.status,
   data,reload:async()=>{if(admitted())await controller.featureRead('personalBoards',true);},
   async create({id,title}){
    if(!admitted())throw Error('Доски недоступны.');
    const answer=await controller.authorizedRequest(personalBoardPath+'/'+id,{
     method:'PUT',body:{title,individualClassId:null,groupClassId:null,lessonId:null},signal:AbortSignal.timeout(20000),
    });
    const row=personalBoardEntry(answer);
    if(!admitted()||!row||row.id!==id||row.title!==title)throw Error('Создание доски не подтверждено.');
    return row;
   },
   readPreview:controller.readBoardPreview,registerLeaveGuard:controller.registerLeaveGuard,
   openBoard:(row,selector,onClosed)=>admitted()&&!!engine?.openPersonal(row.id,row.title,selector,onClosed),
  }}/>;
 };
 return {mountShell:mountCabinet,authEntry,features:{profile,workspaceAccess,boards}};
}
