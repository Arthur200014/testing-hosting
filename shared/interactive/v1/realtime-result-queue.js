// Keeps the historical flat `{...payload, _playerKey}` queue used by correct.html.
export function createRealtimeResultQueue({ key, limit = 20 }) {
  const read = () => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(value) ? value : [];
    } catch { return []; }
  };
  const write = items => localStorage.setItem(key, JSON.stringify(items.slice(-limit)));
  return {
    read,
    queue(payload, playerKey = '') {
      const item = { ...payload, _playerKey: playerKey || payload._playerKey || '' };
      const items = read(), index = items.findIndex(entry => entry?.eventId === item.eventId);
      if (index >= 0) items[index] = item;
      else items.push(item);
      write(items);
    },
    remove(eventId) { write(read().filter(item => item?.eventId !== eventId)); }
  };
}

// Compatibility adapter for legacy nested `{payload, playerKey}` result queues.
// Injected storage functions preserve each page's safeGet/safeSet behavior.
export function createRealtimeNestedResultQueue({ key, getItem = k => localStorage.getItem(k),
  setItem = (k, value) => localStorage.setItem(k, value), isOnline = () => navigator.onLine }) {
  if (!key) throw new TypeError('key is required');
  const read = () => { try { const items = JSON.parse(getItem(key) || '[]'); return Array.isArray(items) ? items : []; } catch { return []; } };
  const write = items => setItem(key, JSON.stringify(items));
  const queue = (payload, playerKey = '') => {
    const items = read();
    if (!items.some(item => item?.payload?.eventId === payload.eventId)) {
      items.push({ payload, playerKey });
      write(items);
    }
  };
  const remove = eventId => write(read().filter(item => item?.payload?.eventId !== eventId));
  const flush = async ({ submit, onSaved, onFailure } = {}) => {
    if (!isOnline() || typeof submit !== 'function') return;
    for (const item of read()) {
      try { const receipt = await submit(item.payload); remove(item.payload.eventId); await onSaved?.(item, receipt); }
      catch (error) { await onFailure?.(item, error); }
    }
  };
  return { read, write, queue, remove, flush };
}

// Acknowledgement and retry layer shared by collaborative and personal tests.
export function createResultChannel(data, { queueKey, toPayload, submit = data?.submitResult,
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
