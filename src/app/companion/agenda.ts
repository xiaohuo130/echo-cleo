import type { Task } from '../../types';
import { alignTitleToDay } from '../wishDates';

export type Mode = 'cleo' | 'bell' | 'system';
export type CompanionPrefs = {
  mode: Mode;
  /** 课程和有时段的任务共用这一开关。每日复习仍然使用 cleo.remind.v1。 */
  enabled: boolean;
  minutes: number;
  sound: boolean;
  volume: number;
};
export type Slot = {
  day: string;
  start: string;
  end: string;
  kind: 'class' | 'task';
  /** null 跟随设置，-1 只记录，不提醒。 */
  minutes: number | null;
};
export type Slots = Record<string, Slot>;
export type AgendaItem = Pick<Task, 'id' | 'title' | 'done'> & {
  slot?: Slot;
  group?: { id: string; name: string };
  repeat?: Task['repeat'];
};
export type Entry = { title: string; slot?: Slot };
export type Notice = {
  key: string;
  kind: 'task' | 'class' | 'review';
  id?: string;
  day: string;
  title: string;
  caption: string;
  detail: string;
  starts?: number;
  expires: number;
};
export type Receipts = Record<string, number>;

export const DEFAULT_PREFS: CompanionPrefs = { mode: 'cleo', enabled: true, minutes: 10, sound: true, volume: 75 };
export const LEADS = [0, 5, 10, 15, 30, 60] as const;
export const modes = { cleo: '可莉欧', bell: '风铃', system: '仅系统通知' };
export const PREF_KEY = 'echo.companion.v1';
export const SLOTS_KEY = 'echo.schedule.v1';
export const RECEIPTS_KEY = 'echo.schedule.sent.v1';
export const isTime = (s: string) => typeof s === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
export const isDay = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) && localDay(new Date(s + 'T12:00:00')) === s;
export const leadLabel = (n: number) => n < 0 ? '不提醒' : n === 0 ? '开始时' : `提前 ${n} 分钟`;
export const slotLabel = (slot: Slot) => `${slot.start}–${slot.end}`;
export const isLong = (task: Task) => task.repeat === 'daily' || !!task.due;
export const isLead = (n: unknown): n is number => LEADS.some(v => v === n);

export function localDay(d: Date): string {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}
export function dayAfter(date: Date, days = 1): string {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return localDay(d);
}

export function validSlot(s: unknown): s is Slot {
  if (!s || typeof s !== 'object') return false;
  const t = s as Slot;
  return isDay(t.day) && isTime(t.start) && isTime(t.end) && t.start < t.end &&
    ['task', 'class'].includes(t.kind) && (t.minutes === null || t.minutes === -1 || isLead(t.minutes));
}

export function readMap(key: string): Record<string, unknown> {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function writeMap(key: string, value: object): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function loadPrefs(): CompanionPrefs {
  const v = readMap(PREF_KEY);
  return {
    mode: v.mode === 'bell' || v.mode === 'system' ? v.mode : 'cleo',
    minutes: isLead(v.minutes) ? v.minutes : DEFAULT_PREFS.minutes,
    enabled: v.enabled !== false,
    sound: v.sound !== false,
    volume: typeof v.volume === 'number' && v.volume >= 5 && v.volume <= 100 ? v.volume : DEFAULT_PREFS.volume,
  };
}
export function loadSlots(): Slots {
  return Object.fromEntries(Object.entries(readMap(SLOTS_KEY)).filter(([, v]) => validSlot(v))) as Slots;
}

/** 时段独立于截止日。结转后不把昨天的上课时间变成今天的闹钟。 */
export function slotFor(task: Task, slots: Slots, date: string): Slot | undefined {
  const slot = slots[task.id];
  if (!slot || task.deleted || task.day > date) return;
  if (isLong(task)) {
    if (slot.day > date || (task.due && task.due < date) || (task.until && task.until < date)) return;
    return { ...slot, day: date };
  }
  return task.day === date && slot.day === date ? slot : undefined;
}

/** 手账列表的一行：要么是单独一条任务，要么是一个任务组（同一次许愿折出来的几条） */
type TaskRow =
  | { kind: 'group'; id: string; name: string; items: Task[] }
  | { kind: 'task'; task: Task };

/** 同一次许愿是一次性写进 storage 的（acceptWish 用同一个 stamp），允许的写入时间差 */
const WISH_BATCH_MS = 2000;

/**
 * 手账行分组（收紧版，2026-11-28）。
 *
 * 旧行为：只要几条任务的 groupId 相同就并成一行。groupId 是历史字段，
 * 手工数据 / 导入数据 / 演示数据都可能带着它，于是「高数第三章」和
 * 「读第 1 节 p71-79」这种标题完全不同的独立任务会被吞进一个组，
 * 折叠后只剩组名一行、外加「整组 1 条都做完了」。
 *
 * 现在只认「同一次许愿折出来的多条子项」：
 *   1. groupId 以 wish- 开头（只有 acceptWish 会生成这个前缀）；
 *   2. 组内每条都带同一个非空 groupName；
 *   3. 组内 createdAt 落在同一批写入窗口里（同一次确认，不会把两次愿望并在一起）；
 *   4. 组内至少 2 条——只有 1 条时折叠没有意义，直接当普通任务显示。
 * 不满足的按原始顺序各自成行，标题不同就绝不并组。
 */
export function groupTaskRows(list: Task[]): TaskRow[] {
  const bucket = new Map<string, Task[]>();
  for (const task of list) {
    const id = task.groupId;
    if (!id || !task.groupName || !id.startsWith('wish-')) continue;
    const hit = bucket.get(id);
    if (hit) hit.push(task);
    else bucket.set(id, [task]);
  }
  const out: TaskRow[] = [];
  const emitted = new Set<string>();
  for (const task of list) {
    const id = task.groupId;
    // 没有可靠「同一次许愿」来源的任务：自己成行
    if (!id || !task.groupName || !id.startsWith('wish-')) {
      out.push({ kind: 'task', task });
      continue;
    }
    if (emitted.has(id)) continue;
    emitted.add(id);
    const items = bucket.get(id) ?? [task];
    const span =
      Math.max(...items.map((t) => t.createdAt)) - Math.min(...items.map((t) => t.createdAt));
    if (items.length >= 2 && span <= WISH_BATCH_MS && items.every(t => t.groupName === task.groupName)) {
      out.push({ kind: 'group', id, name: task.groupName, items });
    } else {
      // 单条 / 跨批次的同 id：拆开，各自成行
      for (const item of items) out.push({ kind: 'task', task: item });
    }
  }
  return out;
}

/** 入参必须是 dayTasks 已按当天投影的清单。两扇窗口共用这一个排序与折叠规则。 */
export function journalSections(list: Task[], slots: Slots, date: string) {
  const timed: (Task & { slot: Slot })[] = [];
  const untimed: Task[] = [];
  for (const task of list) {
    const slot = slotFor(task, slots, date);
    if (slot) timed.push({ ...task, slot });
    else untimed.push(task);
  }
  timed.sort((a, b) => a.slot.start.localeCompare(b.slot.start));
  const longList: Task[] = [];
  const selRows = groupTaskRows(untimed).filter(row => {
    if (row.kind !== 'task' || !isLong(row.task)) return true;
    longList.push(row.task);
    return false;
  });
  longList.sort((a, b) => (a.due ?? a.until ?? '').localeCompare(b.due ?? b.until ?? ''));
  return { timed, longList, selRows };
}

export function journalTitle(task: Task, date: string) {
  return alignTitleToDay(task.title, task.day, date) || task.title;
}

export function orderedItems(tasks: Task[], slots: Slots, date: string): AgendaItem[] {
  const { timed, longList, selRows } = journalSections(tasks, slots, date);
  const item = (task: Task, group?: AgendaItem['group']): AgendaItem => ({
    id: task.id, title: journalTitle(task, date), done: task.done, repeat: task.repeat, group,
  });
  return [
    ...timed.map(({ id, title, done, slot }) => ({ id, title, done, slot })),
    ...longList.map(t => item(t)),
    ...selRows.flatMap(row => row.kind === 'task' ? [item(row.task)]
      : row.items.map(t => item(t, { id: row.id, name: row.name }))),
  ];
}

export function completedDates(task: Task): string[] {
  return isLong(task) && task.doneDays?.length ? task.doneDays : task.done ? [task.day] : [];
}

/** 在未完成的日期终止长期任务。保留历史，提前勾过的未来日期也不能被一并删掉。 */
export function finishSeries(task: Task, today: string): Task[] {
  const dates = [...new Set(completedDates(task).filter(isDay))];
  if (!dates.length) return [];
  if (!isLong(task)) return [task];
  const latest = dates.reduce((a, b) => a > b ? a : b);
  // 过去的记录仍保持原任务与节次。最后一次之后没有新的待办。
  if (latest < today) return [{ ...task, until: latest }];
  // 有提前完成的项时，按连续日期保存已完成段，避免两次完成之间凭空出现待办。
  const spans: Task[] = [];
  const lastDone = dates[dates.length - 1];
  for (const date of dates.sort()) {
    const last = spans[spans.length - 1];
    if (last && dayAfter(new Date(last.until + 'T12:00:00')) === date) {
      last.doneDays!.push(date);
      last.until = date;
    } else {
      spans.push({ ...task, id: task.id + '/' + date, day: date, until: date, doneDays: [date], doneAt: undefined });
    }
  }
  const keep = spans.find(t => t.doneDays!.includes(lastDone))!;
  keep.id = task.id;
  keep.doneAt = task.doneAt;
  return spans;
}

/** 完成只能追加。重复勾选不改首次完成时间，长期任务不会丢失已完成的日期。 */
export function markTasksDone(tasks: Task[], ids: readonly string[], day: string, stamp: number) {
  const targets = new Set(ids);
  return tasks.map(task => {
    if (!targets.has(task.id) || task.deleted) return task;
    if (!isLong(task)) return task.done || task.day !== day ? task : { ...task, done: true, doneAt: stamp };
    if (day < task.day || (task.until && day > task.until) || (task.due && day > task.due)) return task;
    const days = completedDates(task);
    return days.includes(day) ? task : { ...task, doneDays: [...days, day], doneAt: stamp };
  });
}

export function createEntry(entry: Entry, day: string): Task {
  return {
    id: crypto.randomUUID(),
    title: entry.title.trim().slice(0, 80),
    meta: entry.slot?.kind === 'class' ? '课程' : '刚记下',
    done: false, garden: false, day: entry.slot?.day ?? day, createdAt: Date.now(),
  };
}

/** 已展开的提醒也随时间更新，过了上课时间不会再显示“还有 10 分钟”。 */
export function noticeTime(start: number, expires: number, now: Date) {
  const date = new Date(start);
  const time = (d: Date) => d.toTimeString().slice(0, 5);
  const left = Math.ceil((start - now.getTime()) / 60_000);
  return {
    caption: (localDay(now) === localDay(date) ? '' : '明天 ') + time(date) + '–' + time(new Date(expires)),
    detail: left > 0 ? `还有 ${left} 分钟开始` : left === 0 ? '现在开始' : '正在进行',
  };
}

/** 已到提醒时刻且尚未结束。跨到次日的提前提醒按实际开始日去重。 */
export function dueNotices(
  tasks: Task[], slots: Slots, prefs: CompanionPrefs, sent: Receipts, now: Date,
): Notice[] {
  if (!prefs.enabled) return [];
  const ts = now.getTime();
  const today = localDay(now);
  const result: Notice[] = [];
  for (const task of tasks) {
    if (task.deleted || !slots[task.id]) continue;
    for (const day of [today, dayAfter(now)]) {
      const slot = slotFor(task, slots, day);
      if (!slot || slot.minutes === -1) continue;
      if (completedDates(task).includes(day)) continue;
      const key = `${task.id}/${day}/${slot.start}`;
      if (sent[key]) continue;
      const start = new Date(`${day}T${slot.start}:00`).getTime();
      const expires = new Date(`${day}T${slot.end}:00`).getTime();
      const delta = start - ts;
      if (delta > (slot.minutes ?? prefs.minutes) * 60_000 || ts >= expires) continue;
      result.push({
        key, kind: slot.kind, day, id: task.id, title: task.title,
        ...noticeTime(start, expires, now), starts: start, expires,
      });
    }
  }
  return result.sort((a, b) => (a.starts ?? 0) - (b.starts ?? 0));
}

/** 只保留还可能再次触发的记录，避免本机数据随学期不断膨胀。 */
export function recordNotices(previous: Receipts, notices: Notice[], now: number): Receipts {
  const kept = Object.entries(previous).filter(([, end]) => end > now);
  return Object.fromEntries([...kept, ...notices.map(n => [n.key, n.expires])]);
}
