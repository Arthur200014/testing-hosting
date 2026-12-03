import {collectionPage,collectionPager} from './tas-collection.mjs';
export function classBoardEntries({classes = [], groups = []}) {
  return [
    ...classes.filter(item => !item.isArchived).map(({id, title,studentName}) => ({classId:id, kind:'individual', title,studentName})),
    ...groups.filter(item => !item.isArchived).map(({id, title,members}) => ({classId:id, kind:'group', title,count:(members||[]).length}))
  ].sort((a, b) => a.title.localeCompare(b.title, 'ru-RU'));
}

export function renderBoardCards(entries, filters, safe, pages={}) {
  const search = filters.search.trim().toLocaleLowerCase('ru-RU');
  const matches = entries.filter(item =>
    (!filters.classId || item.classId === filters.classId) &&
    (!search || item.title.toLocaleLowerCase('ru-RU').includes(search)));

  if (!matches.length) return '<p class="empty">' + (entries.length ? 'Доски по этим условиям не найдены.' : 'Доска появится после создания класса.') + '</p>';
  const page=collectionPage(matches,pages,'boards',6);
  return page.items.map(item => `<article class="card work-board-card">
    <div class="work-board-art ${item.kind==='group'?'lavender':'neutral'}" aria-hidden="true"><svg viewBox="0 0 96 64" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="14" y="9" width="68" height="43" rx="6"/><path d="M37 59h22M48 52v7M26 32l10-10 10 10m10 7h14M56 23h14"/></svg></div>
    <div class="work-board-copy"><span class="work-tag">${item.kind==='group'?'Групповая':'Индивидуальная'} доска</span><h2>${safe(item.title)}</h2><p>${item.kind==='group'?safe(item.count??0)+' участников':safe(item.studentName||'Доска класса')}</p></div>
    <button type="button" class="primary" data-open-class-board="${safe(item.classId)}" data-class-kind="${safe(item.kind)}" aria-label="Перейти на доску: ${safe(item.title)}">Открыть доску ↗</button>
  </article>`).join('')+collectionPager(page);
}
