
function shuffled(items) {
  const values = [...items];
  for (let i = values.length - 1; i > 0; --i) {
    const j = Math.floor(Math.random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

// Manual word breaks: ru dictionaries are not installed on all mobile browsers.
function cardText(text) {
  return text.replace(/прямо|четырёх|остро|равно|перпенди|параллело|пятиуголь/gi,
    (part, at) => at + part.length >= text.length || !/[а-яё]/i.test(text[at + part.length]) ?
      part : part + '\u00ad');
}

function el(tag, name, text) {
  const item = document.createElement(tag);
  item.className = name;
  if (text) item.textContent = text;
  if (tag === 'button') item.type = 'button';
  return item;
}

// Practice may be mirrored inside a joint lesson, never in the worksheet,
// individual exam answers or progress of either participant.
export function createFormulaMatch({host, task, renderMath, onSync, onCorrect}) {
  const rounds = sets[task];
  if (!Array.isArray(rounds)) throw new RangeError('Нет карточек для этого номера');
  const controller = new AbortController();
  const on = (target, type, fn) => target.addEventListener(type, fn, {signal: controller.signal});
  const game = el('section', 'fm-game');
  game.setAttribute('aria-label', 'Найди пары');
  const header = el('div', 'fm-heading');
  const title = el('h2', 'fm-title');
  const meter = el('span', 'fm-count');
  const intro = el('p', 'fm-intro');
  header.append(title, meter, intro);
  const board = el('div', 'fm-board');
  const ns = 'http://www.w3.org/2000/svg';
  const lines = document.createElementNS(ns, 'svg');
  lines.classList.add('fm-lines');
  lines.setAttribute('aria-hidden', 'true');
  const foot = el('div', 'fm-foot');
  const status = el('p', 'fm-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');
  const reset = el('button', 'fm-reset', '↻');
  reset.title = 'Перемешать эти карточки';
  reset.setAttribute('aria-label', reset.title);
  const next = el('button', 'fm-next', 'Ещё пары');
  foot.append(status, reset, next);
  game.append(header, board, foot);
  host.replaceChildren(game);

  let order = shuffled(rounds), round = order.pop(), cards = [], links = [], layout;
  let active, gesture, wrong, wrongTimer, ignoreClick = false, disposed = false, lastSync;
  const keyOf = card => card ? card.dataset.side + ':' + card.dataset.pair : '';
  const byKey = key => cards.find(card => keyOf(card) === key);
  function getSync() {
    return {v:1,round:rounds.indexOf(round),order:order.map(r=>rounds.indexOf(r)),
      left:layout.left.slice(),right:layout.right.slice(),
      links:links.map(([l])=>Number(l.dataset.pair)),active:keyOf(active),mistake:keyOf(wrong)};
  }
  function publish() {
    if (disposed || !onSync) return;
    const snapshot = getSync(), key = JSON.stringify(snapshot);
    if (key !== lastSync) { lastSync = key; onSync(snapshot); }
  }
  const isFree = card => card && !card.dataset.link;
  const cardAt = target => {
    const card = target?.closest?.('.fm-card');
    return card && board.contains(card) && isFree(card) ? card : null;
  };
  function announce(state, message) {
    game.dataset.state = state;
    game.dataset.count = String(links.length);
    meter.textContent = 'Пары: ' + links.length + ' / 4';
    status.textContent = message;
  }

  // Read offsets, not transformed client rects: pressing a card can scale it.
  function pin(card) {
    const edge = card.dataset.side === 'left' ? card.offsetWidth : 0;
    return [card.offsetLeft + edge, card.offsetTop + card.offsetHeight / 2];
  }
  function connect(a, b, slot) {
    const [x, y] = a, [u, v] = b, mx = (x + u) / 2;
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M' + x + ' ' + y + ' C' + mx + ' ' + y + ' ' + mx + ' ' + v + ' ' + u + ' ' + v);
    path.setAttribute('pathLength', '1');
    path.dataset.link = slot;
    return path;
  }
  function redraw() {
    const paths = links.map(([a, b], i) => connect(pin(a), pin(b), i + 1));
    if (gesture?.dragging) paths.push(connect(pin(gesture.card), gesture.point, 'preview'));
    lines.replaceChildren(...paths);
  }
  const resize = new ResizeObserver(redraw);
  resize.observe(board);

  const ready = () => announce('ready', 'Выбери по карточке слева и справа.');
  function clearWrong() {
    clearTimeout(wrongTimer);
    wrong?.classList.remove('fm-wrong');
    wrong = null;
  }
  function clearSelection() {
    active?.setAttribute('aria-pressed', 'false');
    active = null;
    clearWrong();
  }
  function clearGesture() {
    const current = gesture;
    gesture = null;
    if (!current) return;
    if (current.card.hasPointerCapture(current.id)) current.card.releasePointerCapture(current.id);
    current.over?.classList.remove('fm-hover');
    if (current.dragging) {
      delete board.dataset.dragging;
      current.card.classList.remove('fm-drag');
      redraw();
    }
  }
  function start(restored) {
    clearGesture();
    clearSelection();
    links = [];
    cards = [];
    const [name, context, ...pairs] = round;
    title.textContent = name;
    renderMath(intro, context);
    const indices = pairs.map((_, i) => i);
    const {left,right} = restored ?? {left:shuffled(indices),right:shuffled(indices)};
    // Always distribute answers across rows, even if random returned identity.
    if (!restored && right.every((id, i) => id === left[i])) right.push(right.shift());
    layout = {left,right};
    board.replaceChildren(lines);
    for (let i = 0; i < pairs.length; i++) {
      [left[i], right[i]].forEach((id, side) => {
        const card = el('button', 'fm-card');
        card.dataset.side = side ? 'right' : 'left';
        card.dataset.pair = String(id);
        card.setAttribute('aria-pressed', 'false');
        const label = el('span', 'fm-label');
        renderMath(label, cardText(pairs[id][side]));
        if (label.childNodes.length === 1 && label.firstChild?.localName === 'math') label.classList.add('fm-expression');
        card.append(label);
        board.append(card);
        cards.push(card);
      });
    }
    ready();
    redraw();
  }
  function select(card, keyboard = false) {
    clearSelection();
    active = card;
    card.setAttribute('aria-pressed', 'true');
    announce('selected', 'Найди пару ' + (card.dataset.side === 'left' ? 'справа.' : 'слева.'));
    if (keyboard) cards.find(c => isFree(c) && c.dataset.side !== card.dataset.side)?.focus();
  }
  function markMatch(match) {
    links.push(match);
    for (const item of match) {
      item.dataset.link = String(links.length);
      item.tabIndex = -1;
      item.setAttribute('aria-disabled', 'true');
      item.append(el('span', 'fm-sr', ', пара ' + links.length));
    }
  }
  function wrongSide(card) {
    return 'Не совпало. Ищи другую ' + (card.dataset.side === 'right' ? 'справа.' : 'слева.');
  }
  function correctStatus() {
    const done = links.length === 4;
    announce(done ? 'complete' : 'correct', done ? 'Все четыре пары собраны!' : 'Верно! Найди следующую пару.');
  }
  function markWrong(card) {
    clearWrong();
    wrong = card;
    wrong.classList.add('fm-wrong');
    wrongTimer = setTimeout(clearWrong,950);
    announce('wrong',wrongSide(card));
  }
  function choose(card, keyboard = false) {
    const first = active;
    let matched = false;
    if (first === card) {
      clearSelection();
      ready();
    } else if (!first || first.dataset.side === card.dataset.side) {
      select(card, keyboard);
    } else if (first.dataset.pair !== card.dataset.pair) {
      markWrong(card);
      card.focus({preventScroll: true});
    } else {
      clearSelection();
      const match = first.dataset.side === 'left' ? [first, card] : [card, first];
      markMatch(match);
      redraw();
      correctStatus();
      matched = true;
      if (keyboard) (cards.find(isFree) || next).focus();
    }
    publish();
    if (matched) onCorrect?.();
  }

  on(board, 'click', e => {
    const card = cardAt(e.target);
    if (card && !(ignoreClick && e.detail)) choose(card, !e.detail);
  });
  on(board, 'keydown', e => {
    const card = cardAt(e.target);
    if (!card || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
    const offset = vertical ? (e.key === 'ArrowUp' ? -2 : 2) : (card.dataset.side === 'left' ? 1 : -1);
    let at = cards.indexOf(card);
    for (let step = 0; step < 4; step++) {
      at = (at + (step && !vertical ? 2 : offset) + cards.length) % cards.length;
      if (isFree(cards[at])) { cards[at].focus(); break; }
    }
  });
  on(board, 'pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || gesture) return;
    ignoreClick = false;
    const card = cardAt(e.target);
    if (!card) return;
    card.setPointerCapture(e.pointerId);
    gesture = {card, id: e.pointerId, x: e.clientX, y: e.clientY};
  });
  on(board, 'pointermove', e => {
    if (gesture?.id !== e.pointerId) return;
    const g = gesture;
    if (!g.dragging) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 8) return;
      g.dragging = ignoreClick = true;
      // Preview only: pointercancel must leave the previous choice intact.
      board.dataset.dragging = '';
      g.card.classList.add('fm-drag');
    }
    const rect = board.getBoundingClientRect();
    g.point = [e.clientX - rect.left, e.clientY - rect.top];
    g.over?.classList.remove('fm-hover');
    g.over = cardAt(document.elementFromPoint(e.clientX, e.clientY));
    if (g.over && g.over.dataset.side !== g.card.dataset.side) g.over.classList.add('fm-hover');
    redraw();
  });
  on(board, 'pointerup', e => {
    if (gesture?.id !== e.pointerId) return;
    const {card, dragging} = gesture;
    const target = cardAt(document.elementFromPoint(e.clientX, e.clientY));
    clearGesture();
    // Handle a tap here as well: browsers can suppress the click after a drag.
    // The following native pointer click, if any, must not toggle the card twice.
    ignoreClick = true;
    if (!dragging) {
      if (target === card) choose(card);
      return;
    }
    if (active !== card) select(card);
    if (target && target.dataset.side !== card.dataset.side) choose(target);
    else publish();
  });
  for (const event of ['pointercancel', 'lostpointercapture']) {
    on(board, event, e => { if (gesture?.id === e.pointerId) clearGesture(); });
  }
  on(window, 'blur', clearGesture);
  on(reset, 'click', () => { start(); cards[0].focus(); publish(); });
  on(next, 'click', () => {
    if (!order.length) {
      order = shuffled(rounds);
      if (order.at(-1) === round) order.unshift(order.pop());
    }
    round = order.pop();
    start();
    cards[0].focus();
    publish();
  });
  start();
  lastSync = JSON.stringify(getSync());
  const permutation = (value,max,length) => Array.isArray(value) && length <= max && value.length === length &&
    new Set(value).size === length && [...value].every(i => Number.isInteger(i) && i >= 0 && i < max);
  function applySync(raw) {
    if (disposed || raw?.v !== 1 || !permutation([raw.round],rounds.length,1) ||
        !permutation(raw.left,4,4) || !permutation(raw.right,4,4)) return false;
    const backlog = raw.order ?? [], paired = raw.links ?? [];
    if (!permutation(backlog,rounds.length,backlog?.length) || backlog.includes(raw.round) ||
        !permutation(paired,4,paired?.length)) return false;
    const validCard = key => typeof key === 'string' &&
      (key === '' || (/^(left|right):[0-3]$/.test(key) && !paired.includes(Number(key.at(-1)))));
    if (!validCard(raw.active) || !validCard(raw.mistake) || (raw.mistake &&
        (!raw.active || raw.active[0] === raw.mistake[0] || raw.active.at(-1) === raw.mistake.at(-1)))) return false;
    const snapshot = {v:1,round:raw.round,order:[...backlog],left:[...raw.left],right:[...raw.right],
      links:[...paired],active:raw.active,mistake:raw.mistake};
    const key = JSON.stringify(snapshot);
    if (key === lastSync) return true;
    const restoreFocus = document.activeElement?.matches('.fm-card') && board.contains(document.activeElement)
      ? keyOf(document.activeElement) : '';
    clearGesture();
    order = snapshot.order.map(i=>rounds[i]);
    if (round !== rounds[snapshot.round] || layout.left.join(',') !== snapshot.left.join(',') ||
        layout.right.join(',') !== snapshot.right.join(',')) {
      round = rounds[snapshot.round];
      start({left:snapshot.left,right:snapshot.right});
    } else {
      clearSelection();
      links = [];
      for (const card of cards) {
        delete card.dataset.link;
        card.tabIndex = 0;
        card.removeAttribute('aria-disabled');
        card.querySelector('.fm-sr')?.remove();
      }
    }
    for (const pair of snapshot.links) markMatch([byKey('left:'+pair),byKey('right:'+pair)]);
    if (snapshot.active) select(byKey(snapshot.active));
    else if (links.length) correctStatus();
    else ready();
    if (snapshot.mistake) markWrong(byKey(snapshot.mistake));
    redraw();
    if (restoreFocus && !board.contains(document.activeElement)) byKey(restoreFocus)?.focus({preventScroll:true});
    lastSync = key;
    return true;
  }
  return {getSync,applySync,destroy() {
    disposed = true;
    controller.abort();
    resize.disconnect();
    clearGesture();
    clearSelection();
    game.remove();
  }};
}

// Keep each set together: its notation and its four distinct answers belong to
// this particular round. The cards are definitions, not extra exam problems.
const sets = {
  15: [
    ['Углы треугольника', 'В каждом случае известен угол $\\alpha$.',
      ['Внешний угол, смежный с $\\alpha$', '$180^\\circ-\\alpha$'],
      ['Другой острый угол прямоугольного треугольника', '$90^\\circ-\\alpha$'],
      ['Угол между биссектрисой и стороной угла $\\alpha$', '$\\frac{\\alpha}{2}$'],
      ['Угол при основании, если $\\alpha$ — угол между равными сторонами', '$\\frac{180^\\circ-\\alpha}{2}$']],
    ['Линии треугольника', 'Что определяет каждую линию в любом треугольнике?',
      ['Медиана', 'Соединяет вершину с серединой другой стороны'],
      ['Биссектриса', 'Делит угол при вершине пополам'],
      ['Высота', 'Перпендикуляр из вершины к прямой другой стороны'],
      ['Средняя линия', 'Соединяет середины двух сторон']],
    ['Стороны и площадь', 'В каждом случае свои данные. Выбери выражение для величины.',
      ['Площадь по стороне $a$ и высоте к ней $h$', '$\\frac{ah}{2}$'],
      ['Площадь по сторонам $a,b$ и углу $C$ между ними', '$\\frac{ab\\sin C}{2}$'],
      ['Высота равностороннего треугольника со стороной $a$', '$\\frac{a\\sqrt{3}}{2}$'],
      ['Средняя линия, параллельная стороне $a$', '$\\frac{a}{2}$']],
    ['Прямой угол', 'В треугольнике $ABC$ угол $C$ прямой.',
      ['$\\sin B$', '$\\frac{AC}{AB}$'],
      ['$\\cos B$', '$\\frac{BC}{AB}$'],
      ['$\\operatorname{tg}B$', '$\\frac{AC}{BC}$'],
      ['Квадрат гипотенузы', '$AC^2+BC^2$']]
  ],
  16: [
    ['Углы и дуги', 'Меньшая дуга равна $\\alpha$. Подбери углы и дуги.',
      ['Центральный угол для малой дуги', '$\\alpha$'],
      ['Вписанный угол, опирающийся на малую дугу', '$\\frac{\\alpha}{2}$'],
      ['Большая дуга', '$360^\\circ-\\alpha$'],
      ['Вписанный угол, опирающийся на большую дугу', '$180^\\circ-\\frac{\\alpha}{2}$']],
    ['Два радиуса', 'У квадрата и равностороннего треугольника сторона $a$. Найди радиус окружности.',
      ['Описанная около квадрата', '$\\frac{a\\sqrt{2}}{2}$'],
      ['Вписанная в квадрат', '$\\frac{a}{2}$'],
      ['Описанная около треугольника', '$\\frac{a\\sqrt{3}}{3}$'],
      ['Вписанная в треугольник', '$\\frac{a\\sqrt{3}}{6}$']],
    ['Касательные', 'Из точки $P$ провели касательные $PA,PB$. Центр окружности $O$; $\\angle APB=\\alpha$.',
      ['Угол $AOB$', '$180^\\circ-\\alpha$'],
      ['Угол $APO$', '$\\frac{\\alpha}{2}$'],
      ['Угол $OAP$', '$90^\\circ$'],
      ['Угол $AOP$', '$90^\\circ-\\frac{\\alpha}{2}$']],
    ['Внутри и снаружи', 'Подбери соотношение для каждой фигуры.',
      ['Сумма $\\angle A+\\angle C$ во вписанном $ABCD$', '$180^\\circ$'],
      ['Чему равна сумма $AB+CD$ в описанном $ABCD$?', '$BC+AD$'],
      ['Угол $ACB$ на окружности с диаметром $AB$', '$90^\\circ$'],
      ['Высота трапеции, описанной около круга радиуса $r$', '$2r$']]
  ],
  17: [
    ['Квадрат', 'Сторона квадрата равна $a$.',
      ['Периметр', '$4a$'],
      ['Диагональ', '$a\\sqrt{2}$'],
      ['Площадь', '$a^2$'],
      ['От центра до вершины', '$\\frac{a\\sqrt{2}}{2}$']],
    ['Параллелограмм', 'Стороны $a,b$, угол между ними $\\alpha$, высота к стороне $a$ равна $h$.',
      ['Периметр', '$2(a+b)$'],
      ['Площадь через высоту', '$ah$'],
      ['Высота $h$ через угол', '$b\\sin\\alpha$'],
      ['Угол, соседний с $\\alpha$', '$180^\\circ-\\alpha$']],
    ['Ромб', 'Диагонали ромба $p$ и $q$, причём $p>q$.',
      ['Площадь', '$\\frac{pq}{2}$'],
      ['Сторона', '$\\frac{\\sqrt{p^2+q^2}}{2}$'],
      ['Угол между диагоналями', '$90^\\circ$'],
      ['От центра до вершины острого угла', '$\\frac{p}{2}$']],
    ['Трапеция', 'Основания $a>b$, высота $h$. Диагональ делит среднюю линию на две части.',
      ['Средняя линия', '$\\frac{a+b}{2}$'],
      ['Площадь', '$\\frac{(a+b)h}{2}$'],
      ['Большая часть средней линии', '$\\frac{a}{2}$'],
      ['Меньшая часть средней линии', '$\\frac{b}{2}$']]
  ],
  18: [
    ['Шаги по сетке', 'От $A$ до $B$ идём на $x$ клеток вправо и на $y$ вверх. Сторона клетки равна 1.',
      ['Длина отрезка $AB$', '$\\sqrt{x^2+y^2}$'],
      ['Длина пути по линиям сетки без возвратов', '$x+y$'],
      ['Площадь прямоугольника со сторонами $x,y$', '$xy$'],
      ['Площадь его половины по диагонали', '$\\frac{xy}{2}$']],
    ['Площади на сетке', 'Длины считаем в клетках. Высота $h$ проведена к основанию.',
      ['Треугольник, основание $a$', '$\\frac{ah}{2}$'],
      ['Параллелограмм, основание $a$', '$ah$'],
      ['Ромб, диагонали $p,q$', '$\\frac{pq}{2}$'],
      ['Трапеция, основания $a,b$', '$\\frac{(a+b)h}{2}$']],
    ['Отрезки на сетке', 'Для сравнения отрезков даны $AM=a$, $CM=b$, где $b>a$.',
      ['Средняя линия треугольника, параллельная стороне $a$', '$\\frac{a}{2}$'],
      ['Средняя линия трапеции с основаниями $a,b$', '$\\frac{a+b}{2}$'],
      ['Во сколько раз $CM$ длиннее $AM$?', '$\\frac{b}{a}$'],
      ['Насколько $CM$ длиннее $AM$?', '$b-a$']],
    ['Сравни круги', 'Радиусы кругов $R>r$. При сравнении дели большее на меньшее.',
      ['Площадь большего круга', '$\\pi R^2$'],
      ['Площадь меньшего круга', '$\\pi r^2$'],
      ['Отношение площадей', '$\\frac{R^2}{r^2}$'],
      ['Отношение диаметров', '$\\frac{R}{r}$']]
  ],
  19: [
    ['Признаки', 'Что можно доказать о фигуре по условию? Выбери самый точный вывод.',
      ['Диагонали четырёхугольника делят друг друга пополам', 'Это параллелограмм'],
      ['У параллелограмма диагонали равны', 'Это прямоугольник'],
      ['У параллелограмма диагонали перпендикулярны', 'Это ромб'],
      ['У ромба один прямой угол', 'Это квадрат']],
    ['Особые точки', 'Какие линии треугольника пересекаются в каждой точке?',
      ['Центр вписанной окружности', 'Биссектрисы углов'],
      ['Центр описанной окружности', 'Серединные перпендикуляры к сторонам'],
      ['Центр тяжести', 'Медианы'],
      ['Ортоцентр', 'Прямые, содержащие высоты']],
    ['Углы', 'Найди сумму углов.',
      ['Острые углы прямоугольного треугольника', '$90^\\circ$'],
      ['Два смежных угла', '$180^\\circ$'],
      ['Все внутренние углы четырёхугольника', '$360^\\circ$'],
      ['Все внутренние углы выпуклого пятиугольника', '$540^\\circ$']],
    ['Контрпримеры', 'Каждое утверждение ложно. Подбери фигуру, которая это показывает.',
      ['Любой ромб — квадрат', 'Ромб с острым углом'],
      ['Любой прямоугольник — ромб', 'Прямоугольник с неравными соседними сторонами'],
      ['Любой равнобедренный треугольник остроугольный', 'Треугольник с углами 45°, 45°, 90°'],
      ['Любая трапеция равнобедренная', 'Трапеция с разными боковыми сторонами']]
  ]
};
