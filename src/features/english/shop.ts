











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
