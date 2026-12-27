import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const track={exam:'ОГЭ',subject:'Информатика'},topic='Поиск информации в Интернете',skillId='aabbccdd-1111-2222-3333-444455556667',id='aabbccdd-1111-2222-3333-444455556666';
const txt=text=>({type:'text',text}),math={type:'math',latex:'x^2',display:false};
const statement=['Запросы выполнялись в сети Интернет.','Запрос — найдено страниц (в тысячах):','Крейсер | Линкор — 3700','Крейсер & Линкор — 400','Линкор — 1800','Сколько страниц найдено по запросу Крейсер?'];
const task={...track,id,revision:1,sourceId:'synthetic-text-boundaries',number:8,topic,subtopic:'',banks:[],statement:statement.map(txt),answerKind:'exact',choices:[]};
const solution=[txt('Решение: отдельный абзац.'),txt('Вторая строка.\n'),txt('Явный перенос сохранён.'),txt('Пусть '),math,txt(' — выражение.')];
const theory=[txt('Теория: отдельный абзац.'),txt('Список запросов.'),txt('\nЯвный перенос.'),txt('Обозначим '),math,txt(' следующим образом.')];
const skill={...track,id:skillId,title:'Синтетический навык',category:'Навык поиска',taskCount:0};
const json=(r,body)=>r.fulfill({contentType:'application/json',body:JSON.stringify(body)});
test('shared plain blocks have separate visual rows in bank, answer, solution and theory, both cabinets at 4 widths', {timeout:300000},async()=>{
 const fixture=await makeIntegrationFixture(),browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  for(const role of ['teacher','student'])for(const width of [1440,768,390,320]){
   const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
   try{
    await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
    const errors=[],writes=[];
    await context.route('**/*',async r=>{
     const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();
     if(r.request().method()==='POST'&&/\/practice\//.test(u.pathname)){writes.push(u.pathname);return r.fulfill({status:403,body:'forbidden in fixture'});}
     if(u.pathname.endsWith('/practice/catalog'))return json(r,{tracks:[track],banks:[],topics:[{...track,number:8,topic,subtopic:'',count:1}],difficulties:[],variantCollections:[],skillCategories:[{...track,category:skill.category,count:1}]});
     if(u.pathname.endsWith('/practice/tasks'))return json(r,{items:[task],total:1,offset:0,limit:10});
     if(u.pathname.endsWith('/practice/tasks/'+id+'/solution'))return json(r,{answer:{kind:'exact',accepted:['2300']},solutions:[{title:'Разбор',blocks:solution}]});
     if(u.pathname.endsWith('/practice/tasks/'+id))return json(r,task);
     if(u.pathname.endsWith('/practice/skills'))return json(r,{items:[skill],total:1,offset:0,limit:20});
     if(u.pathname.endsWith('/practice/skills/'+skillId))return json(r,{...skill,theory,tasks:[],practiceTasks:[]});
     return r.continue();
    });
    const page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
    await page.goto(fixture.url+role+'.html'+(role==='teacher'?'?tas-view=practice':''));
    if(role==='teacher'){const retry=page.getByRole('button',{name:'Повторить'}).first();await Promise.race([retry.waitFor().catch(()=>{}),page.locator('[data-practice-role]').waitFor().catch(()=>{})]);if(await retry.isVisible())await retry.click();}
    if(role==='student'){const nav=page.locator('[data-cabinet-nav=practice]');await nav.waitFor({state:'attached'});if(!await nav.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await nav.click();}
    const root=page.locator('[data-practice-role='+role+']');await root.getByRole('tab',{name:'Банк задач'}).click();const card=root.locator('[data-practice-task='+id+']');await card.waitFor();
    const block=card.getByText(statement[0],{exact:true}).locator('..');
    const result=await block.evaluate(el=>{
     const children=[...el.querySelectorAll(':scope>span')];
     return {text:el.textContent,visible:el.innerText,rows:children.map(s=>{const t=s.firstChild,at=t.textContent.search(/\S/),r=document.createRange();r.setStart(t,at);r.setEnd(t,at+1);return r.getBoundingClientRect().top;})};
    });
    assert.equal(result.text,statement.join('\n'));assert.equal(result.visible,statement.join('\n'));assert.ok(result.rows.every((y,i)=>i===0||y>result.rows[i-1]+5),'separate actual line boxes');
    await card.getByRole('button',{name:'Ответ',exact:true}).click();await card.getByText('2300',{exact:true}).waitFor();await card.getByRole('button',{name:'Решение',exact:true}).click();
    const sol=card.getByText('Решение: отдельный абзац.',{exact:true}).locator('..');await sol.waitFor();
    assert.equal(await sol.textContent(),'Решение: отдельный абзац.\nВторая строка.\nЯвный перенос сохранён.\nПусть x2 — выражение.');
    assert.equal(await sol.locator('math').count(),1);
    // Prefix break is only for adjacent plain text; inline math surrounding spans stay unchanged.
    assert.deepEqual(await sol.locator(':scope>span').evaluateAll(xs=>xs.map(x=>x.textContent)),['Решение: отдельный абзац.','\nВторая строка.\n','Явный перенос сохранён.','\nПусть ','x2',' — выражение.']);
    if(process.env.TAS_BOUNDARY_SCREENSHOTS&&(width===320||width===1440))await page.screenshot({path:process.env.TAS_BOUNDARY_SCREENSHOTS+'/'+role+'-'+width+'-bank.png'});
    await root.getByRole('tab',{name:'Навыки'}).click();await root.getByRole('button',{name:'Открыть',exact:true}).click();const th=root.getByText('Теория: отдельный абзац.',{exact:true}).locator('..');await th.waitFor();assert.equal(await th.textContent(),'Теория: отдельный абзац.\nСписок запросов.\nЯвный перенос.\nОбозначим x2 следующим образом.');assert.equal(await th.locator('math').count(),1);
    if(process.env.TAS_BOUNDARY_SCREENSHOTS&&(width===320||width===1440))await page.screenshot({path:process.env.TAS_BOUNDARY_SCREENSHOTS+'/'+role+'-'+width+'-skill.png'});
    const metric=await page.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth}));assert.ok(metric.scroll<=width+1&&metric.body<=width+1);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
    console.log('PASS',role,width,{rows:result.rows.length,solution:true,theory:true,metric});
   }finally{await context.close();}
  }
 }finally{await browser.close();await fixture.close();}
});
