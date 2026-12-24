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
 await catalog.getByRole('button',{name:'Открыть: '+env.dimensions.className,exact:true}).click();
 await page.getByRole('dialog',{name:env.dimensions.className,exact:true}).waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await page.getByRole('dialog').count(),0);
 assert.equal(env.requests.slice(first).filter(r=>r.method!=='GET').length,0,'catalog filtering and detail peek are read-only');
}
