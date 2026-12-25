import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chooseSelect} from './select-browser-helpers.mjs';
import {makeIntegrationFixture,teacherRows,teacherPassword} from './react-integration-fixture.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),failures=[],nativeDialogs=[],apiCalls=[],hubCalls=[],frames=[],previewWrite=[];
const origin='http://127.0.0.1:18081',editorPath='/board-pilot/board/',cabinet='/board-pilot/cabinet/teacher.html';
const prefix='/board-pilot/api/v1/teacher/board-prototype/boards';
const editorDist=process.env.TAS_BOARD_DIST??new URL('../board-prototype/editor/dist/',import.meta.url).pathname;
const teacher=teacherRows.north, role='editor';
const uuid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
const uuidPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const title='Моя доска для идей',oldDate='2026-04-04T05:30:00Z',createdDate='2026-12-24T05:30:00Z',editedDate='2026-12-25T05:30:00Z';
const personal=(id,title,updatedAt,hasPreview)=>({id,title,updatedAt,hasPreview,individualClassId:null,groupClassId:null,lessonId:null,folderId:null,isFavorite:false});
const oldBoards=Array.from({length:8},(_,i)=>personal(uuid(3100+i),'Сохранённая доска '+(i+1),new Date(Date.parse(oldDate)-i*86400000).toISOString(),i!==1));
const linked=[
 {...personal(uuid(3191),'Не смешивать: индивидуальный класс',createdDate,true),individualClassId:teacher.classId},
 {...personal(uuid(3192),'Не смешивать: групповой класс',createdDate,true),groupClassId:fixture.dimensions.groupId},
 {...personal(uuid(3193),'Не смешивать: занятие',createdDate,true),lessonId:teacher.lessonId}
];
const rows=[...linked,...oldBoards], files=new Map(), stubAssets=new Map();
const acceptType=name=>({html:'text/html; charset=utf-8',js:'application/javascript',mjs:'application/javascript',css:'text/css',woff2:'font/woff2',txt:'text/plain',svg:'image/svg+xml',png:'image/png',webp:'image/webp',jpg:'image/jpeg',jpeg:'image/jpeg'})[name.split('.').at(-1)];
let created,scope='north';
const permit=()=>({workspace:teacher.workspaceId,board:created.id,role,token:'synthetic-board-permit',sceneKey:Buffer.alloc(32,13).toString('base64'),expiresAt:Math.floor(Date.now()/1000)+3600,keyVersion:1});
const motion=process.env.TAS_LIQUID_TEST==='1'?'no-preference':'reduce';
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
const context=await browser.newContext({viewport:{width:1440,height:940},reducedMotion:motion,locale:'ru-RU',timezoneId:'America/Los_Angeles',serviceWorkers:'block'});
const page=await context.newPage();page.setDefaultTimeout(11000);
page.on('pageerror',error=>failures.push(error.message));page.on('dialog',d=>{nativeDialogs.push(d.type());void d.dismiss();});
const hardFail=(error,route)=>{failures.push(error.message);return route.abort('blockedbyclient').catch(()=>{});};
const eventCount=(method,path)=>apiCalls.filter(row=>row.method===method&&row.path===path).length;
const card=name=>page.getByRole('button',{name:'Открыть доску: '+name,exact:true});
const cardContainer=name=>page.locator('.tbc-card').filter({has:card(name)});
const create=()=>page.getByRole('button',{name:'Создать доску',exact:true});
const gallery=()=>page.locator('[data-tas-react-shell][data-cabinet-route="boards"]');
const screenshotDir=process.env.TAS_BOARD_QA_SCREENSHOTS;
try {
  // Synthetic baseline snapshot generated in Chromium; a real stored picture,
  // not a placeholder or third-party URL. The new scene uses the actual editor
  // upload instead of this preloaded fixture.
  const baseline=Buffer.from(await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
    const c=canvas.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,320,180);
    c.strokeStyle='#1145dd';c.lineWidth=7;c.strokeRect(40,40,120,75);
    c.fillStyle='#d92b78';c.font='24px sans-serif';c.fillText('x + 2',165,100);
    return canvas.toDataURL('image/jpeg',.72).split(',')[1];
  }),'base64');
  for(const row of rows.filter(r=>r.hasPreview))files.set(row.id,baseline);

  await context.routeWebSocket('**/*',socket=>{
    if(socket.url()!=='ws://127.0.0.1:18081/board-pilot/hubs/board'){failures.push('unexpected socket');socket.close();return;}
    socket.onMessage(message=>{
      try{
        for(const text of String(message).split('\x1e').filter(Boolean)){
          const q=JSON.parse(text),send=data=>socket.send(JSON.stringify(data)+'\x1e');
          if(q.protocol==='json'){assert.equal(q.version,1);send({});continue;}
          if(q.type===6)continue;
          assert.equal(q.type,1);hubCalls.push(q.target);
          let result;
          if(q.target==='Join'){assert.deepEqual(q.arguments,[permit().token]);result={protocolVersion:1,workspace:teacher.workspaceId,board:created.id,role};}
          else if(q.target==='ReplayLegacy')result={ok:true,checkpoint:null,more:false,frames:frames.filter(row=>row.seq>q.arguments[0])};
          else if(q.target==='SubmitLegacy'){
            const [frame]=q.arguments;assert.ok(frame.ciphertext?.length&&frame.iv?.length&&frame.messageId);
            const prior=frames.find(r=>r.messageId===frame.messageId),stored=prior||{...frame,seq:frames.length+1};
            if(!prior){frames.push(stored);created.updatedAt=editedDate;}
            result={ok:true,seq:stored.seq,messageId:stored.messageId};
          }else throw Error('unexpected board method '+q.target);
          send({type:3,invocationId:q.invocationId,result});
        }
      }catch(error){failures.push(error.message);socket.close();}
    });
  });
  await context.route('**/*',async route=>{
    try {
      const req=route.request(),u=new URL(req.url()),path=u.pathname,method=req.method();
      assert.equal(u.origin,origin,'no network traffic outside isolated fixture');
      if(path===prefix||path.startsWith(prefix+'/')){
        const auth=(await req.allHeaders()).authorization, rest=path.slice(prefix.length), row=rows.find(x=>rest.startsWith('/'+x.id+'/')||rest==='/'+x.id);
        apiCalls.push({method,path,query:u.search});
        if(!auth)return route.fulfill({status:401,body:''});
        assert.equal(auth,'Bearer synthetic-qa-'+scope,'personal board request must carry active teacher credential');
        if(!rest){
          assert.equal(method,'GET');assert.equal(u.search,'?personal=true');
          return route.fulfill({json:scope==='north'?rows.slice().sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)):[],headers:{'cache-control':'no-store'}});
        }
        if(rest.endsWith('/preview')){
          if(!row||row.individualClassId||row.groupClassId||row.lessonId||scope!=='north')return route.fulfill({status:404,body:''});
          if(method==='GET'){
            const image=files.get(row.id);return image?route.fulfill({contentType:'image/jpeg',body:image,headers:{'cache-control':'no-store'}}):route.fulfill({status:404,body:''});
          }
          assert.equal(method,'PUT');assert.equal(row.id,created.id);
          const revision=Number(u.searchParams.get('revision'));
          assert.equal(revision,frames.at(-1)?.seq,'preview must only publish for acknowledged scene revision');
          assert.ok(revision>0,'must not persist fake preview of blank board');
          const body=req.postDataBuffer();
          assert.ok(body?.length>20&&body.length<=49152);
          assert.deepEqual([...body.subarray(0,2)],[0xff,0xd8]);
          assert.equal((await req.allHeaders())['content-type']?.split(';')[0],'image/jpeg');
          // A real server can finish the bounded keepalive request after Back.
          await new Promise(resolve=>setTimeout(resolve,1130));
          files.set(row.id,body);row.hasPreview=true;previewWrite.push({revision,bytes:body.length});
          return route.fulfill({status:204});
        }
        if(rest.endsWith('/permit')){
          assert.equal(method,'POST');assert.equal(row?.id,created?.id);assert.equal(scope,'north');
          return route.fulfill({json:permit()});
        }
        assert.equal(method,'PUT');assert.ok(uuidPattern.test(rest.slice(1)));assert.equal(scope,'north');
        const input=req.postDataJSON();
        assert.equal(input.title,title);assert.deepEqual(Object.keys(input).filter(k=>!['title','individualClassId','groupClassId','lessonId'].includes(k)),[]);
        for(const k of ['individualClassId','groupClassId','lessonId'])assert.equal(input[k]??null,null);
        assert.equal(created,undefined,'single click should create exactly one personal board');
        created=personal(rest.slice(1),title,createdDate,false);rows.push(created);return route.fulfill({json:created});
      }
      if(path.startsWith(editorPath)){
        assert.equal(method,'GET');
        const name=path===editorPath?'index.html':path.slice(editorPath.length);
        assert.ok(/^(?:[\w.-]+\/)*[\w.-]+$/.test(name)&&!name.split('/').includes('..'));
        let body=stubAssets.get(name)??await readFile(resolve(editorDist,name));
        if(name==='index.html')body=String(body).replace('<head>','<head><meta name="tas-board-hosted" content="'+origin+'"><meta name="tas-board-transport" content="signalr-test">');
        if(name!=='index.html')stubAssets.set(name,body);
        const contentType=acceptType(name);assert.ok(contentType,name);
        return route.fulfill({contentType,body});
      }
      assert.ok(path.startsWith('/board-pilot/cabinet/')||path.startsWith('/api/v1/')||path.startsWith('/board-pilot/api/v1/'),path);
      const response=await route.fetch({url:fixture.origin+path+u.search,maxRedirects:0});
      if(path===cabinet||path.endsWith('/student.html')){
        const headers={...response.headers()};delete headers['content-length'];
        headers['content-security-policy']=headers['content-security-policy'].replace("connect-src 'self'","connect-src 'self' ws://127.0.0.1:18081");
        return route.fulfill({response,headers,body:(await response.text()).replaceAll(fixture.origin,origin).replace('name="tas-board-transport" content="signalr"','name="tas-board-transport" content="signalr-test"')});
      }
      return route.fulfill({response});
    }catch(error){return hardFail(error,route);}
  });

  async function signIn(side){
    scope=side;
    await page.goto(origin+cabinet);
    const retry=page.getByRole('button',{name:'Повторить',exact:true});
    const email=page.getByLabel('Почта преподавателя',{exact:true});
    await retry.or(email).first().waitFor();
    if(await retry.isVisible())await retry.click();
    await email.fill(side+'@example.invalid');
    await page.getByLabel('Пароль',{exact:true}).fill(teacherPassword);
    await page.getByRole('button',{name:'Войти',exact:true}).click();
    if(side==='north'){
      await chooseSelect(page.getByRole('combobox',{name:'Выберите кабинет'}),'north');
      await page.getByRole('button',{name:'Войти',exact:true}).click();
    }
    await page.locator('[data-tas-react-shell][data-cabinet-role="teacher"]').waitFor();
  }
  async function openGallery(){
    const nav=page.locator('[data-cabinet-nav="boards"]');
    if(!await nav.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
    await nav.click();await gallery().waitFor();
  }
  async function imagePixels(name){
    const image=cardContainer(name).locator('img');
    await image.waitFor();
    return image.evaluate(async img=>{
      await img.decode();const c=document.createElement('canvas');
      c.width=img.naturalWidth;c.height=img.naturalHeight;const g=c.getContext('2d');g.drawImage(img,0,0);
      const pixels=g.getImageData(0,0,c.width,c.height).data;
      let visible=0;for(let i=0;i<pixels.length;i+=4)if(Math.min(pixels[i],pixels[i+1],pixels[i+2])<180)visible++;
      return {width:c.width,height:c.height,visible,src:img.getAttribute('src')};
    });
  }

  await signIn('north');
  assert.equal(await page.evaluate(async path=>(await fetch(path,{credentials:'omit'})).status,prefix+'/'+oldBoards[0].id+'/preview'),401);
  apiCalls.length=0;
  await openGallery();
  await card(oldBoards[0].title).waitFor();
  const disallowed=page.getByRole('button',{name:/Открыть доску: (?:Fixture Class|Fixture Group|Не смешивать:)/});
  assert.equal(await disallowed.count(),0,'neither derived class boards nor associated independent rows belong here');
  const initial=await imagePixels(oldBoards[0].title);
  assert.match(initial.src,/^blob:/);assert.equal(initial.width,320);assert.equal(initial.height,180);assert.ok(initial.visible>200);
  const oldTime=cardContainer(oldBoards[0].title).locator('time');
  assert.equal(Date.parse(await oldTime.getAttribute('datetime')),Date.parse(oldDate));
  assert.ok((await oldTime.textContent()).trim().length>4,'show user-readable last edit date');
  assert.equal(eventCount('GET',prefix),1);
  assert.equal(apiCalls.filter(x=>x.method!=='GET').length,0,'opening gallery must not mutate boards or start permits');
  assert.ok(apiCalls.filter(x=>x.path.endsWith('/preview')).length<=6);
  assert.equal(eventCount('GET',prefix+'/'+oldBoards[1].id+'/preview'),0,'empty card does not fetch a preview');
  assert.equal(await page.locator('iframe[title="Рабочая область доски"]').count(),0);
  assert.equal(hubCalls.length,0);
  const next=gallery().getByRole('button',{name:'Дальше',exact:true});
  await next.click();await card(oldBoards.at(-1).title).waitFor();
  assert.equal(await card(oldBoards[0].title).count(),0,'later page did not mount first-page cards');
  await gallery().getByRole('button',{name:'Назад',exact:true}).click();await card(oldBoards[0].title).waitFor();
  if(screenshotDir){await mkdir(screenshotDir,{recursive:true});await page.screenshot({path:resolve(screenshotDir,'boards-desktop.png')});}
  for(const width of [768,390,320]){
    await page.setViewportSize({width,height:844});
    assert.ok(await gallery().evaluate(el=>document.documentElement.scrollWidth<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1),'mobile gallery overflow at '+width);
    const bounds=await create().boundingBox();assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=width+1&&bounds.height>=40,'create target at '+width+': '+JSON.stringify(bounds));
    if(width===390&&screenshotDir)await page.screenshot({path:resolve(screenshotDir,'boards-mobile.png')});
  }
  console.log('PASS personal-only rows, real decoded snapshot, title/date, private bearer read, bounded pages, blank card and 1440/768/390/320 px');

  await create().click();
  const form=page.getByRole('dialog',{name:'Создать доску',exact:true});
  const name=form.getByRole('textbox',{name:'Название доски',exact:true});
  await form.waitFor();assert.equal(await form.getByRole('textbox').count(),1);assert.equal(await form.getByRole('combobox').count(),0);
  assert.ok(await name.evaluate(el=>el===document.activeElement));
  await name.fill('Ничего не создавать');await form.getByRole('button',{name:'Отмена',exact:true}).click();
  await form.waitFor({state:'hidden'});assert.equal(apiCalls.filter(x=>x.method==='PUT').length,0);
  assert.ok(await create().evaluate(el=>el===document.activeElement));
  await create().click();await name.fill('Черновик Escape');await page.keyboard.press('Escape');
  await form.waitFor({state:'hidden'});assert.equal(apiCalls.filter(x=>x.method==='PUT').length,0);
  await page.setViewportSize({width:1440,height:940});await create().click();
  await name.fill('  '+title+'  ');await form.getByRole('button',{name:'Создать',exact:true}).click();
  await form.waitFor({state:'hidden'});assert.ok(created);
  const modal=page.getByRole('dialog',{name:'Доска',exact:true});
  // Opening the new board automatically is preferred; a visible card is still
  // the actual product entry point and is tested identically if left selected.
  await card(title).or(modal).first().waitFor({state:'attached'});
  if(!await modal.isVisible())await card(title).click();
  const frame=await (await modal.locator('iframe').elementHandle()).contentFrame();assert.ok(frame);
  await frame.getByText('Редактирование',{exact:true}).waitFor();
  assert.equal(eventCount('PUT',prefix+'/'+created.id),1);
  assert.equal(eventCount('POST',prefix+'/'+created.id+'/permit'),1);
  assert.equal(hubCalls.filter(x=>x==='Join').length,1);
  assert.equal(previewWrite.length,0,'empty board opening must not fabricate a preview');
  await frame.getByRole('button',{name:'Синее перо',exact:true}).click();
  const canvas=await frame.locator('.excalidraw canvas.interactive').first().boundingBox();
  assert.ok(canvas&&canvas.width>300);
  const x=canvas.x+canvas.width*.47,y=canvas.y+canvas.height*.47;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+105,y+45,{steps:10});await page.mouse.up();
  await frame.waitForFunction(()=>window.__BOARD_EDITOR.getSceneElements().some(e=>e.type==='freedraw'&&e.strokeColor==='#2563eb'));
  await frame.waitForFunction(()=>document.querySelector('#status').dataset.sync==='ready');
  await modal.getByRole('button',{name:'Назад к доскам',exact:true}).click();await modal.waitFor({state:'detached'});
  const newest=await imagePixels(title);
  assert.ok(previewWrite.length>0,'close must retain the actual durable JPEG upload');
  assert.ok(newest.visible>15&&newest.width<=320&&newest.height<=180);
  const time=cardContainer(title).locator('time');assert.equal(Date.parse(await time.getAttribute('datetime')),Date.parse(editedDate));
  assert.ok(eventCount('GET',prefix+'/'+created.id+'/preview')>=1);
  assert.equal(eventCount('PUT',prefix+'/'+created.id),1,'return/picture read must not resubmit new board');
  assert.equal(await disallowed.count(),0);
  console.log('PASS title-only direct create, real independent permit/Join, actual saved ink JPEG publication, new date and tile on immediate Return with slow preview');

  // Changing account must never show the previously authenticated teacher’s
  // catalogue or its thumbnail URLs.
  const logout=page.getByRole('button',{name:'Выйти',exact:true});
  if(await logout.isVisible())await logout.click();
  else{
    await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
    await logout.click();
  }
  await page.getByLabel('Почта преподавателя',{exact:true}).waitFor();
  await signIn('south');await openGallery();await create().waitFor();
  await gallery().getByText('Здесь будут доски, которые вы создадите для себя.',{exact:true}).waitFor();
  assert.equal(await card(title).count(),0);assert.equal(await gallery().locator('img').count(),0);
  assert.equal(await page.evaluate(()=>[...Object.values(localStorage),...Object.values(sessionStorage)].some(x=>String(x).includes('synthetic-qa-'))),false);
  assert.deepEqual(nativeDialogs,[]);assert.deepEqual(failures,[]);assert.deepEqual(fixture.failures,[]);
  console.log('PASS empty second workspace, no leaked preview or native dialogs; synthetic HTTP/SignalR with production bundles');
}catch(error){
  console.error('Personal board diagnostics',JSON.stringify({failures,fixture:fixture.failures,nativeDialogs,apiCalls,hubCalls,previewWrite,url:page.url(),body:(await page.locator('body').innerText()).slice(0,900)}));
  throw error;
}finally{await context.close();await browser.close();await fixture.close();}
