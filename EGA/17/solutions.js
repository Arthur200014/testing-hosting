// Display the original MathM images locally, outside the worksheet and its ink
// layer. The active lesson supplies the role. Never send a dialog event to peers.
const MATHM = 'https://www.mathm.ru/zad/ege/zad17/';

function partsFor(task) {
  const n = task?.mathm;
  if (!Number.isInteger(n) || n < 1 || n > 83 || n === 58 || task.id !== String(n)) return [];
  const parts = task.solutions;
  if (!Array.isArray(parts)) return [];

  // The source lists only an answer for 82 and 83, not an A/B explanation.
  if ((n === 82 || n === 83) && !parts.length) {
    return [{ key:'answer', label:'Ответ к пункту б)', url:MATHM + 'otv/' + n + '.jpg' }];
  }

  // Use the source's actual part/variant mapping: suffix c can be either
  // a second proof or a second computation. Never try speculative URLs.
  const items = [];
  for (const {part, variant, url} of parts) {
    if (!['a','b'].includes(part) || ![1,2].includes(variant)) continue;
    const key = variant === 2 ? 'c' : part;
    if (url !== MATHM + 'resh/' + n + key + '.jpg' || items.some(item => item.key === key)) continue;
    const label = part === 'a' ? 'а) Доказательство' : 'б) Вычисление';
    items.push({key, url, label: variant === 1 ? label : label.slice(0,3) + 'Способ 2'});
  }
  return items;
}

function el(tag, name, text) {
  const node = document.createElement(tag);
  if (name) node.className = name;
  if (text) node.textContent = text;
  return node;
}

function control(label, onClick) {
  const btn = el('button', '', label);
  btn.type = 'button';
  btn.addEventListener('click', onClick);
  return btn;
}

function styleDialog() {
  if (document.getElementById('solution-dialog-css')) return;
  const style = el('style');
  style.id = 'solution-dialog-css';
  style.textContent = `
    #solution[hidden],#solution-overlay:not([open]),#solution-overlay [hidden]{display:none!important}
    #solution-overlay{
      padding:0;border:2px solid #caa77b;border-radius:24px;
      background:#fff7e7;color:#503a36;box-shadow:0 24px 100px #24171388;
      box-sizing:border-box;width:min(1020px,calc(100vw - 24px));height:fit-content;
      max-height:94vh;max-height:94dvh;max-width:none;margin:auto;
      font:normal 16px/1.45 Arial,sans-serif;text-align:left;
      overflow:hidden;overscroll-behavior:contain}
    #solution-overlay[open]{display:flex;flex-direction:column}
    #solution-overlay::backdrop{background:#30241dcc;backdrop-filter:blur(6px)}
    #solution-overlay *{box-sizing:border-box}
    #solution-overlay .answer-top{display:flex;align-items:center;justify-content:space-between;
      padding:18px 22px 14px;gap:12px;flex:none}
    #solution-overlay h2{color:#743b43;margin:0;font:700 clamp(22px,5vw,29px)/1.2 Georgia,serif;letter-spacing:normal}
    #solution-overlay small{display:block;color:#6f5d52;font:600 13px/1.4 Arial,sans-serif;margin:5px 0 0}
    #solution-overlay button{border:1px solid #d0b18d;background:#fffcf4;cursor:pointer;color:#74434a;
      padding:8px 13px;min-height:40px;height:auto;width:auto;border-radius:10px;
      font:700 15px/1.3 Arial,sans-serif;white-space:normal;box-shadow:none}
    #solution-overlay button:is(:hover,:focus-visible){background:#f7ecdb;border-color:#963f4f}
    #solution-overlay button:focus-visible{outline:2px solid #963f4f;outline-offset:2px}
    #solution-overlay button[aria-pressed=true]{background:#943f50;color:white;border-color:#943f50}
    #solution-overlay .answer-close{padding:0 10px;min-width:40px;font-size:23px}
    #solution-overlay .answer-tabs{display:flex;flex-wrap:wrap;gap:8px;padding:0 22px 14px;flex:none}
    #solution-overlay .answer-tabs:empty{display:none}
    #solution-overlay .answer-body{background:white;border-block:1px solid #e2d3bb;overflow:auto;
      min-height:0;overscroll-behavior:contain;touch-action:pan-x pan-y pinch-zoom}
    #solution-overlay .answer-body img{display:block;width:100%;max-width:100%;height:auto;margin:auto;cursor:zoom-in}
    #solution-overlay .answer-body .answer-image.answer-large{max-width:none;width:max(145%,1050px);cursor:zoom-out}
    #solution-overlay p{font:inherit;color:inherit;margin:18px 22px}
    #solution-overlay .answer-note{font:15px/1.4 Arial,sans-serif;color:#6f5d52;margin:0 22px 14px}
    #solution-overlay .answer-foot{padding:10px 22px;display:flex;justify-content:flex-end;flex:none}
    #solution-overlay .answer-foot:empty{display:none}
    #solution-overlay .answer-foot button{padding:6px 12px;min-height:34px;font-size:14px}
    @media(max-width:680px),(max-height:500px){
      #solution-overlay{border-radius:16px}
      #solution-overlay .answer-top{padding:12px}
      #solution-overlay .answer-tabs{padding:0 12px 10px;gap:6px}
      #solution-overlay .answer-note{margin:0 12px 10px}
      #solution-overlay .answer-tabs button{font-size:13px;padding:6px 8px;min-height:36px}
      #solution-overlay .answer-foot{padding:8px 12px}
    }
    @media(max-height:360px){#solution-overlay[open]{display:block;overflow:auto}}
    @media print{#solution,#solution-overlay,#solution-overlay::backdrop{display:none!important}}
  `;
  document.head.append(style);
}

export function createSolutionOverlay({button, getTask, isTeacher}) {
  styleDialog();
  let dialog = null, opened = null;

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
    if (!enabled || (dialog && getTask()?.id !== opened)) dismiss();
    button.disabled = button.hidden = !enabled;
  }

  function show() {
    refresh();
    if (dialog || !active()) return;
    const task = getTask();
    if (!task?.id) return;
    const parts = partsFor(task);
    const answerOnly = parts[0]?.key === 'answer';
    opened = task.id;
    const owner = dialog = el('dialog');
    owner.id = 'solution-overlay';
    owner.setAttribute('aria-labelledby', 'solution-heading');
    const current = () => owner === dialog && owner.open && active() && getTask()?.id === opened;
    const top = el('div', 'answer-top'), captions = el('div');
    const title = el('h2', '', (answerOnly ? 'Ответ' : 'Решение') + ' · № ' + task.id);
    title.id = 'solution-heading';
    captions.append(title, el('small', '', 'MathM · 1017-' + task.id + ' · только для учителя'));
    const close = control('×', dismiss);
    close.className = 'answer-close';
    close.setAttribute('aria-label', 'Закрыть');
    top.append(captions, close);
    const tabs = el('div', 'answer-tabs'), body = el('div', 'answer-body'), foot = el('div', 'answer-foot');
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

    function select(part) {
      if (!current()) return refresh();
      for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(tab.dataset.part === part.key));
      const image = el('img', 'answer-image');
      image.referrerPolicy = 'no-referrer';
      image.alt = 'MathM · 1017-' + task.id + ' · ' + part.label;
      const message = el('p', '', 'Загружаем ' + (answerOnly ? 'ответ' : 'решение') + ' с MathM…');
      message.setAttribute('role', 'status');
      body.replaceChildren(message, image);
      body.scrollTop = body.scrollLeft = 0;
      foot.replaceChildren();
      const zoom = control('Крупнее', () => {
        if (!current()) return refresh();
        const large = image.classList.toggle('answer-large');
        zoom.textContent = large ? 'По ширине' : 'Крупнее';
        if (!large) body.scrollLeft = 0;
      });
      image.onclick = () => zoom.click();
      image.onload = () => {
        if (!image.isConnected) return;
        if (!current()) return refresh();
        message.remove();
        foot.replaceChildren(zoom);
      };
      image.onerror = () => {
        if (!image.isConnected) return;
        if (!current()) return refresh();
        image.remove();
        message.textContent = 'Не удалось загрузить изображение с MathM. Проверьте подключение к интернету.';
        foot.replaceChildren(control('Повторить', () => select(part)));
      };
      image.src = part.url;
    }

    if (!parts.length) {
      body.append(el('p', '', 'Для этой задачи нет проверенной ссылки на решение.'));
      return;
    }
    if (answerOnly) {
      const note = el('p', 'answer-note', 'На MathM есть только ответ к пункту б). Полного решения пока нет.');
      note.dataset.part = 'answer';
      tabs.replaceWith(note);
    } else {
      for (const part of parts) {
        const tab = control(part.label, () => select(part));
        tab.dataset.part = part.key;
        tabs.append(tab);
      }
    }
    select(parts[0]);
  }

  button.setAttribute('aria-haspopup', 'dialog');
  button.addEventListener('click', show);
  window.addEventListener('pagehide', dismiss);
  refresh();
  return { refresh, close: dismiss, destroy() {
    dismiss();
    window.removeEventListener('pagehide', dismiss);
    button.removeEventListener('click', show);
    button.hidden = button.disabled = true;
  }};
}
