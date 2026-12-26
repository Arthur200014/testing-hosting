import {localZone} from '../../shared/local-time';
import type {TeacherMaterialView,NativeTaskView,TeacherClassView,TeacherGroupClassView,TeacherStudentView,TeacherLessonView,TeacherClassTopicView,TeacherClassMaterialView,TeacherLessonMaterialView,TeacherRecordingView,ProgramLookup,MixedLibraryResult,MaterialCatalogResult} from '../../../../../contracts/teacher-read.generated';
// @ts-expect-error Existing library catalog and permission projections.
import {libraryEntries,libraryResultsModel,libraryTargets,libraryAttachment,materialManagementAction,materialBindings,libraryFolderAction,libraryUsedBytes} from '../../../../../teacher-library.mjs';
// @ts-expect-error Existing protected-file action projection.
import {materialActionModel,fileSize,MAX_FILE_BYTES} from '../../../../../material-file.mjs';
// @ts-expect-error Existing external recording link and write validation.
import {recordingWriteAction,recordingLessonOptions,safeRecordingSource,resolveRecordingContext} from '../../../../../lesson-recordings.mjs';
export type Folder={id:string;title:string;revision:number};
export type LibraryData={materials?:TeacherMaterialView[];nativeTasks?:NativeTaskView[];classes?:TeacherClassView[];groups?:TeacherGroupClassView[];students?:TeacherStudentView[];lessons?:TeacherLessonView[];classTopics?:TeacherClassTopicView[];classMaterialLinks?:TeacherClassMaterialView[];lessonMaterialLinks?:TeacherLessonMaterialView[];topicMaterialLinks?:{id:string;topicId:string;materialId:string}[];topicTaskLinks?:{id:string;topicId:string;taskId:string}[];libraryFolders?:Folder[];programs?:ProgramLookup[];recordings?:TeacherRecordingView[];materialCatalog?:MaterialCatalogResult|MixedLibraryResult};
export type Entry=(TeacherMaterialView&{kind:'material'}|NativeTaskView&{kind:'task'})&{key:string;programIds:string[]};
export type Filters={query:string;kind:'all'|'file'|'material'|'task';programId:string;sort:'newest'|'title';folderId:string;selected:string;catalogIndex?:number};
export type CatalogRow={key:string;title:string;kind:'task'|'file'|'link';caption:string};
export type CatalogResult={total:number;rows:CatalogRow[];cursor:{index:number;next:boolean}|null;page:{page:number;pages:number}|null};
export type Target={key:string;kind:'class'|'lesson'|'topic';label:string;classId:string;classKind:string;lessonId?:string;topicId?:string};
export type Binding={key:string;label:string};
export type Write={path:string;body:Record<string,unknown>;keys:string[];kind:string};
export type RecordingContext={classId:string;classKind:'individual'|'group';lessonId:string};
export const recordingContext=(data:LibraryData,context:RecordingContext|null|undefined)=>resolveRecordingContext(data,context) as {owner:{title:string};lesson:TeacherLessonView;canWrite:boolean}|null;
export type LinkClass={id:string;kind:'individual'|'group';title:string};
export const libraryLinkClasses=(d:LibraryData):LinkClass[]=>[...(d.classes??[]).filter(c=>!c.isArchived).map(c=>({id:c.id,kind:'individual' as const,title:c.title||c.studentName||'Класс'})),...(d.groups??[]).filter(c=>!c.isArchived).map(c=>({id:c.id,kind:'group' as const,title:c.title}))];
export type LibraryAction={kind:'link-class';target?:Pick<LinkClass,'id'|'kind'>}|{kind:'filter';patch:Partial<Filters>}|{kind:'page';direction:1|-1;cursor:boolean}|{kind:'select';key:string}|{kind:'section';section:'materials'|'recordings'|'interactives'}|{kind:'assign';taskId:string;target:Target}|{kind:'retry'|'recording-return'|'recording-all'|'create-template'};
export type UploadDraft={file:File;title:string;requestId:string};
export const entries=(d:LibraryData)=>libraryEntries(d) as Entry[];
export const catalog=(d:LibraryData,f:Filters,page:number)=>libraryResultsModel(d,f,{library:page}) as CatalogResult;
export const targets=(entry:Entry,d:LibraryData,assign=false)=>libraryTargets(entry,d,assign) as Target[];
export const bindings=(entry:Entry,d:LibraryData)=>materialBindings(entry,d) as Binding[];
export const usedBytes=(d:LibraryData)=>Number(libraryUsedBytes(d));
export const sizeLabel=(bytes:number|null)=>fileSize(bytes??0) as string;
export const actionForMaterial=(entry:Entry)=>entry.kind==='material'?materialActionModel(entry) as {kind:'file';id:string;name:string}|{kind:'link';url:string}|null:null;
export function attachCommand(entry:Entry,d:LibraryData,target:string):Write{return {...libraryAttachment(entry,target,d),kind:'libraryAttach:'+entry.key};}
export function manageCommand(entry:Entry,d:LibraryData,operation:'rename'|'move'|'delete'|'unlink',values:Record<string,unknown>):Write{
 const result=materialManagementAction(entry,operation,d,values);
 return {...result,kind:operation==='unlink'?'materialUnlink:'+entry.id+':'+values.binding:'materialManage:'+entry.id+':'+operation};
}
export function folderCommand(folder:Folder|null,title:string):Write{return {...libraryFolderAction(folder,{title,revision:folder?.revision}),kind:'libraryFolder:'+(folder?.id||'new')};}
export function validateUpload(file:File|null,title:string):{file:File;title:string}{
 if(!file||!file.size||file.size>MAX_FILE_BYTES)throw Error('Выберите непустой файл размером до 5 МБ.');
 if(!/\.(pdf|png|jpe?g|txt)$/i.test(file.name))throw Error('Допустимые форматы: PDF, PNG, JPEG, TXT.');
 const trimmed=title.trim();if(!trimmed||trimmed.length>250)throw Error('Введите название (до 250 символов).');
 return {file,title:trimmed};
}
export function recordingOptions(data:LibraryData,context?:RecordingContext|null){return (recordingLessonOptions(data) as (TeacherLessonView&{owner:{title:string}})[]).filter(l=>!context||l.id===context.lessonId).map(l=>({id:l.id,label:l.owner.title+' · '+new Intl.DateTimeFormat('ru-RU',{timeZone:localZone,dateStyle:'medium',timeStyle:'short'}).format(new Date(l.lessonAt))}));}
export function recordingCommand(row:TeacherRecordingView|null,d:LibraryData,values:{lessonId:string;title:string;sourceUrl:string;accessUntil:string;isAvailable:boolean},context?:RecordingContext|null):Write{
 if(context&&!recordingContext(d,context)?.canWrite)throw Error('Класс или занятие недоступны для изменений.');
 if(!recordingOptions(d,context).some(l=>l.id===values.lessonId))throw Error('Занятие или класс недоступны для изменений.');
 return {...recordingWriteAction(row,{...values,revision:row?.revision},context),kind:'recording:'+(row?.id||'new')};
}
export const validateRecordingSource=(url:string)=>safeRecordingSource(url) as string|null;
