import { createHomeworkApi } from './homework-transport.js';

const PROGRAM = 'OGE_MATH';
const STORAGE_PREFIX = 'oge-homework-attempt:v1';
const OGE_LOGIN_KEY = 'ogeHomeworkStudentCode';
const LEGACY_BASELINE_KEY = 'ogeHomeworkLegacyProfile';
const LEGACY_EXIT_KEY = 'ogeHomeworkLegacyExit';
const LEGACY_KEYS = ['egeStudentCode','egeStudentId','egeStudentName'];
const REJECTED_LOGIN = 'student-credential-rejected';
const MONTH = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit',
});
const localLocks = new Map();
const fail = message => new Error(message);
const token = value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
const inviteCode = value => token(value).toUpperCase();
function rejectedLogin(message) { return Object.assign(fail(message),{code:REJECTED_LOGIN}); }
export function isRejectedOgeHomeworkLogin(error) { return error?.code===REJECTED_LOGIN; }

export function createOgeHomeworkLoginMemory(storage) {
  let store=storage;
  if (store===undefined) { try { store=globalThis.localStorage; } catch {} }
  function hint(key) { try { return token(store?.getItem(key)); } catch { return ''; } }
  function read(key) { return inviteCode(hint(key)); }
  function put(key,value) { try { store?.setItem(key,value); } catch {} }
  function remove(key) { try { store?.removeItem(key); } catch {} }
  // Old forms sometimes fill the local ID field with the code itself before
  // verification. Only record a non-credential identifier as a comparison hint.
  function legacyProfile() {
    const code=read(LEGACY_KEYS[0]),id=hint(LEGACY_KEYS[1]);
    return code && id && inviteCode(id)!==code ? 'id:'+id : 'unknown';
  }
  return {
    saved() {
      const current=read(OGE_LOGIN_KEY),legacy=read(LEGACY_KEYS[0]),profile=legacyProfile();
      const last=hint(LEGACY_BASELINE_KEY),exited=hint(LEGACY_EXIT_KEY);
      const legacyIsNew=profile!=='unknown' && last && profile!==last;
      if (current && !legacyIsNew) return current;
      if (legacy && (!exited || (profile!=='unknown' && profile!==exited))) return legacy;
      return current;
    },
    remember(value) {
      const code=inviteCode(value);
      if (!code) return;
      put(OGE_LOGIN_KEY,code);
      put(LEGACY_BASELINE_KEY,legacyProfile());
      remove(LEGACY_EXIT_KEY);
    },
    discardRejected(value) {
      if (value && read(OGE_LOGIN_KEY)===inviteCode(value)) remove(OGE_LOGIN_KEY);
    },
    forgetVerified(value) {
      const code=inviteCode(value);
      if (!code) return;
      if (read(OGE_LOGIN_KEY)===code) remove(OGE_LOGIN_KEY);
      // The old OGE and EGE forms share these keys. Do not remove another pupil.
      if (read(LEGACY_KEYS[0])===code) LEGACY_KEYS.forEach(remove);
      put(LEGACY_EXIT_KEY,legacyProfile());
      remove(LEGACY_BASELINE_KEY);
    },
  };
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);

function bodies(value) {
  return [value, value?.result, value?.data, value?.result?.data, value?.data?.result,
    value?.student, value?.result?.student, value?.data?.student].filter(object);
}
function denied(records) {
  return records.some(r=>r.ok===false || r.success===false || r.valid===false || Boolean(r.error));
}
function agreed(records, key, expected, required = false) {
  const values = records.filter(r=>own(r,key)).map(r=>token(r[key]));
  return (!required || values.length > 0) && values.every(value=>value === expected);
}
// GAS status sometimes labels the exact OGE row with its default EGE
// program even when the query explicitly sends OGE_MATH. Only the read path
// accepts this alias, with matching echoed student + OGE assignment and after
// independent OGE invite validation; no label fallback for auth or writes.
function isBoundStatus(records, id, assignmentId, legacy = false) {
  const hasScope = agreed(records,'studentId',id,true) && agreed(records,'assignmentId',assignmentId,true);
  if (agreed(records,'programId',PROGRAM,!legacy) && (hasScope ||
      (legacy && agreed(records,'studentId',id) && agreed(records,'assignmentId',assignmentId)))) return true;
  return hasScope && /^HW-OGE\d{2}-/.test(assignmentId) && agreed(records,'programId','EGE_MATH',true);
}
// Strict initial and renewed verification for native and historic homework.
// A cached code is only an input for this fresh scoped lookup, not an identity.
export async function verifyOgeHomeworkStudent({code,jsonp}) {
  const invite=token(code).toUpperCase();
  if (!invite) throw fail('Введите код ученика.');
  let response;
  try { response=await jsonp({action:'validateStudent',code:invite,programId:PROGRAM}); }
  catch (error) {
    if (isRejectedOgeHomeworkLogin(error)) throw rejectedLogin('Код ученика больше не подтверждается. Введи действующий код.');
    throw fail('Не удалось подтвердить код ученика. Проверь подключение и попробуй снова.');
  }
  const forms=bodies(response);
  if (forms.some(r=>r.valid===false || r.active===false ||
      (own(r,'role') && !['student','pupil','ученик'].includes(token(r.role).toLowerCase()))))
    throw rejectedLogin('Для этой работы нужен действующий код ученика программы ОГЭ.');
  const id=token(forms.find(r=>token(r.studentId))?.studentId);
  if (!forms.some(r=>r.ok===true) || denied(forms) || !id || id===invite || !agreed(forms,'studentId',id,true))
    throw fail('Не удалось подтвердить код ученика.');
  if (!agreed(forms,'programId',PROGRAM,true))
    throw rejectedLogin('Для этой работы нужен действующий код ученика программы ОГЭ.');
  const name=token(forms.find(r=>token(r.studentName || r.name))?.studentName
    ?? forms.find(r=>token(r.name))?.name) || 'Ученик';
  return {id,name};
}
function monthAt(ms) {
  const parts = MONTH.formatToParts(ms);
  return parts.find(p=>p.type==='year').value + '-' + parts.find(p=>p.type==='month').value;
}
function score(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim()==='') return undefined;
  const n = Number(String(value).replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : undefined;
}
function counts(value) {
  const { correctCount, totalCount, durationSeconds } = value || {};
  if (!Number.isInteger(totalCount) || totalCount < 1 || totalCount > 10000
      || !Number.isInteger(correctCount) || correctCount < 0 || correctCount > totalCount
      || !Number.isInteger(durationSeconds) || durationSeconds < 0 || durationSeconds > 86400) {
    throw fail('Не удалось проверить результат попытки.');
  }
  return { correctCount, totalCount, durationSeconds };
}
function isEventId(value) { return /^[A-Za-z0-9._:-]{1,140}$/.test(token(value)); }
async function boundedHomeworkFetch(url, options) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),30000);
  try {
    const response=await globalThis.fetch(url,{...options,signal:controller.signal});
    const body=await response.text();
    return {ok:response.ok,status:response.status,text:async()=>body};
  } finally {clearTimeout(timer);}
}
async function withLock(key, locks, action) {
  let release;
  const current = new Promise(resolve=>{ release=resolve; });
  const previous = localLocks.get(key);
  localLocks.set(key,current);
  try {
    await previous;
    return await (locks?.request ? locks.request(key,{mode:'exclusive'},action) : action());
  } finally {
    release();
    if (localLocks.get(key)===current) localLocks.delete(key);
  }
}

/**
 * GAS returns the status of the student's latest exact assignment. A retry of
 * submitHomework isn't reliably idempotent on GAS, so check the bound status
 * before every POST and never enqueue a send-on-exit. Web Locks serialize tabs
 * of one origin; neither this nor a stable event ID prevents two devices from
 * racing on the legacy endpoint.
 */
export function createOgeHomeworkSession({
  homeworkId, number, topicName, homeworkName, homeworkUrl,
  api = createHomeworkApi({fetchImpl: boundedHomeworkFetch,documentRef: globalThis.document ? {
    // JSONP needs the real document. The caller owns visible status messages
    // and no background retry is scheduled by this form.
    head: globalThis.document.head, createElement: globalThis.document.createElement.bind(globalThis.document),
  } : undefined}),
  storage, migratedCompletedAt, now = Date.now, uuid = () => globalThis.crypto.randomUUID(), locks = globalThis.navigator?.locks,
} = {}) {
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(homeworkId || '') || !Number.isInteger(number) || number < 1 || number > 19) {
    throw new TypeError('Invalid OGE homework configuration');
  }
  let identity=null, code='', epoch=0;
  let store=storage;
  if (store === undefined) { try { store=globalThis.localStorage; } catch {} }
  let activeSubmit=null;
  function reset() {
    identity=null; code=''; epoch+=1; activeSubmit=null;
  }
  function scope(id,month) { return [STORAGE_PREFIX,PROGRAM,homeworkId,encodeURIComponent(id),month].join(':'); }
  function read(key) {
    let v;
    try {
      if (!store?.getItem || !store?.setItem) throw new Error();
      const raw=store.getItem(key);
      if (raw===null) return null;
      v=JSON.parse(raw);
    } catch {
      throw fail('Не удалось прочитать локальную попытку. Проверьте доступ к хранилищу браузера.');
    }
    try {
      if (!object(v) || !isEventId(v.eventId) || !Number.isFinite(Date.parse(v.completedAt))
          || !['pending','saved','previous'].includes(v.state)) throw new Error();
      counts(v);
    } catch {
      throw fail('Сохранённая попытка повреждена. Не отправляйте новую, пока не проверите статус с преподавателем.');
    }
    return v;
  }
  function write(key,v) {
    try {
      const raw=JSON.stringify(v);
      store.setItem(key,raw);
      if (store.getItem(key)!==raw) throw new Error();
    } catch {
      throw fail('Не удалось сохранить попытку в браузере. Включите локальное хранилище и повторите.');
    }
  }
  function verified() {
    if (!identity || !code) throw fail('Сначала подтвердите код ученика.');
    return { ...identity, code, epoch, month:monthAt(now()) };
  }
  function current(auth) {
    if (auth.epoch!==epoch || auth.id!==identity?.id)
      throw fail('Вход изменился. Войдите заново и проверьте статус работы.');
    if (auth.month!==monthAt(now()))
      throw fail('Начался новый месяц по московскому времени. Войдите заново и проверьте статус работы.');
  }
  function lookup(invite) { return verifyOgeHomeworkStudent({code:invite,jsonp:params=>api.jsonp(params)}); }
  async function authenticate(rawCode) {
    reset();
    const version=epoch, normalized=token(rawCode).toUpperCase();
    const found=await lookup(normalized);
    if (version!==epoch) throw fail('Вход изменился. Войдите заново.');
    identity=found;
    code=normalized;
    return { ...found };
  }
  function credentials(auth) {
    return {programId:PROGRAM,studentId:auth.id,studentCode:auth.code,assignmentId:homeworkId};
  }
  async function status(auth) {
    let response;
    try { response=await api.jsonp({action:'checkHomeworkSubmission',...credentials(auth)}); }
    catch { throw fail('Не удалось проверить, сдана ли работа. Попробуйте ещё раз.'); }
    current(auth);
    const forms=bodies(response);
    if (denied(forms) || !forms.some(r=>r.ok===true) || !isBoundStatus(forms,auth.id,homeworkId)) {
      throw fail('Сервер вернул статус для другой работы или ученика. Повторите проверку.');
    }
    const states=forms.filter(x=>typeof x.submitted==='boolean').map(x=>x.submitted);
    if (!states.length || states.some(state=>state!==states[0]))
      throw fail('Сервер не подтвердил статус работы. Повторите проверку.');
    const percent=states[0] ? forms.map(r=>score(r.scorePercent)).find(v=>v!==undefined) : undefined;
    const eventId=states[0] ? forms.map(r=>r.eventId || r.submissionEventId || r.homeworkEventId).find(isEventId) : undefined;
    return {submitted:states[0],...(percent===undefined?{}:{scorePercent:percent}),...(eventId===undefined?{}:{eventId:token(eventId)})};
  }
  function pending() {
    if (!identity) return null;
    const record=read(scope(identity.id,monthAt(now())));
    return record?.state==='pending' ? counts(record) : null;
  }
  async function check() {
    const auth=verified(), key=scope(auth.id,auth.month);
    return withLock(key,locks,async()=>{
      current(auth);
      const value=await status(auth);
      const record=read(key);
      if (record?.state!=='pending' && record && !value.submitted)
        throw fail('Сервер пока не подтверждает ранее сохранённую сдачу. Повторить отправку нельзя.');
      if (record?.state==='pending' && value.submitted) write(key,{...record,state:'previous'});
      return value;
    });
  }
  function reconcile(value,record,key) {
    // Match the exact persisted event before attributing the pupil's answers
    // and worked solutions to a recovered receipt.
    const same=record.state==='pending' && value.eventId===record.eventId;
    if (record.state==='pending') write(key,{...record,state:same?'saved':'previous'});
    const percent=value.scorePercent??(same?Math.round(100*record.correctCount/record.totalCount):undefined);
    return {outcome:same?'saved':'previous',...(percent===undefined?{}:{scorePercent:percent}),
      ...(value.eventId===undefined?{}:{eventId:value.eventId})};
  }
  async function perform(values,auth,key) {
    current(auth);
    let record=read(key);
    if (!record) {
      const freshId=uuid();
      if (!isEventId(freshId)) throw fail('Не удалось создать номер попытки.');
      const currentTime=now(), migratedTime=Date.parse(migratedCompletedAt);
      const completedAt=Number.isFinite(migratedTime) && migratedTime<=currentTime && monthAt(migratedTime)===auth.month
        ? migratedTime : currentTime;
      record={...counts(values),eventId:freshId,completedAt:new Date(completedAt).toISOString(),state:'pending'};
      // Storage first: no POST when the event identity cannot survive a reload.
      write(key,record);
    }
    current(auth);
    const refreshed=await lookup(auth.code);
    current(auth);
    if (refreshed.id!==auth.id) throw fail('Код больше не принадлежит этому ученику. Войдите заново.');
    const before=await status(auth);
    if (before.submitted) return reconcile(before,record,key);
    if (record.state!=='pending') throw fail('Сервер пока не подтверждает ранее сохранённую сдачу. Повторить отправку нельзя.');
    current(auth);
    const scorePercent=Math.round(100*record.correctCount/record.totalCount);
    const payload={action:'submitHomework',...credentials(auth),eventId:record.eventId,
      taskNumber:number,topicId:`oge-task-${String(number).padStart(2,'0')}`,topicName,
      homeworkName,homeworkUrl,correctCount:record.correctCount,totalCount:record.totalCount,
      scorePercent,durationSeconds:record.durationSeconds,completedAt:record.completedAt,schemaVersion:1};
    let response;
    try { response=await api.submitResult(payload); }
    catch (error) {
      // This explicit provider rejection is not an ambiguous network result.
      // Keep the original attempt available after the teacher assigns it.
      if (/^Не найдено назначение этого ДЗ/i.test(error?.message||'')) {
        throw Object.assign(
          fail('Эта работа ещё не назначена. Попроси преподавателя назначить именно её. Попытка сохранена.'),
          {code:'HOMEWORK_NOT_ASSIGNED'}
        );
      }
      // A server-side duplicate may not carry saved:true. Only a separate,
      // strongly scoped status can confirm a previous submission.
      let observed;
      try { observed=await status(auth); } catch {}
      if (observed?.submitted) {
        current(auth);
        return reconcile(observed,record,key);
      }
      throw fail('Сервер не подтвердил запись. Попытка сохранена в браузере; проверьте статус или повторите отправку.');
    }
    current(auth);
    const receipts=bodies(response);
    const saved=receipts.find(r=>r.ok===true && r.saved===true);
    const earlier=receipts.some(r=>r.alreadySubmitted===true);
    if (denied(receipts) || (!saved&&!earlier) || !agreed(receipts,'studentId',auth.id) || !agreed(receipts,'programId',PROGRAM)
        || !agreed(receipts,'assignmentId',homeworkId) || (!earlier&&!agreed(receipts,'eventId',record.eventId))) {
      throw fail('Ответ сервера не соответствует попытке. Результат в браузере сохранён для проверки.');
    }
    if (!earlier && agreed(receipts,'assignmentId',homeworkId,true) && agreed(receipts,'eventId',record.eventId,true)) {
      write(key,{...record,state:'saved'});
      return {outcome:'saved',scorePercent:score(saved.scorePercent)??scorePercent,eventId:record.eventId};
    }
    // Older GAS responses can confirm `saved` but omit the event id. A bound
    // readback is necessary; don't attribute another submission's score to ours.
    const after=await status(auth);
    if (!after.submitted) throw fail('Запись пока не подтверждена сервером. Попытка сохранена в браузере.');
    const same=!earlier && after.eventId===record.eventId;
    write(key,{...record,state:same?'saved':'previous'});
    return {outcome:same?'saved':'previous',
      ...(same?{scorePercent:after.scorePercent??scorePercent}:after.scorePercent===undefined?{}:{scorePercent:after.scorePercent}),
      ...(after.eventId===undefined?{}:{eventId:after.eventId})};
  }
  function submit(values) {
    let auth;
    try { auth=verified(); } catch(error) { return Promise.reject(error); }
    if (activeSubmit?.epoch===auth.epoch) return activeSubmit.promise;
    const key=scope(auth.id,auth.month);
    const promise=withLock(key,locks,()=>perform(values,auth,key));
    const operation={epoch:auth.epoch,promise};
    activeSubmit=operation;
    promise.finally(()=>{if(activeSubmit===operation)activeSubmit=null;}).catch(()=>{});
    return promise;
  }
  return Object.freeze({authenticate,check,submit,pending,reset});
}
