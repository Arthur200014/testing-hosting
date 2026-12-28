/** Visual-only transitions must never decide whether a native action is allowed. */
export function visualMotionAllowed(node:Element|null|undefined){
 const frame=node?.closest('[data-tas-appearance]');
 const view=node?.ownerDocument.defaultView;
 return Boolean((frame?.getAttribute('data-ui-motion-effective')??frame?.getAttribute('data-motion-effective'))==='on'&&view&&!view.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

/** Fixed-position popups are anchored only after their owner reaches its final edge. */
export function finishFormDrawerEntrance(node:Element){
 const owner=node.closest("dialog[data-tas-form-drawer][open]");
 for(const motion of owner?.getAnimations()??[]){
  if(("animationName" in motion&&motion.animationName==="tas-form-drawer-enter")||
     ("transitionProperty" in motion&&motion.transitionProperty==="right"))motion.finish();
 }
}
