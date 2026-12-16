// Local practice only: the guide supplies the bank, markup and answer checker.
// Coordinates in metres, y up. Fixed substeps keep slopes and fuel gates identical
// on a 60 Hz laptop and a high-refresh touch screen.
const gates = [0, 49, 114, 188, 250];
const step = 1 / 120;
const axle = 1.12, radius = .43;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const lerp = (a, b, t) => a + (b - a) * t;
const hills = [
  [14, 8, 1.95], [30, 9, -1.6], [38, 6, .59],
  [61, 8, -1.6], [74, 9, 3.2], [91, 8, -1.7], [104, 7, 1.75],
  [128, 9, 2.8], [142, 8, -2.6], [155, 9, 3.25], [170, 10, -1.65],
  [200, 8, -1.7], [211, 7, 2.25], [223, 7, -1.4], [234, 9, 3.4],
];
function road(x) {
  let y = 0;
  for (const [center, width, height] of hills) {
    if (Math.abs(x - center) < width) y += height * .5 * (1 + Math.cos(Math.PI * (x - center) / width));
  }
  return y;
}

function parked(x = 0) {
  return {x, y: road(x), vx: 0, vy: 0, angle: 0, spin: 0, air: 0, compression: 0, fuel: 1};
}

function advance(car, gas, brake, start, target, dt) {
  const grip = !car.air;
  const hill = (road(car.x + axle) - road(car.x - axle)) / (2 * axle);
  const decel = brake && car.vx > 0;
  const motor = brake ? (decel ? -18 : -6) : gas ? 9.2 : 0;
  const force = grip ? motor - 9 * hill - .024 * car.vx * Math.abs(car.vx) : -.04 * car.vx;
  car.vx = clamp(car.vx + force * dt, -6.5, 20.5);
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
  car.fuel = Math.max(0, car.fuel - Math.abs(car.x - prev) / (target - start + 5));
  // An optional handling challenge, never a substitute for solving a problem.
  return !airborne && airBefore > .26 && Math.abs(car.angle - surface) < .33;
}

const glyph = {
  sound: '<path d="M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 6q6 6 0 12"/>',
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
    <button type="button" data-race="pause" aria-label="Пауза" title="Пауза (P)">${icon('pause')}</button>
    <button type="button" data-race="close" aria-label="Выйти из заезда" title="Выйти из заезда">${icon('close')}</button>
  </div>
  <div class="ogr-intro">
    <h2>Георалли</h2>
    <p>Удерживай газ. Реши задачу на каждой из трёх заправок.</p>
  </div>
  <div class="ogr-nav" aria-hidden="true"></div>
  <span class="sr-only ogr-announce" role="status"></span>
  <div class="ogr-drive">
    <button type="button" data-race="brake" aria-label="Тормоз и задний ход, стрелка влево">${icon('left')}Тормоз</button>
    <div class="ogr-dash"><b>0</b> км/ч<small>0 / 250 м</small></div>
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
function raceAudio(sound, music, exam, listen, focusRace) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const root = 220 * 2 ** (([0, -3, 2, -2, 4][exam - 15] ?? 0) / 12);
  const riff = [0, 7, 9, null, 4, 7, 2, null, 0, 4, 7, 12, 9, null, 4, 2];
  const voices = new Map(), buttons = [sound, music];
  const enabled = b => b.getAttribute('aria-pressed') === 'true';
  let context, nextBeat = 0, beat = 0, disposed = false;
  function hush(owner) {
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
  if (!Audio) unavailable();
  for (const button of buttons) listen(button, 'click', () => {
    if (disposed || button.disabled) return;
    if (enabled(button)) {
      button.setAttribute('aria-pressed','false');
      hush(button);
      return;
    }
    try {
      context ??= new Audio();
      button.setAttribute('aria-pressed','true');
      if (context.state !== 'running') context.resume().catch(() => {
        if (enabled(button)) unavailable();
      });
    } catch { unavailable(); }
  });
  return {
    hush,
    cue(pitches) {
      pitches.forEach((pitch, i) => note(sound, pitch, i * .095, .28, .05));
    },
    drive(speed) {
      if (!enabled(music) || context?.state !== 'running' || document.hidden ||
          Math.abs(speed) < 1 || context.currentTime < nextBeat) return;
      const pitch = riff[beat];
      if (pitch !== null) note(music, pitch, 0, .33, .023);
      beat = (beat + 1) % riff.length;
      nextBeat = context.currentTime + .36;
    },
    reset() {
      hush();
      for (const button of buttons) button.setAttribute('aria-pressed','false');
      nextBeat = beat = 0;
    },
    destroy() {
      disposed = true;
      hush();
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    }
  };
}

/** Mount inside the guide's modal. Nothing in this game writes to lesson state. */
export function createFuelRace({host, getQuestion, renderQuestion, checkAnswer, onClose, onRestart, exam}) {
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
  const listen = (target, name, handler) => target.addEventListener(name, handler, {signal: events.signal});
  const focus = el => el.focus({preventScroll: true});
  const pedals = ['gas', 'brake'];
  const held = {gas: new Set(), brake: new Set()};
  let mode, beforePause, car, station, question, clock, sectorTime, attempts, lastTime, frame, carry, disposed = false;
  let message = '', until = 0, softLandings = 0, previousLandings = 0;
  let W, H, density;
  const audio = raceAudio(action('sound'), action('music'), exam, listen, focusRace);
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

  function display(next) {
    audio.hush();
    release();
    cancelAnimationFrame(frame);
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
        ? 'Три заправки пройдены. Время в пути: ' + clock.toFixed(1).replace('.', ',') + ' с. Мягких посадок: ' + softLandings + '. ' +
          (attempts === 3 ? 'Все ответы с первой попытки!' : 'Попыток: ' + attempts + '.')
        : mode === 'empty' ? 'Вернись к последней заправке. Решённые задачи останутся.'
          : 'Влево — тормоз и задний ход. Вправо — газ. В воздухе выровняй машину педалями для мягкой посадки.';
    }
    focusRace();
    $('.ogr-announce').textContent = mode === 'driving'
      ? ([message, station < 3 ? 'Следующая заправка: ' + (station + 1) + ' из 3.' : 'Едем к финишу!'].join(' '))
      : mode === 'question' ? $('.ogr-ticket h2 span').textContent
      : covered ? $('.ogr-summary').querySelector('h2').textContent + '. ' + $('.ogr-summary p').textContent
      : $('.ogr-intro p').textContent;
    if (mode === 'driving') {
      lastTime = null;
      carry = 0;
      frame = requestAnimationFrame(tick);
    }
    paint();
  }

  function start() {
    if (disposed) return;
    audio.reset();
    if (mode) onRestart?.();
    car = parked();
    station = clock = sectorTime = attempts = until = softLandings = previousLandings = 0;
    message = '';
    display('ready');
  }

  function pause() {
    if (disposed || exit.open || !['driving','ready'].includes(mode)) return;
    beforePause = mode;
    display('paused');
  }

  function resume() {
    if (disposed || !['paused','empty'].includes(mode)) return;
    if (mode === 'paused') return display(beforePause);
    if (mode === 'empty') {
      car = parked(gates[station]);
      clock = sectorTime;
      softLandings = previousLandings;
      message = 'Удерживай газ';
      until = clock + 1.75;
    }
    display('driving');
  }

  function arrive() {
    const remaining = car.fuel;
    car = parked(gates[station + 1]);
    if (station === 3) {
      car.fuel = remaining;
      display('finished');
      return audio.cue([7, 9, 12, 16, 19]);
    }
    car.fuel = 0;
    question = getQuestion(station);
    exercise.replaceChildren();
    renderQuestion(exercise, question);
    exercise.scrollTop = 0;
    input.value = '';
    input.removeAttribute('aria-invalid');
    status.textContent = 'Верный ответ заполнит бак.';
    $('.ogr-ticket h2 span').textContent = 'Заправка ' + (station + 1) + ' из 3';
    display('question');
    audio.cue([12, 7]);
  }

  listen($('.ogr-ticket form'), 'submit', e => {
    e.preventDefault();
    if (mode !== 'question') return;
    const raw = input.value.trim();
    if (raw) attempts++;
    if (!raw || !checkAnswer(question, raw)) {
      status.textContent = raw ? 'Пока неверно. Проверь решение и попробуй ещё.' : 'Сначала введи ответ.';
      input.setAttribute('aria-invalid', 'true');
      focus(input);
      input.select();
      return;
    }
    station++;
    car.fuel = 1;
    sectorTime = clock;
    previousLandings = softLandings;
    message = 'Верно! Бак полон. Нажми газ';
    until = clock + 2.4;
    display('driving');
    audio.cue([4, 7, 12]);
  });
  listen(input, 'input', () => input.removeAttribute('aria-invalid'));

  function press(key, source) {
    if (mode === 'ready') display('driving');
    if (mode !== 'driving') return;
    held[key].add(source);
    action(key).dataset.held = '';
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
    if (exit.open || e.altKey || e.ctrlKey || e.metaKey || mode === 'question') return;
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
    audio.hush();
    if (mode === 'ready' || mode === 'finished') return onClose();
    release();
    cancelAnimationFrame(frame);
    exit.showModal();
    focus(action('stay'));
  }
  function stay() {
    if (!exit.open || disposed) return;
    exit.close();
    if (mode === 'driving') {
      lastTime = null;
      frame = requestAnimationFrame(tick);
    }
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
    audio.hush();
    if (mode === 'driving') pause();
  }
  listen(window, 'blur', background);
  listen(document, 'visibilitychange', () => { if (document.hidden) background(); });

  function tick(now) {
    if (mode !== 'driving' || exit.open || disposed) return;
    carry += lastTime == null ? 0 : clamp((now - lastTime) / 1000, 0, .16);
    lastTime = now;
    while (carry >= step) {
      carry -= step;
      clock += step;
      if (advance(car, held.gas.size > 0, held.brake.size > 0, gates[station], gates[station + 1], step)) {
        softLandings++;
        message = 'Мягкая посадка! × ' + softLandings;
        until = clock + 1.2;
      }
      if (car.x >= gates[station + 1]) return arrive();
      if (!car.fuel) return display('empty');
    }
    audio.drive(car.vx);
    paint();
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
    write($('.ogr-dash b'), String(Math.round(Math.abs(car.vx) * 3.6)));
    write($('.ogr-dash small'), metres + ' / ' + gates.at(-1) + ' м');
    $('.ogr-route span').style.transform = 'scaleX(' + car.x / gates.at(-1) + ')';
    hops.forEach((hop, i) => hop.classList.toggle('filled', station > i));
    const remaining = Math.ceil(gates[station + 1] - car.x);
    write($('.ogr-nav'), mode !== 'driving' ? '' : car.air > .28 ? 'Выровняй машину педалями' : clock < until ? message :
      (station < 3 ? 'Заправка ' + (station + 1) : 'Финиш') + ' • ' + remaining + ' м');
    ctx.setTransform(density, 0, 0, density, 0, 0);
    landscape(ctx, W, H, car, station, exam, reduced.matches);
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
    pause, resume, restart: start,
    destroy() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      events.abort();
      audio.destroy();
      observer.disconnect();
      if (exit.open) exit.close();
      host.replaceChildren();
      host.classList.remove('ogr');
      for (const field of ['raceState', 'raceStation', 'raceDistance']) delete host.dataset[field];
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
function skyline(g, w, h, x, hues) {
  const [sky, light, far, mid, near] = hues;
  const air = g.createLinearGradient(0, 0, 0, h * .6);
  air.addColorStop(0, sky);
  air.addColorStop(1, light);
  box(g, 0, 0, w, h, air);
  const u = Math.min(h, w * 1.15);
  const sunX = w * .815, sunY = h * .317;
  dot(g, sunX, sunY, u * .126, '#fff5cb55');
  dot(g, sunX, sunY, u * .101, '#fff3cd88');
  dot(g, sunX, sunY, u * .083, '#fff9d8');
  for (let i = 0; i < 6; i++) {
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
  // Faceted peaks, snow and evergreen silhouettes.
  for (let level = 0; level < 3; level++) {
    const span = u * [.54,.42,.28][level];
    const drift = x * u * [.0028,.006,.012][level];
    const low = h * [.57,.63,.695][level];
    const fill = [far, mid, near][level];
    for (let i = Math.floor(drift / span) - 1; i < (w + drift) / span + 1; i++) {
      const px = (i + .23 + .05 * level) * span - drift;
      const py = low - h * [.23,.173,.1][level] * (1 + Math.sin(i * 2.95 + level * 9) * .32);
      const base = h - py;
      g.save();
      g.translate(px, py);
      g.scale(span, low - py);
      polygon(g, fill, [-1.17,1.21,-.57,.48,-.41,.42,-.22,.14,0,0,.26,.23,.39,.29,.85,1.19,.85,base/(low-py),-1.17,base/(low-py)]);
      polygon(g, '#143b501d', [0,0,.26,.23,.39,.29,.85,1.19,.5,1.2,.11,.5,.21,.56,-.045,.24]);
      if (!level) {
        polygon(g, '#fff9e6d9', [-.41,.42,-.22,.14,0,0,.26,.23,.39,.29,.48,.47,.23,.35,.27,.46,.05,.22,-.13,.37,-.13,.26]);
      }
      g.restore();
    }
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
  skyline(g, w, h, still ? 0 : car.x, hues);
  const s = Math.max(19, Math.min(Math.max(25, w/21), h/13.7));
  const cx = w * .29;
  const cy = h * .678;
  const focus = car.y * .56 + (road(car.x-2) + road(car.x+3)) * .22;
  const X = p => cx + s * (p - car.x);
  const Y = p => cy + s * (focus - road(p));
  const left = Math.floor(car.x - cx / s) - 2, right = Math.ceil(left + w / s) + 5;
  for (let p = left; p < right; p++) {
    if (p % 3 || Math.abs(p)<2 || gates.some(x => Math.abs(x-p)<2)) continue;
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
  if (!still && Math.abs(car.vx) > 2 && car.air === 0) {
    for(let i=0;i<8;i++) {
      const t=(i/8 + Math.abs(car.x)*.23)%1;
      const p=car.x-Math.sign(car.vx)*(1.26+t*2.1);
      dot(g,X(p),Y(p)-s*(.12+t*.48),s*(1-t)*.18,'#fff2c684');
    }
  }
  drawCar(g,cx,cy+(focus-car.y)*s,s,car,hues[5],still);
}

