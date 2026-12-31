import {parseStudioRoomSummaries,parseStudioSession,validStudioSessionId,type StudioSession} from './realtime-document';
import type {StudioLiveRole} from './realtime-state';

export type ScheduledScope=Readonly<{lessonId:string;classKind?:'individual'|'group';classId?:string}>;
export function matchesScheduledScope(scope:ScheduledScope,room:{lessonId:string|null;classKind:'individual'|'group';classId:string}){
 return validStudioSessionId(scope.lessonId)&&room.lessonId===scope.lessonId&&
  (!scope.classKind||scope.classKind===room.classKind)&&(!scope.classId||scope.classId===room.classId);
}
export function scheduledStudioRooms(wire:unknown,scope:ScheduledScope){
 return parseStudioRoomSummaries(wire).filter(row=>matchesScheduledScope(scope,row));
}
export function scheduledStudioRoom(wire:unknown,scope:ScheduledScope,role:StudioLiveRole,id:string):StudioSession{
 const room=parseStudioSession(wire,role,id);
 if(!matchesScheduledScope(scope,room))throw Error('Интерактив относится к другому занятию.');
 return room;
}
