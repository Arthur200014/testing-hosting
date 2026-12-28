import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {writeFile,readFile,mkdir,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {chooseSelect} from './select-browser-helpers.mjs';
const out=process.env.TAS_BROWSER_ARTIFACTS||await mkdtemp(join(tmpdir(),'tas-set-proof-'));
await mkdir(out,{recursive:true});
const dir=new URL('./src/cabinet/teacher/homework/',import.meta.url).pathname;
const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client';
import {TeacherHomeworkRoute} from './homework-route';
import {createTeacherHomeworkController} from './homework-data';
import {performTeacherMutation} from '../../../../../teacher-mutation.mjs';
import '../../../appearance/tokens.css';
const exam='ЕГЭ (профильный уровень)', subject='Математика';
const task=(i,number,topic)=>({id:'10000000-0000-4000-8000-'+String(i).padStart(12,'0'),revision:1,exam,subject,sourceId:'QA-'+i,number,topic,subtopic:'Базовые задачи',familyId:null,difficulty:'2',banks:[{bankId:'qa',title:'Учебный банк'}],statement:[{type:'text',text:'Найдите значение выражения при x = '+(i+2)+'.'},{type:'math',latex:'x^2-2x+3'}],answerKind:'exact',choices:[]});
const topics=Array.from({length:19},(_,i)=>({exam,subject,number:i+1,topic:['Планиметрия','Векторы','Стереометрия','Вероятность','Вероятность','Уравнения','Выражения','Производная','Текстовые задачи','Функции','Графики','Производная','Уравнения','Стереометрия','Неравенства','Финансовая грамотность','Планиметрия','Параметры','Числа'][i],subtopic:'Базовые задачи',count:8}));
const tasks=topics.flatMap(t=>Array.from({length:8},(_,i)=>task(t.number*10+i,t.number,t.topic)));
const kits=Array.from({length:5},(_,i)=>({...task(990+i,i+1,'Маршруты'),exam:'ОГЭ',provider:'qa-provider',stimulusId:'qa-kit',stimulusPosition:i+1,familyId:'qa-kit',statement:[{type:'text',text:'Общее условие: маршрут по схеме.'},{type:'image',assetId:'a'.repeat(64),alt:'Схема маршрута'},{type:'text',text:'Определите расстояние для вопроса '+(i+1)+'.'},{type:'math',latex:'2x+3'}]}));
const ogeTopics=kits.map(t=>({exam:t.exam,subject:t.subject,number:t.number,topic:t.topic,subtopic:null,count:1}));tasks.push(...kits);
const initial={id:'saved-one',programId:'ege',title:'Финансовая грамотность',prompt:'Набор из банка задач · 2 заданий',structured:true,isCurrent:true,canEdit:true,items:tasks.filter(t=>t.number===16).slice(0,2).map(t=>({taskId:t.id,revision:t.revision,maxPoints:2})),policy:{allowLate:true,allowResubmission:false,reveal:'afterGrading'},createdAt:'2026-12-27T18:00:00Z'};
const data={students:[{membershipId:'one',studentName:'Анна Семёнова',programId:'ege'},{membershipId:'two',studentName:'Пётр Кононов',programId:'ege'},{membershipId:'three',studentName:'Ольга Сидорова',programId:'oge'}],groups:[],classes:[],programs:[{id:'ege',displayName:'ЕГЭ · профиль'},{id:'oge',displayName:'ОГЭ математика'}],'homework/native/tasks':[initial],'homework/native/assignments':[],'homework/assignments':[],'homework/catalog':[],'homework/submissions':[]};
const state={pending:{}};let i=0;window.writes=[];window.reads=[];
const bankTransport={request:async(path,{body})=>{window.reads.push(path);if(path==='practice/catalog')return {tracks:[{exam,subject},{exam:'ОГЭ',subject}],banks:[{id:'qa',title:'Учебный банк'}],topics:[...topics,...ogeTopics],difficulties:['2']};if(path==='practice/variants'&&body){const picks=body.selections.flatMap(s=>tasks.filter(t=>t.number===s.number).slice(0,s.count));return {id:body.id,title:body.title,exam,subject,personal:true,taskCount:picks.length,tasks:picks.map(t=>({id:t.id,revision:t.revision}))};}
const u=new URL(path,'https://fixture.invalid');if(u.pathname==='/practice/bank-availability'){const rows=tasks.filter(t=>t.exam===u.searchParams.get('exam')&&(!u.searchParams.get('number')||t.number===Number(u.searchParams.get('number'))));const count=rows.length;return {exam:u.searchParams.get('exam'),subject,total:count,selectedTotal:count,banks:count?[{id:'qa',title:'Учебный банк',groupId:'qa',count}]:[],groups:count?[{id:'qa',title:'Учебный банк',count,bankIds:['qa']}]:[],relatedSource:null};}if(u.pathname==='/practice/tasks'){const n=Number(u.searchParams.get('number')),offset=Number(u.searchParams.get('offset'))||0,limit=Number(u.searchParams.get('limit'))||8,found=tasks.filter(t=>(!n||t.number===n)&&(!u.searchParams.get('exam')||t.exam===u.searchParams.get('exam'))&&(!u.searchParams.get('provider')||t.provider===u.searchParams.get('provider'))&&(!u.searchParams.get('stimulusId')||t.stimulusId===u.searchParams.get('stimulusId')));return {items:found.slice(offset,offset+limit),offset,limit,total:found.length};}const t=tasks.find(t=>u.pathname.endsWith(t.id));if(t)return t;throw Error('Missing fixture '+path);},readAsset:async()=>new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aUpUAAAAASUVORK5CYII='),c=>c.charCodeAt(0))],{type:'image/png'})};
const controller=createTeacherHomeworkController({scopeId:'fixture',restricted:false,bankTransport,request:async path=>structuredClone(data[path]||[]),mutate:(kind,path,create)=>performTeacherMutation(state,kind,create,async payload=>{window.writes.push({path,payload});if(path==='homework/native/tasks'){const prev=data[path].find(t=>t.id===payload.supersedesTaskId);if(prev)prev.isCurrent=false;const row={...payload,structured:true,canEdit:true,isCurrent:true,id:'saved-'+(++i),createdAt:new Date().toISOString()};data[path].unshift(row);return row;}if(path==='homework/native/assignments')return {assignmentIds:payload.membershipIds.map((_,n)=>'assignment-'+n)};throw Error(path);},()=>crypto.randomUUID())});
createRoot(document.getElementById('root')).render(<TeacherHomeworkRoute controller={controller}/>);
`,resolveDir:dir,loader:'tsx'},bundle:true,jsx:'automatic',write:false,outfile:'fixture.js',format:'iife',platform:'browser',define:{'process.env.NODE_ENV':'"production"'}});
const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text,css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).text;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});page.setDefaultTimeout(7500);
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.route(/^https?:/,r=>r.abort());
 const file=join(out,'index.html');await writeFile(file,'<!doctype html><html lang="ru" data-tas-appearance data-theme-id="mirror"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0;padding:24px;min-height:100vh;background:var(--tas-bg);font-family:var(--tas-font)"><main id="root" class="tas-cab-content" style="height:calc(100dvh - 48px)"></main></body></html>');
 await page.goto(pathToFileURL(file).href);await page.addStyleTag({content:await readFile(new URL('../tas-experience.css',import.meta.url),'utf8')});await page.addStyleTag({content:css});await page.addScriptTag({content:js});
 const shot=async n=>{await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:join(out,n+'.png'),animations:'disabled'})};
 const root=page.locator('[data-tas-react-teacher-homework]'),editor=page.locator('[data-tas-saved-set-workspace]');
 await root.locator('[data-tas-saved-set]').first().waitFor();await shot('catalog');
 await root.getByRole('button',{name:/Создать набор/}).first().click();await editor.getByRole('heading',{name:'Выберите задания по номерам'}).waitFor();await editor.getByRole('textbox',{name:'Название набора'}).fill('Новый набор');await chooseSelect(editor.getByRole('combobox',{name:'Программа'}),JSON.stringify(['ege','ЕГЭ (профильный уровень)']));
 await editor.locator('[data-tas-set-topic="16"]').getByRole('button',{name:'Добавить № 16'}).click();await shot('quick');
 await editor.getByRole('button',{name:'Подобрать задачи (1)'}).click();await editor.locator('[data-tas-set-selected-unit]').first().waitFor();
 await editor.getByRole('button',{name:'Выбрать вручную'}).click();await editor.locator('[data-tas-set-manual-number="17"]').click();await editor.locator('.tse-bank-list article').first().waitFor();await shot('manual');
 for(const size of [{width:1280,height:720},{width:390,height:844},{width:320,height:700}]){
  await page.setViewportSize(size);await shot('manual-'+size.width);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'width overflow '+size.width);
 }
 await page.setViewportSize({width:1440,height:900});await editor.locator('.tse-bank-list article').first().getByRole('button').last().click();await editor.getByRole('button',{name:'Сохранить набор',exact:true}).click();
 await root.locator('[data-tas-saved-set]').filter({hasText:'Новый набор'}).waitFor();
 let writes=await page.evaluate(()=>window.writes);assert.equal(writes.length,1);assert.equal(writes[0].path,'homework/native/tasks');assert.equal(writes[0].payload.items.length,2);
 await root.locator('[data-tas-saved-set]').filter({hasText:'Новый набор'}).getByRole('button',{name:'Редактировать Новый набор',exact:true}).click();await editor.getByRole('textbox',{name:'Название набора'}).fill('Новая редакция');await shot('edit');await editor.getByRole('button',{name:'Сохранить новую версию'}).click();await root.locator('[data-tas-saved-set]').filter({hasText:'Новая редакция'}).waitFor();
 writes=await page.evaluate(()=>window.writes);assert.equal(writes[1].payload.supersedesTaskId,'saved-1');assert.deepEqual(writes[1].payload.items,writes[0].payload.items.map(t=>({...t,maxPoints:t.maxPoints??1})));
 await root.locator('[data-tas-saved-set]').filter({hasText:'Новая редакция'}).getByRole('button',{name:'Назначить',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Назначить ДЗ'});await dialog.getByRole('button',{name:/Анна Семёнова/}).click();await dialog.getByRole('button',{name:/Пётр Кононов/}).click();await shot('assign');await dialog.getByRole('button',{name:'Назначить 2 ученикам'}).click();
 await page.getByText('ДЗ назначено.',{exact:true}).waitFor();writes=await page.evaluate(()=>window.writes);assert.equal(writes[2].path,'homework/native/assignments');assert.deepEqual(writes[2].payload.membershipIds,['one','two']);assert.equal(writes[2].payload.taskId,'saved-2');await root.getByRole('tab',{name:'Наборы',exact:true}).click();const latest=root.locator('[data-tas-saved-set="saved-2"]');await latest.locator('summary').click();await latest.getByRole('button',{name:'Дублировать',exact:true}).click();await editor.getByRole('textbox',{name:'Название набора'}).fill('Независимая копия');await editor.getByRole('button',{name:'Сохранить набор',exact:true}).click();await root.locator('[data-tas-saved-set="saved-3"]').waitFor();writes=await page.evaluate(()=>window.writes);assert.equal(writes[3].payload.supersedesTaskId,undefined);assert.deepEqual(writes[3].payload.items,writes[1].payload.items);await root.getByRole('button',{name:/Создать набор/}).first().click();await editor.getByRole('textbox',{name:'Название набора'}).fill('Связанный комплект');await chooseSelect(editor.getByRole('combobox',{name:'Программа'}),JSON.stringify(['oge','ОГЭ']));
 await editor.getByRole('button',{name:'Выбрать вручную'}).click();await editor.locator('[data-tas-set-manual-number="1"]').click();
 const kitRow=editor.locator('[data-tas-set-bank-task]').first();await kitRow.getByRole('button',{name:'Посмотреть комплект 1–5'}).click();
 const preview=editor.locator('[data-tas-set-task-preview]');await preview.waitFor();await preview.locator('article').nth(4).waitFor();assert.equal(await preview.locator('article').count(),5);
 await preview.getByRole('img',{name:'Схема маршрута'}).first().waitFor();await shot('exact-OGE-kit-preview');
 await preview.getByRole('button',{name:'Добавить комплект',exact:true}).click();await editor.getByRole('button',{name:'Сохранить набор',exact:true}).click();await root.locator('[data-tas-saved-set="saved-4"]').waitFor();writes=await page.evaluate(()=>window.writes);
 assert.equal(writes[4].payload.programId,'oge');assert.equal(writes[4].payload.items.length,5);assert.deepEqual(writes[4].payload.items.map(t=>t.taskId.slice(-3)),['990','991','992','993','994']);
 assert.ok((await page.evaluate(()=>window.reads)).some(p=>p.includes('provider=qa-provider')&&p.includes('stimulusId=qa-kit')),'exact family request preserves provider+stimulus');
 assert.deepEqual(errors,[]);console.log('PASS saved sets browser + exact OGE family '+out);
}finally{await browser.close()}
