import type {AssetRef} from '../shared/practice/practice-api';
import {localZone} from '../shared/local-time';
import type {HomeworkAttachmentTransport} from '../shared/homework/attachments';
import type {StudioMediaType} from '../shared/studio/document';
import type {SaveStudioAttempt} from './studio/student-studio-api';
// Student role boundary. The cabinet controller owns bearer/session renewal;
// routes never read or persist a token, infer access, or create a second session.
export type StudentAccount=Readonly<{id:string;workspaceId:string;displayName:string;programCode?:string}>;
export type StudentSnapshot=Readonly<{
 phase:'restoring'|'sign-in'|'ready'|'error'; account:StudentAccount|null;
 sessionVersion:number; error?:string;
}>;
export type StudentSessionAdapter=Readonly<{
 getSnapshot:()=>StudentSnapshot;
 subscribe:(listener:()=>void)=>()=>void;
 request:(path:string,body?:unknown,options?:{signal?:AbortSignal;method?:'PUT'})=>Promise<unknown>;
 homeworkAttachments?:HomeworkAttachmentTransport;
 readPracticeAsset?:(asset:AssetRef,signal:AbortSignal)=>Promise<Blob>;
 readStudioMedia?:(assignmentId:string,blockId:string,type:StudioMediaType,signal:AbortSignal)=>Promise<Blob>;
}>;
export type LegacyIntent=Readonly<{kind:'invite'|'representative'|'board'|'live'|'interactive'|'unported-route';routeId?:string;hash?:string}>;
export type StudentActions=Readonly<{
 openLegacy?:(intent:LegacyIntent)=>void;
 downloadFile?:(id:string,name:string)=>Promise<void>;
 openClassBoard?:(id:string,kind:'individual'|'group')=>void;
 retryBoardLink?:()=>void|Promise<void>;
}>;
export type StudentAssignment=Readonly<{id:string;title:string;assignedAt?:string|null;deadlineAt:string;submittedAt?:string|null;gradedAt?:string|null;scorePercent?:number|null;prompt?:string|null;answer?:string|null;teacherFeedback?:string|null;structured?:boolean}>;
export type StudentWork=Readonly<{id:string;title:string;deadline:string;status:string;prompt:readonly Readonly<{text:string;link:boolean}>[];submitted:boolean;submittedLabel:string;answer:string;feedback:string;graded:string}>;
export type StudentWorks=Readonly<{pending:readonly StudentWork[];submitted:readonly StudentWork[];overdue:number;graded:number;priority:Readonly<{id:string;title:string;label:string}>|null;nearest:Readonly<{date:string;title:string}>|null;historyOpen:boolean}>;
export const dateLabel=(value:string)=>{const date=new Date(value);return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:localZone}).format(date):'Срок неизвестен';};
export const statusOf=(error:unknown)=>typeof error==='object'&&error!==null&&'status' in error&&typeof error.status==='number'?error.status:undefined;
export const errorText=(error:unknown,fallback:string)=>error instanceof Error&&error.message?error.message:fallback;

// This is only transient editor state for switching sections, never disk/browser storage.
type LocalStudioAttempt={revision:number;values:Record<string,string>;operation:SaveStudioAttempt|null};
export type StudioAttemptDrafts=Map<string,LocalStudioAttempt>;
const attemptDrafts=new WeakMap<StudentSessionAdapter,{scope:string;drafts:StudioAttemptDrafts}>();
export function studioDraftsFor(session:StudentSessionAdapter){
 const state=session.getSnapshot(),scope=state.phase==='ready'&&state.account?[state.account.workspaceId,state.account.id,state.sessionVersion].join('/'):'';
 if(!scope)return new Map<string,LocalStudioAttempt>();
 const prior=attemptDrafts.get(session);
 if(prior?.scope===scope)return prior.drafts;
 prior?.drafts.clear();
 const drafts:StudioAttemptDrafts=new Map();attemptDrafts.set(session,{scope,drafts});return drafts;
}
export function clearStudioAttemptDrafts(session:StudentSessionAdapter){
 attemptDrafts.get(session)?.drafts.clear();attemptDrafts.delete(session);
}
