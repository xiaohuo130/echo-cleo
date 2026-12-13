/**
 * 交互学习 → 连锁复习队列（D48，2026-11-27 用户定）。
 *
 * 口径：
 *   · 任何一次**交互学习**（种下 / 浇水 / 钓鱼）产生的词，都要进这个队列；
 *   · 进队之后不会自己消失——每次再进田里浇水、或再钓鱼，先把到期的旧账还掉，
 *     这才叫「后续必定连锁」；
 *   · 题型由易到难逐级升：认词义 → 选中文 → 选英文 → 拼单词 → 填空；
 *   · 答对升一档、间隔拉长；答错降一档、10 分钟后再来（这条和 srs 的 RETRY_MINUTES 一致）。
 *
 * 只碰 localStorage，不碰 React；卡册的 learnCount / wrongCount 由调用方写回。
 */
import type { FishCatch } from './fishing';
import { expandZh } from './synonyms';
import type { WordCard } from '../types';

/**
 * 题型池（对齐 docs/接口契约.md 的 QuizType，2026-10-25 用户认可）：
 *   L1 再认      meaning（认词义，固定首题）/ en2cn-choice / cn2en-choice
 *   L2 线索回忆  en2cn-recall（看英回忆中文，给首字母）/ cn2en-hint（给中文写英文，给首字母+字母数）
 *   L3 产出      spell（字母块拼）/ dictation（听音写词）
 *   L4 应用      cloze（例句填空）/ make-sentence（造句，本地校验）
 * 文档里的 listen-write 与 dictation 是同一件事（听音写词），这里合并成一个。
 */
export type ReviewKind =
  | 'meaning'
  | 'en2cn-choice'
  | 'cn2en-choice'
  | 'en2cn-recall'
  | 'cn2en-hint'
  | 'spell'
  | 'dictation'
  | 'cloze'
  | 'make-sentence';

export const KIND_LABEL: Record<ReviewKind, string> = {
  meaning: '认词义',
  'en2cn-choice': '看英选中文',
  'cn2en-choice': '看中选英文',
  'en2cn-recall': '回忆中文',
  'cn2en-hint': '写英文',
  spell: '拼单词',
  dictation: '听音写词',
  cloze: '例句填空',
  'make-sentence': '造句',
};

/** 需要用户敲键盘的题型（选择题以外） */
export const TYPED_KINDS: readonly ReviewKind[] = [
  'en2cn-recall',
  'cn2en-hint',
  'dictation',
  'make-sentence',
];

/** 需要朗读的题型 */
export const AUDIO_KINDS: readonly ReviewKind[] = ['dictation', 'meaning'];

/** 阶段选池：前 2 次推进不出拼写/默写（D 口径） */
const L2_POOL: readonly ReviewKind[] = ['en2cn-recall', 'cn2en-hint', 'en2cn-choice'];
const L3_POOL: readonly ReviewKind[] = ['en2cn-recall', 'cn2en-hint', 'spell'];
const L4_POOL: readonly ReviewKind[] = ['spell', 'dictation', 'cloze', 'make-sentence'];

/** step 0 = 第一次见（认词义）；1 = 第二次；2~3 = 第 3~4 次；4+ = 掌握后复习 */
export const MAX_STEP = 6;


/** 这个词是在哪儿学到的（只用于文案，不参与排期） */
export type ReviewSource = 'plant' | 'water' | 'fish';

export type QueueItem = {
  /** 词的小写形式，按它去重 */
  id: string;
  word: string;
  zh: string;
  phonetic: string;
  example: string;
  exampleZh: string;
  /** 下一题用第几档题型（0..4），答对 +1、答错 -1 */
  step: number;
  /** 到期时间戳；到点后任何一次交互都会先把它拉出来 */
  dueAt: number;
  source: ReviewSource;
  wrongs: number;
  /** 最近一次答错的时刻：冷却期内不重出，下次出现时也会换一类题型（D59） */
  wrongAt?: number;
};

const KEY = 'cleo.reviewqueue.v1';
/** 队列上限：超出按「最早到期在前」截断，免得 localStorage 无限长 */
const MAX_ITEMS = 240;
/** 答对后的间隔一律**按天**排：1 天 → 3 天 → 7 天 → 15 天 → 30 天 → 60 天 → 90 天。
 *  「1」= 一天后（第二天）才到期，不再有 10 分钟 / 6 小时这种当天就拉回复习的档位 ——
 *  今天的词今天学完，第二天才该被当成「到期旧账」强制还（2026-11-28 用户口径）。 */
const DAY_MS = 24 * 60 * 60 * 1000;
const GAP_MS = [
  DAY_MS,
  DAY_MS,
  3 * DAY_MS,
  7 * DAY_MS,
  15 * DAY_MS,
  30 * DAY_MS,
  60 * DAY_MS,
] as const;
/** 答错后多久重来（与 srs.RETRY_MINUTES 对齐） */
const RETRY_MS = 10 * 60 * 1000;

function clampStep(step: number): number {
  const n = Math.floor(Number.isFinite(step) ? step : 0);
  return Math.max(0, Math.min(MAX_STEP, n));
}

/** 稳定小哈希：同一个词 + 同一个 step 永远算出同一种题型，重开面板不会变来变去 */
function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 这一项下一次该出哪种题：先按 step 选阶段池，再在池里轮换。
 * step 0 固定认词义；1 = L2（回忆/写，不出拼写）；2~3 = L2+L3（必含产出型）；4+ = L3+L4。
 */
export function kindOf(item: Pick<QueueItem, 'step' | 'id' | 'wrongs'>): ReviewKind {
  const step = clampStep(item.step);
  if (step === 0) return 'meaning';
  const pool = step === 1 ? L2_POOL : step <= 3 ? L3_POOL : L4_POOL;
  /* 答错过的词：同档池里往后挪一格，下次见到换一类题型，而不是一模一样再来（D59） */
  return pool[(hashId(item.id) + step + (item.wrongs ?? 0)) % pool.length];
}

/** 输入型题目的提示（首字母 / 字母数 / 中文首字） */
export function hintFor(item: QueueItem, kind: ReviewKind): string {
  const letters = item.word.replace(/[^a-zA-Z]/g, '').length;
  if (kind === 'en2cn-recall') return `中文意思 · 首字提示「${item.zh.slice(0, 1)}」`;
  if (kind === 'cn2en-hint') return `提示：${item.word.slice(0, 1)}…（共 ${letters} 个字母）`;
  if (kind === 'dictation') return '听读音，把单词写出来';
  if (kind === 'make-sentence') return '用这个词造一个简单句（至少 3 个词）';
  return '';
}

/** 中文释义切片：「打；击」「n. 苹果，苹果树」都能命中 */
function zhParts(zh: string): string[] {
  return zh
    .split(/[；;，,、/（）()]|\s{2,}/)
    .map((one) => one.replace(/^[a-z]+\.\s*/i, '').trim())
    .filter(Boolean);
}

/**
 * 输入型题目判分：
 *   · 回忆中文 —— 命中任意一个义项即算对；
 *   · 写英文 / 听音写词 —— 忽略大小写与标点；
 *   · 造句 —— 含目标词（整词）且至少 3 个词。真 AI 判句先留接口位。
 */
export function checkTyped(item: QueueItem, kind: ReviewKind, raw: string): boolean {
  const answer = raw.trim();
  if (!answer) return false;
  if (kind === 'en2cn-recall') {
    const norm = answer.replace(/\s/g, '');
    if (!norm) return false;
    /* 1) 原样包含：命中释义里的某个义项 */
    const parts = zhParts(item.zh);
    if (parts.some((part) => norm.includes(part) || part.includes(norm))) return true;
    /* 2) 近义容忍：两边都展开成义群再比。
       例：标准释义「忧愁的, 悲哀的」，玩家写「悲伤」——字面不同，但同属「难过」义群。 */
    const mine = expandZh(norm);
    const theirs = expandZh(item.zh);
    for (const a of mine) {
      for (const b of theirs) {
        if (a.includes(b) || b.includes(a)) return true;
      }
    }
    return false;
  }
  if (kind === 'make-sentence') {
    const words = answer.split(/\s+/).filter(Boolean);
    return words.length >= 3 && new RegExp(`\\b${item.word}\\b`, 'i').test(answer);
  }
  const norm = answer.toLowerCase().replace(/[^a-z]/g, '');
  return norm === item.word.toLowerCase().replace(/[^a-z]/g, '');
}

function normalize(raw: unknown): QueueItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const one = raw as Partial<QueueItem>;
  const word = typeof one.word === 'string' ? one.word.trim() : '';
  if (!word) return null;
  return {
    id: (typeof one.id === 'string' && one.id) || word.toLowerCase(),
    word,
    zh: typeof one.zh === 'string' ? one.zh : '',
    phonetic: typeof one.phonetic === 'string' ? one.phonetic : '',
    example: typeof one.example === 'string' ? one.example : '',
    exampleZh: typeof one.exampleZh === 'string' ? one.exampleZh : '',
    step: clampStep(one.step ?? 0),
    dueAt: typeof one.dueAt === 'number' ? one.dueAt : Date.now(),
    source: one.source === 'fish' || one.source === 'water' ? one.source : 'plant',
    wrongs: typeof one.wrongs === 'number' ? one.wrongs : 0,
    wrongAt: typeof one.wrongAt === 'number' ? one.wrongAt : undefined,
  };
}

export function loadQueue(): QueueItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.map(normalize).filter((one): one is QueueItem => one != null);
  } catch {
    return [];
  }
}

export function saveQueue(items: QueueItem[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    /* 存储满了就放弃这一次写，不打断游戏 */
  }
}

/** 从一张卡取入队信息 */
export function fromCard(card: WordCard): Omit<QueueItem, 'step' | 'dueAt' | 'source' | 'wrongs'> {
  return {
    id: card.word.toLowerCase(),
    word: card.word,
    zh: card.zh ?? '',
    phonetic: card.phonetic ?? '',
    example: card.example ?? '',
    exampleZh: card.exampleZh ?? '',
  };
}

/** 从一条渔获取入队信息（FishCatch / FishSpecies 都行） */
export function fromFish(catchOne: Pick<FishCatch, 'en' | 'zh' | 'phonetic'>): Omit<
  QueueItem,
  'step' | 'dueAt' | 'source' | 'wrongs'
> {
  return {
    id: catchOne.en.toLowerCase(),
    word: catchOne.en,
    zh: catchOne.zh ?? '',
    phonetic: catchOne.phonetic ?? '',
    example: '',
    exampleZh: '',
  };
}

/**
 * 入队（按词去重）。
 * 新词从「选中文」起步——认词义在种下那一刻已经做过了，不再重复；
 * 老词只补全字段、不重置进度，如果它的到期时间更早就顺带提前。
 */
export function enqueue(
  items: QueueItem[],
  info: Omit<QueueItem, 'step' | 'dueAt' | 'source' | 'wrongs'>,
  source: ReviewSource,
  now: number = Date.now(),
): QueueItem[] {
  const id = info.id || info.word.toLowerCase();
  const found = items.find((one) => one.id === id);
  if (found) {
    const merged: QueueItem = {
      ...found,
      word: info.word || found.word,
      zh: info.zh || found.zh,
      phonetic: info.phonetic || found.phonetic,
      example: info.example || found.example,
      exampleZh: info.exampleZh || found.exampleZh,
      /* 刚答错的词还在冷却：这次入队不把它拉回来（否则下次浇水立刻又见到它），
         隔几道题或十几分钟再出现（D59） */
      dueAt:
        found.wrongAt != null && now - found.wrongAt < RETRY_MS
          ? found.dueAt
          : Math.min(found.dueAt, now),
    };
    return sortQueue(items.map((one) => (one.id === id ? merged : one)));
  }
  const created: QueueItem = {
    ...info,
    id,
    // 第一次见这个词只给词义（认一遍），答完之后才升到「选中文」
    step: 0,
    dueAt: now,
    source,
    wrongs: 0,
  };
  return sortQueue([...items, created]).slice(0, MAX_ITEMS);
}

/** 到期时间早的排前面；同刻按词排序，保证顺序稳定 */
export function sortQueue(items: QueueItem[]): QueueItem[] {
  return [...items].sort((a, b) => a.dueAt - b.dueAt || a.word.localeCompare(b.word));
}

/**
 * 当前该先作答的那一项（到期的里最早的一个）；没有就 null。
 *
 * 2026-11-28 修：只有 **step > 0（真正答过至少一次）** 的项才算「到期旧账」。
 * step 0 是「刚种下 / 刚浇水、还没答过」的新词——它由那一次种下/浇水当场出题，
 * 不能在这里被当成到期复习。以前的写法把 dueAt <= now 的都算到期，于是：
 *   · 只抽到卡、一次都没学过，复习入口也会冒题（用户报「没学过却可以复习」）；
 *   · 种下后若没答就关掉，它会一直挂着，把面板锁在「到期词还完才能走」。
 */
export function pickDue(items: QueueItem[], now: number = Date.now()): QueueItem | null {
  let best: QueueItem | null = null;
  for (const one of items) {
    if (one.step <= 0) continue;
    if (one.dueAt > now) continue;
    if (!best || one.dueAt < best.dueAt) best = one;
  }
  return best;
}

/** 到期的旧账还剩几个（只数 step > 0、已过期的；用于结果页「还有 N 个」的提示） */
export function countDue(items: QueueItem[], now: number = Date.now()): number {
  let n = 0;
  for (const one of items) {
    if (one.step <= 0) continue;
    if (one.dueAt <= now) n += 1;
  }
  return n;
}

/** 某个词在队列里的那一项（按词查；没有就 null） */
export function findItem(items: QueueItem[], word: string): QueueItem | null {
  const id = word.toLowerCase();
  return items.find((one) => one.id === id) ?? null;
}

/**
 * 答完一题：对 → 升一档、间隔拉长；错 → 降一档、10 分钟后再来。
 * 返回新队列（不修改入参）。
 */
export function answerQueue(
  items: QueueItem[],
  id: string,
  correct: boolean,
  now: number = Date.now(),
): QueueItem[] {
  const next = items.map((one) => {
    if (one.id !== id) return one;
    if (correct) {
      const step = clampStep(one.step + 1);
      const gap = GAP_MS[Math.min(GAP_MS.length - 1, step)];
      return { ...one, step, dueAt: now + gap };
    }
    const step = clampStep(Math.max(1, one.step - 1));
    return { ...one, step, dueAt: now + RETRY_MS, wrongs: one.wrongs + 1, wrongAt: now };
  });
  return sortQueue(next);
}

/** 清空（调试 / 换目标考试时用） */
export function clearQueue(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 忽略 */
  }
}
