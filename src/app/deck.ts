import type { Rarity, WordCard } from '../types';

/**
 * 卡库（当前是内置示例，接真实存储后只需换这一处）。
 *
 * 主页扇形卡、卡册弹窗都从这里取数据，**不要各自写死**：
 * 一个地方改词/换画/加卡，主页与卡册同时变。
 */
export const DECK: WordCard[] = [
  {
    id: 'deck-ssr',
    word: 'first snow',
    phonetic: '/fɜːst snəʊ/',
    pos: '名',
    enDef: '入冬后的第一场雪',
    example: 'The kids ran out to catch the first snow.',
    exampleZh: '孩子们跑出去接初雪。',
    zh: '初雪',
    rarity: 'SSR',
    stage: 'bloom',
    waterCount: 4,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: 0,
    artSrc: '/cards/ink/ssr.jpg',
  },
  {
    id: 'deck-sr',
    word: 'corridor',
    phonetic: '/ˈkɒrɪdɔː(r)/',
    pos: '名',
    enDef: '两侧有柱的长廊',
    example: 'She walked down the long corridor.',
    exampleZh: '她沿着长长的回廊走过去。',
    zh: '回廊',
    rarity: 'SR',
    stage: 'bud',
    waterCount: 3,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: 0,
    artSrc: '/cards/ink/sr.jpg',
  },
  {
    id: 'deck-r',
    word: 'desk lamp',
    phonetic: '/ˈdesk læmp/',
    pos: '名',
    enDef: '看书时照亮桌面的灯',
    example: 'He turned on the desk lamp.',
    exampleZh: '他打开了台灯。',
    zh: '台灯',
    rarity: 'R',
    stage: 'sprout',
    waterCount: 2,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: 0,
    artSrc: '/cards/ink/r.jpg',
  },
  {
    id: 'deck-n',
    word: 'bookshelf',
    phonetic: '/ˈbʊkʃelf/',
    pos: '名',
    enDef: '放书的架子',
    example: 'The bookshelf is full of old books.',
    exampleZh: '书架上摆满了旧书。',
    zh: '书架',
    rarity: 'N',
    stage: 'seed',
    waterCount: 1,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: 0,
    artSrc: '/cards/ink/n.jpg',
  },
];

/** 高稀有度排在上面 */
export const RARITY_ORDER: Rarity[] = ['SSR', 'SR', 'R', 'N'];

/** 每档的总卡位。真实卡库接进来后由数据推导，眼下先用一个能看出「还差几张」的分布。 */
export const SLOTS: Record<Rarity, number> = { SSR: 2, SR: 3, R: 4, N: 4 };

/** 已收 / 共几个卡位 */
export const DECK_SIZE = DECK.length;
export const TOTAL_SLOTS = RARITY_ORDER.reduce((sum, rarity) => sum + SLOTS[rarity], 0);

/** 把第三行文案（名 · 释义）拼出来，主页与卡册共用 */
export function cardMetaLine(card: WordCard): string | undefined {
  const parts = [card.pos, card.enDef].map((item) => (item ?? '').trim()).filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}
