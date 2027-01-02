import {makePracticeAttemptFixture} from './practice-attempt-browser-fixture.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {mkdir,readFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeIntegrationFixture,clickCabinetNav} from './react-integration-fixture.mjs';
import {chooseSelect,selectValue} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const track={exam:'ЕГЭ (профильный уровень)',subject:'Математика'},other={exam:'ОГЭ',subject:'Математика'};
const topic='Финансовая грамотность',subtopic='Оптимизация',bank={id:'synthetic-bank',title:'Тестовый банк'};
const synthetic={...track,id:'aabbccdd-1111-2222-3333-444455556666',revision:1,sourceId:'synthetic-ux',number:16,topic,subtopic,banks:[{bankId:bank.id,title:bank.title,sourceRef:null,year:null}],statement:[{type:'text',text:'Завод выпустил x тысяч единиц продукции. Годовые затраты описываются функцией'},{type:'math',latex:'0,5x^2+2x+6',display:true},{type:'text',text:'млн рублей. Найдите наибольшую прибыль при заданной цене.'}],answerKind:'exact',choices:[]};
const catalog={tracks:[other,track],banks:[bank],topics:[{...track,number:16,topic,subtopic,count:16},{...track,number:17,topic:'Геометрия',subtopic:'',count:8},{...other,number:6,topic:'Вычисления',subtopic:'',count:8}],difficulties:['1','2'],variantCollections:[],skillCategories:[]};
const json=(r,body)=>r.fulfill({contentType:"application/json",body:JSON.stringify(body)});
test('nested solver: delayed/error/retry for teacher and student under normal/reduced motion',{timeout:120000},async()=>{
 const fixture=await makeIntegrationFixture(),browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 for(const role of ['teacher','student']){
 const reducedMotion=role==='student'?'reduce':'no-preference';
 const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion,serviceWorkers:'block'});
 try{
 await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
 let attempt=0, release;
 const errors=[];const savedAttempt=makePracticeAttemptFixture(()=>synthetic,()=>true);
 await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();if(await savedAttempt(r))return;
  if(u.pathname.endsWith('/practice/catalog'))return json(r,catalog);
  if(u.pathname.endsWith('/practice/tasks'))return json(r,{items:[synthetic],total:1,offset:0,limit:10});
  if(u.pathname.endsWith('/practice/tasks/'+synthetic.id)){const n=++attempt;await new Promise(resolve=>release=resolve);return n===1?r.fulfill({status:503,body:'unavailable'}):json(r,synthetic);}
  return r.continue();});
 const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(fixture.url+role+'.html');
 const shell=page.locator('[data-cabinet-role='+role+']');
 if(role==='teacher'){const retry=page.getByRole('button',{name:'Повторить'}).first();await Promise.race([retry.waitFor().catch(()=>{}),shell.waitFor()]);if(await retry.isVisible())await retry.click();}
 await shell.waitFor();await clickCabinetNav(page,'practice');
 const root=page.locator('[data-practice-role='+role+']'),exam=root.getByRole('combobox',{name:'Предмет и экзамен'});
 await exam.waitFor();
 await chooseSelect(exam,JSON.stringify([track.exam,track.subject]));
 await root.getByRole('tab',{name:'Банк задач'}).click();
 const card=root.locator('[data-practice-task]');await card.waitFor();await card.getByRole('button',{name:'Решать'}).click();
 const solver=root.locator('[data-practice-view=solve]'),skeleton=solver.locator('[data-tas-read-variant=list]');
 await skeleton.waitFor();assert.equal(await skeleton.locator('.tas-read-shape').count(),3);assert.equal(await solver.getByRole('button',{name:'← Назад'}).isVisible(),true);assert.equal(await solver.locator('math').count(),0);
 if(reducedMotion==='reduce'){const css=await skeleton.locator('.tas-read-shape').first().evaluate(el=>({animation:getComputedStyle(el).animationName,after:getComputedStyle(el,'::after').animationName}));assert.deepEqual(css,{animation:'none',after:'none'});}
 while(!release)await new Promise(r=>setTimeout(r,20));release();release=undefined;
 await solver.getByRole('button',{name:'Повторить'}).waitFor();await skeleton.waitFor({state:'hidden'});await solver.getByRole('button',{name:'Повторить'}).click();await skeleton.waitFor();
 while(!release)await new Promise(r=>setTimeout(r,20));release();release=undefined;
 await solver.locator('math').waitFor();await skeleton.waitFor({state:'hidden'});assert.equal(attempt,2);assert.deepEqual(errors,[]);
 console.log('PASS',role,reducedMotion,'real nested solver delayed skeleton; local back; 503 retry; math ready');
 }finally{await context.close();}}
 }finally{await browser.close();await fixture.close();}
});
