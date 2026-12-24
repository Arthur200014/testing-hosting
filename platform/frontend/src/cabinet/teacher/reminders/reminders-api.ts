import {validStudioMediaId} from '../../shared/studio/media-binary';

type Request=<T>(path:string,options?:{method?:'GET'|'PUT';body?:object;signal?:AbortSignal})=>Promise<T>;
type ReminderBase={id:string;sourceId:string;title:string;readAt:string|null};
export type Reminder=ReminderBase&({kind:'lesson';scheduledAt:string;dueOn:null;classKind:'individual'|'group';classId:string}|{kind:'overdue_invoice';scheduledAt:null;dueOn:string;classKind:null;classId:null});
export type ReminderPage={items:Reminder[];nextOffset:number|null;lessonReminders:boolean;overdueInvoiceReminders:boolean;financeAvailable:boolean};
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const guid=(value:unknown):value is string=>typeof value==='string'&&validStudioMediaId(value);
const hex=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const date=(value:unknown):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const day=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const malformed=()=>Error('Сервер не подтвердил список напоминаний.');
export function parseReminderPage(value:unknown,offset:number):ReminderPage{
 const {items,nextOffset,lessonReminders,overdueInvoiceReminders,financeAvailable}=object(value);
 if(!Array.isArray(items)||items.length>20||typeof lessonReminders!=='boolean'||typeof overdueInvoiceReminders!=='boolean'||typeof financeAvailable!=='boolean'||
    nextOffset!==null&&(typeof nextOffset!=='number'||!Number.isSafeInteger(nextOffset)||nextOffset!==offset+20||nextOffset>1000))throw malformed();
 const rows=items.map((raw):Reminder=>{
  const {id,kind,sourceId,title,scheduledAt,dueOn,readAt,classKind,classId}=object(raw);
  if(!hex(id)||!guid(sourceId)||typeof title!=='string'||!title.trim()||title.length>500||readAt!==null&&!date(readAt)||
     kind!=='lesson'&&kind!=='overdue_invoice')throw malformed();
  const base={id,sourceId,title,readAt:readAt as string|null};
  if(kind==='lesson'){
   if(!lessonReminders||!date(scheduledAt)||dueOn!==null||classKind!=='individual'&&classKind!=='group'||!guid(classId))throw malformed();
   return {...base,kind,scheduledAt,dueOn,classKind,classId};
  }
  if(!financeAvailable||!overdueInvoiceReminders||scheduledAt!==null||!day(dueOn)||classKind!==null||classId!==null)throw malformed();
  return {...base,kind,scheduledAt,dueOn,classKind:null,classId:null};
 });
 if(new Set(rows.map(row=>row.id)).size!==rows.length)throw malformed();
 return {items:rows,nextOffset:nextOffset as number|null,lessonReminders,overdueInvoiceReminders,financeAvailable};
}
export function createReminderApi(request:Request){
 return {
  async list(offset=0,signal?:AbortSignal){
   if(!Number.isSafeInteger(offset)||offset<0||offset>1000)throw malformed();
   return parseReminderPage(await request<unknown>('reminders?offset='+offset,{signal}),offset);
  },
  async markRead(row:Reminder,signal?:AbortSignal){
   if(!hex(row.id)||!guid(row.sourceId)||(row.kind!=='lesson'&&row.kind!=='overdue_invoice'))throw malformed();
   const result=await request<unknown>('reminders/'+row.id+'/read',{method:'PUT',body:{kind:row.kind,sourceId:row.sourceId},signal});
   if(result!==null&&result!==undefined)throw malformed();
  }
 };
}
export type ReminderApi=ReturnType<typeof createReminderApi>;
