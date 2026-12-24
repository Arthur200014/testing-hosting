import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),errors=[];
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--disable-dev-shm-usage']});
const btn=(page,name)=>page.getByRole('button',{name,exact:true});
const suites={
 teacher:[['students','Ученики','lesson'],['homework','Домашние задания','review'],['library','Библиотека','library'],
 ['studio','TAS Studio','library'],['results','Результаты','results'],['report','Аналитика и финансы','wait'],
 ['invoices','Счета учеников','wait'],['subscriptions','Абонементы','wait'],['profile','Профиль','neutral'],
 ['workspaceAccess','Доступ команды','neutral']],
 student:[['works','Сегодня','lesson'],['files','Файлы от преподавателя','library'],
 ['recordings','Записи занятий','lesson'],['announcements','Объявления классов','lesson'],['studio','Уроки Studio','library'],
 ['account','Fixture Student Account','neutral']],
};
async function ready(page,name,tone){
 const head=page.getByRole('heading',{name,exact:true,level:1});
 await head.waitFor();
 assert.equal(await head.count(),1,name+' must stay a single accessible H1');
 const geom=await head.evaluate(heading=>{
  const mark=heading.querySelector('.tas-chapter-mark'),glyph=mark.querySelector('svg');
  const box=mark.getBoundingClientRect(),label=heading.querySelector('.tas-chapter-label').getBoundingClientRect();
  const css=getComputedStyle(mark);
  const luminance=color=>{
   const c=color.match(/\d+(?:\.\d+)?/g).slice(0,3).map(n=>Number(n)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
   return .2126*c[0]+.7152*c[1]+.0722*c[2];
  };
  const pair=[luminance(css.color),luminance(css.backgroundColor)].sort((a,b)=>a-b);
  return {tone:heading.dataset.chapterTone,hidden:mark.getAttribute('aria-hidden'),boundary:box.left>=0&&label.right<=innerWidth+1&&label.left>=box.right,
   size:glyph.getBoundingClientRect().width,ratio:(pair[1]+.05)/(pair[0]+.05),path:glyph.querySelector('path').getAttribute('d')};
 });
 assert.equal(geom.tone,tone,name);assert.equal(geom.hidden,'true');
 assert.ok(geom.boundary&&geom.size>=10,name+' clipped or collapsed: '+JSON.stringify(geom));
 assert.ok(geom.ratio>=3,name+' glyph has insufficient contrast: '+geom.ratio);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' caused horizontal overflow');
 return geom.path;
}
async function run(role){
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce'});
 try{
  await ctx.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:fixture.origin,httpOnly:true}]);
  await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort('blockedbyclient');
   if(u.pathname.endsWith('/api/v1/teacher/studio/lessons')||u.pathname.endsWith('/api/v1/student/studio/sessions'))return r.fulfill({json:[]});
   if(u.pathname.endsWith('/api/v1/student/studio/assignments'))return r.fulfill({json:{items:[],nextOffset:null}});
   return r.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(7500);page.on('pageerror',err=>errors.push(err.message));
  await page.goto(fixture.url+role+'.html');
  const shell=page.locator('[data-tas-react-shell][data-cabinet-role="'+role+'"]'),retry=btn(page,'Повторить');
  await shell.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await shell.waitFor();
  for(const [width,theme] of [[1440,'mirror'],[768,'copper'],[390,'graphite'],[320,'pearl']]){
   await page.setViewportSize({width,height:900});
   const prefs=btn(page,'Оформление');
   if(!await prefs.isVisible())await btn(page,'Открыть меню').click();
   await prefs.click();const themePicker=page.getByRole('combobox',{name:'Цветовая тема'});
   await chooseSelect(themePicker,theme);
   await page.keyboard.press('Escape');
   await page.locator('[data-tas-appearance][data-theme-id="'+theme+'"]').waitFor();
   const glyphs=new Set();
   for(const [route,name,tone] of suites[role]){
    const nav=page.locator('[data-cabinet-nav="'+route+'"]');
    if(!await nav.isVisible())await btn(page,'Открыть меню').click();
    await nav.click();await page.locator('[data-cabinet-route="'+route+'"]').waitFor();
    glyphs.add(await ready(page,name,tone));
   }
   assert.ok(glyphs.size>=4,role+' headings use different meaningful marks');
  }
  console.log('PASS '+role+' chapter markers: '+suites[role].length+' routes at 320/390/768/1440, four existing palettes, visible native H1s, contrast and no horizontal overflow');
 }finally{await ctx.close();}
}
try{await run('teacher');await run('student');assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);}
finally{await browser.close();await fixture.close();}
