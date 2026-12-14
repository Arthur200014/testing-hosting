import { createInteractiveRuntime } from './interactive-runtime.js';
import { createInteractiveLessonUI } from './interactive-lesson-ui.js';

// The page supplies exercise-specific data, surfaces and room actions; the
// runtime owns auth/transport, reusable controls, and an opt-in result outbox.
export function createInteractiveLessonRuntime({ ui = {}, results = false, ...options } = {}) {
  const technical = createInteractiveRuntime(options);
  let visual = null, resultChannel = null, disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    resultChannel?.dispose();
    try { visual?.dispose(); } finally { technical.dispose(); }
  }
  try {
    resultChannel = results === false ? null : createResultChannel(technical.data, results, () => disposed);
    visual = ui === false ? null : createInteractiveLessonUI(ui);
  } catch (error) {
    dispose();
    throw error;
  }
  return { data: technical.data, realtime: technical.realtime, ui: visual, results: resultChannel, dispose };
}

function createResultChannel(data, { queueKey, toPayload, submit = data?.submitResult,
  storage, isOnline, onSaved, onFailure, retryOnOnline = true,
  acceptsReceipt = receipt => receipt === true || receipt?.ok === true,
  events = globalThis.window } = {}, isDisposed) {
  if (typeof queueKey !== 'string' || !queueKey.trim() || typeof toPayload !== 'function' ||
      typeof submit !== 'function' || typeof acceptsReceipt !== 'function' || typeof data?.createResultQueue !== 'function') {
    throw new TypeError('Results require a dedicated queueKey, a payload mapper, and a result provider');
  }
  const queue = data.createResultQueue({ format: 'nested', key: queueKey, isOnline,
    getItem: storage?.getItem?.bind(storage), setItem: storage?.setItem?.bind(storage) });
  const confirmed = new Set();
  let active = Promise.resolve(), listening = false;
  const requireActive = () => { if (isDisposed()) throw new Error('Lesson runtime is disposed'); };
  function notify(callback, ...args) {
    // Observers run independently, so a callback may itself enqueue a result.
    void Promise.resolve().then(() => callback?.(...args)).catch(() => {});
  }
  // Serialize flushes so an online retry cannot submit the same pending event
  // concurrently with the submit button. The server still deduplicates eventId.
  function retryPending() {
    requireActive();
    const current = active.then(() => {
      requireActive();
      return queue.flush({
        submit: async payload => {
          requireActive();
          const receipt = await submit(payload);
          if (receipt?.ok === false || receipt?.saved === false || receipt?.success === false ||
              (receipt?.eventId != null && receipt.eventId !== payload.eventId) ||
              await acceptsReceipt(receipt) !== true) {
            throw new Error('Result provider did not confirm delivery');
          }
          return receipt;
        },
        onSaved: ({ payload }, receipt) => {
          confirmed.add(payload.eventId);
          if (confirmed.size > 200) confirmed.delete(confirmed.values().next().value);
          if (!isDisposed()) notify(onSaved, payload.eventId, receipt);
        },
        onFailure: ({ payload }, error) => {
          if (!isDisposed()) notify(onFailure, payload.eventId, error);
        }
      });
    });
    active = current.catch(() => {});
    return current;
  }
  const whenOnline = () => { if (!isDisposed()) void retryPending().catch(() => {}); };
  function listen() {
    if (!listening && retryOnOnline && events?.addEventListener) {
      events.addEventListener('online', whenOnline);
      listening = true;
    }
  }
  // Existing queued results are retried only once the page explicitly resumes
  // its result session (typically after sign-in), never merely on page load.
  function resume() {
    requireActive();
    listen();
    return retryPending();
  }
  function dispose() {
    if (!listening) return;
    events.removeEventListener('online', whenOnline);
    listening = false;
  }
  async function save(result, context) {
    requireActive();
    const payload = await toPayload(result, context);
    requireActive();
    if (!payload || Array.isArray(payload) || typeof payload.eventId !== 'string' || !payload.eventId.trim()) {
      throw new TypeError('The result payload must include a stable eventId');
    }
    const { eventId } = payload;
    if (!confirmed.has(eventId)) {
      queue.queue(payload);
      await resume();
    }
    return { eventId, status: confirmed.has(eventId) ? 'saved' : 'queued' };
  }
  return { submit: save, resume, retryPending, pendingCount: () => queue.read().length, dispose };
}
