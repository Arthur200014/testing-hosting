import {makeIntegrationFixture,teacherPassword,programId} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const fixture=await makeIntegrationFixture(),out=process.env.TAS_BROWSER_ARTIFACTS||'/tmp/tas-saved-shell-proof';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||process.env.TAS_CHROMIUM});
const exam='ЕГЭ (профильный уровень)',subject='Математика';
const topics=Array.from({length:19},(_,i)=>({exam,subject,number:i+1,topic:i===15?'Финансовая грамотность':'Задачи № '+(i+1),subtopic:'Базовые задачи',count:8}));
const tasks=topics.flatMap(t=>Array.from({length:8},(_,i)=>({id:'10000000-0000-4000-8000-'+String(t.number*10+i).padStart(12,'0'),revision:1,exam,subject,sourceId:'QA-'+(t.number*10+i),number:t.number,topic:t.topic,subtopic:t.subtopic,familyId:null,difficulty:'2',banks:[{bankId:'qa',title:'Учебный банк'}],statement:[{type:'text',text:'Найдите значение выражения при x = '+(i+2)+': '},{type:'math',latex:'x^2-2x+3'}],answerKind:'exact',choices:[]})));
const pinned=tasks.filter(t=>t.number===16).slice(0,2);
const sets=[{id:'10000000-0000-4000-8000-999999999999',programId,title:'Финансовая грамотность',prompt:'Набор из банка задач · 2 заданий',structured:true,isCurrent:true,canEdit:true,items:pinned.map(t=>({taskId:t.id,revision:t.revision,maxPoints:2})),policy:{allowLate:true,allowResubmission:false,reveal:'afterGrading'},createdAt:'2026-12-27T18:00:00Z'}];
try{
 const page=await browser.newPage({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce'});page.setDefaultTimeout(7500);
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),path=u.pathname;
  if(u.origin!==fixture.origin)return r.abort();
  let body;
  if(r.request().method()==='GET'&&path.endsWith('/teacher/homework/native/tasks'))body=sets;
  if(path.endsWith('/teacher/practice/catalog'))body={tracks:[{exam,subject}],banks:[{id:'qa',title:'Учебный банк'}],topics,difficulties:['2']};
  if(path.endsWith('/teacher/practice/bank-availability')){const count=tasks.filter(t=>t.exam===u.searchParams.get('exam')&&(!u.searchParams.get('number')||t.number===Number(u.searchParams.get('number')))).length;body={exam:u.searchParams.get('exam'),subject,total:count,selectedTotal:count,banks:count?[{id:'qa',title:'Учебный банк',groupId:'qa',count}]:[],groups:count?[{id:'qa',title:'Учебный банк',count,bankIds:['qa']}]:[],relatedSource:null};}
  if(path.endsWith('/teacher/practice/tasks')){const n=Number(u.searchParams.get('number')),offset=Number(u.searchParams.get('offset'))||0,limit=Number(u.searchParams.get('limit'))||8,found=tasks.filter(t=>!n||t.number===n);body={items:found.slice(offset,offset+limit),offset,limit,total:found.length};}
  if(path.includes('/teacher/practice/tasks/'))body=tasks.find(t=>path.endsWith(t.id));
  return body===undefined?r.continue():r.fulfill({status:200,json:body});
 });
 await page.goto(fixture.url+'teacher.html');
 await page.getByRole('heading',{name:'Не удалось восстановить вход'}).waitFor();await page.getByRole('button',{name:'Повторить',exact:true}).click();
 await page.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.invalid');await page.getByLabel('Пароль',{exact:true}).fill(teacherPassword);
 await page.getByRole('button',{name:'Войти',exact:true}).click();await chooseSelect(page.getByRole('combobox',{name:'Выберите кабинет'}),'north');await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.locator('[data-cabinet-role=teacher]').waitFor();await page.locator('[data-cabinet-nav=homework]').click();
 const root=page.locator('[data-tas-react-teacher-homework]'),editor=page.locator('[data-tas-saved-set-workspace]');
 await root.locator('[data-tas-saved-set]').first().waitFor();
 const shot=async n=>{await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:out+'/'+n+'.png',animations:'disabled'})};
 await shot('shell-catalog');await root.getByRole('button',{name:/Создать набор/}).first().click();await editor.getByRole('heading',{name:'Выберите задания по номерам'}).waitFor();
 await editor.getByRole('textbox',{name:'Название набора'}).fill('Новый набор');await editor.locator('[data-tas-set-topic="16"]').getByRole('button',{name:'Добавить № 16'}).click();await shot('shell-quick');
 await editor.getByRole('button',{name:'Выбрать вручную'}).click();await editor.locator('[data-tas-set-manual-number="17"]').click();await editor.locator('[data-tas-set-bank-task]').first().waitFor();await shot('shell-manual');
 // Switch real palette attributes on actual appearance root for all 12 themes. This is
 // read-only visual test; settings persistence is already covered by controls-theme-browser.
 for(const theme of ['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite']){
  await page.locator('[data-tas-appearance][data-theme-id]').first().evaluate((el,id)=>el.setAttribute('data-theme-id',id),theme);
  const colors=await editor.evaluate(el=>{const style=n=>getComputedStyle(n),work=el.querySelector('.tse-work'),basket=el.querySelector('.tse-basket'),button=el.querySelector('.tse-bank-list>article>button');return {work:style(work).backgroundColor,basket:style(basket).backgroundColor,ink:style(work).color,button:style(button).color,buttonBg:style(button).backgroundColor};});
  const lum=v=>{const nums=v.match(/[\d.]+/g).slice(0,3).map(Number);return nums.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0)};
  const ratio=(a,b)=>{const x=[lum(a),lum(b)].sort((a,b)=>a-b);return (x[1]+.05)/(x[0]+.05)};
  assert.notEqual(colors.work,colors.basket,theme+' distinct surfaces');assert.ok(ratio(colors.ink,colors.work)>=4.5,theme+' work contrast');assert.ok(ratio(colors.button,colors.buttonBg)>=4.5,theme+' action contrast');
  if(theme==='pearl'){
   const header=await editor.evaluate(el=>{const h=el.querySelector('.tse-toolbar .tse-program>span'),main=el.closest('.tas-cab-main');return {foreground:getComputedStyle(h).color,background:getComputedStyle(main).backgroundColor}});
   assert.ok(ratio(header.foreground,header.background)>=4.5,'light editor header contrast');await shot('shell-manual-light');
  }
 }
 for(const viewport of [{width:1280,height:720},{width:390,height:844},{width:320,height:700}]){
  await page.setViewportSize(viewport);await shot('shell-manual-'+viewport.width);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.ok(await editor.locator('[data-tas-set-bank-task]').first().getByRole('button',{name:'Добавить задачу'}).isVisible());
 }
 assert.deepEqual(errors,[]);console.log('PASS actual TAS shell exact assets + saved sets visual, 12 palettes, 3 responsive sizes '+out);
}finally{await browser.close();await fixture.close()}
