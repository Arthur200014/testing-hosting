export const usagePath='teacher/workspace-access/usage';
export type WorkspaceUsage={
 asOf:string;
 ai:{budgetDayUtc:string;available:boolean;provider:'local-deterministic';acceptedToday:number;dailyLimit:number;generationToday:number;generationDailyLimit:number;outstanding:number;outstandingLimit:number;generationOutstanding:number;generationOutstandingLimit:number;reservedTokens:number;reservedCostMicros:number};
 studio:{lessonCount:number;lessonLimit:number;versionsPerLesson:number};
 storage:{libraryBytes:number;homeworkReservedBytes:number;combinedBytes:number;combinedLimitBytes:number;homeworkLimitBytes:number;maxFileBytes:number;homeworkReservations:number;homeworkReservationLimit:number};
 features:{studio:boolean;localHomeworkEvaluation:boolean;localLessonGeneration:boolean;libraryDirectS3:boolean;homeworkAttachments:boolean;inAppReminders:boolean;externalAi:boolean;externalReminders:boolean;recordingAvailable:boolean;saasBillingEnabled:boolean};
};
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const count=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const positive=(value:unknown):value is number=>count(value)&&value>0;
const date=(value:unknown):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const day=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const bool=(value:unknown):value is boolean=>typeof value==='boolean';
const malformed=()=>Error('Сервер не подтвердил данные использования.');
export function parseWorkspaceUsage(value:unknown):WorkspaceUsage{
 const {asOf,ai,studio,storage,features}=object(value);
 const a=object(ai),s=object(studio),f=object(storage),flags=object(features);
 if(!date(asOf)||!day(a.budgetDayUtc)||!bool(a.available)||a.provider!=='local-deterministic'||
  !count(a.acceptedToday)||!positive(a.dailyLimit)||!count(a.generationToday)||!positive(a.generationDailyLimit)||
  a.generationToday>a.acceptedToday||a.generationDailyLimit>a.dailyLimit||!count(a.outstanding)||!positive(a.outstandingLimit)||!count(a.generationOutstanding)||!positive(a.generationOutstandingLimit)||
  a.generationOutstanding>a.outstanding||a.generationOutstandingLimit>a.outstandingLimit||!count(a.reservedTokens)||!count(a.reservedCostMicros)||
  !count(s.lessonCount)||!positive(s.lessonLimit)||!positive(s.versionsPerLesson)||
  !count(f.libraryBytes)||!count(f.homeworkReservedBytes)||!count(f.combinedBytes)||f.combinedBytes!==f.libraryBytes+f.homeworkReservedBytes||
  !positive(f.combinedLimitBytes)||!positive(f.homeworkLimitBytes)||f.homeworkLimitBytes>f.combinedLimitBytes||!positive(f.maxFileBytes)||f.maxFileBytes>f.homeworkLimitBytes||
  !count(f.homeworkReservations)||!positive(f.homeworkReservationLimit))throw malformed();
 const keys=['studio','localHomeworkEvaluation','localLessonGeneration','libraryDirectS3','homeworkAttachments','inAppReminders','externalAi','externalReminders','recordingAvailable','saasBillingEnabled'] as const;
 if(keys.some(key=>!bool(flags[key])))throw malformed();
 // Copy admitted fields only. No account IDs, row data, keys, or prices.
 return {asOf,ai:{budgetDayUtc:a.budgetDayUtc,available:a.available,provider:a.provider,acceptedToday:a.acceptedToday,dailyLimit:a.dailyLimit,generationToday:a.generationToday,generationDailyLimit:a.generationDailyLimit,outstanding:a.outstanding,outstandingLimit:a.outstandingLimit,generationOutstanding:a.generationOutstanding,generationOutstandingLimit:a.generationOutstandingLimit,reservedTokens:a.reservedTokens,reservedCostMicros:a.reservedCostMicros},
  studio:{lessonCount:s.lessonCount,lessonLimit:s.lessonLimit,versionsPerLesson:s.versionsPerLesson},
  storage:{libraryBytes:f.libraryBytes,homeworkReservedBytes:f.homeworkReservedBytes,combinedBytes:f.combinedBytes,combinedLimitBytes:f.combinedLimitBytes,homeworkLimitBytes:f.homeworkLimitBytes,maxFileBytes:f.maxFileBytes,homeworkReservations:f.homeworkReservations,homeworkReservationLimit:f.homeworkReservationLimit},
  features:Object.fromEntries(keys.map(key=>[key,flags[key]])) as WorkspaceUsage['features']};
}
export const controlsPath='teacher/workspace-access/feature-controls';
export type FeatureControlEvent={revision:number;homeworkEnabled:boolean;studioEnabled:boolean;changedAt:string;changedBy:string;cancelledHomework:number;cancelledStudio:number};
export type FeatureControls={revision:number;homeworkEnabled:boolean;studioEnabled:boolean;changedAt:string|null;changedBy:string|null;localAvailable:boolean;recent:FeatureControlEvent[]};
export type FeatureControlChange={operationId:string;expectedRevision:number;homeworkEnabled:boolean;studioEnabled:boolean};
const guid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)&&!/^0{8}(?:-0{4}){3}-0{12}$/.test(value);
export function parseFeatureControls(value:unknown):FeatureControls{
 const {revision,homeworkEnabled,studioEnabled,changedAt,changedBy,localAvailable,recent}=object(value);
 if(!count(revision)||!bool(homeworkEnabled)||!bool(studioEnabled)||!bool(localAvailable)||!Array.isArray(recent)||recent.length>20||
  revision===0&&(changedAt!==null||changedBy!==null||recent.length!==0||!homeworkEnabled||!studioEnabled)||
  revision>0&&(!date(changedAt)||!guid(changedBy)||!recent.length))throw malformed();
 const events=recent.map(raw=>{
  const e=object(raw);
  if(!positive(e.revision)||e.revision>revision||!bool(e.homeworkEnabled)||!bool(e.studioEnabled)||!date(e.changedAt)||!guid(e.changedBy)||!count(e.cancelledHomework)||!count(e.cancelledStudio))throw malformed();
  return {revision:e.revision,homeworkEnabled:e.homeworkEnabled,studioEnabled:e.studioEnabled,changedAt:e.changedAt,changedBy:e.changedBy,cancelledHomework:e.cancelledHomework,cancelledStudio:e.cancelledStudio};
 });
 if(events.some((event,i)=>i>0&&events[i-1]!.revision<=event.revision)||revision>0&&(events[0]!.revision!==revision||events[0]!.homeworkEnabled!==homeworkEnabled||events[0]!.studioEnabled!==studioEnabled))throw malformed();
 return {revision,homeworkEnabled,studioEnabled,changedAt:changedAt as string|null,changedBy:changedBy as string|null,localAvailable,recent:events};
}
type Request=<T>(path:string,options?:{method?:'GET'|'PATCH';body?:Record<string,string|boolean|number>;signal?:AbortSignal})=>Promise<T>;
export function createWorkspaceUsageApi(request:Request){
 return {
  async usage(signal?:AbortSignal){return parseWorkspaceUsage(await request<unknown>(usagePath,{signal}));},
  async controls(signal?:AbortSignal){return parseFeatureControls(await request<unknown>(controlsPath,{signal}));},
  async change(input:FeatureControlChange,signal?:AbortSignal){
   if(!guid(input.operationId)||!count(input.expectedRevision)||!bool(input.homeworkEnabled)||!bool(input.studioEnabled))throw malformed();
   return parseFeatureControls(await request<unknown>(controlsPath,{method:'PATCH',body:{operationId:input.operationId,expectedRevision:input.expectedRevision,homeworkEnabled:input.homeworkEnabled,studioEnabled:input.studioEnabled},signal}));
  }
 };
}
export type WorkspaceUsageApi=ReturnType<typeof createWorkspaceUsageApi>;
