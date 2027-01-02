import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');

test('Telegram auth buttons are gated, exact cabinet targets retained, account connect/unlink responsive and access token stays same-origin',{timeout:120_000},async()=>{
 const fixture=await makeIntegrationFixture();let browser;
 try{browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 for(const role of ['teacher','student']){
  const context=await browser.newContext({locale:'ru-RU',viewport:{width:320,height:900},reducedMotion:'reduce'});
  let enabled=false,linked=false,signedIn=false,loginRequests=[],accountRequests=[],oauthHeaders=[],rejectRedirect=true;
  const json=(r,v,s=200)=>r.fulfill({status:s,contentType:'application/json',body:JSON.stringify(v)});
  await context.route('**/*',async r=>{
   const u=new URL(r.request().url()),path=u.pathname;
   if(u.origin==='https://oauth.telegram.org'){
    oauthHeaders.push(r.request().headers());return r.fulfill({status:200,contentType:'text/html',body:'<p>Mock OIDC</p>'});
   }
   if(u.origin!==fixture.origin)return r.abort();
   if(path==='/api/v1/'+role+'-sessions/current'&&!signedIn)return r.fulfill({status:204});
   if(path==='/api/v1/telegram/auth/status')return json(r,{enabled});
   if(path==='/api/v1/telegram/auth/login/'+role){loginRequests.push(r.request().postDataJSON());return json(r,{url:rejectRedirect?'https://evil.invalid/auth':'https://oauth.telegram.org/auth?code_challenge=synthetic'});}
   if(path==='/api/v1/'+role+'/telegram/account'){assert.ok(r.request().headers().authorization);return json(r,{enabled,linked,boundHere:true,botContacted:linked,botUrl:'https://t.me/tas_test_bot'});}
   if(path==='/api/v1/'+role+'/telegram/account/link'){assert.ok(r.request().headers().authorization);accountRequests.push('link');return json(r,{url:'https://oauth.telegram.org/auth?code_challenge=synthetic'});}
   if(path==='/api/v1/'+role+'/telegram/account/unlink'){assert.ok(r.request().headers().authorization);accountRequests.push('unlink');linked=false;return json(r,{linked:false});}
   return r.continue();
  });
  const page=await context.newPage();page.setDefaultTimeout(20000);
  const target=role==='teacher'?'?tas-view=lessons':'#practice';
  const availability=page.waitForResponse(r=>r.url().endsWith('/api/v1/telegram/auth/status'));await page.goto(fixture.url+role+'.html'+target);await page.getByRole('button',{name:'Войти',exact:true}).waitFor();await availability;
  assert.equal(await page.getByRole('button',{name:'Войти через Telegram'}).count(),0);
  enabled=true;await page.reload();const signIn=page.getByRole('button',{name:'Войти через Telegram'});await signIn.waitFor();
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);assert.ok((await signIn.boundingBox()).height>=44);}
  await signIn.click();await page.getByText('Повторите вход.',{exact:true}).waitFor();assert.equal(new URL(page.url()).origin,fixture.origin);
  rejectRedirect=false;await Promise.all([page.waitForURL('https://oauth.telegram.org/auth?code_challenge=synthetic'),signIn.click()]);
  assert.equal(loginRequests.length,2);assert.equal(loginRequests[1].returnPath,'/board-pilot/cabinet/'+role+'.html'+target);
  assert.equal(oauthHeaders.at(-1).authorization,undefined);
  signedIn=true;await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
  const profile=role==='teacher'?'?tas-view=profile':'#studentAccount';
  await page.goto(fixture.url+role+'.html'+profile);if(role==='teacher'){await page.getByRole('button',{name:'Повторить',exact:true}).click();}const settings=page.getByRole('region',{name:'Telegram'});await settings.waitFor();
  const connect=settings.getByRole('button',{name:'Подключить Telegram'});await connect.waitFor();
  await Promise.all([page.waitForURL('https://oauth.telegram.org/auth?code_challenge=synthetic'),connect.click()]);assert.deepEqual(accountRequests,['link']);
  linked=true;await page.goto(fixture.url+role+'.html'+profile);await settings.getByRole('button',{name:'Отключить Telegram'}).waitFor();
  assert.equal(await settings.getByRole('link',{name:'Бот и уведомления'}).getAttribute('href'),'https://t.me/tas_test_bot');
  await settings.getByRole('button',{name:'Отключить Telegram'}).click();await settings.getByRole('button',{name:'Отмена',exact:true}).click();assert.deepEqual(accountRequests,['link']);
  await settings.getByRole('button',{name:'Отключить Telegram'}).click();await settings.getByRole('button',{name:'Отключить',exact:true}).click();await connect.waitFor();assert.deepEqual(accountRequests,['link','unlink']);
  await context.close();
 }
 assert.deepEqual(fixture.failures,[]);
 }finally{await browser?.close();await fixture.close();}
});
