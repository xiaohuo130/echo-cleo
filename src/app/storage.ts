/**
 * 储物房（D61）：村庄东南那间瓦顶小屋。
 *
 * · 背包里的道具可以存进来（背包 → 储物房），也能取回去；
 * · 格数固定起步（12 格），升级去木工房花墨点买（+8 格/级，最多 5 级）；
 * · 存在 `cleo.storage.v1`，和背包 `cleo.items.v1` 完全分开，互不覆盖。
 */
import type { GardenItem } from '../features/english/garden';
import { readStore, writeStore } from '../lib/storage';

const STORAGE_KEY = 'cleo.storage.v1';

/** 初始 24 格（比背包起步的 12 格大一倍）；每升一级 +12：24 → 36 → 48 → 60 → 72 */
export const STORAGE_CAPACITY = [24, 36, 48, 60, 72] as const;
/** 从当前 level 升到下一级的墨点价 */
export const STORAGE_UPGRADE_COST = [80, 180, 320, 480] as const;

export type StorageStore = { version: 1; level: number; items: GardenItem[] };
export const EMPTY_STORAGE: StorageStore = { version: 1, level: 0, items: [] };

export function loadStorage(): StorageStore {
  const raw = readStore<StorageStore>(STORAGE_KEY, EMPTY_STORAGE);
  const level = Math.max(0, Math.min(STORAGE_CAPACITY.length - 1, Math.floor(raw.level) || 0));
  const items = Array.isArray(raw.items) ? raw.items.slice(0, STORAGE_CAPACITY[level]) : [];
  return { version: 1, level, items };
}

export function saveStorage(store: StorageStore): void {
  writeStore(STORAGE_KEY, store);
}

export function storageCapacity(level: number = loadStorage().level): number {
  return STORAGE_CAPACITY[Math.max(0, Math.min(STORAGE_CAPACITY.length - 1, level))];
}

export function storageUpgradeCost(level: number = loadStorage().level): number | null {
  if (level >= STORAGE_CAPACITY.length - 1) return null;
  return STORAGE_UPGRADE_COST[level];
}
