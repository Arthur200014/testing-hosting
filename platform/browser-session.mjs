// Persistent browser credentials stay in an HttpOnly cookie. Access tokens remain in memory.
export function createBrowserSession(apiOrigin, role) {
  const enabled = apiOrigin === location.origin;
  let current = null, pending = null, timer, renewAt = 0, version = 0;
  let onRenew = () => {}, onEnd = () => {}, onUnavailable = () => {};
  const path = apiOrigin + '/api/v1/' + role + '-sessions/';
  function schedule(delay) {
    clearTimeout(timer);
    const expected = version;
    timer = setTimeout(() => restore().catch(() => {
      if (version === expected) schedule(30000);
    }), delay);
  }
  function accept(session) {
    current = session;
    if (enabled) {
      const now = Date.now();
      const remaining = new Date(session.expiresAt).getTime() - now;
      const delay = Math.max(1000, remaining - Math.min(30000, remaining * 0.15));
      renewAt = now + delay;
      schedule(delay);
    }
  }
  function stop() {
    version++;
    clearTimeout(timer);
    current = null;
    pending = null;
  }
  function account(session) {
    return role === 'teacher'
      ? [session.teacherId, session.workspaceId, session.workspaceRole].join('/')
      : [session.student?.id, session.student?.workspaceId].join('/');
  }
  async function readCurrent() {
    const response = await fetch(path + 'current', {credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(10000)});
    if (!response.ok && response.status !== 401) throw new Error('Не удалось восстановить вход. Повторите попытку.');
    return response.status === 204 || response.status === 401 ? null : response.json();
  }
  // An optional UI capability check must not end a working bearer-session login
  // just because the browser did not keep its persistent cookie.
  async function previewCurrent() {
    if(!enabled || !current) return null;
    const expected=current;
    try {
      const restored=await readCurrent();
      return current===expected && restored && account(restored)===account(expected)?restored:null;
    } catch {return null;}
  }
  function restore() {
    if (!enabled) return Promise.resolve(null);
    if (pending) return pending;
    const expected = version;
    const operation = readCurrent()
      .then(session => {
        if (version !== expected) return null;
        if (session && current && account(session) !== account(current)) {
          stop();
          onEnd();
          return null;
        }
        if (session) { accept(session); onRenew(session); }
        else if (current) { stop(); onEnd(); }
        return session;
      }).catch(error => {
        if(version===expected) onUnavailable();
        throw error;
      }).finally(() => { if (pending === operation) pending = null; });
    pending = operation;
    return operation;
  }
  async function fresh() {
    if (enabled && current && Date.now() >= renewAt) await restore();
  }
  function watch(renew, end, unavailable = () => {}) { onRenew = renew; onEnd = end; onUnavailable = unavailable; }
  return {enabled, accept, stop, restore, previewCurrent, fresh, watch};
}

// Keep the sign-in form hidden until the server confirms there is no session.
export function startCabinetSession(browserSession, {loading, status, retry, login, enter}) {
  async function start() {
    retry.hidden = true;
    status.textContent = 'Открываем кабинет…';
    let session;
    try {
      session = await browserSession.restore();
    } catch {
      status.textContent = 'Не удалось проверить вход. Повторите попытку.';
      retry.hidden = false;
      return;
    }
    if (!session) login.hidden = false;
    else await enter(session);
    loading.hidden = true;
  }
  retry.addEventListener('click', start);
  return start();
}
