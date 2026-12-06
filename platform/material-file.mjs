export const MAX_FILE_BYTES=5*1024*1024;
export const newFileUploadState=()=>({file:null,title:'',requestId:null,busy:false,error:''});
export const fileSize=bytes=>bytes>=1024*1024?(bytes/1024/1024).toFixed(1)+' МБ':Math.ceil(bytes/1024)+' КБ';
export function materialActionModel(item) {
  if(item.fileId)return {kind:'file',id:String(item.fileId),name:String(item.fileName||'файл')};
  try {const u=new URL(item.url);if(['http:','https:'].includes(u.protocol))return {kind:'link',url:String(item.url)};}catch{}
  return null;
}
export function materialAction(item,safe) {
  return renderMaterialActionModel(materialActionModel(item),safe);
}
export function renderMaterialActionModel(action,safe){
  if(!action)return '';
  return action.kind==='file'?`<button type="button" class="secondary small-button" data-file-download="${safe(action.id)}" data-file-name="${safe(action.name)}">Скачать файл</button>`:`<a class="link" href="${safe(action.url)}" target="_blank" rel="noopener noreferrer">Открыть</a>`;
}
export function materialRowModel(item){return {title:String(item.title??''),url:String(item.url??''),action:materialActionModel(item)};}
export function renderFileUpload(state,safe,capture=null) {
  const model={selected:state.file?String(state.file.name)+' · '+fileSize(state.file.size):null,title:String(state.title??''),busy:Boolean(state.busy),error:String(state.error||'')};
  if(capture)capture(model);
  return `<details class="card stack" data-file-upload-panel ${state.file || state.error || state.busy?'open':''}><summary>Загрузить файл</summary><form id="fileUploadForm" class="stack" style="margin-top:16px">
    <p class="muted small">PDF, PNG, JPEG или TXT (UTF-8). До 5 МБ на файл, до 100 МБ файлов в пространстве.</p>
    <label>Файл<input type="file" name="file" accept=".pdf,.png,.jpg,.jpeg,.txt" ${state.busy?'disabled':''}></label>
    ${model.selected!==null?`<p data-selected-upload>${safe(model.selected)}</p>`:''}
    <label>Название<input name="title" maxlength="250" required value="${safe(model.title)}" ${state.busy?'disabled':''}></label>
    ${model.error?`<p role="alert">${safe(model.error)}</p>`:''}
    <div class="row"><button type="submit" class="primary" ${state.busy || !state.file?'disabled':''}>${state.busy?'Загружаем…':'Загрузить в библиотеку'}</button><button type="button" class="secondary" data-file-upload-cancel ${state.busy?'disabled':''}>Отмена</button></div>
    <p class="muted small">После загрузки прикрепите файл к классу, теме или занятию. Доступ ученика появится после привязки.</p>
  </form></details>`;
}
async function check(response) {
  if(response.ok) return response;
  const data=await response.json().catch(()=>null);
  throw new Error(response.status===401?'Войдите заново.':response.status===404?'Файл недоступен.':response.status===429?'Повторите загрузку через несколько секунд.':data?.title || 'Не удалось выполнить операцию с файлом.');
}
export async function uploadProtectedFile(api,token,state,request=fetch) {
  if(!state.file || !state.file.size || state.file.size>MAX_FILE_BYTES) throw new Error('Выберите непустой файл размером до 5 МБ.');
  state.requestId ||= crypto.randomUUID();
  const url=api+'/api/v1/teacher/files/'+encodeURIComponent(state.requestId)+'?'+new URLSearchParams({fileName:state.file.name,title:state.title});
  const response=await check(await request(url,{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},body:state.file}));
  return response.json();
}
export async function fetchProtectedFile(api,token,id,student=false,request=fetch) {
  const path=student?'files/':'teacher/files/';
  const response=await check(await request(api+'/api/v1/'+path+encodeURIComponent(id)+'/content',{cache:'no-store',headers:{Authorization:'Bearer '+token}}));
  return response.blob();
}
export async function saveProtectedFile(api,token,id,name,student=false) {
  const blob=await fetchProtectedFile(api,token,id,student);
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=name || 'файл';document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
