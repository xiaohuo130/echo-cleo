/**
 * 图书馆 · 学习（D57，2026-11-27 用户定）
 *
 * 口径：
 *   · 图书馆是「学习单词」的入口：走到图书管理员跟前按 E 打开；
 *   · 这里可以重新选学习范围（高中 / 四级 / 六级 / 考研 / 雅思 / 词组）；
 *   · 两种学法，二选一：
 *       按数量 = 学完 N 个词就结束（这个时候不设时间）；
 *       按时间 = 学满 N 分钟就结束（能学多少学多少，题型混着出）；
 *   · 复习不单列：到期旧词优先混进来，和新词一起统称「学习」。
 *
 * 只碰 localStorage 与词库，不碰 React。
 */
import { BANKS, bankWords, loadBankKey, saveBankKey, type BankKey, type BankWord } from './wordBanks';

export type LibMode = 'count' | 'time';

export type LibPlan = {
  /** 学习范围 */
  scope: BankKey;
  /** 按数量 / 按时间 */
  mode: LibMode;
  /** 按数量：这一次学多少个新词 */
  count: number;
  /** 按时间：这一次学多少分钟 */
  minutes: number;
};

export const LIB_COUNTS = [5, 10, 15, 20, 30] as const;
/** 按数量的自定义范围（用户 2026-11-27 定：默认 10 个，可自己填 1–100） */
export const LIB_COUNT_MIN = 1;
export const LIB_COUNT_MAX = 100;
/**
 * 「熟练」口径（用户 2026-11-27 定）：同一个词累计答对 3 次才算熟练；
 * 按数量模式要这 N 个词全部熟练才结算，没熟练的就继续重出。
 */
export const LIB_MASTER_NEED = 3;
/** 快捷时长只留几个常用的，其余在面板里自己填（1–180 分钟） */
export const LIB_MINUTES = [5, 10, 20] as const;
export const LIB_MINUTES_MIN = 1;
export const LIB_MINUTES_MAX = 180;
/** 范围选项 = 各考试词库；词组不单列，按比例混进每一档（用户 2026-11-27 定） */
export const LIB_SCOPES = BANKS.filter((bank) => bank.key !== 'phrase');

const KEY = 'cleo.library.plan.v1';

function asCount(n: unknown): number {
  const value = Math.round(Number(n));
  if (!Number.isFinite(value)) return 10;
  return Math.max(LIB_COUNT_MIN, Math.min(LIB_COUNT_MAX, value));
}

function asMinutes(n: unknown): number {
  const value = Math.round(Number(n));
  if (!Number.isFinite(value)) return 10;
  return Math.max(LIB_MINUTES_MIN, Math.min(LIB_MINUTES_MAX, value));
}

export function loadLibPlan(): LibPlan {
  const fallback: LibPlan = { scope: loadBankKey(), mode: 'count', count: 10, minutes: 10 };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    const one = JSON.parse(raw) as Partial<LibPlan>;
    const scope = BANKS.some((bank) => bank.key === one.scope) ? (one.scope as BankKey) : fallback.scope;
    return {
      scope,
      mode: one.mode === 'time' ? 'time' : 'count',
      count: asCount(one.count),
      minutes: asMinutes(one.minutes),
    };
  } catch {
    return fallback;
  }
}

export function saveLibPlan(plan: LibPlan): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(plan));
  } catch {
    /* 存不下就不存，不打断学习 */
  }
  /* 范围同时写回全局「目标考试」，抽卡 / 钓鱼也跟着换库 */
  saveBankKey(plan.scope);
}

/** 按范围抽 n 个还没进过本队的词（洗牌后取前 n 个）。
 *  词组不单列：每 5 个词里混 1 个词组（不足 5 个就不混），让各级词库都带一点搭配。 */
export function pickLibWords(scope: BankKey, n: number, exclude: Set<string>): BankWord[] {
  if (n <= 0) return [];
  const out: BankWord[] = [];
  const used = new Set(exclude);
  const draw = (bank: BankKey, count: number) => {
    if (count <= 0) return;
    const pool = bankWords(bank).filter((one) => !used.has(one.en.toLowerCase()));
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    for (const one of pool.slice(0, count)) {
      used.add(one.en.toLowerCase());
      out.push(one);
    }
  };
  if (scope === 'phrase') {
    draw('phrase', n);
    return out;
  }
  const phraseN = n >= 5 ? Math.max(1, Math.round(n / 5)) : 0;
  draw('phrase', phraseN);
  draw(scope, n - out.length);
  if (out.length < n) draw('cet4', n - out.length);
  return out.slice(0, n);
}

/* ---------- 学过的词（复习范围要覆盖「所有学过的单词」，不只卡册） ---------- */

export type LibLearnedWord = {
  en: string;
  zh: string;
  phonetic: string;
  /** 最后一次学它的时间 */
  at: number;
};

const LEARNED_KEY = 'cleo.library.learned.v1';
const LEARNED_MAX = 800;

export function loadLibLearned(): LibLearnedWord[] {
  try {
    const raw = localStorage.getItem(LEARNED_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as LibLearnedWord[];
    if (!Array.isArray(list)) return [];
    return list.filter((one) => one && typeof one.en === 'string' && one.en.length > 0);
  } catch {
    return [];
  }
}

/** 把这一轮图书馆学过的词记下来（同一个词只留一条，时间刷新到最近） */
export function recordLibLearned(
  words: { en: string; zh?: string; phonetic?: string }[],
): LibLearnedWord[] {
  const now = Date.now();
  const prev = loadLibLearned();
  const map = new Map(prev.map((one) => [one.en.toLowerCase(), one]));
  words.forEach((word, index) => {
    const key = word.en.toLowerCase();
    if (!key) return;
    const old = map.get(key);
    map.set(key, {
      en: word.en,
      zh: word.zh ?? old?.zh ?? '',
      phonetic: word.phonetic ?? old?.phonetic ?? '',
      at: now + index,
    });
  });
  const next = [...map.values()].sort((a, b) => b.at - a.at).slice(0, LEARNED_MAX);
  try {
    localStorage.setItem(LEARNED_KEY, JSON.stringify(next));
  } catch {
    /* 存不下就保持内存里的，下次再试 */
  }
  return next;
}
