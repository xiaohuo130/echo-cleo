import type { Entry, Slot } from './agenda';
import { isDay, isTime, localDay, validSlot } from './agenda';

export type Lesson = Entry & { slot: Slot };
export type ImportReport = { lessons: Lesson[]; skipped: number; duplicate: number; invalid: string[] };
export const EXAMPLE = '日期,开始时间,结束时间,课程名称,重复周数';
const LIMIT = 600;

export function fields(line: string) {
  const cells: string[] = [];
  let value = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && [',', '，', '\t'].includes(char)) {
      cells.push(value.trim());
      value = '';
    } else value += char;
  }
  cells.push(value.trim());
  if (quoted) return [];
  return cells;
}
function readCalendarTime(line: string) {
  const [attr, val] = line.split(':');
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(?:[0-5]\d)?(Z?)$/i.exec(val ?? '');
  if (!match) throw new Error('需包含具体时刻');
  const [, yy, mm, dd, h, m, utc] = match;
  if (!isTime(`${h}:${m}`)) throw new Error('时刻不正确');
  const tz = /TZID=([^;]+)/i.exec(attr)?.[1]?.replaceAll('"', '');
  const china = ['Asia/Shanghai', 'Asia/Hong_Kong', 'China Standard Time'].includes(tz ?? '');
  if (tz && !china && tz !== Intl.DateTimeFormat().resolvedOptions().timeZone && tz !== 'UTC') {
    throw new Error('不支持课表时区 ' + tz);
  }
  const iso = `${yy}-${mm}-${dd}T${h}:${m}:00`;
  const when = new Date(iso + (utc || tz === 'UTC' ? 'Z' : china ? '+08:00' : ''));
  if (!isDay(iso.slice(0, 10)) || !Number.isFinite(when.getTime())) throw new Error('日期不正确');
  return { day: localDay(when), time: when.toTimeString().slice(0, 5) };
}

const stamp = (e: Lesson) => JSON.stringify([e.title, e.slot.day, e.slot.start, e.slot.end]);
/** 只解析本地文本。遇到不支持的重复规则整条跳过，不猜上课日期。 */
export function parseTimetable(content: string, today: string, existing: Lesson[] = []): ImportReport {
  const report: ImportReport = { lessons: [], skipped: 0, duplicate: 0, invalid: [] };
  const seen = new Set(existing.map(stamp));
  let limitReached = false;
  function add(title: string, day: string, start: string, end: string, weeks = 1, interval = 1, until = '', excluded: string[] = []) {
    const slot: Slot = { day, start, end, minutes: null, kind: 'class' };
    if (!validSlot(slot) || !title || title.length > 80) throw new Error('检查日期、同日时段和课程名称');
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52 || !Number.isInteger(interval) || interval < 1 || interval > 52) {
      throw new Error('重复周数需为 1 到 52 的整数');
    }
    const d = new Date(day + 'T12:00:00');
    for (let i = 0; i < weeks; i++) {
      const when = localDay(d);
      d.setDate(d.getDate() + 7 * interval);
      if (until && when > until) break;
      if (excluded.includes(when)) continue;
      if (when < today) { report.skipped++; continue; }
      const lesson = { title, slot: { ...slot, day: when } };
      if (seen.has(stamp(lesson))) { report.duplicate++; continue; }
      if (report.lessons.length >= LIMIT) { limitReached = true; return; }
      seen.add(stamp(lesson));
      report.lessons.push(lesson);
    }
  }
  function problem(n: number, e: unknown) {
    report.invalid.push(`第 ${n} 条 · ${e instanceof Error ? e.message : '无法识别'}`);
  }
  const raw = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (raw.length > 1024 * 1024) throw new Error('课表超过 1 MB，请分批导入。');
  if (/^BEGIN:VCALENDAR/im.test(raw)) {
    const events = raw.replace(/\n[ \t]/g, '').match(/BEGIN:VEVENT\n[\s\S]*?\nEND:VEVENT/gi) || [];
    events.forEach((block, i) => {
      if (limitReached) return;
      try {
        const lines = block.split('\n');
        const row = (k: string) => lines.find(v => v.startsWith(k + ':') || v.startsWith(k + ';')) || '';
        const val = (k: string) => row(k).slice(row(k).indexOf(':') + 1);
        if (val('STATUS') === 'CANCELLED') return;
        const start = readCalendarTime(row('DTSTART')), end = readCalendarTime(row('DTEND'));
        if (start.day !== end.day) throw new Error('暂不支持跨日课程');
        const title = val('SUMMARY').replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ').trim();
        const rules = Object.fromEntries(val('RRULE').split(';').filter(Boolean).map(pair => pair.split('=')));
        const weekday = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][new Date(start.day + 'T12:00:00').getDay()];
        if (row('RECURRENCE-ID') || row('RDATE') || (val('RRULE') && (
          rules.FREQ !== 'WEEKLY' || Boolean(rules.COUNT) === Boolean(rules.UNTIL) ||
          (rules.BYDAY && rules.BYDAY !== weekday) ||
          Object.keys(rules).some(k => !['FREQ','COUNT','BYDAY','UNTIL','INTERVAL','WKST'].includes(k))
        ))) throw new Error('仅支持单次或每周同一天且有结束条件的课程');
        const excluded = lines.filter(v => v.startsWith('EXDATE')).flatMap(v => {
          const [attr, dates] = v.split(':');
          return dates.split(',').map(date => readCalendarTime(attr + ':' + date).day);
        });
        const stop = rules.UNTIL?.includes('T') ? readCalendarTime('UNTIL:' + rules.UNTIL) : null;
        const until = stop ? stop.day : (rules.UNTIL || '').replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');
        if (until && !isDay(until)) throw new Error('重复结束日期无效');
        if (stop && stop.time < start.time) excluded.push(stop.day);
        if (until) {
          const last = new Date(start.day + 'T12:00:00');
          last.setDate(last.getDate() + 52 * 7 * Number(rules.INTERVAL || 1));
          if (localDay(last) <= until && !excluded.includes(localDay(last))) throw new Error('重复超过 52 次，请分批导入');
        }
        add(title, start.day, start.time, end.time, Number(rules.COUNT || (until ? 52 : 1)), Number(rules.INTERVAL || 1), until, excluded);
      } catch (e) { problem(i + 1, e); }
    });
  } else {
    raw.split('\n').forEach((line, i) => {
      if (limitReached || !line.trim()) return;
      try {
        const values = fields(line);
        if (!i && /^(日期|date)$/i.test(values[0])) return;
        if (values.length < 4 || values.length > 5) throw new Error('需要日期、开始、结束、课程名，可加重复周数');
        const [date, start, end, title, times] = values;
        const day = date.replaceAll('/', '-').replace(/-(\d)(?=-|$)/g, '-0$1');
        add(title, day, start.padStart(5, '0'), end.padStart(5, '0'), Number(times || 1));
      } catch (e) { problem(i + 1, e); }
    });
  }
  if (limitReached) throw new Error('每次最多导入 600 节，请分批导入。');
  if (!report.lessons.length && !report.invalid.length && !report.duplicate && !report.skipped) {
    report.invalid.push('没有找到课程。请对照模板检查格式。');
  }
  report.lessons.sort((a, b) => (a.slot.day + a.slot.start).localeCompare(b.slot.day + b.slot.start));
  return report;
}
