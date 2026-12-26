import {scheduleDateValue,scheduleDateButton,openScheduleDate,chooseScheduleDate,scheduleDayButton} from './schedule-field-browser-helpers.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeIntegrationFixture,teacherRows,dimensions,programId} from './react-integration-fixture.mjs';
import {chooseSelect,selectValue} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const output=process.env.TAS_SHOTS||await mkdtemp(join(tmpdir(),'tas-recurring-local-'));await mkdir(output,{recursive:true});
// Freeze at a date boundary across the viewer zones, one week before US DST.
const NOW='2030-03-03T22:30:00.000Z',FIRST='2030-03-04T02:30:00.000Z';
const uuid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
const n=teacherRows.north,g=dimensions.groupId;
const participant=memberId=>({membershipId:memberId,studentId:memberId,programId,durationMinutes:60,taskNumbers:null,attendanceStatus:'Unknown',topicComment:null,reaction:null,feedback:null});
const makeLesson=(id,instant,kind='individual',durationMinutes=60,title='Синтетическое занятие')=>({id,title,lessonAt:instant,revision:'A'.repeat(64),individualClassId:kind==='individual'?n.classId:null,groupClassId:kind==='group'?g:null,completedAt:null,legacyLessonId:null,createdAt:NOW,durationMinutes,description:null,participants:(kind==='group'?[n.memberId,uuid(23)]:[n.memberId]).map(id=>({...participant(id),durationMinutes}))});
const zoneName=zone=>zone==='Europe/Moscow'?'moscow':'new-york';
const day=(stamp,zone)=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp));
const time=(stamp,zone)=>new Intl.DateTimeFormat('ru-RU',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(stamp));
const timeRange=(stamp,zone,duration=60)=>time(stamp,zone)+'–'+time(Date.parse(stamp)+duration*60000,zone);
const shift=(value,n)=>new Date(Date.parse(value+'T12:00Z')+n*86400000).toISOString().slice(0,10);
const minuteLabel=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
// Independent fixture projection: try every possible 15-min offset, reject a gap/fold.
// This is test data only; the true API's transactional/idempotency guarantees are backend tests.
function mockLocalInstant(date,minute,zone){
 const wall=date+'T'+minuteLabel(minute)+':00.000Z',pseudo=Date.parse(wall),matches=[];
 for(let offset=-14*60;offset<=14*60;offset+=15){const instant=pseudo-offset*60000;if(day(instant,zone)===date&&time(instant,zone)===minuteLabel(minute))matches.push(instant);}
 assert.equal(matches.length,1,'fixture only expects unambiguous local instants '+date+' '+minute+' '+zone);
 return new Date(matches[0]).toISOString();
}
const maskFor=date=>1<<((new Date(date+'T12:00Z').getUTCDay()+6)%7);
const btn=(container,name)=>container.getByRole('button',{name,exact:true});
const shell=(p,role='teacher')=>p.locator('[data-tas-react-shell][data-cabinet-role="'+role+'"]');
const detail=p=>p.locator('.tas-class-detail');
const schedule=p=>detail(p).locator('.tcd-schedule');
const nearest=p=>detail(p).getByRole('region',{name:'Занятия класса',exact:true});
const editor=p=>detail(p).getByRole('region',{name:'Настройка регулярного расписания',exact:true});
const planner=p=>p.getByRole('dialog',{name:'Добавить занятие',exact:true});
async function openClass(p,f,kind='individual'){
 await p.goto(f.url+'teacher.html?tas-view=overview&tas-class='+(kind==='group'?g:n.classId)+'&tas-kind='+kind+'&tas-class-tab=summary');
 const retry=btn(p,'Повторить');if(await p.getByRole('heading',{name:'Не удалось восстановить вход'}).isVisible())await retry.click();
 // Initial fixture auth restore returns one 503 by design; explicitly wait for either shell or retry.
 if(!await shell(p).isVisible()){await shell(p).or(p.getByRole('heading',{name:'Не удалось восстановить вход'})).waitFor();if(await retry.isVisible())await retry.click();}
 await shell(p).waitFor();await detail(p).getByRole('heading',{name:kind==='group'?'Fixture Group':n.className,exact:true}).waitFor();await schedule(p).waitFor();
}
async function contextFor(browser,fixture,state,{zone,theme='mirror',width=1440,role='teacher'}){
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:zone,viewport:{width,height:width<=400?844:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),m=req.method(),path=u.pathname.replace(/^\/(board-pilot\/)?api\/v1\//,'');
  if(u.origin!==fixture.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))state.external.push(u.hostname);return r.abort('blockedbyclient');}
  if(path==='teacher/profile/appearance'&&m==='GET')return r.fulfill({status:200,json:{themeId:theme,fontPairId:'auto',finish:'glass'}});
  if(path==='teacher/schedule-rules'&&m==='GET')return r.fulfill({status:200,json:state.rules});
  if(path==='teacher/lessons'&&m==='GET'){
   const from=Date.parse(u.searchParams.get('from')||''),to=Date.parse(u.searchParams.get('to')||'');state.reads.push({from,to,query:u.search});
   return r.fulfill({status:200,json:state.lessons.filter(x=>!Number.isFinite(from)||!Number.isFinite(to)||Date.parse(x.lessonAt)>=from&&Date.parse(x.lessonAt)<to)});
  }
  if(path.startsWith('teacher/lessons/')&&m==='GET'){
   if(path.endsWith('/homework'))return r.fulfill({status:200,json:[]});const row=state.lessons.find(x=>path==='teacher/lessons/'+x.id);if(row)return r.fulfill({status:200,json:row});
  }
  if(path==='student/lessons'&&m==='GET')return r.fulfill({status:200,json:{from:NOW,asOf:NOW,to:'2030-03-19T22:30:00Z',limit:100,hasMore:false,items:state.lessons.filter(x=>Date.parse(x.lessonAt)>=Date.parse(NOW)&&x.individualClassId===n.classId&&!x.completedAt).map(x=>({lessonId:x.id,classId:x.individualClassId,classKind:'individual',classTitle:n.className,lessonAt:x.lessonAt,durationMinutes:x.durationMinutes}))}});
  if(path==='teacher/schedule-rules/apply'&&m==='POST'){
   const body=req.postDataJSON();state.writes.push({path,body});
   try{
    assert.match(body.requestId,/^[0-9a-f-]{36}$/i);assert.ok(body.classId===n.classId&&body.classKind==='individual'||body.classId===g&&body.classKind==='group');assert.ok(Array.isArray(body.changes)&&body.changes.length);
    if(state.receipts.has(body.requestId)){
     const prior=state.receipts.get(body.requestId);assert.deepEqual(body,prior.body,'retry must retain exact request id and payload');return r.fulfill({status:200,json:prior.receipt});
    }
    if(state.rejectNext){state.rejectNext=false;return r.fulfill({status:409,json:{title:'Синтетический конфликт'}});}
    const createdLessonIds=[],rules=[];let skippedCount=0;
    for(const c of body.changes){
     if(c.remove){const old=state.rules.find(x=>x.id===c.ruleId);assert.ok(old&&old.revision===c.expectedRevision);old.isActive=false;old.revision++;rules.push(old);continue;}
     assert.equal(c.timeZoneId,zone,'new slots must be in viewer timezone');
     assert.match(c.startsOn,/^\d{4}-\d{2}-\d{2}$/);
     assert.ok(Number.isInteger(c.daysMask)&&c.daysMask>0&&c.daysMask<=127);assert.ok(c.durationMinutes>=15&&c.startMinute>=0&&c.startMinute+c.durationMinutes<=1440);
     const end=c.repeatWeekly?c.endsOn:c.startsOn;assert.ok(end>=c.startsOn,'finite inclusive end');if(!c.repeatWeekly)assert.equal(c.daysMask,maskFor(c.startsOn),'off one local date');
     if(c.repeatWeekly){assert.ok(c.endsOn&&c.endsOn!==null);const old=state.rules.find(x=>x.id===c.ruleId);const row={id:old?.id??uuid(state.next++),classId:body.classId,classKind:body.classKind,daysMask:c.daysMask,startMinute:c.startMinute,durationMinutes:c.durationMinutes,timeZoneId:c.timeZoneId,isActive:true,revision:(old?.revision??0)+1,startsOn:c.startsOn,endsOn:c.endsOn};if(old)state.rules.splice(state.rules.indexOf(old),1,row);else state.rules.push(row);rules.push(row);}
     for(let d=c.startsOn;d<=end;d=shift(d,1)){
      if(!(maskFor(d)&c.daysMask))continue;const instant=mockLocalInstant(d,c.startMinute,c.timeZoneId);if(Date.parse(instant)<Date.parse(NOW))continue;
      if(state.lessons.some(x=>x[body.classKind==='individual'?'individualClassId':'groupClassId']===body.classId&&Date.parse(x.lessonAt)===Date.parse(instant))){skippedCount++;continue;}
      const l=makeLesson(uuid(state.next++),instant,body.classKind,c.durationMinutes);state.lessons.push(l);createdLessonIds.push(l.id);
     }
    }
    const receipt={rules:state.rules.filter(r=>r.classId===body.classId&&r.classKind===body.classKind).map(r=>({...r})),createdLessonIds,skippedCount};state.receipts.set(body.requestId,{body,receipt});
    if(state.dropNext){state.dropNext=false;return r.abort('failed');}
    return r.fulfill({status:200,json:receipt});
   }catch(error){state.errors.push(String(error));return r.fulfill({status:400,json:{title:'Synthetic validation failure'}});}
  }
  if(path==='teacher/lessons'&&m==='POST'&&state.allowSingle){
   const body=req.postDataJSON();state.writes.push({path,body});assert.match(body.requestId,/^[0-9a-f-]{36}$/i);assert.ok(body.individualClassId===n.classId||body.groupClassId===g);
   const l=makeLesson(uuid(state.next++),body.lessonAt,body.groupClassId?'group':'individual',body.participants[0].durationMinutes,body.title);assert.deepEqual(body.participants.map(x=>x.membershipId).sort(),l.participants.map(x=>x.membershipId).sort());state.lessons.push(l);return r.fulfill({status:201,json:{id:l.id}});
  }
  if(path.startsWith('teacher/')&&m!=='GET'){state.unexpectedWrites.push({path,method:m});return r.fulfill({status:403,json:{title:'Unexpected synthetic write'}});}
  return r.continue();
 });
 const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>state.errors.push(e.message));p.on('dialog',d=>{state.dialogs.push(d.type());void d.dismiss();});
 await p.clock.setFixedTime(new Date(NOW));return {ctx,p};
}
function synthetic(zone,{initial=true}={}){return {lessons:initial?[makeLesson(n.nextLessonId,FIRST),makeLesson(uuid(950),'2030-03-10T07:30:00.000Z','group')]:[],rules:[{id:uuid(700),classId:n.classId,classKind:'individual',daysMask:3,startMinute:600,durationMinutes:60,timeZoneId:zone,isActive:true,revision:1,startsOn:'2030-02-25',endsOn:'2030-03-31'},{id:uuid(701),classId:n.classId,classKind:'individual',daysMask:4,startMinute:1320,durationMinutes:60,timeZoneId:zone,isActive:false,revision:2,startsOn:'2030-02-27',endsOn:'2030-03-31'}],reads:[],writes:[],unexpectedWrites:[],errors:[],external:[],dialogs:[],receipts:new Map(),next:1100,rejectNext:false,dropNext:false};}
const screenshot=(p,name)=>p.screenshot({path:join(output,name+'.png')});
async function sampleContrast(p,name,selectors){
 // Inspect the actual composited background beneath key labels/controls, with text hidden just for the second snapshot.
 const samples=await p.evaluate(selectors=>selectors.flatMap(q=>[...document.querySelectorAll(q)].slice(0,4).map((el,i)=>{const rect=el.getBoundingClientRect(),cs=getComputedStyle(el);if(rect.width<2||rect.height<2||rect.y<1||rect.bottom>innerHeight-1)return null;return {q,i,x:rect.x,y:rect.y,w:rect.width,h:rect.height,color:cs.color,font:parseFloat(cs.fontSize),weight:cs.fontWeight,caption:el.textContent?.trim().slice(0,50)};})).filter(Boolean),selectors);
 await p.evaluate(selectors=>[...new Set(selectors.flatMap(q=>[...document.querySelectorAll(q)].slice(0,4)))].forEach(el=>{el.dataset.qaOldColor=el.style.color;el.style.setProperty('color','transparent','important');}),selectors);
 await screenshot(p,name+'-bg');await p.evaluate(()=>document.querySelectorAll('[data-qa-old-color]').forEach(el=>{el.style.color=el.dataset.qaOldColor;delete el.dataset.qaOldColor;}));
 const restored=await p.evaluate(samples=>samples.every(x=>getComputedStyle(document.querySelectorAll(x.q)[x.i]).color===x.color),samples);assert.ok(restored,'contrast capture restored every measured foreground exactly');
 await writeFile(join(output,name+'-colors.json'),JSON.stringify(samples,null,2));
}
async function fits(p,width,height){const dim=await p.evaluate(()=>({w:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight,x:scrollX,y:scrollY,iw:innerWidth,ih:innerHeight}));assert.ok(dim.w<=width+1&&dim.h<=height+1&&dim.x===0&&dim.y===0,JSON.stringify(dim));}
async function assertNoMsk(p,scope){const actual=await scope.innerText();assert.ok(!/МСК|по Москве|Московск/iu.test(actual),'false Moscow label: '+actual);}
async function nearAndCalendar(p,f,zone,state){
 await openClass(p,f);await nearest(p).locator('time').waitFor();
 assert.equal(Date.parse(await nearest(p).locator('time').getAttribute('datetime')),Date.parse(FIRST));const history=detail(p).locator('details.tcd-wide');await history.locator('summary').waitFor();assert.equal(await history.getAttribute('open'),null);assert.ok((await history.locator('summary').innerText()).includes('(16)'));await history.locator('summary').focus();await p.keyboard.press('Enter');await history.locator('li').first().waitFor();assert.equal(await history.locator('li').count(),6);await history.locator('summary').click();
 assert.ok((await nearest(p).innerText()).includes(timeRange(FIRST,zone)),zone+' class nearest local time');assert.ok((await nearest(p).innerText()).includes(new Intl.DateTimeFormat('ru-RU',{timeZone:zone,day:'numeric',month:'long'}).format(new Date(FIRST))),'local calendar date');
 const savedRule=schedule(p).locator('.tcd-rule-summary');await savedRule.waitFor();const projected=timeRange('2030-03-04T07:00:00Z',zone);assert.ok((await savedRule.innerText()).includes(projected),'stored Moscow regular rule projected in local viewer zone '+zone);
 await assertNoMsk(p,detail(p));
 await p.goto(f.url+'teacher.html?tas-view=lessons&tas-mode=day&tas-day='+day(FIRST,zone));
 const grid=p.locator('[data-tas-react-calendar-day]');await grid.waitFor();const event=grid.locator('[data-calendar-occurrence="'+n.nextLessonId+'"]');await event.waitFor();assert.ok((await event.innerText()).includes(timeRange(FIRST,zone)),zone+' same actual instant on daily calendar');
 await assertNoMsk(p,grid);
 const date=day(FIRST,zone);assert.ok(state.reads.some(r=>r.from===Date.parse(mockLocalInstant('2030-02-24',0,zone))&&r.to===Date.parse(mockLocalInstant('2030-04-08',0,zone))),'calendar bounded month reads use local midnight incl DST '+date+' '+zone);
 await p.goto(f.url+'teacher.html?tas-view=home');await p.locator('[data-tas-react-teacher-home]').waitFor();await p.locator('[data-home-select="'+n.nextLessonId+'"]').waitFor();assert.ok(state.reads.some(r=>r.from===Date.parse(mockLocalInstant(day(NOW,zone),0,zone))&&r.to===Date.parse(mockLocalInstant(shift(day(NOW,zone),1),0,zone))),'Home today read local midnight '+zone);await assertNoMsk(p,shell(p));
 await p.goto(f.url+'teacher.html?tas-view=lessons&tas-mode=day&tas-day='+date);await grid.waitFor();await event.waitFor();
 // Day/week/month must retain same actual lesson, local date, time; month omits time by design.
 await p.getByRole('button',{name:'Неделя',exact:true}).click();await p.locator('[data-tas-react-calendar-period]').waitFor();
 const weekEvent=p.locator('[data-period-event="'+n.nextLessonId+'"]');await weekEvent.waitFor();assert.ok((await weekEvent.innerText()).includes(timeRange(FIRST,zone)),'same instant week');await assertNoMsk(p,shell(p));
 await btn(p,'Месяц').click();await p.locator('[data-tas-react-calendar-period=month]').waitFor();assert.ok((await p.locator('[data-month-day="'+date+'"]').innerText()).includes(n.pupil),'month places event on viewer day');await assertNoMsk(p,shell(p));
 await p.getByRole('button',{name:'День',exact:true}).click();await grid.waitFor();await event.waitFor();
 const before=state.writes.length; await grid.locator('[data-slot-minute="540"]').click(); const dialog=planner(p);await dialog.waitFor();
 assert.equal(await scheduleDateValue(dialog,'Дата'),date);assert.equal(await dialog.getByLabel('Начало',{exact:true}).inputValue(),'09:00');await assertNoMsk(p,dialog);
 await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal(state.writes.length,before);
 await screenshot(p,zoneName(zone)+'-calendar');
 // Saved group lesson on the spring transition must be placed at actual local wall hour after DST jump.
 await p.goto(f.url+'teacher.html?tas-view=lessons&tas-mode=day&tas-day=2030-03-10');await grid.waitFor();const dst=grid.locator('[data-calendar-occurrence="'+uuid(950)+'"]');await dst.waitFor();const dstExpected=timeRange('2030-03-10T07:30:00Z',zone);assert.ok((await dst.innerText()).includes(dstExpected),'DST transition saved lesson local range '+dstExpected);await screenshot(p,zoneName(zone)+'-dst-calendar');
 if(zone==='America/New_York'){
  const writes=state.writes.length;await grid.locator('[data-slot-minute="135"]').click();await dialog.waitFor();await btn(dialog,'Разовое занятие').click();await dialog.getByLabel('Название',{exact:true}).fill('Синтетическое занятие в DST gap');await dialog.getByRole('checkbox',{name:/^Fixture Pupil/}).check();await btn(dialog,'Запланировать').click();await dialog.getByRole('alert').waitFor();assert.equal(state.writes.length,writes,'nonexistent 02:15 does not send write');await btn(dialog,'Отменить').click();await dialog.waitFor({state:'hidden'});
 }
}
async function studentCheck(browser,f,state,zone){const {ctx,p}=await contextFor(browser,f,state,{zone,role:'student'});try{
 await p.goto(f.url+'student.html');await shell(p,'student').waitFor();const lesson=p.getByRole('region',{name:'Ближайшее запланированное занятие',exact:true});await lesson.getByText(n.className,{exact:true}).waitFor();
 assert.equal(Date.parse(await lesson.locator('time').getAttribute('datetime')),Date.parse(FIRST));assert.ok((await lesson.innerText()).includes(timeRange(FIRST,zone)),zone+' student same instant local projection');assert.ok((await lesson.innerText()).includes(new Intl.DateTimeFormat('ru-RU',{timeZone:zone,day:'numeric',month:'long'}).format(new Date(FIRST))),'local student date');await assertNoMsk(p,lesson);await screenshot(p,zoneName(zone)+'-student');
 }finally{await ctx.close();}}

const weeklySwitch=p=>p.getByRole('switch',{name:'Повторять еженедельно',exact:true});
const switchChecked=async p=>weeklySwitch(p).evaluate(el=>el instanceof HTMLInputElement?el.checked:el.getAttribute('aria-checked')==='true');
async function ruleEditor(p){const trigger=btn(schedule(p),'Настроить регулярное расписание');await trigger.focus();await p.keyboard.press('Enter');const e=editor(p);await e.waitFor();return {e,trigger};}
const slots=e=>e.getByRole('group',{name:/^Время занятий \d+$/});
async function extraTime(e){const count=await slots(e).count();await btn(e,/^\+?\s*Ещё время$/).click();await slots(e).nth(count).waitFor();assert.equal(await slots(e).count(),count+1,'only an optional extra interval is added');return slots(e).nth(count);}
async function rowByStart(e,value){const all=slots(e);for(let i=0;i<await all.count();i++){const row=all.nth(i);if(await row.getByLabel('Начало',{exact:true}).inputValue()===value)return row;}throw Error('Missing editable slot '+value);}
async function weeklyDraft(p,row,{days=['Пн'],start='09:00',end='10:00',until='2030-03-18'}={}){
 assert.equal(await switchChecked(row),true,'weekly on by default for each new interval');
 const group=row.getByRole('group',{name:'Дни недели',exact:true});
 for(const name of ['Пн','Вт','Ср','Чт','Пт','Сб','Вс']){const b=btn(group,new RegExp('^'+name+' —')); if((await b.getAttribute('aria-pressed')==='true')!==days.includes(name))await b.click();}
 await row.getByLabel('Начало',{exact:true}).fill(start);await row.getByLabel('Конец',{exact:true}).fill(end);
 await chooseScheduleDate(p,row,'Повторять до',until);
}
async function checkTimeDateGeometry(row,dateLabel,endLabel,width){
 for(const target of [row.getByLabel('Начало',{exact:true}),row.getByLabel(endLabel,{exact:true}),scheduleDateButton(row,dateLabel)]){
  const b=await target.boundingBox(),font=await target.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
  assert.ok(b.width>=43&&b.height>=43,'time/date target 44px at '+width+': '+JSON.stringify(b));
  assert.ok(font>=18,'important date/time value >=18px at '+width+': '+font);
  assert.ok(await target.evaluate(el=>{const wrapper=el.closest('[data-schedule-time-field],[data-schedule-date-field]'),label=wrapper?.querySelector('.tsdl');return !!label&&label.getBoundingClientRect().bottom<=el.getBoundingClientRect().top+1;}),'label above corresponding control at '+width);
 }
 assert.equal(await row.locator('input[type=date],input[type=time]').count(),0,'no native system date or time picker in new schedule form');
}
async function daysLayout(row,width){
 const buttons=row.getByRole('group',{name:'Дни недели',exact:true}).getByRole('button');assert.equal(await buttons.count(),7);
 const geometry=await buttons.evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {x:r.x,y:r.y,w:r.width,h:r.height,color:s.color,font:parseFloat(s.fontSize),opacity:+s.opacity,text:el.innerText.trim()};}));
 const minWidth=width===320?33:width===390?39:43;
 assert.ok(geometry.every(x=>x.w>=minWidth&&x.h>=43&&x.font>=16&&x.opacity>.5&&!/rgba\([^)]*,\s*0\)/.test(x.color)&&x.text),'weekday labels visible, compact width exception on phone only: '+JSON.stringify(geometry));
 assert.ok(Math.max(...geometry.map(x=>x.y))-Math.min(...geometry.map(x=>x.y))<2,'seven weekdays on one row, no orphan day/trash');
 const remove=row.getByRole('button',{name:/^Убрать время/});if(await remove.count()){const trash=await remove.boundingBox(),field=await row.getByLabel('Начало',{exact:true}).boundingBox();assert.ok(trash.height>=43&&trash.width>=43&&Math.abs(trash.y+trash.height/2-(field.y+field.height/2))<35,'trash alongside time inputs, not separate row: '+JSON.stringify({trash,field}));}
}
async function switchVisual(row){const s=weeklySwitch(row);assert.ok(await s.evaluate(el=>{const svg=el instanceof HTMLInputElement?el.parentElement?.querySelector('svg'):el.querySelector('svg'),r=svg?.getBoundingClientRect(),knob=svg?.querySelector('circle');return !!r&&r.width>=30&&r.height>=16&&!!knob&&+knob.getAttribute('cx')>svg.viewBox.baseVal.width/2&&getComputedStyle(svg).visibility==='visible';}),'repeat ON visually rendered as a real switch track with knob on right');}
async function stickySave(p,e,height){const save=await btn(e,'Сохранить').boundingBox();assert.ok(save&&save.height>=43&&save.y>=0&&save.y+save.height<=height+1,'primary Save stays reachable inside viewport when editor scrolls: '+JSON.stringify(save));}
async function inspectPicker(p,row,label,width,height,name){
 const {trigger,picker}=await openScheduleDate(p,row,label);
 const bounds=await picker.boundingBox();assert.ok(bounds.x>=-1&&bounds.y>=-1&&bounds.x+bounds.width<=width+1&&bounds.y+bounds.height<=height+1,'calendar contained in viewport '+width+': '+JSON.stringify(bounds));
 const day=picker.locator('button[data-schedule-day]').or(picker.getByRole('button',{name:/^\d{4}-\d{2}-\d{2}$/})).first();await day.waitFor();const size=await day.boundingBox();assert.ok(size.width>=35&&size.height>=35,'calendar days usable at '+width+': '+JSON.stringify(size));
 await fits(p,width,height);await screenshot(p,name);
 if(width===1440)await sampleContrast(p,name,['[role=dialog][aria-label$=": выбрать дату"] button:not([disabled])','[role=dialog][aria-label$=": выбрать дату"] button[aria-pressed=true]','[role=dialog][aria-label$=": выбрать дату"] button[aria-selected=true]','[role=dialog][aria-label$=": выбрать дату"] [role=heading]']);
 await p.keyboard.press('Escape');await picker.waitFor({state:'hidden'});assert.equal(await trigger.getAttribute('aria-expanded'),'false');assert.ok(await trigger.evaluate(el=>el===document.activeElement),'calendar Escape returns focus to exact field');
}
async function keyboardDate(p,row,label,date){
 const original=await scheduleDateValue(row,label),{trigger,picker}=await openScheduleDate(p,row,label);
 // The selected date receives focus. Move one calendar day, then commit with keyboard.
 const originalButton=scheduleDayButton(picker,original);await originalButton.waitFor();assert.ok(await originalButton.evaluate(el=>el===document.activeElement),'selected date focused on opening');
 await p.keyboard.press('ArrowLeft');const next=scheduleDayButton(picker,date);await next.waitFor();assert.ok(await next.evaluate(el=>el===document.activeElement),'arrow moves to adjacent date');await p.keyboard.press('Enter');await picker.waitFor({state:'hidden'});
 assert.equal(await scheduleDateValue(row,label),date);assert.ok(await trigger.evaluate(el=>el===document.activeElement),'keyboard selection restores focus');
}
async function scheduleTests(p,f,zone,state,theme='mirror'){
 await openClass(p,f);await nearest(p).getByText('Нет запланированных занятий',{exact:true}).waitFor();
 assert.equal(await detail(p).getByRole('button',{name:/\+ Запланировать заняти|Разовое занятие/}).count(),0,'no leftover period/split planner action');
 const activeSummary=schedule(p).locator('.tcd-rule-summary');await activeSummary.waitFor();
 assert.ok((await activeSummary.innerText()).includes('10:00')&&!(await activeSummary.innerText()).includes('22:00'),'only active rule rows');assert.equal(await activeSummary.locator('li').count(),2,'separate weekday rows rather than one tiny chip');const font=await activeSummary.locator('time').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize));assert.ok(font>=15,'active time legible: '+font);
 await sampleContrast(p,zoneName(zone)+'-'+theme+'-class-default',['.tcd-rule-summary strong','.tcd-rule-summary time','.tcd-schedule .tcd-lessons-toolbar p','.tcd-schedule .tcd-lessons-toolbar button','.tcd-next button','.tcd-next h3']);
 await assertNoMsk(p,detail(p));
 let {e,trigger}=await ruleEditor(p);assert.doesNotMatch(await e.innerText(),/Отключён|22:00|Вернуть слот/,'disabled slot not rendered in editor');
 assert.equal(await slots(e).count(),1,'one existing editable row, no separate summary or edit form');assert.equal(await schedule(p).getByRole('button',{name:'Настроить регулярное расписание',exact:true}).count(),0,'no duplicate outer settings button while editor open');assert.equal(await schedule(p).getByText('Постоянные занятия',{exact:true}).count(),0,'no duplicate section caption while editing');const existing=await rowByStart(e,'10:00');assert.equal(await existing.getByLabel('Конец',{exact:true}).inputValue(),'11:00');assert.equal(await switchChecked(existing),true);assert.equal(await btn(existing,/^Пн —/).getAttribute('aria-pressed'),'true');assert.equal(await btn(existing,/^Вт —/).getAttribute('aria-pressed'),'true');assert.equal(await scheduleDateValue(existing,'Повторять до'),'2030-03-31');
 assert.equal(await e.getByRole('button',{name:/Добавить слот|Изменить слот|Вернуть слот|Готово/}).count(),0,'no staged Add or edit-mode buttons');
 for(const [w,h] of [[1440,900],[768,800],[390,844],[320,600]]){await p.setViewportSize({width:w,height:h});await e.evaluate(el=>el.scrollIntoView({block:'start'}));await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await fits(p,w,h);await daysLayout(slots(e).first(),w);await checkTimeDateGeometry(slots(e).first(),'Повторять до','Конец',w);await switchVisual(slots(e).first());await stickySave(p,e,h);await screenshot(p,zoneName(zone)+'-'+theme+'-single-editor-'+w);}
 await p.setViewportSize({width:1440,height:900});await keyboardDate(p,existing,'Повторять до','2030-03-30');
 const cancelRow=await extraTime(e);await weeklyDraft(p,cancelRow);assert.equal(state.writes.length,0,'add/edit/keyboard date remain local draft');
 // Incomplete/invalid time is never sent. Explicit save may be disabled or show accessible error.
 await cancelRow.getByLabel('Начало',{exact:true}).fill('25:00');if(await btn(e,'Сохранить').isEnabled()){await btn(e,'Сохранить').click();await e.getByRole('alert').first().waitFor();}assert.equal(state.writes.length,0,'invalid time must not write');
 await p.keyboard.press('Escape');await e.waitFor({state:'hidden'});
 assert.equal(state.writes.length,0,'cancel no persistence');await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Настроить регулярное расписание');assert.ok(await trigger.evaluate(el=>document.activeElement===el),'focus returns to editor trigger');
 ({e,trigger}=await ruleEditor(p));assert.equal(await slots(e).count(),1);assert.equal(await scheduleDateValue(slots(e).first(),'Повторять до'),'2030-03-31','cancel restores original date');
 const mondayRow=await extraTime(e);await weeklyDraft(p,mondayRow);const thursdayRow=await extraTime(e);await weeklyDraft(p,thursdayRow,{days:['Чт'],start:'18:00',end:'19:00',until:'2030-03-07'});assert.equal(await slots(e).count(),3);assert.equal(state.writes.length,0);
 // Four sizes and two themes of exact DOM; layout never overflows page. Use keyboard and zoom-independent target boxes.
 for(const [w,h] of [[1440,900],[768,800],[390,844],[320,600]]){
  await p.setViewportSize({width:w,height:h});await e.evaluate(el=>el.scrollIntoView({block:'start'}));await fits(p,w,h);
  for(const ctl of [weeklySwitch(slots(e).first()),btn(e,/^\+?\s*Ещё время$/),btn(e,'Сохранить'),btn(e,'Закрыть настройку расписания')]){const r=await ctl.boundingBox();assert.ok(r.width>=43&&r.height>=43,'touch target near 44 at '+w+': '+JSON.stringify(r)+' '+await ctl.innerText());}
  assert.equal(await e.getByRole('button',{name:'Сохранить',exact:true}).count(),1,'one primary save for all intervals');
  for(const row of await slots(e).all()){await checkTimeDateGeometry(row,'Повторять до','Конец',w);await daysLayout(row,w);}await stickySave(p,e,h);
  const overflow=await e.evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth}));assert.ok(overflow.scrollWidth<=overflow.width+1,JSON.stringify(overflow));
  await screenshot(p,zoneName(zone)+'-'+theme+'-class-editor-'+w);if(w===1440)await sampleContrast(p,zoneName(zone)+'-'+theme+'-editor',['.tcd-rule-editor h4','.tcd-slot-edit [role=switch]','.tcd-slot-edit [data-schedule-date-field] button','.tcd-slot-edit [data-schedule-time-field] input','.tcd-slot-edit button[aria-pressed=true]','.tcd-slot-edit button[aria-pressed=false]','.tcd-rule-editor button']);
  await inspectPicker(p,slots(e).first(),'Повторять до',w,h,zoneName(zone)+'-'+theme+'-class-picker-'+w);
 }
 await p.setViewportSize({width:1440,height:900});state.dropNext=true;
 await btn(e,'Сохранить').click();await e.getByRole('alert').waitFor();assert.equal(state.writes.length,1);const first=state.writes[0].body;
 assert.equal(first.classId,n.classId);assert.equal(first.classKind,'individual');assert.equal(first.changes.length,2,'two staged changes are one API mutation');const c=first.changes[0];assert.equal(c.repeatWeekly,true);assert.equal(c.daysMask,1);assert.equal(c.startMinute,540);assert.equal(c.durationMinutes,60);assert.equal(c.timeZoneId,zone);assert.equal(c.endsOn,'2030-03-18');assert.equal(first.changes[1].daysMask,8);assert.equal(first.changes[1].startMinute,1080);assert.equal(first.changes[1].endsOn,'2030-03-07');
 // Commit-with-lost-receipt retry. Both requests same ID, no duplicated instances.
 const retry=e.getByRole('button',{name:/Повторить сохранение|Сохранить/});await retry.click();await nearest(p).locator('time').waitFor();assert.equal(state.writes.length,2);assert.deepEqual(state.writes[0],state.writes[1]);
 const expected=[...['2030-03-04','2030-03-11','2030-03-18'].map(d=>mockLocalInstant(d,540,zone)),mockLocalInstant('2030-03-07',1080,zone)].sort();
 assert.deepEqual(state.lessons.map(l=>l.lessonAt).sort(),expected,'finite Mondays; DST uses stored local wall clock');
 assert.deepEqual(state.lessons[0].participants.map(x=>x.membershipId),[n.memberId]);assert.equal(Date.parse(await nearest(p).locator('time').getAttribute('datetime')),Date.parse(expected[0]),'nearest now sourced from saved lessons');
 assert.ok((await nearest(p).innerText()).includes('09:00–10:00'));await assertNoMsk(p,detail(p));
 await p.reload();await nearest(p).locator('time').waitFor();assert.equal(Date.parse(await nearest(p).locator('time').getAttribute('datetime')),Date.parse(expected[0]));assert.equal(state.writes.length,2);
 const grouped=schedule(p).locator('.tcd-rule-summary');assert.equal(await grouped.locator('li').count(),3,'one card per active weekday: Mon/Tue/Thu, not duplicate weekday cards');const monday=grouped.locator('li').filter({hasText:'Понедельник'});assert.equal(await monday.count(),1);assert.equal(await monday.locator('time').count(),2,'both Monday times remain clearly visible');assert.equal(await grouped.locator('time').count(),4,'all four saved active slot times');
 const quick=await detail(p).locator('.tcd-quick').boundingBox(),scheduleBox=await schedule(p).boundingBox();assert.ok(quick.height+60<scheduleBox.height,'quick actions should not stretch into empty oversized panel');
 await screenshot(p,zoneName(zone)+'-'+theme+'-class-after-save');
 await sampleContrast(p,zoneName(zone)+'-'+theme+'-class-saved',['.tcd-rule-summary strong','.tcd-rule-summary time','.tcd-rule-summary small','.tcd-next time','.tcd-next button','.tcd-next h3','.tcd-next p','.tcd-schedule [role=status]']);
 // Removing active rule is an explicit atomic change, never showing disabled rows or deleting existing lessons.
 ({e,trigger}=await ruleEditor(p));const old=await rowByStart(e,'10:00'),oldCount=await slots(e).count();await old.getByRole('button',{name:/^Убрать время/}).click();assert.equal(await slots(e).count(),oldCount-1,'removed draft row disappears immediately');assert.ok(await e.evaluate(el=>el.contains(document.activeElement)),'focus transferred to remaining row synchronously');await p.keyboard.press('Escape');await e.waitFor({state:'hidden'});assert.equal(state.writes.length,2,'remove cancel still no write');
 ({e,trigger}=await ruleEditor(p));await (await rowByStart(e,'10:00')).getByRole('button',{name:/^Убрать время/}).click();await btn(e,'Сохранить').click();await e.waitFor({state:'hidden'});assert.equal(state.writes.length,3);assert.deepEqual(state.writes[2].body.changes,[{ruleId:uuid(700),expectedRevision:1,remove:true}]);assert.equal(state.lessons.length,4,'no saved lesson deleted');
 ({e,trigger}=await ruleEditor(p));assert.doesNotMatch(await e.innerText(),/Отключён|22:00/);assert.equal(await slots(e).count(),2);assert.ok(!(await Promise.all((await slots(e).all()).map(row=>row.getByLabel('Начало',{exact:true}).inputValue()))).includes('10:00'),'removed old rule never rendered');await p.keyboard.press('Escape');await e.waitFor({state:'hidden'});
 // Switch off: one date, no weekday marking required; actual one-shot group lesson through same endpoint.
 await openClass(p,f,'group');({e,trigger}=await ruleEditor(p));assert.equal(await slots(e).count(),1,'single blank interval opens directly');const once=slots(e).first();assert.equal(await switchChecked(once),true);await weeklySwitch(once).click();assert.equal(await switchChecked(once),false);
 const preMissingDate=state.writes.length;await btn(e,'Сохранить').click();await e.getByRole('alert').filter({hasText:/Выберите дату/}).waitFor();assert.equal(state.writes.length,preMissingDate,'off mode requires an explicit date before any write');
 await chooseScheduleDate(p,once,'Дата занятия','2030-03-05');assert.equal(await scheduleDateButton(once,'Повторять до').count(),0);assert.equal(await once.getByRole('group',{name:'Дни недели'}).count(),0);
 const typed=once.getByLabel('Начало',{exact:true});await typed.fill('');await typed.pressSequentially('1400');assert.equal(await typed.inputValue(),'14:00','numeric typing formats local 24-hour time');await once.getByLabel('Конец',{exact:true}).fill('15:00');
 // A user adding just one date doesn't have to stage it: one direct save.
 await btn(e,'Сохранить').click();await nearest(p).locator('time').waitFor();
 assert.equal(state.writes.length,4);const off=state.writes[3].body;assert.equal(off.classId,g);assert.equal(off.classKind,'group');assert.equal(off.changes.length,1);assert.equal(off.changes[0].repeatWeekly,false);assert.equal(off.changes[0].startsOn,'2030-03-05');
 const newGroup=state.lessons.filter(l=>l.groupClassId===g);assert.equal(newGroup.length,1);assert.equal(newGroup[0].lessonAt,mockLocalInstant('2030-03-05',840,zone));assert.deepEqual(newGroup[0].participants.map(x=>x.membershipId).sort(),[n.memberId,uuid(23)].sort());assert.equal(state.rules.filter(r=>r.classId===g&&r.isActive).length,0,'one-off does not create repeating rule');
 assert.equal(Date.parse(await nearest(p).locator('time').getAttribute('datetime')),Date.parse(newGroup[0].lessonAt));
 await screenshot(p,zoneName(zone)+'-class-group-after-save');
}
async function calendarRepeat(p,f,zone,state){
 // Save repeating lesson in group through ordinary calendar click, without separate Period flow.
 const date='2030-03-11';await p.goto(f.url+'teacher.html?tas-view=lessons&tas-mode=day&tas-day='+date);
 const grid=p.locator('[data-tas-react-calendar-day]');await grid.waitFor();const before=state.writes.length;
 await grid.locator('[data-slot-minute="660"]').click();const d=planner(p);await d.waitFor();
 assert.equal(await switchChecked(d),true);assert.equal(await scheduleDateValue(d,'Дата'),date);assert.equal(await d.getByLabel('Начало',{exact:true}).inputValue(),'11:00');
 await chooseSelect(d.getByRole('combobox'), 'group:'+g);await switchVisual(d);await chooseScheduleDate(p,d,'Повторять до (включительно)','2030-03-18');assert.equal(await d.getByRole('button',{name:/^(30|60|90|120) мин$/}).count(),0,'no redundant duration buttons when end time is directly editable');await assertNoMsk(p,d);
 for(const [w,h] of [[1440,900],[768,800],[390,844],[320,600]]){await p.setViewportSize({width:w,height:h});await checkTimeDateGeometry(d,'Дата','Окончание',w);await fits(p,w,h);await screenshot(p,zoneName(zone)+'-global-calendar-weekly-'+w);await inspectPicker(p,d,'Повторять до (включительно)',w,h,zoneName(zone)+'-global-calendar-picker-'+w);}
 await p.setViewportSize({width:1440,height:900});await screenshot(p,zoneName(zone)+'-calendar-weekly');
 await btn(d,'Сохранить занятия').click();await d.waitFor({state:'hidden'});assert.equal(state.writes.length,before+1);
 const saved=state.writes.at(-1);assert.equal(saved.path,'teacher/schedule-rules/apply');assert.equal(saved.body.classId,g);assert.equal(saved.body.classKind,'group');assert.equal(saved.body.changes.length,1);assert.equal(saved.body.changes[0].timeZoneId,zone);assert.equal(saved.body.changes[0].repeatWeekly,true);assert.equal(saved.body.changes[0].startMinute,660);assert.equal(saved.body.changes[0].endsOn,'2030-03-18');
 const matches=state.lessons.filter(l=>l.groupClassId===g&&time(l.lessonAt,zone)==='11:00');assert.deepEqual(matches.map(l=>l.lessonAt).sort(),['2030-03-11','2030-03-18'].map(day=>mockLocalInstant(day,660,zone)));
 await grid.locator('[data-calendar-occurrence="'+matches[0].id+'"]').waitFor();assert.equal(await grid.locator('[data-calendar-occurrence]').filter({hasText:'11:00–12:00'}).count(),1,'finite saved recurrence does not create virtual duplicate');
 // Toggle off to use the ordinary supported single-lesson path, retaining local input conversion.
 state.allowSingle=true;await grid.locator('[data-slot-minute="960"]').click();await d.waitFor();await chooseSelect(d.getByRole('combobox'),'group:'+g);await weeklySwitch(d).click();assert.equal(await switchChecked(d),false);assert.equal(await scheduleDateButton(d,'Повторять до (включительно)').count(),0);await d.getByLabel('Название',{exact:true}).fill('Синтетическое разовое занятие');await btn(d,'Запланировать').click();await d.waitFor({state:'hidden'});
 assert.equal(state.writes.length,before+2);const single=state.writes.at(-1);assert.equal(single.path,'teacher/lessons');assert.equal(single.body.groupClassId,g);assert.equal(Date.parse(single.body.lessonAt),Date.parse(mockLocalInstant(date,960,zone)));assert.deepEqual(single.body.participants.map(x=>x.membershipId).sort(),[n.memberId,uuid(23)].sort());
}

const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const report=[];
try{
 for(const zone of ['Europe/Moscow','America/New_York']){
  const fixture=await makeIntegrationFixture(),state=synthetic(zone);state.rules[0].timeZoneId='Europe/Moscow';if(process.env.TAS_BASELINE!=='1')state.lessons.push(...Array.from({length:16},(_,i)=>makeLesson(uuid(800+i),new Date(Date.parse(NOW)-(i+1)*86400000).toISOString(),'individual',60,'Синтетическое прошедшее '+i)));
  const {ctx,p}=await contextFor(browser,fixture,state,{zone});
  try{
   if(process.env.TAS_BASELINE==='1'){
    await openClass(p,fixture);await nearest(p).locator('time').waitFor();await btn(schedule(p),'Настроить регулярное расписание').click();const old=editor(p);await old.waitFor();assert.equal(await old.locator('input[type=date],input[type=time]').count(),3,'prior form uses three system date/time inputs');assert.equal(await btn(old,'Добавить слот').count(),1,'prior staging button beside time fields');assert.ok(await old.locator('.tcd-draft-rules').count(),'prior existing intervals separate from edit controls');
    const oldFont=await old.getByLabel('Начало',{exact:true}).evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
    for(const [w,h] of [[1440,900],[768,800],[390,844],[320,600]]){await p.setViewportSize({width:w,height:h});await old.evaluate(el=>el.scrollIntoView({block:'start'}));await screenshot(p,zoneName(zone)+'-baseline-editor-'+w);}
    console.log('BASELINE',zone,JSON.stringify({nativeControls:3,stagedButton:true,oldTimeFont:oldFont}));
   }else{
    await nearAndCalendar(p,fixture,zone,state);await studentCheck(browser,fixture,state,zone);
    report.push(zone+' day boundary and same instant class/calendar/student local time, local input+cancel');
   }
   if(process.env.TAS_BASELINE!=='1'){
    const scheduled=synthetic(zone,{initial:false}),target=await contextFor(browser,fixture,scheduled,{zone,theme:process.env.TAS_THEME||'mirror'});
    try{await scheduleTests(target.p,fixture,zone,scheduled,process.env.TAS_THEME||'mirror');await calendarRepeat(target.p,fixture,zone,scheduled);report.push(zone+' unified schedule apply (3 Monday + 1 Thursday in one mutation, DST, retry, reload, active-only remove, group off, calendar weekly/off)');}
    finally{await target.ctx.close();}
    assert.deepEqual(scheduled.errors,[]);assert.deepEqual(scheduled.dialogs,[]);assert.deepEqual(scheduled.external,[]);assert.deepEqual(scheduled.unexpectedWrites,[]);
   }
   assert.deepEqual(state.errors,[]);assert.deepEqual(state.dialogs,[]);assert.deepEqual(state.external,[]);assert.deepEqual(state.unexpectedWrites,[]);assert.deepEqual(fixture.failures,[]);
  }finally{await ctx.close();await fixture.close();}
 }
 console.log('PASS',report,'screenshots',output);
}finally{await browser.close();}
