import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,teacherPassword,teacherRows} from './react-integration-fixture.mjs';
import {jpeg} from '../board-prototype/file-fixtures.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture({react:false});
const origin=fixture.origin;
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
const errors=[],nativeDialogs=[],requests=[],writes=[];
const north=teacherRows.north,recordings=[];
let releaseRecording,startedRecording;
const recordHeld=new Promise(resolve=>{releaseRecording=resolve;});
const recordStarted=new Promise(resolve=>{startedRecording=resolve;});
let recordingWrites=0;
let holdCatalogue=false,releaseCatalogue,startedCatalogue;
const catalogueStarted=new Promise(resolve=>{startedCatalogue=resolve;});
const catalogueHeld=new Promise(resolve=>{releaseCatalogue=resolve;});
const id=n=>`11111111-1111-4111-8111-11111111111${n}`;
const base={individualClassId:null,groupClassId:null,lessonId:null,updatedAt:'2026-12-24T11:00:00Z',hasPreview:false};
const rows=[
  {...base,id:id(1),title:'Готовая доска',hasPreview:true},
  {...base,id:id(2),title:'Доска класса',individualClassId:id(7),hasPreview:true},
  {...base,id:id(3),title:'Доска занятия',lessonId:id(8),hasPreview:true},
];
try {
  const ctx=await browser.newContext({viewport:{width:1440,height:850}});
  await ctx.addInitScript(relay=>{if(window===window.top)window.__TAS_ISOLATED_BOARD_RELAY=relay;},origin);
  await ctx.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.origin!==origin)return ['data:','blob:'].includes(url.protocol)?r.continue():r.abort();
    if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:`<div id="status">Сохранено</div><script>
      window.addEventListener('message',e=>{
        if(e.origin===location.origin&&e.data?.type==='tas:open-lesson-board')
          document.querySelector('#status').dataset.boardTarget=e.data.session.boardId;
      });
    </script>`});
    if(url.pathname==='/api/v1/teacher/recordings'){
      assert.equal(req.headers().authorization,'Bearer synthetic-qa-north');
      if(req.method()==='GET')return r.fulfill({json:recordings});
      assert.equal(req.method(),'POST');
      const body=req.postDataJSON();
      assert.equal(body.lessonId,north.lessonId);
      assert.equal(body.title,'Синтетическая запись');
      recordingWrites++;startedRecording();
      await recordHeld;
      const saved={...body,id:id(4),individualClassId:north.classId,groupClassId:null,
        lessonTitle:'Fixture Earlier Lesson',lessonAt:fixture.today+'T12:00:00+03:00',revision:1};
      recordings.push(saved);
      return r.fulfill({json:saved});
    }
    if(!/^\/api\/v1\/teacher\/board-prototype\/boards(?:\/|$)/.test(url.pathname))return r.continue();
    assert.equal(req.headers().authorization,'Bearer synthetic-qa-north');
    requests.push({method:req.method(),path:url.pathname});
    if(req.method()==='GET'&&url.pathname.endsWith('/boards')){
      assert.equal(url.searchParams.get('personal'),'true');
      if(holdCatalogue){holdCatalogue=false;startedCatalogue();await catalogueHeld;}
      // Deliberately include mismatched records to verify the view's defensive filter.
      return r.fulfill({json:rows});
    }
    if(req.method()==='GET'&&url.pathname.endsWith('/preview')){
      const row=rows.find(x=>url.pathname.endsWith('/'+x.id+'/preview'));
      assert.ok(row&&!row.individualClassId&&!row.groupClassId&&!row.lessonId);
      return r.fulfill({contentType:'image/jpeg',body:jpeg});
    }
    if(req.method()==='PUT'){
      const input=req.postDataJSON();
      const boardId=url.pathname.split('/').at(-1);
      const old=rows.find(x=>x.id===boardId),saved={...base,id:boardId,title:input.title,updatedAt:'2026-12-25T10:00:00Z'};
      assert.deepEqual(input,{title:'Новая личная доска',individualClassId:null,groupClassId:null,lessonId:null});
      if(!old)rows.push(saved);
      writes.push({input,boardId});
      // First reply lost: attempt already persisted. Retry must use the exact same ID.
      if(writes.length===1)return r.abort('failed');
      return r.fulfill({json:saved});
    }
    throw Error('Unexpected board request '+req.method()+' '+url.pathname);
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>{nativeDialogs.push(d.type());void d.dismiss();});
  await page.goto(fixture.url+'teacher.html');
  await page.locator('#loginForm [name=email]').fill('north@example.invalid');
  await page.locator('#loginForm [name=password]').fill(teacherPassword);
  await page.locator('#loginForm button[type=submit]').click();
  await page.locator('#app:not([hidden])').waitFor();
  await page.locator('#teacherNav [data-view=boards]').click();
  const catalog=page.getByRole('region',{name:'Личные доски'});
  await catalog.waitFor();
  const existing=catalog.getByRole('button',{name:'Открыть доску: Готовая доска',exact:true});
  await existing.locator('img:not([hidden])').waitFor();
  await page.waitForFunction(()=>document.querySelector('[data-personal-board-preview]')?.naturalWidth===2);
  assert.equal(await existing.locator('time').getAttribute('datetime'),'2026-12-24T11:00:00.000Z');
  assert.equal(await catalog.locator('[data-open-independent-board]').count(),1);
  assert.equal(requests.filter(r=>r.path.endsWith('/preview')).length,1,'only visible personal preview');
  assert.equal(requests.filter(r=>r.method!=='GET').length,0,'read catalogue without writes');
  const create=catalog.getByRole('button',{name:'Создать доску',exact:true});
  await create.click();
  const form=page.getByRole('dialog',{name:'Создать доску',exact:true});
  assert.equal(await form.locator('input').count(),1);
  await form.getByLabel('Название доски',{exact:true}).fill('Не сохранять');
  await page.keyboard.press('Escape');
  await form.waitFor({state:'hidden'});
  assert.equal(writes.length,0);
  await create.click();
  assert.equal(await form.getByLabel('Название доски',{exact:true}).inputValue(),'');
  await form.getByLabel('Название доски',{exact:true}).fill('Новая личная доска');
  await form.getByRole('button',{name:'Создать',exact:true}).click();
  await form.getByRole('alert').waitFor();
  await form.getByRole('button',{name:'Создать',exact:true}).click();
  await form.waitFor({state:'hidden'});
  const boardId=writes[0].boardId;
  assert.equal(writes[1].boardId,boardId);
  assert.equal(writes.length,2);
  await page.frameLocator('dialog[open] iframe').locator('#status[data-board-target="'+boardId+'"]').waitFor();
  // Hold the close-triggered catalogue read until the original focused node is captured.
  holdCatalogue=true;
  await page.getByRole('button',{name:'Назад к доскам',exact:true}).click();
  await page.locator('dialog[open] iframe').waitFor({state:'hidden'});
  await page.waitForFunction(boardId=>document.activeElement?.getAttribute('data-open-independent-board')===boardId,boardId);
  const created=catalog.getByRole('button',{name:'Открыть доску: Новая личная доска',exact:true});
  assert.equal(await created.locator('time').getAttribute('datetime'),'2026-12-25T10:00:00.000Z');
  const original=await created.elementHandle();
  assert.ok(original);
  await page.waitForFunction(({boardId,original})=>original.isConnected&&document.activeElement===original&&original.getAttribute('data-open-independent-board')===boardId,{boardId,original});
  let catalogueDeadline;
  try{await Promise.race([catalogueStarted,new Promise((_,reject)=>{catalogueDeadline=setTimeout(()=>reject(Error('Close-triggered catalogue refresh did not start')),7500);})]);}finally{clearTimeout(catalogueDeadline);}
  releaseCatalogue();
  // Refresh replaces the old DOM node. Check identity and final data on the
  // *current* active element in one browser evaluation, not a stale locator.
  await page.waitForFunction(({boardId,original})=>{
    const active=document.activeElement;
    return !original.isConnected&&active!==original&&active?.getAttribute('data-open-independent-board')===boardId&&
      active?.getAttribute('aria-label')==='Открыть доску: Новая личная доска'&&
      active.querySelector('time')?.getAttribute('datetime')==='2026-12-25T10:00:00.000Z'&&active.querySelector('img')===null;
  },{boardId,original});
  await original.dispose();
  assert.equal(await created.locator('img').count(),0,'no fabricated preview for new board');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  // Confirmed contextual recording writes may return to their source lesson;
  // navigation while the POST is genuinely still pending remains blocked.
  await page.setViewportSize({width:1440,height:850});
  await page.locator('#teacherNav [data-view=overview]').click();
  await page.locator('[data-open-class="'+north.classId+'"]').click();
  await page.locator('.class-detail-tabs [data-class-detail-tab=schedule]').click();
  await page.locator('[data-open-class-lesson="'+north.lessonId+'"]').click();
  const lesson=page.locator('.class-lesson-detail');
  await lesson.locator('[data-lesson-recording-new]').click();
  const recording=page.locator('#recordingForm');
  await recording.locator('[name=title]').fill('Синтетическая запись');
  await recording.locator('[name=sourceUrl]').fill('https://example.org/recording');
  await recording.locator('button[type=submit]').click();
  await recordStarted;
  await page.locator('#teacherNav [data-view=boards]').click();
  assert.equal(await recording.isVisible(),true);
  assert.equal(await recording.locator('button[type=submit]').isDisabled(),true);
  releaseRecording();
  await lesson.locator('[data-recording-row="'+id(4)+'"]').waitFor();
  assert.equal(await recording.count(),0);
  assert.equal(recordingWrites,1);
  assert.deepEqual(errors,[]);
  assert.deepEqual(nativeDialogs,[]);
  assert.deepEqual(fixture.failures,[]);
  console.log('PASS native personal board gallery and acknowledged recording return: protected preview, exclusion, title-only/no-dialog cancel, exact retry, editor target, focus, dates, mobile and mutation guard');
} finally {releaseCatalogue();releaseRecording();await browser.close();await fixture.close();}
