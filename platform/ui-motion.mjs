// Emil design engineering: no artificial waits, no persistent animation styles.
export function createUiMotion(doc = document) {
  const view = doc.defaultView;
  const preference = view.matchMedia('(prefers-reduced-motion: reduce)');
  const active = new Map();
  let pointer = false;
  const setPointer = value => { pointer = value; doc.documentElement.dataset.tasInput = value ? 'pointer' : 'keyboard'; };
  setPointer(false);
  const cancel = (node) => {
    const animation = active.get(node);
    if (!animation) return;
    active.delete(node);
    animation.cancel();
  };
  const cancelAll = () => { for (const node of active.keys()) cancel(node); };
  doc.addEventListener('pointerdown', () => { setPointer(true); }, true);
  doc.addEventListener('keydown', () => { setPointer(false); cancelAll(); }, true);
  // Keyboard activation and programmatic clicks have detail 0.
  doc.addEventListener('click', event => { setPointer(event.detail > 0); if (!pointer) cancelAll(); }, true);
  preference.addEventListener('change', () => { if (preference.matches) cancelAll(); });
  const allowed = node => Boolean(node?.isConnected && pointer && !preference.matches &&
    !node.closest('[data-ui-motion-effective=off], [data-motion-effective=off]:not([data-ui-motion-effective])') &&
    typeof node.animate === 'function');
  function play(node, frames, options) {
    if (!allowed(node)) { cancel(node); return; }
    cancel(node);
    const animation = node.animate(frames, options);
    active.set(node, animation);
    const clear = () => { if (active.get(node) === animation) active.delete(node); };
    animation.finished.then(clear, clear);
    return animation;
  }
  function enter(node, kind = 'dialog') {
    if (kind === 'drawer' && node?.hasAttribute('data-tas-form-drawer')) {
      // Fixed native popups use viewport coordinates. Animate right, not transform,
      // and leave no persistent WAAPI styles or extra form content.
      if (!allowed(node)) { cancel(node); return; }
      const right = view.getComputedStyle(node).right;
      const width = node.getBoundingClientRect().width;
      return play(node, [{right: `-${width + 16}px`}, {right}], {
        duration: 220, easing: 'cubic-bezier(.32,.72,0,1)'
      });
    }
    const drawer = kind === 'drawer' && view.innerWidth > 760;
    const frames = drawer
      ? [{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }]
      : [{ opacity: .7, transform: 'scale(.98)' }, { opacity: 1, transform: 'scale(1)' }];
    return play(node, frames, { duration: drawer ? 220 : 180, easing: drawer ? 'cubic-bezier(.32,.72,0,1)' : 'cubic-bezier(.23,1,.32,1)' });
  }
  function feedback(node) {
    if (!allowed(node)) { cancel(node); return; }
    // Frequent updates retain the current transition instead of restarting it.
    if (active.has(node)) return active.get(node);
    return play(node, [{ opacity: .82 }, { opacity: 1 }], { duration: 120, easing: 'cubic-bezier(.23,1,.32,1)' });
  }
  // The label is a stable spatial landmark; the new content is available immediately.
  function section(node,distance=3) {
    const offset=Math.min(16,Math.max(0,Number(distance)||0));
    return play(node,[{opacity:.78,transform:`translateY(${offset}px)`},{opacity:1,transform:'translateY(0)'}],{duration:offset>3?220:160,easing:'cubic-bezier(.23,1,.32,1)'});
  }
  function success(node) {
    return play(node,[{opacity:.86,transform:'scale(.985)'},{opacity:1,transform:'scale(1.006)',offset:.65},{opacity:1,transform:'scale(1)'}],{duration:220,easing:'cubic-bezier(.23,1,.32,1)'});
  }
  return { enter, feedback, section, success, cancel, cancelAll, get reduced() { return preference.matches; } };
}
