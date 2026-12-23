/** Visual-only transitions must never decide whether a native action is allowed. */
export function visualMotionAllowed(node:Element|null|undefined){
 const frame=node?.closest('[data-tas-appearance]');
 const view=node?.ownerDocument.defaultView;
 return Boolean((frame?.getAttribute('data-ui-motion-effective')??frame?.getAttribute('data-motion-effective'))==='on'&&view&&!view.matchMedia('(prefers-reduced-motion: reduce)').matches);
}
