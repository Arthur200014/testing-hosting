/* A local, opt-in accent for wrong answers. No shared/session data is read
   or written, and clients only invoke it on their own explicit submissions. */
const source = 'https://commons.wikimedia.org/wiki/File:Burrowing_owl_(Athene_cunicularia)_(3).jpg';
const license = 'https://creativecommons.org/licenses/by/4.0/';
const dwell = 720, cooldown = 9000;
let nextId = 0, styleLoad;
const styled = host => getComputedStyle(host).getPropertyValue('--oge-surprise-ready').trim() === '2';

function ensureStyle() {
  // The guide may have pulled an older quest stylesheet from browser cache.
  if (!styleLoad) styleLoad = new Promise(resolve=>{
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = new URL('./oge-quest.css?v=surprise-2',import.meta.url).href;
    css.onload = resolve;
    css.onerror = ()=>{ css.remove(); styleLoad = undefined; resolve(); };
    document.head.append(css);
  });
  return styleLoad;
}

export function createLessonSurprise({host,trigger}) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let enabled = false, disposed = false, last = -Infinity, timer, overlay, image, settings;
  let loading = false, photoRetry = 0, styleAttempt;
  trigger.setAttribute('aria-haspopup','dialog');

  function updateLabel() {
    trigger.dataset.surpriseEnabled = String(enabled);
    const label = 'Сюрпризы: ' + (enabled ? 'включены' : 'выключены');
    trigger.title = label;
    trigger.setAttribute('aria-label',label);
  }
  updateLabel();

  function cancel() {
    styleAttempt = undefined;
    trigger.removeAttribute('aria-busy');
    clearTimeout(timer);
    timer = undefined;
    overlay?.remove();
    overlay = undefined;
  }
  function onKey(e) {
    // Let the owning dialog process Escape normally; the picture is decorative.
    if (e.key === 'Escape') cancel();
  }
  function dismiss() {
    if (!settings) return;
    if (settings.open) settings.close();
    settings.remove();
    settings = undefined;
    if (!disposed && trigger.isConnected) trigger.focus({preventScroll:true});
  }
  async function openSettings() {
    if (disposed || settings || styleAttempt) return;
    if (!styled(host)) {
      const current = styleAttempt = {};
      trigger.setAttribute('aria-busy','true');
      await ensureStyle();
      if (current !== styleAttempt) return;
      styleAttempt = undefined;
      trigger.removeAttribute('aria-busy');
      if (!styled(host)) {
        trigger.title = 'Сюрпризы пока недоступны';
        return;
      }
    }
    if (disposed || document.hidden || !host.isConnected || host.closest('dialog:not([open])')) return;
    cancel();
    const sheet = document.createElement('dialog');
    sheet.className = 'oge-surprise-settings';
    const title = document.createElement('h2');
    title.id = 'oge-surprise-title-' + ++nextId;
    title.textContent = 'Сюрпризы';
    sheet.setAttribute('aria-labelledby',title.id);
    const label = document.createElement('label');
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = enabled;
    label.append(toggle,' Показывать фото совы');
    const explanation = document.createElement('p');
    explanation.textContent = 'Иногда после неверного ответа сова быстро вырастет на весь экран и исчезнет. При сокращённом движении фото не показывается.';
    const credit = document.createElement('p');
    credit.className = 'oge-surprise-credit';
    const photoLink = document.createElement('a'), licenseLink = document.createElement('a');
    for (const link of [photoLink,licenseLink]) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    photoLink.href = source;
    photoLink.textContent = 'Domdomegg';
    licenseLink.href = license;
    licenseLink.textContent = 'CC BY 4.0';
    credit.append('Фото: ',photoLink,' · ',licenseLink,' · кадрировано и уменьшено');
    const back = document.createElement('button');
    back.type = 'button';
    back.textContent = 'Готово';
    toggle.addEventListener('change',()=>{
      enabled = toggle.checked;
      updateLabel();
      if (enabled && !reduced.matches) load();
      else cancel();
    });
    back.onclick = dismiss;
    sheet.addEventListener('cancel',e=>{ e.preventDefault(); dismiss(); });
    sheet.addEventListener('close',()=>{ if (settings === sheet) dismiss(); });
    sheet.append(title,explanation,label,credit,back);
    settings = sheet;
    host.append(sheet);
    try { sheet.showModal(); }
    catch { dismiss(); return; }
    toggle.focus({preventScroll:true});
  }
  async function load() {
    if (image || loading || disposed) return;
    loading = true;
    try {
      const entry = './oge-surprise-photo.js' + (photoRetry ? '?retry=' + photoRetry : '');
      const {default:src} = await import(entry);
      if (!enabled || disposed || reduced.matches) return;
      image = new Image(440,440);
      image.alt = '';
      image.src = src;
    } catch { photoRetry++; }
    finally { loading = false; }
  }
  function onMotion() {
    if (reduced.matches) cancel();
    else if (enabled) load();
  }
  trigger.addEventListener('click',openSettings);
  document.addEventListener('visibilitychange',cancel);
  document.addEventListener('keydown',onKey,true);
  reduced.addEventListener('change',onMotion);

  return {
    wrong(answer) {
      if (disposed || !enabled || !String(answer ?? '').trim() || reduced.matches ||
          document.hidden || settings || !host.isConnected || host.closest('dialog:not([open])') ||
          !image?.complete || !image.naturalWidth || !styled(host) || performance.now() - last < cooldown ||
          Math.random() >= .2) return false;
      last = performance.now();
      cancel();
      overlay = document.createElement('figure');
      overlay.className = 'oge-surprise-owl';
      overlay.setAttribute('aria-hidden','true');
      const credit = document.createElement('figcaption');
      credit.textContent = 'Domdomegg · CC BY 4.0 · кадрировано';
      overlay.append(image,credit);
      host.append(overlay);
      timer = setTimeout(cancel,dwell);
      return true;
    },
    cancel,
    open: openSettings,
    destroy() {
      if (disposed) return;
      disposed = true;
      cancel();
      dismiss();
      trigger.removeEventListener('click',openSettings);
      document.removeEventListener('visibilitychange',cancel);
      document.removeEventListener('keydown',onKey,true);
      reduced.removeEventListener('change',onMotion);
      image = undefined;
    }
  };
}
