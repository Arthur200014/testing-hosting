import {createPlatformData} from './platform-data.js';
import {createResultChannel} from './realtime-result-queue.js';

const LEGACY_KEY = 'egePendingTestResults';

// Shared GAS-backed result flow for single-player games. The game still owns
// its score and payload; this module owns identity, receipts, and old queues.
export function createPersonalGameResults({testId, timeoutMs, callbackNamePrefix, missingCodeError}) {
  if(typeof testId !== 'string' || !testId) throw new TypeError('A testId is required');
  const data = createPlatformData({
    studentAuth:{timeoutMs},
    identity:{
      decode:(_, {studentId,name,code}) => studentId && code ? {studentId,name:name || 'Ученик',code} : null,
      legacyProjection:({studentId,name,code}) => ({egeStudentId:studentId,egeStudentName:name,egeStudentCode:code})
    }
  });
  const readLegacy = () => {
    try {
      const rows = JSON.parse(localStorage.getItem(LEGACY_KEY) || '[]');
      return Array.isArray(rows) ? rows : [];
    } catch { return []; }
  };
  const owns = (row, studentId) => row?.action === 'submitTest' && row.testId === testId &&
    String(row.studentId) === studentId && typeof row.eventId === 'string' && !!row.eventId.trim();

  function moveLegacy(studentId, queueKey) {
    const rows = readLegacy().filter(row => owns(row,studentId));
    if(!rows.length) return;
    const target = data.createResultQueue({key:queueKey});
    // Copy first, then remove only scoped rows from the mixed legacy key.
    // After an interruption the common outbox deduplicates by eventId.
    for(const payload of rows) target.queue(payload);
    const moved = new Set(rows.map(row => row.eventId));
    const retained = readLegacy().filter(row => !(owns(row,studentId) && moved.has(row.eventId)));
    localStorage.setItem(LEGACY_KEY,JSON.stringify(retained));
  }

  let active;
  function close() {
    active?.dispose();
    active = null;
  }

  function open(studentId) {
    close();
    if(typeof studentId !== 'string' || !studentId) throw new TypeError('A studentId is required');
    const queueKey = LEGACY_KEY + ':' + testId + ':' + encodeURIComponent(studentId);
    try { moveLegacy(studentId,queueKey); } catch { /* Leave old rows on storage failure. */ }
    let disposed = false;
    const channel = createResultChannel(data,{
      queueKey,
      toPayload: payload => {
        if(!owns(payload,studentId)) throw new TypeError('Result does not belong to this session');
        return payload;
      }
    },() => disposed);
    active = {
      submit: channel.submit,
      dispose(){ disposed = true; channel.dispose(); }
    };
    void channel.resume().catch(() => {});
    return active;
  }

  function validateStudent(code) {
    return data.studentAuth({
      code, cacheBust:false, callbackNamePrefix,
      timeoutError:() => new Error('Сервер не ответил. Проверьте интернет'),
      networkError:() => new Error('Не удалось связаться с сервером'),
      parseResponse:response => {
        if(response && response.ok !== false && response.success !== false && response.valid !== false){
          const source = response.student || response.data || response.result || response;
          const studentId = source.studentId ?? source.id ?? response.studentId ?? response.id;
          const name = source.studentName ?? source.name ?? response.studentName ?? response.name;
          if(studentId != null && studentId !== '') return {studentId:String(studentId),name:String(name || 'Ученик')};
        }
        throw new Error(response?.error || response?.message || missingCodeError || 'Код ученика не найден');
      }
    });
  }

  return {
    validateStudent,
    loadStudent:data.identity.load,
    saveStudent:(student,code) => data.identity.save({...student,code}),
    clearStudent(){ close(); data.identity.clear(); },
    open,
    close
  };
}
