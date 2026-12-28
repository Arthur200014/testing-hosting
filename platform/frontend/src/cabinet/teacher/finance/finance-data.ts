import {localZone,localInstant,localDateTime} from '../../shared/local-time';
import type {TeacherStudentView,TeacherLessonView,TeacherGroupClassView,TeacherSubscriptionView,TeacherClassView,PriceRow,Invoice,Payment} from '../../../../../contracts/teacher-read.generated';
// @ts-expect-error Existing finance projections preserve cents, scope, and incomplete payment history.
import {financeStats,financeRange,financeChartModel,financeHistoryModel,financeHeatModel,invoiceListModel,subscriptionListModel,invoicePaymentsModel,shiftFinanceDate} from '../../../../../teacher-finance.mjs';
export type FinanceData={students?:TeacherStudentView[];lessons?:TeacherLessonView[];groups?:TeacherGroupClassView[];invoices?:Invoice[];subscriptions?:TeacherSubscriptionView[];classes?:TeacherClassView[];classPrices?:PriceRow[];[key:string]:unknown};
export type Period='week'|'month'|'year'|'all';
export type FinanceState={tab:'analytics'|'transactions'|'wallets';period:Period;date:string;weekDate:string;chartYear:string;from:string;to:string;historyFrom:string;historyTo:string;error?:string};
export type Ledger={query:string;status:string;membership:string;selected:string};
export type FinanceContext={membership?:string;status?:string;classId?:string;classKind?:'individual'|'group';lessonId?:string};
export type FinanceScope={kind:'global'|'member'|'group'|'lesson'|'invalid';label:string;memberIds:string[];membershipId:string;tariff?:number};
/** A route intent is only a hint: check currently readable records and membership links.
 * Do not turn a missing/archived/stale target into a wider scope. Invoices have no class ID. */
export function resolveFinanceScope(data:FinanceData,context:FinanceContext|undefined):FinanceScope{
 const students=data.students??[],all=students.map(x=>x.membershipId),invalid:FinanceScope={kind:'invalid',label:'Контекст недоступен',memberIds:[],membershipId:''};
 if(!context?.membership&&!context?.classId&&!context?.classKind&&!context?.lessonId)return {kind:'global',label:'Все ученики',memberIds:all,membershipId:''};
 if(Boolean(context.classId)!==Boolean(context.classKind))return invalid;
 let ids=all,kind:FinanceScope['kind']='member',label='',tariff:number|undefined;
 if(context.classId){
  if(context.classKind==='individual'){
   const row=data.classes?.find(c=>c.id===context.classId&&!c.isArchived);
   if(!row?.studentMembershipId||!all.includes(row.studentMembershipId))return invalid;
   ids=[row.studentMembershipId];label=row.title;
   if(row.priceCurrency==='RUB'&&row.priceBasis==='lesson'&&typeof row.priceAmount==='number'&&row.priceAmount>0&&Number.isFinite(row.priceAmount))tariff=row.priceAmount;
  }else if(context.classKind==='group'){
   const row=data.groups?.find(c=>c.id===context.classId&&!c.isArchived);
   if(!row)return invalid;
   ids=row.members.filter(m=>m.isApproved&&all.includes(m.membershipId)).map(m=>m.membershipId);kind='group';label='Участники группы: '+row.title;
  }else return invalid;
 }
 if(context.lessonId){
  const lesson=data.lessons?.find(l=>l.id===context.lessonId);
  if(!lesson||context.classId&&(context.classKind==='individual'?lesson.individualClassId!==context.classId:lesson.groupClassId!==context.classId))return invalid;
  const participantIds=lesson.participants.map(x=>x.membershipId);ids=ids.filter(id=>participantIds.includes(id));kind='lesson';label='Участники занятия'+(lesson.title?': '+lesson.title:'');
 }
 if(context.membership){
  const student=students.find(x=>x.membershipId===context.membership);
  if(!student||!ids.includes(student.membershipId))return invalid;
  ids=[student.membershipId];kind='member';label=student.studentName+(student.programName?' · '+student.programName:'');
 }
 if(context.classKind==='individual'&&!context.membership){
  const student=students.find(x=>x.membershipId===ids[0]);
  if(!student)return invalid;
  kind='member';label=student.studentName+(student.programName?' · '+student.programName:'');
 }
 return {kind,label,memberIds:[...new Set(ids)],membershipId:kind==='member'?ids[0]??'':'',...(tariff!==undefined?{tariff}:{})};
}
export function financeScopeData(data:FinanceData,scope:FinanceScope):FinanceData{
 if(scope.kind==='global')return data;const ids=new Set(scope.memberIds);
 return {...data,students:data.students?.filter(s=>ids.has(s.membershipId)),invoices:data.invoices?.filter(i=>ids.has(i.membershipId)),subscriptions:data.subscriptions?.filter(s=>ids.has(s.membershipId))};
}
export const financePeriodRange=(period:Period,date:string)=>financeRange(period,date) as {from:string;to:string;label:string};

type PaymentData={complete:boolean;rows:{day:string;amountCents:number}[]};
export type Stats={lessons:TeacherLessonView[];done:TeacherLessonView[];future:TeacherLessonView[];minutes:number;totalMinutes:number;groupCount:number;groupMinutes:number;students:number;active:number;groups:number;income:number|null;payments:PaymentData;debtor:{name:string;cents:number}|undefined;receivable:number};
export const currency=(n:number|null)=>n===null?'—':new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(n);
export const moneyCents=(n:number|null)=>n===null?'—':currency(n/100);
export const invoiceStatuses={open:'К оплате',partial:'Частично оплачен',overdue:'Просрочен',paid:'Оплачен',cancelled:'Отменён'};
export const remaining=(invoice:Invoice)=>(Math.round(invoice.amount*100)-Math.round(invoice.paid*100))/100;
export const invoiceStatus=(invoice:Invoice,today:string):keyof typeof invoiceStatuses=>invoice.cancelledAt?'cancelled':remaining(invoice)===0?'paid':invoice.dueOn&&invoice.dueOn<today?'overdue':invoice.paid>0?'partial':'open';
const invoiceDay=(d:string|null)=>d?d.split('-').reverse().join('.'):'—';
const date=(d:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeZone:/^\d{4}-\d{2}-\d{2}$/.test(d)?'UTC':localZone}).format(new Date(d));
type List={page:{page:number;pages:number;total:number};rows:{id:string;title:string;details:string[];action:string|null;aria:string}[];empty:string};
export function invoiceModel(d:FinanceData,ledger:Ledger,page:number,today:string){return invoiceListModel(d.invoices,ledger,{invoices:page},{today,status:invoiceStatus,statuses:invoiceStatuses,money:currency,remaining,invoiceDay}) as List;}
export function subscriptionModel(d:FinanceData,filters:{query:string;status:string},page:number,canWrite:boolean){return subscriptionListModel(d,filters,{subscriptions:page},{money:currency,date,canWrite}) as List;}
export function paymentModel(data:FinanceData,id:string){return invoicePaymentsModel(data['invoicePayments:'+id] as Payment[]|undefined,{money:currency,invoiceDay}) as {loading:boolean;rows:{amount:string;caption:string}[]};}
export function analytics(d:FinanceData,s:FinanceState,now:Date,loading:boolean,error:boolean,page:number){
 const range=financeRange(s.period,s.date) as {from:string;to:string;label:string};
 const stats=financeStats(d,range,now.getTime()) as Stats;
 if(error){stats.income=null;stats.payments.complete=false;}
 const chart=financeChartModel(stats.payments,s.chartYear) as {complete:boolean;empty:boolean;label:string;columns:{label:string;title:string;zero:boolean;height:number}[]};
 const heat=financeHeatModel(d,s) as {label:string;hours:number[];rows:{label:string;cells:{filled:boolean;label:string}[]}[]};
 const history=financeHistoryModel(stats.payments,s,loading,error,{finance:page}) as {status:string;complete:boolean;page:{page:number;pages:number;total:number};rows:{name:string;caption:string;amount:string}[]};
 const weekCount=range.from==='0001-01-01'?null:Math.max(1,(Date.parse(range.to)-Date.parse(range.from)+86400000)/604800000);
 const averages={lessons:weekCount?Math.round(stats.done.length/weekCount*10)/10:null,hours:weekCount?Math.round(stats.minutes/60/weekCount*10)/10:null};
 return {range,stats,chart,heat,history,averages};
}
export function shiftPeriod(s:FinanceState,delta:number){return shiftFinanceDate(s.date,s.period,delta) as string;}
export type FinanceWrite={kind:string;path:string;body:Record<string,unknown>;keys:string[];mode:'mutation'|'direct';method?:'POST'|'PATCH'};
function validAmount(v:number,max:number){return Number.isFinite(v)&&v>0&&v<=max&&Math.abs(v*100-Math.round(v*100))<1e-4;}
export function createInvoiceCommand(d:FinanceData,values:{membershipId:string;description:string;amount:number;dueOn:string}):FinanceWrite{
 if(!d.students?.some(s=>s.membershipId===values.membershipId))throw Error('Выберите доступного ученика.');
 const description=values.description.trim();
 if(!description||description.length>160||!validAmount(values.amount,9999999999.99))throw Error('Проверьте назначение и сумму.');
 if(values.dueOn&&!/^\d{4}-\d{2}-\d{2}$/.test(values.dueOn))throw Error('Проверьте дату.');
 return {kind:'tuitionInvoice',path:'tuition-invoices',body:{...values,description,dueOn:values.dueOn||null},keys:['invoices'],mode:'mutation'};
}
export function recordPaymentCommand(invoice:Invoice,values:{amount:number;receivedOn:string;note:string},today:string):FinanceWrite{
 if(invoice.cancelledAt||!validAmount(values.amount,remaining(invoice))||!/^\d{4}-\d{2}-\d{2}$/.test(values.receivedOn)||values.receivedOn>today||values.note.length>200)throw Error('Проверьте сумму и дату уже полученной оплаты.');
 return {kind:'tuitionPayment:'+invoice.id,path:'tuition-invoices/'+encodeURIComponent(invoice.id)+'/payments',body:{...values,note:values.note.trim()||null},keys:['invoices','invoicePayments:'+invoice.id],mode:'mutation'};
}
export function cancelInvoiceCommand(invoice:Invoice):FinanceWrite{
 if(invoice.cancelledAt||invoice.paid!==0)throw Error('Отменить можно только неоплаченный счёт.');
 return {kind:'invoiceCancel:'+invoice.id,path:'tuition-invoices/'+encodeURIComponent(invoice.id)+'/cancel',body:{},keys:['invoices'],mode:'direct'};
}
export function subscriptionCommand(d:FinanceData,v:{membershipId:string;packageSize:number;lessonPrice:string;baseLessonCount:string;resetAt:string;expectedUpdatedAt?:string|null}):FinanceWrite{
 if(!d.students?.some(s=>s.membershipId===v.membershipId)||!Number.isInteger(v.packageSize)||v.packageSize<1||v.packageSize>1000)throw Error('Выберите ученика и размер пакета.');
 const price=v.lessonPrice===''?null:Number(v.lessonPrice),count=v.baseLessonCount===''?null:Number(v.baseLessonCount);
 if(price!==null&&price<0||price!==null&&!Number.isFinite(price)||count!==null&&(!Number.isInteger(count)||count<0))throw Error('Проверьте стоимость и число занятий.');
 const previousReset=d.subscriptions?.find(s=>s.membershipId===v.membershipId)?.resetAt;
 const reset=v.resetAt?(previousReset&&localDateTime(previousReset).slice(0,16)===v.resetAt?previousReset:localInstant(v.resetAt)):null;
 const updatedAt=v.expectedUpdatedAt!==undefined?v.expectedUpdatedAt:d.subscriptions?.find(s=>s.membershipId===v.membershipId)?.updatedAt??null;
 return {kind:'subscription:'+v.membershipId,path:'subscriptions/'+encodeURIComponent(v.membershipId),body:{packageSize:v.packageSize,lessonPrice:price,baseLessonCount:count,resetAt:reset,expectedUpdatedAt:updatedAt},keys:['subscriptions'],mode:'direct'};
}
