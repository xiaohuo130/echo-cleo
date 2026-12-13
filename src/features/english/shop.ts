/**
 * 商店：把背包里的收获道具卖给店主换墨点。
 *
 * 只负责「卖出」这一侧：读写的是 garden.ts 的同一个 `cleo.items.v1`，
 * 墨点余额也记在那里（`ink`）。升级背包、扩充田垄的扣款同样走那个存档，
 * 所以这里不再单独开一个钱包。
 *
 * 数值口径（改价格只动 SELL_PRICE_FLAT 一个数）：
 *   · 回收价不分稀有度，一律 5 墨点 —— 2026-11-27 用户定：道具身上不该有等级，
 *     稀有度是卡牌的概念（同一个词能出好几张不同档的卡），不是道具的
 *   · 卖出去的道具从背包里移除，释出的格子可以再收货
 */
import { inkOf, loadItems, saveItems, type GardenItem, type ItemsStore } from './garden';

export const SELL_PRICE_FLAT = 5;

export function sellPriceOf(_item: GardenItem): number {
  return SELL_PRICE_FLAT;
}

export type SellResult = {
  ok: boolean;
  message: string;
  items: ItemsStore;
  /** 这一次到手的墨点 */
  gained: number;
};

/** 卖一件（按道具 id）：从背包移除并结墨点 */
export function sellItem(id: string): SellResult {
  const items = loadItems();
  const target = items.items.find((item) => item.id === id);
  if (!target) return { ok: false, message: '背包里没有这件道具', items, gained: 0 };

  const gained = sellPriceOf(target);
  const next: ItemsStore = {
    ...items,
    items: items.items.filter((item) => item.id !== id),
    ink: inkOf(items) + gained,
  };
  saveItems(next);
  return { ok: true, message: `卖出「${target.word}」，墨点 +${gained}`, items: next, gained };
}

/** 一次卖光：价格按件累加，背包清空 */
export function sellAllItems(): SellResult {
  const items = loadItems();
  if (items.items.length === 0) return { ok: false, message: '背包是空的，没有可卖的东西', items, gained: 0 };

  const gained = items.items.reduce((sum, item) => sum + sellPriceOf(item), 0);
  const next: ItemsStore = { ...items, items: [], ink: inkOf(items) + gained };
  saveItems(next);
  return {
    ok: true,
    message: `卖掉 ${items.items.length} 件道具，墨点 +${gained}（现有 ${next.ink}）`,
    items: next,
    gained,
  };
}
