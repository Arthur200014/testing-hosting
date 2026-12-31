import {validateStudioDocument,type StudioDocument} from '../../shared/studio/document';

type Request=<T>(path:string,options?:{method?:'GET'|'POST'|'PUT';body?:object;signal?:AbortSignal})=>Promise<T>;
type Json=Record<string,unknown>;
export type StudioLessonRow={id:string;title:string;draftRevision:number;latestVersion:number|null;updatedAt:string};
export type StudioDraft=StudioLessonRow&{document:StudioDocument};
export type StudioVersion={id:string;version:number;sourceDraftRevision:number;publishedAt:string;document:StudioDocument};
const endpoint='studio/lessons';
const record=(x:unknown):Json=>typeof x==='object'&&x!==null&&!Array.isArray(x)?x as Json:{};
const isId=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const isVersion=(x:unknown):x is number=>positive(x)&&x<=40;
const date=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const malformed=()=>new Error('Сервер вернул несовместимые данные урока.');

function row(x:unknown):StudioLessonRow{
 const {id,title,draftRevision,latestVersion,updatedAt}=record(x);
 if(!isId(id)||typeof title!=='string'||!title.trim()||Array.from(title).length>140||!positive(draftRevision)||latestVersion!==null&&!isVersion(latestVersion)||!date(updatedAt))throw malformed();
 return {id,title,draftRevision,latestVersion,updatedAt};
}
function content(x:unknown):StudioDocument{
 if(validateStudioDocument(x).length!==0)throw malformed();
 return x as StudioDocument;
}
export function parseStudioDraft(x:unknown,id:string):StudioDraft{
 const m=row(x),document=content(record(x).document);
 if(m.id!==id||m.title!==document.title)throw malformed();
 return {...m,document};
}
function version(x:unknown,id:string,number?:number):StudioVersion{
 const {id:actual,version,sourceDraftRevision,publishedAt,document}=record(x);
 if(actual!==id||!isVersion(version)||!positive(sourceDraftRevision)||!date(publishedAt)||(number!==undefined&&version!==number))throw malformed();
 return {id,version,sourceDraftRevision,publishedAt,document:content(document)};
}
function resource(id:string){
 if(!isId(id))throw malformed();
 return endpoint+'/'+id;
}

export function createStudioApi(request:Request){
 return {
  async list(signal?:AbortSignal){
   const value=await request<unknown>(endpoint,{signal});
   if(!Array.isArray(value)||value.length>100)throw malformed();
   const lessons=value.map(row);
   if(new Set(lessons.map(x=>x.id)).size!==lessons.length)throw malformed();
   return lessons;
  },
  async read(id:string,signal?:AbortSignal){return parseStudioDraft(await request<unknown>(resource(id),{signal}),id);},
  async save(id:string,expectedRevision:number,document:StudioDocument){
   return parseStudioDraft(await request<unknown>(resource(id)+'/draft',{method:'PUT',body:{expectedRevision,document}}),id);
  },
  async publish(id:string,expectedRevision:number){
   const result=version(await request<unknown>(resource(id)+'/publish',{method:'POST',body:{expectedRevision}}),id);
   if(result.sourceDraftRevision!==expectedRevision)throw malformed();
   return result;
  },
  async version(id:string,number:number,signal?:AbortSignal){
   if(!isVersion(number))throw malformed();
   return version(await request<unknown>(resource(id)+'/versions/'+number,{signal}),id,number);
  },
 };
}
export type StudioApi=ReturnType<typeof createStudioApi>;
export function studioError(caught:unknown,fallback:string){
 const e=caught as {status?:number;code?:string}|undefined;
 switch(e?.code){
  case 'material_unavailable':return 'Материал больше недоступен. Выберите его заново из библиотеки.';
  case 'composition_source_unavailable':return 'Исходник связанной редакции недоступен или изменился. Проверьте его и соберите новую версию; публикация не выполнена.';
  case 'revision_conflict':return 'Черновик уже изменился на сервере. Локальные правки не потеряны. Загрузите сохранённую версию, только если хотите заменить ими свои изменения.';
  case 'lesson_limit':return 'В рабочем пространстве уже 100 уроков. Новый черновик не создан.';
  case 'version_limit':return 'Этот урок достиг предела в 40 опубликованных версий. Новая версия не создана.';
  case 'request_too_large':return 'Урок слишком большой для сохранения. Сократи текст или число блоков.';
  case 'invalid_document':return 'Сервер не принял содержание урока. Проверь поля и попробуй снова.';
 }
 switch(e?.status){
  case 401:return 'Сессия завершилась. Войдите ещё раз.';
  case 403:return 'У вас нет доступа к Студии в этом пространстве.';
  case 404:return 'Урок или версия недоступны.';
  case 409:return 'Данные изменились на сервере. Загрузите сохранённую версию перед повтором.';
  case 429:return 'Слишком много попыток. Попробуйте позже.';
  default:return fallback;
 }
}
