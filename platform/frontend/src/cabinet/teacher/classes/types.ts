import type {ProgramLookup, TeacherClassView, TeacherGroupClassView, TeacherLessonView, TeacherStudentView} from '../../../../../contracts/teacher-read.generated';

export type SavedClass = TeacherClassView | TeacherGroupClassView;
export type ClassKind = 'individual' | 'group';
export type ClassTarget = Readonly<{key:string; id:string; kind:ClassKind; revision:number; title:string; archived:boolean}>;
export type Format = 'individual' | 'pair' | 'group';
export type Member = Readonly<{membershipId:string; name:string; programName:string; approved:boolean}>;
export type ClassCard = Readonly<{
  key:string; title:string; description:string;
  target:ClassTarget|null;
  format:Format; members:readonly Member[];
  programs:readonly string[]; membershipId:string|null;
  nearest:TeacherLessonView|null;
  capacity:number|null; autoApproveInvites:boolean|null;
  coverStyle:string; archived:boolean;
  saved:SavedClass|null;
}>;
export type ClassesData = Readonly<{
  classes: readonly TeacherClassView[];
  groups: readonly TeacherGroupClassView[];
  students: readonly TeacherStudentView[];
  lessons: readonly TeacherLessonView[];
  programs: readonly ProgramLookup[];
}>;
export type ClassesPolicy = Readonly<{
  create:boolean;
  invite:boolean;
  manage:boolean;
  board:boolean;
}>;
export type ReadStatus = 'loading'|'ready'|'error';
export type Cover = 'lavender'|'sky'|'peach'|'mint';
export type SettingsInput = Readonly<{
  title:string;description:string;coverStyle:Cover;
  durationMinutes:number|null;priceAmount:number|null;
  priceCurrency:'RUB'|'EUR'|'USD'|null;priceBasis:'lesson'|'month'|null;
  allowLessonChat:boolean;allowPrivateMessages:boolean;
}>;
export type IndividualInput=SettingsInput&Readonly<{kind:'individual';studentMembershipId?:string}>;
export type GroupInput=SettingsInput&Readonly<{kind:'group';memberIds:readonly string[];capacity:number;autoApproveInvites:boolean}>;
export type CreateClassInput=IndividualInput|GroupInput;
export type EditClassInput=SettingsInput&Readonly<{kind:'individual'}>|GroupInput;
export type InviteInput = Readonly<{target:ClassTarget; membershipId?:string; programId?:string}>;
export type InviteResult = Readonly<{code:string; expiresAt:string; revision:number}>;
export type ClassCommands = Readonly<{
  create(input:CreateClassInput):Promise<SavedClass>;
  edit(target:ClassTarget,input:EditClassInput):Promise<SavedClass>;
  archive(target:ClassTarget,archived:boolean):Promise<SavedClass>;
  approve(target:ClassTarget,membershipId:string):Promise<SavedClass>;
  invite(input:InviteInput):Promise<InviteResult>;
  revoke(input:Omit<InviteInput,'programId'>):Promise<void>;
}>;
export type ClassNavigation = Readonly<{
  classDetail?(target:ClassTarget, tab?:'summary'|'schedule'|'program'|'materials'|'homework'|'information'):void;
  stats?():void;
  student?(membershipId:string, origin:ClassTarget|null):void;
  lesson?(lessonId:string, owner:ClassTarget|null):void;
  schedule?(value:Readonly<{classId?:string;classKind?:ClassKind;memberIds?:readonly string[];repeatWeekly?:boolean}>):void;
  board?(target:ClassTarget):void;
}>;
