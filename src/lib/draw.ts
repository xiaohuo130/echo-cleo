/**
 * 抽卡与卡册存储。
 *
 * 规则（docs/接口契约.md + 决策记录）：
 * - 每完成 3 件今日任务得 1 次抽卡；每天最多 3 次；
 * - 先按稀有度权重掷档（N 60 / R 28 / SR 10 / SSR 2），再从该档里优先抽「还没拥有」的词；
 * - 全档都拥有了就允许重复（重复卡是新的实例，stage 从 seed 重新养）；
 * - 卡落入 `cleo.cards.v1`（CardsStore），卡片数据只从这里读写。
 */
import type { CardsStore, Rarity, WordCard } from '../types';
import { CARD_POOL, artForWord, tagsForWord } from '../data/cardPool';
import { pickLevelWordExcluding } from '../app/level';
import type { BankWord } from '../app/wordBanks';
import { readStore, writeStore, STORE_KEYS } from './storage';

export const DRAW_EVERY = 3;
/** 每日抽卡次数上限已取消（2026-11-20 用户确认）：只保留「每完成 3 件得 1 次」。
 *  保留这个名字是为了不打断现有调用方的 `x >= MAX_DRAWS_PER_DAY` 判断（恒为 false）。 */
export const MAX_DRAWS_PER_DAY = Number.POSITIVE_INFINITY;

/** 没有专属插画的词，回退到按稀有度共用的底图（卡面 onError 也用它兜底） */
const ART: Record<Rarity, string> = {
  N: '/cards/ink/n.jpg',
  R: '/cards/ink/r.jpg',
  SR: '/cards/ink/sr.jpg',
  SSR: '/cards/ink/ssr.jpg',
};

export function artFallback(rarity: Rarity): string {
  return ART[rarity];
}

const WEIGHT: Record<Rarity, number> = { N: 60, R: 28, SR: 10, SSR: 2 };

export const EMPTY_CARDS: CardsStore = {
  version: 1,
  cards: [],
  meta: { drawTokens: 0, pity: 0, totalDrawn: 0, lastDrawAt: null },
};

function rollRarity(rand: () => number): Rarity {
  const roll = rand() * 100;
  if (roll < WEIGHT.SSR) return 'SSR';
  if (roll < WEIGHT.SSR + WEIGHT.SR) return 'SR';
  if (roll < WEIGHT.SSR + WEIGHT.SR + WEIGHT.R) return 'R';
  return 'N';
}

/** 一句任务标题里命中了几个该词的主题标签（0 = 跟这件事没关系） */
function taskScore(word: string, tasks: string[]): number {
  if (tasks.length === 0) return 0;
  const text = tasks.join(' ').toLowerCase();
  return tagsForWord(word).reduce((n, tag) => (text.includes(tag.toLowerCase()) ? n + 1 : n), 0);
}

/** 命中的那件任务标题（给卡面写「由今天做的『X』折出来」） */
function sourceTask(word: string, tasks: string[]): string | undefined {
  const text = (t: string) => t.toLowerCase();
  return tasks.find((task) => {
    const lower = text(task);
    return tagsForWord(word).some((tag) => lower.includes(tag.toLowerCase()));
  });
}

/**
 * 词库词 → 卡。
 *
 * 词库只带「英文 / 音标 / 中文」，卡面的 zh、en、phonetic 都有；
 * pos / enDef / example 留空，卡面与卡背都会自动跳过空字段。
 * 稀有度仍然现掷（卡牌品质与词的考试等级无关）。
 */
function toBankCard(word: BankWord, rand: () => number, tasks: string[]): WordCard {
  const rarity = rollRarity(rand);
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    word: word.en,
    phonetic: word.phonetic,
    pos: '',
    enDef: '',
    example: '',
    exampleZh: '',
    zh: word.zh,
    rarity,
    stage: 'seed',
    waterCount: 0,
    learnCount: 0,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: Date.now() + Math.floor(rand() * 3),
    artSrc: artForWord(word.en),
    fromTask: sourceTask(word.en, tasks),
  };
}

function toCard(word: (typeof CARD_POOL)[number], rand: () => number, tasks: string[]): WordCard {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    word: word.word,
    phonetic: word.phonetic,
    pos: word.pos,
    enDef: word.enDef,
    example: word.example,
    exampleZh: word.exampleZh,
    zh: word.zh,
    rarity: word.rarity,
    stage: 'seed',
    waterCount: 0,
    learnCount: 0,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: Date.now() + Math.floor(rand() * 3),
    // 一卡一图：每个词有自己的插画；缺图时卡面 onError 回退到稀有度底图
    artSrc: artForWord(word.word),
    fromTask: sourceTask(word.word, tasks),
  };
}

/**
 * 抽一张卡；existing 用来避开已拥有的词。
 * tasks = 今天做完的任务标题（可空）：给了就按主题匹配挑词，让卡和当天做的事对上。
 * 永不返回 null。
 */
export function drawOne(
  existing: WordCard[],
  rand: () => number = Math.random,
  tasks: string[] = [],
  /** AI 判断「跟今天做的事有关」的词（已在池内）；给了就优先从这里挑 */
  prefer: string[] = [],
): WordCard {
  const owned = new Set(existing.map((card) => card.word));
  const available = CARD_POOL.filter((word) => !owned.has(word.word));
  const poolAll = available.length ? available : CARD_POOL;

  // AI 选词优先：它比手写标签更懂任务语义（比如「C 语言学习」→ desk，而不是撞「学习」两字）
  if (prefer.length > 0) {
    const wanted = new Set(prefer.map((w) => w.trim().toLowerCase()));
    const hit = poolAll.filter((word) => wanted.has(word.word.toLowerCase()));
    if (hit.length > 0) return toCard(hit[Math.floor(rand() * hit.length)], rand, tasks);
  }

  // 词库词优先：这个世界的卡都从词库长出来。
  // 和钓鱼共用同一份水平状态（level.ts），抽到的词同样是「目标库为主、低一级辅助」。
  const bankWord = pickLevelWordExcluding(owned, rand);
  if (bankWord) return toBankCard(bankWord, rand, tasks);

  // 第一步先看「今天做完的事」能不能对上某个词。
  // 必须先在全体候选里匹配、再定稀有度：早期写法先按稀有度收窄，
  // 命中任务的词根本不在池子里，等于匹配永远失效（会抽到跟任务无关的卡）。
  if (tasks.length > 0) {
    const scored = poolAll.map((word) => ({ word, score: taskScore(word.word, tasks) }));
    const best = Math.max(...scored.map((item) => item.score));
    if (best > 0) {
      const top = scored.filter((item) => item.score === best).map((item) => item.word);
      // 稀有度跟词走：这条卡是「这件事折出来的」，光位由词自己的档位决定
      return toCard(top[Math.floor(rand() * top.length)], rand, tasks);
    }
  }

  const rarity = rollRarity(rand);
  const byRarity = poolAll.filter((word) => word.rarity === rarity);
  const fallback = CARD_POOL.filter((word) => word.rarity === rarity);

  const pool = byRarity.length ? byRarity : poolAll.length ? poolAll : fallback;
  return toCard(pool[Math.floor(rand() * pool.length)], rand, tasks);
}

export function loadCards(): CardsStore {
  const store = readStore<CardsStore>(STORE_KEYS.cards, EMPTY_CARDS);
  if (!store || !Array.isArray(store.cards)) return { ...EMPTY_CARDS };
  return {
    version: 1,
    cards: store.cards.filter(Boolean),
    meta: { ...EMPTY_CARDS.meta, ...(store.meta ?? {}) },
  };
}

export function saveCards(store: CardsStore): void {
  writeStore(STORE_KEYS.cards, store);
}

/** 今天已经抽了几张（按 createdAt 的本地日期） */
export function drawnToday(cards: WordCard[], today: string): number {
  return cards.filter((card) => {
    const d = new Date(card.createdAt);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` === today;
  }).length;
}

/** 今天已经攒到几次抽卡机会（每 3 件 1 次，不设每日上限） */
export function earnedDraws(doneCount: number): number {
  return Math.floor(doneCount / DRAW_EVERY);
}
