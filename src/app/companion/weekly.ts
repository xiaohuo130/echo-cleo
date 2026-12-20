/** 先把每周的课按「星期、节次、周次」保存，等用户确认起算日和作息后再展开。 */
import { isDay, isTime, localDay } from './agenda';
import type { ImportReport, Lesson } from './timetable';

export type Course = {
  title: string; place: string; weekday: number;
  from: number; to: number; weeks: number[]; weekText: string;
};
export type WeeklyTable = {
  layout: string; term: string; campus: string; courses: Course[]; untimed: number;
};
export type Period = { start: string; end: string };
export type TermSettings = {
  profile: string; first: string; end: string; duration: number;
  periods: Period[];
};

export const weekdayNames = '一二三四五六日';
export const compact = (s: string) => s.normalize('NFKC').replace(/\s+/g, '').replace(/[–—−~～至]/g, '-');
export function weekdayNumber(text: string) {
  const s = compact(text).replace(/^(星期|礼拜|周)/, '').replace('天', '日');
  return /^[1-7]$/.test(s) ? Number(s) : s.length === 1 ? weekdayNames.indexOf(s) + 1 : 0;
}

export function weekNumbers(raw: string) {
  const result = new Set<number>();
  for (const chunk of compact(raw).split(/[,、;]+/)) {
    const m = /^第?(\d{1,2})(?:-第?(\d{1,2}))?(?:周|星期)?(?:\(([单双])周?\)|([单双])周?)?$/.exec(chunk);
    if (!m) throw new Error('请核对周次「' + raw.slice(0, 36) + '」。');
    const from = Number(m[1]), to = Number(m[2] ?? m[1]), parity = m[3] || m[4];
    if (from < 1 || to > 52 || to < from) throw new Error('周次应为 1 到 52 周。');
    for (let week = from; week <= to; week++) {
      if (!parity || (parity === '单') === (week % 2 === 1)) result.add(week);
    }
  }
  if (!result.size) throw new Error('周次和单双周不一致。');
  return [...result].sort((a, b) => a - b);
}

export function weeklyCourse(title: string, place: string, weekday: number, period: string, weeks: string): Course {
  const match = /^第?(\d{1,2})(?:-第?(\d{1,2}))?节?$/.exec(compact(period));
  const from = Number(match?.[1]), to = Number(match?.[2] ?? match?.[1]);
  if (!match || from < 1 || to > 24 || to < from || weekday < 1 || weekday > 7) {
    throw new Error('「' + title.slice(0, 30) + '」的星期或节次不完整。');
  }
  title = title.trim();
  place = place.trim().replace(/^(?:无|未定|-)$/, '');
  if (!title || [title, place].filter(Boolean).join(' · ').length > 80) throw new Error('请检查课程名称和地点。');
  return { title, place, weekday, from, to, weeks: weekNumbers(weeks), weekText: weeks };
}

export function termLabel(text: string) {
  const term = /(\d{4})-(\d{4})学年第?([123一二三])学期/.exec(compact(text));
  if (!term) return '';
  const n = '一二三'.indexOf(term[3]) + 1 || Number(term[3]);
  return term[1] + '-' + term[2] + ' 学年第 ' + n + ' 学期';
}

export function daysFrom(first: string, offset: number) {
  const d = new Date(first + 'T12:00:00');
  d.setDate(d.getDate() + offset);
  return localDay(d);
}

export function verifyTerm(table: WeeklyTable, term: TermSettings) {
  if (!term.first || !term.end) return '请填写第一周的周一和授课结束日。';
  if (!isDay(term.first) || new Date(term.first + 'T12:00:00').getDay() !== 1) return '第一周的起始日要选周一。';
  if (!isDay(term.end) || term.end < term.first || term.end > daysFrom(term.first, 363)) return '请检查本学期的教学结束日。';
  const year = Number(table.term.slice(0, 4));
  if (year && (term.first < year + '-06-01' || term.first > (year + 1) + '-08-31')) return '第一周日期与文件中的学年不一致。';
  if (!Number.isInteger(term.duration) || term.duration < 10 || term.duration > 180) return '每节时长请填 10 到 180 分钟。';
  let end = '';
  const used = new Set<number>();
  for (const c of table.courses) for (let n = c.from; n <= c.to; n++) used.add(n);
  const last = Math.max(...used, term.periods.length);
  for (let n = 1; n <= last; n++) {
    const p = term.periods[n - 1];
    if (!p?.start && !p?.end && !used.has(n)) continue;
    if (!p || !isTime(p.start) || !isTime(p.end) || p.end <= p.start) return '请补全第 ' + n + ' 节的起止时间。';
    if (p.start < end) return '第 ' + n + ' 节与上一节重叠，请核对时间。';
    end = p.end;
  }
  return '';
}

/** 在当地日历上按周展开，跨年仍受同一个学期的结束日期约束。 */
export function expandWeekly(table: WeeklyTable, term: TermSettings, now: Date, existing: Lesson[] = []): ImportReport {
  const message = verifyTerm(table, term);
  if (message) throw new Error(message);
  const report: ImportReport = { lessons: [], duplicate: 0, skipped: 0, invalid: [] };
  const key = ({ title, slot }: Lesson) => JSON.stringify([slot.day, slot.start, slot.end, title]);
  const seen = new Set(existing.map(key));
  for (const c of table.courses) {
    const start = term.periods[c.from - 1].start, end = term.periods[c.to - 1].end;
    const title = [c.title, c.place].filter(Boolean).join(' · ');
    for (const week of c.weeks) {
      const day = daysFrom(term.first, (week - 1) * 7 + c.weekday - 1);
      if (day > term.end || new Date(day + 'T' + end).getTime() <= now.getTime()) { report.skipped++; continue; }
      const entry: Lesson = { title, slot: { day, start, end, kind: 'class', minutes: null } };
      if (seen.has(key(entry))) { report.duplicate++; continue; }
      seen.add(key(entry));
      report.lessons.push(entry);
      if (report.lessons.length > 600) throw new Error('每次最多导入 600 节，请分批导入。');
    }
  }
  report.lessons.sort((a, b) => (a.slot.day + a.slot.start).localeCompare(b.slot.day + b.slot.start));
  return report;
}
