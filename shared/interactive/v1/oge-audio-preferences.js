// One local effects preference for the OGE worksheet and its activities.
// Music is independent and neither preference is written to lesson sync.
const effectsKey = 'tas:oge-geometry:audio:effects:v1';
const listeners = new Set();
let effects = true;
try { effects = localStorage.getItem(effectsKey) !== 'false'; } catch {}

function update(enabled) {
  if (enabled === effects) return;
  effects = enabled;
  for (const listener of listeners) listener(enabled);
}
export function ogeEffectsEnabled() { return effects; }
export function setOgeEffects(enabled) {
  update(enabled);
  try { localStorage.setItem(effectsKey,String(enabled)); } catch {}
}
export function watchOgeEffects(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
window.addEventListener('storage',e=>{
  if (e.key === effectsKey) update(e.newValue !== 'false');
});

export const audioGestures = ['pointerdown','pointerup','keydown','click'];
export function isAudioGesture(event) {
  return event.isTrusted && event.key !== 'Escape' && !document.hidden &&
    (navigator.userActivation?.isActive ?? true);
}
