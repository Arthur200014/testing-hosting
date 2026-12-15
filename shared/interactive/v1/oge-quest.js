import { getQuestWorld } from './oge-quest-art.js';

// All progress belongs to this play-through, never the active lesson.
const icon = {
  music: '<path d="M9 17V6l11-3v11M9 10l11-3"/><ellipse cx="6" cy="18" rx="3" ry="2.6"/><ellipse cx="17" cy="15" rx="3" ry="2.6"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  flag: '<path d="M5 21V4q4-3 8 0t7 0v10q-3 3-7 0t-8 0"/>',
};
const glyph = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icon[name] + '</svg>';

function element(tag, style, text) {
  const node = document.createElement(tag);
  if (style) node.className = style;
  if (text != null) node.textContent = text;
  return node;
}

// Original pentatonic motifs. Web Audio is created only on the user's own
// gesture and never spans two games or keeps playing in a background tab.
function makeAudio(exam, music, sound, notice) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const tones = [0, 7, 12, 4, 9, 7, 2, 4, 0, 7, 9, 14, 12, 7, 4, 2];
  const offset = (exam - 15) * 3;
  let context, timer, beat = 0, disposed = false;
  const enabled = button => button.getAttribute('aria-pressed') === 'true';
  const playing = new Map();
  function note(owner, pitch, delay, duration, level) {
    if (!enabled(owner) || !context || document.hidden || disposed) return;
    const oscillator = context.createOscillator(), envelope = context.createGain();
    const start = context.currentTime + delay;
    oscillator.type = 'sine';
    oscillator.frequency.value = 220 * 2 ** ((pitch + [0, 3, 5, 2, 7][exam-15]) / 12);
    envelope.gain.setValueAtTime(.0001, start);
    envelope.gain.exponentialRampToValueAtTime(level, start + .018);
    envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
    oscillator.connect(envelope).connect(context.destination);
    playing.set(oscillator, owner);
    oscillator.onended = () => {
      playing.delete(oscillator);
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(start + duration + .02);
  }
  function mute(owner) {
    if (owner === music) { clearInterval(timer); timer = null; }
    for (const [voice, source] of playing) {
      if (owner === source) { voice.stop(); playing.delete(voice); }
    }
  }
  function tune() {
    if (timer != null || !enabled(music) || !context || document.hidden || disposed) return;
    const next = () => {
      if (!(beat % 4)) note(music, beat % 8 ? -5 : -12, 0, 1.95, .029);
      if (beat % 8 !== 7) note(music, tones[(beat + offset) % tones.length], 0, 1.16, .038);
      beat = (beat + 1) % tones.length;
    };
    next();
    timer = setInterval(next, 580);
  }
  function play(chord) {
    chord.forEach((value,i) => note(sound, value, i * .105, .31, .07));
  }
  function unavailable() {
    if (disposed) return;
    for (const button of [music, sound]) {
      mute(button);
      button.setAttribute('aria-pressed', 'false');
      button.disabled = true;
      button.title = 'В этом браузере звук недоступен';
    }
    notice.textContent = 'Звук недоступен. Можно играть без звука.';
  }
  for (const button of [music, sound]) {
    button.setAttribute('aria-pressed', 'false');
    button.onclick = () => {
      if (disposed) return;
      if (enabled(button)) {
        button.setAttribute('aria-pressed', 'false');
        mute(button);
        return;
      }
      try {
        context ??= new Audio();
        if (context.state === 'suspended') context.resume().catch(unavailable);
        button.setAttribute('aria-pressed', 'true');
        if (button === music) tune();
        else play([7, 12]);
      } catch { unavailable(); }
    };
  }
  function visibility() {
    if (document.hidden) { mute(music); mute(sound); }
    else tune();
  }
  document.addEventListener('visibilitychange', visibility);
  return {
    play,
    destroy() {
      disposed = true;
      document.removeEventListener('visibilitychange', visibility);
      mute(music); mute(sound);
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    }
  };
}

export function createGeometryQuest({
  host, exam, questions, renderQuestion, checkAnswer, onClose, renderMath, postcard, shareRoute, onLab
}) {
  const world = getQuestWorld(exam);
  const body = element('div','gq-body'), bar = element('div','gq-bar');
  const badge = element('div','gq-badge'), notice = element('span','gq-notice');
  notice.setAttribute('role','status');
  let journey, queue, index, state, disposed = false;
  function reset() {
    const cards = typeof questions === 'function' ? questions() : questions;
    if (!Array.isArray(cards) || new Set(cards.slice(0,3).map(t => t.id)).size !== 3)
      throw new Error('Для квеста нужны три разные задачи из банка.');
    journey = cards.slice(0,3).map(card => ({card, solved:false, helped:false, draft:'', misses:0}));
    queue = [0, 1, 2]; index = 0;
  }
  reset();
  host.classList.add('gq');
  host.style.setProperty('--gq-color', world.accent);
  host.replaceChildren(bar, notice, body);
  function button(action, label, fn, className = '') {
    const b = element('button',className,label);
    b.type = 'button';
    b.dataset.quest = action;
    if (fn) b.onclick = fn;
    return b;
  }
  function tool(name, label, fn) {
    const b = button(name,null,fn,'gq-tool');
    b.setAttribute('aria-label', label);
    b.title = label;
    b.innerHTML = glyph(name);
    if (name !== 'close') b.append(element('span',null,label));
    return b;
  }
  const close = tool('close','Закрыть квест',onClose);
  const music = tool('music','Музыка'), sound = tool('sound','Эффекты');
  bar.append(badge, music, sound, close);
  const audio = makeAudio(exam, music, sound, notice);
  const focus = node => node.focus({preventScroll:true});
  const solved = () => journey.filter(item => item.solved).length;
  const rich = (node,value) => {
    if (renderMath) renderMath(node,value);
    else node.textContent = value;
  };
  function stage(value) {
    state = host.dataset.questState = value;
    host.dataset.questIndex = String(index);
    host.dataset.questSolved = String(solved());
    body.replaceChildren();
    body.scrollTop = 0;
    badge.innerHTML = glyph('flag');
    badge.append(element('span',null, value === 'intro' || value === 'share' ? 'Квест №' + exam
      : value === 'question' ? (index + 1) + ' / 3' : 'Верно ' + solved() + ' / 3'));
    if (value === 'question') badge.append(element('b',null, world.stages[index]));
  }
  // The world module supplies trusted static vector art. Bank text and hints
  // enter the page solely via the normal rich-text/diagram renderer.
  function illustration(type) {
    const art = element('div','gq-'+type);
    art.setAttribute('aria-hidden','true');
    art.innerHTML = world[type];
    return art;
  }
  function intro(returnFromShare = false) {
    stage('intro');
    const story = element('section','gq-story');
    const copy = element('div','gq-copy');
    let openingLab = false;
    const start = button('start','Начать квест',()=>{if (!openingLab) advance();},'gq-main');
    copy.append(element('p','gq-small','5–10 минут · ' + world.name),
      element('h2',null,world.title), element('p',null,world.intro),
      element('p','gq-mission',world.mission), start);
    let share;
    if (typeof shareRoute === 'function' || typeof onLab === 'function') {
      const tools = element('div','gq-intro-actions');
      const status = element('p','gq-share-status');
      status.setAttribute('role','status');
      const stillHere = button => !disposed && state === 'intro' && host.contains(button);
      if (typeof shareRoute === 'function') {
        let copying = false;
        share = button('share','Скопировать ссылку',async () => {
          if (copying || openingLab || !stillHere(share)) return;
          let link;
          try {
            const route = new URL(shareRoute(journey.map(item => item.card.id)));
            if (!/^https?:$/.test(route.protocol) || route.username || route.password) throw new Error();
            link = route.href;
          } catch {
            status.textContent = 'Не удалось создать ссылку. Квест можно начать здесь.';
            return;
          }
          copying = true;
          status.textContent = '';
          try {
            await navigator.clipboard.writeText(link);
            if (stillHere(share) && !openingLab) status.textContent = 'Ссылка скопирована.';
          } catch {
            if (stillHere(share) && !openingLab) showRoute(link);
          } finally {
            copying = false;
          }
        });
        tools.append(share);
        copy.append(tools, element('p','gq-share-note','По ссылке те же три задачи, без ответов.'));
      } else {
        copy.append(tools);
      }
      if (typeof onLab === 'function') {
        const lab = button('lab','Лаборатория',async () => {
          if (openingLab || !stillHere(lab)) return;
          openingLab = true;
          lab.setAttribute('aria-busy','true');
          const togglePending = pending => {
            for (const control of [start,share]) if (control) control.disabled = pending;
          };
          togglePending(true);
          status.textContent = 'Открываем лабораторию…';
          try { await onLab(); }
          catch {
            if (stillHere(lab)) status.textContent = 'Не удалось открыть лабораторию. Попробуй ещё раз.';
          } finally {
            openingLab = false;
            lab.removeAttribute('aria-busy');
            togglePending(false);
            if (stillHere(lab) && status.textContent === 'Открываем лабораторию…') status.textContent = '';
          }
        });
        tools.append(lab);
      }
      copy.append(status);
    }
    story.append(illustration('scene'),copy);
    body.append(story);
    focus(returnFromShare && share ? share : start);
  }
  function showRoute(link) {
    stage('share');
    const pane = element('section','gq-share-pane');
    const field = element('input');
    field.type = 'text';
    field.readOnly = true;
    field.value = link;
    field.dataset.quest = 'route-link';
    field.setAttribute('aria-label','Ссылка на три задачи квеста');
    field.onclick = () => field.select();
    const back = button('share-back','Назад к квесту',()=>intro(true),'gq-main');
    pane.append(element('h2',null,'Ссылка на квест'),
      element('p',null,'Скопируй выделенную ссылку. По ней откроются те же три задачи, без твоих ответов.'), field, back);
    body.append(pane);
    focus(field);
    field.select();
  }
  function advance() {
    if (disposed) return;
    if (!queue.length) return finish();
    index = queue.shift();
    stage('question');
    const item = journey[index], task = item.card;
    const frame = element('section','gq-frame');
    const exercise = element('div','gq-exercise');
    exercise.setAttribute('role','region');
    exercise.setAttribute('aria-label',world.stages[index] + '. Условие задачи');
    exercise.tabIndex = 0;
    renderQuestion(exercise,task);
    const note = element('div','gq-hint');
    note.hidden = true;
    note.setAttribute('role','status');
    const helper = element('p');
    rich(helper,task.hint);
    note.append(illustration('mascot'),helper);
    const actions = element('form','gq-actions');
    actions.noValidate = true;
    const status = element('p','gq-status');
    status.setAttribute('role','status');
    const input = element('input');
    input.dataset.quest = 'answer';
    input.type = 'text';
    input.autocomplete = 'off';
    input.inputMode = exam === 19 ? 'numeric' : 'decimal';
    input.maxLength = 40;
    input.enterKeyHint = 'done';
    input.placeholder = exam === 19 ? (task.answers[0].length === 2 ? 'Два номера' : 'Номер') : 'Ответ';
    input.setAttribute('aria-label','Ответ на задачу ' + task.sourceId);
    input.value = item.draft;
    input.oninput = () => {
      item.draft = input.value;
      input.removeAttribute('aria-invalid');
      status.textContent = '';
    };
    const check = button('check','Проверить',null,'gq-main');
    check.type = 'submit';
    const hint = button('hint','Подсказка',()=>{
      note.hidden = !note.hidden;
      hint.textContent = note.hidden ? 'Подсказка' : 'Скрыть';
      hint.setAttribute('aria-expanded',String(!note.hidden));
      item.helped = true;
    });
    hint.setAttribute('aria-expanded','false');
    const skip = button('skip','Отложить',()=>{
      if (state !== 'question') return;
      item.draft = input.value;
      advance();
    });
    skip.title = 'Вернуться к задаче в конце квеста';
    actions.append(hint,skip,input,check);
    actions.onsubmit = e => {
      e.preventDefault();
      if (state !== 'question' || disposed) return;
      const answer = input.value.trim();
      if (!answer || !checkAnswer(task, answer)) {
        if (answer) item.misses++;
        audio.play([4,0]);
        input.setAttribute('aria-invalid','true');
        status.textContent = answer ? 'Пока неверно. Попробуй ещё.' : 'Сначала введи ответ.';
        focus(input);
        input.select();
        return;
      }
      item.solved = true;
      audio.play([7,12,16]);
      cleared();
    };
    frame.append(exercise,note,status,actions);
    body.append(frame);
    focus(matchMedia('(pointer:coarse)').matches ? exercise : input);
  }

  // Carry the explorer across the path by finger, or use the ordinary
  // Continue button; no fine motor skill is required to progress.
  function cleared() {
    stage('cleared');
    const item = journey[index];
    const page = element('section','gq-cleared');
    const title = element('h2',null,item.helped ? 'Верно с подсказкой!' : 'Верно!');
    const explainer = element('div','gq-explain');
    rich(explainer,item.card.explain);
    explainer.tabIndex = 0;
    explainer.setAttribute('role','region');
    explainer.setAttribute('aria-label','Объяснение решения');
    const path = element('div','gq-path');
    const pawn = illustration('mascot');
    const goal = element('span','gq-flag');
    goal.innerHTML = glyph('flag');
    path.setAttribute('aria-hidden','true');
    path.append(pawn,goal);
    const caption = element('p','gq-guide','Перетащи героя к флажку или нажми кнопку.');
    const move = button('next',queue.length ? 'Дальше: '+world.stages[queue[0]] : 'К итогам',advance,'gq-main');
    let active;
    pawn.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0 || active) return;
      const travel = goal.getBoundingClientRect().left - pawn.getBoundingClientRect().left;
      if (travel <= 0) return;
      active = {id:e.pointerId,x:e.clientX,travel};
      pawn.setPointerCapture(e.pointerId);
      pawn.classList.add('gq-held');
    };
    pawn.onpointermove = e => {
      if (active?.id !== e.pointerId) return;
      const x = Math.max(0,Math.min(active.travel,e.clientX-active.x));
      pawn.style.transform = 'translateX('+x+'px)';
    };
    function release() {
      pawn.classList.remove('gq-held');
      pawn.style.removeProperty('transform');
      active = undefined;
    }
    pawn.onpointercancel = pawn.onlostpointercapture = release;
    pawn.onpointerup = e => {
      if (active?.id !== e.pointerId) return;
      const complete = e.clientX - active.x > .8 * active.travel;
      release();
      if (complete) advance();
    };
    page.append(title,explainer,path,caption,move);
    body.append(page);
    focus(move);
  }
  function finish() {
    stage('finished');
    const done = solved() === 3;
    if (done) audio.play([0,7,12,16,19]);
    const end = element('section','gq-result');
    const heading = element('div','gq-heading');
    const copy = element('div');
    copy.append(element('h2',null,done ? 'Маршрут пройден!' : 'Решено: '+solved()+' из 3'),
      element('p',null,done ? world.finish : 'Можно вернуться к отложенным задачам, не повторяя решённые.'));
    heading.append(illustration('mascot'),copy);
    const details = element('ol','gq-review');
    for (const item of journey) {
      const li = element('li');
      li.dataset.result = !item.solved ? 'skipped' : item.helped ? 'assisted' : 'solved';
      li.append(element('span',null,item.card.sourceId + ' · ' + item.card.prototypeLabel),
        element('b',null,!item.solved ? 'Отложено' : item.helped ? 'С подсказкой'
          : item.misses ? 'После повтора' : 'Самостоятельно'));
      details.append(li);
    }
    const actions = element('div','gq-result-actions');
    const retry = button('retry','Дорешать',()=>{
      queue = [0,1,2].filter(i => !journey[i].solved);
      advance();
    },'gq-main');
    const replay = button('replay','Новый квест',()=>{reset();advance();},done ? 'gq-main' : '');
    if (!done) actions.append(retry);
    if (done && postcard) actions.append(button('postcard','Фотокарточка',openPostcard));
    actions.append(replay,button('exit','К уроку',onClose));
    end.append(heading,details,actions);
    body.append(end);
    focus(done ? replay : retry);
  }
  function openPostcard() {
    stage('postcard');
    const page = element('figure','gq-photo');
    const photo = element('img');
    photo.alt = postcard.alt;
    photo.onerror = () => { photo.replaceWith(element('p',null,postcard.alt)); };
    photo.src = postcard.url;
    const caption = element('figcaption');
    const source = element('a',null,postcard.creator);
    const license = element('a',null,postcard.license);
    for (const link of [source,license]) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    source.href = postcard.source;
    license.href = postcard.licenseUrl;
    caption.append(element('p',null,postcard.connection),'Фото: ',source,' · ',license,' · уменьшено для веба');
    const back = button('back','К итогам',finish,'gq-main');
    page.append(photo,caption,back);
    body.append(page);
    focus(back);
  }
  intro();
  return {
    destroy() {
      if (disposed) return;
      disposed = true;
      audio.destroy();
      host.replaceChildren();
      host.classList.remove('gq');
      host.style.removeProperty('--gq-color');
      for (const key of ['questState','questSolved','questIndex']) delete host.dataset[key];
    }
  };
}
