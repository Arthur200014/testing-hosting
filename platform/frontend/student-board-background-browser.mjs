import {tmpdir as screenshotTmpDir} from 'node:os';
import {mkdtemp as createScreenshotDirectory} from 'node:fs/promises';
import {join as screenshotJoin} from 'node:path';
const screenshotDir=await createScreenshotDirectory(screenshotJoin(screenshotTmpDir(),'tas-visual-'));
import assert from 'node:assert/strict';
import {chooseSelect} from './select-browser-helpers.mjs';
import { createHash } from 'node:crypto';
import { readdir,readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { makeIntegrationFixture,teacherRows,teacherPassword,invite,pupilPassword } from './react-integration-fixture.mjs';

const require=createRequire(import.meta.url), {chromium}=require(process.env.TAS_PLAYWRIGHT);
const host='http://127.0.0.1:18081', foreign='http://127.0.0.1:18082', boardPath='/board-pilot/board/';
const cabinetPath='/board-pilot/cabinet/student.html', release=new URL('../board-prototype/editor/dist/',import.meta.url);
const modeMeta='<meta name="tas-board-hosted" content="'+host+'"><meta name="tas-board-transport" content="signalr-test">';
const fixture=await makeIntegrationFixture(), failures=[], allowedFonts=new Set(), boardRequests=[], hubCalls=[], assigned=[];
const workspace=teacherRows.north.workspaceId, classId=teacherRows.north.classId;
const permit={workspace,board:classId,role:'viewer',token:'synthetic-board-permit',sceneKey:Buffer.alloc(32,13).toString('base64'),expiresAt:Math.floor(Date.now()/1000)+3600,keyVersion:1};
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
const launch=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
 const context=await launch.newContext({viewport:{width:1440,height:900},reducedMotion:'no-preference',serviceWorkers:'block'});
 await context.addInitScript(()=>{ if(window===window.top){const old=HTMLCanvasElement.prototype.getContext; window.qaBackdropContexts=0; HTMLCanvasElement.prototype.getContext=function(...args){if(args[0]==='webgl'&&this.hasAttribute('data-tas-liquid'))window.qaBackdropContexts++;return old.apply(this,args);};}});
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
   if(p==='/board-pilot/api/v1/student/board-prototype/boards'){assert.equal(req.method(),'GET');return route.fulfill({json:[{id:classId,title:'Fixture Shared Board'}]});}
   if(p.endsWith('/permit')){
    assert.equal(p,'/board-pilot/api/v1/student/board-prototype/boards/'+classId+'/permit');
    assert.equal(req.method(),'POST');assert.equal((await req.allHeaders()).authorization,'Bearer synthetic-qa-pupil');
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
  await page.goto(host+cabinetPath+'#invite='+invite);
  await page.getByRole('button',{name:'Принять приглашение',exact:true}).click();
  await page.getByLabel('Логин',{exact:true}).fill('synthetic.student');
  await page.getByLabel('Пароль',{exact:true}).fill(pupilPassword);
  await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
  await page.locator('[data-tas-react-shell][data-cabinet-role=student]').waitFor();
  await page.getByRole('button',{name:'Оформление',exact:true}).click();
  const settings=page.getByRole('dialog',{name:'Оформление'});
  await chooseSelect(settings.getByRole('combobox',{name:'Фон',exact:true}),'liquid');
  await settings.getByRole('button',{name:'Готово'}).click();
  await page.waitForSelector('[data-tas-liquid][data-engine=fallback]');
  await page.evaluate(()=>window.qaLiquid=document.querySelector('[data-tas-liquid]'));
  await page.evaluate(id=>{location.hash='#board='+id;},classId);
  const modal=page.getByRole('dialog',{name:'Доска',exact:true}), iframe=modal.locator('iframe'); await modal.waitFor();
  const editor=await (await iframe.elementHandle()).contentFrame();
  await editor.locator('html[data-tas-board-chrome=mirror]').waitFor();
  await editor.waitForFunction(()=>window.__BOARD_EDITOR&&document.querySelector('#status').dataset.sync==='ready');
  assert.ok(await page.evaluate(()=>document.querySelector('dialog .tas-liquid')===window.qaLiquid&&document.querySelectorAll('[data-tas-liquid]').length===1&&window.qaBackdropContexts===1));
  assert.equal(await page.locator('dialog .tas-liquid').getAttribute('data-running'),'false');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).overflowY),'hidden');
  assert.equal(await editor.locator('.tas-pens').count(),0);
  const paper=await editor.evaluate(()=>window.__BOARD_EDITOR.getAppState().viewBackgroundColor);
  await page.screenshot({path:screenshotDir+'/student-1440.png'});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:screenshotDir+'/student-390.png'});
  assert.equal(await editor.evaluate(()=>window.__BOARD_EDITOR.getAppState().viewBackgroundColor),paper);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
  await modal.getByRole('button',{name:'Назад к доскам'}).click();await modal.waitFor({state:'detached'});
  await page.waitForSelector('[data-tas-liquid][data-engine=fallback]');
  assert.ok(await page.evaluate(()=>window.qaLiquid===document.querySelector('[data-tas-liquid]')&&window.qaBackdropContexts===1));
  // Closing a board must return control to the *internal* student workspace,
  // not restore page-wide scrolling (the admitted cabinet is a fixed viewport).
  const shell=page.locator('[data-tas-react-shell][data-cabinet-role=student][data-cabinet-route=boards]');
  await shell.waitFor();
  assert.equal(await page.locator('iframe[src="'+boardPath+'"]').count(),0);
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).overflowY),'hidden');
  assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight]),[390,844]);
  const pane=shell.locator('[data-tas-cabinet-scroll]');
  assert.ok(await pane.evaluate(el=>!el.closest('[inert]')&&['auto','scroll'].includes(getComputedStyle(el).overflowY)&&el.clientHeight>160));
  // This was an external board link, so there is no original on-page opener.
  // Verify keyboard control of the returned cabinet and a real scroll in Учёба.
  await page.getByRole('button',{name:'Открыть меню',exact:true}).press('Enter');
  const works=page.locator('[data-cabinet-nav=works]');await works.waitFor();
  await works.press('Enter');
  const learning=page.locator('[data-tas-react-shell][data-cabinet-role=student][data-cabinet-route=works]');await learning.waitFor();
  const main=learning.locator('.tas-cab-main');
  await page.waitForFunction(()=>document.activeElement?.matches('.tas-cab-main'));
  assert.ok(await main.evaluate(el=>!el.inert&&el===document.activeElement));
  await page.setViewportSize({width:320,height:480});
  const learningPane=learning.locator('[data-tas-cabinet-scroll]');
  await page.waitForFunction(()=>{const e=document.querySelector('[data-tas-cabinet-scroll]');return e&&e.scrollHeight>e.clientHeight+1;});
  const bounds=await learningPane.boundingBox();assert.ok(bounds&&bounds.width>0&&bounds.height>160);
  const initialScroll=await learningPane.evaluate(e=>e.scrollTop);
  const headerTop=await learning.locator('.tas-cab-sidebar').evaluate(e=>e.getBoundingClientRect().top);
  await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
  await page.mouse.wheel(0,220);
  await page.waitForFunction(start=>document.querySelector('[data-tas-cabinet-scroll]').scrollTop>start,initialScroll);
  assert.ok(await page.evaluate(()=>window.scrollY===0&&document.documentElement.scrollHeight<=innerHeight+1));
  assert.equal(await learning.locator('.tas-cab-sidebar').evaluate(e=>e.getBoundingClientRect().top),headerTop);
  assert.ok(await page.evaluate(()=>window.qaLiquid===document.querySelector('[data-tas-liquid]')&&window.qaBackdropContexts===1));
  assert.equal(boardRequests.length,1);assert.equal(hubCalls.filter(x=>x==='Join').length,1);assert.equal(assigned.length,0);
  assert.deepEqual(failures,[]);assert.deepEqual(fixture.failures,[]);
  console.log('STUDENT_BOARD_BACKGROUND_PASS same canvas open/close, viewer, paper unchanged, no submit; 1440/390 viewport, keyboard return and internal scroll at 320×480');
 }catch(e){console.error('Student diagnostics',{failures,fixture:fixture.failures,boardPermits:boardRequests.length,hubActions:hubCalls.slice(0,20),url:page.url(),frames:page.frames().map(r=>r.url()),body:(await page.locator('body').innerText()).slice(0,500)});throw e;}
 finally{await context.close();}
}finally{await launch.close();await fixture.close();}
