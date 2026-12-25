import {chooseSelect,selectValue} from "./select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir,readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve,sep } from 'node:path';
import { makeIntegrationFixture,teacherRows,teacherPassword } from './react-integration-fixture.mjs';

const require=createRequire(import.meta.url), {chromium}=require(process.env.TAS_PLAYWRIGHT);
const host='http://127.0.0.1:18081', foreign='http://127.0.0.1:18082', boardPath='/board-pilot/board/';
const cabinetPath='/board-pilot/cabinet/teacher.html', release=process.env.TAS_BOARD_DIST?pathToFileURL(resolve(process.env.TAS_BOARD_DIST)+sep):new URL('../board-prototype/editor/dist/',import.meta.url);
const modeMeta='<meta name="tas-board-hosted" content="'+host+'"><meta name="tas-board-transport" content="signalr-test">';
const fixture=await makeIntegrationFixture(), failures=[], allowedFonts=new Set(), boardRequests=[], hubCalls=[], assigned=[];
const workspace=teacherRows.north.workspaceId, classId=teacherRows.north.classId;
const permit={workspace,board:classId,role:'editor',token:'synthetic-board-permit',sceneKey:Buffer.alloc(32,13).toString('base64'),expiresAt:Math.floor(Date.now()/1000)+3600,keyVersion:1};
const hash=b=>createHash('sha256').update(b).digest('hex');
const entries=['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite'];
const pairs=['clear','editorial','fine','tall','notebook','soft','contrast','ice','marine','garden','classic','luxe'];
const faceNames=['Manrope','Lora','Cormorant','Oswald','Caveat','Jost','Playfair','Montserrat','Oswald','Raleway','Lora','Playfair'];
const extraFrame='/qa-board-peer.html';
const waitOpts={timeout:12000};
const validTheme=(themeId,fontPairId='clear',finish='glass')=>({type:'tas:board-chrome-appearance',version:1,themeId,fontPairId,finish});
function boardFilesMime(path){
 return {html:'text/html; charset=utf-8',js:'application/javascript',css:'text/css',woff2:'font/woff2',txt:'text/plain',svg:'image/svg+xml',png:'image/png'}[path.split('.').at(-1)];
}
const launch=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
try {
 const context=await launch.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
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
     if(q.target==='Join'){assert.deepEqual(q.arguments,[permit.token]);result={protocolVersion:1,workspace,board:classId,role:permit.role};}
     else if(q.target==='ReplayLegacy'){result={ok:true,checkpoint:null,more:false,frames:assigned.filter(r=>r.seq>q.arguments[0])};}
     else if(q.target==='SubmitLegacy'){
      const [row]=q.arguments;assert.ok(row.ciphertext?.length&&row.iv?.length&&row.messageId);
      const old=assigned.find(item=>item.messageId===row.messageId);
      const saved=old||{...row,seq:assigned.length+1};if(!old)assigned.push(saved);
      result={ok:true,seq:saved.seq,messageId:saved.messageId};
     }
     else throw Error('unexpected hub action '+q.target);
     send({type:3,invocationId:q.invocationId,result});
    }
   }catch(error){failures.push(error.message);socket.close();}
  });
 });
 await context.route('**/*',async route=>{
  try{
   const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if([host,foreign].includes(u.origin)&&p===extraFrame)return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic message peer</title>'});
   if(u.origin!==host){failures.push('unexpected request origin '+u.origin);return route.abort('blockedbyclient');}
   if(p===boardPath.slice(0,-1)){failures.push('editor path not canonical');return route.abort();}
   if(p.startsWith(boardPath)){
    const name=p===boardPath?'index.html':p.slice(boardPath.length);
    assert.ok(/^(?:[\w.-]+\/)*[\w.-]+$/.test(name)&&!name.split('/').includes('..'));
    const contentType=boardFilesMime(name);assert.ok(contentType,name);
    let body=await readFile(new URL(name,release));
    if(name==='index.html'){assert.match(body.toString(),/<head>/);body=body.toString().replace('<head>','<head>'+modeMeta);}
    if(name.endsWith('.woff2'))allowedFonts.add(name);
    return route.fulfill({contentType,body});
   }
   if(p.endsWith('/permit')){
    assert.equal(p,'/board-pilot/api/v1/teacher/board-prototype/classes/individual/'+classId+'/permit');
    assert.equal(req.method(),'POST');assert.equal((await req.allHeaders()).authorization,'Bearer synthetic-qa-north');
    boardRequests.push(p);return route.fulfill({json:permit});
   }
   assert.ok(p.startsWith('/board-pilot/cabinet/')||p.startsWith('/api/v1/')||p.startsWith('/board-pilot/api/v1/'),p);
   const response=await route.fetch({url:fixture.origin+p+u.search,maxRedirects:0});
   if(p===cabinetPath){
    const headers={...response.headers()};delete headers['content-length'];
    headers['content-security-policy']=headers['content-security-policy'].replace("connect-src 'self'","connect-src 'self' ws://127.0.0.1:18081").replace("frame-ancestors 'none'","frame-src 'self' "+foreign+"; frame-ancestors 'none'");
    return route.fulfill({response,headers,body:(await response.text()).replaceAll(fixture.origin,host).replace('name="tas-board-transport" content="signalr"','name="tas-board-transport" content="signalr-test"')});
   }
   return route.fulfill({response});
  }catch(error){failures.push(error.message);return route.abort('blockedbyclient').catch(()=>{});}
 });
 const page=await context.newPage();page.setDefaultTimeout(12000);
 page.on('pageerror',error=>failures.push(error.message));
 try {
  await page.goto(host+cabinetPath);
  await page.getByRole('button',{name:'Повторить',exact:true}).click();
  await page.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.invalid');
  await page.getByLabel('Пароль',{exact:true}).fill(teacherPassword);
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  await chooseSelect(page.getByRole('combobox',{name:'Выберите кабинет'}), 'north');
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  await page.locator('[data-tas-react-shell][data-cabinet-role="teacher"]').waitFor();
  await page.getByRole('button',{name:'Оформление',exact:true}).click();
  const settings=page.getByRole('dialog',{name:'Оформление'});
  await chooseSelect(settings.getByRole('combobox',{name:'Цветовая тема'}), 'rose');
  await chooseSelect(settings.getByRole('combobox',{name:'Шрифты'}), 'tall');
  await chooseSelect(settings.getByRole('combobox',{name:'Отделка'}), 'marble');
  await settings.getByRole('button',{name:'Готово'}).click();
  await page.locator('[data-cabinet-nav="overview"]').click();
  await page.getByRole('button',{name:'Открыть: '+teacherRows.north.className,exact:true}).click();
  const boardHistory=await page.evaluate(()=>history.state?.tasTeacherNav);assert.ok(boardHistory&&boardHistory.v===1);
  const openButton=page.locator('.tas-class-detail').getByRole('button',{name:'Доска ↗',exact:true});
  await openButton.click();
  const modal=page.getByRole('dialog',{name:'Доска класса'}), iframe=modal.locator('iframe'), back=modal.getByRole('button',{name:'Назад к классу'});
  await modal.waitFor();assert.deepEqual(await page.evaluate(()=>history.state?.tasTeacherNav),boardHistory);assert.ok(new URL(page.url()).hash.startsWith('#class-board='));assert.ok(await back.evaluate(n=>n===document.activeElement));
  assert.equal(await iframe.count(),1);assert.equal(await iframe.getAttribute('src'),boardPath);
  const editor=await (await iframe.elementHandle()).contentFrame();assert.ok(editor);
  await editor.getByText('Редактирование',{exact:true}).waitFor();await editor.locator('html[data-tas-board-chrome=rose]').waitFor();
  assert.ok(await editor.locator('.tas-board-top-left').evaluate(n=>getComputedStyle(n).fontFamily.includes('Nunito')));
  console.log('PASS actual cabinet board link and hosted Excalidraw, inherited Rose/Nunito on first open, complete permit/Join/replay, focus');
  const model=()=>editor.evaluate(()=>{
   const api=window.__BOARD_EDITOR,app=api.getAppState(),canvas=document.querySelector('.excalidraw canvas');
   return {viewBackgroundColor:app.viewBackgroundColor,theme:app.theme,canvasBg:getComputedStyle(canvas).backgroundColor,canvasDisplay:getComputedStyle(canvas).display,nativeFont:getComputedStyle(document.querySelector('.excalidraw')).fontFamily,elements:api.getSceneElementsIncludingDeleted().map(e=>[e.id,e.type,e.strokeColor,e.width,e.height,e.points,e.version,e.versionNonce,e.isDeleted])};
  });
  const canvas=await editor.locator('.excalidraw canvas.interactive').first().boundingBox()??await editor.locator('.excalidraw canvas').first().boundingBox();
  assert.ok(canvas&&canvas.width>300);
  await editor.getByRole('button',{name:'Синее перо',exact:true}).click();
  await page.mouse.move(canvas.x+canvas.width*.49,canvas.y+canvas.height*.49);
  await page.mouse.down();await page.mouse.move(canvas.x+canvas.width*.56,canvas.y+canvas.height*.55,{steps:10});await page.mouse.up();
  await editor.waitForFunction(()=>window.__BOARD_EDITOR.getSceneElements().some(e=>e.type==='freedraw'&&e.strokeColor==='#2563eb'));
  await editor.waitForFunction(()=>document.querySelector('#status').dataset.sync==='ready',undefined,{timeout:8500});
  assert.equal(assigned.length,1);const scene=await model();assert.equal(scene.elements.length,1);
  await editor.evaluate(()=>window.qaBoard={api:window.__BOARD_EDITOR,tool:document.querySelector('.tas-board-top-left'),canvas:document.querySelector('.excalidraw canvas'),ink:document.querySelector('.tas-pens')});
  await page.evaluate(()=>window.qaFrame=document.querySelector('dialog.tas-react-lesson-dialog iframe'));
  const files=editor.getByRole('button',{name:'Вложения',exact:true});await files.click();
  const filesDialog=editor.getByRole('complementary',{name:'Вложения доски'});
  await filesDialog.waitFor();const dismiss=filesDialog.getByRole('button',{name:'Закрыть вложения'});
  assert.ok(await dismiss.evaluate(n=>n===document.activeElement));
  const testContrast=()=>editor.evaluate(()=>{
   const rgb=new Uint8ClampedArray(4), ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
   const read=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);rgb.set(ctx.getImageData(0,0,1,1).data);return [...rgb];};
   const composite=(fg,bg)=>fg.slice(0,3).map((v,i)=>v*(fg[3]/255)+bg[i]*(1-fg[3]/255));
   const lum=x=>x.map(n=>n/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
   const sample=(s,coverage='text')=>{const el=document.querySelector(s),computed=getComputedStyle(el),f=read(coverage==='focus'?computed.outlineColor:computed.color);
    let levels=[];for(let n=coverage==='focus'?el.parentElement:el;n;n=n.parentElement)levels.push(read(getComputedStyle(n).backgroundColor));
    let bg=[255,255,255];for(const rgba of levels.reverse())bg=composite(rgba,bg);
    const a=lum(composite(f,bg)),b=lum(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);};
   return Object.fromEntries([...['.tas-role-label','.tas-timer-value','.tas-board-caption','#files header strong','#files .tas-file-picker','.tas-board-top-right .tas-file-toggle:last-child'].map(s=>[s,sample(s)]),['focus',sample('#files header button','focus')]]);
  });
  for (const [i,theme] of entries.entries()){
   const pair=pairs[i],finish=i===4?'marble':'glass';
   // Change the real provider's presentation attrs while native dialog traps input;
   // first-open test above used the real appearance settings UI.
   await page.locator('[data-tas-appearance]').evaluate((node,[theme,pair,finish])=>{
    node.dataset.themeId=theme;node.dataset.fontPairId=pair;node.dataset.finish=finish;
   },[theme,pair,finish]);
   await editor.locator('html[data-tas-board-chrome="'+theme+'"]').waitFor();
   await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');await dismiss.focus();
   const cases=await testContrast();for(const [target,cr] of Object.entries(cases))assert.ok(cr>=(target==='focus'?3:4.5),theme+' '+target+' contrast '+cr.toFixed(2));
   assert.ok(await dismiss.evaluate(n=>n.matches(':focus-visible')&&getComputedStyle(n).outlineStyle==='solid'),theme+' focus-visible');
   const found=await editor.evaluate(async family=>{
    const css=getComputedStyle(document.querySelector('#files header strong')).fontFamily;
    const active=css.split(',')[0].trim();
    const faces=await document.fonts.load('700 16px '+active,'Вложения доски');
    return css.includes(family)&&faces.some(f=>f.status==='loaded');
   },faceNames[i]);
   assert.ok(found,theme+' self-hosted Cyrillic face '+faceNames[i]);
   assert.ok(await editor.evaluate(()=>window.qaBoard.api===window.__BOARD_EDITOR&&window.qaBoard.tool===document.querySelector('.tas-board-top-left')&&window.qaBoard.canvas===document.querySelector('.excalidraw canvas')&&window.qaBoard.ink===document.querySelector('.tas-pens')));
   assert.deepEqual(await model(),scene,theme+' did not change ink, scene, canvas or Excalidraw');
  }
  assert.ok(await page.evaluate(()=>window.qaFrame===document.querySelector('dialog.tas-react-lesson-dialog iframe')));
  assert.equal(boardRequests.length,1);assert.equal(hubCalls.filter(x=>x==='Join').length,1);assert.equal(assigned.length,1);
  console.log('PASS 12 themes and local Cyrillic font pairs, contrast, same iframe/editor/toolbar/scene, one permit and room owner');
  const payloads=[validTheme('fake'),validTheme('rose','fake'),{...validTheme('rose'),finish:'none'},{...validTheme('rose'),version:2},{...validTheme('rose'),stylesheet:'invalid'}];
  // Every message is a benign presentation preference; verify strict schema and sender checks.
  for(const payload of payloads)await page.evaluate(([payload,host])=>window.qaFrame.contentWindow.postMessage(payload,host),[payload,host]);
  for(const origin of [host,foreign]){
   const peer=await page.evaluateHandle(({origin,path})=>{
    const h=document.createElement('iframe');h.src=origin+path;h.hidden=true;document.body.append(h);return h;
   },{origin,path:extraFrame});
   const peerFrame=await peer.asElement().contentFrame();await peerFrame.waitForURL(origin+extraFrame);
   await peerFrame.evaluate(([payload,host])=>window.parent.frames[0].postMessage(payload,host),[validTheme('rose'),host]);
   await peer.asElement().evaluate(el=>el.remove());
  }
  await editor.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await editor.locator('html').getAttribute('data-tas-board-chrome'),'graphite');
  assert.equal(await editor.locator('[data-tas-appearance]').count(),1);
  assert.deepEqual(await model(),scene);
  await page.locator('[data-tas-appearance]').evaluate(node=>{node.dataset.themeId='rose';node.dataset.fontPairId='auto';});
  await editor.locator('html[data-tas-board-chrome=rose]').waitFor();
  assert.ok(await editor.locator('#files header strong').evaluate(n=>getComputedStyle(n).fontFamily.includes('Caveat')));
  assert.ok(await editor.locator('.tas-board-top-left').evaluate(n=>getComputedStyle(n).fontFamily.includes('Manrope')));
  console.log('PASS automatic font pair and strict sender/origin/ID/finish/version/fields');

  await dismiss.press('Escape');assert.ok(await files.evaluate(n=>n===document.activeElement));
  const lockWidths=new Set();
  for(const [index,width] of [320,390,320,520,760].entries()){
   await page.setViewportSize({width,height:844});
   await editor.waitForFunction(w=>innerWidth===w&&Math.abs(window.__BOARD_EDITOR.getAppState().width-innerWidth)<=2,width);
   if(index>0&&width<=400)await editor.locator('label.ToolIcon__lock.is-mobile').waitFor({state:'visible'});
   await editor.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const targets=await editor.evaluate(()=>{
    const buttons=[...document.querySelectorAll(':is(.tas-board-top-left,.tas-board-top-right,.tas-pages,.tas-viewport) button')].filter(e=>e.getClientRects().length);
    return buttons.map(e=>{
     const r=e.getBoundingClientRect(),at=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);
     return {label:e.getAttribute('aria-label')||e.textContent.trim(),width:r.width,height:r.height,inView:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1,reachable:e===at||e.contains(at)};
    });
   });
   assert.ok(targets.length>=8,'board must retain usable navigation at '+width);
   for(const target of targets)assert.ok(target.width>=44&&target.height>=44&&target.inView&&target.reachable,'board touch target at '+width+': '+JSON.stringify(target));
   // Native mode may change independently on resize near the tablet boundary.
   const geometry=await editor.evaluate(()=>{
     const lock=document.querySelector('label.ToolIcon__lock.is-mobile');if(!lock?.getClientRects().length)return null;
     const r=lock.getBoundingClientRect(),at=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
     const overlaps=(x,y)=>Math.min(x.right,y.right)>Math.max(x.left,y.left)&&Math.min(x.bottom,y.bottom)>Math.max(x.top,y.top);
     const buttons=[...document.querySelectorAll('.tas-board-top-right button,.tas-board-top-left button')].filter(e=>e.getClientRects().length);
     return {reachable:at===lock||lock.contains(at),collision:buttons.some(button=>overlaps(r,button.getBoundingClientRect()))};
   });
   if(geometry)assert.deepEqual(geometry,{reachable:true,collision:false},'Native mobile tool lock has an independent lane at '+width);
   if(index>0&&width<=400){
    const nativeLock=editor.locator('label.ToolIcon__lock.is-mobile');
    const locked=await nativeLock.getByTestId('toolbar-lock').isChecked();
    for(const expected of [!locked,locked]){
     await nativeLock.click({timeout:3000});
     await editor.waitForFunction(value=>window.__BOARD_EDITOR.getAppState().activeTool.locked===value,expected);
    }
    lockWidths.add(width);
   }
  }
  assert.ok(lockWidths.has(320)&&lockWidths.has(390),'Mobile lock was actually exercised on both phone widths');
  for (const width of [390,320]){
   await page.setViewportSize({width,height:844});
   const actual=await editor.evaluate(()=>({w:innerWidth,sw:document.documentElement.scrollWidth}));
   assert.equal(actual.w,width);assert.ok(actual.sw<=width+1,'board overflow '+JSON.stringify(actual));
   const penToggle=editor.getByRole('button',{name:'Перья и маркеры'});
   await penToggle.click();await editor.getByRole('button',{name:'Синее перо'}).waitFor();
   const pb=await penToggle.boundingBox(); assert.ok(pb.width>=44&&pb.height>=44);
   await editor.getByRole('button',{name:'Синее перо'}).click();
   await files.click();
   const fb=await filesDialog.boundingBox();assert.ok(fb.x>=0&&fb.x+fb.width<=width+1);
   await dismiss.click();assert.ok(await files.evaluate(n=>n===document.activeElement));
  }
  await back.click();await modal.waitFor({state:'detached'});assert.deepEqual(await page.evaluate(()=>history.state?.tasTeacherNav),boardHistory);assert.equal(new URL(page.url()).hash,'');
  assert.ok(await openButton.evaluate(n=>n===document.activeElement));
  assert.equal(await page.locator('dialog iframe').count(),0);
  await page.evaluate(()=>history.back());await page.getByRole('heading',{name:'Мои классы',exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('tas-view'),'overview');
  await page.evaluate(()=>history.back());await page.locator('[data-tas-react-shell][data-cabinet-route="home"]').waitFor();assert.equal(new URL(page.url()).searchParams.get('tas-view'),'home');
  assert.equal(allowedFonts.size>=8,true);
  assert.deepEqual(failures,[]);assert.deepEqual(fixture.failures,[]);
  console.log('P1_BOARD_CHROME_PASS: actual canonical cabinet/editor, benign route fixtures only, 1440/760/520/390/320; phone/tablet chrome 44px and unobstructed; real services not tested');
 }catch(e){console.error('P1 diagnostics',{failures,fixture:fixture.failures,boardPermits:boardRequests.length,hubActions:hubCalls.slice(0,20),url:page.url(),frames:page.frames().map(r=>r.url()),body:(await page.locator('body').innerText()).slice(0,500)});throw e;}
 finally{await context.close();}
}finally{await launch.close();await fixture.close();}
