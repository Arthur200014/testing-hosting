// Actual teacher/student cabinet entrypoints, exact staged manifest and three synthetic source banks.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture,teacherPassword,programId,dimensions} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),screens=process.env.TAS_BROWSER_ARTIFACTS&&join(process.env.TAS_BROWSER_ARTIFACTS,'bank-union');
if(screens)await mkdir(screens,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||process.env.CHROMIUM_PATH||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const EGE='ЕГЭ (профильный уровень)',OGE='ОГЭ',subject='Математика',topic='Финансовая грамотность';
const banks=[{id:'bank-a',title:'Банк Альфа'},{id:'bank-b',title:'Банк Бета'},{id:'bank-c',title:'Банк Гамма'}],ids=banks.map(b=>b.id);
const A=ids[0],B=ids[1],C=ids[2];
const guid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const refs=sourceIds=>sourceIds.map(id=>({bankId:id,title:banks.find(b=>b.id===id).title,sourceRef:null,year:null}));
function task(i,sourceIds,opts={}){return {id:guid(i),revision:1,exam:EGE,subject,sourceId:'QA-'+i,number:16,topic,subtopic:'Базовые задачи',familyId:null,difficulty:i%2?'1':'2',banks:refs(sourceIds),statement:[{type:'text',text:`Задача ${i}: ${i%3===0?'маркер':'пример'} ${i}+2`}],answerKind:'exact',choices:[],...opts};}
const tasks=[...Array.from({length:6},(_,i)=>task(i+1,[A])),...Array.from({length:6},(_,i)=>task(i+7,[B])),task(13,[A,B]),task(14,[A,B]),task(15,[C]),task(16,[C]),task(17,[]),task(18,[A],{number:17,topic:'Геометрия'}),task(19,[B],{subject:'Информатика',topic:'Алгоритмы'})];
function kit(base,stim,source){return Array.from({length:5},(_,i)=>task(base+i,source(i),{exam:OGE,number:i+1,topic:'Шины',subtopic:null,difficulty:'2',provider:'qa-provider',stimulusId:stim,stimulusPosition:i+1,familyId:stim,statement:[{type:'text',text:'Общее условие: поездка.'},{type:'text',text:'Вопрос '+(i+1)}]}));}
const mixed=kit(101,'qa-mixed',i=>i<3?[A]:[B]),onlyC=kit(201,'qa-c',()=>[C]);tasks.push(...mixed,...onlyC);
const topicsByKey=new Map();for(const t of tasks){const key=JSON.stringify([t.exam,t.subject,t.number,t.topic,t.subtopic]);const row=topicsByKey.get(key)||{exam:t.exam,subject:t.subject,number:t.number,topic:t.topic,subtopic:t.subtopic,count:0};row.count++;topicsByKey.set(key,row);}
const catalog={tracks:[{exam:EGE,subject},{exam:OGE,subject},{exam:EGE,subject:'Информатика'}],banks,topics:[...topicsByKey.values()],difficulties:['1','2'],variantCollections:[],skillCategories:[]};
const egeRows=tasks.filter(t=>t.exam===EGE&&t.subject===subject&&t.number===16);
const stored=[{id:guid(500),programId,title:'Тестовый набор',prompt:'Состав',structured:true,isCurrent:true,canEdit:true,items:[{taskId:guid(1),revision:1,maxPoints:1}],policy:{allowLate:true,allowResubmission:false,reveal:'afterGrading'},createdAt:'2026-12-27T18:00:00Z'}];
const variants=ids.map((bankId,i)=>({id:guid(901+i),exam:EGE,subject,title:'Вариант '+banks[i].title,bankId,year:null,difficulty:'2',taskCount:1,personal:false,minutes:null,collectionId:null,collectionTitle:null,tasks:[{id:guid(i?7:1),revision:1}]}));
const reads=[],creates=[],errors=[];
const norm=values=>[...new Set(values.filter(Boolean))].sort();
const getBanks=u=>norm([...u.searchParams.getAll('bankIds'),...u.searchParams.getAll('bankId')]);
const accepts=(t,selected)=>!selected.length||t.banks.some(b=>selected.includes(b.bankId));
const nameOf=(id)=>banks.find(b=>b.id===id).title;
const lower=s=>String(s??'').toLocaleLowerCase('ru');
const pageOf=(rows,u)=>{const offset=Number(u.searchParams.get('offset'))||0,limit=Number(u.searchParams.get('limit'))||30;return {items:rows.slice(offset,offset+limit),offset,limit,total:rows.length};};
const json=(r,body,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
function rowsFor(u){const get=k=>u.searchParams.get(k),selected=getBanks(u);return tasks.filter(t=>accepts(t,selected)&&(!get('exam')||t.exam===get('exam'))&&(!get('subject')||t.subject===get('subject'))&&(!get('number')||t.number===Number(get('number')))&&(!get('topic')||t.topic===get('topic'))&&(!get('subtopic')||t.subtopic===get('subtopic'))&&(!get('difficulty')||t.difficulty===get('difficulty'))&&(!get('search')||lower(t.sourceId+' '+JSON.stringify(t.statement)).includes(lower(get('search'))))&&(!get('provider')||t.provider===get('provider'))&&(!get('stimulusId')||t.stimulusId===get('stimulusId')));}
async function newContext(role){
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 if(role==='student')await ctx.addCookies([{name:'qa_student',value:'1',url:fixture.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),path=u.pathname,method=r.request().method();if(u.origin!==fixture.origin)return r.abort();
  if(path.endsWith('/practice/catalog')){const selected=getBanks(u);reads.push({role,kind:'catalog',selected,query:Object.fromEntries(u.searchParams),raw:u.searchParams.getAll('bankIds')});const filtered=new Map();for(const t of tasks.filter(t=>accepts(t,selected))){const key=JSON.stringify([t.exam,t.subject,t.number,t.topic,t.subtopic]);filtered.set(key,(filtered.get(key)||0)+1);}return json(r,{...catalog,topics:catalog.topics.flatMap(t=>{const key=JSON.stringify([t.exam,t.subject,t.number,t.topic,t.subtopic]),count=filtered.get(key)||0;return count?[{...t,count}]:[];})});}
  if(path.endsWith('/practice/bank-availability')){
   const allUrl=new URL(u);allUrl.searchParams.delete('bankIds');allUrl.searchParams.delete('bankId');const all=rowsFor(allUrl),selected=rowsFor(u);
   const scoped=banks.map(b=>({...b,groupId:b.id,count:all.filter(t=>t.banks.some(x=>x.bankId===b.id)).length})).filter(b=>b.count>0);
   return json(r,{exam:u.searchParams.get('exam'),subject:u.searchParams.get('subject'),total:all.length,selectedTotal:selected.length,banks:scoped,groups:scoped.map(b=>({id:b.id,title:b.title,count:b.count,bankIds:[b.id]})),relatedSource:null});
  }
  if(path.endsWith('/practice/tasks')){
   const selected=getBanks(u),result=rowsFor(u);reads.push({role,kind:'tasks',selected,query:Object.fromEntries(u.searchParams),total:result.length,raw:u.searchParams.getAll('bankIds')});
   if(u.searchParams.has('stimulusId')&&(result.length!==5||result.some((t,i)=>t.number!==i+1)))return json(r,{code:'linked_group_unavailable'},409);
   return json(r,pageOf(result,u));
  }
  if(path.endsWith('/practice/variants')&&method==='GET'){
   const selected=getBanks(u),result=variants.filter(v=>(!selected.length||selected.includes(v.bankId))&&(!u.searchParams.get('exam')||v.exam===u.searchParams.get('exam'))&&(!u.searchParams.get('subject')||v.subject===u.searchParams.get('subject')));reads.push({role,kind:'variants',selected,query:Object.fromEntries(u.searchParams),raw:u.searchParams.getAll('bankIds')});return json(r,pageOf(result,u));
  }
  if(path.endsWith('/practice/variants')&&method==='POST'){
   const body=r.request().postDataJSON();const selected=norm([...(body.bankIds||[]),body.bankId]);const picks=[];
   if(body.exam===OGE&&body.selections.filter(x=>x.number<=5).length>1){
    const group=[mixed,onlyC].find(group=>group.every(t=>accepts(t,selected)&&(!body.difficulty||t.difficulty===body.difficulty)));
    if(!group)return json(r,{code:'insufficient_stimulus_group',reason:'no_compatible_family',numbers:[1,2,3,4,5]},409);
    for(const s of body.selections)picks.push(...group.filter(t=>t.number===s.number).slice(0,s.count));
   }else for(const s of body.selections){const pool=tasks.filter(t=>t.exam===body.exam&&t.subject===body.subject&&t.number===s.number&&(!s.topic||t.topic===s.topic)&&(!s.subtopic||t.subtopic===s.subtopic)&&accepts(t,selected)&&(!body.difficulty||t.difficulty===body.difficulty)&&!picks.some(x=>x.id===t.id));if(pool.length<s.count)return json(r,{code:'insufficient_tasks'},409);picks.push(...pool.slice(0,s.count));}
   creates.push({role,body,selected,picks:picks.map(t=>t.id)});const result={id:body.id,exam:body.exam,subject:body.subject,title:body.title,bankId:selected.length===1?selected[0]:null,difficulty:body.difficulty||null,taskCount:picks.length,year:null,personal:true,minutes:body.minutes||null,collectionId:null,collectionTitle:null,tasks:picks.map(t=>({id:t.id,revision:t.revision}))};variants.push(result);return json(r,result,201);
  }
  const v=variants.find(v=>path.endsWith('/practice/variants/'+v.id));if(v)return json(r,v);
  const t=tasks.find(t=>path.endsWith('/practice/tasks/'+t.id));if(t)return json(r,t);
  if(path.endsWith('/teacher/homework/native/tasks')&&method==='GET')return json(r,stored);
  return r.continue();
 });
 const p=await ctx.newPage();p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(String(e)));return {ctx,p};
}
const bankGroup=root=>root.getByRole('group',{name:'Банки задач',exact:true});
async function openFilters(root,kind='practice'){
 const button=kind==='practice'?root.locator('.practice-filter-toggle'):root.locator('.tse-filter>button');
 if(!await bankGroup(root).isVisible())await button.click();await bankGroup(root).waitFor();return button;
}
async function selection(root,selected){const g=bankGroup(root),grouped=await g.locator('.tse-grouped-banks').count()||await g.getAttribute('class')==='tse-grouped-banks';if(grouped){for(const id of ids){const b=g.locator('[data-tas-set-bank-group="'+id+'"]');if(selected.includes(id)||await b.count())assert.equal(await b.getAttribute('aria-pressed'),String(selected.includes(id)),id+' grouped checked mismatch');}}else for(const id of ids){const c=g.getByRole('checkbox',{name:nameOf(id),exact:true});assert.equal(await c.isChecked(),selected.includes(id),id+' checked mismatch');}assert.equal(await g.getByRole('button',{name:/^Все банки/}).getAttribute('aria-pressed'),String(selected.length===0));}
async function change(root,id,on){const g=bankGroup(root),grouped=await g.getAttribute('class')==='tse-grouped-banks';if(grouped){const b=g.locator('[data-tas-set-bank-group="'+id+'"]');await b.waitFor({state:'attached'});if(!await b.isVisible()){const details=g.locator('.tse-kit-extra-banks');if(await details.count())await details.locator('summary').click();}if((await b.getAttribute('aria-pressed')==='true')!==on)await b.click();if(on||await b.count())assert.equal(await b.getAttribute('aria-pressed'),String(on));return;}const box=g.getByRole('checkbox',{name:nameOf(id),exact:true});if(await box.isChecked()!==on)await box.click();assert.equal(await box.isChecked(),on);}
async function resetBanks(root){const g=bankGroup(root);await g.getByRole('button',{name:/^Все банки/}).click();await selection(root,[]);}
async function stable(p){await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});}
async function checkBank(p,root,expected,offset=0,pageSize=10){
 const cards=root.locator('[data-practice-task]'),expectedIds=expected.slice(offset,offset+pageSize).map(t=>t.id);
 await p.waitForFunction(({expectedIds})=>JSON.stringify([...document.querySelectorAll('[data-practice-task]')].map(e=>e.getAttribute('data-practice-task')))===JSON.stringify(expectedIds),{expectedIds});
 if(expected.length)assert.equal(await root.locator('.practice-result-count').innerText(),'Найдено: '+expected.length);
 assert.equal(new Set(await cards.evaluateAll(els=>els.map(e=>e.getAttribute('data-practice-task')))).size,expectedIds.length);
}
function last(role,kind='tasks'){return reads.filter(x=>x.role===role&&x.kind===kind).at(-1);}
async function expectQuery(role,selected,optional={},kind='tasks'){
 const until=Date.now()+10000;for(;;){const x=kind==='tasks'&&optional.provider===undefined?reads.filter(r=>r.role===role&&r.kind===kind&&!r.query.provider).at(-1):last(role,kind);if(x&&JSON.stringify(x.selected)===JSON.stringify(norm(selected))&&Object.entries(optional).every(([k,v])=>String(x.query[k]??'')===String(v??''))){assert.deepEqual(norm(x.raw),norm(selected),'new UI used old scalar bankId');assert.equal(x.raw.length,norm(selected).length,'duplicate source IDs in query');return x;}if(Date.now()>until)throw Error('Missing union query '+JSON.stringify({role,selected,optional,last:x}));await new Promise(r=>setTimeout(r,25));}
}
async function shot(p,n){if(screens){await stable(p);await p.screenshot({path:join(screens,n+'.png'),animations:'disabled'});}}
async function compact(p,root,kind){await stable(p);const g=bankGroup(root),box=await g.boundingBox();assert.ok(box&&box.x>=-1&&box.x+box.width<=await p.evaluate(()=>innerWidth)+1,'bank selector overflows');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));if(kind==='practice')assert.equal(await root.locator('.practice-filter-toggle').count(),1,'filter controls duplicated');}
async function loginTeacher(p){await p.goto(fixture.url+'teacher.html');const retry=p.getByRole('button',{name:'Повторить',exact:true});if(await p.getByRole('heading',{name:'Не удалось восстановить вход'}).isVisible().catch(()=>false))await retry.click();else await Promise.race([p.getByLabel('Почта преподавателя',{exact:true}).waitFor(),retry.waitFor().then(()=>retry.click())]);await p.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.invalid');await p.getByLabel('Пароль',{exact:true}).fill(teacherPassword);await p.getByRole('button',{name:'Войти',exact:true}).click();await chooseSelect(p.getByRole('combobox',{name:'Выберите кабинет'}),'north');await p.getByRole('button',{name:'Войти',exact:true}).click();await p.locator('[data-cabinet-role=teacher]').waitFor();}
async function practice(role,p){
 await p.locator('[data-cabinet-nav=practice]').click();const root=p.locator('[data-practice-role='+role+']');
 await root.getByRole('combobox',{name:'Предмет и экзамен'}).click();await p.getByRole('option',{name:EGE+' · '+subject,exact:true}).click();
 await root.getByRole('tab',{name:'Банк задач'}).click();await root.getByRole('combobox',{name:'Номер задачи'}).click();await p.getByRole('option',{name:'№ 16 · '+topic,exact:true}).click();
 await checkBank(p,root,egeRows);assert.equal(await bankGroup(root).count(),0,'filters should be hidden until opened');await openFilters(root);await selection(root,[]);
 await change(root,A,true);await expectQuery(role,[A],{number:16});await checkBank(p,root,egeRows.filter(t=>accepts(t,[A])));
 await change(root,B,true);await selection(root,[A,B]);await expectQuery(role,[A,B],{number:16});const union=egeRows.filter(t=>accepts(t,[A,B]));await checkBank(p,root,union);await shot(p,role+'-two-banks');
 await root.getByRole('button',{name:'Готово',exact:true}).click();await root.getByRole('button',{name:'Далее',exact:true}).click();await expectQuery(role,[A,B],{offset:10});await checkBank(p,root,union,10);
 await openFilters(root);await change(root,A,false);await expectQuery(role,[B],{offset:0});await checkBank(p,root,egeRows.filter(t=>accepts(t,[B])));
 await change(root,A,true);await change(root,C,true);await expectQuery(role,ids,{offset:0});await checkBank(p,root,egeRows.filter(t=>accepts(t,ids)));assert.equal(await root.locator('.practice-result-count').innerText(),'Найдено: 16','explicit all source checkboxes excludes source-less task');
 await resetBanks(root);await expectQuery(role,[],{offset:0});await checkBank(p,root,egeRows);
 await change(root,A,true);await change(root,B,true);await root.getByRole('combobox',{name:'Сложность'}).click();await p.getByRole('option',{name:'Уровень 2',exact:true}).click();await root.getByRole('button',{name:'Готово',exact:true}).click();
 const search=root.getByRole('searchbox',{name:'Поиск задачи'});await search.fill('маркер');await search.press('Enter');await expectQuery(role,[A,B],{difficulty:2,search:'маркер',number:16});await checkBank(p,root,union.filter(t=>t.difficulty==='2'&&lower(JSON.stringify(t.statement)).includes('маркер')));
 await openFilters(root);await root.getByRole('button',{name:'Сбросить',exact:true}).click();await selection(root,[]);await root.getByRole('button',{name:'Готово',exact:true}).click();await search.fill('');await search.press('Enter');await checkBank(p,root,egeRows);
 await openFilters(root);await change(root,A,true);await change(root,B,true);await selection(root,[A,B]);await compact(p,root,'practice');await root.getByRole('button',{name:'Готово',exact:true}).click();
 await root.getByRole('tab',{name:'Варианты',exact:true}).click();await expectQuery(role,[A,B],{},'variants');await root.getByRole('heading',{name:'Вариант Банк Альфа'}).waitFor();assert.equal(await root.getByRole('heading',{name:'Вариант Банк Бета'}).count(),1);assert.equal(await root.getByRole('heading',{name:'Вариант Банк Гамма'}).count(),0);
 await root.getByRole('tab',{name:'Конструктор',exact:true}).click();await openFilters(root);await selection(root,[A,B]);await change(root,B,false);await expectQuery(role,[A],{},'catalog');await root.getByRole('button',{name:'Готово',exact:true}).click();const row=root.locator('[data-practice-number="16"]');
 const add=row.getByRole('button',{name:/^Добавить № 16/}).first();for(let i=0;i<8;i++)await add.click();await add.waitFor();await p.waitForFunction(()=>[...document.querySelectorAll('[data-practice-number="16"] button')].some(b=>b.getAttribute('aria-label')?.startsWith('Добавить № 16')&&b.disabled));
 await openFilters(root);await change(root,B,true);await expectQuery(role,[A,B],{},'catalog');await root.getByRole('button',{name:'Готово',exact:true}).click();await add.click();await root.getByRole('textbox',{name:'Название'}).fill('Смешанный вариант');
 await openFilters(root);await change(root,B,false);await change(root,B,true);await root.getByRole('button',{name:'Готово',exact:true}).click();assert.equal(await root.getByRole('textbox',{name:'Название'}).inputValue(),'Смешанный вариант');
 await root.getByRole('button',{name:'Создать вариант',exact:true}).click();await root.getByRole('heading',{name:'Смешанный вариант',exact:true}).waitFor();const generated=creates.at(-1);assert.deepEqual(norm(generated.body.bankIds||[]),[A,B]);assert.equal(generated.body.bankIds.length,2);assert.equal(generated.picks.length,9);assert.equal(new Set(generated.picks).size,9);assert.ok(generated.picks.some(id=>tasks.find(t=>t.id===id).banks.some(b=>b.bankId===A))&&generated.picks.some(id=>tasks.find(t=>t.id===id).banks.some(b=>b.bankId===B)));
 await root.getByRole('button',{name:'← К вариантам',exact:true}).click();await root.getByRole('tab',{name:'Банк задач'}).click();await checkBank(p,root,union);
 for(const width of [390,320]){await p.setViewportSize({width,height:844});await openFilters(root);await selection(root,[A,B]);await compact(p,root,'practice');const panel=root.locator('.practice-filter-panel');assert.ok(await panel.evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight+1));await root.getByRole('button',{name:'Готово',exact:true}).scrollIntoViewIfNeeded();assert.ok(await root.getByRole('button',{name:'Готово',exact:true}).evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+1}));await panel.evaluate(e=>e.scrollTop=0);await shot(p,role+'-mobile-'+width);await p.keyboard.press('Escape');await bankGroup(root).waitFor({state:'hidden'});}
 await p.setViewportSize({width:1440,height:900});
 for(const theme of ['pearl','graphite']){await p.getByRole('button',{name:'Оформление',exact:true}).click();const d=p.getByRole('dialog',{name:'Оформление'});await chooseSelect(d.getByRole('combobox',{name:'Цветовая тема'}),theme);await d.getByRole('button',{name:'Готово'}).click();await d.waitFor({state:'hidden'});await openFilters(root);await compact(p,root,'practice');await selection(root,[A,B]);await shot(p,role+'-theme-'+theme);await p.keyboard.press('Escape');await bankGroup(root).waitFor({state:'hidden'});}
 await root.getByRole('tab',{name:'Конструктор',exact:true}).click();await root.getByRole('button',{name:'Очистить',exact:true}).click();
 console.log('PASS',role,'practice union OR/AND, all/unbanked, page reset, variants, constructor, persistence, mobile, themes');
}
async function teacherSaved(p){
 await p.locator('[data-cabinet-nav=homework]').click();const root=p.locator('[data-tas-react-teacher-homework]'),editor=p.locator('[data-tas-saved-set-workspace]');await root.locator('[data-tas-saved-set]').first().waitFor();
 async function newEditor(title){await root.getByRole('button',{name:/Создать набор/}).first().click();await editor.getByRole('heading',{name:'Выберите задания по номерам'}).waitFor();await editor.getByRole('textbox',{name:'Название набора'}).fill(title);}
 async function closeEditor(){await editor.getByRole('button',{name:'К наборам',exact:true}).click();const discard=editor.getByRole('button',{name:'Выйти без сохранения',exact:true});if(await discard.isVisible())await discard.click();await editor.waitFor({state:'hidden'});}
 await newEditor('Смешанная домашка');await openFilters(editor,'saved');await selection(editor,[]);await change(editor,A,true);await change(editor,B,true);await selection(editor,[A,B]);await p.keyboard.press('Escape');await bankGroup(editor).waitFor({state:'hidden'});
 const row=editor.locator('[data-tas-set-topic="16"]');for(let i=0;i<9;i++)await row.getByRole('button',{name:'Добавить № 16'}).click();await editor.getByRole('button',{name:'Подобрать задачи (9)'}).click();await editor.locator('[data-tas-set-selected-unit]').first().waitFor();assert.equal(await editor.getByRole('textbox',{name:'Название набора'}).inputValue(),'Смешанная домашка');const generated=creates.at(-1);assert.deepEqual(norm(generated.body.bankIds||[]),[A,B]);assert.equal(generated.body.bankIds.length,2);assert.equal(generated.picks.length,9);assert.equal(new Set(generated.picks).size,9);assert.equal(await editor.locator('[data-tas-set-selected-unit]').count(),9);
 await editor.getByRole('button',{name:'Выбрать вручную'}).click();await editor.locator('[data-tas-set-manual-number="16"]').click();await editor.locator('[data-tas-set-bank-task]').first().waitFor();await expectQuery('teacher',[A,B],{number:16,limit:8});await openFilters(editor,'saved');await selection(editor,[A,B]);await p.keyboard.press('Escape');await bankGroup(editor).waitFor({state:'hidden'});
 await editor.getByRole('button',{name:'Следующая страница банка'}).click();await expectQuery('teacher',[A,B],{offset:8});await editor.locator('[data-tas-set-bank-task]').first().waitFor();await openFilters(editor,'saved');await change(editor,A,false);await expectQuery('teacher',[B],{offset:0});await resetBanks(editor);await expectQuery('teacher',[],{offset:0});await p.keyboard.press('Escape');await bankGroup(editor).waitFor({state:'hidden'});
 assert.equal(await editor.getByRole('textbox',{name:'Название набора'}).inputValue(),'Смешанная домашка');await editor.getByRole('button',{name:'Состав (9)',exact:true}).click();assert.equal(await editor.locator('[data-tas-set-selected-unit]').count(),9);await closeEditor();
 await newEditor('Комплект из двух банков');await chooseSelect(editor.getByRole('combobox',{name:'Программа'}),JSON.stringify([programId,OGE]));await editor.getByRole('button',{name:'Выбрать вручную'}).click();await editor.locator('[data-tas-set-manual-number="1"]').click();await editor.locator('[data-tas-set-bank-task]').first().waitFor();await openFilters(editor,'saved');await change(editor,A,true);await expectQuery('teacher',[A],{exam:OGE,number:1});await p.keyboard.press('Escape');await bankGroup(editor).waitFor({state:'hidden'});
 const anchor=editor.locator(`[data-tas-set-bank-task="${mixed[0].id}"]`);await anchor.getByRole('button',{name:'Посмотреть комплект 1–5'}).click();await editor.getByText(/Не удалось подтвердить точный комплект ОГЭ 1–5/).waitFor();assert.equal(await editor.locator('[data-tas-set-task-preview] article').count(),0);assert.equal(await editor.locator('[data-tas-set-task-preview]').getByRole('button',{name:'Добавить задачу'}).isDisabled(),true);
 await openFilters(editor,'saved');await change(editor,B,true);await p.keyboard.press('Escape');await bankGroup(editor).waitFor({state:'hidden'});await anchor.getByRole('button',{name:'Посмотреть комплект 1–5'}).click();const preview=editor.locator('[data-tas-set-task-preview]');await preview.waitFor();await preview.locator('article').nth(4).waitFor();assert.equal(await preview.locator('article').count(),5);await expectQuery('teacher',[A,B],{provider:'qa-provider',stimulusId:'qa-mixed'});await preview.getByRole('button',{name:'Добавить комплект',exact:true}).click();await editor.getByRole('button',{name:'Состав (5)',exact:true}).click();assert.equal(await editor.locator('[data-tas-set-selected-unit]').count(),1);assert.equal(await editor.locator('[data-tas-set-selected-unit] details').count(),5);await shot(p,'oge-mixed-manual');await closeEditor();
 await newEditor('Комплект быстрый');await chooseSelect(editor.getByRole('combobox',{name:'Программа'}),JSON.stringify([programId,OGE]));await openFilters(editor,'saved');await change(editor,A,true);await change(editor,B,true);await p.keyboard.press('Escape');await bankGroup(editor).waitFor({state:'hidden'});await editor.locator('[data-tas-set-topic="1"]').getByRole('button',{name:'Добавить № 1–5'}).click();await editor.getByRole('button',{name:'Подобрать задачи (5)'}).click();await editor.locator('[data-tas-set-selected-unit]').waitFor();const grouped=creates.at(-1);assert.deepEqual(norm(grouped.body.bankIds||[]),[A,B]);assert.equal(grouped.body.bankIds.length,2);assert.deepEqual(grouped.body.selections.map(s=>s.number),[1,2,3,4,5]);assert.deepEqual(grouped.picks,mixed.map(t=>t.id));await closeEditor();
 console.log('PASS homework quick/manual preserved composition, pagination reset, linked OGE1–5 exact/failure + generated union');
}
async function oneOff(p){
 await p.locator('[data-cabinet-nav=homework]').click();const root=p.locator('[data-tas-react-teacher-homework]');await root.locator('[data-tas-saved-set]').first().waitFor();await root.getByText('Текстовые шаблоны и разовые задания',{exact:true}).click();await root.getByRole('button',{name:'Назначить разовое из банка',exact:true}).click();
 const d=p.locator('dialog[open]');await d.waitFor();await chooseSelect(d.getByRole('combobox',{name:'Получатель',exact:true}),dimensions.memberId);await d.getByRole('button',{name:'Далее: задание'}).click();const builder=d.locator('[data-tas-native-bank-builder]');await builder.waitFor();await d.getByPlaceholder('Название задания').fill('Разовая из нескольких банков');
 await chooseSelect(builder.locator('.tdz-native-number').getByRole('combobox'),'16');await builder.getByText('Фильтры',{exact:true}).click();await selection(builder,[]);await change(builder,A,true);await change(builder,B,true);await expectQuery('teacher',[A,B],{},'catalog');await builder.getByText('Доступно по выбранным банкам: 14',{exact:true}).waitFor();await builder.locator('.tdz-native-count input').fill('9');await builder.getByText('Фильтры',{exact:true}).click();await builder.getByRole('button',{name:'Подобрать задачи',exact:true}).click();await builder.locator('[data-tas-selected-pins]').getByText(/9 задач/).waitFor();const generated=creates.at(-1);assert.deepEqual(norm(generated.body.bankIds||[]),[A,B]);assert.equal(generated.picks.length,9);assert.equal(new Set(generated.picks).size,9);
 await builder.getByRole('button',{name:'Расширенный конструктор',exact:true}).click();await expectQuery('teacher',[A,B],{number:16,offset:0});await builder.getByText('Фильтры',{exact:true}).click();await selection(builder,[A,B]);await change(builder,A,false);await expectQuery('teacher',[B],{number:16,offset:0});await resetBanks(builder);await expectQuery('teacher',[],{number:16,offset:0});await builder.locator('[data-tas-selected-pins]').getByText(/9 задач/).waitFor();assert.equal(await d.getByPlaceholder('Название задания').inputValue(),'Разовая из нескольких банков');await shot(p,'one-off-union');console.log('PASS one-off native builder quick union 9 / advanced filter state and composition preserved');
}

try{
 const tc=await newContext('teacher');try{await loginTeacher(tc.p);await practice('teacher',tc.p);await teacherSaved(tc.p);await oneOff(tc.p);}finally{await tc.ctx.close();}
 const sc=await newContext('student');try{await sc.p.goto(fixture.url+'student.html');await sc.p.locator('[data-cabinet-role=student]').waitFor();await practice('student',sc.p);}finally{await sc.ctx.close();}
 assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);console.log('PASS complete multi-bank browser acceptance');
}finally{await browser.close();await fixture.close();}
