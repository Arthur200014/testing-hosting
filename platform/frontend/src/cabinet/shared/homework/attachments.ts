import type {StudioMediaType} from '../studio/document';
import {validStudioMediaId} from '../studio/media-binary';

export const homeworkAttachmentMaxBytes=5*1024*1024;
export type HomeworkAttachment=Readonly<{id:string;fileName:string;contentType:StudioMediaType;sizeBytes:number;sha256:string;state:'uploading'|'staged'|'sealed'}>;
export type HomeworkAttachmentEnvelope=Readonly<{assignmentId:string;submissionId:string|null;available:boolean;maxBytes:number;attachment:HomeworkAttachment|null}>;
export type HomeworkAttachmentReader=(assignmentId:string,attachment:HomeworkAttachment,signal:AbortSignal)=>Promise<Blob>;
export type HomeworkAttachmentTransport=Readonly<{
 list:(assignmentId:string,signal:AbortSignal)=>Promise<unknown>;
 upload:(assignmentId:string,attachmentId:string,file:File,signal:AbortSignal)=>Promise<unknown>;
 remove:(assignmentId:string,attachmentId:string,signal:AbortSignal)=>Promise<unknown>;
 read:HomeworkAttachmentReader;
}>;
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const guid=(value:unknown):value is string=>typeof value==='string'&&validStudioMediaId(value);
const type=(value:unknown):value is StudioMediaType=>value==='application/pdf'||value==='image/png'||value==='image/jpeg';
const name=(value:unknown):value is string=>typeof value==='string'&&value.length>=1&&value.length<=200&&value.trim()===value&&!/[\\/:<>"|?*\u0000-\u001f\u007f-\u009f\ud800-\udfff]/.test(value)&&value!=='.'&&value!=='..';
const malformed=()=>Error('Сервер не подтвердил данные вложения.');
export function parseHomeworkAttachments(value:unknown,expected:string,role:'teacher'|'student'):HomeworkAttachmentEnvelope{
 const {assignmentId,submissionId,available,maxBytes,attachment}=object(value);
 if(assignmentId!==expected||!guid(assignmentId)||submissionId!==null&&!guid(submissionId)||typeof available!=='boolean'||maxBytes!==homeworkAttachmentMaxBytes||role==='teacher'&&available)throw malformed();
 if(attachment===null)return {assignmentId,submissionId:submissionId as string|null,available,maxBytes,attachment:null};
 const {id,fileName,contentType,sizeBytes,sha256,state}=object(attachment);
 if(!guid(id)||!name(fileName)||!type(contentType)||typeof sizeBytes!=='number'||!Number.isSafeInteger(sizeBytes)||sizeBytes<1||sizeBytes>homeworkAttachmentMaxBytes||
    typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256)||(state!=='uploading'&&state!=='staged'&&state!=='sealed')||
    role==='teacher'&&state!=='sealed'||state==='sealed'&&submissionId===null||state!=='sealed'&&submissionId!==null||state==='sealed'&&available)throw malformed();
 return {assignmentId,submissionId:submissionId as string|null,available,maxBytes,attachment:{id,fileName,contentType,sizeBytes,sha256,state}};
}
export function validHomeworkUploadFile(file:File){
 return name(file.name)&&/\.(?:pdf|png|jpe?g)$/i.test(file.name)&&file.size>0&&file.size<=homeworkAttachmentMaxBytes;
}
export async function homeworkAttachmentDigest(file:Blob):Promise<string>{
 if(file.size<1||file.size>homeworkAttachmentMaxBytes)throw Error('Максимальный размер файла — 5 МБ.');
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()));
 return Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
}
export const attachmentMessage=(caught:unknown,fallback:string)=>{
 const e=caught as {status?:number;code?:string;message?:string;publicMessage?:string};
 switch(e?.code){
  case 'attachment_conflict':return 'Состояние файла изменилось. Обновите список, выберите загруженный файл или удалите его.';
  case 'attachment_storage_unavailable':return 'Хранилище не подтвердило загрузку. Повторите с тем же файлом или уберите вложение.';
  case 'attachment_too_large':return 'Максимальный размер файла — 5 МБ.';
  case 'attachment_submission_sealed':return 'Работа уже сдана. Вложение нельзя изменить.';
  case 'attachment_quota':return 'Достигнут лимит хранения файлов.';
  case 'attachment_invalid_file':return 'Выберите PDF, PNG или JPEG размером до 5 МБ.';
 }
 if(e?.status===413)return 'Максимальный размер файла — 5 МБ.';
 if(e?.status===409)return 'Состояние вложения изменилось. Обновите список.';
 if(e?.status===404||e?.status===403)return 'Вложение недоступно.';
 return e?.publicMessage||fallback;
};
