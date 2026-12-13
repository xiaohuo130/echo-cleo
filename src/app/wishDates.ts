/**
 * 从一句人话里认出「哪天」。
 *
 * 用户 2026-11-27 定：写愿望或记任务时提到「我 11 月 30 日要参加比赛」「明天」「后天」，
 * 不管在哪个入口，都要能落到对应那一天，不能全塞进今天。
 *
 * 只做本地解析（不花 AI）：认不出就返回 null，调用方照旧写今天。
 */

export type DueWhen = {
  /** 距今天多少天（0 = 今天） */
  offset: number;
  /** YYYY-MM-DD */
  day: string;
  /** 给人看的短标签，如「11 月 30 日」「后天」 */
  label: string;
};

const DAY_MS = 86_400_000;

export function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function atMidnight(base: Date): Date {
  const d = new Date(base);
  d.setHours(0, 0, 0, 0);
  return d;
}

function offsetOf(base: Date, target: Date): number {
  return Math.round((atMidnight(target).getTime() - atMidnight(base).getTime()) / DAY_MS);
}

function labelOf(target: Date): string {
  return `${target.getMonth() + 1} 月 ${target.getDate()} 日`;
}

function fromOffset(base: Date, offset: number, label?: string): DueWhen {
  const d = atMidnight(base);
  d.setDate(d.getDate() + offset);
  return { offset, day: dayKey(d), label: label ?? (offset === 0 ? '今天' : offset === 1 ? '明天' : offset === 2 ? '后天' : labelOf(d)) };
}

const WEEK_WORDS: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0,
};

/** 下个星期几（含今天当天：今天就是周三且说「周三」就算今天） */
function nextWeekday(base: Date, weekday: number, forceNext: boolean): Date {
  const d = atMidnight(base);
  const cur = d.getDay();
  let add = (weekday - cur + 7) % 7;
  if (forceNext && add === 0) add = 7;
  d.setDate(d.getDate() + add);
  return d;
}

/**
 * 解析「哪天」。支持：
 * - 今天 / 明天 / 明日 / 后天 / 大后天
 * - 11 月 30 日 / 11月30号 / 11-30 / 11.30 / 11/30
 * - 30 号 / 30 日（本月，已过则算下月）
 * - 周三 / 星期三 / 礼拜三 / 下周三
 * 命中第一个就返回；没有就 null。
 */
export function parseDue(text: string, now: Date = new Date()): DueWhen | null {
  const raw = String(text ?? '');
  if (!raw.trim()) return null;
  const base = atMidnight(now);

  if (/大后天/.test(raw)) return fromOffset(base, 3, '大后天');
  if (/后天/.test(raw)) return fromOffset(base, 2, '后天');
  if (/明天|明日|明早|明晚/.test(raw)) return fromOffset(base, 1, '明天');
  if (/今天|今日|今早|今晚/.test(raw)) return fromOffset(base, 0, '今天');

  // 11 月 30 日 / 11月30号 / 11-30 / 11.30 / 11/30
  const md = /(\d{1,2})\s*(?:月|[./-])\s*(\d{1,2})\s*(?:日|号)?/.exec(raw);
  if (md) {
    const month = Number(md[1]);
    const day = Number(md[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      let target = new Date(base.getFullYear(), month - 1, day);
      // 今年的这天已经过去：大概率说的是明年（跨年）；只过去一两天则仍按今年（补记/今天）
      if (offsetOf(base, target) < -1) {
        target = new Date(base.getFullYear() + 1, month - 1, day);
      }
      const offset = offsetOf(base, target);
      // 只接受半年内的未来日子；跨度太大说明用户大概率漏写年份或说的是过去，不猜
      if (offset >= 0 && offset <= 180) return { offset, day: dayKey(target), label: labelOf(target) };
    }
  }

  // 30 号 / 30 日（本月；已过就下个月）
  const dd = /(?:^|[^\d月])(\d{1,2})\s*(?:号|日)/.exec(raw);
  if (dd) {
    const day = Number(dd[1]);
    if (day >= 1 && day <= 31) {
      let target = new Date(base.getFullYear(), base.getMonth(), day);
      if (offsetOf(base, target) < 0) {
        target = new Date(base.getFullYear(), base.getMonth() + 1, day);
      }
      return { offset: offsetOf(base, target), day: dayKey(target), label: labelOf(target) };
    }
  }

  // 周三 / 下周三 / 星期天
  const wd = /(下+)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天])/.exec(raw);
  if (wd) {
    const weekday = WEEK_WORDS[wd[2]];
    if (weekday != null) {
      const forceNext = Boolean(wd[1]);
      const target = nextWeekday(base, weekday, forceNext);
      return { offset: offsetOf(base, target), day: dayKey(target), label: labelOf(target) };
    }
  }

  return null;
}

/* ---------- 标题里的相对时间词随时间对齐 ---------- */

/**
 * 标题里的相对时间词怎么显示。
 *
 * 用户 2026-11-27 定：一句话写下「明天看星际穿越」并放进 28 号之后，那条任务
 * 已经由日期带标明了日期，标题里再留「明天」就是重复且会随查看日期漂移
 * （在明天栏写「明天」、跳回今天又写「今天」，看着像 bug）。
 *
 * 所以规则只有一条：**任务落到某一天后，标题里的相对时间词一律去掉**，
 * 只留事情本身（「看星际穿越」）。日期由手账的日期栏表达。
 */
export function alignTitleToDay(title: string, taskDay: string, today: string): string {
  void taskDay;
  void today;
  return String(title ?? '')
    .replace(/今天|今日|今早|今晚|明天|明日|明早|明晚|后天|大后天|昨天|昨日|前天/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/* ---------- 从一句话里认出「拆成几天」 ---------- */

const CN_NUM: Record<string, number> = {
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

function cnNum(text: string): number | null {
  const s = text.trim();
  if (/^\d+$/.test(s)) return Number(s);
  if (s === '十') return 10;
  if (/^十[一二三四五六七八九]$/.test(s)) return 10 + CN_NUM[s[1]];
  if (/^[一二三四五六七八九]十$/.test(s)) return CN_NUM[s[0]] * 10;
  if (/^[一二三四五六七八九]十[一二三四五六七八九]$/.test(s)) {
    return CN_NUM[s[0]] * 10 + CN_NUM[s[2]];
  }
  return CN_NUM[s] ?? null;
}

/**
 * 用户说「拆成 5 天」「三天内」「一周」时，认出这个天数。
 * 只认 1–180 天；认不出返回 null（交给 AI 自己判断）。
 */
export function parseSpanDays(text: string): number | null {
  const raw = String(text ?? '');
  if (!raw.trim()) return null;
  const clamp = (n: number) => Math.max(1, Math.min(180, Math.round(n)));
  // 先抠掉日期片段，避免「11 月 30 日」被当成 30 天、「10-09」被当成 9 天
  const cleaned = raw
    .replace(/\d{1,2}\s*月\s*\d{1,2}\s*(?:日|号)?/g, ' ')
    .replace(/\d{1,2}\s*[./-]\s*\d{1,2}/g, ' ');

  let m = /([一二三四五六七八九十两\d]+)\s*天/.exec(cleaned);
  if (m) {
    const n = cnNum(m[1]);
    if (n) return clamp(n);
  }
  m = /([一二三四五六七八九十两\d]+)\s*(?:个)?\s*(?:周|星期|礼拜)/.exec(cleaned);
  if (m) {
    const n = cnNum(m[1]);
    if (n) return clamp(n * 7);
  }
  if (/半个月/.test(cleaned)) return 15;
  if (/(?:一|1)\s*个月|一个月/.test(cleaned)) return 30;
  if (/(?:两|二|2)\s*个月/.test(cleaned)) return 60;
  if (/半个?月/.test(cleaned)) return 15;
  return null;
}
