import {collectionPage,collectionPager} from './tas-collection.mjs';

const boardId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const modifiedFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'long',timeStyle:'short'});

export function personalBoardEntries(rows) {
  if(!Array.isArray(rows)) return [];
  return rows.filter(row=>row && typeof row.id==='string' && boardId.test(row.id) &&
    row.id!=='00000000-0000-0000-0000-000000000000' &&
    typeof row.title==='string' && row.title.trim() && row.individualClassId===null &&
    row.groupClassId===null && row.lessonId===null)
    .sort((a,b)=>(Date.parse(b.updatedAt)||0)-(Date.parse(a.updatedAt)||0)||a.id.localeCompare(b.id));
}

export function renderBoardCards(entries, filters, safe, pages={}) {
  const search=filters.search.trim().toLocaleLowerCase('ru-RU');
  const matches=entries.filter(item=>!search||item.title.toLocaleLowerCase('ru-RU').includes(search));
  if(!matches.length)return '<p class="empty" role="status">'+(entries.length?'Доски не найдены.':'Личных досок пока нет. Создайте первую.')+'</p>';
  const page=collectionPage(matches,pages,'boards',6);
  return '<ul class="tas-personal-board-grid">'+page.items.map(item=>{
    const time=Date.parse(item.updatedAt);
    const modified=Number.isFinite(time)?`<time datetime="${safe(new Date(time).toISOString())}">Изменено ${safe(modifiedFormat.format(time))}</time>`:'';
    const preview=item.hasPreview===true?`<img data-personal-board-preview="${safe(item.id)}" alt="" decoding="async" hidden>`:'';
    return `<li><button class="tas-personal-board-card" type="button" data-open-independent-board="${safe(item.id)}" aria-label="Открыть доску: ${safe(item.title)}">
      <span class="tas-personal-board-art">${preview}
        <span class="tas-personal-board-empty" aria-hidden="true"><svg width="66" height="66" viewBox="0 0 66 66" fill="none">
          <rect x="11" y="12" width="36" height="36" rx="8" fill="#dbd6fa"/><path d="M37 18 57 37 37 56 18 37Z" stroke="#7662bc" stroke-width="4" stroke-linejoin="round"/>
        </svg></span>
      </span>
      <span class="tas-personal-board-info"><strong>${safe(item.title)}</strong>${modified}</span>
    </button></li>`;
  }).join('')+'</ul>'+collectionPager(page);
}
