// SA-08 product student cabinet, same-origin HTTPS wire doubles, no live data or media.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import https from 'node:https';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const {chromium}=createRequire(import.meta.url)(process.env.TAS_TEST_PLAYWRIGHT_MODULE||'playwright');
const lesson='12345678-9abc-4def-8123-456789abcdef';
const call='12345678-9abc-4def-8123-456789abcded';
const prefix='/video-pilot/cabinet/';
const shareHash='#lesson-call='+lesson, route='/api/v1/student/live-lesson-calls';
const marker='<meta name="tas-video-call-preview" content="1"><meta name="tas-video-private-access" content="1">';
const teacherTitle='Планиметрия';
const html=await readFile(new URL('../student.html',import.meta.url),'utf8');
const errors=[],requests=[];
let ended=false, origin, browser;
const tmp=await mkdtemp(join(tmpdir(),'tas-live-lesson-ui-'));
let tls;
try {
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1',
    '-keyout',join(tmp,'key.pem'),'-out',join(tmp,'cert.pem')],{stdio:'ignore'});
  tls={key:await readFile(join(tmp,'key.pem')),cert:await readFile(join(tmp,'cert.pem'))};
} finally { await rm(tmp,{recursive:true,force:true}); }
const cookieOptions='Secure; HttpOnly; SameSite=Strict; Path=/';
const makeSession=role=>({accessToken:'fixture-'+role,expiresAt:new Date(Date.now()+3600_000).toISOString(),
  student:{id:role,workspaceId:'synthetic-workspace',displayName:role==='enrolled'?'Ученик':'Другой ученик'}});
const readProfile=req=>/(?:^|; )sa08-fixture=(enrolled|foreign)(?:;|$)/.exec(req.headers.cookie??'')?.[1];
const server=https.createServer(tls,async(req,res)=>{
  const parsed=new URL(req.url,'https://127.0.0.1');
  const path=parsed.pathname;
  const who=readProfile(req);
  const authorization=req.headers.authorization;
  const send=(status,body,headers={})=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',...headers})
    .end(body===undefined?'':JSON.stringify(body));
  if(path===prefix+'student.html'){
    const page=html.replaceAll('https://arthur200014-testing-hosting-8c4e.twc1.net',origin)
      .replace('<meta charset="utf-8">','<meta charset="utf-8">'+(parsed.searchParams.has('ordinary')?'<meta name="tas-video-call-preview" content="1">':marker));
    return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(page);
  }
  const asset=path.startsWith(prefix)?path.slice(prefix.length):'';
  if(/^[a-z0-9-]+\.(mjs|css)$/.test(asset)){
    try {
      const file=await readFile(new URL('../'+asset,import.meta.url));
      return res.writeHead(200,{'Content-Type':asset.endsWith('.mjs')?'text/javascript':'text/css'}).end(file);
    } catch { return send(404); }
  }
  requests.push({path,method:req.method,who,authorization});
  if(path==='/api/v1/student-sessions/current')return who?send(200,makeSession(who)):send(401);
  if(path==='/api/v1/student-sessions/login'&&req.method==='POST'){
    const buf=[];for await(const chunk of req)buf.push(chunk);
    const input=JSON.parse(Buffer.concat(buf).toString());
    assert.equal(input.login,'fixture-student');assert.equal(input.persistent,true);
    return send(200,makeSession('enrolled'),{'Set-Cookie':'sa08-fixture=enrolled; '+cookieOptions});
  }
  if(path==='/api/v1/student-sessions/logout'&&req.method==='POST')
    return send(204,undefined,{'Set-Cookie':'sa08-fixture=; Max-Age=0; '+cookieOptions});
  if(path===route){
    if(!who||authorization!=='Bearer fixture-'+who)return send(401);
    return send(200,who==='enrolled'&&!ended?[{lessonId:lesson,title:teacherTitle,lessonAt:'2026-12-20T08:30:00Z'}]:[]);
  }
  if(path==='/api/v1/student/lessons/'+lesson+'/video-call'&&req.method==='GET'){
    if(who!=='enrolled'||authorization!=='Bearer fixture-enrolled')return send(404);
    return send(200,ended?{available:false,canStart:false,state:'unavailable',canEnd:false,canJoin:false,session:null}:
      {available:true,canStart:false,state:'active',canEnd:false,canJoin:true,session:{id:call,generation:1}});
  }
  if(path==='/api/v1/homework/native/assignments'||path==='/api/v1/files'||path==='/api/v1/recordings')return send(200,[]);
  return send(404);
});
server.listen(0,'127.0.0.1');await once(server,'listening');
origin='https://127.0.0.1:'+server.address().port;
const href=origin+prefix+'student.html';
const waitForListing=page=>page.waitForResponse(res=>new URL(res.url()).pathname===route&&res.status()===200);
const banner=page=>page.locator('[data-live-lesson-banner]');
const action=page=>page.locator('[data-live-lesson-join]');
const joinControl=page=>page.locator('.tas-lesson-video').getByRole('button',{name:'Подключиться',exact:true});
const countLogin=()=>requests.filter(hit=>hit.path==='/api/v1/student-sessions/login').length;
async function open(who){
  const c=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:760}});
  await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  if(who)await c.addCookies([{name:'sa08-fixture',value:who,url:origin,httpOnly:true,secure:true,sameSite:'Strict'}]);
  const page=await c.newPage();page.on('pageerror',err=>errors.push(err.message));
  return {c,page};
}
try {
  browser=await chromium.launch({executablePath:process.env.TAS_TEST_CHROMIUM||undefined,
    args:['--no-sandbox','--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  {
    const {c,page}=await open('enrolled');
    await page.goto(href);
    await banner(page).waitFor({state:'visible'});
    assert.match(await banner(page).textContent(),/урок начался/i);
    assert.match(await banner(page).textContent(),/Планиметрия/);
    const link=await action(page).getAttribute('href');
    assert.equal(link,shareHash);
    assert.equal(await page.locator('#login').isVisible(),false);
    if(process.env.TAS_COMBINED_ARTIFACTS)await page.screenshot({path:join(process.env.TAS_COMBINED_ARTIFACTS,'student-live-lesson-banner.png')});
    await action(page).click();
    await joinControl(page).waitFor();
    assert.equal(page.url(),href+shareHash);assert.equal(countLogin(),0);
    await page.reload();await joinControl(page).waitFor();
    assert.equal(await page.locator('#login').isVisible(),false);assert.equal(countLogin(),0);
    await page.locator('#logout').click();
    await page.locator('#login').waitFor();
    assert.equal(await banner(page).isVisible(),false);
    await c.close();
  }
  {
    const {c,page}=await open('foreign');
    const listing=waitForListing(page);
    const denied=page.waitForResponse(res=>new URL(res.url()).pathname==='/api/v1/student/lessons/'+lesson+'/video-call'&&res.status()===404);
    await page.goto(href+shareHash);await Promise.all([listing,denied]);
    await page.locator('#dashboard').waitFor();
    assert.equal(await banner(page).isVisible(),false);
    assert.equal(await joinControl(page).count(),0);
    assert.equal(countLogin(),0);
    await c.close();
  }
  {
    const {c,page}=await open();
    const before=requests.filter(hit=>hit.path===route).length;
    await page.goto(href+shareHash);await page.locator('#login').waitFor();
    assert.equal(await banner(page).isVisible(),false);
    assert.equal(requests.filter(hit=>hit.path===route).length,before);
    await page.locator('#inviteLogin').fill('fixture-student');
    await page.locator('#invitePassword').fill('fixture-password');
    await page.locator('#inviteSubmit').click();
    await joinControl(page).waitFor();await banner(page).waitFor();
    assert.equal(page.url(),href+shareHash);assert.equal(countLogin(),1);
    await c.close();
  }
  {
    const {c,page}=await open('enrolled');
    await page.clock.install();
    await page.goto(href);await banner(page).waitFor();
    ended=true;
    const listing=waitForListing(page);await page.clock.fastForward(21_000);await listing;
    await banner(page).waitFor({state:'hidden'});
    assert.equal(await action(page).isVisible(),false);
    await c.close();
  }
  {
    const {c,page}=await open('enrolled');
    const before=requests.filter(hit=>hit.path===route).length;
    await page.clock.install();await page.goto(href+'?ordinary=1');
    await page.locator('#dashboard').waitFor();await page.clock.fastForward(21_000);
    assert.equal(requests.filter(hit=>hit.path===route).length,before);
    assert.equal(await banner(page).isVisible(),false);await c.close();
  }
  assert.equal(requests.filter(hit=>hit.path.endsWith('/join')).length,0,'opening a lesson link must not start media');
  assert.ok(requests.filter(hit=>hit.path===route).every(hit=>hit.who&&hit.authorization==='Bearer fixture-'+hit.who));
  assert.deepEqual(errors,[]);
  console.log('PASS student cabinet live banner, signed-in link/reload, foreign class, ordinary sign-in, end and logout (synthetic API, Chromium).');
} finally { await browser?.close();await new Promise(resolve=>server.close(resolve)); }
