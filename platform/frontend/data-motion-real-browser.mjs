import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {makeIntegrationFixture,dimensions} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
// Actual manifest-pinned cabinets, ordinary clicks/scroll and real-time WAAPI.
// All read responses are synthetic, exact and deterministic; no business writes.
const fixture=await makeIntegrationFixture({classStatistics:true,legacyPupil:true});
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--disable-dev-shm-usage']});
const track={exam:'ЕГЭ (профильный уровень)',subject:'Математика'},catalog={tracks:[track],banks:[{id:'qa-bank',title:'Тестовый банк'}],topics:[{...track,number:6,topic:'Вычисления',subtopic:'',count:10},{...track,number:8,topic:'Функции',subtopic:'',count:12}],difficulties:['1','2'],variantCollections:[],skillCategories:[]};
const uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
const year=fixture.today.slice(0,4),month=fixture.today.slice(5,7);
const invoices=[['01',2600],['04',8900],['08',5100],[month,12500.5]].map(([m,paid],i)=>({id:uid(200+i),membershipId:dimensions.memberId,studentName:'Fixture Pupil',description:'Синтетическое занятие '+(i+1),amount:paid+1000,paid,dueOn:year+'-'+m+'-01',createdAt:year+'-'+m+'-01T10:00:00Z',cancelledAt:null}));
const mocks=[12,19,17,26].map((score,i)=>({membershipId:dimensions.memberId,mockId:'motion-mock-'+i,mockDate:year+'-'+month+'-0'+(i+1),variantName:'Пробник '+(i+1),score,primaryScore:score,maxPrimaryScore:32,scorePercent:Math.round(score*100/32),gradeMark:null}));
const tests=[40,75,90].map((percent,i)=>({membershipId:dimensions.memberId,testId:'motion-test-'+i,topic:'Синтетическая тема '+(i+1),taskNumber:i+1,correct:percent,total:100,percent,completedAt:year+'-'+month+'-0'+(i+1)+'T10:00:00Z',durationSeconds:60,moscowMonthKey:year+'-'+month}));
const json=(r,value)=>r.fulfill({contentType:'application/json',body:JSON.stringify(value)});
const errors=[],unexpectedWrites=[];const frameDir=process.env.TAS_DATA_VIDEO_DIR;
async function context(role,width=1440,reducedMotion='no-preference'){
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:900},reducedMotion,serviceWorkers:'block'});
 await ctx.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
 await ctx.route('**/*',r=>{const u=new URL(r.request().url()),path=u.pathname;if(u.origin!==fixture.origin)return r.abort();
  if(r.request().method()!=='GET'&&/\/api\/v1\//.test(path)){unexpectedWrites.push(path);return r.fulfill({status:403,body:'QA read only'});}
  if(path.endsWith('/teacher/tuition-invoices')&&!u.searchParams.has('summary'))return json(r,invoices);
  const payment=invoices.find(v=>path.endsWith('/teacher/tuition-invoices/'+v.id+'/payments'));if(payment)return json(r,[{id:uid(300+invoices.indexOf(payment)),amount:payment.paid,receivedOn:payment.dueOn,note:null,recordedAt:payment.createdAt}]);
  if(path.endsWith('/teacher/mocks/results'))return json(r,mocks);
  if(path.endsWith('/teacher/tests/attempts'))return json(r,tests);
  if(path.endsWith('/practice/catalog'))return json(r,catalog);
  if(path.endsWith('/practice/skills'))return json(r,{items:[],total:0,offset:0,limit:20});
  return r.continue();});
 const page=await ctx.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(String(e)));
 await page.addInitScript(()=>{window.motionEvents=[];new MutationObserver(records=>{for(const r of records){if(r.attributeName!=='data-motion-running'||r.oldValue!==null)continue;const el=r.target,type=el.getAttribute('data-tas-data-motion');requestAnimationFrame(()=>{const active=type==='count'?el.querySelector('.tas-data-number-visual')?.textContent!==''&&el.hasAttribute('data-motion-running'):el.getAnimations({subtree:true}).some(a=>a.playState==='running');if(active)window.motionEvents.push({type,route:document.querySelector('[data-cabinet-route]')?.getAttribute('data-cabinet-route'),final:el.querySelector('.tas-data-number-final')?.textContent??'',time:performance.now()})});}}).observe(document,{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['data-motion-running']});});
 await page.goto(fixture.url+role+'.html');const shell=page.locator('[data-tas-react-shell][data-cabinet-role='+role+']');if(role==='teacher'){const retry=page.getByRole('button',{name:'Повторить',exact:true});await shell.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();}await shell.waitFor();return {ctx,page};
}
async function nav(page,id){const bar=page.locator('[data-cabinet-nav='+id+']');if(!await bar.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await bar.click();await page.locator('[data-cabinet-route='+id+']').waitFor();}
async function seen(page,kind,route,before=0){await page.waitForFunction(({kind,route,before})=>window.motionEvents.slice(before).some(e=>e.type===kind&&e.route===route),{kind,route,before});}
const count=page=>page.evaluate(()=>window.motionEvents.length);
const calm=page=>page.waitForTimeout(1150);
async function clip(page,name,action){if(!frameDir)return action();
 await mkdir(frameDir,{recursive:true});const folder=join(frameDir,name);await mkdir(folder,{recursive:true});const cdp=await page.context().newCDPSession(page),frames=[];
 const frame=e=>{frames.push({bytes:Buffer.from(e.data,'base64'),time:Date.now()});void cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});};
 cdp.on('Page.screencastFrame',frame);await cdp.send('Page.startScreencast',{format:'jpeg',quality:90,maxWidth:1440,maxHeight:900,everyNthFrame:1});
 const start=Date.now();try{await page.waitForTimeout(450);await action();await page.waitForTimeout(450);}finally{await cdp.send('Page.stopScreencast');cdp.off('Page.screencastFrame',frame);await cdp.detach();}
 assert.ok(frames.length>10,'real browser frames must change');const end=Date.now(),lines=[];
 for(let i=0;i<frames.length;i++){const file='frame-'+String(i).padStart(5,'0')+'.jpg';await writeFile(join(folder,file),frames[i].bytes);lines.push('file '+file,'duration '+Math.max(.016,((frames[i+1]?.time??end)-frames[i].time)/1000).toFixed(3));}
 lines.push('file frame-'+String(frames.length-1).padStart(5,'0')+'.jpg');await writeFile(join(folder,'frames.txt'),lines.join('\n')+'\n');
 const out=join(frameDir,name+'.mp4'),enc=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','concat','-safe','0','-i','frames.txt','-vf','fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2'+(process.env.TAS_DATA_LOCAL_LABEL?",pad=iw:ih+36:0:36:color=0x18202c,drawtext=text='LOCAL | Synthetic test data':fontsize=18:fontcolor=white:x=14:y=8":''),'-c:v','libx264','-preset','fast','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',out],{cwd:folder,encoding:'utf8'});assert.equal(enc.status,0,enc.stderr);console.log('VIDEO',out,frames.length,'browser frames',Math.round((end-start)/1000)+'s wall-clock');
}
try{
 const {ctx,page}=await context('teacher');try{
  await seen(page,'count','home');await calm(page);
  await clip(page,'01-counters',async()=>{
   const start=await count(page);await nav(page,'report');const income=page.locator('[data-finance-income] .tas-data-number-final');await income.waitFor();await page.waitForFunction(()=>document.querySelector('[data-finance-income] .tas-data-number-final')?.textContent?.includes('12')||document.querySelector('[data-finance-income] .tas-data-number-final')?.textContent?.includes('12500'));await seen(page,'count','report',start);await calm(page);
   const n=await count(page);await page.getByRole('group',{name:'Период',exact:true}).getByRole('button',{name:'Год',exact:true}).click();await seen(page,'count','report',n);const values=await page.evaluate(async()=>{const el=document.querySelector('[data-finance-income] .tas-data-number-visual'),out=[];for(let i=0;i<5;i++){await new Promise(r=>setTimeout(r,100));out.push(Number(el.textContent.replace(/[^\d,]/g,'').replace(',','.')))}return out});assert.ok(new Set(values.filter(v=>v>0&&v<29100.5)).size>=3,JSON.stringify(values));assert.ok(values.every((v,i)=>!i||v>=values[i-1]),JSON.stringify(values));await calm(page);
   assert.match(await income.textContent(),/29[\s\u00a0\u202f]?100,50/); // exact total of synthetic receipts
   const stable=await count(page);await page.getByRole('group',{name:'Период',exact:true}).getByRole('button',{name:'Год',exact:true}).click();await calm(page);assert.equal(await count(page),stable,'same period must not replay');
   await nav(page,'practice');const root=page.locator('[data-practice-role=teacher]');await root.getByRole('tab',{name:'Конструктор'}).click();const total=root.locator('.practice-constructor-summary .tas-data-number-final');await total.waitFor();const before=await count(page);await root.getByRole('button',{name:/Добавить № 6/}).first().click();await seen(page,'count','practice',before);await calm(page);assert.equal(await total.textContent(),'1');
   await root.getByRole('button',{name:/Добавить № 6/}).first().click();await calm(page);assert.equal(await total.textContent(),'2');
  });
  await clip(page,'02-charts-and-bars',async()=>{
   let start=await count(page);await nav(page,'results');await chooseSelect(page.locator('.tas-results-filters').getByLabel('Ученик',{exact:true}),dimensions.memberId);
   const chart=page.locator('.tas-results-chart-mock .tas-results-chart-plot');await chart.locator('polyline').waitFor();await chart.scrollIntoViewIfNeeded();await seen(page,'line','results',start);await calm(page);assert.equal(await chart.locator('.tas-results-dot').count(),4);
   start=await count(page);await page.getByRole('tablist',{name:'Разделы результатов'}).getByRole('tab',{name:'По номерам'}).click();const bars=page.locator('.tas-results-numbers');await bars.waitFor();await bars.scrollIntoViewIfNeeded();await seen(page,'fill','results',start);await calm(page);assert.ok(await bars.locator('i[data-tas-data-motion=fill]').count()>=3);
   start=await count(page);await nav(page,'report');const fin=page.locator('.tas-fin-chart');await fin.waitFor();await fin.scrollIntoViewIfNeeded();await seen(page,'fill','report',start);await calm(page);assert.ok(await fin.locator('i[data-tas-data-motion=fill]').count()===12);
  });
  console.log('PASS teacher real navigation and interactions: Home counts, finance period, constructor count, mock line, task bars, annual columns');
 }finally{await ctx.close();}
 const {ctx:student,page:sp}=await context('student',390);try{
  await nav(sp,'practice');const root=sp.locator('[data-practice-role=student]');const entry=root.locator('[data-practice-entry]');const skills=root.getByRole('tab',{name:'Навыки'});await entry.or(skills).first().waitFor();if(await entry.isVisible())await entry.getByRole('button',{name:'ЕГЭ (профильный уровень) · Математика',exact:true}).click();
  await root.getByRole('tab',{name:'Навыки'}).click();await root.getByRole('button',{name:'Начать: Устный счёт'}).click();await root.getByRole('button',{name:'Начать тренировку'}).click();const session=root.locator('[data-trainer=mental]');await session.waitFor();const fraction=session.locator('mfrac').first();const [numerator,denominator]=await fraction.evaluate(e=>Array.from(e.children).map(n=>Number(n.textContent)));assert.ok(Number.isFinite(numerator/denominator));
  await session.getByRole('textbox',{name:'Ваш ответ'}).fill(String(numerator/denominator));let n=await count(sp);await session.getByRole('button',{name:'Проверить',exact:true}).click();await session.getByRole('status').filter({hasText:'Верно!'}).waitFor();await seen(sp,'count','practice',n);await calm(sp);assert.equal(await session.locator('.tas-data-number-final').textContent(),'1');
  n=await count(sp);await session.getByRole('button',{name:'Следующее →'}).click();await seen(sp,'fill','practice',n);await calm(sp);assert.equal(await session.getByRole('progressbar',{name:'Прогресс'}).getAttribute('value'),'1');assert.equal(await session.getByRole('progressbar',{name:'Прогресс'}).getAttribute('max'),'10');assert.equal(await sp.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);console.log('PASS student mobile genuine calculated answer: numeric score counts, real progress grows, no official write');
 }finally{await student.close();}
 assert.deepEqual(errors,[]);assert.deepEqual(unexpectedWrites,[]);assert.deepEqual(fixture.failures,[]);
}finally{await browser.close();await fixture.close();}
