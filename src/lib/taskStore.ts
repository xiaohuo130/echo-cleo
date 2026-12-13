/**
 * 任务存储（唯一入口）。
 *
 * 为什么不直接在组件里 localStorage.getItem：
 * 主页曾经用 `echo.tasks`，P1 的今天页用 `cleo.tasks`，两套并存；跨天还会静默丢数据。
 * 这里把「读 / 写 / 迁移 / 跨天结转 / 归档」收在一处，页面只调函数。
 *
 * 存储 key：`cleo.tasks.v1`（走 lib/storage 的版本信封）
 * 归档 key：`cleo.tasks.archive.v1`（只追加，保留最近 200 条已完成）
 */
import type { Task } from '../types';
import { readStore, writeStore, STORE_KEYS } from './storage';

const LEGACY_ECHO_TASKS = 'echo.tasks';
const LEGACY_ECHO_ARCHIVE = 'echo.tasks.archive';
const ARCHIVE_KEY = 'cleo.tasks.archive.v1';
const ARCHIVE_LIMIT = 200;

/** 本地日期键 YYYY-MM-DD（跨天判定用，全项目只此一份） */
export function todayKey(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 把任意历史形态的一条任务洗成今天的 Task；洗不动就返回 null */
function normalizeOne(raw: unknown, today: string): Task | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const item = raw as Partial<Task> & { garden?: unknown };
  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (!title) return null;
  return {
    id: typeof item.id === 'string' && item.id ? item.id : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    done: Boolean(item.done),
    day: typeof item.day === 'string' && item.day ? item.day : today,
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
    doneAt: typeof item.doneAt === 'number' ? item.doneAt : undefined,
    due: typeof item.due === 'string' && item.due ? item.due : undefined,
    meta: typeof item.meta === 'string' ? item.meta : undefined,
    groupId: typeof item.groupId === 'string' && item.groupId ? item.groupId : undefined,
    groupName: typeof item.groupName === 'string' && item.groupName ? item.groupName : undefined,
    // 长期任务的三件套必须原样留住：洗掉之后「每天一遍」会退化成「只有今天一天」，
    // 而勾选记在 doneDays，丢了它就会表现为「刷新后勾上的又变回未完成」。
    repeat: item.repeat === 'daily' ? 'daily' : undefined,
    until: typeof item.until === 'string' && item.until ? item.until : undefined,
    doneDays: Array.isArray(item.doneDays)
      ? item.doneDays.filter((day): day is string => typeof day === 'string')
      : undefined,
    garden: Boolean(item.garden),
    deleted: Boolean(item.deleted),
  };
}

function normalizeList(raw: unknown, today: string): Task[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => normalizeOne(item, today)).filter((item): item is Task => item !== null);
}

function readLegacy(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** 读今日及长期任务；首次运行会把旧的 echo.tasks 搬进新 key（搬完删旧 key） */
export function loadTasks(today = todayKey()): Task[] {
  let tasks = readStore<Task[]>(STORE_KEYS.tasks, []);
  tasks = normalizeList(tasks, today);

  if (tasks.length === 0) {
    const legacy = readLegacy(LEGACY_ECHO_TASKS);
    const migrated = normalizeList(legacy, today);
    if (migrated.length > 0) {
      tasks = migrated;
      saveTasks(tasks);
      try {
        localStorage.removeItem(LEGACY_ECHO_TASKS);
      } catch {
        /* 删不掉也不影响 */
      }
    }
  }

  return tasks;
}

export function saveTasks(tasks: Task[]): void {
  writeStore(STORE_KEYS.tasks, tasks);
}

export function loadArchive(): Task[] {
  let archive = readStore<Task[]>(ARCHIVE_KEY, []);
  archive = normalizeList(archive, todayKey());

  if (archive.length === 0) {
    const legacy = readLegacy(LEGACY_ECHO_ARCHIVE);
    const migrated = normalizeList(legacy, todayKey());
    if (migrated.length > 0) {
      archive = migrated;
      writeStore(ARCHIVE_KEY, archive);
      try {
        localStorage.removeItem(LEGACY_ECHO_ARCHIVE);
      } catch {
        /* ignore */
      }
    }
  }
  return archive;
}

/** 归档一批已完成的旧任务（新的在前，去重，截断 200 条） */
export function appendArchive(items: Task[]): void {
  if (items.length === 0) return;
  const archive = loadArchive();
  const seen = new Set(archive.map((task) => task.id));
  const merged = [...items.filter((task) => !seen.has(task.id)), ...archive].slice(0, ARCHIVE_LIMIT);
  writeStore(ARCHIVE_KEY, merged);
}

/**
 * 从归档里彻底抹掉几条（按 id）。
 *
 * 为什么必须有：手账某一天的列表是「tasks + archive」合并出来的（dayTasks）。
 * 已完成的条目会进归档，如果只从 tasks 删，归档那份下一秒又会被合并回来——
 * 表现就是「点了删，条目纹丝不动」。删除必须两边都动。
 */
export function removeFromArchive(ids: string[]): void {
  if (ids.length === 0) return;
  const drop = new Set(ids);
  const next = loadArchive().filter((task) => !drop.has(task.id));
  writeStore(ARCHIVE_KEY, next);
}

/**
 * 跨天结转：未完成的滚到今天，已完成的交给调用方归档。
 * 纯函数，方便单测；不改入参。
 */
export function carryOver(tasks: Task[], today: string): { next: Task[]; finished: Task[] } {
  const finished = tasks.filter((task) => task.day !== today && task.done);
  /* 只结转「过去」的未完成任务（day < today）。
     ⚠️ 2026-11-27 踩坑：以前写的是 task.day !== today，把**未来**也一起拉了回来——
     27 号把「明天看星际穿越」放到 28 号，加载时又被当成「昨天没做完」拽回 27 号。
     未来是排期，不是欠账，必须原地不动。 */
  const carried = tasks
    .filter((task) => task.day < today && !task.done)
    .map((task) => ({
      ...task,
      day: today,
      /* 相对时间词到了新的一天都会过期（昨天写的「今天」、前天的「明天」），
         统一去掉，只留事情本身；日期由手账的日期带表达。 */
      title: String(task.title ?? '')
        .replace(/今天|今日|今早|今晚|明天|明日|明早|明晚|后天|大后天|昨天|昨日|前天/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim(),
      meta: '昨天没做完，接着做',
    }));
  const current = tasks.filter((task) => task.day >= today);
  return { next: [...carried, ...current], finished };
}

/**
 * 某一天真正做掉的任务（按完成时刻 doneAt 的本地日期算，不看它排在哪天）。
 *
 * 为什么不能只数「今天这一栏里 done 的」：用户会提前把明后天的任务勾掉。
 * 那条任务的 day 是明天/后天，不在今天的投影里，但它确实是今天做的——
 * 2026-11-27 用户报「提前完成后面几天的任务没有算上回声」就是这里漏的。
 * 同一个 id 在 tasks 与 archive 里都可能有，按 id 去重。
 */
export function doneOn(tasks: Task[], archive: Task[], day: string): Task[] {
  const seen = new Set<string>();
  const out: Task[] = [];
  for (const task of [...tasks, ...archive]) {
    if (!task.doneAt || seen.has(task.id)) continue;
    if (todayKey(new Date(task.doneAt)) !== day) continue;
    seen.add(task.id);
    out.push(task);
  }
  return out;
}

/** 今日清单：属于今天、且不是长期任务（有 due 的进长期区） */
export function todayTasks(tasks: Task[], today = todayKey()): Task[] {
  return tasks.filter((task) => task.day === today && !task.due && !task.deleted);
}

/** 长期任务：有截止日的，按剩余天数升序；过期的排前面 */
export function longTasks(tasks: Task[], today = todayKey()): Task[] {
  return tasks
    .filter((task) => task.due && !task.deleted && task.due >= today)
    .sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : 0));
}

/** 距离截止日还有几天（0 = 今天到期，负数 = 已逾期） */
export function daysLeft(due: string, today = todayKey()): number {
  const [y1, m1, d1] = today.split('-').map(Number);
  const [y2, m2, d2] = due.split('-').map(Number);
  const a = Date.UTC(y1, m1 - 1, d1);
  const b = Date.UTC(y2, m2 - 1, d2);
  return Math.round((b - a) / 86_400_000);
}

/**
 * 连续打卡天数：从今天往回数，每天至少完成 1 件。
 * 今天的完成数从 tasks 里数；更早的从归档里数。
 * 今天还没完成时不算断——从昨天开始数（白天还没开始不该显示 0）。
 */
export function streakDays(tasks: Task[], archive: Task[], today = todayKey()): number {
  const doneByDay = new Map<string, number>();
  for (const task of [...tasks, ...archive]) {
    if (!task.done || !task.day) continue;
    doneByDay.set(task.day, (doneByDay.get(task.day) ?? 0) + 1);
  }
  let streak = 0;
  let cursor = new Date(`${today}T00:00:00`);
  // 今天没完成就从昨天起算；一旦遇到「有记录但没完成」的天就停
  if (!doneByDay.has(today)) cursor.setDate(cursor.getDate() - 1);
  for (;;) {
    const key = todayKey(cursor);
    if (!doneByDay.has(key)) break;
    streak++;
    cursor.setDate(cursor.getDate() - 1);
    if (streak > 3650) break; // 防御：坏数据别死循环
  }
  return streak;
}

/** 本周（周一起）每天的完成件数，长度 7 */
export function weekCounts(tasks: Task[], archive: Task[], today = todayKey()): number[] {
  const doneByDay = new Map<string, number>();
  for (const task of [...tasks, ...archive]) {
    if (!task.done || !task.day) continue;
    doneByDay.set(task.day, (doneByDay.get(task.day) ?? 0) + 1);
  }
  const base = new Date(`${today}T00:00:00`);
  const weekday = (base.getDay() + 6) % 7; // 周一 = 0
  base.setDate(base.getDate() - weekday);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    return doneByDay.get(todayKey(d)) ?? 0;
  });
}

/** 本周 7 个日期键（周一 → 周日），本周视图的日条用 */
export function weekDates(today = todayKey()): string[] {
  const base = new Date(`${today}T00:00:00`);
  const weekday = (base.getDay() + 6) % 7; // 周一 = 0
  base.setDate(base.getDate() - weekday);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    return todayKey(d);
  });
}

/**
 * 手账日期带：往回 3 天 + 今天 + 往后 30 天（共 34 天）。
 * 往回只给三天，够确认「哪天做了什么」；往后三十天用来提前排任务。
 */
export function dateStrip(today = todayKey(), back = 3, ahead = 30): string[] {
  const base = new Date(`${today}T00:00:00`);
  return Array.from({ length: back + 1 + ahead }, (_, i) => {
    const d = new Date(base);
    d.setDate(base.getDate() + i - back);
    return todayKey(d);
  });
}

/**
 * 愿望 → 子任务：AI 不可用时的本地拆解。
 *
 * 原则：愿望是一句话的目标，不能原句落进「今天」；但也不替用户编具体教材/计划，
 * 只把它折成「今天就能动手」的 2–4 步动作。同类愿望走同一套骨架，只在首句带上原目标。
 * （AI 可用时优先用 splitGoal 的结果，这里只做兜底。）
 */
/** 拆愿望时用户的两个回答：一次能做多久、想在多长周期里看到结果 */
export type WishAnswer = {
  /** 每天能拿出的时间（分钟） */
  minutes: 20 | 40 | 60;
  /** 期望周期 */
  span: 'week' | 'month' | 'free';
};

export const WISH_DEFAULT_ANSWER: WishAnswer = { minutes: 40, span: 'week' };

/**
 * 愿望 → 子任务：AI 不可用时的本地拆解。
 *
 * 原则：愿望是一句话的目标，不能原句落进「今天」；但也不替用户编具体教材/计划，
 * 只把它折成「今天就能动手」的 2–4 步动作。同类愿望走同一套骨架，只在首句带上原目标。
 * answer 来自弹层里的两个选择，会改到时长与周期那一步的措辞。
 * （AI 可用时优先用 splitGoal 的结果，这里只做兜底 / 初稿。）
 */
export function splitWish(raw: string, answer: WishAnswer = WISH_DEFAULT_ANSWER): string[] {
  const text = raw.trim().replace(/[。！!，,；;]+$/g, '');
  // 去掉「我想 / 我要 / 打算」这类前缀，留下目标本身
  const core = text.replace(/^(我)?(想要|想|要|希望|打算|准备|计划)+/g, '').trim();
  const goal = (core || text).slice(0, 16);
  const has = (...keys: string[]) => keys.some((k) => text.includes(k));
  const dur = `每次 ${answer.minutes} 分钟`;
  const spanLine: Record<WishAnswer['span'], string> = {
    week: '排期：这一周每天固定一个时段做',
    month: '排期：摊进这一个月，每天固定一个时段做',
    free: '排期：先固定每天的一个时段，不急着定截止日',
  };

  // 英语类：四六级是「听力 35% + 阅读 35% + 写译 30%」的考试，光背单词不够，
  // 所以三件事分开给：单词（底层）/ 听力（最大失分区）/ 阅读（次大失分区）。
  if (has('四级', '六级', '雅思', '托福', '单词', '英语', '口语', '听力', '日语', '背')) {
    const cet = has('六级') ? '六级' : has('四级') ? '四级' : '';
    const words = answer.minutes === 20 ? 25 : answer.minutes === 40 ? 40 : 60;
    if (cet) {
      return [
        `背单词：每天 ${words} 个${cet}高频词，只认中文不默写`,
        `练听力：${answer.minutes} 分钟真题对话，对完答案跟读一遍`,
        '做阅读：隔天一篇仔细阅读，限时 8 分钟，错题回原文找定位词',
      ];
    }
    return [
      `背单词：每天 ${words} 个，只认中文不默写`,
      `练口语：${answer.minutes} 分钟跟读一段，录音回听一遍`,
      '写句子：用今天学的词造 5 个句子',
    ];
  }
  if (has('学', '课程', '编程', '数学', '考', '技能', '证书')) {
    return [
      `定范围：查清「${goal}」要学哪些，列成清单`,
      `切小块：今天先做清单第一条，${dur}`,
      '排时段：每天同一时间接着往下推',
    ];
  }
  if (has('减', '健身', '运动', '跑', '早睡', '作息', '喝水', '体重')) {
    return [
      `定最小动作：先设一个今天就能做到的量（${dur}以内）`,
      '定频率：一周几次，写下来',
      spanLine[answer.span],
    ];
  }
  if (has('写', '论文', '报告', '作业', '项目', '作品', '做')) {
    return [
      `拆结构：把「${goal}」分成几块，排个先后`,
      `先做第一块：今天只完成最小的一块，${dur}`,
      '留检查：收尾前留半天通读一遍',
    ];
  }
  return [
    `明确结果：「${goal}」做到什么程度算完成`,
    `找第一步：今天能立刻做的最小动作（${dur}就够）`,
    spanLine[answer.span],
  ];
}

/** 手账列表的一行：要么是单独一条任务，要么是一个任务组（一次许愿折出来的几条） */
export type TaskRow =
  | { kind: 'group'; id: string; name: string; items: Task[] }
  | { kind: 'task'; task: Task };

/**
 * 把某天的清单折成「组行 + 单条」两种行。
 *
 * 同 groupId 的几条只出现一个组行（位置取组里第一条的位置），组名由 AI 起；
 * 组有没有做完由组内成员算出（every done），不单独存，避免两份状态打架。
 */
export function groupTasks(list: Task[]): TaskRow[] {
  const out: TaskRow[] = [];
  const groups = new Map<string, Extract<TaskRow, { kind: 'group' }>>();
  for (const task of list) {
    if (!task.groupId) {
      out.push({ kind: 'task', task });
      continue;
    }
    const hit = groups.get(task.groupId);
    if (hit) {
      hit.items.push(task);
      continue;
    }
    const row = {
      kind: 'group' as const,
      id: task.groupId,
      name: task.groupName ?? '许愿折成的一组',
      items: [task],
    };
    groups.set(task.groupId, row);
    out.push(row);
  }
  return out;
}

/**
 * 某个日期的任务清单：今天的还在 tasks 里，过去的只在 archive 里。
 * 跨天会把没做完的滚到今天（不保留旧的未完成记录），所以历史日看到的是「当天做完的」。
 */
export function dayTasks(tasks: Task[], archive: Task[], day: string): Task[] {
  const seen = new Set<string>();
  const out: Task[] = [];
  // 长期任务（repeat: 'daily'，或设了截止日的）：从开始那天起，每一天都要出现一份；
  // 某天做没做记在 doneDays，不能拿 done 判断，否则勾了今天就把整条习惯标死。
  const isLong = (task: Task) => task.repeat === 'daily' || Boolean(task.due);
  for (const task of tasks) {
    if (!isLong(task) || task.deleted) continue;
    if (task.day > day) continue;
    if (task.until && day > task.until) continue; // 期限到了就不再往后铺
    if (task.due && day > task.due) continue;
    seen.add(task.id);
    out.push({
      ...task,
      // 兼容历史数据：早期普通任务完成只写 done、没有 doneDays。
      // 这类任务被编辑成长期任务后，不能因为 doneDays 为空就显示回未完成。
      done:
        (task.doneDays ?? []).length > 0
          ? (task.doneDays ?? []).includes(day)
          : task.done === true && task.day === day,
      doneAt: undefined,
    });
  }
  for (const task of tasks) {
    if (task.day !== day || task.deleted || isLong(task) || seen.has(task.id)) continue;
    seen.add(task.id);
    out.push(task);
  }
  for (const task of archive) {
    if (task.day !== day || seen.has(task.id)) continue;
    seen.add(task.id); // 归档里同一 id 有两份时只留第一条，否则会显示成两条一模一样的
    out.push(task);
  }
  return out;
}
