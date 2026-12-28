import {DEFAULT_APPEARANCE, normalizeAppearance, sameAppearance, type SyncedAppearance, type TeacherAppearance} from './preferences.js';

export const STORAGE_PREFIX = 'tas.teacher.appearance.v1:';
const STUDENT_STORAGE_PREFIX = 'tas.student.appearance.v1:';
// Accept only the account IDs emitted by the authenticated cabinet owners.
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ZERO_GUID = '00000000-0000-0000-0000-000000000000';
const nonzeroGuid = (value: string) => GUID.test(value) && value !== ZERO_GUID;

export type AppearanceAdapter = Readonly<{
  // Existing authenticated app provides authorization; this module never requests it.
  load(accountId: string, signal: AbortSignal): Promise<unknown>;
}>;
export type AppearanceSnapshot = Readonly<{
  accountBound: boolean;
  appearance: TeacherAppearance;
}>;
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;

export const DEFAULT_SNAPSHOT: AppearanceSnapshot = Object.freeze({
  accountBound: false, appearance: DEFAULT_APPEARANCE,
});

function normalizeAccount(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  if (input.length === 36 && nonzeroGuid(input)) return input.toLowerCase();
  if (input.length !== 81 || !input.startsWith('student/')) return null;
  const [, workspaceId, studentId, ...extra] = input.split('/');
  return extra.length === 0 && workspaceId && studentId && nonzeroGuid(workspaceId) && nonzeroGuid(studentId)
    ? 'student/' + workspaceId.toLowerCase() + '/' + studentId.toLowerCase()
    : null;
}

function accountStorageKey(accountId: string): string {
  return accountId.startsWith('student/')
    ? STUDENT_STORAGE_PREFIX + accountId.slice('student/'.length)
    : STORAGE_PREFIX + accountId;
}

function isCompleteSynced(value: unknown): value is SyncedAppearance {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Record<string, unknown>, v = normalizeAppearance(raw);
  return raw.themeId === v.themeId && raw.fontPairId === v.fontPairId && raw.finish === v.finish;
}

export function createAppearanceStore(storage?: StoragePort) {
  let snapshot = DEFAULT_SNAPSHOT;
  let accountId: string | null = null;
  let changed = 0;
  let epoch = 0;
  const listeners = new Set<() => void>();
  const getStorage = () => storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
  // Safari private mode, invalid JSON and storage restrictions use safe defaults.
  const read = (key: string) => {
    try {
      const raw = getStorage()?.getItem(key);
      return raw && raw.length <= 2048 ? normalizeAppearance(JSON.parse(raw)) : DEFAULT_APPEARANCE;
    } catch { return DEFAULT_APPEARANCE; }
  };
  const publish = (next: AppearanceSnapshot) => {
    if (snapshot.accountBound === next.accountBound && sameAppearance(snapshot.appearance, next.appearance)) return;
    snapshot = next;
    listeners.forEach(fn => fn());
  };
  const syncToDisk = (id: string, appearance: TeacherAppearance) => {
    try { getStorage()?.setItem(accountStorageKey(id), JSON.stringify(appearance)); }
    catch { /* The same choice remains active for the open cabinet. */ }
  };

  const bind = (value: string | null | undefined, adapter?: AppearanceAdapter) => {
    const currentEpoch = ++epoch;
    accountId = normalizeAccount(value);
    const id = accountId;
    changed = 0;
    publish(id ? {accountBound: true, appearance: read(accountStorageKey(id))} : DEFAULT_SNAPSHOT);
    const controller = new AbortController();
    // Student preferences are local-only; the current profile adapter is teacher-scoped.
    if (adapter && id && !id.startsWith('student/')) {
      // Ignore a late read after account change, unmount or a local visual edit.
      Promise.resolve().then(() => !controller.signal.aborted && adapter.load(id, controller.signal)).then(response => {
        if (controller.signal.aborted || currentEpoch !== epoch || id !== accountId || changed || !isCompleteSynced(response)) return;
        const appearance = normalizeAppearance({...response, motion: snapshot.appearance.motion, background: snapshot.appearance.background});
        publish({accountBound: true, appearance});
        syncToDisk(id, appearance);
      }).catch(() => { /* An appearance read cannot block or change usability. */ });
    }
    return () => controller.abort();
  };
  const update = (patch: Partial<TeacherAppearance>) => {
    if (!accountId) return;
    const appearance = normalizeAppearance({...snapshot.appearance, ...patch});
    if (sameAppearance(snapshot.appearance, appearance)) return;
    changed++;
    publish({accountBound: true, appearance});
    syncToDisk(accountId, appearance);
  };
  return {
    get: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    bind,
    update,
  };
}
