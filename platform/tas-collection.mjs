// Finite pages for large read-only catalogs. State belongs to the current cabinet.
const labels={classes:'Классы',archive:'Архив классов',students:'Ученики',groups:'Группы',boards:'Доски',library:'Материалы',results:'Результаты',invoices:'Счета',subscriptions:'Абонементы',finance:'История оплат',templates:'Шаблоны ДЗ', 'hw-overdue':'Просроченные задания','hw-done':'Выполненные задания','hw-working':'Задания в работе','hw-sent':'Отправленные задания','hw-graded':'Проверенные задания','student-pending':'Текущие задания','student-submitted':'Сданные задания'};
export function collectionPage(rows,state,key,size=6){
  const total=rows.length,pages=Math.max(1,Math.ceil(total/size));
  const page=Math.min(pages,Math.max(1,Number.isInteger(state[key])?state[key]:1));
  state[key]=page;
  const start=(page-1)*size;
  return {items:rows.slice(start,start+size),total,pages,page,start,size,key};
}
export function collectionPager(p){
  if(p.pages<=1||!Object.hasOwn(labels,p.key))return '';
  const step=(direction,label,glyph,disabled)=>'<button type="button" data-tas-page="'+p.key+'" data-page="'+(p.page+direction)+'" data-direction="'+direction+'" aria-label="'+label+'" '+(disabled?'disabled':'')+'>'+glyph+'</button>';
  return '<nav class="tas-collection-pager" data-tas-pager="'+p.key+'" aria-label="Страницы: '+labels[p.key]+'"><span role="status">'+(p.start+1)+'–'+Math.min(p.start+p.size,p.total)+' из '+p.total+'</span><div>'+step(-1,'Предыдущая страница','‹',p.page===1)+'<strong>'+p.page+' / '+p.pages+'</strong>'+step(1,'Следующая страница','›',p.page===p.pages)+'</div></nav>';
}
export function restorePagerFocus(root,key,direction){
  const pager=root.querySelector('[data-tas-pager="'+key+'"]');
  const button=pager?.querySelector('[data-direction="'+direction+'"]:not(:disabled)')||pager?.querySelector('button:not(:disabled)');
  button?.focus({preventScroll:true});
}
