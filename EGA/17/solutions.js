// The worksheet never contains private answer text or forwards it to the lesson.
const BANK_SHA256 = '2cb7b202196016e63de9afe8129f434176a663a7991c89251f2e4dcb919d2078';
const BANK_BYTES = 4734036;
const SOURCE = 'https://www.mathm.ru/zad/ege/zad17/resh/';

function node(tag, name, text) {
  const el = document.createElement(tag);
  if (name) el.className = name;
  if (text) el.textContent = text;
  return el;
}

function control(label, onClick) {
  const el = node('button', '', label);
  el.type = 'button';
  el.addEventListener('click', onClick);
  return el;
}

// Only the teacher's exact, original 157-task book is accepted. Do not mount
// an uploaded page, its scripts, its stylesheet or its resource references.
async function readOriginal(file) {
  if (file.size !== BANK_BYTES) return null;
  const bytes = await file.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') !== BANK_SHA256) return null;
  const result = new Map();
  const source = new TextDecoder().decode(bytes);
  for (const [, id, task] of source.matchAll(/<article [^>]*data-variant="(\d+\.\d+)"[^>]*>([\s\S]*?)<\/article>/g)) {
    const a = task.match(/<div class="proof">([\s\S]*?)<\/div>/)?.[1];
    const b = task.match(/<div class="calculation">([\s\S]*?)<\/div>/)?.[1];
    const svg = task.match(/<svg\b[\s\S]*?<\/svg>/)?.[0];
    if (!a || !b || !svg || result.has(id)) return null;
    result.set(id, { a, b, svg });
  }
  return result.size === 157 ? result : null;
}

// Use text nodes and a restricted subset of formatting only; never inject HTML.
function paragraphs(source) {
  const text = node('section', 'answer-text');
  for (const [, tag, cls, body] of source.matchAll(/<(p|h5)( class="equation")?>([\s\S]*?)<\/\1>/g)) {
    const item = node(tag, cls ? 'equation' : '');
    let parent = item;
    for (const token of body.split(/(<\/?(?:strong|b|sub)>)/)) {
      if (/^<\//.test(token)) parent = parent.parentNode || item;
      else if (/^<(strong|b|sub)>$/.test(token)) {
        const inline = node(token.slice(1, -1));
        parent.append(inline);
        parent = inline;
      } else parent.append(document.createTextNode(token.replaceAll('&lt;', '<').replaceAll('&gt;', '>')));
    }
    text.append(item);
  }
  return text;
}

// The MathM index lists A and B separately. Some tasks have a second method.
function partsFor(n) {
  const parts = [['a', 'а) Доказательство'], ['b', 'б) Вычисление']];
  if (n === 69) parts.splice(1, 0, ['c', 'а) Способ 2']);
  if ([67, 78, 79].includes(n)) parts.push(['c', 'б) Способ 2']);
  return parts;
}

function styleDialog() {
  if (document.getElementById('solution-dialog-css')) return;
  const style = node('style');
  style.id = 'solution-dialog-css';
  style.textContent = `
    #solution[hidden],#solution-overlay:not([open]){display:none!important}
    #solution-overlay { --ink:#243d43;--teal:#24655e;--wine:#913b4f;
      background:#fffaf0;color:var(--ink);padding:0;border:1px solid #d5cdba;border-radius:20px;
      box-sizing:border-box;width:min(1000px,96vw);height:fit-content;max-height:92vh;max-height:92dvh;
      max-width:none;margin:auto;box-shadow:0 20px 70px #112c3440;text-align:left;
      font:normal 16px/1.45 system-ui,sans-serif;overflow:hidden;overscroll-behavior:contain}
    #solution-overlay[open]{display:flex;flex-direction:column}
    #solution-overlay::backdrop{background:rgb(24 42 46 / .48)}
    #solution-overlay *{box-sizing:border-box}
    #solution-overlay .answer-top{display:flex;align-items:center;justify-content:space-between;
      padding:18px 24px;gap:12px;border-bottom:1px solid #dedacc;flex:none}
    #solution-overlay h2{color:inherit;margin:0;font:normal 28px/1.2 Georgia,serif;letter-spacing:normal}
    #solution-overlay small{display:block;color:var(--teal);font:600 12px/1.5 system-ui,sans-serif;letter-spacing:.025em;margin:4px 0 0}
    #solution-overlay button{border:1px solid #cec9b8;cursor:pointer;background:#fffdf9;color:var(--ink);
      padding:9px 14px;min-height:40px;height:auto;width:auto;border-radius:12px;
      font:600 14px/1.35 system-ui,sans-serif;white-space:normal;box-shadow:none}
    #solution-overlay button:is(:hover,:focus-visible){border-color:var(--teal);background:#eeeadd}
    #solution-overlay button:focus-visible{outline:2px solid var(--wine);outline-offset:2px}
    #solution-overlay button:is([aria-pressed=true],.answer-choose){background:var(--teal);color:white;border-color:var(--teal)}
    #solution-overlay .answer-close{padding:0 10px;min-width:40px;font-size:23px}
    #solution-overlay .answer-tabs{display:flex;flex-wrap:wrap;gap:8px;padding:14px 24px 4px;flex:none}
    #solution-overlay .answer-tabs:empty{display:none}
    #solution-overlay .answer-body{padding:20px 24px;overflow:auto;overscroll-behavior:contain;touch-action:pan-x pan-y pinch-zoom}
    #solution-overlay .answer-body img{display:block;max-width:100%;height:auto;margin:auto}
    #solution-overlay .answer-body .answer-image{cursor:zoom-in}
    #solution-overlay .answer-body .answer-image.answer-large{max-width:none;width:max(145%,1050px);cursor:zoom-out}
    #solution-overlay .answer-view{display:grid;grid-template-columns: minmax(0,40fr) minmax(0,60fr);gap:22px;align-items:start}
    #solution-overlay .answer-view img{position:sticky;top:0;width:100%;background:#fffdf8;border:1px solid #e1dbca;border-radius:14px;padding:8px}
    #solution-overlay .answer-text{overflow-wrap:anywhere;line-height:1.55}
    #solution-overlay h5,#solution-overlay p{font:inherit;color:inherit;margin:0 0 .85em}
    #solution-overlay .equation{font-family:Georgia,serif;background:#f2edde;padding:10px 12px;border-radius:8px}
    #solution-overlay h5,#solution-overlay strong{font-weight:650;color:var(--teal)}
    #solution-overlay .answer-import{max-width:635px;margin:auto;padding:14px 0}
    #solution-overlay .answer-error{color:var(--wine);margin:10px 0 0}
    #solution-overlay .answer-import p:last-child:empty{display:none}
    #solution-overlay .answer-foot{padding:0 24px 16px;color:#516865;font-size:13px}
    #solution-overlay .answer-foot:empty{display:none}
    #solution-overlay .answer-foot button{padding:4px 8px;min-height:30px;font-size:13px;margin:2px 6px 0 0}
    #solution-overlay input[hidden]{display:none!important}
    #solution-overlay:has(.answer-import){width:min(600px,96vw)}
    @media(max-width:680px){
      #solution-overlay .answer-view{display:flex;flex-direction:column;gap:16px}
      #solution-overlay .answer-view img{position:static;max-height:38vh;object-fit:contain}
      #solution-overlay .answer-top,#solution-overlay .answer-body{padding:14px}
      #solution-overlay .answer-tabs{padding:12px 14px 0}
      #solution-overlay .answer-foot{padding:0 14px 12px}
      #solution-overlay h2{font-size:23px}
      #solution-overlay .answer-tabs button{font-size:13px;padding:7px 8px}
    }
    @media print{#solution,#solution-overlay,#solution-overlay::backdrop{display:none!important}}
  `;
  document.head.append(style);
}

export function createSolutionOverlay({button, getTask, isTeacher}) {
  styleDialog();
  let dialog = null, bank = null, opened = null;

  function active() {
    try { return isTeacher() === true; } catch { return false; }
  }

  function dismiss() {
    const old = dialog;
    dialog = null;
    opened = null;
    if (old) {
      old.querySelectorAll('img').forEach(img => img.removeAttribute('src'));
      old.close();
      old.remove();
    }
  }

  function refresh() {
    const enabled = active();
    if (!enabled) bank = null;
    if (!enabled || (dialog && getTask()?.id !== opened)) dismiss();
    button.disabled = !enabled;
    button.hidden = !enabled;
  }

  function show() {
    refresh();
    const task = getTask();
    if (!active() || dialog || !task?.id) return;
    opened = task.id;
    const owner = dialog = node('dialog');
    owner.id = 'solution-overlay';
    owner.setAttribute('aria-labelledby', 'solution-heading');
    const current = () => owner === dialog && owner.open && active() && getTask()?.id === task.id;
    const top = node('div', 'answer-top'), captions = node('div');
    const title = node('h2', '', 'Решение · ' + task.id);
    title.id = 'solution-heading';
    const source = node('small');
    captions.append(title, source);
    const close = control('×', dismiss);
    close.className = 'answer-close';
    close.setAttribute('aria-label', 'Закрыть решение');
    top.append(captions, close);
    const tabs = node('div', 'answer-tabs'), body = node('div', 'answer-body'), foot = node('div', 'answer-foot');
    owner.append(top, tabs, body, foot);
    owner.addEventListener('keydown', e => e.stopPropagation());
    owner.addEventListener('click', e => {
      e.stopPropagation();
      if (e.target !== owner) return;
      const r = owner.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dismiss();
    });
    owner.addEventListener('close', () => { if (owner === dialog) dismiss(); }, {once:true});
    document.body.append(owner);
    owner.showModal();

    function local() {
      if (!current()) return refresh();
      const entry = bank?.get(task.id);
      if (!entry) return chooseFile();
      source.textContent = 'Ваш HTML-задачник · только для учителя';
      const view = node('div', 'answer-view');
      const figure = node('img');
      figure.alt = 'Чертёж к задаче ' + task.id;
      figure.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(entry.svg);
      view.append(figure);
      body.replaceChildren(view);
      foot.replaceChildren();
      if (mathm) foot.append(control('Решение MathM', remote));
      foot.append(control('Отключить задачник', () => { bank = null; mathm ? remote() : chooseFile(); }));
      setTabs(partsFor(null), letter => {
        if (view.lastChild !== figure) view.lastChild.remove();
        view.append(paragraphs(entry[letter]));
      });
    }

    function chooseFile() {
      if (!current()) return refresh();
      source.textContent = 'Только для учителя';
      const tip = node('div', 'answer-import');
      const note = mathm
        ? 'Можно открыть разбор из вашего HTML-задачника вместо MathM.'
        : 'Точного совпадения на MathM не найдено. Для этой задачи есть разбор с чертежом в вашем HTML-задачнике.';
      const input = node('input');
      input.type = 'file';
      input.accept = '.html,.htm,text/html';
      input.hidden = true;
      const choose = control('Выбрать HTML-задачник', () => { if (current()) input.click(); });
      choose.className = 'answer-choose';
      const status = node('p', 'answer-error');
      status.setAttribute('role', 'status');
      input.addEventListener('change', async () => {
        const file = input.files[0];
        input.value = '';
        if (!file || !current()) return;
        choose.disabled = true;
        status.textContent = 'Проверяем файл…';
        try {
          const loaded = await readOriginal(file);
          if (!current() || !input.isConnected) return;
          if (!loaded) status.textContent = 'Нужен оригинальный HTML-задачник № 17 на 157 задач. Выберите исходный файл без изменений.';
          else { bank = loaded; local(); }
        } catch {
          status.textContent = 'Не удалось прочитать файл. Откройте страницу по HTTPS и выберите исходный HTML-задачник.';
        } finally { choose.disabled = false; }
      });
      tip.append(node('p', '', note), node('p', '', 'Выберите файл «ЕГЭ №17 — полный HTML-задачник» один раз за урок. Он останется в этом браузере и не отправится ученикам или на сервер.'), input, choose, status);
      tabs.replaceChildren();
      foot.replaceChildren();
      if (mathm) foot.append(control('Вернуться к MathM', remote));
      body.replaceChildren(tip);
    }

    function setTabs(parts, render) {
      tabs.replaceChildren();
      function select(letter) {
        if (!current()) return refresh();
        for (const el of tabs.children) el.setAttribute('aria-pressed', String(el.dataset.part === letter));
        body.scrollTop = 0;
        render(letter);
      }
      for (const [letter, label] of parts) {
        const selectBtn = control(label, () => select(letter));
        selectBtn.dataset.part = letter;
        tabs.append(selectBtn);
      }
      select('a');
    }

    function remote() {
      if (!current() || !mathm) return refresh();
      source.textContent = 'MathM · 1017-' + mathm + ' · только для учителя';
      setTabs(partsFor(mathm), letter => {
        const image = node('img');
        image.className = 'answer-image';
        image.referrerPolicy = 'no-referrer';
        image.alt = 'Решение MathM · 1017-' + mathm;
        const zoom = control('Крупнее', () => {
          if (!current()) return refresh();
          const large = image.classList.toggle('answer-large');
          zoom.textContent = large ? 'По ширине' : 'Крупнее';
          if (!large) body.scrollLeft = 0;
        });
        zoom.hidden = true;
        image.onclick = () => zoom.click();
        foot.replaceChildren(zoom, control('Мой HTML-задачник', local));
        const loading = node('p', '', 'Загружаем решение MathM…');
        loading.setAttribute('role', 'status');
        body.scrollLeft = 0;
        body.replaceChildren(loading, image);
        image.onload = () => {
          if (!current()) return refresh();
          loading.remove();
          zoom.hidden = false;
        };
        image.onerror = () => {
          if (!current() || !image.isConnected) return;
          loading.textContent = 'Сейчас MathM не отвечает. Повторите попытку или откройте свой HTML-задачник.';
          image.replaceWith(control('Повторить', () => { if (current()) tabs.querySelector('[aria-pressed=true]').click(); }));
        };
        image.src = SOURCE + mathm + letter + '.jpg';
      });
    }

    // Numeric exact matches only, never infer a MathM number from the display ID.
    const n = task.mathm;
    const mathm = Number.isInteger(n) && n > 0 && n <= 81 && n !== 58 ? n : null;
    if (mathm) remote(); else local();
  }

  function reset() { bank = null; dismiss(); }
  button.addEventListener('click', show);
  window.addEventListener('pagehide', reset);
  refresh();
  return { refresh, close: dismiss, destroy() {
    reset();
    window.removeEventListener('pagehide', reset);
    button.removeEventListener('click', show);
    button.hidden = button.disabled = true;
  }};
}
