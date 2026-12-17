'use strict';

const HOST = '127.0.0.1';
const ids = {
  panel:'tas-call-panel', join:'tas-call-join', mic:'tas-call-mic', camera:'tas-call-camera',
  leave:'tas-call-leave', video:'tas-call-remote-video', audio:'tas-call-remote-audio',
  board:'tas-lesson-board'
};
const duration = 20_000;
const mediaJwt = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
let stage = 'INPUT';
const codes = {
  ORIGIN_SHAPE:'INPUT_REJECTED', NOT_PRIVATE_LOOPBACK:'INPUT_REJECTED',
  PRIVATE_STAND_REQUIRED:'INPUT_REJECTED', INPUT_LIMIT:'INPUT_REJECTED',
  UNEXPECTED_FIXTURE_SCOPE:'INPUT_REJECTED', BOARD_SCOPE_MISMATCH:'BOARD_SCOPE',
  ROLE_CREDENTIAL_SHAPE:'INPUT_REJECTED', UI_FIXTURE_NOT_FOUND:'UI_ASSET_HTTP',
  FIXTURE_DID_NOT_MOUNT:'UI_BOOTSTRAP_REJECTED', BOARD_PAGE_RELOADED:'BOARD_SCOPE', LESSON_NAVIGATED:'BOARD_SCOPE',
  JOIN_HTTP_STATUS:'CALL_HTTP_REJECTED', CREATE_HTTP_STATUS:'CALL_HTTP_REJECTED',
  TEACHER_JOIN_HTTP_STATUS:'CALL_HTTP_REJECTED', TEACHER_JOIN_SCOPE:'CALL_SCOPE',
  CREATE_LESSON_SCOPE:'CALL_SCOPE', MEDIA_CREDENTIAL_SHAPE:'MEDIA_CREDENTIAL', TEACHER_MEDIA_TOKEN:'MEDIA_CREDENTIAL',
  ROLE_CONTEXTS_NOT_SEPARATE:'CALL_SCOPE', MEDIA_ROLE_CONFLATION:'MEDIA_CREDENTIAL',
  CAPTURE_STARTED_WITHOUT_CLICK:'CAPTURE_POLICY', NO_BROWSER_CAPTURE_REQUEST:'CAPTURE_POLICY',
  UNSUPPORTED_ADMIN_CONTROL:'ADMIN_CAPABILITY', PERSISTENT_CREDENTIAL_RISK:'STORAGE_POLICY',
  PAGE_EXCEPTION:'PAGE_EXCEPTION', UNEXPECTED_UNAVAILABLE_METHOD:'UNAVAILABLE_NOT_EXERCISED',
  FIXTURE_UNAVAILABLE_NOT_EXERCISED:'UNAVAILABLE_NOT_EXERCISED',
  FIXTURE_UNAVAILABLE_DUPLICATED:'UNAVAILABLE_NOT_EXERCISED'
};
class CheckFailure extends Error {
  constructor(code) { super(); this.code = codes[code] || 'UI_ASSERTION'; }
}
class StageFailure extends Error {
  constructor(stage, code) { super(); this.stage = stage; this.code = code; }
}
function requireCheck(ok, safeCode) { if (!ok) throw new CheckFailure(safeCode); }
function failAt(where, error) {
  if (error instanceof StageFailure) return error;
  const code = error instanceof CheckFailure ? error.code
    : error?.name === 'TimeoutError' ? 'TIMEOUT'
    : where === 'INPUT' ? 'INPUT_REJECTED'
    : where === 'BROWSER' || where === 'BROWSER_TEARDOWN' ? 'BROWSER_EXEC'
    : 'UI_ASSERTION';
  return new StageFailure(where,code);
}
async function at(where, action) {
  try { return await action(); } catch (error) { throw failAt(where,error); }
}
// Arm response observers before the user's click. A rejected observer is held
// privately until its own awaited phase so it cannot bypass the final receipt.
function observe(promise) {
  return promise.then(value=>({value}), error=>({error}));
}
async function take(observer) {
  const reply=await observer;
  if ('error' in reply) throw reply.error;
  return reply.value;
}
function originOnly(value, scheme) {
  requireCheck(typeof value === 'string', 'ORIGIN_SHAPE');
  const u = new URL(value);
  requireCheck(u.protocol === scheme && u.hostname === HOST && /^[0-9]{4,5}$/.test(u.port)
    && Number(u.port) >= 1024 && Number(u.port) <= 65535 && !u.username && !u.password
    && u.pathname === '/' && !u.search && !u.hash, 'NOT_PRIVATE_LOOPBACK');
  return u;
}
async function readInput() {
  requireCheck(process.env.SA08_HOSTED_LOOPBACK === '1' &&
    process.env.TAS_SA08_REAL_LOOPBACK_LIVEKIT_UI === '1' &&
    process.env.TAS_SA08_LIVEKIT_PRIVATE_STAND === '1' && !process.stdin.isTTY, 'PRIVATE_STAND_REQUIRED');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    requireCheck(bytes <= 16384, 'INPUT_LIMIT');
    chunks.push(chunk);
  }
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const origin = originOnly(input.origin, 'http:');
  const service = originOnly(input.service, 'ws:');
  requireCheck(origin.port !== service.port && service.port === process.env.TAS_SA08_LIVEKIT_PORT &&
    uuid.test(input.lessonId), 'UNEXPECTED_FIXTURE_SCOPE');
  requireCheck(input.boardKey === 'lesson-' + input.lessonId.replaceAll('-', '').toLowerCase(), 'BOARD_SCOPE_MISMATCH');
  const bearerOK = k => typeof input[k] === 'string' && input[k].length <= 4096 && mediaJwt.test(input[k]);
  requireCheck(bearerOK('teacherBearer') && bearerOK('pupilBearer') &&
    input.teacherBearer !== input.pupilBearer, 'ROLE_CREDENTIAL_SHAPE');
  return {...input, origin, service};
}
function installInstrumentation() {
  const pcs = [];
  const localChanges = { webStorage:0, indexedDbOpen:0, cachesOpen:0 };
  const pageMarker = performance.timeOrigin;
  let captureCalls = 0;
  if (navigator.mediaDevices?.getUserMedia) {
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (...args) => { captureCalls++; return capture(...args); };
  }
  window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
    construct(target, args, newTarget) {
      const pc = Reflect.construct(target, args, newTarget);
      pcs.push(pc);
      return pc;
    }
  });
  const storageWrite = Storage.prototype.setItem;
  Storage.prototype.setItem = function(...args) {
    localChanges.webStorage++;
    return storageWrite.apply(this, args);
  };
  if (typeof IDBFactory !== 'undefined') {
    const openDb = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function(...args) {
      localChanges.indexedDbOpen++;
      return openDb.apply(this, args);
    };
  }
  if (typeof CacheStorage !== 'undefined') {
    const openCache = CacheStorage.prototype.open;
    CacheStorage.prototype.open = function(...args) {
      localChanges.cachesOpen++;
      return openCache.apply(this, args);
    };
  }
  const videoCounters = new WeakMap();
  window.sa08UiQa = {
    pageMarker,
    captureCalls:() => captureCalls,
    async media(videoId, audioId) {
      const video = document.querySelector('[data-testid="' + videoId + '"]');
      const audio = document.querySelector('[data-testid="' + audioId + '"]');
      const videoTrack = video?.srcObject?.getVideoTracks?.()[0];
      const audioTrack = audio?.srcObject?.getAudioTracks?.()[0];
      if (!(video instanceof HTMLVideoElement) || !(audio instanceof HTMLAudioElement) ||
          videoTrack?.readyState !== 'live' || audioTrack?.readyState !== 'live' ||
          video.paused || audio.paused || !video.videoWidth || !video.getClientRects().length ||
          getComputedStyle(video).visibility !== 'visible' || video.closest('[hidden]') || video.readyState < 2) return null;
      let observed = videoCounters.get(video);
      if (!observed || observed.track !== videoTrack) {
        observed = { track:videoTrack, frames:0 };
        videoCounters.set(video, observed);
        const record = () => {
          if (videoCounters.get(video) !== observed || !video.isConnected) return;
          observed.frames++;
          video.requestVideoFrameCallback(record);
        };
        video.requestVideoFrameCallback(record);
      }
      let audioPackets = 0, videoPackets = 0;
      for (const pc of pcs) {
        if (pc.connectionState === 'closed') continue;
        for (const r of pc.getReceivers()) {
          if (r.track !== videoTrack && r.track !== audioTrack) continue;
          for (const s of (await r.getStats()).values()) {
            if (s.type !== 'inbound-rtp') continue;
            const packets = s.packetsReceived || 0;
            if (r.track === audioTrack && s.bytesReceived > 0 && s.totalSamplesReceived > 0) {
              audioPackets = Math.max(audioPackets, packets);
            }
            if (r.track === videoTrack && s.bytesReceived > 0 && s.framesDecoded >= 3) {
              videoPackets = Math.max(videoPackets, packets);
            }
          }
        }
      }
      return { renderedFrames:observed.frames, inboundAudioPackets:audioPackets, inboundVideoPackets:videoPackets };
    },
    async audit(tokens) {
      const bank = async o => Array.from({length:o.length}, (_,i) => o.key(i))
          .flatMap(key => [key, o.getItem(key) || '']);
      const cacheNames = typeof caches !== 'undefined' ? await caches.keys() : [];
      const dbs = typeof indexedDB.databases === 'function' ? await indexedDB.databases() : [];
      const exposed = [location.href, document.documentElement.outerHTML, document.cookie, 
        ...(await bank(localStorage)), ...(await bank(sessionStorage)),
        ...cacheNames, ...dbs.map(db => db.name || '')].some(v => tokens.some(t => v.includes(t)));
      return { localChanges, exposed, noCacheOrDb: !cacheNames.length && !dbs.length, pageMarker };
    }
  };
}
async function openRole(browser, input, role, bearer, session) {
  const teacher = role === 'teacher';
  stage = teacher ? 'TEACHER_PAGE' : 'PUPIL_PAGE';
  const ctx = await browser.newContext({
    permissions:['camera','microphone'], serviceWorkers:'block',
    viewport:role === 'teacher' ? {width:1366,height:900} : {width:430,height:860}
  });
  const httpOrigins = new Set([input.origin.origin, 'http://' + input.service.host]);
  await ctx.route('**/*', route =>
    httpOrigins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  if (typeof ctx.routeWebSocket === 'function') {
    await ctx.routeWebSocket('**/*', ws => {
      if (new URL(ws.url()).origin === input.service.origin) ws.connectToServer();
      else ws.close();
    });
  }
  const page = await ctx.newPage();
  const problems = {exceptions:0};
  page.on('pageerror', () => problems.exceptions++);
  await page.addInitScript(installInstrumentation);
  const response = await page.goto(new URL('/__test/sa08-ui/lesson',input.origin).href, { waitUntil:'load', timeout:duration });
  requireCheck(response?.status() === 200, 'UI_FIXTURE_NOT_FOUND');
  stage = teacher ? 'TEACHER_BOOTSTRAP' : 'PUPIL_BOOTSTRAP';
  const mounted = await page.evaluate(({role,lessonId,boardKey,bearer,service,session}) => 
    window.TasSa08Fixture.mount({role,lessonId,boardKey,bearer,service,session}),
    {role,lessonId:input.lessonId,boardKey:input.boardKey,bearer,service:input.service.href,session});
  requireCheck(mounted === true, 'FIXTURE_DID_NOT_MOUNT');
  const marker = await page.evaluate(() => window.sa08UiQa.pageMarker);
  return {ctx,page,role,marker,problems};
}
const by = (a,id) => a.page.getByTestId(ids[id]);
async function state(a, expected) {
  await a.page.waitForFunction(({id, expected}) =>
    expected.includes(document.querySelector('[data-testid="' + id + '"]')?.dataset.callState),
    { id:ids.panel, expected:Array.isArray(expected)?expected:[expected] }, {timeout:duration});
}
async function board(a, key) {
  await by(a,'board').waitFor({state:'visible', timeout:duration});
  await a.page.waitForFunction(({id,key}) =>
    document.querySelector('[data-testid="' + id + '"]')?.dataset.boardKey === key,
    {id:ids.board,key}, {timeout:duration});
  requireCheck(await a.page.evaluate(() => window.sa08UiQa.pageMarker) === a.marker, 'BOARD_PAGE_RELOADED');
}
function responseFor(a, path) {
  return a.page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === path,
    {timeout:duration});
}
async function roomJoin(a, callId) {
  const waiting = observe(responseFor(a,'/__test/sa08/' + a.role + '/sessions/' + callId + '/join'));
  await by(a,'join').click({timeout:duration});
  const response = await take(waiting);
  requireCheck(response.status() === 200 && response.headers()['cache-control'] === 'no-store', 'JOIN_HTTP_STATUS');
  const {token} = await response.json();
  requireCheck(typeof token === 'string' && token.length <= 4096 && mediaJwt.test(token), 'MEDIA_CREDENTIAL_SHAPE');
  return token;
}
async function media(a, after = null) {
  // The pinned Playwright waitForFunction tests the predicate return before
  // awaiting it. A Promise is truthy even when it resolves to false. Await each
  // getStats sample here, including on rejoin and on the post-mute delta checks.
  const timeoutError = new Error();
  timeoutError.name = 'TimeoutError';
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(timeoutError), duration);
  });
  const minimum = { renderedFrames:4, inboundAudioPackets:5, inboundVideoPackets:5 };
  try {
    for (;;) {
      const s = await Promise.race([timeout, a.page.evaluate(({video,audio}) =>
        window.sa08UiQa.media(video,audio), {video:ids.video,audio:ids.audio})]);
      if (s && Object.entries(minimum).every(([key, floor]) =>
        Number.isSafeInteger(s[key]) && s[key] >= floor && s[key] < 1_000_000_000 &&
          (after === null || s[key] >= after[key] + 2))) return s;
      await Promise.race([timeout, new Promise(resolve => setTimeout(resolve, 200))]);
    }
  } finally {
    clearTimeout(timer);
  }
}
async function pressed(a,id,val) {
  await a.page.waitForFunction(({id,val}) =>
    document.querySelector('[data-testid="' + id + '"]')?.getAttribute('aria-pressed') === val,
    {id:ids[id],val:String(val)},{timeout:duration});
}
async function remoteMuted(a,id,val) {
  await a.page.waitForFunction(({id,val}) =>
    document.querySelector('[data-testid="' + id + '"]')?.dataset.callTrackMuted === val,
    {id:ids[id],val:String(val)},{timeout:duration});
}
async function captureCount(a) { return a.page.evaluate(() => window.sa08UiQa.captureCalls()); }
async function enableDevices(a, captureBaseline) {
  await Promise.all([pressed(a,'mic',false),pressed(a,'camera',false)]);
  requireCheck(await captureCount(a) === captureBaseline, 'CAPTURE_STARTED_WITHOUT_CLICK');
  await by(a,'mic').click({timeout:duration});
  await Promise.all([pressed(a,'mic',true),pressed(a,'camera',false)]);
  await by(a,'camera').click({timeout:duration});
  await Promise.all([pressed(a,'camera',true),pressed(a,'mic',true)]);
  requireCheck(await captureCount(a) > captureBaseline, 'NO_BROWSER_CAPTURE_REQUEST');
}
async function hideAdmin(a) {
  // Do not assume the provider can guarantee hard revocation or global end.
  const buttons = a.page.getByRole('button',{name:/Завершить для всех|Отключить ученика|Удалить участника|Отозвать доступ/i});
  for (const control of await buttons.all()) requireCheck(!(await control.isVisible()), 'UNSUPPORTED_ADMIN_CONTROL');
}
async function noRemote(a) {
  await a.page.waitForFunction(({video,audio}) => [video,audio].every(id => {
    const el = document.querySelector('[data-testid="' + id + '"]');
    return !el || !el.srcObject || !el.srcObject.getTracks().some(t => t.readyState === 'live');
  }), {video:ids.video,audio:ids.audio},{timeout:duration});
}
async function audit(a, issued, input) {
  const result = await a.page.evaluate(tokens => window.sa08UiQa.audit(tokens), issued);
  const cookies = await a.ctx.cookies(input.origin.origin);
  requireCheck(result.pageMarker === a.marker, 'LESSON_NAVIGATED');
  requireCheck(!result.exposed && result.noCacheOrDb &&
    Object.values(result.localChanges).every(n => n===0) &&
    cookies.every(c => issued.every(t => !c.value.includes(t))), 'PERSISTENT_CREDENTIAL_RISK');
  requireCheck(a.problems.exceptions === 0, 'PAGE_EXCEPTION');
}
async function run() {
  const input = await readInput();
  stage = 'BROWSER';
  const { chromium } = require(process.env.TAS_SA08_PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({executablePath:process.env.LOCAL_CHROMIUM,headless:true,
    args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required',
      '--disable-background-networking','--no-proxy-server','--no-sandbox','--allow-loopback-in-peer-connection']});
  let receipt, firstFailure;
  try {
    const teacher = await openRole(browser,input,'teacher',input.teacherBearer,undefined);
    stage = 'TEACHER_BOARD';
    await board(teacher,input.boardKey);
    await state(teacher,'idle');
    stage = 'TEACHER_CREATE';
    const create = observe(responseFor(teacher,'/__test/sa08/teacher/lessons/' + input.lessonId + '/sessions'));
    // Listen before click; the widget, not the driver, will POST create and join.
    const teacherJoin = observe(teacher.page.waitForResponse(r => r.request().method() === 'POST' &&
      /^\/__test\/sa08\/teacher\/sessions\/[0-9a-f-]+\/join$/i.test(new URL(r.url()).pathname),{timeout:duration}));
    await by(teacher,'join').click({timeout:duration});
    const created = await take(create);
    requireCheck(created.status() === 200, 'CREATE_HTTP_STATUS');
    const createdBody = await created.json();
    requireCheck(uuid.test(createdBody.id) && createdBody.generation === 1 &&
      createdBody.lessonBoardRoomKey === input.boardKey, 'CREATE_LESSON_SCOPE');
    const session = {id:createdBody.id,generation:createdBody.generation,lessonBoardRoomKey:createdBody.lessonBoardRoomKey};
    stage = 'TEACHER_JOIN';
    const joined = await take(teacherJoin);
    requireCheck(joined.status() === 200 && joined.headers()['cache-control'] === 'no-store', 'TEACHER_JOIN_HTTP_STATUS');
    requireCheck(new URL(joined.url()).pathname === '/__test/sa08/teacher/sessions/' + session.id + '/join', 'TEACHER_JOIN_SCOPE');
    const teacherToken = (await joined.json()).token;
    requireCheck(typeof teacherToken === 'string' && teacherToken.length <= 4096 && mediaJwt.test(teacherToken), 'TEACHER_MEDIA_TOKEN');
    const issued = [teacherToken];
    const credentials = () => [...issued,input.teacherBearer,input.pupilBearer];
    stage = 'TEACHER_CONNECT';
    await state(teacher,'connected');

    const pupil = await openRole(browser,input,'student',input.pupilBearer,session);
    stage = 'PUPIL_BOARD';
    requireCheck(teacher.ctx !== pupil.ctx, 'ROLE_CONTEXTS_NOT_SEPARATE');
    await board(pupil,input.boardKey);
    await state(pupil,'idle');
    stage = 'PUPIL_JOIN';
    const pupilToken = await roomJoin(pupil,session.id);
    requireCheck(pupilToken !== teacherToken, 'MEDIA_ROLE_CONFLATION');
    issued.push(pupilToken);
    stage = 'PUPIL_CONNECT';
    await state(pupil,'connected');
    stage = 'BROWSER_STATE_AUDIT';
    await Promise.all([hideAdmin(teacher),hideAdmin(pupil)]);
    await Promise.all([at('TEACHER_DEVICE_OPT_IN',()=>enableDevices(teacher,0)),
      at('PUPIL_DEVICE_OPT_IN',()=>enableDevices(pupil,0))]);
    const [teacherInitial,pupilInitial] = await Promise.all([at('TEACHER_INITIAL_MEDIA',()=>media(teacher)),
      at('PUPIL_INITIAL_MEDIA',()=>media(pupil))]);
    await Promise.all([audit(teacher,credentials(),input),audit(pupil,credentials(),input)]);

    stage = 'MICROPHONE_MUTE';
    await Promise.all([pressed(teacher,'mic',true),pressed(teacher,'camera',true)]);
    await by(teacher,'mic').click({timeout:duration});
    await Promise.all([pressed(teacher,'mic',false),pressed(teacher,'camera',true),remoteMuted(pupil,'audio',true),remoteMuted(pupil,'video',false)]);
    stage = 'MICROPHONE_RESTORE';
    await by(teacher,'mic').click({timeout:duration});
    await Promise.all([pressed(teacher,'mic',true),pressed(teacher,'camera',true),remoteMuted(pupil,'audio',false)]);
    await media(pupil,await media(pupil));
    stage = 'CAMERA_MUTE';
    await by(teacher,'camera').click({timeout:duration});
    await Promise.all([pressed(teacher,'camera',false),pressed(teacher,'mic',true),remoteMuted(pupil,'video',true),remoteMuted(pupil,'audio',false)]);
    stage = 'CAMERA_RESTORE';
    await by(teacher,'camera').click({timeout:duration});
    await Promise.all([pressed(teacher,'camera',true),pressed(teacher,'mic',true),remoteMuted(pupil,'video',false)]);
    await media(pupil,await media(pupil));

    stage = 'PUPIL_LEAVE';
    await by(pupil,'leave').click({timeout:duration});
    await state(pupil,'left');
    await Promise.all([noRemote(teacher), noRemote(pupil), state(teacher,'connected'),
      board(teacher,input.boardKey),board(pupil,input.boardKey)]);

    stage = 'TRANSIENT_UNAVAILABLE';
    const joinPath = '/__test/sa08/student/sessions/' + session.id + '/join';
    const joinUrl = new URL(joinPath,input.origin).href;
    let simulated=0;
    const unavailable = async route => {
      requireCheck(route.request().method() === 'POST', 'UNEXPECTED_UNAVAILABLE_METHOD');
      simulated++;
      await route.fulfill({status:503,headers:{'cache-control':'no-store'},contentType:'application/json',body:'{}'});
    };
    await pupil.page.route(joinUrl,unavailable);
    const rejected = observe(responseFor(pupil,joinPath));
    await by(pupil,'join').click({timeout:duration});
    requireCheck((await take(rejected)).status() === 503, 'FIXTURE_UNAVAILABLE_NOT_EXERCISED');
    await state(pupil,['error','unavailable']);
    requireCheck(simulated === 1, 'FIXTURE_UNAVAILABLE_DUPLICATED');
    await Promise.all([board(teacher,input.boardKey),board(pupil,input.boardKey),state(teacher,'connected'),noRemote(pupil)]);
    await pupil.page.unroute(joinUrl,unavailable);

    stage = 'PUPIL_REJOIN';
    const pupilCaptureBeforeRejoin = await captureCount(pupil);
    issued.push(await roomJoin(pupil,session.id));
    stage = 'PUPIL_RECONNECT';
    await state(pupil,'connected');
    await at('PUPIL_REJOIN_DEVICE_OPT_IN',()=>enableDevices(pupil,pupilCaptureBeforeRejoin));
    const [teacherRejoin,pupilRejoin] = await Promise.all([at('TEACHER_REJOIN_MEDIA',()=>media(teacher)),
      at('PUPIL_REJOIN_MEDIA',()=>media(pupil))]);
    stage = 'BROWSER_STATE_AUDIT';
    await Promise.all([audit(teacher,credentials(),input),audit(pupil,credentials(),input)]);

    stage = 'CLEAN_LEAVE';
    await by(pupil,'leave').click({timeout:duration});
    await state(pupil,'left');
    await by(teacher,'leave').click({timeout:duration});
    await state(teacher,'left');
    await Promise.all([noRemote(teacher),noRemote(pupil),board(teacher,input.boardKey),board(pupil,input.boardKey),
      audit(teacher,credentials(),input),audit(pupil,credentials(),input)]);
    receipt = {mode:'tas_lesson_call_ui',status:'PASS',contexts:2,initialMedia:true,cleanLeave:true,pupilRejoin:true,
      transientUnavailable:true,sameBoard:true,noPersistentJwt:true,noAutoCapture:true,independentDeviceControls:true,remoteMuteObserved:true,freshMediaAfterRestore:true,
      initialCounters:{teacher:teacherInitial,pupil:pupilInitial},rejoinCounters:{teacher:teacherRejoin,pupil:pupilRejoin}};
  } catch (error) {
    firstFailure = failAt(stage,error);
    throw firstFailure;
  } finally {
    try { await at('BROWSER_TEARDOWN',()=>browser.close()); }
    catch (error) { if (!firstFailure) throw error; }
  }
  process.stdout.write(JSON.stringify(receipt) + '\n');
}
run().catch(error => {
  // Only stages/values selected in this file; never include external exception text.
  const failure = failAt(stage,error);
  process.stdout.write(JSON.stringify({mode:'tas_lesson_call_ui',status:'FAIL',errorCode:failure.code,stage:failure.stage}) + '\n');
  process.exitCode = 1;
});
