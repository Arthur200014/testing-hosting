import type {HomeworkAttachmentTransport} from '../shared/homework/attachments';
import type {StudioMediaType} from '../shared/studio/document';
// Student role boundary. The cabinet controller owns bearer/session renewal;
// routes never read or persist a token, infer access, or create a second session.
export type StudentAccount=Readonly<{id:string;workspaceId:string;displayName:string}>;
export type StudentSnapshot=Readonly<{
 phase:'restoring'|'sign-in'|'ready'|'error'; account:StudentAccount|null;
 sessionVersion:number; error?:string;
}>;
export type StudentSessionAdapter=Readonly<{
 getSnapshot:()=>StudentSnapshot;
 subscribe:(listener:()=>void)=>()=>void;
 request:(path:string,body?:unknown,options?:{signal?:AbortSignal})=>Promise<unknown>;
 homeworkAttachments?:HomeworkAttachmentTransport;
 readStudioMedia?:(assignmentId:string,blockId:string,type:StudioMediaType,signal:AbortSignal)=>Promise<Blob>;
}>;
export type LegacyIntent=Readonly<{kind:'invite'|'representative'|'board'|'live'|'interactive'|'unported-route';routeId?:string;hash?:string}>;
export type StudentActions=Readonly<{
 openLegacy?:(intent:LegacyIntent)=>void;
 downloadFile?:(id:string,name:string)=>Promise<void>;
 openClassBoard?:(id:string,kind:'individual'|'group')=>void;
 retryBoardLink?:()=>void|Promise<void>;
}>;
export type StudentAssignment=Readonly<{id:string;title:string;deadlineAt:string;submittedAt?:string|null;gradedAt?:string|null;scorePercent?:number|null;prompt?:string|null;answer?:string|null;teacherFeedback?:string|null}>;
export type StudentWork=Readonly<{id:string;title:string;deadline:string;status:string;prompt:readonly Readonly<{text:string;link:boolean}>[];submitted:boolean;submittedLabel:string;answer:string;feedback:string;graded:string}>;
export type StudentWorks=Readonly<{pending:readonly StudentWork[];submitted:readonly StudentWork[];overdue:number;graded:number;priority:Readonly<{id:string;title:string;label:string}>|null;nearest:Readonly<{date:string;title:string}>|null;historyOpen:boolean}>;
export const dateLabel=(value:string)=>{const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Moscow'}).format(date):'Срок неизвестен';};
export const statusOf=(error:unknown)=>typeof error==='object'&&error!==null&&'status' in error&&typeof error.status==='number'?error.status:undefined;
export const errorText=(error:unknown,fallback:string)=>error instanceof Error&&error.message?error.message:fallback;
