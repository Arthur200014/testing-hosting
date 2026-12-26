import {chooseSelect,selectValue} from "../../../../select-browser-helpers.mjs";
import assert from 'node:assert/strict';

/** Called by the canonical cabinet suite against its existing synthetic fixture only. */
export async function checkClassCatalog(page,env){
 const first=env.requests.length;
 await env.go('overview');
 const catalog=page.getByRole('region',{name:'Мои классы',exact:true});
 const search=catalog.getByRole('searchbox',{name:'Поиск',exact:true});
 const program=catalog.getByRole('combobox',{name:'Программа',exact:true});
 const rows=catalog.getByRole('article');
 await catalog.getByText('2 класса',{exact:true}).waitFor();
 assert.equal(await catalog.locator('.tas-classes-filter [data-tas-surface]').count(),0,'search and program sit directly on the page');
 assert.equal(await catalog.getByRole('searchbox').count(),1);
 assert.equal(await catalog.getByRole('combobox').count(),1);
 for(const name of ['Активные','Архив','Статистика','Фильтры','Любые занятия','Все форматы','По ближайшему уроку']){
  assert.equal(await catalog.getByText(name,{exact:true}).count(),0,name+' should not appear');
 }
 assert.equal(await catalog.getByText('Ученики без класса',{exact:true}).count(),0);
 assert.equal(await rows.count(),2);

 await chooseSelect(program,'Fixture Program');
 assert.equal(await selectValue(program),'Fixture Program');
 await search.fill('  fixture class  ');
 await catalog.getByText('1 класс',{exact:true}).waitFor();
 assert.equal(await rows.count(),1);
 assert.equal(await rows.first().getAttribute('aria-label'),env.dimensions.className);
 await search.fill('неизвестный класс');
 await catalog.getByText('Классы не найдены',{exact:true}).waitFor();
 assert.equal(await rows.count(),0);
 await search.fill('');
 await chooseSelect(program,'');
 await catalog.getByText('2 класса',{exact:true}).waitFor();

 const original=page.viewportSize();
 try{
  for(const width of [320,375,390,768,1440]){
   await page.setViewportSize({width,height:900});
   assert(await search.isVisible());
   assert(await program.isVisible());
   assert(await catalog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1),'width '+width);
  }
 }finally{if(original)await page.setViewportSize(original);}
 await chooseSelect(program,'Fixture Program');
 await search.fill('fixture class');
 const open=catalog.getByRole('button',{name:'Открыть: '+env.dimensions.className,exact:true});
 await open.click();
 const detail=page.locator('section.tas-class-detail');
 await detail.getByRole('heading',{name:env.dimensions.className,exact:true,level:1}).waitFor();
 await page.waitForFunction(()=>document.activeElement?.matches('.tas-class-detail h1'));
 assert.equal(await page.getByRole('dialog').count(),0);
 assert.equal(new URL(page.url()).searchParams.get('tas-class'),env.dimensions.classId);
 await detail.getByRole('navigation',{name:'Разделы класса',exact:true}).getByRole('button',{name:'Материалы',exact:true}).click();
 await detail.getByRole('heading',{name:'Материалы класса',exact:true}).waitFor();
 await detail.getByRole('button',{name:'К списку классов',exact:true}).click();
 await catalog.getByText('1 класс',{exact:true}).waitFor();
 assert.equal(await search.inputValue(),'fixture class');
 assert.equal(await selectValue(program),'Fixture Program');
 assert.equal(await open.evaluate(el=>document.activeElement===el),true,'keyboard focus returns to original class card');
 assert.equal(new URL(page.url()).searchParams.get('tas-class'),null);
 await search.fill('');
 await chooseSelect(program,'');
 const groupOpen=catalog.getByRole('button',{name:'Открыть: Fixture Group',exact:true});
 await groupOpen.click();
 await detail.getByRole('heading',{name:'Fixture Group',exact:true,level:1}).waitFor();
 const roster=detail.getByRole('region',{name:'Участники класса',exact:true});
 await roster.getByRole('heading',{name:'Участники · 2 из 2',exact:true}).waitFor();
 await roster.getByRole('button',{name:env.dimensions.pupilName+' ↗',exact:true}).waitFor();
 await roster.getByRole('button',{name:'Fixture Group Pupil ↗',exact:true}).waitFor();
 const lessons=detail.getByRole('region',{name:'Занятия класса',exact:true});
 const history=lessons.locator('details').filter({hasText:'История занятий'});
 await history.locator('summary').waitFor();assert.equal(await history.getAttribute('open'),null);
 assert.equal(await lessons.getByText('Fixture group statistics',{exact:true}).count(),0,'history hidden by default');
 await history.locator('summary').click();
 const completed=history.getByRole('button',{name:'Завершённые (1)',exact:true});
 await completed.waitFor();assert.equal(await completed.getAttribute('aria-pressed'),'true');
 await history.getByText('Fixture group statistics',{exact:true}).waitFor();
 assert.equal(new URL(page.url()).searchParams.get('tas-kind'),'group');
 assert.equal(new URL(page.url()).searchParams.get('tas-class'),env.dimensions.groupId);
 await page.reload();
 await detail.getByRole('heading',{name:'Fixture Group',exact:true,level:1}).waitFor();
 await detail.getByRole('button',{name:'К списку классов',exact:true}).click();
 await catalog.getByText('2 класса',{exact:true}).waitFor();
 assert.equal(env.requests.slice(first).filter(r=>r.method!=='GET').length,0,'catalog and class page navigation are read-only');
}
