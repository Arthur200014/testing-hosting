// A route contains only three public bank IDs. No room, identity or answer
// state is encoded, so opening the same route cannot join or modify a lesson.
const key = 'quest';
const idPattern = /^OGE-(1[5-9])\.\d{1,3}(?:\.\d{1,3})?$/;

function valid(ids, exam) {
  return Array.isArray(ids) && ids.length === 3 && new Set(ids).size === 3 &&
    ids.every(id => typeof id === 'string' && Number(idPattern.exec(id)?.[1]) === exam);
}

export function readQuestRoute(href, exam, hasCard) {
  if (typeof href !== 'string' || typeof hasCard !== 'function') return null;
  try {
    const params = new URL(href).searchParams;
    const values = params.getAll(key);
    if (values.length !== 1 || values[0].length > 64) return null;
    const ids = values[0].split(',');
    return valid(ids, exam) && ids.every(id => hasCard(id)) ? ids : null;
  } catch { return null; }
}

export function createQuestRouteLink(href, ids, exam) {
  if (typeof href !== 'string' || !valid(ids, exam)) return null;
  try {
    const url = new URL(href);
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password) return null;
    url.search = '';
    url.hash = '';
    url.searchParams.set(key, ids.join(','));
    return url.href;
  } catch { return null; }
}

// №19's selected cards can be different while repeating an identical
// statement. Prefer cards whose statements have not appeared this round.
function questClaims(card) {
  const parts=card.statement?.split(/(?:^|\n)\s*([123])[).]\s*/);
  if(parts?.length!==7)return [];
  return [2,4,6].map(i=>parts[i].normalize('NFC').trim().replace(/\s+/gu,' '));
}

export function withoutRepeatedQuestClaims(cards, selected) {
  const seen=new Set(selected.flatMap(questClaims));
  if(!seen.size)return cards;
  const distinct=cards.filter(card=>!questClaims(card).some(claim=>seen.has(claim)));
  return distinct.length?distinct:cards;
}

// Selection draws only from one worksheet prototype. Prefer unseen variants
// and use the worksheet's open card last if fewer than three others exist.
export function chooseTopicQuestCards(cards, currentId, previousIds = [], random = Math.random, variedClaims = false) {
  const unique = new Map();
  for (const card of cards) if (!unique.has(card.id)) unique.set(card.id, card);
  if (unique.size < 3) return null;
  const previous = new Set(previousIds), route = [];
  while(route.length<3){
    const remaining = [...unique.values()];
    const candidates = variedClaims ? withoutRepeatedQuestClaims(remaining,route) : remaining;
    const rank = card => card.id === currentId ? 2 : previous.has(card.id) ? 1 : 0;
    const best = Math.min(...candidates.map(rank));
    const pool = candidates.filter(card=>rank(card)===best);
    const selected = pool[Math.floor(random()*pool.length)];
    route.push(selected);
    unique.delete(selected.id);
  }
  return route;
}
