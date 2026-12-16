import {audioGestures,isAudioGesture,ogeEffectsEnabled,setOgeEffects,watchOgeEffects} from './oge-audio-preferences.js';

// Retry a rejected artwork module along with the entry, without changing the
// normal URL or exposing an async quest factory to the guide.
const retryParam = new URL(import.meta.url).searchParams.get('retry');
const retry = Number(retryParam);
const artSrc = './oge-quest-art.js' +
  (Number.isSafeInteger(retry) && retry > 0 && String(retry) === retryParam ? '?retry=' + retry : '');
const { getQuestWorld } = await import(artSrc);

// All progress belongs to this play-through, never the active lesson.
const icon = {
  music: '<path d="M9 17V6l11-3v11M9 10l11-3"/><ellipse cx="6" cy="18" rx="3" ry="2.6"/><ellipse cx="17" cy="15" rx="3" ry="2.6"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12"/>',
  surprises: '<path d="M12 2c1 6 3.5 8.5 9.5 10-6 1.5-8.5 4-9.5 10-1-6-3.5-8.5-9.5-10C8.5 10.5 11 8 12 2Z"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  flag: '<path d="M5 21V4q4-3 8 0t7 0v10q-3 3-7 0t-8 0"/>',
};
const glyph = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icon[name] + '</svg>';
let nextQuestId = 0;

function threeHints(value) {
  return Array.isArray(value) && value.length === 3 &&
    [0,1,2].every(i => typeof value[i] === 'string' && value[i].trim()) ? value : null;
}

function threeExplanations(value) {
  if (typeof value !== 'string') return null;
  const lines = value.trim().split(/\r?\n(?=[ \t]*\d+[.)][ \t]+)/);
  return lines.length === 3 && lines.every((line,i) => new RegExp('^\\s*'+(i+1)+'[.)][ \\t]+\\S').test(line))
    ? lines : null;
}

function element(tag, style, text) {
  const node = document.createElement(tag);
  if (style) node.className = style;
  if (text != null) node.textContent = text;
  return node;
}

// Original pentatonic motifs. Web Audio is created only on the user's own
// gesture and never spans two games or keeps playing in a background tab.
function makeAudio(host, exam, music, sound, notice) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const tones = [0, 7, 12, 4, 9, 7, 2, 4, 0, 7, 9, 14, 12, 7, 4, 2];
  const offset = (exam - 15) * 3;
  let context, unlock, queued, timer, beat = 0, disposed = false, paused = false;
  const enabled = button => button.getAttribute('aria-pressed') === 'true';
  const playing = new Map();
  function note(owner, pitch, delay, duration, level) {
    if (!enabled(owner) || context?.state !== 'running' || document.hidden || paused || disposed) return;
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
    if (timer != null || !enabled(music) || context?.state !== 'running' || document.hidden || paused || disposed) return;
    const next = () => {
      if (!(beat % 4)) note(music, beat % 8 ? -5 : -12, 0, 1.95, .029);
      if (beat % 8 !== 7) note(music, tones[(beat + offset) % tones.length], 0, 1.16, .038);
      beat = (beat + 1) % tones.length;
    };
    next();
    timer = setInterval(next, 580);
  }
  // Pitch steps in this world's key, spacing, decay and peak gain.
  // Brief, quiet navigation cues leave room for the lesson and the music.
  const cues = {
    enable:  [[7,12],        .07, .19, .046],
    select:  [[16],            0, .09, .032],
    open:    [[7,12],        .05, .13, .036],
    back:    [[12,7],        .05, .13, .036],
    start:   [[0,7,14],      .08, .24, .053],
    next:    [[12,16],       .06, .16, .042],
    missing: [[4],             0, .15, .038],
    surprise:[[11],            0, .13, .038],
    retry:   [[4,0],         .09, .23, .052],
    correct: [[7,12,16],     .10, .31, .064],
    summary: [[0,7,4],       .09, .23, .050],
    finish:  [[0,7,12,16,19],.105,.31, .066]
  };
  function play(cue) {
    if (!enabled(sound) || document.hidden || paused || disposed) return;
    if (context?.state !== 'running') { if (unlock) queued = cue; return; }
    try {
      // Cancel pending notes from the previous action, never the music.
      mute(sound);
      const [chord, spacing, duration, level] = cues[cue];
      chord.forEach((pitch,i) => note(sound,pitch,i * spacing,duration,level));
    } catch { unavailable(); }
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
  music.setAttribute('aria-pressed','false');
  function effectsChanged(on) {
    sound.setAttribute('aria-pressed',String(!!Audio && !sound.disabled && on));
    if (!on) { mute(sound); queued = undefined; }
  }
  effectsChanged(ogeEffectsEnabled());
  const unwatch = watchOgeEffects(effectsChanged);
  function openAudio(event) {
    if (!Audio || sound.disabled || disposed || paused || !isAudioGesture(event) ||
        (!enabled(sound) && !enabled(music))) return;
    try {
      context ??= new Audio();
      if (context.state === 'running') { tune(); return; }
      if (!unlock) unlock = context.resume().then(()=>{
        const cue = queued;
        unlock = queued = undefined;
        tune();
        if (cue) play(cue);
      }).catch(()=>{ unlock = queued = undefined; });
    } catch { unavailable(); }
  }
  const events = new AbortController();
  for (const gesture of audioGestures) host.addEventListener(gesture,event=>{
    if (event.target.closest?.('[data-quest="sound"],[data-quest="music"]')) return;
    openAudio(event);
  },{capture:true,signal:events.signal});
  if (!Audio) unavailable();
  sound.onclick = event => {
    if (disposed || paused || sound.disabled) return;
    setOgeEffects(!ogeEffectsEnabled());
    if (enabled(sound)) { openAudio(event); play('enable'); }
  };
  music.onclick = event => {
    if (disposed || paused || music.disabled) return;
    if (enabled(music)) {
      music.setAttribute('aria-pressed','false');
      mute(music);
    } else {
      music.setAttribute('aria-pressed','true');
      openAudio(event);
    }
  };
  function visibility() {
    if (paused || document.hidden) { queued = undefined; mute(music); mute(sound); }
    else tune();
  }
  document.addEventListener('visibilitychange', visibility);
  return {
    play,
    setPaused(value) { paused = value; visibility(); },
    destroy() {
      disposed = true;
      queued = undefined;
      events.abort();
      unwatch();
      document.removeEventListener('visibilitychange', visibility);
      mute(music); mute(sound);
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    }
  };
}

export function createGeometryQuest({
  host, exam, questions, renderQuestion, checkAnswer, onClose, renderMath, postcard, shareRoute, loadLab,
  resolveQuestion, onSync, onCorrect, topicAvailable = false, linkedRoute = false, linkedRouteUnavailable = false, topicLabel = 'По теме листа'
}) {
  const world = getQuestWorld(exam);
  const id = 'gq-' + ++nextQuestId;
  const body = element('div','gq-body'), bar = element('div','gq-bar');
  const badge = element('div','gq-badge'), notice = element('span','gq-notice');
  notice.setAttribute('role','status');
  let journey, queue, index, state, closeZoom, closePane, disposed = false;
  let activeLab, activePane, applying = false, lastSync, syncEpoch = 0, pendingLab;
  const remoteActions = new WeakMap();
  const mathDraft = value => typeof value === 'string' && value.length <= 40 &&
    /^(?:[+−-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)|[−-]?\d+\/\d+)$/.test(value) ? value : '';
  let mode = linkedRoute ? 'linked' : 'mixed';
  const drafts = new Map();
  let pointerStep = false;
  body.onpointerdown = () => { pointerStep = true; };
  body.onkeydown = () => { pointerStep = false; };
  function reset(nextMode = mode, previousIds = null) {
    const saved = previousIds === null && drafts.get(nextMode);
    const cards = saved || (typeof questions === 'function' ? questions(nextMode,previousIds ?? []) : questions);
    if (!Array.isArray(cards) || new Set(cards.slice(0,3).map(t => t?.id)).size !== 3 ||
        cards.slice(0,3).some(t => !t?.id))
      throw new Error('Для квеста нужны три разные задачи из банка.');
    const route = cards.slice(0,3);
    if (previousIds !== null) drafts.clear();
    drafts.set(nextMode,route);
    host.dataset.questMode = mode = nextMode;
    journey = route.map(card => ({card, solved:false, helped:false, draft:'', sent:'', misses:0}));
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
    if (fn) {
      remoteActions.set(b,fn);
      b.onclick = e => { const result = fn(e); publish(); return result; };
    }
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
  let surprise, surpriseRetry = 0;
  let loadingSurprise = false;
  const surpriseError = 'Сюрпризы пока недоступны. Можно играть без них.';
  const surprises = tool('surprises','Сюрпризы',async ()=>{
    if (disposed || loadingSurprise || surprise) return;
    loadingSurprise = true;
    surprises.setAttribute('aria-busy','true');
    try {
      const entry = './oge-lesson-surprise.js?v=polish-1' + (surpriseRetry ? '&retry=' + surpriseRetry : '');
      const { createLessonSurprise } = await import(entry);
      if (disposed || host.closest('dialog:not([open])')) return;
      if (notice.textContent === surpriseError) notice.textContent = '';
      surprises.onclick = null;
      surprise = createLessonSurprise({host,trigger:surprises});
      surprise.open();
    } catch {
      surpriseRetry++;
      notice.textContent = surpriseError;
    } finally {
      loadingSurprise = false;
      surprises.removeAttribute('aria-busy');
    }
  });
  surprises.setAttribute('aria-haspopup','dialog');
  bar.append(badge, music, sound, surprises, close);
  const audio = makeAudio(host, exam, music, sound, notice);
  const focus = node => { if (!applying) node.focus({preventScroll:true}); };
  const play = cue => { if (!applying) audio.play(cue); };
  const control = key => host.querySelector('[data-quest="'+key+'"]');
  const remoteAction = node => remoteActions.get(node)?.();
  const solved = () => journey.filter(item => item.solved).length;
  const rich = (node,value) => {
    if (renderMath) renderMath(node,value);
    else node.textContent = value;
  };
  function stage(value) {
    surprise?.cancel();
    pendingLab = undefined;
    closeZoom?.(false);
    closePane?.(false);
    state = host.dataset.questState = value;
    host.dataset.questIndex = String(index);
    host.dataset.questSolved = String(solved());
    body.classList.toggle('gq-step', !applying && pointerStep);
    body.replaceChildren();
    body.scrollTop = 0;
    if (value === 'intro') return;
    badge.innerHTML = glyph('flag');
    badge.append(element('span',null, value === 'share' ? 'Квест №' + exam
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
  function modePicker(status, pending) {
    const group = element('div','gq-modes');
    group.setAttribute('role','radiogroup');
    group.setAttribute('aria-label','Тип маршрута');
    const modes = ['mixed','topic'];
    function select(next, keyboard) {
      if (disposed || state !== 'intro' || !group.isConnected || pending()) return;
      try {
        if (mode !== next) {
          reset(next);
          play('select');
        }
      } catch {
        status.textContent = 'Не удалось собрать маршрут. Можно начать квест с текущим набором задач.';
        return;
      }
      update();
      status.textContent = '';
      if (keyboard) focus(picks[modes.indexOf(next)]);
      publish();
    }
    const picks = modes.map((value,i) => {
      const pick = button('mode',i === 0 ? 'Смешанный' : topicLabel,()=>select(value,false));
      pick.dataset.mode = value;
      pick.setAttribute('role','radio');
      pick.onkeydown = e => {
        const to = {ArrowLeft:1-i,ArrowRight:1-i,ArrowUp:1-i,ArrowDown:1-i,Home:0,End:1}[e.key];
        if (typeof to !== 'number') return;
        e.preventDefault();
        select(modes[to],true);
      };
      return pick;
    });
    function update() {
      picks.forEach((b,i)=>{
        const active = modes[i] === mode;
        b.setAttribute('aria-checked',String(active));
        b.tabIndex = active ? 0 : -1;
      });
    }
    group.append(...picks);
    update();
    return {group,picks};
  }
  // Keep the quest mounted behind each child dialog, including its chosen route.
  function openPane(pane,trigger,{back,initial = back,container = host,mount}) {
    let unmount;
    function cleanup(restoreFocus) {
      if (closePane !== cleanup) return;
      closePane = undefined;
      activePane = undefined;
      closeZoom?.(false);
      if (pane.open) pane.close();
      pane.remove();
      unmount?.();
      if (restoreFocus && !disposed && trigger.isConnected) {
        play('back');
        focus(trigger);
      }
    }
    const dismiss = () => { cleanup(true); publish(); };
    if (back) back.onclick = dismiss;
    pane.addEventListener('cancel',e => { e.preventDefault(); dismiss(); });
    pane.addEventListener('close',dismiss);
    closePane = cleanup;
    container.append(pane);
    try {
      pane.showModal();
      activePane = pane;
      if (back) play('open');
      unmount = mount?.(dismiss);
      if (initial) focus(initial);
      return true;
    } catch { dismiss(); return false; }
  }
  function openLab(trigger,createLab) {
    const pane = element('dialog','oge-activity');
    pane.dataset.kind = 'lab';
    pane.setAttribute('aria-label','Геометрическая лаборатория');
    const labHost = element('div','oge-activity-host');
    pane.append(labHost);
    // Keep the guide's sizing and colors outside the quest's CSS container.
    return openPane(pane,trigger,{
      container: host.parentElement,
      mount(onClose) {
        const lab = createLab({host:labHost,exam,onClose,onSync:publish,onCorrect});
        activeLab = lab;
        // Keep any already-allowed local music out of the laboratory.
        audio.setPaused(true);
        return () => {
          lab.destroy();
          activeLab = undefined;
          if (!disposed && !host.closest('dialog:not([open])')) audio.setPaused(false);
        };
      }
    });
  }
  function previewRoute(trigger) {
    if (disposed || closePane || state !== 'intro' || !trigger.isConnected) return;
    const pane = element('dialog','gq-preview');
    const title = element('h2',null,'Маршрут квеста №'+exam);
    title.id = id + '-preview';
    pane.setAttribute('aria-labelledby',title.id);
    const list = element('ol');
    for (const {card} of journey) {
      const row = element('li');
      row.append(element('b',null,card.sourceId),element('span',null,card.prototypeLabel));
      list.append(row);
    }
    const back = button('preview-back','К квесту',null,'gq-main');
    pane.append(title,list,back);
    openPane(pane,trigger,{back});
  }
  function intro(returnFromShare = false) {
    stage('intro');
    if (returnFromShare) play('back');
    const preview = button('preview',null,()=>previewRoute(preview),'gq-tool');
    preview.setAttribute('aria-haspopup','dialog');
    preview.innerHTML = glyph('flag');
    preview.append('Маршрут №'+exam);
    badge.replaceChildren(preview);
    const story = element('section','gq-story');
    const copy = element('div','gq-copy');
    let openingLab = false, copying = false;
    const status = element('p','gq-share-status');
    status.setAttribute('role','status');
    const start = button('start','Начать квест',()=>{if (!openingLab) advance();},'gq-main');
    let introduction = element('p',null,world.intro);
    if (linkedRouteUnavailable && !linkedRoute) {
      introduction = element('p','gq-share-status','Маршрут по ссылке не найден. Попросите новую ссылку или начните новый маршрут.');
      introduction.id = id + '-route-unavailable';
      start.setAttribute('aria-describedby',introduction.id);
    }
    copy.append(element('p','gq-small','5–10 минут · ' + world.name),
      element('h2',null,world.title), introduction,
      element('p','gq-mission',world.mission));
    const picker = topicAvailable && mode !== 'linked' ? modePicker(status,()=>copying || openingLab) : null;
    if (picker || mode === 'linked') {
      story.dataset.routeChoice = picker ? 'true' : 'linked';
      const startRow = element('div','gq-start-row');
      startRow.append(picker?.group ?? element('p','gq-route-label','Маршрут по ссылке'), start);
      copy.append(startRow);
    } else copy.append(start);
    function pendingModes(pending) {
      preview.disabled = pending;
      if (lab) lab.disabled = copying;
      for (const pick of picker?.picks ?? []) pick.disabled = pending;
    }
    let share, lab;
    if (typeof shareRoute === 'function' || typeof loadLab === 'function') {
      const tools = element('div','gq-intro-actions');
      const stillHere = button => !disposed && state === 'intro' && host.contains(button) &&
        !host.closest('dialog:not([open])');
      if (typeof shareRoute === 'function') {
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
          play('select');
          copying = true;
          pendingModes(true);
          status.textContent = '';
          try {
            await navigator.clipboard.writeText(link);
            if (stillHere(share) && !openingLab) status.textContent = 'Ссылка скопирована.';
          } catch {
            if (stillHere(share) && !openingLab) showRoute(link);
          } finally {
            copying = false;
            pendingModes(openingLab);
          }
        });
        tools.append(share);
        copy.append(tools, element('p','gq-share-note','По ссылке те же три задачи, без ответов.'));
      } else {
        copy.append(tools);
      }
      if (typeof loadLab === 'function') {
        lab = button('lab','Лаборатория',async () => {
          if (copying || openingLab || closePane || !stillHere(lab)) return;
          play('select');
          openingLab = true;
          lab.setAttribute('aria-busy','true');
          const togglePending = pending => {
            for (const control of [start,share]) if (control) control.disabled = pending;
            pendingModes(pending || copying);
          };
          togglePending(true);
          const failure = 'Не удалось открыть лабораторию. Попробуй ещё раз.';
          const previousStatus = status.textContent === failure ? '' : status.textContent;
          status.textContent = 'Открываем лабораторию…';
          try {
            const createLab = await loadLab();
            if (!stillHere(lab) || closePane) return;
            status.textContent = openLab(lab,createLab) ? previousStatus : failure;
            publish();
          } catch {
            if (stillHere(lab)) status.textContent = failure;
          } finally {
            openingLab = false;
            lab.removeAttribute('aria-busy');
            togglePending(false);
          }
        });
        lab.setAttribute('aria-haspopup','dialog');
        tools.append(lab);
      }
    }
    copy.append(status);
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
  function claimRow(label, role) {
    const row = element('div','gq-claim-row');
    const caption = element('p',null,label);
    caption.setAttribute('aria-hidden','true');
    const choices = element('div','gq-claim-choices');
    choices.setAttribute('role',role);
    choices.setAttribute('aria-label',label);
    row.append(caption,choices);
    return {row,choices};
  }
  function targetedHints(item, hints) {
    const note = element('div','gq-claim-hint');
    const {row,choices} = claimRow('К какому утверждению?', 'group');
    const text = element('p','gq-claim-copy');
    text.setAttribute('role','status');
    text.setAttribute('aria-atomic','true');
    const pickers = hints.map((hint,i) => {
      const pick = button('claim-hint',String(i+1),() => {
        if (pick.getAttribute('aria-pressed') !== 'true') play('select');
        item.helped = true;
        pickers.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
        rich(text,hint);
        text.tabIndex = 0;
        text.scrollTop = 0;
      });
      pick.dataset.claim = String(i+1);
      pick.setAttribute('aria-label','Подсказка к утверждению ' + (i+1));
      pick.setAttribute('aria-pressed','false');
      return pick;
    });
    choices.append(...pickers);
    note.append(row,text);
    return note;
  }
  function explain(text) {
    const single = element('div','gq-explain');
    single.tabIndex = 0;
    rich(single,text);
    return single;
  }
  function claimReview(lines) {
    const review = element('div','gq-claim-review');
    const {row,choices} = claimRow('Разбор утверждений', 'tablist');
    const panes = lines.map((line,i) => {
      const pane = explain(line);
      pane.id = id + '-explain-' + (i+1);
      pane.setAttribute('role','tabpanel');
      pane.setAttribute('aria-labelledby',id + '-tab-' + (i+1));
      return pane;
    });
    function select(i, moveFocus) {
      if (moveFocus && panes[i].hidden) play('select');
      for (let j=0; j<tabs.length; j++) {
        tabs[j].setAttribute('aria-selected',String(j===i));
        tabs[j].tabIndex = j===i ? 0 : -1;
        panes[j].hidden = j!==i;
      }
      if (moveFocus) { focus(tabs[i]); publish(); }
    }
    const tabs = lines.map((_,i) => {
      const tab = button('claim-explain',String(i+1),()=>select(i,true));
      tab.id = id + '-tab-' + (i+1);
      tab.dataset.claim = String(i+1);
      tab.setAttribute('role','tab');
      tab.setAttribute('aria-label','Утверждение ' + (i+1));
      tab.setAttribute('aria-controls',panes[i].id);
      tab.onkeydown = e => {
        const to = {ArrowLeft:(i+2)%3,ArrowRight:(i+1)%3,Home:0,End:2}[e.key];
        if (typeof to !== 'number') return;
        e.preventDefault();
        select(to,true);
      };
      return tab;
    });
    choices.append(...tabs);
    review.append(row,...panes);
    select(0,false);
    return {review,first:tabs[0]};
  }
  function offerDiagramZoom(exercise,task) {
    const source = exercise.querySelector('.oge-fuel-source');
    const svg = exercise.querySelector('.ogr-question-diagram > svg');
    if (!source || !svg) return;
    const original = svg.parentNode;
    const caption = element('div','gq-question-caption');
    const title = 'Чертёж · ' + task.sourceId;
    const trigger = button('zoom','Чертёж крупно',() => {
      if (disposed || closeZoom || !trigger.isConnected ||
          (state !== 'question' && !exercise.closest('.gq-debrief[open]'))) return;
      const zoom = element('dialog','gq-zoom');
      const header = element('header','gq-zoom-bar');
      const view = element('div','gq-zoom-view');
      const heading = element('h2',null,title);
      heading.id = id + '-zoom-title';
      zoom.setAttribute('aria-labelledby',heading.id);
      const back = button('zoom-close','К задаче',()=>cleanup(true));
      header.append(heading,back);
      view.setAttribute('role','region');
      view.setAttribute('aria-label','Увеличенный чертёж');
      view.tabIndex = 0;
      const box = svg.viewBox.baseVal;
      if (box.height > box.width * 1.12) view.dataset.tall = 'true';
      zoom.append(header,view);
      let closed = false;
      function cleanup(restoreFocus) {
        if (closed) return;
        closed = true;
        closeZoom = undefined;
        if (zoom.open) zoom.close();
        original.append(svg);
        zoom.remove();
        if (restoreFocus && !disposed && trigger.isConnected) {
          play('back');
          focus(trigger);
        }
      }
      zoom.addEventListener('cancel',e => { e.preventDefault(); cleanup(true); publish(); });
      zoom.addEventListener('close',()=>{ cleanup(true); publish(); });
      closeZoom = cleanup;
      host.append(zoom);
      // Move the existing safe SVG, keeping its unique ids and fragment links.
      view.append(svg);
      try { zoom.showModal(); }
      catch { cleanup(true); return; }
      play('open');
      focus(back);
    },'gq-zoom-open');
    trigger.setAttribute('aria-haspopup','dialog');
    source.replaceWith(caption);
    caption.append(source,trigger);
  }
  function solution(task) {
    const lines = exam === 19 && threeExplanations(task.explain);
    if (lines) return claimReview(lines);
    const review = explain(task.explain);
    review.setAttribute('role','region');
    review.setAttribute('aria-label','Объяснение решения');
    return {review};
  }
  // Review only a solved card. Keep the results (and any pending retry)
  // mounted underneath, without replaying the win sound or advancing a step.
  function debrief(item,trigger) {
    if (disposed || closePane || state !== 'finished' || !item.solved || !trigger.isConnected) return;
    const task = item.card;
    const pane = element('dialog','gq-debrief');
    pane.dataset.index = String(journey.indexOf(item));
    const header = element('header');
    const prompt = element('h2',null,exam === 19
      ? 'Как доказать или опровергнуть утверждение?' : 'Какое свойство даёт первый шаг?');
    prompt.id = id + '-prompt';
    pane.setAttribute('aria-labelledby',prompt.id);
    header.append(illustration('mascot'),prompt);
    const content = element('div','gq-debrief-content');
    content.tabIndex = 0;
    content.setAttribute('role','region');
    content.setAttribute('aria-label','Разбор задачи ' + task.sourceId);
    const exercise = element('div','gq-exercise');
    renderQuestion(exercise,task);
    if (exam >= 15 && exam <= 18) offerDiagramZoom(exercise,task);
    const answer = element('div','gq-debrief-answer');
    answer.hidden = true;
    answer.id = id + '-answer';
    content.append(exercise,answer);
    const actions = element('div','gq-result-actions');
    const back = button('review-back','К итогам');
    const reveal = button('reveal','Сверить ход',()=>{
      const show = answer.hidden;
      play(show ? 'open' : 'back');
      if (show && !answer.firstChild) answer.append(solution(task).review);
      answer.hidden = !show;
      reveal.setAttribute('aria-expanded',String(show));
      reveal.textContent = show ? 'Скрыть разбор' : 'Сверить ход';
      content.scrollTop = show ? answer.offsetTop : 0;
      if (show) focus(answer.querySelector('[aria-selected="true"]') || answer.firstChild);
    },'gq-main');
    reveal.setAttribute('aria-controls',answer.id);
    reveal.setAttribute('aria-expanded','false');
    actions.append(back,reveal);
    pane.append(header,content,actions);
    openPane(pane,trigger,{back,initial:content});
  }
  function advance() {
    if (disposed) return;
    if (!queue.length) return finish();
    play(state === 'cleared' ? 'next' : state === 'question' ? 'select' : 'start');
    index = queue.shift();
    questionStage();
  }
  function questionStage() {
    stage('question');
    const item = journey[index], task = item.card;
    const frame = element('section','gq-frame');
    const exercise = element('div','gq-exercise');
    exercise.setAttribute('role','region');
    exercise.setAttribute('aria-label',world.stages[index] + '. Условие задачи');
    exercise.tabIndex = 0;
    renderQuestion(exercise,task);
    if (exam >= 15 && exam <= 18) offerDiagramZoom(exercise,task);
    const hints = exam === 19 && threeHints(task.claimHints);
    const note = hints ? targetedHints(item,hints) : element('div','gq-hint');
    note.hidden = true;
    note.id = id + '-hint';
    if (!hints) {
      note.setAttribute('role','status');
      const helper = element('p');
      rich(helper,task.hint);
      note.append(illustration('mascot'),helper);
    }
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
      delete status.dataset.result;
    };
    const check = button('check','Проверить',null,'gq-main');
    check.type = 'submit';
    const hint = button('hint','Подсказка',()=>{
      note.hidden = !note.hidden;
      play(note.hidden ? 'back' : 'open');
      hint.textContent = note.hidden ? 'Подсказка' : 'Скрыть';
      hint.setAttribute('aria-expanded',String(!note.hidden));
      if (!note.hidden) {
        if (hints) focus(note.querySelector('[aria-pressed="true"]') ?? note.querySelector('button'));
        else item.helped = true;
      }
    });
    hint.setAttribute('aria-expanded','false');
    hint.setAttribute('aria-controls',note.id);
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
      item.sent = mathDraft(answer);
      if (!answer || !checkAnswer(task, answer)) {
        if (answer) item.misses = Math.min(99,item.misses+1);
        play(surprise?.wrong(answer) ? 'surprise' : answer ? 'retry' : 'missing');
        input.setAttribute('aria-invalid','true');
        setFeedback(answer ? 'wrong' : 'missing');
        focus(input);
        input.select();
        publish();
        return;
      }
      item.solved = true;
      play('correct');
      cleared();
      publish();
      onCorrect?.();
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
    const {review:explainer,first} = solution(item.card);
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
      if (complete) { advance(); publish(); }
    };
    page.append(title,explainer,path,caption,move);
    body.append(page);
    focus(first || move);
  }
  function finish() {
    const done = solved() === 3;
    play(state === 'postcard' ? 'back' : done ? 'finish' : 'summary');
    stage('finished');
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
      const label = element('span',null,item.card.sourceId + ' · ' + item.card.prototypeLabel);
      const status = element('b',null,!item.solved ? 'Отложено' : item.helped ? 'С подсказкой'
        : item.misses ? 'После повтора' : 'Самостоятельно');
      if (item.solved) {
        const open = button('review',null,()=>debrief(item,open));
        open.setAttribute('aria-haspopup','dialog');
        open.dataset.index = String(journey.indexOf(item));
        open.append(label,status,element('span','gq-review-link','Разбор'));
        li.append(open);
      } else li.append(label,status);
      details.append(li);
    }
    const actions = element('div','gq-result-actions');
    const retry = button('retry','Дорешать',()=>{
      queue = [0,1,2].filter(i => !journey[i].solved);
      advance();
    },'gq-main');
    const replay = button('replay','Новый квест',()=>{
      const previous = journey.map(item=>item.card.id);
      try { reset(mode === 'linked' ? 'mixed' : mode,previous); }
      catch (error) {
        if (mode !== 'topic') throw error;
        reset('mixed',previous);
      }
      advance();
    },done ? 'gq-main' : '');
    if (!done) actions.append(retry);
    if (done && postcard) actions.append(button('postcard','Фотокарточка',openPostcard));
    actions.append(replay,button('exit','К уроку',onClose));
    end.append(heading,details,actions);
    body.append(end);
    focus(done ? replay : retry);
  }
  function openPostcard() {
    play('open');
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
  function setFeedback(result) {
    const status = body.querySelector('.gq-status'), input = control('answer');
    if (!status || !input || (status.dataset.result ?? '') === result) return;
    if (result) {
      status.dataset.result = result;
      status.textContent = result === 'wrong' ? 'Пока неверно. Попробуй ещё.' : 'Сначала введи ответ.';
      input.setAttribute('aria-invalid','true');
    } else {
      delete status.dataset.result;
      status.textContent = '';
      input.removeAttribute('aria-invalid');
    }
  }
  function getSync() {
    const pane = activeLab ? 'lab' : activePane?.classList.contains('gq-preview') ? 'preview'
      : activePane?.classList.contains('gq-debrief') ? 'review' : 'none';
    const claim = (kind,attr) => Number(host.querySelector('[data-quest="'+kind+'"]['+attr+'="true"]')?.dataset.claim ?? 0);
    return {v:1,mode,stage:state === 'share' ? 'intro' : state,index,queue:[...queue],
      items:journey.map(({card,solved,helped,sent,misses})=>({id:card.id,solved,helped,sent,misses})),
      feedback:body.querySelector('.gq-status')?.dataset.result ?? '',
      hint:control('hint')?.getAttribute('aria-expanded') === 'true',
      hintClaim:claim('claim-hint','aria-pressed'),explainClaim:claim('claim-explain','aria-selected'),
      pane,review:pane === 'review' ? Number(activePane.dataset.index) : -1,
      reveal:control('reveal')?.getAttribute('aria-expanded') === 'true',zoom:!!closeZoom,
      ...(pane === 'lab' && activeLab.getSync ? {lab:activeLab.getSync()} : {})};
  }
  function publish() {
    if (!onSync || disposed || applying) return;
    const snapshot = getSync(), key = JSON.stringify(snapshot);
    if (key !== lastSync) {
      // A local decision overtakes an outstanding remote lab import.
      pendingLab = undefined;
      lastSync = key;
      onSync(snapshot);
    }
  }
  function applySync(raw) {
    const bounded = (value,min,max) => Number.isInteger(value) && value >= min && value <= max;
    const bool = value => typeof value === 'boolean';
    if (disposed || raw?.v !== 1 || !['mixed','topic','linked'].includes(raw.mode) ||
        !['intro','question','cleared','finished','postcard'].includes(raw.stage) ||
        !bounded(raw.index,0,2) || !Array.isArray(raw.items) || raw.items.length !== 3 ||
        !['','missing','wrong'].includes(raw.feedback ?? '') || !bool(raw.hint) ||
        !bounded(raw.hintClaim,0,3) || !bounded(raw.explainClaim,0,3) ||
        !['none','preview','review','lab'].includes(raw.pane) || !bool(raw.reveal) || !bool(raw.zoom)) return false;
    const incoming = raw.queue ?? [];
    if (!Array.isArray(incoming) || incoming.length > 3 || new Set(incoming).size !== incoming.length ||
        ![...incoming].every(n=>bounded(n,0,2))) return false;
    const cards = new Map(journey.map(item=>[item.card.id,item.card]));
    const pieces = [];
    for (const piece of raw.items) {
      if (!piece || typeof piece.id !== 'string' || !/^[\w.\-]{1,64}$/.test(piece.id) ||
          pieces.some(item=>item.card.id === piece.id) || !bool(piece.solved) ||
          !bool(piece.helped) || !bounded(piece.misses,0,99)) return false;
      const card = cards.get(piece.id) ?? resolveQuestion?.(piece.id);
      if (!card || card.id !== piece.id) return false;
      const sent = piece.sent ?? '';
      if (mathDraft(sent) !== sent || (piece.solved && (!sent || !checkAnswer(card,sent)))) return false;
      pieces.push({card,solved:piece.solved,helped:piece.helped,misses:piece.misses,sent});
    }
    const {index:nextIndex,stage:nextStage,pane,review} = raw;
    if (incoming.some(n=>pieces[n].solved) || (nextStage !== 'intro' && incoming.includes(nextIndex)) ||
        (nextStage === 'question' && pieces[nextIndex].solved) || (nextStage === 'cleared' && !pieces[nextIndex].solved) ||
        (nextStage === 'intro' && (incoming.join(',') !== '0,1,2' || nextIndex !== 0)) ||
        (['finished','postcard'].includes(nextStage) && incoming.length) ||
        (nextStage === 'postcard' && (!postcard || pieces.some(item=>!item.solved))) ||
        (pane === 'review' ? nextStage !== 'finished' || !bounded(review,0,2) || !pieces[review].solved : review !== -1) ||
        (['preview','lab'].includes(pane) && nextStage !== 'intro') ||
        (pane === 'lab' && (typeof loadLab !== 'function' || !raw.lab || typeof raw.lab !== 'object')) ||
        (raw.reveal && pane !== 'review') || (raw.zoom && (exam === 19 || (nextStage !== 'question' && pane !== 'review'))) ||
        (nextStage !== 'question' && (raw.hint || raw.hintClaim || raw.feedback))) return false;
    if (pane === 'lab') {
      const lab = raw.lab;
      if (!bounded(lab.sample,0,20) || !Array.isArray(lab.values) || lab.values.length < 1 ||
          lab.values.length > 2 || ![...lab.values].every(n=>Number.isFinite(n) && Math.abs(n)<=360) ||
          !['explore','wrong','solved'].includes(lab.stage) || !bool(lab.blank) ||
          (lab.answer != null && (typeof lab.answer !== 'string' || !/^[0-9.,]{0,18}$/.test(lab.answer)))) return false;
    }
    applying = true;
    const epoch = ++syncEpoch;
    // Do not steal focus or wipe a student's unsent response when just the
    // other participant's hint, points, or submitted answer is being mirrored.
    const focused = document.activeElement;
    try {
      const sameRoute = journey.every((item,i)=>item.card.id === pieces[i].card.id);
      const oldSent = sameRoute ? journey[nextIndex].sent : undefined;
      const currentStage = state === 'share' ? 'intro' : state;
      const changed = !sameRoute || mode !== raw.mode || currentStage !== nextStage || index !== nextIndex ||
        ((nextStage === 'finished' || nextStage === 'cleared') && journey.some((item,i)=>
          ['solved','helped','misses'].some(key=>item[key]!==pieces[i][key])));
      if (sameRoute) pieces.forEach((piece,i)=>{
        const local = journey[i];
        if (local.sent !== piece.sent) local.draft = piece.sent;
        Object.assign(local,piece);
      });
      else journey = pieces.map(piece=>({...piece,draft:piece.sent}));
      drafts.set(raw.mode,journey.map(item=>item.card));
      host.dataset.questMode = mode = raw.mode;
      queue = [...incoming];
      index = nextIndex;
      if (changed) {
        ({intro,question:questionStage,cleared,finished:finish,postcard:openPostcard})[nextStage]();
      } else {
        host.dataset.questSolved = String(solved());
        const answer = control('answer');
        if (answer && oldSent !== journey[index].sent && answer.value !== journey[index].draft) {
          answer.value = journey[index].draft;
        }
      }
      const viewed = getSync();
      if (viewed.pane !== pane || (pane === 'review' && viewed.review !== review)) closePane?.(false);
      if (!raw.zoom) closeZoom?.(false);
      if (pane === 'preview' && !activePane) remoteAction(control('preview'));
      if (pane === 'review' && !activePane) remoteAction(host.querySelector('[data-quest="review"][data-index="'+review+'"]'));
      if (pane === 'lab') {
        if (activeLab) activeLab.applySync?.(raw.lab);
        else {
          const pending = pendingLab = {data:raw.lab,epoch};
          Promise.resolve().then(loadLab).then(createLab=>{
            if (disposed || pendingLab !== pending || syncEpoch !== epoch || closePane) return;
            applying = true;
            try {
              const trigger = control('lab');
              if (trigger && openLab(trigger,createLab)) activeLab?.applySync?.(pending.data);
              lastSync = JSON.stringify(getSync());
            } finally { applying = false; }
          }).catch(()=>{});
        }
      } else pendingLab = undefined;
      if (nextStage === 'question') {
        setFeedback(raw.feedback ?? '');
        const hint = control('hint');
        if ((hint.getAttribute('aria-expanded') === 'true') !== raw.hint) remoteAction(hint);
        if (raw.hintClaim && viewed.hintClaim !== raw.hintClaim)
          remoteAction(host.querySelector('[data-quest="claim-hint"][data-claim="'+raw.hintClaim+'"]'));
        else if (!raw.hintClaim && viewed.hintClaim) {
          host.querySelector('[data-quest="claim-hint"][aria-pressed="true"]')?.setAttribute('aria-pressed','false');
          host.querySelector('.gq-claim-copy')?.replaceChildren();
        }
      }
      const reveal = control('reveal');
      if (reveal && (reveal.getAttribute('aria-expanded') === 'true') !== raw.reveal) remoteAction(reveal);
      if (raw.explainClaim && getSync().explainClaim !== raw.explainClaim)
        remoteAction(host.querySelector('[data-quest="claim-explain"][data-claim="'+raw.explainClaim+'"]'));
      if (raw.zoom && !closeZoom) remoteAction(control('zoom'));
      lastSync = JSON.stringify(getSync());
    } finally { applying = false; }
    // Dialogs necessarily focus their own controls. Ordinary draft/hint
    // updates keep an existing active control; stage changes never force it.
    if (focused?.isConnected && !activePane && !closeZoom && host.contains(focused) && document.activeElement !== focused)
      focused.focus({preventScroll:true});
    return true;
  }
  intro();
  lastSync = JSON.stringify(getSync());
  return {
    getSync, applySync,
    destroy() {
      if (disposed) return;
      disposed = true;
      closeZoom?.(false);
      closePane?.(false);
      surprise?.destroy();
      audio.destroy();
      host.replaceChildren();
      host.classList.remove('gq');
      host.style.removeProperty('--gq-color');
      for (const key of ['questState','questSolved','questIndex','questMode']) delete host.dataset[key];
    }
  };
}
