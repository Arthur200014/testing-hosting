import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0'),
 rows=Array.from({length:100},(_,i)=>({id:uid(9100+i),title:'Урок '+String(i+1).padStart(3,'0'),draftRevision:1,latestVersion:null,updatedAt:'2026-12-24T00:00:00Z'}));
const reads=[],writes=[],errors=[],external=[];
let browser;try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:320,height:844},reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),path=u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
  if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))external.push(u.origin);return r.abort();}
  if(q.method()!=='GET'&&!path.includes('sessions'))writes.push(q.method()+' '+path);
  if(path==='teacher/studio/lessons'||/^teacher\/studio\/lessons\/[a-f0-9-]{36}$/.test(path)){
   assert.equal(q.method(),'GET');assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');reads.push(path);
   if(path==='teacher/studio/lessons')return r.fulfill({json:rows});
   const row=rows.find(x=>path.endsWith(x.id));assert.ok(row);
   return r.fulfill({json:{...row,document:{schemaVersion:1,title:row.title,pages:[{id:'p1',blocks:[{id:'b1',type:'theory',version:1,config:{text:'Содержание урока'}}]}]}}});
  }
  return r.continue();
 });
 const p=await ctx.newPage();p.on('pageerror',error=>errors.push(String(error)));p.setDefaultTimeout(7500);
 const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
 await p.goto(f.url+'teacher.html');
 const shell=p.locator('[data-tas-react-shell][data-cabinet-role=teacher]');await shell.or(button(p,'Повторить')).first().waitFor();if(await button(p,'Повторить').isVisible())await button(p,'Повторить').click();await shell.waitFor();
 await button(p,'Открыть меню').click();await p.locator('[data-cabinet-nav=studio]').click();
 const list=p.getByRole('region',{name:'Ваши уроки',exact:true});await list.waitFor();
 const titles=()=>list.locator('li strong').allTextContents(),next=button(list,'Следующая страница уроков'),prev=button(list,'Предыдущая страница уроков'),all=[];
 for(let page=0;page<9;page++){
  const expected=rows.slice(page*12,page*12+12).map(row=>row.title);assert.deepEqual(await titles(),expected);all.push(...await titles());
  if(page===0)assert.equal(await prev.isDisabled(),true);
  if(page<8)await next.click();else assert.equal(await next.isDisabled(),true);
 }
 assert.deepEqual(all,rows.map(row=>row.title));assert.equal(reads.filter(x=>x==='teacher/studio/lessons').length,1,'local pagination must not issue additional API requests');
 const search=list.getByRole('searchbox',{name:'Поиск уроков'});await search.fill('УРОК 02');assert.deepEqual(await titles(),rows.slice(19,29).map(row=>row.title));assert.equal(await next.count(),0);
 await search.fill('урок 025');assert.deepEqual(await titles(),['Урок 025']);await button(list,'Открыть: Урок 025').click();
 const title=p.getByRole('textbox',{name:'Название урока'});await title.waitFor();assert.equal(await title.inputValue(),'Урок 025');
 assert.equal(reads.at(-1),'teacher/studio/lessons/'+rows[24].id);await button(p,'К списку уроков').click();await search.waitFor();assert.equal(await search.inputValue(),'урок 025');assert.deepEqual(await titles(),['Урок 025']);
 await search.fill('несуществующее');await list.getByText('Уроки не найдены.',{exact:false}).waitFor();assert.equal(await list.locator('li').count(),0);
 await button(list,'Очистить поиск').click();assert.equal(await search.inputValue(),'');assert.deepEqual(await titles(),rows.slice(0,12).map(row=>row.title));
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await p.setViewportSize({width:1280,height:900});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.equal(reads.filter(x=>x==='teacher/studio/lessons').length,2,'return to actual catalogue refreshes exactly once');
 assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS Studio catalogue: all 100 exact rows in source order across 9 pages <=12, search across pages case-insensitive, open exact draft, preserve search on return, no extra writes/requests, 320/1280px.');
}finally{await browser?.close();await f.close();}
