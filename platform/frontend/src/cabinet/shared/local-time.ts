/** Viewer-local calendar projection for absolute instants. Business dates are separate. */
export const localZone = (() => {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format();
    return zone || 'UTC';
  } catch { return 'UTC'; }
})();
type Instant = string | number | Date;
const formats = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string) {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    formats.set(zone, format);
  }
  return format;
}
export function localDateTime(value: Instant, zone = localZone): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = Object.fromEntries(formatter(zone).formatToParts(date).map(p => [p.type, p.value]));
  return `${parts.year.padStart(4,'0')}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}
export function localDay(value: Instant, zone = localZone): string { return localDateTime(value, zone).slice(0, 10); }
export function localTime(value: Instant, zone = localZone): string { return localDateTime(value, zone).slice(11, 16); }
/** Resolve wall time; reject nonexistent DST time; choose earlier instant in an overlap. */
export function localInstant(wall: string, zone = localZone): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/.exec(wall);
  if (!match) throw new Error('Проверьте дату и время');
  const normalized = `${match[1]}T${match[2]}:${match[3] || '00'}`;
  const base = Date.parse(normalized+'Z');
  if (!Number.isFinite(base) || new Date(base).toISOString().slice(0,19) !== normalized) throw new Error('Проверьте дату и время');
  const offsets = new Set<number>();
  for (let hour=-36; hour<=36; hour+=6) {
    const sample = base + hour*3600000;
    offsets.add(Date.parse(localDateTime(sample, zone)+'Z') - sample);
  }
  const exact = [...offsets].map(offset => base - offset).filter(t => localDateTime(t, zone) === normalized).sort((a,b)=>a-b);
  if (exact.length === 0) throw new Error('Такого местного времени нет. Выберите другое время.');
  return new Date(exact[0]).toISOString();
}
/** A date-only business value is not a UTC instant. Format it without shifting days. */
export function businessDate(value: string): Date { return new Date(`${value.slice(0,10)}T12:00:00Z`); }
