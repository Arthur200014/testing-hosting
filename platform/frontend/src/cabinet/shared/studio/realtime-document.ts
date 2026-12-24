import {validateStudioPublishedView,type StudioPublishedView} from './document';
import type {StudioLiveMode,StudioLiveRole} from './realtime-state';

export const studioSessionParticipantLimit=20;

export type StudioRoomStatus='active'|'ended';
type StudioClassKind='individual'|'group';
type Wire=Record<string,unknown>;
export type StudioParticipantAssignment=Readonly<{membershipId:string;assignmentId:string;slot:number}>;
export type StudioSession=Readonly<{
 id:string;studioLessonId:string;version:number;mode:StudioLiveMode;classKind:StudioClassKind;classId:string;
 lessonId:string|null;status:StudioRoomStatus;endedAt:string|null;assignmentId:string|null;document:StudioPublishedView;
 participantCount:number;participantSlot:number;participantAssignments?:readonly StudioParticipantAssignment[];
}>;
export type StudioRoomSummary=Omit<StudioSession,'assignmentId'|'document'|'participantAssignments'|'participantSlot'>&{title:string};
export type StudioLaunchRequest=Readonly<{
 studioLessonId:string;version:number;mode:StudioLiveMode;classKind:StudioClassKind;classId:string;
 participantIds:readonly string[];lessonId?:string;
}>;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const validStudioSessionId=(id:unknown):id is string=>typeof id==='string'&&uuid.test(id)&&id!=='00000000-0000-0000-0000-000000000000';
const record=(x:unknown):Wire=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Wire:{};
const integer=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const timestamp=(value:unknown):value is string=>typeof value==='string'&&value.length<=40&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value));
const invalid=()=>new Error('Сервер вернул несовместимые данные урока.');

function sessionBase(input:unknown,expectedId?:string){
 const {id,studioLessonId,version,mode,classKind,classId,lessonId,participantCount,status,endedAt}=record(input);
 if(!validStudioSessionId(id)||expectedId!==undefined&&id!==expectedId||!validStudioSessionId(studioLessonId)||
  !integer(version,1,40)||(mode!=='teacher-led'&&mode!=='shared')||(classKind!=='individual'&&classKind!=='group')||
  !validStudioSessionId(classId)||lessonId!=null&&!validStudioSessionId(lessonId)||!integer(participantCount,1,studioSessionParticipantLimit)||
  !(status==='active'&&endedAt==null||status==='ended'&&timestamp(endedAt)))
  throw invalid();
 return {id,studioLessonId,version,mode,classKind,classId,lessonId:lessonId??null,participantCount,status:status as StudioRoomStatus,endedAt:timestamp(endedAt)?endedAt:null} as const;
}

export function parseStudioSession(input:unknown,role:StudioLiveRole,id:string):StudioSession{
 const base=sessionBase(input,id);
 const {document,assignmentId,participantSlot,participantAssignments}=record(input);
 if(validateStudioPublishedView(document).length!==0||!integer(participantSlot,0,base.participantCount))throw invalid();
 if(role==='student'){
  if(participantSlot<1||!validStudioSessionId(assignmentId)||participantAssignments!=null)throw invalid();
  return {...base,assignmentId,participantSlot,document:document as StudioPublishedView};
 }
 if(participantSlot!==0||assignmentId!=null||!Array.isArray(participantAssignments)||participantAssignments.length!==base.participantCount)throw invalid();
 const assignments=participantAssignments.map(x=>{
  const {membershipId,assignmentId,slot}=record(x);
  if(!validStudioSessionId(membershipId)||!validStudioSessionId(assignmentId)||!integer(slot,1,base.participantCount))throw invalid();
  return {membershipId,assignmentId,slot};
 });
 if([new Set(assignments.map(x=>x.membershipId)),new Set(assignments.map(x=>x.assignmentId)),new Set(assignments.map(x=>x.slot))].some(x=>x.size!==assignments.length))throw invalid();
 return {...base,assignmentId:null,participantSlot,document:document as StudioPublishedView,participantAssignments:assignments};
}

export function parseStudioRoomSummaries(input:unknown):StudioRoomSummary[]{
 if(!Array.isArray(input)||input.length>100)throw invalid();
 const rooms=input.map(x=>{
  const row=sessionBase(x),title=record(x).title;
  if(typeof title!=='string'||!title.trim()||[...title].length>140)throw invalid();
  return {...row,title};
 });
 if(new Set(rooms.map(x=>x.id)).size!==rooms.length)throw invalid();
 return rooms;
}

export function studioJoinMatches(session:StudioSession,joined:unknown){
 const row=record(joined);
 return session.status==='active'&&row.id===session.id&&row.mode===session.mode&&row.classKind===session.classKind&&row.classId===session.classId&&
  row.materialId==='studio:'+session.studioLessonId.replaceAll('-','').toLowerCase()&&row.materialVersion===session.version&&
  row.participantCount===session.participantCount&&row.participantSlot===session.participantSlot;
}

export function studioSessionFromHash(hash:string){
 const prefix='#studio-session=';
 const id=hash.startsWith(prefix)?hash.slice(prefix.length):'';
 return validStudioSessionId(id)?id.toLowerCase():undefined;
}

export function parseStudioEndReceipt(input:unknown,id:string):{id:string;status:'ended';endedAt:string}{
 const value=record(input);
 if(!validStudioSessionId(id)||value.id!==id||value.status!=='ended'||!timestamp(value.endedAt))throw invalid();
 return {id,status:'ended',endedAt:value.endedAt};
}
