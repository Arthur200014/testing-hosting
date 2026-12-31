import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,teacherPassword} from './react-integration-fixture.mjs';

// A real manifest-pinned cabinet in Chromium. The isolated route fixture below
// deliberately exercises browser state and request contracts, not server RBAC.
// Real persistence, schema rejection and tenant permissions require the .NET tests.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture();
const stamp='2026-12-24T00:00:00Z';
const documents=new Map(), studioRequests=[], mutating=[], failures=[], unexpected=[], pageErrors=[], nativeDialogs=[];
const studioPrefix='teacher/studio/lessons';
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const clone=value=>structuredClone(value);
const title='QA Студия: уравнения и графики';
const detail=(id,row)=>({id,title:row.document.title,draftRevision:row.revision,latestVersion:row.versions.size||null,updatedAt:stamp,document:clone(row.document)});
const summary=(id,row)=>{const {document,...rest}=detail(id,row);return rest;};
const pathOf=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
let browser;
async function dispatch(route){
 const q=route.request(), url=new URL(q.url()), path=pathOf(url), method=q.method();
 if(url.origin!==f.origin){
  if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname))unexpected.push(url.hostname);
  return route.abort('blockedbyclient');
 }
 if(!path.startsWith(studioPrefix))return route.continue();
 const api=(status,json)=>route.fulfill({status,json,headers:{'cache-control':'no-store'}});
 try{
  const side=q.headers().authorization==='Bearer synthetic-qa-north'?'north':q.headers().authorization==='Bearer synthetic-qa-south'?'south':null;
  studioRequests.push({path,method,side});
  if(!side)return api(403,{code:'forbidden'});
  if(path===studioPrefix&&method==='GET')return api(200,[...documents].filter(([,doc])=>doc.side===side).map(([id,doc])=>summary(id,doc)));
  assert.ok(path.startsWith(studioPrefix+'/'),'studio endpoint must be scoped');
  const [id,resource,version,...extra]=path.slice(studioPrefix.length+1).split('/');
  assert.match(id,guid,'generated lesson id');assert.deepEqual(extra,[]);
  const row=documents.get(id);
  if(row&&row.side!==side)return api(404,{code:'not_found'});
  if(method==='GET'&&!resource)return row?api(200,detail(id,row)):api(404,{code:'not_found'});
  if(method==='GET'&&resource==='versions'){
   const v=row?.versions.get(Number(version));return v?api(200,clone(v)):api(404,{code:'not_found'});
  }
  if(method==='PUT'&&resource==='draft'&&!version){
   const body=q.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['document','expectedRevision']);
   assert.equal(typeof body.expectedRevision,'number');assert.equal(body.document.schemaVersion,1);
   assert.ok(body.document.title.trim());assert.ok(Array.isArray(body.document.pages));
   if(body.expectedRevision!==(row?.revision??0)){
    mutating.push({method,resource,id,rejected:true,expectedRevision:body.expectedRevision});
    return api(409,{code:'revision_conflict',currentRevision:row?.revision??0});
   }
   const next={side,document:clone(body.document),revision:(row?.revision??0)+1,versions:row?.versions??new Map()};
   documents.set(id,next);mutating.push({method,resource,id,expectedRevision:body.expectedRevision});
   return api(row?200:201,detail(id,next));
  }
  if(method==='POST'&&resource==='publish'&&!version){
   assert.ok(row,'publish follows saved draft');const body=q.postDataJSON();
   assert.deepEqual(Object.keys(body),['expectedRevision']);
   if(body.expectedRevision!==row.revision)return api(409,{code:'revision_conflict',currentRevision:row.revision});
   // Fixture, not product storage: keep an independent clone for the pinned version.
   const v={id,version:row.versions.size+1,sourceDraftRevision:row.revision,publishedAt:stamp,document:clone(row.document)};
   row.versions.set(v.version,v);mutating.push({method,resource,id,expectedRevision:body.expectedRevision});return api(200,clone(v));
  }
  assert.fail('Unexpected Studio request '+method+' '+path);
 }catch(error){failures.push(String(error));return api(500,{code:'test_contract_error'});}
}
async function context(side,viewport={width:1440,height:900}){
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport,reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.route('**/*',dispatch);
 if(side)await ctx.addCookies([{name:side==='student'?'qa_student':'qa_teacher',value:side==='student'?'1':side,url:f.origin,httpOnly:true}]);
 return ctx;
}
async function openCabinet(ctx,role='teacher'){
 const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',error=>pageErrors.push(String(error)));p.on('dialog',dialog=>{nativeDialogs.push(dialog.type());void dialog.dismiss();});
 await p.goto(f.url+role+'.html');
 const retry=p.getByRole('button',{name:'Повторить',exact:true});
 const ready=p.locator('[data-tas-react-shell][data-cabinet-role="'+role+'"]');
 await ready.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await ready.waitFor();return p;
}
const button=(root, name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const field=(root, name)=>root.getByRole('textbox',{name,exact:typeof name==='string'});
const nav=p=>p.locator('[data-cabinet-nav="studio"]');
const studio=p=>p.locator('[data-tas-studio]');
const noWrites=(count,message)=>assert.equal(mutating.length,count,message);
async function openStudio(p){await nav(p).click();await studio(p).waitFor();return studio(p);}
const waitResponse=(p,method,resource)=>p.waitForResponse(r=>{
 const url=new URL(r.url());return url.origin===f.origin&&r.request().method()===method&&pathOf(url).startsWith(studioPrefix+'/')&&pathOf(url).endsWith('/'+resource);
});
async function mutate(p,root,method,resource,label){
 const [response]=await Promise.all([waitResponse(p,method,resource),button(root,label).click()]);return response;
}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const north=await context('north'), p=await openCabinet(north);
 let root=await openStudio(p);
 assert.equal(new URL(p.url()).searchParams.get('tas-view'),'studio');
 await root.getByText('Другие способы',{exact:true}).click();await button(root,'Урок с параметром').click();
 const name=field(root,'Название урока');await name.fill('Незавершённый локальный урок');
 const reloadAllowed=()=>p.evaluate(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true})));
 assert.equal(await reloadAllowed(),true,'dirty Studio draft must not trigger a system prompt');
 await button(root,'К списку уроков').click();
 await root.getByRole('heading',{name:'Ваши уроки',exact:true}).waitFor();
 noWrites(0,'leaving a local draft does not publish or save it');
 await root.getByText('Другие способы',{exact:true}).click();await button(root,'Урок с параметром').click();await name.fill(title);
 const theory=field(root,'Текст объяснения');const originalExplanation=await theory.inputValue();
 await theory.fill('<em>QA текст без исполнения</em>');
 await button(root,'Предпросмотр').click();
 await root.getByRole('alert').getByText(/без HTML/).waitFor();
 assert.equal(await p.getByRole('dialog',{name:'Предпросмотр урока',exact:true}).count(),0);
 noWrites(0,'invalid section must not save or preview');
 await theory.fill(originalExplanation);
 // Page deletion has a TAS action, not a blocking browser prompt.
 await button(root,'Добавить страницу').click();
 await button(root,'Удалить страницу 2').click();
 const removePage=p.getByRole('dialog',{name:'Удалить страницу?',exact:true});
 await button(removePage,'Отмена').click();
 await button(root,'Удалить страницу 2').click();
 await button(removePage,'Удалить страницу').click();
 assert.equal(await button(root,'Удалить страницу 2').count(),0);
 noWrites(0,'page editing remains local');
 // Add and remove an extra theory block without replacing IDs of the three starter blocks.
 await button(root,'Добавить блок').click();
 await root.getByRole('heading',{name:'4. Теория',exact:true}).waitFor();
 await button(root,'Удалить блок 4').click();
 assert.equal(await root.getByRole('heading',{name:'4. Теория',exact:true}).count(),0);
 assert.equal(await name.inputValue(),title);
 await button(root,'Предпросмотр').click();
 // This must be the same renderer used to reopen a published version, not a second fake preview.
 const preview=p.getByRole('dialog',{name:'Предпросмотр урока',exact:true});
 await preview.getByRole('heading',{name:title,exact:true}).waitFor();
 const slider=preview.getByRole('slider');await slider.waitFor();
 const value=await slider.inputValue(),level=preview.locator('[data-studio-level]');
 const position=await level.getAttribute('y1');
 await slider.press('ArrowRight');assert.notEqual(await slider.inputValue(),value,'parameter slider must change');
 assert.notEqual(await level.getAttribute('y1'),position,'actual SVG line moves with the slider');
 const answer=field(preview,/Сколько решений уравнения/);
 await answer.fill('2');await button(preview,'Проверить ответ').click();await preview.getByText('Ответ не совпал. Попробуйте ещё раз.',{exact:true}).waitFor();
 await answer.fill('1');await button(preview,'Проверить ответ').click();await preview.getByText('Верно. Это проверка в предпросмотре.',{exact:true}).waitFor();
 noWrites(0,'preview and graph interaction must not save or publish');
 await button(preview,'Закрыть').click();
 const first=await mutate(p,root,'PUT','draft','Сохранить черновик');
 assert.ok(first.ok());const created=await first.json();const id=created.id;
 assert.equal(created.draftRevision,1);assert.equal(created.document.title,title);
 assert.equal(created.document.pages.length,1);
 assert.deepEqual(new Set(created.document.pages[0].blocks.map(x=>x.type)),new Set(['theory','graph','numeric-question']));
 assert.equal(created.document.pages[0].blocks.find(x=>x.type==='graph').config.parameter.initial,2,'preview slider is local only');
 assert.equal(documents.size,1);
 await root.getByText('Черновик сохранён.',{exact:true}).waitFor();
 noWrites(1,'first save once');
 assert.equal(await reloadAllowed(),true,'Studio never installs a browser reload warning');
 // Reload the actual same canonical URL and reopen via list, not a test-only API.
 await p.reload();root=studio(p);await root.waitFor();
 if(!await field(root,'Название урока').isVisible())await button(root,new RegExp(title)).click();
 assert.equal(await field(root,'Название урока').inputValue(),title);
 const secondTab=await openCabinet(north);const staleRoot=await openStudio(secondTab);
 await button(staleRoot,new RegExp(title)).click();
 await field(staleRoot,'Название урока').fill('QA попытка устаревшей вкладки');
 const publish=async()=>{
  await button(root,'Опубликовать').click();
  const confirm=p.getByRole('dialog',{name:'Публикация урока',exact:true});
  await confirm.waitFor();
  return mutate(p,confirm,'POST','publish','Опубликовать версию');
 };
 const published=await publish();assert.ok(published.ok());
 const v1=await published.json();assert.equal(v1.version,1);assert.equal(v1.sourceDraftRevision,1);
 await root.getByText('Опубликована версия 1.',{exact:true}).waitFor();
 assert.equal(v1.document.title,title);noWrites(2,'first publish once');
 const updated=title+' — редакция 2';
 await field(root,'Название урока').fill(updated);
 const save2=await mutate(p,root,'PUT','draft','Сохранить черновик');assert.ok(save2.ok());
 assert.equal((await save2.json()).draftRevision,2);
 await root.getByText('Черновик сохранён.',{exact:true}).waitFor();
 const rejected=await mutate(secondTab,staleRoot,'PUT','draft','Сохранить черновик');
 assert.equal(rejected.status(),409);assert.equal((await rejected.json()).currentRevision,2);
 await staleRoot.getByRole('alert').waitFor();
 await button(staleRoot,'Загрузить с сервера').waitFor();
 assert.equal(await field(staleRoot,'Название урока').inputValue(),'QA попытка устаревшей вкладки','409 keeps unsaved local edits');
 assert.equal(documents.get(id).document.title,updated,'stale tab cannot overwrite');
 await button(staleRoot,'Загрузить с сервера').click();await staleRoot.getByText('Загружен сохранённый черновик.',{exact:true}).waitFor();
 assert.equal(await field(staleRoot,'Название урока').inputValue(),updated);noWrites(4,'loading the confirmed revision does not save again');
 const next=await publish();assert.ok(next.ok());
 assert.equal((await next.json()).version,2);
 await root.getByText('Опубликована версия 2.',{exact:true}).waitFor();
 const versions=button(root,'Версии');if(await versions.isVisible())await versions.click();
 const openV1=button(root,/^Версия\s+1\b/i);
 const [oldResponse]=await Promise.all([
  p.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/'+id+'/versions/1')),openV1.click()
 ]);
 assert.ok(oldResponse.ok());assert.deepEqual(await oldResponse.json(),v1,'published version content unchanged');
 const older=p.getByRole('dialog',{name:'Опубликованная версия 1',exact:true});
 await older.getByRole('heading',{name:title,exact:true}).waitFor();
 await older.getByRole('slider').waitFor();
 noWrites(5,'viewing a published version must not write or publish');
 assert.deepEqual(mutating.map(x=>[x.resource,x.expectedRevision,x.rejected===true]),[
  ['draft',0,false],['publish',1,false],['draft',1,false],['draft',1,true],['publish',2,false]
 ]);

 const mobile=await context('north',{width:390,height:844}), mp=await openCabinet(mobile);
 if(!await nav(mp).isVisible())await button(mp,'Открыть меню').click();
 const mr=await openStudio(mp);await button(mr,new RegExp(updated)).click();
 await field(mr,'Название урока').waitFor();
 assert.equal(await field(mr,'Название урока').inputValue(),updated);
 const measurements=await mr.evaluate(e=>({viewport:document.documentElement.clientWidth,body:document.body.scrollWidth,studio:e.scrollWidth}));
 assert(measurements.body<=measurements.viewport+1,JSON.stringify(measurements));
 await button(mr,'Предпросмотр').click();await mp.getByRole('dialog',{name:'Предпросмотр урока',exact:true}).getByRole('heading',{name:updated,exact:true}).waitFor();
 noWrites(5,'mobile preview must not save');
 await mobile.close();

 // Reauthenticate the same browser tab as another teacher, not just another context.
 await button(older,'Закрыть').click();await secondTab.close();
 await button(p,'Выйти').click();
 await p.getByLabel('Почта преподавателя',{exact:true}).fill('south@example.invalid');
 await p.getByLabel('Пароль',{exact:true}).fill(teacherPassword);
 await button(p,'Войти').click();
 const sr=await openStudio(p);await sr.getByRole('heading',{name:'Ваши уроки',exact:true}).waitFor();
 assert.equal(await button(sr,new RegExp(title)).count(),0,'teacher list must not retain previous tenant rows');
 assert.equal(studioRequests.at(-1)?.side,'south','new admission gets a fresh scoped list');
 const beforePupil=studioRequests.length,pupil=await context('student'), pp=await openCabinet(pupil,'student');
 assert.equal(await pp.getByRole('button',{name:'Студия',exact:true}).count(),0,'teacher-only Studio should not appear in student rail');
 assert.equal(await studio(pp).count(),0,'no owner preview/student data mix');
 assert.equal(studioRequests.length,beforePupil,'student entry does not fetch teacher payload/rubric');
 await pupil.close();await north.close();
 assert.deepEqual(failures,[]);assert.deepEqual(f.failures,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(pageErrors,[]);assert.deepEqual(nativeDialogs,[]);
 assert.deepEqual(f.requests.filter(r=>!['GET','HEAD'].includes(r.method)&&!r.path.includes('sessions')),[],'no legacy/gradebook mutations');
 console.log('PASS Studio canonical React workflow: dry preview, draft and full reload, V1→V2 old snapshot, 409 local draft preserved, mobile, workspace UI and student boundaries. HTTP fixture, not server RBAC.');
}finally{await browser?.close();await f.close();}
