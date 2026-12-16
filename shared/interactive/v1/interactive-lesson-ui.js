// The PDF adapter is also available in standalone/TAS without the realtime SDK.
import { createWorksheetPdfExporter as createLessonPdf, captureWorksheetJpeg } from './worksheet-pdf.js';
export { createLessonPdf, captureWorksheetJpeg };

// Shared visual shell for a single collaborative lesson per document.
// All transport, identity verification and content decisions stay in the host.
const SHELL = `
<button type="button" class="join-fab" id="joinFab" aria-haspopup="dialog"></button>
<section class="session-panel" id="sessionPanel" aria-label="Участники урока" hidden>
  <div class="session-summary">
    <div><span class="session-dot" id="sessionDot" aria-hidden="true"></span><b id="sessionWho"></b></div>
    <small id="sessionStatus" role="status">подключаемся…</small>
    <div aria-live="polite" aria-atomic="true">
      <small id="sessionCount"></small>
      <small class="session-members" id="sessionMembers"></small>
    </div>
  </div>
  <button type="button" class="sys-mini hidden" id="changeStudentBtn">Сменить ученика</button>
  <button type="button" class="sys-mini hidden teacher-pull-btn" id="pullEveryoneBtn" hidden>⇣ Притянуть</button>
  <button type="button" class="sys-mini hidden" id="newSessionBtn">Новое занятие</button>
  <button type="button" class="sys-mini hidden" id="sharedLessonLeaveBtn" hidden></button>
</section>
<dialog class="lesson-modal" id="lessonModal" aria-labelledby="lessonTitle" aria-describedby="lessonBody">
  <form class="lesson-card" novalidate>
    <button class="sys-mini" id="lessonClose" type="button" aria-label="Закрыть">×</button>
    <h2 id="lessonTitle"></h2>
    <div id="lessonBody"></div>
    <div class="status-msg" id="lessonMessage" role="status"></div>
    <div class="lesson-actions" id="lessonActions"></div>
  </form>
</dialog>
<section class="board-toolbar" id="boardToolbar" aria-label="Общая доска" hidden>
  <div class="board-toolbar-head" id="boardToolbarHead">
    <button id="boardCollapse" type="button" aria-controls="boardTools" aria-expanded="true">⋮⋮</button>
  </div>
  <div class="board-tools" id="boardTools" role="group" aria-label="Инструменты рисования">
    <button type="button" data-board-tool="cursor" title="Курсор" aria-label="Курсор">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M19 19 5 5m0 7V5h7" fill="none" stroke="currentColor" stroke-width="2.4"/>
      </svg>
    </button>
    <button type="button" data-board-tool="pen" title="Карандаш" aria-label="Карандаш">✎</button>
    <button type="button" data-board-tool="eraser" title="Ластик" aria-label="Ластик">⌫</button>
    <input id="boardColor" title="Цвет карандаша" aria-label="Цвет карандаша" type="color" value="#9e3b26">
    <label class="board-width-control" title="Толщина линии">
      <input id="boardWidth" min="2" max="14" type="range" value="5" aria-label="Толщина линии">
      <small id="boardWidthOut">5</small>
    </label>
    <button type="button" id="boardUndo" title="Отменить мой последний штрих · Ctrl/Cmd+Z" aria-label="Отменить мой последний штрих">↶</button>
    <button type="button" class="hidden teacher-board-only" id="boardPull" title="Притянуть учеников к текущему месту" aria-label="Притянуть учеников">⇣</button>
    <button type="button" class="board-clear hidden" id="boardClear" title="Очистить рисунки у всех · только учитель" aria-label="Очистить рисунки у всех">⌧</button>
  </div>
</section>`;

// Scope styles to this lesson: no edits to the page's body, buttons or inputs.
const STYLES = `
.interactive-lesson-ui {
  --lesson-ink: #33251a; --lesson-paper: #f0dfb3; --lesson-accent: #c69a3e;
  --lesson-panel: #2b261ff5; --lesson-font: var(--font-body, system-ui, sans-serif);
  --lesson-displayFont: var(--font-display, Georgia, serif);
  font: 16px/1.35 var(--lesson-font); color: var(--lesson-ink); color-scheme: light;
}
.interactive-lesson-ui * { box-sizing: border-box }
.interactive-lesson-ui [hidden], .interactive-lesson-ui .hidden { display: none !important }
.interactive-lesson-ui :is(button,input) { font: inherit; margin: 0; min-height: 44px; max-width: 100% }
.interactive-lesson-ui button {
  cursor: pointer; border: 2px solid var(--lesson-ink); border-radius: 9px;
  padding: 7px 10px; background: #e7d39d; color: var(--lesson-ink); font-weight: 700;
  overflow-wrap: anywhere; transition: none; transform: none;
}
.interactive-lesson-ui button:disabled { cursor: wait; opacity: .7 }
.interactive-lesson-ui :focus-visible { outline: 3px solid #14619a; outline-offset: 1px; box-shadow: 0 0 0 5px white }
.interactive-lesson-ui .join-fab {
  position: fixed; z-index: var(--lesson-layerLaunch, 90); right: 16px; bottom: max(18px,env(safe-area-inset-bottom));
  border-width: 3px; border-radius: 13px; padding: 11px 15px; font-size: 19px;
  max-width: calc(100vw - 32px); background: linear-gradient(#f2cc60,var(--lesson-accent));
  box-shadow: 0 6px 0 #6e5127, 0 13px 30px #0004;
}
.interactive-lesson-ui .lesson-modal {
  position: fixed; inset: 0; width: min(580px,calc(100vw - 24px)); max-width: none;
  max-height: calc(100% - 24px); margin: auto; padding: 0; overflow: auto;
  border: 4px solid var(--lesson-ink); border-radius: 18px; color: var(--lesson-ink);
  background: linear-gradient(105deg,#c6a96c,var(--lesson-paper) 10% 90%,#a98d58);
  box-shadow: 0 22px 65px #0007, inset 0 0 0 4px #f7e7ba; font-size: 18px;
}
.interactive-lesson-ui .lesson-modal:not([open]) { display: none }
.interactive-lesson-ui .lesson-modal::backdrop { background: #1c150fb8; backdrop-filter: blur(7px) }
.interactive-lesson-ui .lesson-card { padding: clamp(14px,4vw,24px); margin: 0; overflow-wrap: anywhere }
.interactive-lesson-ui #lessonClose { float: right; width: 44px; margin-left: 8px; line-height: 1 }
.interactive-lesson-ui #lessonTitle {
  font: bold clamp(24px,6vw,34px)/1.2 var(--lesson-displayFont);
  margin: 0 0 16px; color: var(--lesson-ink); text-align: left;
}
.interactive-lesson-ui #lessonBody { clear: both }
.interactive-lesson-ui #lessonBody :is(p,label) { display: block; margin: 0 0 12px }
.interactive-lesson-ui #lessonBody input {
  width: 100%; padding: 12px; border: 3px solid var(--lesson-ink); border-radius: 10px;
  background: #fff8dd; color: var(--lesson-ink); font-weight: 700; font-size: 19px;
}
.interactive-lesson-ui .lesson-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 9px; margin-top: 13px }
.interactive-lesson-ui .lesson-actions .ink-btn { background: #f6e6bb; box-shadow: 2px 3px #876f48 }
.interactive-lesson-ui .status-msg { min-height: 24px; margin-top: 8px; font-weight: 700; color: #1f5834 }
.interactive-lesson-ui .status-msg.bad { color: #8d2019 }
.interactive-lesson-ui :is(.session-panel,.board-toolbar) {
  position: fixed; border: 3px solid #17120e; background: var(--lesson-panel);
  color: #fff3cf; box-shadow: 0 14px 30px #0005;
}
.interactive-lesson-ui .session-panel {
  z-index: var(--lesson-layerPresence, 91); right: 10px; bottom: max(10px,env(safe-area-inset-bottom));
  display: flex; align-items: center; gap: 5px 10px; flex-wrap: wrap;
  max-width: min(510px,calc(100vw - 88px)); padding: 6px 8px; border-width: 2px;
  border-radius: 11px; font-size: 15px; line-height: 1.25;
  overflow: auto; max-height: 35vh; overscroll-behavior: contain;
}
.interactive-lesson-ui .session-summary { flex: 1 1 150px; min-width: 0; overflow-wrap: anywhere }
.interactive-lesson-ui .session-dot {
  display: inline-block; vertical-align: middle; width: 9px; height: 9px; border-radius: 50%;
  margin: 0 6px 2px 1px; background: #ee948b; box-shadow: 0 0 0 3px #fff2;
}
.interactive-lesson-ui .session-dot.on { background: #70d783 }
.interactive-lesson-ui .session-panel small { font-size: 14px }
.interactive-lesson-ui #sessionStatus { display: block; color: #ecdbb1 }
.interactive-lesson-ui #sessionCount { font-weight: 700; margin-right: 5px }
.interactive-lesson-ui #sessionMembers { display: inline; white-space: normal }
.interactive-lesson-ui #sessionMembers span { unicode-bidi: isolate }
.interactive-lesson-ui .session-panel .sys-mini { padding: 4px 8px; font-size: 14px; border-color: #0e0b08 }
.interactive-lesson-ui .board-toolbar {
  z-index: var(--lesson-layerToolbar, 110); left: 8px; top: 50%; transform: translateY(-50%);
  width: 60px; border-radius: 16px; overflow: hidden;
}
.interactive-lesson-ui #boardCollapse {
  width: 100%; letter-spacing: -3px; font: bold 16px/1 sans-serif; cursor: grab; color: #fff3cf;
  background: transparent; padding: 0; user-select: none; touch-action: none;
  border: 0; border-bottom: 1px solid #fff3; border-radius: 0;
}
.interactive-lesson-ui #boardCollapse:active { cursor: grabbing }
.interactive-lesson-ui #boardCollapse:focus-visible { outline: 2px solid #fff; outline-offset: -5px }
.interactive-lesson-ui .board-tools {
  display: flex; flex-direction: column; align-items: center; gap: 6px;
  padding: 7px 5px; max-height: calc(100vh - 60px); max-height: calc(100dvh - 60px);
  overflow-y: auto; scrollbar-width: none; overscroll-behavior: contain;
}
.interactive-lesson-ui .board-tools > * {
  flex: none; height: 44px; width: 44px; padding: 0; border-radius: 9px;
  border: 1px solid #fff5; background: #fff1; color: white; font: bold 20px/1 sans-serif;
  display: grid; place-items: center; cursor: pointer;
}
.interactive-lesson-ui .board-tools .board-width-control {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  height: 80px; gap: 2px;
}
.interactive-lesson-ui #boardWidth {
  writing-mode: vertical-lr; direction: rtl; width: 32px; height: 56px;
  margin: 0; accent-color: var(--lesson-accent); cursor: pointer;
}
.interactive-lesson-ui #boardWidthOut { color: #fff3cf; font: 12px/1 var(--lesson-font) }
.interactive-lesson-ui .board-tools :is(.active,.teacher-board-only) { background: var(--lesson-accent); color: var(--lesson-ink) }
.interactive-lesson-ui .board-tools .active { border: 2px solid #ffe4a0 }
.interactive-lesson-ui .board-tools .board-clear { background: #7e332c }
@media (max-width: 480px) {
  .interactive-lesson-ui .lesson-actions button { width: 100% }
  .interactive-lesson-ui .session-panel { right: 6px; max-width: calc(100vw - 80px) }
  .interactive-lesson-ui .board-toolbar { left: 5px }
}
@media (hover: hover) {
  .interactive-lesson-ui button:hover:not(:disabled) { filter: brightness(1.09); transform: none }
}
@media print { .interactive-lesson-ui { display: none !important } }
`;

function movableToolbar(toolbar, handle, win, storageKey, signal) {
  let drag = null, moved = false, position = null;
  try {
    const saved = storageKey && JSON.parse(win.localStorage.getItem(storageKey));
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) position = saved;
  } catch { /* Storage is optional, e.g. local files. */ }

  function place(point = position) {
    if (!point || toolbar.hidden) return;
    const x = Math.max(4, Math.min(win.innerWidth - toolbar.offsetWidth - 4, point.x));
    const y = Math.max(4, Math.min(win.innerHeight - toolbar.offsetHeight - 4, point.y));
    position = { x, y };
    Object.assign(toolbar.style, { left: x + 'px', top: y + 'px', transform: 'none' });
  }
  function save() {
    try {
      if (storageKey && position) win.localStorage.setItem(storageKey, JSON.stringify(position));
    } catch { /* Keep the in-memory position. */ }
  }
  function updateHandle() {
    const collapsed = toolbar.classList.contains('collapsed');
    handle.title = (collapsed ? 'Развернуть' : 'Свернуть') + ' панель · перетащите или двигайте стрелками';
    handle.setAttribute('aria-label', handle.title);
    handle.setAttribute('aria-expanded', String(!collapsed));
    toolbar.querySelector('#boardTools').hidden = collapsed;
    place();
  }
  handle.addEventListener('pointerdown', e => {
    if (drag || e.button !== 0 || !e.isPrimary) return;
    const { left, top } = toolbar.getBoundingClientRect();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left, top };
    moved = false;
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    place({ x: drag.left + dx, y: drag.top + dy });
  });
  function stop(e) {
    if (drag?.id !== e.pointerId) return;
    drag = null;
    if (moved) save();
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(event, stop);
  handle.addEventListener('click', e => {
    if (moved && e.detail) return;
    toolbar.classList.toggle('collapsed');
    updateHandle();
  });
  handle.addEventListener('keydown', e => {
    const delta = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }[e.key];
    if (!delta || drag) return;
    e.preventDefault();
    const { left, top } = toolbar.getBoundingClientRect();
    place({ x: left + 16 * delta[0], y: top + 16 * delta[1] });
    save();
  });
  win.addEventListener('resize', () => place(), { signal });
  updateHandle();
  return place;
}

export function createInteractiveLessonUI({
  doc = globalThis.document, mount = doc.body, storageKey, studentLimit = 2,
  callbacks = {}, theme = {}, labels = {}, color, width, widthMin = 2, widthMax = 14,
  maskStudentCode = false, standaloneTools = false
} = {}) {
  const win = doc.defaultView;
  const controller = new win.AbortController();
  const root = doc.createElement('div');
  root.className = 'interactive-lesson-ui';
  const style = doc.createElement('style');
  style.textContent = STYLES;
  root.innerHTML = SHELL; // Constant markup only. Content below is always plain text.
  const ids = [...root.querySelectorAll('[id]')].map(node => node.id);
  if (callbacks.onCreateLesson) ids.push('roomLimit');
  if ([...ids, 'teacherCode', 'studentCode'].some(id => doc.getElementById(id))) {
    throw new Error('Lesson UI controls conflict with existing IDs. Remove duplicate controls before mounting.');
  }
  root.prepend(style);
  for (const key of ['paper', 'ink', 'accent', 'panel', 'font', 'displayFont']) {
    if (theme[key]) root.style.setProperty('--lesson-' + key, theme[key]);
  }
  for (const key of ['layerLaunch', 'layerPresence', 'layerToolbar']) {
    if (Number.isSafeInteger(theme[key])) root.style.setProperty('--lesson-' + key, String(theme[key]));
  }
  mount.append(root);
  const el = id => root.querySelector('#' + id);
  const modal = el('lessonModal'), body = el('lessonBody'), actions = el('lessonActions');
  const join = el('joinFab'), panel = el('sessionPanel'), toolbar = el('boardToolbar');
  const title = labels.title || 'Совместный урок';
  join.textContent = title;
  const place = movableToolbar(toolbar, el('boardCollapse'), win, storageKey, controller.signal);
  let role = '', connected = false, previousFocus, submit;
  const show = (node, visible) => {
    node.hidden = !visible;
    node.classList.toggle('hidden', !visible);
  };

  function message(text, bad = false) {
    const box = el('lessonMessage');
    box.textContent = text || '';
    box.className = 'status-msg ' + (bad ? 'bad' : 'ok');
    body.querySelector('input')?.setAttribute('aria-invalid', String(bad));
  }
  function closeModal() {
    if (!modal.open) return;
    modal.close();
    modal.classList.remove('open');
    body.replaceChildren();
    actions.replaceChildren();
    submit = null;
    if (previousFocus && previousFocus !== doc.body && previousFocus.isConnected &&
        previousFocus.getClientRects().length) previousFocus.focus();
    if (!join.hidden && (doc.activeElement === doc.body || doc.activeElement !== previousFocus)) join.focus();
  }
  function form(heading, description, buttons, inputId) {
    if (controller.signal.aborted) return;
    if (!modal.open) previousFocus = doc.activeElement;
    el('lessonTitle').textContent = heading;
    const hint = doc.createElement(inputId ? 'label' : 'p');
    hint.textContent = description;
    body.replaceChildren(hint);
    let input;
    if (inputId) {
      hint.htmlFor = inputId;
      input = doc.createElement('input');
      input.id = inputId;
      input.type = inputId === 'teacherCode' || maskStudentCode ? 'password' : 'text';
      input.placeholder = inputId === 'teacherCode' ? 'КОД УЧИТЕЛЯ' : 'ЛИЧНЫЙ КОД';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.required = true;
      input.setAttribute('aria-describedby', 'lessonMessage');
      body.append(input);
    }
    message('');
    actions.replaceChildren();
    submit = null;
    let pending = false;
    for (const [label, run] of buttons) {
      if (!run) continue;
      const button = doc.createElement('button');
      const primary = !actions.childElementCount;
      button.type = primary && input ? 'submit' : 'button';
      button.className = primary ? 'ink-btn' : 'sys-mini';
      button.textContent = label;
      const invoke = async () => {
        if (pending) return;
        pending = true;
        const controls = [...actions.children];
        controls.forEach(node => { node.disabled = true; });
        try {
          if (input) await run(input.value.trim());
          else await run();
        } catch {
          if (button.isConnected) message('Не удалось подключиться. Попробуйте ещё раз.', true);
        } finally {
          pending = false;
          controls.forEach(node => { node.disabled = false; });
          if (input?.isConnected && input.getAttribute('aria-invalid') === 'true') input.focus();
        }
      };
      if (button.type === 'submit') submit = invoke;
      else button.onclick = invoke;
      actions.append(button);
    }
    if (!modal.open) modal.showModal();
    modal.classList.add('open');
    (input || actions.firstElementChild || el('lessonClose')).focus();
  }
  function showRoles() {
    form(title, labels.description || 'Выберите, как подключиться к уроку.', [
      ['Войти как учитель', callbacks.onTeacherCode ? showTeacherCode : callbacks.onCreateLesson && showTeacherSetup],
      ['Войти как ученик', callbacks.onStudentCode && studentEntry]
    ]);
    if (!actions.childElementCount) message('Вход пока недоступен.', true);
  }
  function showTeacherCode() {
    form('Вход учителя', 'Введите код учителя.', [
      ['Войти', callbacks.onTeacherCode], ['Назад', showRoles]
    ], 'teacherCode');
  }
  // Opt-in creation flow for a guide with one or two seats and no teacher code.
  // Pages with teacher verification always take the existing code path above.
  function showTeacherSetup() {
    const limit = doc.createElement('select');
    limit.id = 'roomLimit';
    for (const [value, text] of [['1', 'Один'], ['2', 'Двое']]) {
      const option = doc.createElement('option');
      option.value = value;
      option.textContent = text;
      limit.append(option);
    }
    form(title, labels.seats || 'Сколько учеников будет на уроке?', [
      [labels.newLesson || 'Создать урок', () => callbacks.onCreateLesson(Number(limit.value))],
      [labels.restoreLesson || 'Восстановить урок', callbacks.onRestoreLesson],
      ['Назад', showRoles]
    ]);
    const prompt = body.firstElementChild;
    const label = doc.createElement('label');
    label.htmlFor = limit.id;
    label.textContent = prompt.textContent;
    body.replaceChildren(label, limit);
    limit.focus();
  }
  function showTeacherActions() {
    form(title, 'Что сделать?', [
      [labels.restoreLesson || 'Продолжить занятие', callbacks.onRestoreLesson],
      [labels.newLesson || 'Начать новое занятие', callbacks.onNewLesson]
    ]);
  }
  function studentEntry() {
    const saved = callbacks.getSavedStudent?.();
    if (!saved || !callbacks.onSavedStudent) return showStudentCode();
    const name = saved.name || 'Ученик';
    form('Вход ученика', 'Сохранён ученик ' + name + '.', [
      ['Подключиться как ' + name, () => callbacks.onSavedStudent(saved)],
      ['Сменить ученика', () => { callbacks.onForgetStudent?.(); showStudentCode(); }],
      ['Назад', showRoles]
    ]);
  }
  function showStudentCode() {
    if (!callbacks.onStudentCode) return showRoles();
    form('Вход ученика', labels.studentHint || 'Введите личный код.', [
      ['Подключиться', callbacks.onStudentCode], ['Назад', showRoles]
    ], 'studentCode');
  }
  modal.querySelector('form').onsubmit = e => { e.preventDefault(); submit?.(); };
  modal.onkeydown = e => {
    if (e.key !== 'Tab') return;
    const controls = modal.querySelectorAll('button:enabled,input:enabled,select:enabled');
    const first = controls[0], last = controls[controls.length - 1];
    if (doc.activeElement === (e.shiftKey ? first : last)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };
  function dismiss() {
    closeModal();
    callbacks.onDismiss?.();
  }
  modal.oncancel = e => { e.preventDefault(); dismiss(); };
  el('lessonClose').onclick = dismiss;
  join.onclick = showRoles;

  function showJoin(visible = true) { show(join, visible); }
  let network = 'connecting', verification = '';
  function setStatus(kind, text) {
    network = kind;
    el('sessionDot').classList.toggle('on', kind === 'online');
    el('sessionStatus').textContent = text || (kind === 'online' && verification) || ({
      online: 'синхронизация активна', connecting: 'подключаемся…',
      offline: 'нет сети · изменения сохранятся локально', waiting: 'ждём учителя'
    })[kind] || kind;
  }
  function setVerification(text) {
    if (role !== 'student') return;
    verification = text;
    if (network === 'online') setStatus(network);
  }
  let lastMembers = {};
  function setMembers(members = {}) {
    lastMembers = members;
    const current = new Map();
    for (const [clientId, member] of Object.entries(members || {})) {
      if (!member?.online) continue;
      const key = member.userId || member.studentId || clientId;
      current.set(key, member);
    }
    const roster = el('sessionMembers');
    const names = doc.createDocumentFragment();
    let students = 0;
    for (const member of current.values()) {
      if (member.role === 'student') students++;
      if (names.childNodes.length) names.append(' · ');
      const name = doc.createElement('span');
      name.textContent = member.name || (member.role === 'teacher' ? 'Учитель' : 'Ученик');
      names.append(name);
    }
    if (!current.size) names.append('участники подключаются');
    const count = studentLimit === null ? 'Учеников: ' + students : students + '/' + studentLimit + ' учеников';
    if (el('sessionCount').textContent !== count) el('sessionCount').textContent = count;
    if (roster.textContent !== names.textContent) roster.replaceChildren(names);
  }
  // A standalone drawing surface is not a connected teacher session.
  const boardClear = el('boardClear');
  const clearTitle = boardClear.title, clearLabel = boardClear.getAttribute('aria-label');
  const solo = () => standaloneTools && !connected && !role;
  const canDraw = () => connected || solo();
  const canClear = () => solo() || connected && (role === 'teacher' || role === 'student' && callbacks.canClearOwn?.() === true);
  function setSession({ role: nextRole, name, joined, visible = true, studentLimit: nextLimit }) {
    const limitChanged = Number.isSafeInteger(nextLimit) && nextLimit > 0 && nextLimit !== studentLimit;
    if (limitChanged) studentLimit = nextLimit;
    if (!joined || !visible || role !== nextRole) verification = '';
    role = nextRole;
    connected = Boolean(visible && joined);
    show(panel, visible);
    panel.classList.toggle('show', visible);
    el('sessionWho').textContent = name || (role === 'teacher' ? 'Учитель' : 'Ученик');
    show(el('changeStudentBtn'), visible && role === 'student' && callbacks.onSwitchStudent);
    const teacher = connected && role === 'teacher';
    show(el('newSessionBtn'), teacher && callbacks.onNewLesson);
    show(el('sharedLessonLeaveBtn'), connected && callbacks.onLeave);
    show(el('boardPull'), teacher && callbacks.onPull);
    if (standaloneTools) {
      boardClear.title = solo() ? 'Очистить записи листа' : clearTitle;
      boardClear.setAttribute('aria-label', solo() ? 'Очистить записи листа' : clearLabel);
    }
    show(boardClear, canClear() && callbacks.onClear);
    show(toolbar, canDraw());
    toolbar.classList.toggle('connected', connected);
    if (!connected) setMembers();
    else if (limitChanged) setMembers(lastMembers);
    place();
  }
  el('changeStudentBtn').onclick = () => {
    if (!panel.hidden && role === 'student') callbacks.onSwitchStudent?.();
  };
  function teacherAction(action) {
    return () => { if (connected && role === 'teacher') return action?.(); };
  }
  el('newSessionBtn').onclick = teacherAction(callbacks.onNewLesson);
  const leave = el('sharedLessonLeaveBtn');
  leave.textContent = labels.leave || 'Выйти из урока';
  leave.onclick = () => { if (connected) callbacks.onLeave?.(); };
  el('pullEveryoneBtn').onclick = el('boardPull').onclick = teacherAction(callbacks.onPull);
  boardClear.onclick = () => { if (canClear()) return callbacks.onClear?.(); };

  const tools = toolbar.querySelectorAll('[data-board-tool]');
  function setTool(tool) {
    for (const button of tools) {
      const active = button.dataset.boardTool === tool;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }
  for (const button of tools) {
    button.onclick = () => {
      if (!canDraw()) return;
      setTool(button.dataset.boardTool);
      callbacks.onTool?.(button.dataset.boardTool);
    };
  }
  const brushColor = el('boardColor'), brushWidth = el('boardWidth');
  if (Number.isSafeInteger(widthMin) && Number.isSafeInteger(widthMax) && widthMin > 0 && widthMax >= widthMin) {
    brushWidth.min = widthMin; brushWidth.max = widthMax;
  }
  function setBrush({ color, width }) {
    if (color) brushColor.value = color;
    if (width != null) brushWidth.value = width;
    el('boardWidthOut').textContent = brushWidth.value;
  }
  brushColor.oninput = () => callbacks.onColor?.(brushColor.value);
  brushWidth.oninput = () => {
    el('boardWidthOut').textContent = brushWidth.value;
    callbacks.onWidth?.(brushWidth.valueAsNumber);
  };
  el('boardUndo').onclick = () => { if (canDraw()) callbacks.onUndo?.(); };
  win.addEventListener('keydown', e => {
    if (!canDraw() || modal.open || e.defaultPrevented || !callbacks.onUndo) return;
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'z') return;
    const active = doc.activeElement;
    if (active?.matches('input,textarea,select') || active?.isContentEditable) return;
    e.preventDefault();
    callbacks.onUndo();
  }, { signal: controller.signal });

  setMembers();
  setTool('cursor');
  setBrush({ color, width });
  if (standaloneTools) setSession({ role: '', joined: false, visible: false });
  return {
    showRoles, showStudentCode, showTeacherActions, closeModal, message, showJoin,
    setSession, setMembers, setStatus, setVerification, setTool, setBrush,
    dispose() {
      if (controller.signal.aborted) return;
      controller.abort();
      closeModal();
      root.remove();
    }
  };
}

/**
 * One import for standalone guides. Only joining/restoring a lesson loads Firebase.
 * Use studentLimit: null for a common board without reserved seats.
 *
 * @example
 * import { createStandaloneLesson, captureWorksheetJpeg } from './interactive-lesson-ui.js';
 * const { pdf } = await createStandaloneLesson({
 *   ui, pdf: { getRole, getSessionKey, getPages, capture }
 * });
 * notesButton.onclick = () => pdf.download('notes');
 * allButton.onclick = () => pdf.download('all');
 *
 * getPages(mode) snapshots the material without navigating; mark pages with
 * notes as hasInk: true. capture(page, { includeInk }) can use
 * captureWorksheetJpeg. With cross-origin images, supply a print adapter
 * instead of capture and call assertActive() from its options before printing.
 * Existing guides can use createLessonPdf(pdfOptions) from the same import.
 * Use pdf.canExport('all') for visibility; refresh it on session changes.
 */
export async function createStandaloneLesson({ ui = {}, pdf = false, ...options } = {}) {
  const { createInkPointerController } = await import('./drawing-transport.js');
  const lessonPdf = pdf === false ? null : createLessonPdf(pdf);
  const controls = createInteractiveLessonUI({ ...ui, standaloneTools: true });
  let active;
  function loadRuntime() {
    if (!active) active = import('./interactive-lesson-runtime.js')
      .then(({ createInteractiveLessonRuntime }) => createInteractiveLessonRuntime({ ...options, ui: false }))
      .catch(error => { active = null; throw error; });
    return active;
  }
  // Authentication and results never import or initialize Firebase.
  async function loadResults(resultOptions = false) {
    const [{ createPlatformData }, { createResultChannel }] = await Promise.all([
      import('./platform-data.js'), import('./realtime-result-queue.js')
    ]);
    const data = createPlatformData({ ...options.data, studentAuth: false });
    let disposed = false;
    const results = resultOptions === false ? null : createResultChannel(data, resultOptions, () => disposed);
    return {
      data, results,
      dispose() {
        if (disposed) return;
        disposed = true;
        results?.dispose();
        data.dispose?.();
      }
    };
  }
  return { ui: controls, pdf: lessonPdf, createInkPointerController, loadRuntime, loadResults };
}
