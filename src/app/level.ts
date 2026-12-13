/**
 * 学习水平（自适应题库）
 *
 * 玩家**永远不选标签**：外部设定只表达「目标考试」，比如四级。
 * 系统把它翻译成「目标库 + 低一级的辅助库」两档，再按答题表现自动调比例：
 *
 *   · 开局先摸底：前 3 题都从辅助库（低一级）出，看看底子；
 *   · 摸底 3 题里答对 ≥2 → 立刻以目标库为主（65%），高中/四级只留辅助；
 *     3 题全对 → 75%（底子够，直接上强度）；
 *   · 之后每答对 +0.06、答错 −0.18，夹在 [0.25, 0.9]：
 *       一直对 → 最高 90% 目标库，留 10% 辅助库做回顾；
 *       一直错 → 降回 25% 目标库、75% 辅助库，先把底子补上。
 *
 * 钓鱼出题与任务抽卡共用这一份状态——同一个人的水平不该两套标准。
 *
 * 状态存 `cleo.wordlevel.v1`；外部目标（`cleo.wordbank.v1`）一变就重新摸底。
 */
import { bankWords, loadBankKey, type BankKey, type BankWord } from './wordBanks';

export type LevelState = {
  /** 目标库（外部设定，如四级） */
  target: BankKey;
  /** 辅助库（低一级，摸底与补底子用） */
  support: BankKey;
  /** 主库权重：0–1，抽下一个词时按这个概率走 target */
  weight: number;
  /** 摸底还剩几题 */
  probeLeft: number;
  /** 摸底答对了几题 */
  probeHit: number;
  /** 连续答对 */
  streak: number;
  /** 一共答了几题（调试/统计用） */
  answered: number;
};

const STORE_KEY = 'cleo.wordlevel.v1';
const PROBE_SIZE = 3;

/** 目标库 → 低一级的辅助库；高中没有更低的了，就用自己 */
export function supportOf(target: BankKey): BankKey {
  switch (target) {
    case 'high':
      return 'high';
    case 'cet4':
      return 'high';
    case 'cet6':
      return 'cet4';
    case 'kaoyan':
      return 'cet6';
    case 'ielts':
      return 'cet6';
    case 'phrase':
      /* 词组是「表达方式」，底子还是四级词汇 */
      return 'cet4';
    default:
      return 'high';
  }
}

function freshState(target: BankKey): LevelState {
  return {
    target,
    support: supportOf(target),
    weight: 0.15,
    probeLeft: PROBE_SIZE,
    probeHit: 0,
    streak: 0,
    answered: 0,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function loadLevelState(): LevelState {
  const target = loadBankKey();
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LevelState>;
      /* 目标换了（或数据坏了）就重新摸底，不能拿旧水平套新考试 */
      if (parsed && parsed.target === target) {
        return {
          target,
          support: parsed.support ?? supportOf(target),
          weight: clamp(Number(parsed.weight ?? 0.15), 0, 1),
          probeLeft: Math.max(0, Number(parsed.probeLeft ?? 0)),
          probeHit: Math.max(0, Number(parsed.probeHit ?? 0)),
          streak: Math.max(0, Number(parsed.streak ?? 0)),
          answered: Math.max(0, Number(parsed.answered ?? 0)),
        };
      }
    }
  } catch {
    /* 读不到就按新手来 */
  }
  return freshState(target);
}

export function saveLevelState(state: LevelState): void {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    /* 存不下不影响本次游玩 */
  }
}

/**
 * 记一次答题结果（钓鱼/抽卡前的测验都算）。
 *
 * 摸底阶段只看「对了几题」，不逐题调权重；摸底一结束一次性定档。
 */
export function noteAnswer(correct: boolean): LevelState {
  const state = loadLevelState();
  state.answered += 1;

  if (state.probeLeft > 0) {
    if (correct) {
      state.probeHit += 1;
      state.streak += 1;
    } else {
      state.streak = 0;
    }
    state.probeLeft -= 1;
    if (state.probeLeft === 0) {
      /* 摸底结束：底子好就快速上目标库，底子弱就留在辅助库 */
      if (state.probeHit >= 3) state.weight = 0.75;
      else if (state.probeHit >= 2) state.weight = 0.62;
      else state.weight = 0.3;
    }
  } else {
    if (correct) {
      state.streak += 1;
      state.weight = clamp(state.weight + 0.06, 0.25, 0.9);
    } else {
      state.streak = 0;
      state.weight = clamp(state.weight - 0.18, 0.25, 0.9);
    }
  }

  saveLevelState(state);
  return state;
}

/** 这一题走哪个库：摸底恒走辅助库，之后按权重二选一 */
export function pickBank(state: LevelState, rand: () => number = Math.random): BankKey {
  if (state.probeLeft > 0) return state.support;
  if (state.support === state.target) return state.target;
  return rand() < state.weight ? state.target : state.support;
}

/** 从词库抽一个词（出题/抽卡都走这里，保证同一个人的难度一致） */
export function pickLevelWord(rand: () => number = Math.random): BankWord {
  const state = loadLevelState();
  const bank = pickBank(state, rand);
  const words = bankWords(bank);
  const pool = words.length ? words : bankWords(state.target);
  const fallback = pool.length ? pool : bankWords('cet4');
  return fallback[Math.floor(rand() * fallback.length)] ?? fallback[0];
}

/**
 * 抽一个「卡册里还没有」的词（任务抽卡用）。
 * 词库很大，撞词概率极低；连撞几次就接受重复，别死循环。
 */
export function pickLevelWordExcluding(
  owned: Set<string>,
  rand: () => number = Math.random,
  tries = 12,
): BankWord | null {
  let last: BankWord | null = null;
  for (let i = 0; i < tries; i += 1) {
    const word = pickLevelWord(rand);
    if (!word) return null;
    last = word;
    if (!owned.has(word.en)) return word;
  }
  return last;
}

/** 清空水平重新摸底（设置里「重新开始」或换目标考试时用） */
export function resetLevelState(): void {
  try {
    window.localStorage.removeItem(STORE_KEY);
  } catch {
    /* 清不掉也不影响下次读默认值 */
  }
}

/** 摸底是否还没做完（UI 想给一句「先看看你现在的底子」时用） */
export function isProbing(): boolean {
  return loadLevelState().probeLeft > 0;
}
