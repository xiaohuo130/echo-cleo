import type { Rarity, WordCard } from '../types';

/**
 * ⚠️ 这是 P1 为了把「完成任务 → 抽卡」闭环跑通放的临时卡池，P2 接入词表与真实抽卡后整份删除。
 * 卡面暂时复用 public/cards 下 4 张 chibi 图（D10 的像素卡面还没产出），
 * 但数据结构已经是契约里的 WordCard，P2 替换时不用改存储格式。
 */

type DemoWord = Omit<WordCard, 'id' | 'rarity' | 'stage' | 'waterCount' | 'lastWateredAt' | 'nextReviewAt' | 'createdAt' | 'artSrc'>;

const ART: Record<Rarity, string> = {
  N: '/cards/ink/n.jpg',
  R: '/cards/ink/r.jpg',
  SR: '/cards/ink/sr.jpg',
  SSR: '/cards/ink/ssr.jpg',
};

const WORDS: DemoWord[] = [
  {
    word: 'echo',
    phonetic: '/ˈekəʊ/',
    pos: 'n.',
    enDef: 'a sound that comes back to you',
    example: 'Her voice left an echo in the empty room.',
    exampleZh: '她的声音在空房间里留下了回声。',
    zh: '回声；回响',
  },
  {
    word: 'seed',
    phonetic: '/siːd/',
    pos: 'n.',
    enDef: 'a small thing you plant to grow a new plant',
    example: 'Every card starts as a seed.',
    exampleZh: '每一张卡都从一粒种子开始。',
    zh: '种子',
  },
  {
    word: 'sprout',
    phonetic: '/spraʊt/',
    pos: 'v.',
    enDef: 'to start to grow',
    example: 'The little plant sprouted after the rain.',
    exampleZh: '那株小植物在雨后发芽了。',
    zh: '发芽；抽芽',
  },
  {
    word: 'bloom',
    phonetic: '/bluːm/',
    pos: 'v.',
    enDef: 'to open into a flower',
    example: 'The garden will bloom in May.',
    exampleZh: '花园会在五月开花。',
    zh: '开花；绽放',
  },
  {
    word: 'review',
    phonetic: '/rɪˈvjuː/',
    pos: 'v.',
    enDef: 'to look at something again so you remember it',
    example: 'Review the word before you sleep.',
    exampleZh: '睡前复习一下这个单词。',
    zh: '复习；回顾',
  },
  {
    word: 'quiet',
    phonetic: '/ˈkwaɪət/',
    pos: 'adj.',
    enDef: 'making little or no noise',
    example: 'The library is quiet in the morning.',
    exampleZh: '早晨的图书馆很安静。',
    zh: '安静的',
  },
  {
    word: 'habit',
    phonetic: '/ˈhæbɪt/',
    pos: 'n.',
    enDef: 'something you do often without thinking',
    example: 'Reading before bed is a good habit.',
    exampleZh: '睡前阅读是个好习惯。',
    zh: '习惯',
  },
  {
    word: 'warm',
    phonetic: '/wɔːm/',
    pos: 'adj.',
    enDef: 'a little hot, in a nice way',
    example: 'The lamp gives a warm light.',
    exampleZh: '这盏灯发出温暖的光。',
    zh: '温暖的',
  },
];

/** 权重：N 60 / R 28 / SR 10 / SSR 2，与 docs/接口契约.md 的卡池一致 */
function rollRarity(): Rarity {
  const roll = Math.random() * 100;
  if (roll < 2) return 'SSR';
  if (roll < 12) return 'SR';
  if (roll < 40) return 'R';
  return 'N';
}

export function drawDemoCard(): WordCard {
  const word = WORDS[Math.floor(Math.random() * WORDS.length)];
  const rarity = rollRarity();
  return {
    ...word,
    id: crypto.randomUUID(),
    rarity,
    stage: 'seed',
    waterCount: 0,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: Date.now(),
    artSrc: ART[rarity],
  };
}
