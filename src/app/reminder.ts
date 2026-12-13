/**
 * 复习提醒（本机）：设置页那个「每天 20:30 / 本机通知」到点真的响。
 *
 * 之前的坑：时间存在组件 useState 里，关掉设置就没了，也没有任何定时器 —— 纯装饰。
 * 现在：
 *  - 时间与开关存 localStorage（cleo.remind.v1），设置页改动立即落盘；
 *  - 主窗口每 20 秒检查一次，到了点就弹右下角卡片 + 响两声「叮」；
 *  - 当天已响过就不再响；「稍后」10 分钟后再来；「今天不再」写到 mutedDate。
 */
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
    const at = typeof v.at === 'string' && /^\d{2}:\d{2}$/.test(v.at) ? v.at : fallback.at;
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
  if (r.snoozeUntil && now.getTime() < r.snoozeUntil) return false;
  if (r.lastFiredAt && ymd(new Date(r.lastFiredAt)) === today) return false;
  const [h, m] = r.at.split(':').map((n) => Number(n));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return false;
  const due = new Date(now);
  due.setHours(h, m, 0, 0);
  return now.getTime() >= due.getTime();
}

/** 记下这次响过的时间点 */
export function markFired(r: Reminder, now: Date = new Date()): Reminder {
  return { ...r, lastFiredAt: now.getTime(), snoozeUntil: undefined };
}

/** 「稍后 10 分钟」：清掉今天的已响标记，等 10 分钟再弹 */
export function snooze(r: Reminder, minutes = 10, now: Date = new Date()): Reminder {
  return { ...r, lastFiredAt: undefined, snoozeUntil: now.getTime() + minutes * 60_000 };
}

/** 「今天不再提醒」 */
export function muteToday(r: Reminder, now: Date = new Date()): Reminder {
  return { ...r, mutedDate: ymd(now), lastFiredAt: now.getTime(), snoozeUntil: undefined };
}

/**
 * 两声「叮」的提示音：用 WebAudio 现场合成，不依赖任何音频文件，
 * 和「和纸墨朱印」的气质配一对木鱼似的清亮短音。
 */
export function playChime(): void {
  if (typeof window === 'undefined') return;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  let ctx: AudioContext;
  try {
    ctx = new Ctx();
  } catch {
    return;
  }
  /* 两个音：E6 → A6，各 0.22s，带指数衰减，像一声回响 */
  const notes: { freq: number; start: number }[] = [
    { freq: 1318.5, start: 0 },
    { freq: 1760, start: 0.16 },
  ];
  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = n.freq;
    const t0 = ctx.currentTime + n.start;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.42);
  }
  window.setTimeout(() => {
    void ctx.close();
  }, 900);
}
