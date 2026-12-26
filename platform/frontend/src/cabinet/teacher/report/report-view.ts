import {localZone} from '../../shared/local-time';
// @ts-expect-error Existing authoritative report model.
import {teacherReportModel} from '../../../../../teacher-report.mjs';
// @ts-expect-error Existing deadline status.
import {nativeHomeworkDeadlineStatus} from '../../../../../homework-deadline.mjs';
type Item={title:string;details:string[];pill:string;warn:boolean;feedback:string};
export type ReportModel={membershipId:string;students:{id:string;label:string}[];name:string;program:string;hasLessons:boolean;restricted:boolean;period:string;metrics:{label:string;value:string;note:string;numericValue:number|null;suffix:string}[];panels:{title:string;empty:string;items:Item[]}[]};
const date=(v:string|null|undefined)=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat('ru-RU',{...(/^\d{4}-\d{2}-\d{2}$/.test(v)?{timeZone:'UTC',dateStyle:'short'}:{timeZone:localZone,dateStyle:'short',timeStyle:'short'})}).format(new Date(v)):'Дата не указана';
/** One authoritative projection for both the report and its explicit scoped export. */
export function buildReportView(data:unknown,membershipId:string,restricted:boolean,asOf=new Date()):ReportModel|null{
 return teacherReportModel(data,membershipId,{date,deadline:(x:unknown)=>nativeHomeworkDeadlineStatus(x,asOf),restricted,asOf});
}
