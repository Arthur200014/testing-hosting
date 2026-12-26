import type {
 ClassAnnouncementView, NativeAssignmentView, NativeTaskView, TasReadClient, TasWriteClient, TeacherClassMaterialView,
 TeacherClassTopicView, TeacherMaterialView, TeacherScheduleRuleView, TeacherTopicMaterialView, TeacherTopicTaskView,
} from '../../../../../../contracts/teacher-read.generated';
import type {TeacherHomeworkAttachmentTransport} from '../../homework/TeacherHomeworkAttachment';
import type {ReactNode} from 'react';
import type {AuthorizedClassesTransport} from '../commands.js';
import type {ClassCommands,ClassKind,ClassNavigation,ClassTarget,ClassesData,SavedClass} from '../types.js';

export const classTabs=[['summary','Обзор'],['materials','Материалы'],['program','Программа'],
 ['homework','Задания'],['payment','Оплата']] as const;
export type ClassDetailTab=typeof classTabs[number][0];
export type ClassDetailReads=Pick<TasReadClient,'listScheduleRules'|'listMaterials'|'listClassMaterials'|'listClassTopics'|
 'listTopicMaterials'|'listTopicTasks'|'listNativeTasks'|'listClassHomework'|'listGroupHomework'|'listClassAnnouncements'>;
export type ClassDetailWrites=Pick<TasWriteClient,'updateScheduleRule'|'disableScheduleRule'|'previewSchedulePeriod'|'saveSchedulePeriod'>;
export type RepresentativeRead=Readonly<{id:string;membershipId:string;name:string;status:string;expiresAt:string}>;
export type ClassDetailTransport=AuthorizedClassesTransport & Readonly<{
 read<T>(path:string,signal:AbortSignal):Promise<T>;
 postEmpty(path:string):Promise<void>;
 homeworkAttachments?:TeacherHomeworkAttachmentTransport;
}>;
export type DetailPolicy=Readonly<{
 manage:boolean;invite:boolean;board:boolean;planning:boolean;curriculum:boolean;materials:boolean;
 homework:boolean;finance:boolean;announcements:boolean;representatives:boolean;
}>;
export type ClassDetailData=Readonly<{
 rules?:readonly TeacherScheduleRuleView[];materials?:readonly TeacherMaterialView[];attachments?:readonly TeacherClassMaterialView[];
 topics?:readonly TeacherClassTopicView[];topicMaterials?:readonly TeacherTopicMaterialView[];topicTasks?:readonly TeacherTopicTaskView[];
 templates?:readonly NativeTaskView[];homework?:Readonly<{key:string;rows:readonly NativeAssignmentView[]}>;
}>;
export type DetailNavigation=Pick<ClassNavigation,'student'|'lesson'|'schedule'|'board'>&Readonly<{
 back():void;
 backLabel?:string;
 studentProfile?(membershipId:string,target:ClassTarget):void;
 studentLearning?(membershipId:string,target:ClassTarget,tab:'tasks'|'results',originTab:ClassDetailTab):void;
 tabChanged?(target:ClassTarget,tab:ClassDetailTab):void;
 invoices?(membershipId?:string):void;
 download?(id:string,fileName:string):Promise<void>;
 assign?(target:ClassTarget,templateId?:string):void;
 openHomework?(target:ClassTarget,row:NativeAssignmentView):void;
 canOpenHomework?(row:NativeAssignmentView):boolean;
 renderScopedHomework?(input:{target:ClassTarget;rows:readonly NativeAssignmentView[];refresh:()=>void;writable:boolean}):ReactNode;
 bindTopicLesson?(target:ClassTarget,topicId:string):void;
}>;
export type TeacherClassDetailProps=Readonly<{
 scopeKey:string;target:Readonly<{id:string;kind:ClassKind}>;data:ClassesData;cached?:ClassDetailData;
 status:'loading'|'ready'|'error';policy:DetailPolicy;reads?:ClassDetailReads;writes?:ClassDetailWrites;
 transport?:ClassDetailTransport;commands?:ClassCommands;navigation:DetailNavigation;initialTab?:ClassDetailTab;
 onRosterChanged?(item:SavedClass):void;onRefresh?(keys:readonly string[]):void|Promise<void>;
 onDirtyChange?(dirty:boolean):void;onBusyChange?(busy:boolean):void;
}>;

export const isId=(value:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
export const classKey=(target:{id:string;kind:ClassKind})=>target.kind+':'+target.id;
export const owns=(target:{id:string;kind:ClassKind},row:{individualClassId:string|null;groupClassId:string|null})=>
 target.kind==='group'?row.groupClassId===target.id:row.individualClassId===target.id;
const moscowDate=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const moscowDayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric'});
export const moscowLabel=(value:string)=>Number.isFinite(Date.parse(value))?moscowDate.format(new Date(value))+' МСК':'Дата не указана';
export const moscowDay=(value:number=Date.now())=>moscowDayFormat.format(value);
export const message=(reason:unknown,fallback:string)=>reason instanceof Error&&reason.message?reason.message:fallback;
export const validLink=(href:string)=>{try {const url=new URL(href);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}};
export const formValue=(data:FormData,name:string)=>String(data.get(name)??'').trim();
