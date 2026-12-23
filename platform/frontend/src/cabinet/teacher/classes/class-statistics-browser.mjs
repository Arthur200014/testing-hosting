import {chooseSelect,selectValue} from "../../../../select-browser-helpers.mjs";
import assert from 'node:assert/strict';

/** Called by the canonical cabinet suite against its existing synthetic fixture only.
 * Optional classStatistics has a prior-month group with one present and one absent,
 * two assignments (one submitted, one overdue), and no individual marks.
 */
export async function checkClassStatistics(page,env){
 const {dimensions:f,requests}=env,fixture=env.classStatistics;
 const click=(root,name)=>root.getByRole('button',{name,exact:true}).click();
 const first=requests.length;
 await env.go('overview');
 await click(page,'Статистика');
 const stats=page.getByRole('region',{name:'Статистика классов',exact:true});
 await stats.getByRole('heading',{name:'Как идут занятия',exact:true}).waitFor();
 await stats.getByText('Загружаем данные ДЗ…',{exact:true}).waitFor({state:'hidden'});
 if(fixture?.failInitial){
  const before=requests.length;
  await stats.getByText('Данные ДЗ недоступны. Посещаемость по-прежнему видна.',{exact:true}).waitFor();
  await click(stats,'Повторить загрузку ДЗ');
  await stats.getByRole('button',{name:'Повторить загрузку ДЗ',exact:true}).waitFor({state:'hidden'});
  assert(requests.slice(before).some(r=>r.path==='teacher/homework/native/assignments'&&r.method==='GET'));
 }
 const next=stats.getByRole('button',{name:'Следующий месяц',exact:true});
 assert(await next.isDisabled(),'future months must not be selectable');
 const search=stats.getByRole('searchbox',{name:'Поиск класса',exact:true});
 const type=stats.getByRole('combobox',{name:'Тип класса',exact:true});
 const sort=stats.getByRole('combobox',{name:'Сортировка',exact:true});
 const rowFor=id=>stats.locator('[data-stat-class="'+id+'"]');
 assert(f&&await rowFor(f.classId).isVisible());
 await click(stats,'Предыдущий месяц');
 assert(await next.isEnabled());
 if(fixture){
  const group=rowFor(f.groupId);
  assert.equal(await group.locator('[data-stat-metric="Посещение"] strong').textContent(),'50%');
  assert.equal(await group.locator('[data-stat-metric="ДЗ"] strong').textContent(),'50%');
  assert.equal(await rowFor(f.classId).locator('[data-stat-metric="Посещение"] strong').textContent(),'—');
  const attention=stats.getByRole('button',{name:'Только с пропусками или просрочками',exact:true});
  await attention.click();
  assert.equal(await attention.getAttribute('aria-pressed'),'true');
  await group.waitFor();
  assert.equal(await rowFor(f.classId).count(),0);
  await attention.click();
  await group.click();
  const detail=stats.getByRole('region',{name:'Статистика выбранного класса',exact:true});
  await detail.getByRole('heading',{name:fixture.groupName,exact:true}).waitFor();
  await detail.getByText('Пропуски: 1 · Просроченные ДЗ: 1',{exact:false}).waitFor();
  assert((await detail.locator('li').count())>=2,'real scoped group members');
 }
 await chooseSelect(type, 'individual');
 await chooseSelect(sort, 'name');
 assert.equal(await rowFor(f.groupId).count(),0);
 await search.fill(f.pupilName);
 await rowFor(f.classId).waitFor();
 await search.fill('НЕСУЩЕСТВУЮЩИЙ ФИЛЬТР');
 await stats.getByText('Классы не найдены.',{exact:true}).waitFor();
 await click(stats,'Сбросить фильтры');
 assert.equal(await selectValue(type),'all');
 assert.equal(await selectValue(sort),'attention');
 assert.equal(await search.inputValue(),'');
 assert.equal(await search.evaluate(el=>document.activeElement===el),true);
 await click(stats,'Следующий месяц');
 assert(await next.isDisabled());
 const original=page.viewportSize();
 try{
  for(const width of [390,320]){
   await page.setViewportSize({width,height:900});
   assert(await stats.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
  }
 }finally{if(original)await page.setViewportSize(original);}
 await rowFor(f.classId).click();
 const selected=stats.getByRole('region',{name:'Статистика выбранного класса',exact:true});
 await selected.getByRole('heading',{name:f.className,exact:true}).waitFor();
 await click(selected,'Открыть класс');
 await page.getByRole('navigation',{name:'Разделы класса',exact:true}).waitFor();
 assert.equal(requests.slice(first).filter(r=>r.method!=='GET').length,0,'statistics and its links are read-only');
}
