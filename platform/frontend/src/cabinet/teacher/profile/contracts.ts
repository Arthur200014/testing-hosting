import {localZone} from '../../shared/local-time';
import type {Reminder,ReminderApi} from '../reminders/reminders-api';
export type ProfileRole='owner'|'teacher';
export type TeacherProfile={displayName:string|null;email:string;workspace:string;role:ProfileRole};
export type Settings={
  lessonReminders:boolean;overdueInvoiceReminders:boolean;
  paymentRecipient:string|null;paymentBank:string|null;paymentUrl:string|null;
};
export type Member={id:string;email:string;role:ProfileRole;isActive:boolean};
export type Invitation={id:string;email:string;expiresAt:string};
export type NewInvitation=Invitation&{code:string};
export type WorkspaceAccess={members:Member[];invitations:Invitation[]};
export type Req=<T>(path:string,options?:{
  method?:'GET'|'PATCH'|'POST';signal?:AbortSignal;body?:Record<string,string|boolean|number>;
})=>Promise<T>;

/** The host keeps the sole authenticated request, cache and navigation lifecycle. */
export type TeacherProfileHost=Readonly<{
  scopeKey:string;role:ProfileRole;request:Req;
  onPasswordChanged:(message:string)=>void;
  onDisplayNameChanged?:(displayName:string)=>void;
  onSettingsChanged?:()=>void;
  onSubscriptions?:()=>void;
  reminderApi?:ReminderApi;
  onOpenReminder?:(row:Reminder)=>Promise<void>;
  /** Return cleanup; the cabinet calls the guard before real user navigation. */
  registerDepartureGuard?:(guard:()=>boolean)=>()=>void;
}>;

export const PROFILE='teacher/profile', SETTINGS='teacher/profile/settings', TEAM='teacher/workspace-access';
export const roleName=(role:ProfileRole)=>role==='owner'?'Владелец':'Преподаватель';
export const isId=(value:string)=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export const normalizeLabel=(value:string)=>value.trim();
export const validLabel=(value:string)=>value.length>=1&&value.length<=120&&!/\p{Cc}/u.test(value);
export function isBankLink(value:string){
  if(value.length>500||!/^https:\/\//i.test(value)||/[\s\p{Cc}]/u.test(value))return false;
  try{const u=new URL(value);return u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password;}
  catch{return false;}
}
export function localExpiry(input:string){
  const time=new Date(input);
  return Number.isNaN(time.getTime())?'Время неизвестно':new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:localZone}).format(time);
}
