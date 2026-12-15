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

// Selection draws only from one worksheet prototype. Prefer unseen variants
// and use the worksheet's open card last if fewer than three others exist.
export function chooseTopicQuestCards(cards, currentId, previousIds = [], random = Math.random) {
  const unique = new Map();
  for (const card of cards) if (!unique.has(card.id)) unique.set(card.id, card);
  if (unique.size < 3) return null;
  const previous = new Set(previousIds);
  const pools = [[], [], []];
  for (const card of unique.values()) {
    pools[card.id === currentId ? 2 : previous.has(card.id) ? 1 : 0].push(card);
  }
  const route = [];
  for (const pool of pools) {
    while (pool.length && route.length < 3) {
      route.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    }
  }
  return route;
}
