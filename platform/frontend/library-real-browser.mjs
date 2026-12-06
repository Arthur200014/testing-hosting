import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
export function libraryChecks({page,api,accounts,call,output}){
 const results=page.locator('[data-sa06-library-results="1"]'),folders=page.locator('[data-sa06-library-folders="1"]'),head=page.locator('[data-sa06-library-folder-header="1"]'),detail=page.locator('[data-library-detail]');
 const folderTitle='SA06 папка',renamed='SA06 материалы',fileTitle='SA06 защищённый файл',bytes=Buffer.from('Синтетический файл SA06','utf8');
 async function verifyNorth(){
  const north=accounts.north,south=accounts.south;
  await page.locator('#teacherNav [data-view="library"]').click();await results.waitFor();await folders.waitFor();
  const before=await call('teacher/library-folders',north.token);
  await head.locator('[data-library-folder-create]').click();await page.locator('[data-sa06-library-folder-form]').waitFor();await page.locator('#libraryFolderForm [name="title"]').fill('Не сохранять');await page.locator('[data-library-folder-cancel]').click();assert.deepEqual(await call('teacher/library-folders',north.token),before);
  await head.locator('[data-library-folder-create]').click();await page.locator('#libraryFolderForm [name="title"]').fill(folderTitle);await page.locator('#libraryFolderForm button[type="submit"]').click();await head.getByRole('heading',{name:folderTitle}).waitFor();await results.getByText('Найдено: 0',{exact:true}).waitFor();
  const folder=(await call('teacher/library-folders',north.token)).find(f=>f.title===folderTitle);assert.ok(folder);
  await head.locator('[data-library-folder-rename]').click();await page.locator('#libraryFolderForm [name="title"]').fill(renamed);await page.locator('#libraryFolderForm button[type="submit"]').click();await head.getByRole('heading',{name:renamed}).waitFor();
  await folders.locator('[data-library-folder=""]').click();await results.waitFor();
  await page.locator('[data-work-upload]').click();await page.locator('[data-sa06-library-upload-form]').waitFor();await page.locator('#fileUploadForm [name="file"]').setInputFiles({name:'sa06-notes.txt',mimeType:'text/plain',buffer:bytes});await page.locator('#fileUploadForm [name="title"]').fill(fileTitle);await page.locator('#fileUploadForm button[type="submit"]').click();await detail.locator('[data-file-download]').waitFor();await detail.locator('[data-sa06-library-attach-form]').waitFor();
  const item=(await call('teacher/materials',north.token)).find(m=>m.title===fileTitle);assert.ok(item?.fileId);assert.equal(item.sizeBytes,bytes.length);
  const downloadPath='teacher/files/'+item.fileId+'/content';
  const foreign=await fetch(api+'/api/v1/'+downloadPath,{headers:{Authorization:'Bearer '+south.token}});assert.equal(foreign.status,404);
  const wrongRole=await fetch(api+'/api/v1/files/'+item.fileId+'/content',{headers:{Authorization:'Bearer '+south.token}});assert.equal(wrongRole.status,403);
  const own=await fetch(api+'/api/v1/'+downloadPath,{headers:{Authorization:'Bearer '+north.token}});assert.equal(own.status,200);assert.deepEqual(Buffer.from(await own.arrayBuffer()),bytes);
  const [download]=await Promise.all([page.waitForEvent('download'),detail.locator('[data-file-download]').click()]);await download.saveAs(output+'/sa06-library-notes.txt');assert.deepEqual(await readFile(output+'/sa06-library-notes.txt'),bytes);
  await detail.locator('[data-material-menu] summary').click();await detail.locator('[data-sa06-library-management]').waitFor();await page.locator('#libraryMoveForm [name="folderId"]').selectOption(folder.id);await page.locator('#libraryMoveForm button[type="submit"]').click();
  await page.waitForFunction(rev=>Number(document.querySelector('#libraryMoveForm')?.dataset.revision)===rev,item.revision+1);
  assert.equal((await call('teacher/materials',north.token)).find(m=>m.id===item.id).folderId,folder.id);
  await folders.locator('[data-library-folder="'+folder.id+'"]').click();await results.locator('[data-library-entry="material:'+item.id+'"]').waitFor();
  await page.reload();await results.locator('[data-library-entry="material:'+item.id+'"]').waitFor();await folders.locator('[data-library-folder="'+folder.id+'"][aria-pressed="true"]').waitFor();
  await page.locator('#librarySearch').fill(fileTitle);await results.locator('[data-library-preview="material:'+item.id+'"]').waitFor();assert.equal(await page.locator('#librarySearch').evaluate(e=>e===document.activeElement),true);
  await results.locator('[data-library-preview="material:'+item.id+'"]').press('Enter');await detail.locator('[data-file-download]').waitFor();
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:output+'/sa06-library-mobile.png'});await page.setViewportSize({width:1348,height:926});
  assert.equal((await call('teacher/materials',south.token)).some(m=>m.id===item.id),false);
  assert.equal((await call('teacher/library-folders',south.token)).some(f=>f.id===folder.id),false);
  const management=detail.locator('[data-sa06-library-management]');
  if(!await management.isVisible())await detail.locator('[data-material-menu] summary').click();
  const title=management.locator('#libraryRenameForm [name=title]'),newTitle='SA06 переименованный файл';
  await title.fill('Несохранённое название');await page.locator('#refresh').click();await page.locator('#notice').waitFor({state:'hidden'});assert.equal(await title.inputValue(),'Несохранённое название');
  await management.locator('#libraryRenameForm [data-library-management-cancel]').click();assert.equal((await call('teacher/materials',north.token)).find(m=>m.id===item.id).title,fileTitle);
  await page.locator('#librarySearch').fill('');await results.locator('[data-library-preview="material:'+item.id+'"]').click();if(!await management.isVisible())await detail.locator('[data-material-menu] summary').click();
  await title.fill(newTitle);await management.locator('#libraryRenameForm button[type=submit]').click();await detail.getByRole('heading',{name:newTitle,exact:true}).waitFor();assert.equal((await call('teacher/materials',north.token)).find(m=>m.id===item.id).title,newTitle);
  await page.locator('[data-library-section=recordings]').click();const recordings=page.locator('[data-sa06-recording-results]');await recordings.waitFor();
  await page.locator('[data-recording-create]').click();const form=page.locator('#recordingForm');await page.locator('[data-sa06-recording-form]').waitFor();await form.locator('[name=title]').fill('Не сохранять');await form.locator('[data-recording-cancel]').click();
  const lesson=(await call('teacher/lessons',north.token)).find(l=>l.individualClassId===north.item.id);assert.ok(lesson);
  const recordTitle='SA06 запись занятия',source='https://example.org/sa06-recording';
  await page.locator('[data-recording-create]').click();await form.locator('[name=lessonId]').selectOption(lesson.id);await form.locator('[name=title]').fill(recordTitle);await form.locator('[name=sourceUrl]').fill(source);await form.locator('button[type=submit]').click();await form.waitFor({state:'detached'});
  const record=(await call('teacher/recordings',north.token)).find(r=>r.title===recordTitle);assert.ok(record);
  const row=recordings.locator('[data-recording-row="'+record.id+'"]');await row.waitFor();assert.equal(await row.locator('a').count(),0);
  await row.locator('[data-recording-open]').click();await row.locator('[data-recording-source-link]').waitFor();assert.equal(await row.locator('[data-recording-source-link]').getAttribute('href'),source);
  await row.locator('[data-recording-edit]').click();await form.locator('[name=title]').fill('SA06 черновик записи');await page.locator('#refresh').click();await page.locator('#notice').waitFor({state:'hidden'});assert.equal(await form.locator('[name=title]').inputValue(),'SA06 черновик записи');assert.equal(Number(await form.getAttribute('data-revision')),record.revision);await form.locator('[name=title]').fill('SA06 обновлённая запись');await form.locator('button[type=submit]').click();await form.waitFor({state:'detached'});await row.getByText('SA06 обновлённая запись',{exact:true}).waitFor();
  assert.equal((await call('teacher/recordings',south.token)).some(r=>r.id===record.id),false);
  await page.locator('[data-recording-search]').fill('несуществующая запись');await recordings.getByText('Записей не найдено.',{exact:false}).waitFor();await page.locator('[data-recording-search]').fill('');await row.waitFor();
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:output+'/sa06-recordings-mobile.png'});await page.setViewportSize({width:1348,height:926});
  console.log('PASS SA06 real library management draft/cancel/rename and recording create/edit/source/search/tenant isolation');
 }
 async function verifyLogout(){assert.equal(await results.count(),0);assert.equal(await folders.count(),0);assert.equal(await page.locator('[data-sa06-library-management],[data-sa06-recording-results],[data-sa06-recording-form],[data-sa06-library-upload-form]').count(),0);}
 async function verifySouth(){await page.locator('#teacherNav [data-view="library"]').click();await results.waitFor();await folders.waitFor();assert.equal(await folders.getByText(renamed,{exact:false}).count(),0);assert.equal(await results.getByText(fileTitle,{exact:true}).count(),0);console.log('PASS SA06 real hosted library folder cancel/create/rename, protected file upload/download, move, reload/search/mobile and tenant isolation');}
 return {verifyNorth,verifySouth,verifyLogout};
}
