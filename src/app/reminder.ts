/** 每日复习提醒。日期沿用本机时区，课程和任务的时段单独存放。 */
export type Reminder = {
  /** 每天几点，'HH:mm' */
  at: string;
  /** 关掉提醒 */
  off: boolean;
  /** 今天别再提醒（YYYY-MM-DD） */
  mutedDate?: string;
  /** 稍后提醒到这个时间戳 */
  snoozeUntil?: number;
  /** 上次真正弹过的时刻（用来判断今天是否已响过） */
  lastFiredAt?: number;
};

const KEY = 'cleo.remind.v1';

function ymd(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function loadReminder(): Reminder {
  const fallback: Reminder = { at: '20:30', off: false };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    const v = JSON.parse(raw) as Partial<Reminder>;
    const at = typeof v.at === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v.at) ? v.at : fallback.at;
    return {
      at,
      off: v.off === true,
      mutedDate: typeof v.mutedDate === 'string' ? v.mutedDate : undefined,
      snoozeUntil: typeof v.snoozeUntil === 'number' ? v.snoozeUntil : undefined,
      lastFiredAt: typeof v.lastFiredAt === 'number' ? v.lastFiredAt : undefined,
    };
  } catch {
    return fallback;
  }
}

export function saveReminder(r: Reminder): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(r));
  } catch {
    /* 隐私模式写入失败就不提醒，别影响主流程 */
  }
}

/** 现在是不是该弹提醒了 */
export function reminderDue(r: Reminder, now: Date = new Date()): boolean {
  if (r.off) return false;
  const today = ymd(now);
  if (r.mutedDate === today) return false;
  if (r.snoozeUntil) return now.getTime() >= r.snoozeUntil;
  if (r.lastFiredAt && ymd(new Date(r.lastFiredAt)) === today) return false;
  const [h, m] = r.at.split(':').map((n) => Number(n));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return false;
  const due = new Date(now);
  due.setHours(h, m, 0, 0);
  return now.getTime() >= due.getTime();
}

/** 记下这次响过的时间点 */
export function markFired(r: Reminder, now: Date = new Date()): Reminder {
  // 昨晚的「稍后」可以跨午夜，不能冲掉今天晚上的例行提醒。
  const last = r.lastFiredAt;
  const previousDay = r.snoozeUntil && last && ymd(new Date(last)) !== ymd(now);
  const beforeRegular = now.getHours() * 60 + now.getMinutes() < Number(r.at.slice(0, 2)) * 60 + Number(r.at.slice(3));
  return { ...r, lastFiredAt: previousDay && beforeRegular ? last : now.getTime(), snoozeUntil: undefined };
}

/** 「稍后 10 分钟」沿用原提醒日期。 */
export function snooze(r: Reminder, minutes = 10, now: Date = new Date()): Reminder {
  return { ...r, lastFiredAt: r.lastFiredAt ?? now.getTime(), snoozeUntil: now.getTime() + minutes * 60_000 };
}

/** 「今天不再提醒」 */
export function muteToday(r: Reminder, now: Date = new Date()): Reminder {
  return { ...r, mutedDate: ymd(now), lastFiredAt: now.getTime(), snoozeUntil: undefined };
}

/** 同频提示音，三次渐入、衰减。只控制应用里的提示声，不改系统音量。 */
let ringing: AudioContext | undefined;

export function stopChime() {
  const ctx = ringing;
  ringing = undefined;
  if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
}

export function playChime(level: number): boolean {
  if (typeof window === 'undefined' || !Number.isFinite(level) || level <= 0) return false;
  stopChime();
  try {
    const ctx = new AudioContext();
    ringing = ctx;
    const ping = ctx.createOscillator();
    const levelNode = ctx.createGain();
    const gain = levelNode.gain;
    const start = ctx.currentTime;
    const peak = Math.min(level, 100) * 0.0036;
    ping.frequency.value = 1450;
    gain.setValueAtTime(0, start);
    for (const offset of [0, 0.84, 1.68]) {
      const t = start + offset;
      gain.setValueAtTime(0, t);
      gain.linearRampToValueAtTime(peak, t + 0.018);
      gain.linearRampToValueAtTime(peak * 0.75, t + 0.19);
      gain.exponentialRampToValueAtTime(peak * 0.09, t + 0.56);
      gain.linearRampToValueAtTime(0, t + 0.74);
    }
    ping.connect(levelNode).connect(ctx.destination);
    const end = () => { if (ringing === ctx) stopChime(); };
    ping.onended = end;
    ping.start(start);
    ping.stop(start + 2.42);
    if (ctx.state === 'suspended') void ctx.resume().catch(end);
    // 浏览器禁止自动播放时不能在用户几分钟后第一次点击时补响。
    window.setTimeout(end, 3600);
    return true;
  } catch {
    stopChime();
    return false;
  }
}
