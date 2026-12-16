import {audioGestures,isAudioGesture,ogeEffectsEnabled,setOgeEffects,watchOgeEffects} from './oge-audio-preferences.js';

// Local practice only: the guide supplies the bank, markup and answer checker.
// Coordinates in metres, y up. Fixed substeps keep slopes and fuel gates identical
// on a 60 Hz laptop and a high-refresh touch screen.
const gates = [0, 280, 600, 960, 1280];
const zoneLength = 10, warningRange = 55;
const zones = [
  [96, 'ford'], [205, 'mud'], [372, 'mud'], [505, 'ford'],
  [704, 'ford'], [855, 'mud'], [1068, 'mud'], [1200, 'ford'],
].map(([x, kind]) => ({
  x, kind, hint: kind === 'ford' ? 'Брод · до 40 км/ч' : 'Грязь · от 50 км/ч',
}));
const speed = car => Math.round(Math.abs(car.vx) * 3.6);
const onPace = (car, zone) => zone.kind === 'ford' ? speed(car) <= 40 : speed(car) >= 50;
const step = 1 / 120;
const axle = 1.12, radius = .43;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const lerp = (a, b, t) => a + (b - a) * t;
// Each approach ends with a level run-in. The same two controls suffice
// throughout: coast into a ford, accelerate across mud, balance in the air.
const hills = [
  [14, 8, 1.95], [30, 9, -1.6], [45, 10, 2.2],
  [123, 10, -1.7], [138, 9, 2.8], [152, 8, -1.6], [168, 9, 1.4],
  [232, 10, 2.6], [245, 8, -1.8], [260, 8, 1.6],
  [295, 8, -1.6], [309, 9, 3.1], [325, 10, -1.8], [340, 9, 1.8],
  [397, 11, 2.5], [414, 10, -2.6], [432, 12, 3.2], [454, 12, -1.9],
  [530, 9, 2.3], [543, 8, -2.1], [558, 10, 2.8], [573, 10, -1.4], [586, 7, .8],
  [617, 10, 2.7], [632, 9, -1.1], [648, 11, 2.1],
  [732, 11, -1.7], [748, 10, 2.6], [765, 10, -1.4], [784, 12, 3.3], [802, 12, -2.1], [823, 9, 1.1],
  [881, 9, 1.4], [897, 10, -1.2], [913, 9, 2.7], [927, 8, -1.9], [942, 9, 1.8],
  [976, 9, 2.2], [989, 8, -1.6], [1004, 10, 3.2], [1021, 10, -1.8], [1036, 9, 2.2],
  [1096, 12, -2.2], [1117, 12, 3.3], [1137, 11, -1.9], [1153, 10, 2.5],
  [1225, 9, 2.7], [1238, 8, -1.4], [1255, 10, 3.1],
];
// Both tyres and the road renderer sample this hundreds of times per frame.
// Bin the hills once instead of scanning the entire course at every point.
const sections = new Map();
for (const hill of hills) {
  const [x, r] = hill;
  for (let i = Math.floor((x-r)/16); i <= Math.floor((x+r)/16); i++) {
    if (!sections.has(i)) sections.set(i, []);
    sections.get(i).push(hill);
  }
}
function road(x) {
  const hillsHere = sections.get(Math.floor(x/16));
  if (!hillsHere) return 0;
  let y = 0;
  for (const [center, width, height] of hillsHere) {
    if (Math.abs(x - center) < width) y += height * .5 * (1 + Math.cos(Math.PI * (x - center) / width));
  }
  return y;
}

function parked(x = 0) {
  return {x, y: road(x), vx: 0, vy: 0, angle: 0, spin: 0, air: 0, compression: 0, fuel: 1, dragUntil: 0};
}

function advance(car, gas, brake, start, target, dt) {
  const grip = !car.air;
  const hill = (road(car.x + axle) - road(car.x - axle)) / (2 * axle);
  const decel = brake && car.vx > 0;
  const motor = brake ? (decel ? -18 : -6) : gas ? 9.2 : 0;
  const force = grip ? motor - 9 * hill - .024 * car.vx * Math.abs(car.vx) : -.04 * car.vx;
  // A rough crossing costs time, never an answer or a restart. Drag fades
  // automatically at the far bank; holding the gas always gets you out.
  const drag = car.x >= car.dragUntil - zoneLength && car.x < car.dragUntil ? 1.9 * car.vx : 0;
  car.vx = clamp(car.vx + (force - drag) * dt, -6.5, 20.5);
  if (grip && (!motor || decel)) {
    const friction = (decel ? 3 : 1.8) * dt;
    car.vx = Math.sign(car.vx) * Math.max(0, Math.abs(car.vx) - friction);
  }
  const prev = car.x;
  car.x = Math.max(start, car.x + car.vx * dt);
  if (car.x === start && car.vx < 0) car.vx = 0;

  // Road contact follows both axles. Over a crest the upward velocity is
  // retained and the vehicle flies until the suspension touches down again.
  const rear = road(car.x - axle), front = road(car.x + axle);
  const ground = (rear + front) / 2;
  const surface = Math.atan2(front - rear, 2 * axle);
  car.vy -= 17 * dt;
  const airBefore = car.air;
  const airborne = car.y + car.vy * dt > ground + .0002;
  if (airborne) {
    car.y += car.vy * dt;
    car.air += dt;
    car.spin += ((Number(gas) - Number(brake)) * 2.1 - car.angle * 4 - 1.9 * car.spin) * dt;
  } else {
    if (car.air > .08) car.compression = Math.min(.25, Math.abs(car.vy) * .023);
    car.vy = car.air ? car.vx * Math.tan(surface) : (ground - car.y) / dt;
    car.y = ground;
    car.air = 0;
    const target = surface + clamp(motor / 160, -.085, .045);
    car.spin += ((target - car.angle) * 144 - 19 * car.spin) * dt;
  }
  car.angle = clamp(car.angle + car.spin * dt, -.86, .86);
  car.compression *= Math.exp(-10 * dt);
  // No cost while the pupil is thinking. Reverse travel can exhaust a tank;
  // the green route is always possible on one fill per segment.
  car.fuel = Math.max(0, car.fuel - Math.abs(car.x - prev) / (target - start + 12));
  // An optional handling challenge, never a substitute for solving a problem.
  return !airborne && airBefore > .26 && Math.abs(car.angle - surface) < .33;
}

const glyph = {
  sound: '<path d="M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12"/>',
  surprise: '<path d="M12 3.5v4m0 9v4m-8.5-8.5h4m9 0h4M6 6l2.8 2.8m6.4 6.4 2.8 2.8M6 18l2.8-2.8m6.4-6.4L18 6"/><circle cx="12" cy="12" r="2.1"/>',
  music: '<path d="M9 17V6l11-3v11M9 10l11-3"/><ellipse cx="6" cy="18" rx="3" ry="2.6"/><ellipse cx="17" cy="15" rx="3" ry="2.6"/>',
  fuel: '<path d="M3 21h12m-10 0V4a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v17M5 10h9m0 2h2q2 0 2 2v3a1.5 1.5 0 0 0 3 0V8l-4-4m1 1v3h3"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="4"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  left: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  right: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  flag: '<path d="M5 21V4m1 1 6-2 7 3v9l-7-3-7 2"/>',
};
const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + glyph[name] + '</svg>';
const layout = `
  <canvas aria-hidden="true"></canvas>
  <div class="ogr-top">
    <div class="ogr-fuel">${icon('fuel')}<meter min="0" max="100" value="100" aria-label="Топливо"></meter><b>100%</b></div>
    <div class="ogr-route"><span></span><i></i><i></i><i></i>${icon('flag')}</div>
    <button type="button" data-race="sound" aria-label="Звуковые эффекты" title="Звуковые эффекты" aria-pressed="false">${icon('sound')}</button>
    <button type="button" data-race="music" aria-label="Музыка в движении" title="Музыка в движении" aria-pressed="false">${icon('music')}</button>
    <button type="button" data-race="surprise" aria-label="Настройки сюрприза" title="Настройки сюрприза" aria-haspopup="dialog" hidden>${icon('surprise')}</button>
    <button type="button" data-race="pause" aria-label="Пауза" title="Пауза (P)">${icon('pause')}</button>
    <button type="button" data-race="close" aria-label="Выйти из заезда" title="Выйти из заезда">${icon('close')}</button>
  </div>
  <div class="ogr-intro">
    <h2>Георалли</h2>
    <p>Держи газ. Тормози перед бродом, грязь бери с разгона. На трёх заправках реши по задаче.</p>
  </div>
  <div class="ogr-nav" aria-hidden="true"></div>
  <span class="sr-only ogr-announce" role="status"></span>
  <div class="ogr-drive">
    <button type="button" data-race="brake" aria-label="Тормоз и задний ход, стрелка влево">${icon('left')}Тормоз</button>
    <div class="ogr-dash"><b>0</b> км/ч<small>0 / ${gates.at(-1)} м</small></div>
    <button type="button" data-race="gas" aria-label="Газ, стрелка вправо">Газ${icon('right')}</button>
  </div>
  <section class="ogr-shade" hidden>
    <div class="ogr-summary">
      <h2></h2><p></p>
      <button type="button" data-race="resume">Продолжить</button>
      <button type="button" data-race="restart">Новый заезд</button>
    </div>
  </section>
  <section class="ogr-stop" hidden>
    <div class="ogr-ticket">
      <h2>${icon('fuel')}<span></span></h2>
      <div class="ogr-exercise" tabindex="0" role="region" aria-label="Условие задачи"></div>
      <form novalidate autocomplete="off">
        <p role="status"></p>
        <input data-race="answer" type="text" inputmode="decimal" enterkeyhint="done" aria-label="Ответ на задачу" placeholder="Ответ" maxlength="60">
        <button data-race="check" type="submit">Проверить</button>
      </form>
    </div>
  </section>
  <dialog class="ogr-exit" aria-labelledby="ogrExitTitle" aria-describedby="ogrExitMessage">
    <h2 id="ogrExitTitle">Выйти из заезда?</h2>
    <p id="ogrExitMessage">Маршрут, пройденные заправки и черновик ответа не сохранятся.</p>
    <div>
      <button type="button" data-race="stay">Вернуться</button>
      <button type="button" data-race="leave">Выйти</button>
    </div>
  </dialog>`;

// A quiet, original driving motif. The existing frame clock supplies the beat:
// no interval keeps playing over a pupil's answer or in a background tab.
function raceAudio(host, sound, music, exam, listen, focusRace) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const root = 220 * 2 ** (([0, -3, 2, -2, 4][exam - 15] ?? 0) / 12);
  const riff = [0, 7, 9, null, 4, 7, 2, null, 0, 4, 7, 12, 9, null, 4, 2];
  const voices = new Map(), buttons = [sound, music];
  const enabled = b => b.getAttribute('aria-pressed') === 'true';
  let context, unlock, queued, engine, nextBeat = 0, beat = 0, disposed = false;
  function hush(owner) {
    if (!owner || owner === sound) { engine = null; queued = undefined; }
    for (const [voice, button] of voices) {
      if (owner && owner !== button) continue;
      voice.stop();
      voices.delete(voice);
    }
  }
  function unavailable() {
    if (disposed || sound.disabled) return;
    hush();
    const restore = buttons.includes(document.activeElement);
    for (const button of buttons) {
      button.setAttribute('aria-pressed', 'false');
      button.title = button.getAttribute('aria-label') + ': звук недоступен';
      button.setAttribute('aria-label', button.title);
      button.disabled = true;
    }
    if (restore) focusRace();
  }
  function note(owner, pitch, delay, duration, level) {
    if (disposed || !enabled(owner) || context?.state !== 'running' || document.hidden) return;
    try {
      const voice = context.createOscillator(), gain = context.createGain();
      const start = context.currentTime + delay;
      voice.type = owner === music ? 'triangle' : 'sine';
      voice.frequency.value = root * 2 ** (pitch / 12);
      gain.gain.setValueAtTime(.0001, start);
      gain.gain.exponentialRampToValueAtTime(level, start + .014);
      gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
      voice.connect(gain).connect(context.destination);
      voice.onended = () => { voices.delete(voice); voice.disconnect(); gain.disconnect(); };
      voice.start(start);
      voices.set(voice, owner);
      voice.stop(start + duration + .01);
    } catch { unavailable(); }
  }
  // One quiet motor, pitch tied to speed. Unlike a looped recording this
  // follows both pedals and stops with the same voice pool as the cues.
  function rev(speed, gas, brake) {
    if (!enabled(sound) || context?.state !== 'running' || document.hidden) return;
    if (!gas && speed < .4) {
      if (engine) {
        engine.voice.stop();
        engine = null;
      }
      return;
    }
    try {
      if (!engine) {
        const voice = context.createOscillator(), gain = context.createGain();
        voice.type = 'triangle';
        voice.frequency.value = 58;
        gain.gain.value = 0;
        voice.connect(gain).connect(context.destination);
        voice.onended = () => { voices.delete(voice); voice.disconnect(); gain.disconnect(); };
        voice.start();
        voices.set(voice, sound);
        engine = {voice, gain};
      }
      const now = context.currentTime;
      engine.voice.frequency.setTargetAtTime(58 + speed * 4 + (gas && !brake ? 12 : 0), now, .08);
      engine.gain.gain.setTargetAtTime(gas && !brake ? .022 : .009, now, .055);
    } catch { unavailable(); }
  }
  function effectsChanged(on) {
    sound.setAttribute('aria-pressed',String(!!Audio && !sound.disabled && on));
    if (!on) hush(sound);
  }
  effectsChanged(ogeEffectsEnabled());
  const unwatch = watchOgeEffects(effectsChanged);
  if (!Audio) unavailable();
  function openAudio(event) {
    if (!Audio || sound.disabled || disposed || !isAudioGesture(event) ||
        (!enabled(sound) && !enabled(music))) return;
    try {
      context ??= new Audio();
      if (context.state !== 'running' && !unlock) unlock = context.resume().then(()=>{
        unlock = undefined;
        const play = queued;
        queued = undefined;
        play?.();
      }).catch(()=>{unlock = queued = undefined;});
    } catch { unavailable(); }
  }
  function queueCue(play) {
    if (context?.state === 'running') play();
    else if (unlock && enabled(sound)) queued = play;
  }
  for (const gesture of audioGestures) listen(host, gesture, event=>{
    if (event.target.closest?.('[data-race="sound"],[data-race="music"]')) return;
    openAudio(event);
  },true);
  listen(sound,'click',event=>{
    if (disposed || sound.disabled) return;
    setOgeEffects(!ogeEffectsEnabled());
    if (enabled(sound)) {
      openAudio(event);
      queueCue(()=>note(sound,12,0,.15,.043));
    }
  });
  listen(music,'click',event=>{
    if (disposed || music.disabled) return;
    music.setAttribute('aria-pressed',String(!enabled(music)));
    if (enabled(music)) openAudio(event);
    else hush(music);
  });
  return {
    hush,
    cue(pitches) {
      queueCue(()=>pitches.forEach((pitch, i) => note(sound, pitch, i * .095, .28, .05)));
    },
    surprise() { queueCue(()=>note(sound, 17, 0, .165, .018)); },
    drive(speed, gas, brake) {
      rev(Math.abs(speed), gas, brake);
      if (!enabled(music) || context?.state !== 'running' || document.hidden ||
          Math.abs(speed) < 1 || context.currentTime < nextBeat) return;
      const pitch = riff[beat];
      if (pitch !== null) note(music, pitch, 0, .33, .023);
      beat = (beat + 1) % riff.length;
      nextBeat = context.currentTime + .36;
    },
    reset() {
      hush();
      // A retry or a new track must not reset either local audio choice.
      nextBeat = beat = 0;
    },
    destroy() {
      disposed = true;
      unwatch();
      hush();
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    }
  };
}

const syncModes = new Set(['ready','driving','paused','question','empty','finished']);
const syncFeedback = new Set(['prompt','empty','format','wrong']);
const syncMessages = new Set(['','refueled','retry','landing','clean','ford','mud']);
const carLimits = {x:[0,gates.at(-1)], y:[-16,16], vx:[-6.5,20.5], vy:[-64,64],
  angle:[-.86,.86], spin:[-24,24], air:[0,6], compression:[0,.25], fuel:[0,1], dragUntil:[0,gates.at(-1)]};
const within = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;

function validSync(value) {
  if (!value || value.v !== 1 || !syncModes.has(value.mode) ||
      !['ready','driving'].includes(value.beforePause) || !syncFeedback.has(value.feedback) ||
      !syncMessages.has(value.message) || !['','clean','slow'].includes(value.result) ||
      !Array.isArray(value.route) || value.route.length !== 3 || new Set(value.route).size !== 3 ||
      value.route.some(id => typeof id !== 'string' || !/^[\w.-]{1,80}$/.test(id)) ||
      !Number.isInteger(value.station) || !within(value.station,0,3) ||
      !value.car || !Object.entries(carLimits).every(([key,[lo,hi]]) => within(value.car[key],lo,hi))) return false;
  const {station,car} = value;
  if (!within(car.x,gates[station],gates[station+1]) ||
      (value.mode === 'question' && (station === 3 || car.x !== gates[station+1] || car.fuel !== 0)) ||
      (value.mode === 'finished' && (station !== 3 || car.x !== gates[4])) ||
      (value.mode === 'ready' && (station !== 0 || car.x !== 0))) return false;
  if (!within(value.clock,0,86400) || !within(value.sectorTime,0,value.clock) ||
      !within(value.until,0,value.clock+3) || !within(value.resultUntil,0,value.clock+3)) return false;
  return [['crossed',8],['savedCrossed',value.crossed],['clean',value.crossed],
    ['savedClean',Math.min(value.savedCrossed,value.clean)],
    ['landings',100000],['previousLandings',value.landings],['attempts',100000]].every(
      ([key,max]) => Number.isInteger(value[key]) && within(value[key],0,max));
}

/** The host optionally relays bounded, credential-free game state. */
export function createFuelRace({host, getQuestion, renderQuestion, checkAnswer, isAnswerFormatValid, onClose, onRestart, onSync, onCorrect, getRoute, applyRoute, exam}) {
  host.classList.add('ogr');
  host.innerHTML = layout;
  const $ = sel => host.querySelector(sel);
  const action = key => $('[data-race="' + key + '"]');
  const stop = $('.ogr-stop'), shade = $('.ogr-shade'), input = action('answer');
  const exercise = $('.ogr-exercise'), status = $('.ogr-ticket p');
  const activity = host.closest('dialog'), exit = $('.ogr-exit');
  const route = $('.ogr-route'), hops = [...route.querySelectorAll('i')];
  const canvas = $('canvas'), ctx = canvas.getContext('2d', {alpha: false});
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const events = new AbortController();
  const listen = (target, name, handler, capture = false) => target.addEventListener(name, handler, {signal: events.signal,capture});
  const focus = el => el.focus({preventScroll: true});
  const pedals = ['gas', 'brake'];
  const held = {gas: new Set(), brake: new Set()};
  let mode, beforePause, car, station, question, clock, sectorTime, attempts, lastTime, frame, carry, disposed = false;
  let message = '', feedback = 'prompt', until = 0, softLandings = 0, previousLandings = 0;
  let ownsDrive = !onSync, claim = false, syncStamp = -Infinity, syncMotion = '', visibleCar, followFrame;
  const messages = () => ({
    '':'', refueled:'Верно! Бак полон. Нажми газ', retry:'Удерживай газ',
    landing:'Мягкая посадка! × ' + softLandings, clean:'Чисто! Без штрафа: ' + clean + ' из ' + crossed,
    ford:'Глубоко! Держи газ', mud:'Буксуем! Держи газ',
  });
  let crossed, clean, savedCrossed, savedClean, warned, resultUntil;
  let W, H, density;
  const audio = raceAudio(host, action('sound'), action('music'), exam, listen, focusRace);
  const surpriseButton = action('surprise');
  let surprise, surpriseLoading = false, surpriseOpenToken = 0, surpriseRetry = 0;
  // A cached older stylesheet doesn't have space for a fifth control.
  // Leave the feature hidden until the companion stylesheet is available.
  surpriseButton.hidden = !getComputedStyle(host).getPropertyValue('--race-surprise');
  host.classList.toggle('ogr-surprises', !surpriseButton.hidden);
  function cancelSurprise() {
    surpriseOpenToken++;
    surprise?.cancel();
  }
  listen(surpriseButton, 'click', async () => {
    // When loaded, the helper handles the actual opening. Pausing here always
    // releases the pedals and gives the user a stable view to return to.
    if (mode === 'driving' && ownsDrive) {
      pause(true);
      focus(surpriseButton);
    }
    if (surprise || surpriseLoading || disposed || exit.open) return;
    focus(surpriseButton);
    surpriseLoading = true;
    const token = ++surpriseOpenToken;
    const moduleUrl = './oge-lesson-surprise.js?v=polish-1' + (surpriseRetry ? '&retry=' + surpriseRetry : '');
    surpriseButton.setAttribute('aria-busy', 'true');
    try {
      const {createLessonSurprise} = await import(moduleUrl);
      if (disposed || token !== surpriseOpenToken || exit.open ||
          document.activeElement !== surpriseButton) return;
      surprise = createLessonSurprise({host, trigger:surpriseButton});
      surprise.open();
    } catch {
      surpriseRetry++;
      if (!disposed && token === surpriseOpenToken) {
        $('.ogr-announce').textContent = 'Настройки сюрприза недоступны. Попробуй ещё раз.';
      }
    } finally {
      surpriseLoading = false;
      if (!disposed) surpriseButton.removeAttribute('aria-busy');
    }
  });
  if (exam === 19) input.inputMode = 'numeric';
  hops.forEach((hop, i) => { hop.style.left = (100 * gates[i+1] / gates.at(-1)) + '%'; });

  function release() {
    for (const key of pedals) {
      held[key].clear();
      delete action(key).dataset.held;
    }
  }

  function focusRace() {
    // Do not open the virtual keyboard over a diagram before it can be read.
    if (mode === 'question') return focus(matchMedia('(pointer: coarse)').matches ? exercise : input);
    if (mode === 'finished') return focus(action('restart'));
    if (mode === 'paused' || mode === 'empty') return focus(action('resume'));
    focus(action('gas'));
  }

  function startClock() {
    cancelAnimationFrame(frame);
    lastTime = null;
    carry = 0;
    frame = requestAnimationFrame(tick);
  }

  function cancelFollow() {
    cancelAnimationFrame(followFrame);
    visibleCar = undefined;
  }

  function takeControl() {
    if (ownsDrive) return;
    cancelFollow();
    ownsDrive = claim = true;
    if (mode === 'driving') startClock();
  }

  function getSync() {
    const ids = getRoute?.();
    if (!Array.isArray(ids) || ids.length !== 3) return null;
    return {
      v:1, mode, station, route:ids.slice(), car:{...car}, beforePause:beforePause || 'ready',
      clock, sectorTime, attempts, landings:softLandings, previousLandings, crossed, clean,
      savedCrossed, savedClean, until, resultUntil, message, feedback, result:host.dataset.raceResult || '',
    };
  }

  function sendSync(force = false, restart = false) {
    if (!onSync || !ownsDrive || disposed || exit.open) return;
    const now = performance.now();
    const motion = [car.x.toFixed(2),car.y.toFixed(2),car.vx.toFixed(2),crossed].join('/');
    if (!force && (now - syncStamp < 250 || motion === syncMotion)) return;
    const state = getSync();
    if (!state) return;
    syncStamp = now;
    syncMotion = motion;
    const takeover = claim;
    claim = false;
    onSync(state, {takeover, restart});
  }

  function display(next, local = true) {
    cancelSurprise();
    audio.hush();
    release();
    cancelAnimationFrame(frame);
    cancelFollow();
    const active = document.activeElement;
    mode = host.dataset.raceState = next;
    host.dataset.raceStation = String(station);
    const covered = ['paused', 'empty', 'finished'].includes(mode);
    shade.hidden = !covered;
    stop.hidden = mode !== 'question';
    $('.ogr-intro').hidden = mode !== 'ready';
    action('pause').hidden = mode !== 'driving' && mode !== 'ready';
    $('.ogr-drive').inert = covered || !stop.hidden;
    action('resume').hidden = !['empty', 'paused'].includes(mode);
    action('resume').textContent = mode === 'empty' ? 'Повторить участок' : 'Продолжить';
    if (covered) {
      $('.ogr-summary h2').textContent = {finished: 'Финиш!', paused: 'Пауза', empty: 'Бак пуст'}[mode];
      $('.ogr-summary p').textContent = mode === 'finished'
        ? 'Три заправки пройдены. Без штрафа: ' + clean + ' из ' + zones.length + '. Время в пути: ' + clock.toFixed(1).replace('.', ',') + ' с. Мягких посадок: ' + softLandings + '. ' +
          (attempts === 3 ? 'Все ответы с первой попытки!' : 'Попыток: ' + attempts + '.')
        : mode === 'empty' ? 'Вернись к последней заправке. Решённые задачи останутся.'
          : '← Тормоз и задний ход. → Газ. Въезжай в брод на скорости до 40 км/ч, в грязь от 50 км/ч. Без штрафа: ' + clean + ' из ' + crossed + '.';
    }
    if (!exit.open && !host.querySelector('.oge-surprise-settings[open]') &&
        (local || (stop.hidden && stop.contains(active)) || (shade.hidden && shade.contains(active)) ||
          ($('.ogr-drive').inert && $('.ogr-drive').contains(active)) || (action('pause').hidden && active === action('pause'))))
      focusRace();
    $('.ogr-announce').textContent = mode === 'driving'
      ? ([messages()[message], station < 3 ? 'Следующая заправка: ' + (station + 1) + ' из 3.' : 'Едем к финишу!'].join(' '))
      : mode === 'question' ? $('.ogr-ticket h2 span').textContent
      : covered ? $('.ogr-summary').querySelector('h2').textContent + '. ' + $('.ogr-summary p').textContent
      : $('.ogr-intro p').textContent;
    if (mode === 'driving' && ownsDrive && !exit.open) startClock();
    paint();
  }

  function start() {
    if (disposed) return;
    audio.reset();
    const restart = !!mode;
    if (restart) {
      takeControl();
      onRestart?.();
    }
    car = parked();
    beforePause = 'ready';
    station = clock = sectorTime = attempts = until = softLandings = previousLandings = 0;
    message = '';
    crossed = clean = savedCrossed = savedClean = resultUntil = 0;
    warned = null;
    feedback = 'prompt';
    display('ready');
    if (restart) sendSync(true, true);
  }

  function pause(silent = false) {
    if (disposed || exit.open || !['driving','ready'].includes(mode)) return;
    takeControl();
    beforePause = mode;
    display('paused');
    sendSync(true);
    if (silent !== true) audio.cue([0]);
  }

  function resume() {
    if (disposed || !['paused','empty'].includes(mode)) return;
    takeControl();
    if (mode === 'paused') {
      display(beforePause);
      sendSync(true);
      audio.cue([7]);
      return;
    }
    if (mode === 'empty') {
      car = parked(gates[station]);
      clock = sectorTime;
      softLandings = previousLandings;
      crossed = savedCrossed;
      clean = savedClean;
      warned = null;
      resultUntil = 0;
      message = 'retry';
      until = clock + 1.75;
    }
    display('driving');
    sendSync(true);
    audio.cue([4, 7]);
  }

  function showFeedback(next) {
    feedback = next;
    status.textContent = {
      prompt:'Верный ответ заполнит бак.',
      empty:'Сначала введи ответ.',
      format:exam === 19 ? 'Цифры 1–3 подряд, без запятых и повторов.' : 'Введи число или дробь через «/».',
      wrong:'Пока неверно. Проверь решение и попробуй ещё.',
    }[feedback];
  }

  function showQuestion() {
    question = getQuestion(station);
    exercise.replaceChildren();
    renderQuestion(exercise, question);
    exercise.scrollTop = 0;
    input.value = '';
    input.removeAttribute('aria-invalid');
    $('.ogr-ticket h2 span').textContent = 'Заправка ' + (station + 1) + ' из 3';
  }

  function arrive() {
    const remaining = car.fuel;
    car = parked(gates[station + 1]);
    if (station === 3) {
      car.fuel = remaining;
      display('finished');
      sendSync(true);
      return audio.cue([7, 9, 12, 16, 19]);
    }
    car.fuel = 0;
    showQuestion();
    showFeedback('prompt');
    display('question');
    sendSync(true);
    audio.cue([12, 7]);
  }

  listen($('.ogr-ticket form'), 'submit', e => {
    e.preventDefault();
    if (mode !== 'question' || exit.open) return;
    const raw = input.value.trim();
    if (raw) takeControl();
    if (raw) attempts++;
    if (!raw || !checkAnswer(question, raw)) {
      const wrongFormat = raw && isAnswerFormatValid?.(raw) === false;
      showFeedback(!raw ? 'empty' : wrongFormat ? 'format' : 'wrong');
      if (raw && !wrongFormat && surprise?.wrong(raw)) audio.surprise();
      else audio.cue([2, -3]);
      input.setAttribute('aria-invalid', 'true');
      focus(input);
      input.select();
      if (raw) sendSync(true);
      return;
    }
    station++;
    car.fuel = 1;
    sectorTime = clock;
    previousLandings = softLandings;
    savedCrossed = crossed;
    savedClean = clean;
    message = 'refueled';
    feedback = 'prompt';
    until = clock + 2.4;
    display('driving');
    sendSync(true);
    audio.cue([4, 7, 12]);
    onCorrect?.();
  });
  listen(input, 'input', () => input.removeAttribute('aria-invalid'));

  function press(key, source) {
    if (exit.open || !['ready','driving'].includes(mode)) return;
    const transfer = !ownsDrive || mode === 'ready';
    takeControl();
    if (mode === 'ready') display('driving');
    if (!held[key].size) audio.cue([key === 'gas' ? 0 : -5]);
    held[key].add(source);
    action(key).dataset.held = '';
    if (transfer) sendSync(true);
  }
  function lift(key, source) {
    held[key].delete(source);
    if (!held[key].size) delete action(key).dataset.held;
  }

  for (const key of pedals) {
    const button = action(key);
    listen(button, 'pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      press(key, e.pointerId);
    });
    for (const type of ['pointerup','pointercancel','lostpointercapture']) {
      listen(button, type, e => lift(key, e.pointerId));
    }
    // On touchscreens a pedal can be held through a checkpoint. Suppress the
    // delayed compatibility click: it would hit the new form under the finger.
    button.addEventListener('touchstart', e => e.preventDefault(), {passive:false, signal:events.signal});
    listen(button, 'contextmenu', e => e.preventDefault());
    // Assistive tech that exposes buttons but no keyup or pointerup.
    listen(button, 'click', e => {
      if (e.detail !== 0 || !['ready','driving'].includes(mode)) return;
      const source = Symbol();
      press(key, source);
      setTimeout(() => { if (!disposed) lift(key, source); }, 450);
    });
  }
  const keys = {ArrowRight: 'gas', KeyD: 'gas', ArrowLeft: 'brake', KeyA: 'brake'};
  listen(host, 'keydown', e => {
    if (e.key === 'Escape' && e.repeat) e.preventDefault();
    if (exit.open || e.target.closest?.('.oge-surprise-settings') ||
        e.altKey || e.ctrlKey || e.metaKey || mode === 'question') return;
    if (e.code === 'KeyP') {
      e.preventDefault();
      if (!e.repeat) mode === 'paused' ? resume() : pause();
      return;
    }
    const key = keys[e.code] || (e.code === 'Space' ? e.target.dataset.race : '');
    if (pedals.includes(key)) {
      e.preventDefault();
      if (!e.repeat) press(key, e.code);
    }
  });
  listen(window, 'keyup', e => {
    for (const key of pedals) lift(key, e.code);
  });
  listen(action('pause'), 'click', pause);
  listen(action('resume'), 'click', resume);
  listen(action('restart'), 'click', start);
  // Freeze the current screen in place, including the answer, error and
  // scroll position. This is not a restart or a new pause screen.
  function requestExit() {
    if (disposed || exit.open) return;
    cancelSurprise();
    audio.hush();
    if (mode === 'ready' || mode === 'finished') return onClose();
    release();
    cancelAnimationFrame(frame);
    exit.showModal();
    audio.cue([2]);
    focus(action('stay'));
  }
  function stay() {
    if (!exit.open || disposed) return;
    exit.close();
    audio.cue([7]);
    if (mode === 'driving' && ownsDrive) startClock();
  }
  if (activity) listen(activity, 'cancel', e => {
    if (e.target !== activity) return;
    e.preventDefault();
    requestExit();
  });
  listen(action('close'), 'click', requestExit);
  listen(exit, 'cancel', e => { e.preventDefault(); stay(); });
  listen(action('stay'), 'click', stay);
  listen(action('leave'), 'click', () => { exit.close(); onClose(); });
  function background() {
    cancelSurprise();
    audio.hush();
    if (mode === 'driving' && ownsDrive) pause(true);
  }
  listen(window, 'blur', background);
  listen(document, 'visibilitychange', () => { if (document.hidden) background(); });

  // Grade only the first entry at the speed shown on the dash. Reversing
  // cannot farm points, and retrying an empty tank resets just this sector.
  function crossing() {
    const zone = zones[crossed];
    if (!zone || zone.x - car.x > warningRange) return;
    if (zone !== warned) {
      warned = zone;
      $('.ogr-announce').textContent = 'Через ' + warningRange + ' метров: ' + zone.hint;
      audio.cue(zone.kind === 'ford' ? [12, 4] : [4, 12]);
    }
    if (car.x < zone.x) return;
    crossed++;
    const success = onPace(car, zone);
    if (success) {
      clean++;
      message = 'clean';
      audio.cue([7, 12, 16]);
    } else {
      car.dragUntil = zone.x + zoneLength;
      car.vx *= .26;
      car.compression = .16;
      message = zone.kind;
      audio.cue([0, -5, -12]);
    }
    host.dataset.raceResult = success ? 'clean' : 'slow';
    $('.ogr-announce').textContent = messages()[message];
    resultUntil = until = clock + 2.4;
  }

  function tick(now) {
    if (!ownsDrive || mode !== 'driving' || exit.open || disposed) return;
    carry += lastTime == null ? 0 : clamp((now - lastTime) / 1000, 0, .16);
    lastTime = now;
    while (carry >= step) {
      carry -= step;
      clock += step;
      if (advance(car, held.gas.size > 0, held.brake.size > 0, gates[station], gates[station + 1], step)) {
        softLandings++;
        message = 'landing';
        until = clock + 1.2;
      }
      crossing();
      if (car.x >= car.dragUntil) car.dragUntil = 0;
      if (car.x >= gates[station + 1]) return arrive();
      if (!car.fuel) {
        display('empty');
        sendSync(true);
        return;
      }
    }
    audio.drive(car.vx, held.gas.size > 0, held.brake.size > 0);
    paint();
    sendSync();
    frame = requestAnimationFrame(tick);
  }

  function paint() {
    if (!W || !H) return;
    const metres = Math.floor(car.x);
    if (host.dataset.raceDistance !== String(metres)) host.dataset.raceDistance = String(metres);
    const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
    const fuel = Math.ceil(100 * car.fuel);
    if ($('meter').value !== fuel) $('meter').value = fuel;
    write($('.ogr-fuel b'), fuel + '%');
    write($('.ogr-dash b'), String(speed(car)));
    write($('.ogr-dash small'), metres + ' / ' + gates.at(-1) + ' м');
    $('.ogr-route span').style.transform = 'scaleX(' + car.x / gates.at(-1) + ')';
    hops.forEach((hop, i) => hop.classList.toggle('filled', station > i));
    const remaining = Math.ceil(gates[station + 1] - car.x);
    const zone = zones[crossed], ahead = zone && zone.x - car.x <= warningRange;
    if (host.dataset.raceCrossed !== String(crossed)) host.dataset.raceCrossed = String(crossed);
    if (host.dataset.raceClean !== String(clean)) host.dataset.raceClean = String(clean);
    if (clock >= resultUntil && host.dataset.raceResult) delete host.dataset.raceResult;
    if (ahead) {
      if (host.dataset.raceObstacle !== zone.kind) host.dataset.raceObstacle = zone.kind;
      $('.ogr-nav').classList.toggle('on-pace', onPace(car, zone));
    } else if (host.dataset.raceObstacle) {
      delete host.dataset.raceObstacle;
      $('.ogr-nav').classList.remove('on-pace');
    }
    write($('.ogr-nav'), mode !== 'driving' ? '' : ahead ? zone.hint + ' · ' + Math.ceil(zone.x - car.x) + ' м' :
      car.air > .28 ? 'Выровняй машину педалями' : clock < until ? messages()[message] :
      (station < 3 ? 'Заправка ' + (station + 1) : 'Финиш') + ' • ' + remaining + ' м');
    drawScene(visibleCar || car);
  }

  function drawScene(view) {
    if (!W || !H) return;
    ctx.setTransform(density, 0, 0, density, 0, 0);
    landscape(ctx, W, H, view, station, exam, reduced.matches);
  }

  function applySync(state, {own = false} = {}) {
    // An in-flight local action can commit after an earlier peer snapshot
    // displaced its optimistic UI. Apply that authoritative acknowledgement
    // only when needed; otherwise don't rewind newer local animation/input.
    if (!onSync || (own && ownsDrive) || disposed || !validSync(state)) return false;
    const currentRoute = getRoute?.() || [];
    const newRoute = currentRoute.length !== 3 || state.route.some((id,i) => currentRoute[i] !== id);
    if (newRoute && !applyRoute?.(state.route.slice())) return false;
    const previous = mode, oldStation = station, oldCar = visibleCar || car;
    const animate = !own && !newRoute && previous === 'driving' && state.mode === 'driving' &&
      oldStation === state.station && !reduced.matches && !exit.open && !document.hidden &&
      within(Math.abs(oldCar.x-state.car.x),0.02,16);
    if (ownsDrive) {
      ownsDrive = claim = false;
      release();
      audio.hush();
      cancelAnimationFrame(frame);
    }
    cancelFollow();
    ownsDrive = own;
    station = state.station;
    beforePause = state.beforePause;
    car = Object.fromEntries(Object.keys(carLimits).map(key => [key,state.car[key]]));
    ({clock, sectorTime, attempts, previousLandings, crossed, clean, savedCrossed, savedClean,
      until, resultUntil, message} = state);
    softLandings = state.landings;
    warned = null;
    if (state.result) host.dataset.raceResult = state.result;
    else delete host.dataset.raceResult;
    const newQuestion = state.mode === 'question' && (newRoute || oldStation !== station || previous !== 'question');
    if (newQuestion) showQuestion();
    if (newQuestion || (state.mode === 'question' && state.feedback !== feedback)) showFeedback(state.feedback);
    if (previous !== state.mode || newRoute || oldStation !== station) display(state.mode, false);
    else if (!animate) {
      paint();
      if (own && mode === 'driving' && !exit.open) startClock();
    }
    if (animate) {
      // Interpolate only the drawing between received positions. A spectator
      // never extrapolates, spends fuel, changes stations or plays audio.
      visibleCar = oldCar;
      paint();
      const from = performance.now();
      const glide = now => {
        if (ownsDrive || disposed) return;
        const t = reduced.matches ? 1 : clamp((now-from)/160,0,1);
        visibleCar = t < 1 ? {...car, x:lerp(oldCar.x,car.x,t),y:lerp(oldCar.y,car.y,t),
          angle:lerp(oldCar.angle,car.angle,t)} : undefined;
        drawScene(visibleCar || car);
        if (t < 1) followFrame = requestAnimationFrame(glide);
      };
      followFrame = requestAnimationFrame(glide);
    }
    return true;
  }

  function resize() {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    density = Math.min(2, window.devicePixelRatio || 1, 2300 / Math.max(W, H));
    canvas.width = Math.round(W * density);
    canvas.height = Math.round(H * density);
    if (car) paint();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  start();
  return {
    pause, resume, restart: start, getSync, applySync,
    destroy() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      cancelFollow();
      events.abort();
      surprise?.destroy();
      audio.destroy();
      observer.disconnect();
      if (exit.open) exit.close();
      host.replaceChildren();
      host.classList.remove('ogr', 'ogr-surprises');
      for (const field of ['raceState', 'raceStation', 'raceDistance', 'raceObstacle', 'raceResult', 'raceCrossed', 'raceClean']) delete host.dataset[field];
    },
  };
}

// Paint a small expedition postcard in layers. The sky is locked to the
// viewport, the mountain ridges move at different rates and the road is drawn
// in the exact world coordinates used by the suspension.
const ink = '#112f3c';
const snow = '#fffae5';
const palettes = {
  15: ['#78d8d5', '#ffe8af', '#75bdaf', '#469887', '#22685e', '#f7a438'],
  16: ['#78c7ec', '#ffe3bd', '#83b8cd', '#527fa4', '#335a7a', '#f59a54'],
  17: ['#68c4dd', '#ffedcb', '#7cbabc', '#377f8b', '#265266', '#e86d44'],
  18: ['#f4af9e', '#ffe7b0', '#cd8b91', '#976a87', '#59456c', '#ffc444'],
  19: ['#8ad6c9', '#fff1c4', '#90bba3', '#53947e', '#245e56', '#f59250'],
};
function polygon(g, color, points, outline = '', weight = 1) {
  g.beginPath();
  g.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i+1]);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  if (outline) {
    g.strokeStyle = outline;
    g.lineWidth = weight;
    g.stroke();
  }
}
function dot(g, x, y, r, color) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}
function box(g, x, y, w, h, color) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}
// Original cut-paper silhouettes, drawn well behind the road and its signals.
// Each ridge path is reusable; a landmark is fixed like the sun, even while driving.
const ridges = [
  ['M-.68 1L-.48 .55-.23 .36 0 0 .24 .37 .42 .52 .68 1Z', 'M0 0L.24 .37 .42 .52 .68 1H.43L.12 .46Z', 'M-.23 .36 0 0 .24 .37 .32 .43 .14 .35 .11 .43 .02 .21-.06 .32-.1 .26-.17 .41Z'],
  ['M-.74 1Q-.44 .55-.27 .49Q-.06 .05 .07 .12L.24 .42Q.48 .53 .74 1Z'],
  ['M-.73 1Q-.59 .58-.4 .63Q-.37 .32-.2 .35Q-.13 .03 .03 .08Q.2 .04 .25 .38Q.47 .28 .52 .65Q.69 .67 .73 1Z'],
  ['M-.72 1-.56 .5-.36 .54-.21 .17-.02 .21 .1 .01 .32 .29 .4 .31 .72 1Z', 'M.1 .01 .32 .29 .4 .31 .72 1H.47L.3 .61 .25 .41 .13 .31Z'],
  ['M-.72 1-.61 .72-.45 .76-.33 .46-.21 .49-.09 .19 .09 .23 .21 .56 .36 .48 .47 .72 .72 1Z'],
].map(parts => parts.map(d => new Path2D(d)));
const scenery = [
  // №15: the dome on the ledge, across the valley from the waterfall.
  [['far','M-69 1-51-11-44-31-28-26-26-16-5-13 12 1V25H-69Z'],
   ['light','M-43-30-31-28-33-2-29 5-44 5-40-7Z'],
   ['mid','M-17 15-3 5 5-3 15-7H43L54 0 64 4 73 15V26H-17Z'],
   ['mid','M14-7V-14Q14-29 29-29Q43-29 43-14V-7ZM27-23 45-36 49-30 30-16Z'],
   ['wash','M17-15Q26-21 41-17V-14H17ZM26-29Q32-25 34-18L29-17Q28-24 23-28Z']],
  // №16: a striped lighthouse, low islands and a sail in the lagoon.
  [['far','M-79 13Q-58 5-41 10T-5 13Q14 2 32 6Q43 1 61 11L71 16H-79Z'],
   ['mid','M19 11 26 1H49L58 5 71 16H15ZM33 2 36-32H46L49 2ZM34-35 41-44 49-35ZM35-33H47V-26H35Z'],
   ['light','M36-33H46V-28H36ZM35-21H47L48-14H35ZM34-8H48V-3H34Z'],
   ['mid','M-48 5V-12L-60 5ZM-44-9V5H-37ZM-61 8H-36L-40 12H-56Z'],
   ['wash','M-75 18H-45V19H-75ZM-38 15H-23V16H-38ZM6 20H51V21H6ZM56 18H69V19H56Z']],
  // №17: a postal balloon and a paper glider above rounded cloudbanks.
  [['mid','M-30-35C-43-53-27-67-17-62C-4-65 9-51-4-35L-12-27H-22ZM-21-19H-13L-14-14H-20Z'],
   ['light','M-22-58C-27-50-24-36-17-29C-9-40-10-51-15-59ZM-22-27H-20L-18-19H-20ZM-15-27H-13L-14-19H-16Z'],
   ['mid','M31-40 66-49 47-28 45-37Z'],
   ['wash','M45-37 66-49 41-37Z']],
  // №18: a beveled mine entrance, with a quartz cluster on its ledge.
  [['mid','M-67 3-56-18-47-21-36-29-24-24-10-25-3-7 12 6V19H-67ZM14 13 32-1 48 4 61-4 72 8 82 12V20H14Z'],
   ['near','M-52 8-47-13-37-22-23-20-15-12-12 8ZM21 7 15-14 24-26 35-20 38-1 37-31 50-43 60-27 56-3 65-19 73-25 80-13 70 8Z'],
   ['wash','M16-15 24-24 26-10ZM38-31 49-42 47-23ZM66-18 73-23 72-13Z'],
   ['light','M-38-14H-28V-3H-38ZM-35-20H-31V-15H-35Z']],
  // №19: three arched archive windows and a book cut into the pediment.
  [['mid','M-6 10V-13H1V-27H17V-34L38-46 60-34V-27H70V-12H81V10Z'],
   ['near','M3 9V-10Q10-20 17-10V9ZM23 9V-15Q38-34 53-15V9ZM61 9V-10Q67-20 74-10V9Z'],
   ['wash','M30-35Q35-36 38-32Q42-36 47-35V-29Q43-30 38-26Q35-30 30-29ZM22 1H54V3H22ZM36-23H39V8H36Z'],
   ['far','M-66 16Q-57 2-48 8Q-45-2-37 7L-29 4-20 13 7 12V20H-66Z']],
].map(scene => scene.map(([tone, d]) => [tone, new Path2D(d)]));
function skyline(g, w, h, x, hues, exam) {
  const [sky, light, far, mid, near] = hues;
  const theme = palettes[exam] ? exam - 15 : 0;
  const air = g.createLinearGradient(0, 0, 0, h * .6);
  air.addColorStop(0, sky);
  air.addColorStop(1, light);
  box(g, 0, 0, w, h, air);
  const u = Math.min(h, w * 1.15);
  const sunX = w * .815, sunY = h * .317;
  if (theme !== 3) {
    dot(g, sunX, sunY, u * .126, '#fff5cb55');
    dot(g, sunX, sunY, u * .101, '#fff3cd88');
    dot(g, sunX, sunY, u * .083, '#fff9d8');
  }
  if (theme !== 3) for (let i = 0; i < 6; i++) {
    const cx = (((i * .23 + .035 - x * .00053) % 1.38 + 1.38) % 1.38 - .09) * w;
    const cy = h * [.187,.328,.108,.397,.227,.28][i];
    const s = u * [.031,.018,.023,.021,.014,.025][i];
    g.save();
    g.translate(cx, cy);
    g.scale(s,s);
    g.globalAlpha = .8;
    polygon(g, snow, [-3.6,.1,-1.7,-.14,-1.25,-.5,-.7,-.54,-.27,-1.1,.69,-1.1,1.3,-.48,
      1.75,-.38,2.1,-.13,3.8,.1,.7,.25,-2.5,.18]);
    box(g, -1.5,.41, 2.6,.09, snow);
    g.restore();
  }
  const [ridge, facet, cap] = ridges[theme];
  const amplitude = theme === 1 ? .57 : 1;
  for (let level = 0; level < 3; level++) {
    const span = u * [.54,.42,.28][level];
    const drift = x * u * [.0028,.006,.012][level];
    const low = h * [.57,.63,.695][level];
    const fill = [far, mid, near][level];
    box(g, 0, low - 1, w, h - low + 1, fill);
    for (let i = Math.floor(drift / span) - 1; i < (w + drift) / span + 1; i++) {
      const px = (i + .23 + .05 * level) * span - drift;
      const height = h * amplitude * [.23,.173,.1][level] * (1 + Math.sin(i * 2.95 + level * 9) * .32);
      g.save();
      g.translate(px, low - height);
      g.scale(span, height);
      g.fillStyle = fill;
      g.fill(ridge);
      if (facet) {
        g.fillStyle = '#143b501d';
        g.fill(facet);
      }
      if (cap && !level) {
        g.fillStyle = '#fff9e6d9';
        g.fill(cap);
      }
      g.restore();
    }
    if (level === 0) wayside(g, w, h, x, hues);
    if (level === 1) {
      const tones = {far, mid, near, light:'#fff3d4', wash:'#fff7db55'};
      g.save();
      g.translate(w * .67, h * .524);
      const scale = Math.min(u * .0042, w * .0035);
      g.scale(scale, scale);
      for (const [tone, path] of scenery[theme]) {
        g.fillStyle = tones[tone];
        g.fill(path);
      }
      g.restore();
    }
  }
}

// A longer, slower parallax layer. Landmarks pass behind the nearer ridge,
// so the guide's own skyline and the road signs always read in front.
function wayside(g, w, h, x, hues) {
  const [, light, far, mid] = hues;
  const drift = x / 215;
  const s = Math.min(w * .0038, h * .0038);
  for (let i = Math.floor(drift) - 1; i <= Math.floor(drift) + 1; i++) {
    const px = (i + .21 - drift) * w;
    if (px < -100*s || px > w+100*s) continue;
    g.save();
    g.translate(px, h * .566);
    g.scale(s,s);
    if (i % 3 === 0) {
      // Wind farm.
      for (const [dx,dy,k] of [[-36, -34, .68], [31, -42, .78], [-5, -57, 1]]) {
        polygon(g,mid,[dx-2,2,dx-.65,dy,dx+.65,dy,dx+2,2]);
        g.save();
        g.translate(dx,dy);
        g.rotate(x*.047 + dx);
        for (let j=0; j<3; j++) {
          g.rotate(2*Math.PI/3);
          polygon(g,snow,[0,0,-1.7,-8*k,0,-23*k,1,-7*k],mid,.35);
        }
        dot(g,0,0,2.1,mid);
        g.restore();
      }
    } else if (i % 3 === 1) {
      // A pair of gondolas over the pass.
      for (const t of [-1,1]) {
        const dx = 63*t, dy = -49+16*t;
        polygon(g,mid,[dx-3,1,dx-1,dy,dx+1,dy,dx+3,1]);
        box(g,dx-5,dy-1,10,2,mid);
      }
      polygon(g,mid,[-63,-65.6,63,-33.6,63,-32.4,-63,-64.4]);
      for (const dx of [-28,22]) {
        const dy = -49 + 16*dx/63;
        box(g,dx-.65,dy,1.3,6,mid);
        polygon(g,mid,[dx-6,dy+5,dx+6,dy+5,dx+8,dy+12,dx+5,dy+17,dx-5,dy+17,dx-8,dy+12]);
        box(g,dx-5,dy+7,4,5,light);
        box(g,dx+1,dy+7,4,5,light);
      }
    } else {
      // Stone viaduct and a little train.
      for (let a = -70; a <= 42; a += 28) {
        box(g,a,-32,28.5,33,mid);
        dot(g,a+14,-16,11,far);
        box(g,a+3,-16,22,17,far);
      }
      box(g,-73,-34,146,3,light);
      for (let a = -34; a <= 32; a += 22) {
        polygon(g,mid,[a,-35,a,-44,a+15,-44,a+20,-39,a+20,-35]);
        box(g,a+2,-42,5,4,snow);
        box(g,a+9,-42,6,4,snow);
      }
    }
    g.restore();
  }
}

function tree(g, x, y, height, hue) {
  g.save();
  g.translate(x, y);
  g.scale(height, height);
  box(g, -.035,-.55,.07,.63, '#714135');
  polygon(g, hue, [0,-1,.19,-.57,.1,-.6,.256,-.32,.154,-.35,.31,-.1,-.31,-.1,-.154,-.35,-.256,-.32,-.1,-.6,-.19,-.57]);
  polygon(g, '#0f263747', [0,-1,.19,-.57,.1,-.6,.256,-.32,.154,-.35,.31,-.1,0,-.17]);
  g.restore();
}

function post(g, x, y, size, finish, passed) {
  g.save();
  g.translate(x,y);
  g.scale(size, size);
  box(g, -.08,-3.3,.16,3.3,ink);
  if (finish) {
    for (let j = 0; j < 4; j++) for (let i = 0; i < 7; i++)
      box(g,i * .33,-3.3 + j * .33,.34,.34,(i + j) % 2 ? snow : ink);
  } else {
    const fill = passed ? '#9aeb89' : '#ffc33c';
    polygon(g, fill, [-.88,-3.5,.62,-3.5,.88,-3.26,.88,-1.96,0,-1.36,-.88,-1.96],ink,.082);
    g.strokeStyle = ink;
    g.lineWidth = .104;
    if (passed) {
      g.beginPath();
      g.moveTo(-.44,-2.62); g.lineTo(-.09,-2.24); g.lineTo(.49,-2.99); g.stroke();
    } else {
      box(g,-.45,-3.17,.69,1.05,ink);
      box(g,-.33,-3.02,.45,.32,snow);
      box(g,-.55,-2.2,.9,.13,ink);
      g.beginPath();
      g.moveTo(.19,-2.63); g.lineTo(.39,-2.63);
      g.bezierCurveTo(.39,-2.18,.61,-2.18,.61,-2.42);
      g.lineTo(.61,-2.83); g.lineTo(.4,-3.04); g.stroke();
    }
  }
  g.restore();
}

function obstacle(g, zone, x, y, s, car, still) {
  const water = zone.kind === 'ford';
  const base = water ? '#187491' : '#884326', foam = water ? '#b7fbff' : '#ffc77b';
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  // Warning diamond at the near bank, two marker poles.
  for (const dx of [0,zoneLength]) {
    box(g,dx-.074, -1.32,.148,1.4,ink);
    box(g,dx-.07, -1.23,.14,.42,snow);
    box(g,dx-.07, -.5,.14,.29,snow);
  }
  box(g,-.07,-2.5,.14,1.27,ink);
  polygon(g,'#ffcb51',[-1,-2.5,0,-3.5,1,-2.5,0,-1.5],ink,.092);
  g.strokeStyle = ink;
  g.lineWidth = .117;
  for (let j = 0; j < 2; j++) {
    g.beginPath();
    if (water) {
      const dy = -2.72+j*.36;
      g.moveTo(-.49,dy);
      g.quadraticCurveTo(-.27,dy-.22,0,dy);
      g.quadraticCurveTo(.27,dy+.22,.49,dy);
    } else {
      const dx = -.32+j*.38;
      g.moveTo(dx,-2.86); g.lineTo(dx+.29,-2.5); g.lineTo(dx,-2.14);
    }
    g.stroke();
  }
  box(g,0,-.14,zoneLength,.75,base);
  for (let j = 0; j < zoneLength; j++) {
    const top = -.15 + Math.sin(j * 7.5) * .06;
    polygon(g,base,[j,0,j+.28,top,j+.66,top-.08,j+1,0]);
    box(g,j+.18,top+.13,.45,.045,foam);
    box(g,j+.45,.24+top*.3,.4,.06,foam);
    if (!water) dot(g,j+.4,.38,.093,'#693421');
  }
  const pos = car.x-zone.x;
  if (!still && pos >= 0 && pos <= zoneLength && Math.abs(car.vx) > 1) {
    for (let j = 0; j < 14; j++) {
      const t = (pos*.31 + j/14) % 1;
      const dx = pos-1.09-t*2.35, dy = -.24-4*t*(1-t)*(.46+(j%4)*.26);
      dot(g,dx,dy,(1-t)*.15,j%3 ? foam : base);
    }
  }
  g.restore();
}

function drawCar(g, x, y, scale, car, color, still) {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  g.rotate(-car.angle);
  const motion = still ? 0 : car.x;
  // Rally buggy in metres, with rotating hubs, two dampers and roof luggage.
  const wheels = [-axle, axle].map(dx => {
    const contact = car.y - road(car.x + dx) + dx * Math.sin(car.angle);
    const offset = clamp(contact, -.18, .16);
    return [dx, -radius + offset];
  });
  for (const [dx, dy] of wheels) {
    box(g,dx-.055,-1.1,.11,dy+1.1,'#ffc450');
    for (let i = 0; i < 4; i++) box(g,dx-.115,dy-.11-i*.09,.23,.04,ink);
  }
  g.save();
  g.translate(0,car.compression);
  polygon(g, ink, [-1.6,-.94,1.62,-.91,1.51,-.47,-1.46,-.47]);
  // Rear flag and luggage rails.
  box(g,-1.52,-2.26,.05,1.17,ink);
  const flap = Math.sin(motion * 1.8) * .05;
  polygon(g,'#e55235',[-1.52,-2.25,-2.1,-2.14+flap,-1.52,-1.94]);
  box(g,-1.07,-1.86,1.6,.16,ink);
  polygon(g, '#34725d', [-.88,-1.84,-.81,-2.06,.01,-2.06,.1,-1.84],ink,.05);
  box(g,-.67,-2.04,.08,.19,'#fffae5');
  box(g,-.21,-2.04,.08,.19,'#fffae5');
  // Canopy and window highlights.
  polygon(g, snow, [-1.18,-1,-1.03,-1.75,.41,-1.75,.96,-1.05],ink,.076);
  polygon(g, '#35778d', [-1,-1.08,-.9,-1.6,-.49,-1.6,-.49,-1.08],ink,.05);
  polygon(g, '#22516b', [-.36,-1.08,-.36,-1.6,.33,-1.6,.75,-1.08],ink,.05);
  polygon(g, '#8eddeb', [.05,-1.57,.3,-1.57,.66,-1.13,.41,-1.13]);
  dot(g,-.056,-1.31,.207,ink);
  dot(g,-.056,-1.31,.169,'#ffca50');
  box(g,-.06,-1.38,.215,.122,ink);
  box(g,.028,-1.35,.105,.051,'#c7fcfa');
  // Painted panels, rally roundel, bumper and lamps.
  polygon(g,color,[-1.69,-1.12,.93,-1.12,1.63,-1.01,1.76,-.8,1.66,-.56,-1.64,-.56],ink,.065);
  box(g,-1.54,-1.045,2.88,.059,'#fff6ce');
  polygon(g, '#d85234', [-.94,-.63,-.69,-1.04,-.45,-1.04,-.65,-.63]);
  polygon(g, '#fffcea', [-.63,-.63,-.43,-1.04,-.34,-1.04,-.49,-.63]);
  box(g,-1.74,-.98,.17,.22,'#ed4e31');
  box(g,1.48,-.93,.19,.16,snow);
  box(g,1.51,-.71,.32,.13,ink);
  box(g,-1.82,-.7,.32,.13,ink);
  dot(g,.04,-.83,.24,snow);
  polygon(g,ink,[-.09,-.89,.09,-.99,.09,-.72,.005,-.72,.005,-.875,-.09,-.838]);
  g.restore();
  for (const [dx,dy] of wheels) {
    g.save();
    g.translate(dx,dy);
    g.rotate(motion / radius);
    dot(g,0,0,radius,ink);
    for (let i=0;i<12;i++) {
      g.rotate(Math.PI / 6);
      box(g,-.06,-.426,.12,.064,'#395362');
    }
    dot(g,0,0,.27,'#f8f2d4');
    dot(g,0,0,.205,'#567282');
    for (let i=0;i<5;i++) {
      g.rotate(Math.PI * .4);
      box(g,-.025,-.18,.05,.14,snow);
    }
    dot(g,0,0,.09,ink);
    dot(g,0,0,.052,'#ffbb35');
    g.restore();
  }
  g.restore();
}

function landscape(g, w, h, car, station, exam, still) {
  g.lineJoin = g.lineCap = 'round';
  const hues = palettes[exam] || palettes[15];
  skyline(g, w, h, still ? 0 : car.x, hues, exam);
  const s = Math.max(16, Math.min(Math.max(19, w/28), h/14.5));
  const cx = w * .29;
  const cy = h * .678;
  const focus = car.y * .56 + (road(car.x-2) + road(car.x+3)) * .22;
  const X = p => cx + s * (p - car.x);
  const Y = p => cy + s * (focus - road(p));
  const left = Math.floor(car.x - cx / s) - 2, right = Math.ceil(left + w / s) + 5;
  for (let p = left; p < right; p++) {
    if (p % 7 || Math.abs(p)<2 || gates.some(x => Math.abs(x-p)<2) ||
        zones.some(z => p > z.x-3 && p < z.x+zoneLength+2)) continue;
    const height = s * (2.1 + Math.cos(p*1.12)*1.03);
    tree(g,X(p),Y(p),height,hues[4]);
    if (p%2) tree(g,X(p)+.68*s,Y(p+.68),height*.66,'#428875');
  }
  for (let i = 1; i < gates.length; i++) {
    const x = gates[i];
    if (x > left-3 && x < right+3) post(g,X(x),Y(x),s,i===4,i<=station);
  }
  // The cut edge of the road has two strata and a dashed shoulder.
  const dirt = g.createLinearGradient(0,cy,0,h);
  dirt.addColorStop(0,'#b3774d');
  dirt.addColorStop(1,'#543936');
  g.beginPath();
  g.moveTo(X(left), h + s);
  for (let p = left; p <= right; p+=.125) g.lineTo(X(p),Y(p)+.2*s);
  g.lineTo(X(right), h + s);
  g.closePath();
  g.fillStyle = dirt;
  g.fill();
  for (let p = left; p < right; p++) {
    const x=X(p), y=Y(p);
    for (let j = 0; j < 3; j++) {
      const t = Math.sin((p + 3.65) * 2.23 + j * 7.61);
      const y1=y+(j*1.14+1.1+t*.38)*s;
      polygon(g, j===2 ? '#f6bc7821' : '#542e2b33',[x,y1,x+.21*s,y1-.096*s,x+.44*s,y1,x+.16*s,y1+.08*s]);
    }
  }
  for (const [width, dy, color] of [[.62,.31,'#774632'],[.47,.232,'#ffd77b'],[.335,.165,ink],[.039,.15,snow]]) {
    g.beginPath();
    for(let p=left;p<=right;p+=.125) g.lineTo(X(p),Y(p)+dy*s);
    g.lineWidth = width*s;
    g.strokeStyle = color;
    if (color===snow) g.setLineDash([.48*s,.46*s]);
    g.stroke();
  }
  g.setLineDash([]);
  for (const zone of zones) {
    if (zone.x + zoneLength >= left && zone.x <= right) obstacle(g,zone,X(zone.x),Y(zone.x),s,car,still);
  }
  if (!still && Math.abs(car.vx) > 2 && car.air === 0 &&
      !zones.some(z => car.x >= z.x && car.x <= z.x+zoneLength)) {
    for(let i=0;i<8;i++) {
      const t=(i/8 + Math.abs(car.x)*.23)%1;
      const p=car.x-Math.sign(car.vx)*(1.26+t*2.1);
      dot(g,X(p),Y(p)-s*(.12+t*.48),s*(1-t)*.18,'#fff2c684');
    }
  }
  drawCar(g,cx,cy+(focus-car.y)*s,s,car,hues[5],still);
}

