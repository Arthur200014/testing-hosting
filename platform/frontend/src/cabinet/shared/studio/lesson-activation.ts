import {validStudioSessionId} from './realtime-document';
export const maximumActivationRevision=10000;
export type LessonActivation=Readonly<{lessonId:string;revision:number;sessionId:string|null}>;
export type ActivationCommand=Readonly<{operationId:string;expectedRevision:number;sessionId:string|null}>;
export function parseLessonActivation(value:unknown,lessonId:string):LessonActivation{
 if(!validStudioSessionId(lessonId)||!value||typeof value!=='object'||Array.isArray(value))throw Error('Несовместимое состояние занятия.');
 const row=value as Record<string,unknown>;
 if(row.lessonId!==lessonId||typeof row.revision!=='number'||!Number.isSafeInteger(row.revision)||row.revision<0||row.revision>maximumActivationRevision||
    !(row.sessionId===null||validStudioSessionId(row.sessionId))||row.revision===0&&row.sessionId!==null)throw Error('Несовместимое состояние занятия.');
 return {lessonId,revision:row.revision,sessionId:row.sessionId};
}
export function mergeLessonActivation(previous:LessonActivation|null,next:LessonActivation){
 if(!previous||previous.lessonId!==next.lessonId)return next;
 if(previous.revision>next.revision)return previous;
 // A revision is immutable. Only a terminal/denied board projection is
 // permitted at the same revision; never revive or substitute another room.
 if(previous.revision===next.revision&&next.sessionId!==null&&next.sessionId!==previous.sessionId)return previous;
 return next;
}
export function activationKey(value:LessonActivation){return value.revision+'/'+(value.sessionId??'board');}
export function activationPath(role:'teacher'|'student',lessonId:string){
 if(!validStudioSessionId(lessonId))throw Error('Занятие недоступно.');
 return role+'/lessons/'+lessonId+'/studio-active-material';
}
export function activationCommand(state:LessonActivation,sessionId:string|null):ActivationCommand{
 if(state.revision>=maximumActivationRevision||sessionId!==null&&!validStudioSessionId(sessionId))throw Error('Выбор больше недоступен.');
 return {operationId:crypto.randomUUID(),expectedRevision:state.revision,sessionId};
}
