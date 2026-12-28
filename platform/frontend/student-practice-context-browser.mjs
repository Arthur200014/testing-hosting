// Real cabinet mounting and track inheritance with synthetic fixture data only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {chooseSelect,selectValue} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),screens=process.env.TAS_SCREENSHOT_DIR||await mkdtemp(join(tmpdir(),'tas-student-practice-context-'));
await mkdir(screens,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const oge={exam:'ОГЭ',subject:'Математика'},ege={exam:'ЕГЭ (профильный уровень)',subject:'Математика'};
const catalog={tracks:[ege,oge],topics:[{...oge,number:6,topic:'Вычисления',subtopic:null,count:10},{...ege,number:17,topic:'Планиметрия',subtopic:null,count:10}],banks:[],difficulties:[],variantCollections:[],skillCategories:[]};
for(const programCode of ['OGE_MATH','GENERAL']){
 const ctx=await browser.newContext({locale:'ru-RU',viewport:{width:1440,height:900},reducedMotion:'reduce'}),page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(7500);
 await ctx.addCookies([{name:'qa_student',value:'1',url:fixture.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();
  if(u.pathname.endsWith('/student-sessions/current')){const res=await r.fetch();if(!res.ok())return r.fulfill({response:res});const body=await res.json();body.student.programId=programCode;return r.fulfill({response:res,json:body});}
  if(u.pathname.endsWith('/student/practice/catalog'))return r.fulfill({json:catalog});
  if(u.pathname.includes('/student/practice/'))return r.fulfill({json:{items:[],total:0,offset:0,limit:20}});
  return r.continue();
 });
 try{
  await page.goto(fixture.url+'student.html');await page.locator('[data-cabinet-role="student"]').waitFor();
  const go=route=>page.locator(`[data-cabinet-nav="${route}"]`).click();await go('practice');
  const practice=page.locator('[data-practice-role="student"]'),track=practice.getByLabel('Предмет и экзамен',{exact:true});
  if(programCode==='OGE_MATH'){
   const context=practice.locator('[data-practice-context]');await context.getByText('ОГЭ · Математика',{exact:true}).waitFor();assert.equal(await track.count(),0,'inherited exact track does not need a duplicate selector');
   await page.screenshot({path:join(screens,'student-practice-inherited.png')});
   await context.getByRole('button',{name:'Изменить'}).click();await chooseSelect(track,JSON.stringify([ege.exam,ege.subject]));
   await practice.locator('[data-practice-number="17"]').waitFor();await go('works');await go('practice');await practice.locator('[data-practice-number="17"]').waitFor();assert.equal(await selectValue(track),JSON.stringify([ege.exam,ege.subject]),'explicit override retained within account/session across route changes');
   await page.reload();await page.locator('[data-cabinet-role="student"]').waitFor();await go('practice');await practice.locator('[data-practice-context]').getByText('ОГЭ · Математика',{exact:true}).waitFor();assert.equal(await track.count(),0,'old override does not survive a fresh session generation');
  }else{
   await practice.getByText('Выберите экзамен, чтобы открыть его задания.',{exact:true}).waitFor();assert.equal(await selectValue(track),'','ambiguous General program never silently chooses first track');await page.screenshot({path:join(screens,'student-practice-select.png')});
  }
  assert.deepEqual(errors,[]);console.log('PASS student practice context',programCode);
 }finally{await ctx.close();}
}
await browser.close();await fixture.close();console.log('Screenshots',screens);
