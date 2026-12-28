
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chooseSelect,selectValue} from './select-browser-helpers.mjs';
import {auditHomeworkScreen,auditHomeworkThemes} from './native-homework-design-audit.mjs';
import {auditHomeworkImpeccable} from './native-homework-impeccable-audit.mjs';

async function settle(page){
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
}
async function responseOn(page,role,predicate,action){
 const [r]=await Promise.all([page.waitForResponse(r=>{const u=new URL(r.url());return r.request().method()==='GET'&&u.pathname.endsWith('/'+role+'/practice/tasks')&&predicate(u.searchParams)}, {timeout:20000}),action()]);
 assert.equal(r.status(),200);
 return r.json();
}
export async function auditPracticeUx(page,role,output){
 const root=page.locator('[data-practice-role="'+role+'"]');
 await root.waitFor();
 await chooseSelect(root.getByRole('combobox',{name:'Предмет и экзамен'}),{label:'ОГЭ · Математика'});
 await root.getByRole('tab',{name:'Банк задач',exact:true}).click();
 const active=root.getByRole('tabpanel',{name:'Банк задач',exact:true});
 await chooseSelect(active.getByRole('combobox',{name:'Номер задачи'}),'6');
 const card=active.locator('[data-practice-task]').first();
 await card.waitFor();
 const toggle=active.getByRole('button',{name:/^Фильтры/});
 assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 for(const n of ['Тема и подтема','Банк задач','Сложность'])
  assert.equal(await active.getByRole('combobox',{name:n,exact:true}).count(),0,'advanced filter hidden initially: '+n);
 await toggle.focus();
 await page.keyboard.press('Enter');
 assert.equal(await toggle.getAttribute('aria-expanded'),'true');
 const filter=active.locator('.practice-filter-panel');
 await filter.waitFor();
 const difficulty=filter.getByRole('combobox',{name:'Сложность',exact:true});
 await difficulty.click();
 assert.equal(await difficulty.getAttribute('aria-expanded'),'true');
 await page.keyboard.press('Escape');
 assert.equal(await difficulty.getAttribute('aria-expanded'),'false','Escape closes nested select first');
 assert.equal(await toggle.getAttribute('aria-expanded'),'true','outer filter remains open');
 // Same API used by production. A bank that has only tasks 1..4 must return zero #6.
 const result=await responseOn(page,role,p=>p.get('number')==='6'&&p.get('bankId')==='qa-partial-bank',
  ()=>chooseSelect(filter.getByRole('combobox',{name:'Банк задач',exact:true}),'qa-partial-bank'));
 assert.equal(result.total,0);
 assert.equal(await toggle.getAttribute('aria-expanded'),'true','portal option click must not close filters');
 await active.getByText('По выбранным условиям задач нет.',{exact:true}).waitFor();
 assert.match(await toggle.innerText(),/1/,'active filter count remains visible');
 const reset=filter.getByRole('button',{name:/^Сбросить/});
 const restored=await responseOn(page,role,p=>p.get('number')==='6'&&!p.has('bankId'),()=>reset.click());
 assert.ok(restored.total>0);
 await card.waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 assert.equal(await toggle.evaluate(el=>document.activeElement===el),true,'Escape returns focus to trigger');
 // The first task condition must remain the main content, not a row of fields.
 const original=page.viewportSize(),metrics=[];
 const condition=card.getByText(/^QA номер 6:/).first();await condition.waitFor();
 for(const width of [320,375,390,768,1440,2048]){
  await page.setViewportSize({width,height:width>=1440?1000:844});
  await root.evaluate(el=>{for(let p=el;p;p=p.parentElement){if(p.scrollHeight>p.clientHeight)p.scrollTop=0;}});
  await settle(page);
  const a=await root.boundingBox(),b=await condition.boundingBox(),c=await card.boundingBox();
  assert.ok(a&&b&&c);
  if(width>=1440){
   assert.ok(b.y-a.y<=280,role+' condition begins '+(b.y-a.y)+'px after practice start; budget 280');
   assert.ok(c.width<=1300,role+' card too wide '+c.width);
  }
  const measurement=await active.evaluate(el=>{
   const toolbar=el.querySelector('.practice-toolbar'),controls=[...toolbar.querySelectorAll('.tas-select-trigger,input,button')].filter(n=>n.getClientRects().length);
   const visibleSelect=toolbar.querySelector('.tas-select-trigger'),wrapper=visibleSelect.closest('.tas-select');
   const ws=wrapper?getComputedStyle(wrapper):null;
   const cs=getComputedStyle(el.querySelector('[data-practice-task]'));
   return {pageWidth:innerWidth,scrollWidth:document.documentElement.scrollWidth,
    minControlHeight:Math.min(...controls.map(n=>n.getBoundingClientRect().height)),selectOuterBorder:ws?parseFloat(ws.borderTopWidth):0,cardBg:cs.backgroundColor,cardGradient:cs.backgroundImage};
  });
  assert.ok(measurement.scrollWidth<=width+1,role+' overflow at '+width);
  assert.equal(measurement.selectOuterBorder,0,'no duplicate outer frame on select');
  assert.equal(measurement.cardGradient,'none','task text surface must be calm, not gradient');
  metrics.push({width,conditionOffset:b.y-a.y,taskWidth:c.width,...measurement});
  if(output)await page.screenshot({path:join(output,role+'-practice-ux-'+width+'.png'),animations:'disabled'});
 }
 if(original)await page.setViewportSize(original);
 await writeFile(join(output,role+'-practice-layout.json'),JSON.stringify(metrics,null,2));
 await auditHomeworkThemes(page,{label:role+'-practice-bank',artifactDir:output,root});
 if(role==='teacher')await auditHomeworkImpeccable(page,{label:'teacher-practice-bank',artifactDir:output});
 // Actual search, reveal and selection flow remain available.
 const q=active.getByLabel('Поиск задачи',{exact:true});await q.fill('QA номер 6');
 const searched=await responseOn(page,role,p=>p.get('search')==='QA номер 6',()=>q.press('Enter'));
 assert.ok(searched.total>0,'search returns seeded task');
 await card.waitFor();
 // Clear query before navigating out; no write to real users.
 await q.fill('');await q.press('Enter');
 console.log('PASS practice '+role+': real filters/reset/search, nested popover Escape + focus, 6 viewports, 12 themes');
}


export async function assertHomeworkDensity(page,compose,builder,output){
 const original=page.viewportSize(),body=compose.locator('.tas-dz-drawer-body'),condition=builder.locator('[data-tas-bank-task] .tdz-native-statement').first(),footer=compose.locator('.tdz-wizard-actions'),measurements=[];
 await condition.waitFor();
 for(const width of [1440,2048,390,320]){
  await page.setViewportSize({width,height:width>=1440?1000:844});
  await body.evaluate(el=>{el.scrollTop=0;});
  await settle(page);
  const a=await body.boundingBox(),b=await condition.boundingBox(),f=await footer.boundingBox();
  assert.ok(a&&b&&f);
  const filter=builder.locator('.tdz-native-filter-disclosure summary');
  const box=await filter.boundingBox();assert.ok(box);
  const controls=await builder.locator('.tdz-native-filters').evaluate(el=>[...el.querySelectorAll('button.tas-select-trigger,input:not([type=hidden]),summary')].filter(n=>n.getClientRects().length&&n.getBoundingClientRect().width>0).map(n=>({label:n.getAttribute('aria-label')||n.textContent,height:n.getBoundingClientRect().height})));
  assert.ok(controls.length>=4);
  assert.ok(controls.every(c=>c.height>=43.5),'native builder toolbar touch targets '+JSON.stringify(controls));
  assert.ok(box.height<=50,'filter trigger wrapped into a tall row at '+width);
  if(width>=1440)assert.ok(b.y-a.y<=350,'first task condition is '+(b.y-a.y)+'px after drawer body, budget 350');
  if(width===390)assert.ok(b.y<=570,'mobile first condition begins at '+b.y+'px, budget 570');
  assert.ok(f.y+f.height<=page.viewportSize().height+1,'sticky footer remains inside viewport');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'homework outer document overflow');
  if(width===390){
   await page.screenshot({path:join(output,'teacher-builder-390-density.png'),animations:'disabled'});
   await compose.getByRole('button',{name:/^Выбрано:/}).click();
   await settle(page);
   const pin=await builder.locator('[data-tas-selected-pins] h3').boundingBox(),after=await footer.boundingBox();
   assert.ok(pin&&after&&pin.y>=a.y-2&&pin.y+pin.height<=after.y+2,'basket jump exposes heading above sticky footer');
   await page.screenshot({path:join(output,'teacher-builder-390-basket-jump.png'),animations:'disabled'});
   await body.evaluate(el=>{el.scrollTop=0;});
  }
  measurements.push({width,firstAbsolute:b.y,firstAfterBody:b.y-a.y,footer:f,filterHeight:box.height,controls});
  await page.screenshot({path:join(output,'teacher-builder-'+width+'-density.png'),animations:'disabled'});
 }
 if(original)await page.setViewportSize(original);
 await body.evaluate(el=>{el.scrollTop=0;});
 await writeFile(join(output,'teacher-builder-density.json'),JSON.stringify(measurements,null,2));
 console.log('PASS homework native builder density, compact filter, sticky footer & mobile basket jump',JSON.stringify(measurements.map(x=>({width:x.width,firstAfterBody:x.firstAfterBody,firstAbsolute:x.firstAbsolute,filterHeight:x.filterHeight}))));
}

