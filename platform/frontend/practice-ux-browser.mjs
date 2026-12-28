import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const track={exam:'ЕГЭ (профильный уровень)',subject:'Математика'},other={exam:'ОГЭ',subject:'Математика'};
const topic='Финансовая грамотность',subtopic='Оптимизация',bank={id:'synthetic-bank',title:'Тестовый банк'};
const synthetic={...track,id:'aabbccdd-1111-2222-3333-444455556666',revision:1,sourceId:'synthetic-ux',number:16,topic,subtopic,banks:[{bankId:bank.id,title:bank.title,sourceRef:null,year:null}],statement:[{type:'text',text:'Завод выпустил x тысяч единиц продукции. Годовые затраты описываются функцией'},{type:'math',latex:'0,5x^2+2x+6',display:true},{type:'text',text:'млн рублей. Найдите наибольшую прибыль при заданной цене.'}],answerKind:'exact',choices:[]};
const catalog={tracks:[track,other],banks:[bank],topics:[{...track,number:16,topic,subtopic,count:16},{...track,number:17,topic:'Геометрия',subtopic:'',count:8},{...other,number:6,topic:'Вычисления',subtopic:'',count:8}],difficulties:['1','2'],variantCollections:[],skillCategories:[]};
const themes=['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite'];
const json=(r,body)=>r.fulfill({contentType:'application/json',body:JSON.stringify(body)});
const dir=process.env.TAS_PRACTICE_UX_SCREENSHOTS;
const save=async(page,name)=>{if(dir){await mkdir(dir,{recursive:true});await page.screenshot({path:join(dir,name+'.png'),animations:'disabled'});}};
async function metrics(root){return root.evaluate(el=>{const box=x=>x.getBoundingClientRect();const card=el.querySelector('[data-practice-task]'),bar=el.querySelector('.practice-toolbar'),select=el.querySelector('.practice-number-select>.tas-select'),tabs=el.querySelector('.practice-tabs'),popup=el.querySelector('.practice-filter-panel');const pick=x=>x&&({x:box(x).x,right:box(x).right,top:box(x).top,bottom:box(x).bottom,height:box(x).height});return {width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,first:box(card).top-box(el).top,bar:pick(bar),tabs:pick(tabs),popup:pick(popup),bg:getComputedStyle(card).backgroundColor,bgImage:getComputedStyle(card).backgroundImage,selectBorder:getComputedStyle(select).borderTopWidth,selectPadding:getComputedStyle(select).paddingTop,triggerHeight:box(select.querySelector('button')).height,buttons:[...el.querySelectorAll('.practice-toolbar button,.practice-tabs [role=tab]')].filter(n=>n.getClientRects().length&&n.getBoundingClientRect().width>1).map(n=>({label:n.getAttribute('aria-label')||n.textContent,width:box(n).width,height:box(n).height}))};});}
async function assertGeometry(root,width,open=false){const m=await metrics(root);assert.equal(m.scroll,m.width,JSON.stringify(m));assert.equal(m.selectBorder,'0px');assert.equal(m.selectPadding,'0px');assert.equal(m.bgImage,'none');assert.ok(/^rgb\(/.test(m.bg),m.bg);assert.ok(m.triggerHeight>=44);if(width>=1440){assert.ok(m.first<=260,`First card too low: ${m.first}`);assert.ok(m.bar.height<=50,`Toolbar wrapped: ${m.bar.height}`);}if(open){assert.ok(m.popup&&m.popup.x>=0&&m.popup.right<=width,JSON.stringify(m.popup));}assert.ok(m.buttons.every(b=>b.height>=44&&b.width>=44),JSON.stringify(m.buttons));return m;}

test('actual teacher/student Practice entrypoints: compact filters, source taxonomy, search, reset, keyboard and 12 palettes', {timeout:300000},async()=>{
 const fixture=await makeIntegrationFixture(),browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 for(const role of ['teacher','student']){
 const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 try{
 await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
 const errors=[],queries=[];
 await context.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();
  if(u.pathname.endsWith('/practice/catalog'))return json(r,catalog);
  if(u.pathname.endsWith('/practice/tasks')){queries.push(Object.fromEntries(u.searchParams));return json(r,{items:[synthetic],total:16,offset:Number(u.searchParams.get('offset'))||0,limit:10});}
  if(u.pathname.endsWith('/practice/tasks/'+synthetic.id+'/solution'))return json(r,{answer:{kind:'exact',accepted:['18']},solutions:[{title:'Разбор',blocks:[{type:'text',text:'Проверьте вершину параболы.'}]}]});
  if(u.pathname.endsWith('/practice/tasks/'+synthetic.id))return json(r,synthetic);
  if(r.request().method()==='POST'&&/\/practice\//.test(u.pathname))return r.fulfill({status:403,body:'forbidden in fixture'});
  return r.continue();});
 const page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(fixture.url+role+'.html'+(role==='teacher'?'?tas-view=practice':''));
 if(role==='teacher'){const retry=page.getByRole('button',{name:'Повторить'}).first();await Promise.race([retry.waitFor().catch(()=>{}),page.locator('[data-practice-role]').waitFor().catch(()=>{})]);if(await retry.isVisible())await retry.click();}
 if(role==='student'){const nav=page.locator('[data-cabinet-nav=practice]');await nav.waitFor({state:'attached'});if(!await nav.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await nav.click();}
 const root=page.locator('[data-practice-role='+role+']');await root.getByRole('tab',{name:'Банк задач'}).click();await root.locator('[data-practice-task]').waitFor();
 const filter=root.locator('.practice-filter-toggle');assert.equal(await root.locator('.practice-filter-panel').count(),0);
 await root.getByRole('combobox',{name:'Номер задачи'}).click();await page.getByRole('option',{name:'№ 16 · Финансовая грамотность',exact:true}).click();await root.locator('[data-practice-task]').waitFor();
 for(const width of [2048,1440,768,390,320]){await page.setViewportSize({width,height:900});await page.evaluate(()=>document.fonts.ready);await assertGeometry(root,width);await save(page,role+'-'+width+'-bank');await filter.click();await root.locator('.practice-filter-panel').waitFor();await assertGeometry(root,width,true);await save(page,role+'-'+width+'-filters');await page.keyboard.press('Escape');await root.locator('.practice-filter-panel').waitFor({state:'hidden'});assert.equal(await filter.evaluate(el=>el===document.activeElement),true);}
 await page.setViewportSize({width:1440,height:900});await filter.click();await root.getByRole('combobox',{name:'Тема и подтема'}).click();await page.getByRole('option',{name:topic+' · '+subtopic,exact:true}).click();await root.getByRole('combobox',{name:'Банк задач'}).click();await page.getByRole('option',{name:bank.title,exact:true}).click();await root.getByRole('combobox',{name:'Сложность'}).click();await page.getByRole('option',{name:'Уровень 2',exact:true}).click();await root.locator('[data-practice-task]').waitFor();assert.equal(await root.locator('.practice-filter-count').textContent(),'3');assert.equal(queries.at(-1).difficulty,'2');assert.equal(queries.at(-1).bankId,bank.id);assert.equal(queries.at(-1).subtopic,subtopic);await root.getByRole('button',{name:'Сбросить'}).click();await root.locator('[data-practice-task]').waitFor();assert.equal(await root.locator('.practice-filter-count').count(),0);assert.ok(!('topic'in queries.at(-1)));await root.getByRole('button',{name:'Готово'}).click();
 const search=root.getByRole('searchbox',{name:'Поиск задачи'});await search.fill('завод');await search.press('Enter');await root.locator('[data-practice-task]').waitFor();assert.equal(queries.at(-1).search,'завод');await root.getByRole('button',{name:'Далее'}).click();await root.locator('[data-practice-task]').waitFor();assert.equal(queries.at(-1).offset,'10');
 await root.locator('[data-practice-task]').getByRole('button',{name:'Ответ',exact:true}).click();await root.getByText('18',{exact:true}).waitFor();await root.locator('[data-practice-task]').getByRole('button',{name:'Решение',exact:true}).click();await root.getByText('Проверьте вершину параболы.',{exact:true}).waitFor();assert.equal(await root.locator('[data-practice-task] math').count(),1);
 for(const theme of themes){const frame=page.locator('[data-tas-appearance]');if(await frame.getAttribute('data-theme-id')!==theme){await page.getByRole('button',{name:'Оформление',exact:true}).click();const modal=page.getByRole('dialog',{name:'Оформление'});await modal.waitFor();await chooseSelect(modal.getByRole('combobox',{name:'Цветовая тема'}),theme);await modal.getByRole('button',{name:'Готово'}).click();await modal.waitFor({state:'hidden'});}await assertGeometry(root,1440);await save(page,role+'-theme-'+theme);}
 await root.locator('[data-practice-task]').getByRole('button',{name:'Добавить похожую в конструктор'}).click();await root.getByText('Твой вариант',{exact:true}).waitFor();await save(page,role+'-constructor');assert.equal(await root.getByRole('button',{name:'Создать вариант'}).isEnabled(),true);assert.deepEqual(errors,[]);console.log('PASS',role,'2048/1440/768/390/320, all 12 themes, exact filters/search/pagination, reveal and add-to-variant');
 }finally{await context.close();}}
 }finally{await browser.close();await fixture.close();}
});
