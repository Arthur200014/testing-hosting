import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const cwd=dirname(fileURLToPath(import.meta.url));
const bundled=await build({stdin:{resolveDir:cwd,loader:'tsx',contents:`
import React from 'react'; import {createRoot} from 'react-dom/client';
import {TeacherHomeRoute,createTeacherHomeReader} from './index';
window.actions=[];window.requests=[];let failure=false;
const now=()=>new Date('2030-06-02T09:00:00Z');
const firstRun=new URLSearchParams(location.search).has('first-run');
const financeRead=!firstRun;
const students=[{membershipId:'a',studentName:'Анна <img src=x>'},{membershipId:'b',studentName:'Борис'},{membershipId:'c',studentName:'Другой ученик'}];
const lesson=(id,lessonAt,member,completedAt=null)=>({id,lessonAt,participants:[{membershipId:member,durationMinutes:60,attendanceStatus:completedAt?'Present':'Unknown',topicComment:'Не показывать тему'}],completedAt,title:'Не показывать тему',individualClassId:id==='first'||id==='next'?'class-a':null,groupClassId:id==='later'?'group-b':null});
const assignments=[{id:'one',membershipId:'a',title:'Тригонометрия',deadlineAt:'2030-06-02T08:00:00Z',submittedAt:'2030-06-02T07:00:00Z',scorePercent:null,groupClassId:'g',assignmentBatchId:'batch'},{id:'two',membershipId:'b',title:'Просроченная работа',deadlineAt:'2030-06-02T08:00:00Z',submittedAt:null,scorePercent:null,groupClassId:'g',assignmentBatchId:'batch'},{id:'zero',membershipId:'b',title:'Не проверять оцененный ноль',deadlineAt:'2030-06-02T10:00:00Z',submittedAt:'2030-06-02T07:00:00Z',scorePercent:0},{id:'review2',membershipId:'b',title:'Проверить геометрию',submittedAt:'2030-06-02T07:15:00Z',deadlineAt:'2030-06-02T12:00:00Z',scorePercent:null},{id:'review3',membershipId:'a',title:'Проверить физику',submittedAt:'2030-06-02T07:30:00Z',deadlineAt:'2030-06-02T14:00:00Z',scorePercent:null},{id:'due',membershipId:'a',title:'Будущая работа',submittedAt:null,deadlineAt:'2030-06-02T15:00:00Z',scorePercent:null},{id:'other',membershipId:'c',title:'Не показывать чужую домашку',submittedAt:null,deadlineAt:'2030-06-03T15:00:00Z',scorePercent:null}];
const request=async path=>{window.requests.push(path);
 if(path==='students?summary=dashboard')return firstRun?[]:students;
 if(path.startsWith('lessons?'))return firstRun?[]:[lesson('later','2030-06-02T11:00:00Z','b'),lesson('first','2030-06-02T08:30:00Z','a'),lesson('past','2030-06-02T06:00:00Z','b','2030-06-02T07:00:00Z'),lesson('next','2030-06-02T10:00:00Z','a'),lesson('tomorrow','2030-06-03T08:00:00Z','c'),lesson('missed','2030-06-02T05:00:00Z','a')];
 if(path==='classes')return [{id:'class-a',studentMembershipId:'a',isArchived:false},{id:'class-b',studentMembershipId:'b',isArchived:false}];
 if(path==='groups')return [{id:'group-b',isArchived:false,members:[{membershipId:'b',isApproved:true}]}];
 if(path==='homework/native/assignments'){if(failure)throw Error('private error');return assignments;}
 if(path==='subscriptions?summary=dashboard')return {total:2,unknown:1,items:[{membershipId:'a',name:'Анна',remaining:0,classId:'class-a',classKind:'individual'},{membershipId:'b',name:'Борис',remaining:1,classId:'group-b',classKind:'group'}]};
 throw Error('unexpected path');};
const reader=createTeacherHomeReader({scopeId:'test:one',restricted:false,financeRead,now,request});
window.failure=()=>{failure=true;return reader.refresh();};
window.recover=()=>{failure=false;return reader.refresh();};
window.reader=reader;
createRoot(document.getElementById('root')).render(<TeacherHomeRoute reader={reader} teacherName="Учитель Тест" canCreateClass onAction={action=>{window.actions.push(action)}}/>);
`},bundle:true,format:'iife',outdir:'fixture',write:false,logLevel:'silent'});
const js=bundled.outputFiles.find(f=>f.path.endsWith('.js')).text;
const css=bundled.outputFiles.find(f=>f.path.endsWith('.css')).text;
const server=createServer((req,res)=>{
 if(req.url==='/route.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);}
 else if(req.url==='/route.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);}
 else {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<html lang="ru"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/route.css"><div id="root"></div><script src="/route.js"></script></html>');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.locator('[data-home-select=first]').waitFor();
 await page.getByText('Тригонометрия',{exact:true}).first().waitFor();
 const agenda=page.getByRole('region',{name:'Расписание',exact:true});
 const review=page.getByRole('region',{name:'Работы на проверку',exact:true});
 const table=page.getByRole('region',{name:'Кто сдал домашку',exact:true});
 const payment=page.getByRole('region',{name:'Кто должен оплатить',exact:true});await payment.getByText('Абонемент исчерпан',{exact:true}).waitFor();
 assert.match(await page.getByRole('heading',{level:1}).innerText(),/Добрый день, Учитель Тест!/);assert.doesNotMatch(await agenda.innerText(),/Ближайш|Запланирован|Ожидает завершения|По расписанию|Завершён/);assert.doesNotMatch(await agenda.innerText(),/Ученики: 1/);
 assert.equal(await page.locator('img').count(),0);
 assert.equal(await page.getByText('Не показывать тему',{exact:true}).count(),0);
 assert.equal(await review.getByText('Не проверять оцененный ноль').count(),0,'graded zero must not enter the review queue');
 assert.equal(await page.locator('[data-home-select=tomorrow]').count(),0);
 assert.deepEqual(await agenda.locator('[data-home-select]').evaluateAll(rows=>rows.map(r=>r.dataset.homeSelect)),['missed','past','first','next','later'],'chronological order ignores source order');
 assert.match(await agenda.locator('[data-home-select=first]').innerText(),/Анна/);
 assert.equal(await agenda.locator('[data-home-select=first]').getAttribute('aria-pressed'),'true');
 assert.equal(await agenda.getByRole('region',{name:'Выбранное занятие'}).locator('[data-home-action=class][data-home-class=class-a]').count(),1);
 const classCTA=agenda.getByRole('region',{name:'Выбранное занятие'}).getByRole('button',{name:'К классу',exact:true});
 assert.equal(await classCTA.getAttribute('data-home-class'),'class-a');
 await agenda.locator('[data-home-select=missed]').locator('..').locator('[data-home-class=class-a]').waitFor();
 assert.equal(await agenda.getByRole('button',{name:'К классу',exact:true}).count(),5,'every row has a class control');
 assert.equal(await agenda.locator('[data-home-select=past]').locator('..').getByRole('button',{name:'К классу',exact:true}).count(),1,'ambiguous legacy row offers class navigation rather than hiding control');
 assert.equal(await agenda.getByRole('button',{name:/Открыть занятие|Открыть класс/}).count(),0);
 assert.equal(await agenda.locator('[data-home-action=lesson]').count(),0,'a classless lesson is reached through the mark lesson shortcut');
 const strip=page.locator('[data-home-action=add-homework],[data-home-action=mark-lesson],[data-home-action=add-lesson],[data-home-action=create-class]');
 assert.equal(await strip.count(),4,'approved four action strip');
 assert.deepEqual(await strip.evaluateAll(els=>els.map(e=>e.dataset.homeAction)),['add-homework','mark-lesson','add-lesson','create-class'],'action layout order');
 assert.equal(await review.getByRole('listitem').count(),3,'three actionable review rows');
 assert.equal(await review.getByRole('button',{name:'Проверить',exact:true}).count(),3);
 assert.equal(await table.locator('[data-home-submission]').count(),6);assert.equal(await table.locator('[data-home-submission=other]').count(),0);assert.match(await table.locator('[data-home-submission=zero]').innerText(),/Проверено · 0%/);assert.match(await table.locator('[data-home-submission=two]').innerText(),/Просрочено/);assert.equal(await table.getByRole('button',{name:/^(Все|Сдали|Не сдали)/}).count(),0);assert.equal(await page.getByRole('region',{name:'Сроки сдачи',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'Календарь',exact:true}).count(),0);assert.match(await payment.innerText(),/Абонемент исчерпан/);assert.match(await payment.innerText(),/Осталось 1 занятие/);assert.deepEqual(await page.evaluate(()=>window.actions),[]);
 await classCTA.click();await agenda.locator('[data-home-action=class][data-home-class=group-b]').click();await agenda.locator('[data-home-select=missed]').locator('..').getByRole('button',{name:'К классу',exact:true}).click();await payment.locator('[data-home-action=class][data-home-class=class-a]').click();
 await review.getByRole('button',{name:'Проверить',exact:true}).first().click();
 await page.locator('[data-home-action=add-homework]').click();
 await page.locator('[data-home-action=create-class]').click();
 await agenda.locator('[data-home-select=past]').focus();await page.keyboard.press('Enter');
 assert.equal(await agenda.locator('[data-home-select=past]').getAttribute('aria-pressed'),'true');
 await page.locator('[data-home-action=mark-lesson]').click();
 await page.getByRole('button',{name:'Следующий день'}).click();
 await page.locator('[data-home-select=tomorrow]').waitFor();
 assert.equal(await page.locator('[data-home-select=first]').count(),0);assert.equal(await table.locator('[data-home-submission]').count(),6);assert.equal(await table.locator('[data-home-submission=other]').count(),0);
 await page.getByRole('button',{name:'Запланировать урок'}).click();
 assert.equal(await page.locator('[data-home-action=add-lesson]').evaluate(e=>e===document.activeElement),true);
 assert.deepEqual(await page.evaluate(()=>window.actions),[{kind:'class',classId:'class-a',classKind:'individual'},{kind:'class',classId:'group-b',classKind:'group'},{kind:'class',classId:'class-a',classKind:'individual',membershipId:'a'},{kind:'class',classId:'class-a',classKind:'individual',membershipId:'a'},{kind:'review',key:'native:g:batch',assignmentId:'one'},{kind:'add-homework'},{kind:'create-class'},{kind:'lesson',id:'past',day:'2030-06-02'},{kind:'add-lesson',day:'2030-06-03'}]);
 await page.getByRole('button',{name:'Предыдущий день'}).click();
 await page.locator('[data-home-select=first]').waitFor();
 await page.evaluate(()=>window.failure());
 assert.ok(await page.getByRole('alert').count()>=2);
 assert.equal(await page.getByText('private error').count(),0);
 await page.evaluate(()=>window.recover());
 await review.getByRole('button',{name:'Проверить',exact:true}).first().waitFor();
 const requests=await page.evaluate(()=>window.requests);
 assert.ok(requests.some(p=>p.startsWith('lessons?')&&decodeURIComponent(p).includes('2030-06-01T21:00:00.000Z')));
 assert.ok(requests.includes('subscriptions?summary=dashboard'));assert.ok(!requests.some(p=>p.startsWith('tuition-invoices')||p==='lessons'));
 assert.ok(!requests.some(p=>p==='lesson-materials'||p==='materials'),'B6 does not fetch unrelated catalog content');
 for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:844});
   assert.equal(await agenda.locator('[data-home-select]').count(),5,'all lesson rows visible at '+width);
   assert.ok(await agenda.locator('.tas-home-lesson-row').evaluateAll(rows=>rows.every(r=>{const b=r.querySelector('button.tas-home-primary'),s=r.querySelector('.tas-home-select');return b&&b.dataset.tasButton==='primary'&&b.getBoundingClientRect().left>=s.getBoundingClientRect().right-1&&b.getBoundingClientRect().height>=43.5})));
   assert.equal(await page.locator('[data-home-mobile-selected]').count(),0,'no duplicate mobile lesson strip');
   const geometry=await page.evaluate(()=>{
    const rect=sel=>document.querySelector(sel).getBoundingClientRect().toJSON();
    const agenda=rect('[aria-label="Расписание"]'),review=rect('[aria-label="Работы на проверку"]'),homework=rect('[aria-label="Кто сдал домашку"]'),due=rect('[aria-label="Кто должен оплатить"]');
    const buttons=Array.from(document.querySelectorAll('[data-home-action=add-homework],[data-home-action=mark-lesson],[data-home-action=add-lesson],[data-home-action=create-class]')).map(e=>e.getBoundingClientRect().toJSON());
    const action=document.querySelector('[data-home-action=class],[data-home-action=lesson]').getBoundingClientRect();
    return {fits:document.documentElement.scrollWidth<=innerWidth+1,action:[action.width,action.height],agenda,review,homework,due,buttons};
   });
   assert.equal(geometry.fits,true,'no horizontal page overflow at '+width);
   assert.ok(geometry.buttons.every(b=>b.width>=43.5&&b.height>=43.5&&b.right<=width+1),'quick actions accessible at '+width);
   assert.ok(geometry.action.every(d=>d>=43.5),'lesson CTA touch size at '+width);
   assert.ok(Math.max(...geometry.buttons.map(b=>b.bottom))<=geometry.agenda.top+1,'quick actions precede agenda');
   assert.ok(geometry.review.top>=geometry.due.bottom-1,'payment panel above review at '+width);
   assert.ok(geometry.homework.top>=Math.max(geometry.agenda.bottom,geometry.due.bottom)-1,'homework below agenda and payment at '+width);
   if(width===1440){
    assert.ok(geometry.agenda.width/geometry.due.width>=1.55&&geometry.agenda.width/geometry.due.width<=1.95,'approved desktop main to side ratio 723:410');
    assert.ok(Math.abs(geometry.agenda.top-geometry.due.top)<2,'upper panels align');
    assert.ok(Math.abs(geometry.homework.left-geometry.agenda.left)<2&&Math.abs(geometry.review.left-geometry.due.left)<2&&Math.abs(geometry.homework.top-geometry.review.top)<2,'lower panels align to upper columns');
    assert.ok(geometry.buttons.every(b=>Math.abs(b.top-geometry.buttons[0].top)<2),'four quick actions in one desktop row');
   }else{
    assert.ok(geometry.due.top>=geometry.agenda.bottom-1&&geometry.review.top>=geometry.homework.bottom-1,'single-column reading and focus order follows agenda, payment, homework and review');
   }
 }
 await page.setViewportSize({width:390,height:844});
 await agenda.locator('[data-home-select=first]').click();
 const cta=agenda.locator('[data-home-select=first]').locator('..').getByRole('button',{name:'К классу',exact:true});assert.equal(await cta.getAttribute('data-home-class'),'class-a');
 await cta.click();assert.deepEqual(await page.evaluate(()=>window.actions.at(-1)),{kind:'class',classId:'class-a',classKind:'individual'});
 const past=agenda.locator('[data-home-select=past]');await past.focus();await page.keyboard.press('Enter');
 assert.equal(await past.getAttribute('aria-pressed'),'true');assert.equal(await past.evaluate(el=>el===document.activeElement),true);
 const legacyCTA=past.locator('..').getByRole('button',{name:'К классу',exact:true});assert.equal(await legacyCTA.count(),1);await legacyCTA.click();assert.deepEqual(await page.evaluate(()=>window.actions.at(-1)),{kind:'lesson-class',id:'past',day:'2030-06-02'});
 await page.getByRole('button',{name:'Отметить урок',exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>window.actions.at(-1)),{kind:'lesson',id:'past',day:'2030-06-02'});
 await page.goto('http://127.0.0.1:'+server.address().port+'/?first-run');
 await page.getByRole('heading',{name:'Пригласите первого ученика'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'К добавлению ученика'}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Создать класс',exact:true}).count(),1);
 assert.equal(await page.getByRole('region',{name:'Кто должен оплатить',exact:true}).count(),0);
 assert.ok(!(await page.evaluate(()=>window.requests)).includes('subscriptions?summary=dashboard'),'the finance card remains permission-gated');
 assert.deepEqual(errors,[]);
 console.log('PASS: approved Home B6 in Chromium 1440/768/390/320, four real action shortcuts, chronological agenda, exact group/individual class actions, payment above review, invite-only onboarding, today-only learner roster, zero/overdue and real subscription summary, scoped bounded reads, keyboard, error recovery and injection escaping.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}

