// Calendar projections are read-only: rule occurrences never become Lessons.
export const calendarZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const formatters = new Map();
function parts(value, zone) {
  if (!formatters.has(zone)) formatters.set(zone, new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }));
  return Object.fromEntries(formatters.get(zone).formatToParts(new Date(value)).map(p => [p.type, p.value]));
}
export function calendarDay(value = Date.now(), zone = calendarZone) {
  const p = parts(value, zone);
  return `${p.year}-${p.month}-${p.day}`;
}
export function shiftCalendarDay(day, delta) {
  const value = new Date(day + 'T12:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(+value) || calendarDay(value, 'UTC') !== day) return null;
  value.setUTCDate(value.getUTCDate() + delta);
  return value.toISOString().slice(0, 10);
}
export function calendarTime(value, zone = calendarZone) {
  const p = parts(value, zone);
  return `${p.hour}:${p.minute}`;
}
// Probe the offsets on both sides of a transition and verify the local time.
// A DST gap has no occurrence; a repeated time uses its first occurrence once.
export function localSlotCandidates(day, minute, zone = calendarZone) {
  if (!shiftCalendarDay(day,0)||!Number.isInteger(minute)||minute<0||minute>=1440) return [];
  const wall = Date.parse(day + 'T00:00:00Z') + minute * 60000;
  const matches = [];
  for (const offset of [-36, 0, 36]) {
    const probe = wall + offset * 3600000;
    const p = parts(probe, zone);
    const asUtc = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
    const candidate = wall - (asUtc - probe);
    const actual = parts(candidate, zone);
    if (`${actual.year}-${actual.month}-${actual.day}` === day &&
        Number(actual.hour) * 60 + Number(actual.minute) === minute) matches.push(candidate);
  }
  return [...new Set(matches)].sort((a,b)=>a-b);
}
export function localSlotInstant(day, minute, zone = calendarZone) {
  return localSlotCandidates(day,minute,zone)[0]??null;
}
// Midnight can be skipped during a zone transition. A date boundary is the
// first instant whose local calendar date is at least the requested date.
export function calendarBoundary(day,zone=calendarZone){
  const exact=localSlotInstant(day,0,zone);if(exact!==null)return exact;
  if(!shiftCalendarDay(day,0))return null;
  let low=Date.parse(day+'T00:00:00Z')-36*3600000,high=low+72*3600000;
  while(high-low>1){const mid=Math.floor((low+high)/2);if(calendarDay(mid,zone)<day)low=mid;else high=mid;}
  return high;
}
// One projection per view render: resolve source rows once and share dates
// between the grid, day summary and mini-calendar. Do not retain it across renders.
export function createCalendarProjection(lessons, rules, classes, zone = calendarZone) {
  const saved = [];
  for (const lesson of lessons) {
    const at = Date.parse(lesson.lessonAt);
    if (!Number.isFinite(at)) continue;
    const duration = Math.max(1, ...(lesson.participants || []).map(p => Number(p.durationMinutes) || 60));
    saved.push({kind:'lesson', id:lesson.id, lesson, start:at, end:at + duration * 60000});
  }
  const eligibleClassesByKind = new Map();
  for (const item of classes) {
    if (item.isArchived || item.persistent === false) continue;
    const {kind, id} = item;
    if (!eligibleClassesByKind.has(kind)) eligibleClassesByKind.set(kind, new Map());
    const byId = eligibleClassesByKind.get(kind);
    // Keep the first eligible match, as with the previous find() call.
    if (!byId.has(id)) byId.set(id, item);
  }
  const active = [];
  for (const rule of rules) {
    if (!rule.isActive || (rule.startsOn && rule.endsOn)) continue; // finite applied schedules have real materialized lessons
    const item = eligibleClassesByKind.get(rule.classKind)?.get(rule.classId);
    if (item) active.push({rule, item, slots:new Map()});
  }
  const days = new Map();
  return day => {
    if (days.has(day)) return days.get(day);
    if (!shiftCalendarDay(day, 0)) return [];
    const start = calendarBoundary(day,zone);
    const end = calendarBoundary(shiftCalendarDay(day, 1),zone);
    if(start===null||end===null||end<=start)return [];
    const entries = [];
    const include = entry => {
      if (entry.start < end && entry.end > start) entries.push({...entry, visibleStart: Math.max(entry.start, start)});
    };
    for (const row of saved) include(row);
    for (const {rule, item, slots} of active) {
      // Include adjacent local dates, including a slot continuing from yesterday.
      const first = calendarDay(start - rule.durationMinutes * 60000, rule.timeZoneId);
      const last = calendarDay(end - 1, rule.timeZoneId);
      for (let localDay = first; localDay <= last; localDay = shiftCalendarDay(localDay, 1)) {
        const weekday = new Date(localDay + 'T12:00:00Z').getUTCDay();
        if (!(rule.daysMask & (1 << ((weekday + 6) % 7)))) continue;
        if (!slots.has(localDay)) slots.set(localDay, localSlotInstant(localDay, rule.startMinute, rule.timeZoneId));
        const at = slots.get(localDay);
        if (at !== null && !saved.some(row=>row.start===at &&
          (rule.classKind==='group'?row.lesson.groupClassId:row.lesson.individualClassId)===rule.classId))
          include({kind:'rule', id:rule.id, rule, item, start:at, end:at + rule.durationMinutes * 60000});
      }
    }
    entries.sort((a,b) => a.visibleStart-b.visibleStart || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
    days.set(day, entries);
    return entries;
  };
}

export function calendarEntries(day, lessons, rules, classes, zone = calendarZone) {
  if (!shiftCalendarDay(day, 0)) return [];
  return createCalendarProjection(lessons, rules, classes, zone)(day);
}

export function calendarWeekDays(day) {
  if (!shiftCalendarDay(day, 0)) return [];
  const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
  const monday = shiftCalendarDay(day, -((weekday + 6) % 7));
  return Array.from({length:7}, (_,offset)=>shiftCalendarDay(monday, offset));
}
export function calendarWeek(day, lessons, rules, classes, zone = calendarZone) {
  return calendarWeekDays(day).map(date=>({date, entries:calendarEntries(date, lessons, rules, classes, zone)}));
}

export function shiftCalendarMonth(day, delta) {
  if (!shiftCalendarDay(day,0)) return null;
  const target = new Date(day.slice(0,7)+'-01T12:00:00Z');
  target.setUTCMonth(target.getUTCMonth()+delta);
  const prefix = target.toISOString().slice(0,7);
  target.setUTCMonth(target.getUTCMonth()+1); target.setUTCDate(0);
  return prefix+'-'+String(Math.min(Number(day.slice(8)),target.getUTCDate())).padStart(2,'0');
}
export function calendarMonthDays(day) {
  if (!shiftCalendarDay(day,0)) return [];
  const first = day.slice(0,7)+'-01';
  const start = calendarWeekDays(first)[0];
  const last = shiftCalendarDay(shiftCalendarMonth(first,1),-1);
  const count = Math.round((Date.parse(last+'T12:00Z')-Date.parse(start+'T12:00Z'))/86400000)+1;
  return Array.from({length:Math.ceil(count/7)*7},(_,offset)=>shiftCalendarDay(start,offset));
}
export function calendarMonth(day, lessons, rules, classes, zone = calendarZone) {
  return calendarMonthDays(day).map(date=>({date,entries:calendarEntries(date,lessons,rules,classes,zone)}));
}

// Read-only first slice of period planning. A candidate is not a new Lesson.
export function previewClassPeriod(startDate, endDate, item, lessons, rules) {
  if (!shiftCalendarDay(startDate,0) || !shiftCalendarDay(endDate,0)) throw new Error('Укажите корректные даты.');
  const count=Math.round((Date.parse(endDate+'T12:00Z')-Date.parse(startDate+'T12:00Z'))/86400000)+1;
  if (count<1) throw new Error('Дата окончания должна быть не раньше начала.');
  if (count>31) throw new Error('Для предпросмотра выберите не больше 31 дня.');
  if (!item || item.isArchived || item.persistent===false || !['individual','group'].includes(item.kind)) throw new Error('Класс недоступен для планирования.');
  const active=rules.filter(r=>r.isActive && r.classId===item.id && r.classKind===item.kind);
  const saved=lessons.filter(l=>item.kind==='group'?l.groupClassId===item.id:l.individualClassId===item.id);
  return Array.from({length:count},(_,offset)=>shiftCalendarDay(startDate,offset)).flatMap(day=>
    calendarEntries(day,[],active,[item]).filter(row=>calendarDay(row.start)===day)
      .map(row=>({...row,isScheduled:saved.some(l=>Date.parse(l.lessonAt)===row.start)})));
}

// The reference calendar always displays six full weeks without changing existing month projection semantics.
export function referenceMonthDays(day){const days=calendarMonthDays(day);if(!days.length)return days;return Array.from({length:42},(_,i)=>shiftCalendarDay(days[0],i));}
// Place actual durations on the time axis, clipping overnight occurrences to the visible day.
// Independent overlapping entries occupy lanes and keep separate actions.
export function calendarWeekLayout(day,entries,zone=calendarZone){
  const start=calendarBoundary(day,zone),end=calendarBoundary(shiftCalendarDay(day,1),zone);if(start===null||end===null)return [];
  const minutes=at=>{const [h,m]=calendarTime(at,zone).split(':').map(Number);return h*60+m;};
  const laneEnds=[];const rows=[];
  for(const entry of [...entries].sort((a,b)=>a.visibleStart-b.visibleStart||a.end-b.end)){
    const from=Math.max(start,entry.start),to=Math.min(end,entry.end);if(to<=from)continue;
    const first=minutes(from),last=to===end?1440:minutes(to);const duration=Math.max(15,last>first?last-first:(to-from)/60000);
    let lane=laneEnds.findIndex(t=>t<=from);if(lane<0)lane=laneEnds.length;laneEnds[lane]=to;
    rows.push({...entry,hour:Math.floor(first/60),offset:first%60/60*100,hours:duration/60,lane});
  }
  return rows.map(row=>({...row,lanes:Math.max(1,laneEnds.length)}));
}

// A calendar month includes the visible six-week grid plus one preceding day
// for a saved lesson that overlaps midnight (maximum persisted duration 1440m).
export function calendarMonthReadKey(day) {
  const dates=referenceMonthDays(day);
  if(!dates.length) throw new Error('Invalid calendar date');
  return 'calendarLessons:'+shiftCalendarDay(dates[0],-1)+':'+shiftCalendarDay(dates.at(-1),1);
}
export function calendarReadBounds(key) {
  const match=/^calendarLessons:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(key);
  if(!match || !shiftCalendarDay(match[1],0) || !shiftCalendarDay(match[2],0)) throw new Error('Invalid calendar range');
  const from=calendarBoundary(match[1]), to=calendarBoundary(match[2]);
  if(from===null || to===null || to<=from || to-from>93*86400000) throw new Error('Invalid calendar range');
  return {from,to};
}
export function calendarReadKeys(day,miniDay=day,today=calendarDay()) {
  const keys=[...new Set([calendarMonthReadKey(day),calendarMonthReadKey(miniDay||day)])];
  const now=calendarBoundary(today), tomorrow=calendarBoundary(shiftCalendarDay(today,2));
  if(!keys.some(key=>{const b=calendarReadBounds(key);return b.from<=now && b.to>=tomorrow;}))
    keys.push('calendarLessons:'+today+':'+shiftCalendarDay(today,2));
  return keys;
}
export function boundedCalendarRows(key,rows) {
  if(!Array.isArray(rows)) throw new Error('Invalid calendar response');
  const {from,to}=calendarReadBounds(key);
  // Old API versions ignore from/to. Keep only the requested rows locally;
  // never turn a bounded cache into a replacement for full history.
  return rows.filter(row=>{const at=Date.parse(row.lessonAt);return Number.isFinite(at)&&at>=from&&at<to;});
}
export function calendarReadRows(state,keys) {
  const rows=new Map();
  for(const key of keys) for(const row of state.data[key]||[]) rows.set(row.id,row);
  return [...rows.values()].sort((a,b)=>Date.parse(b.lessonAt)-Date.parse(a.lessonAt)||a.id.localeCompare(b.id));
}

// Dashboard agenda contains only lessons starting on the current viewer-local day.
export function homeLessonReadKey(today=calendarDay()) {
  const end=shiftCalendarDay(today,1);
  if(!end) throw new Error('Invalid dashboard date');
  return 'calendarLessons:'+today+':'+end;
}
