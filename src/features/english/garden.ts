/**
 * 田垄：把卡册里的卡种在田里，浇水推进形态，开花后收获一件道具。
 *
 * 存储：
 *   · 卡本身仍只存在 `cleo.cards.v1`（draw.ts 管），这里只改卡上的
 *     `waterCount / lastWateredAt / stage / harvestedAt`；
 *   · 收获出来的道具记在 `cleo.items.v1`（`{ version, items }`）。
 *
 * 规则判定全部来自 ./srs.ts（D32），这里只负责读写与返回给 UI 的文案。
 */
import type { CardsStore, Rarity, WordCard } from '../../types';
import { loadCards, saveCards } from '../../lib/draw';
import { readStore, writeStore } from '../../lib/storage';
import {
  canHarvest,
  canWaterCardToday,
  localDay,
  stageFor,
  waterBlockedReason,
  waterCard,
  waterRemaining,
  WATER_TO_BLOOM,
} from './srs';

/** 道具品质：由产出它的那张卡的稀有度决定（D47：品质跟卡牌固定，不做第二次随机） */
export type ItemQuality = 'common' | 'fine' | 'rare' | 'precious';

/** 卡档 → 道具品质，一一对应 */
export const QUALITY_BY_RARITY: Record<Rarity, ItemQuality> = {
  N: 'common',
  R: 'fine',
  SR: 'rare',
  SSR: 'precious',
};

export type GardenItem = {
  id: string;
  /** 收获时田里那张卡的词，方便在道具列表里认出来源 */
  word: string;
  /** 词的中文释义：写词条时给 AI 当上下文，老存档没有则为空 */
  zh?: string;
  rarity: Rarity;
  /** 品质档：跟卡牌固定，只用于展示与收藏排序 */
  quality: ItemQuality;
  /** 收藏词条：由 AI 随机生成，纯展示（空数组 = 还没生成） */
  traits: string[];
  /** 道具图：收获后按这张卡的词现画，320px webp data URL（空 = 还在画 / 画失败） */
  art?: string;
  at: number;
};

export type ItemsStore = {
  version: 1;
  items: GardenItem[];
  /** 墨点余额。老存档只有 items 没有 ink，读进来按 0 算（见 inkOf） */
  ink: number;
};

/** 每收一件道具固定得的墨点（D34） */
export const HARVEST_INK = 6;

/** 墨点余额：老存档没有 ink 字段时按 0 算，不把 undefined 漏进 UI */
export function inkOf(store: ItemsStore): number {
  return typeof store.ink === 'number' && Number.isFinite(store.ink) ? store.ink : 0;
}

const ITEMS_KEY = 'cleo.items.v1';
export const EMPTY_ITEMS: ItemsStore = { version: 1, items: [], ink: 0 };

export function loadItems(): ItemsStore {
  const store = readStore<ItemsStore>(ITEMS_KEY, EMPTY_ITEMS);
  if (!store || !Array.isArray(store.items)) return { version: 1, items: [], ink: 0 };
  /* 老存档没有 quality / traits：品质由 rarity 推回（D47），词条补空数组待 AI 生成 */
  const items = store.items.filter(Boolean).map((item) => ({
    ...item,
    quality: item.quality ?? QUALITY_BY_RARITY[item.rarity] ?? 'common',
    traits: Array.isArray(item.traits) ? item.traits : [],
  }));
  return { version: 1, items, ink: inkOf(store) };
}

export function saveItems(store: ItemsStore): void {
  writeStore(ITEMS_KEY, store);
}

/* ---------- 背包：装收获道具的格数，商店里花墨点升 ---------- */

export type BagStore = { version: 1; level: number };

/** 背包容量档位，下标就是 level：0 档 12 格 */
export const BAG_CAPACITY = [12, 20, 30, 42] as const;

/** 从当前 level 升到下一档的墨点价；长度 = BAG_CAPACITY.length - 1 */
export const BAG_UPGRADE_COST = [60, 140, 260] as const;

const BAG_KEY = 'cleo.bag.v1';
export const EMPTY_BAG: BagStore = { version: 1, level: 0 };

/** 读背包等级；越界（改过档位表）夹到合法范围，不把脏值漏进 UI */
export function loadBag(): BagStore {
  const store = readStore<BagStore>(BAG_KEY, EMPTY_BAG);
  const raw = store && typeof store.level === 'number' ? store.level : 0;
  const level = Math.max(0, Math.min(BAG_CAPACITY.length - 1, Math.floor(raw) || 0));
  return { version: 1, level };
}

export function saveBag(store: BagStore): void {
  writeStore(BAG_KEY, store);
}

export function bagCapacity(level: number = loadBag().level): number {
  return BAG_CAPACITY[Math.max(0, Math.min(BAG_CAPACITY.length - 1, level))];
}

/** 下一档价格；已经到顶返回 null（按钮据此置灰） */
export function bagUpgradeCost(level: number = loadBag().level): number | null {
  if (level >= BAG_CAPACITY.length - 1) return null;
  return BAG_UPGRADE_COST[level] ?? null;
}

export type BagResult = {
  ok: boolean;
  message: string;
  items: ItemsStore;
  bag: BagStore;
};

/** 花墨点把背包升一档（商店里按 E 的那个「买更大的背包」） */
export function expandBag(): BagResult {
  const items = loadItems();
  const bag = loadBag();
  const cost = bagUpgradeCost(bag.level);
  if (cost === null) return { ok: false, message: '背包已经扩到最大了', items, bag };
  const ink = inkOf(items);
  if (ink < cost) return { ok: false, message: `墨点不够（要 ${cost}，现在 ${ink}）`, items, bag };

  const nextItems: ItemsStore = { ...items, items: items.items, ink: ink - cost };
  const nextBag: BagStore = { version: 1, level: bag.level + 1 };
  saveItems(nextItems);
  saveBag(nextBag);
  return {
    ok: true,
    message: `背包扩到 ${bagCapacity(nextBag.level)} 格（墨点 -${cost}）`,
    items: nextItems,
    bag: nextBag,
  };
}

/** 田垄里还在地里的卡：**已经种下**、还没收获，按种下时间早晚排 */
export function gardenCards(store: CardsStore): WordCard[] {
  return store.cards
    .filter((card) => !card.harvestedAt && card.plantedAt)
    .sort((a, b) => (a.plantedAt ?? 0) - (b.plantedAt ?? 0));
}

/**
 * 田垄的「种植上限等级」。地图**恒为 5×5=25 格**，这个等级只决定同时能种几株（9 / 16 / 25）；
 * 升级只提高容量，不移动任何已种作物，格子编号即位置。
 */
export type FieldEdge = 3 | 4 | 5;
export const DEFAULT_FIELD_EDGE: FieldEdge = 3;
export const FIELD_PLOT_COUNT = 25;

const FIELD_STORE_KEY = 'cleo.farm.v1';

export function normalizeFieldEdge(value: unknown): FieldEdge {
  const n = typeof value === 'string' ? Number(value) : value;
  return n === 4 || n === 5 ? n : DEFAULT_FIELD_EDGE;
}

/** 当前田垄边长（默认 3×3）。升级后写回同一份本地存储，刷新也还在。 */
export function loadFieldEdge(): FieldEdge {
  try {
    return normalizeFieldEdge(localStorage.getItem(FIELD_STORE_KEY));
  } catch {
    return DEFAULT_FIELD_EDGE;
  }
}

export function saveFieldEdge(edge: FieldEdge): void {
  try {
    localStorage.setItem(FIELD_STORE_KEY, String(normalizeFieldEdge(edge)));
  } catch {
    /* 隐私模式写不进去就算了，下次还会回到默认 3×3 */
  }
}

/** 田垄格数：3×3=9 / 4×4=16 / 5×5=25。HUD 的「农田 x / N」用的就是这个数。 */
export function fieldSizeOf(edge: FieldEdge = loadFieldEdge()): number {
  return edge * edge;
}

/**
 * 开地价格（木工房）：3×3 → 4×4 要 120 墨点，4×4 → 5×5 要 260 墨点。
 * 一次性的，不会重复扣；数值只是初版，后面调平衡只改这里。
 */
export const FIELD_UPGRADE_COST = { 4: 120, 5: 260 } as const;

/** 下一级边长；已经 5×5 就没有下一级（返回 null） */
export function nextFieldEdge(edge: FieldEdge = loadFieldEdge()): FieldEdge | null {
  if (edge === 3) return 4;
  if (edge === 4) return 5;
  return null;
}

/** 开下一块地要多少墨点；满级返回 null */
export function fieldUpgradeCost(edge: FieldEdge = loadFieldEdge()): number | null {
  const next = nextFieldEdge(edge);
  return next ? FIELD_UPGRADE_COST[next as 4 | 5] : null;
}

export type ExpandResult = {
  ok: boolean;
  message: string;
  items: ItemsStore;
  edge: FieldEdge;
};

/**
 * 木工房「再开一块地」：扣墨点、把边长升一级。格子数跟着 9 → 16 → 25。
 *
 * 已满级、墨点不够都返回 ok=false 并带原因，UI 直接弹 message。
 * 已经在田里的卡不受影响（`plantOne` 的 slot 里存的是序号，没动过）。
 */
export function expandField(): ExpandResult {
  const items = loadItems();
  const edge = loadFieldEdge();
  const next = nextFieldEdge(edge);
  if (!next) {
    return { ok: false, message: '种植上限已满（25 格）', items, edge };
  }
  const cost = FIELD_UPGRADE_COST[next as 4 | 5];
  const ink = inkOf(items);
  if (ink < cost) {
    return {
      ok: false,
      message: `墨点不够，还差 ${cost - ink} 点（开这一块要 ${cost} 点）`,
      items,
      edge,
    };
  }
  const nextItems: ItemsStore = { ...items, items: items.items, ink: ink - cost };
  saveItems(nextItems);
  saveFieldEdge(next);
  return {
    ok: true,
    message: `种植上限提升，现在能种 ${next * next} 格（墨点 −${cost}）`,
    items: nextItems,
    edge: next,
  };
}

/**
 * 固定 5×5 的格子，空格子是 `null`。
 *
 * 新数据每张在地里的卡都写了 `slot`；老数据只有 `plantedAt`，
 * 这里按种下时间顺序把它们补进第一个空格子，升级后不会出现「有卡却看不见」。
 * 升级只改变同时可种的数量，已有 slot 保持原位。
 */
export function gardenSlots(
  store: CardsStore,
  _edge?: FieldEdge,
): (WordCard | null)[] {
  const size = FIELD_PLOT_COUNT;
  const slots: (WordCard | null)[] = new Array(size).fill(null);
  const pending: WordCard[] = [];

  for (const card of gardenCards(store)) {
    const at = card.slot;
    if (typeof at === 'number' && at >= 0 && at < size && !slots[at]) {
      slots[at] = card;
    } else {
      pending.push(card);
    }
  }

  for (const card of pending) {
    const free = slots.findIndex((s) => s === null);
    if (free === -1) break;
    slots[free] = card;
  }

  return slots;
}

/** 卡册里还能种下的卡：抽到了、还没收获、也还没种进田里 */
export function seedableCards(store: CardsStore): WordCard[] {
  return store.cards
    .filter((card) => !card.harvestedAt && !card.plantedAt)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export type GardenResult = {
  ok: boolean;
  message: string;
  cards: CardsStore;
  items: ItemsStore;
};

function fail(cards: CardsStore, items: ItemsStore, message: string): GardenResult {
  return { ok: false, message, cards, items };
}

/**
 * 从卡册挑一张卡种下：只有抽到、没收获、也没种过的卡能种。
 *
 * `slot` 传 0–24表示「点在哪一格就种哪一格」，格子被占就报错；
 * 不传则落到第一个空格子（老的「从卡册选一张种下」按钮走这条路）。
 */
export function plantOne(
  cardId: string,
  now: number = Date.now(),
  slot?: number,
): GardenResult {
  const cards = loadCards();
  const items = loadItems();
  const card = cards.cards.find((c) => c.id === cardId);
  if (!card) return fail(cards, items, '这张卡不在卡册里');
  if (card.harvestedAt) return fail(cards, items, '这张卡已经收获过了');
  if (card.plantedAt) return fail(cards, items, '这张卡已经在地里了');

  const edge = loadFieldEdge();
  const size = edge * edge;
  const slots = gardenSlots(cards);
  /* 整块地的容量先拦一次：地满以后每个格子都有作物，玩家点哪格都只会看到
     「这格已经有作物」，看不懂。满了就给「已达土地上限」，这也是升级开地的钩子。 */
  if (gardenCards(cards).length >= size) {
    return fail(cards, items, `田垄已满（${size} 格全种上了），先收获几株，或去木工房扩一块地`);
  }
  let target: number;
  if (typeof slot === 'number') {
    if (!Number.isInteger(slot) || slot < 0 || slot >= FIELD_PLOT_COUNT) return fail(cards, items, '这块地不存在');
    if (slots[slot]) return fail(cards, items, '这块地里已经有作物了');
    target = slot;
  } else {
    target = slots.findIndex((s) => s === null);
    if (target === -1) return fail(cards, items, '田垄满了，先收获几株再种');
  }

  const next = {
    ...cards,
    cards: cards.cards.map((c) =>
      c.id === card.id ? { ...c, plantedAt: now, slot: target } : c,
    ),
  };
  saveCards(next);

  return { ok: true, message: `把「${card.word}」种进第 ${target + 1} 格了`, cards: next, items };
}

/** 浇一次水：先过「今天是否已浇」与「是否已开花」，再写库 */
export function waterOne(cardId: string, now: number = Date.now()): GardenResult {
  const cards = loadCards();
  const items = loadItems();
  const card = cards.cards.find((c) => c.id === cardId);
  if (!card) return fail(cards, items, '这张卡不在卡册里');
  if (card.harvestedAt) return fail(cards, items, '这张卡已经收获过了');

  const today = localDay(now);
  if (!canWaterCardToday(card, today)) {
    return fail(cards, items, waterBlockedReason(card, today) || '今天不能再浇了');
  }

  const watered = waterCard(card, now);
  const next = { ...cards, cards: cards.cards.map((c) => (c.id === card.id ? watered : c)) };
  saveCards(next);

  const left = waterRemaining(watered);
  const stageText: Record<string, string> = {
    seed: '种子',
    sprout: '发芽',
    bud: '花苞',
    bloom: '开花',
  };
  const message =
    watered.waterCount >= WATER_TO_BLOOM
      ? `浇了第 ${watered.waterCount} 次水，${watered.word} 开花了，可以收获`
      : `浇了第 ${watered.waterCount} 次水，${watered.word} 长成「${stageText[stageFor(watered.waterCount)]}」，还差 ${left} 次开花`;

  return { ok: true, message, cards: next, items };
}

/** 收获：开花后的卡再按一次，收进卡册并产出一件道具（D34） */
export function harvestOne(cardId: string, now: number = Date.now()): GardenResult {
  const cards = loadCards();
  const items = loadItems();
  const card = cards.cards.find((c) => c.id === cardId);
  if (!card) return fail(cards, items, '这张卡不在卡册里');
  if (!canHarvest(card)) return fail(cards, items, '还没开花，再浇几次水');
  /* 背包满了就别收：收下来没地方放，卡又已经被标成收获过，等于吞了 */
  const capacity = bagCapacity();
  if (items.items.length >= capacity) {
    return fail(cards, items, `背包满了（${capacity} 格），先去商店卖掉几件道具`);
  }

  const next = {
    ...cards,
    cards: cards.cards.map((c) => (c.id === card.id ? { ...c, harvestedAt: now } : c)),
  };
  const item: GardenItem = {
    id: `${card.id}-item`,
    word: card.word,
    zh: card.zh,
    rarity: card.rarity,
    /* 品质跟卡牌固定（D47）；词条先留空，进背包时由 AI 补（见 items.ts 的 requestTraits） */
    quality: QUALITY_BY_RARITY[card.rarity] ?? 'common',
    traits: [],
    at: now,
  };
  const nextItems: ItemsStore = {
    version: 1,
    items: [...items.items, item],
    ink: inkOf(items) + HARVEST_INK,
  };

  saveCards(next);
  saveItems(nextItems);

  return {
    ok: true,
    message: `收下「${card.word}」的道具，墨点 +${HARVEST_INK}（现有 ${nextItems.ink}）`,
    cards: next,
    items: nextItems,
  };
}
