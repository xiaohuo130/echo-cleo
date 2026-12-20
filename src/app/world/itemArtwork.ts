import { useEffect, useRef, useState } from 'react';
import { loadItems, saveItems, type GardenItem, type ItemsStore } from '../../features/english/garden';
import {
  artKey, cachedArt, ensureItemArt, looseKey, prefetchArt, type ItemArtResult,
} from '../../features/english/itemArt';
import { loadStorage, saveStorage, type StorageStore } from '../storage';

type Job = {
  priority: number;
  run: () => Promise<ItemArtResult>;
  result: Promise<ItemArtResult>;
  finish: (result: ItemArtResult) => void;
};

/** 整个家园共享队列，包括关掉小窗又打开的情况。排队或执行中的同词共用一个结果。 */
export function createArtQueue() {
  const jobs = new Map<string, Job>();
  const waiting: Job[] = [];
  let active = 0;
  function pump() {
    while (active < 2 && waiting.length) {
      waiting.sort((a, b) => b.priority - a.priority);
      const job = waiting.shift()!;
      active++;
      void Promise.resolve().then(job.run).catch(() => ({ ok: false, error: '稍后可以重试' })).then(job.finish);
    }
  }
  function promote(key: string, priority: number) {
    const job = jobs.get(key);
    if (job) job.priority = Math.max(job.priority, priority);
  }
  function add(key: string, run: Job['run'], priority = 0) {
    const prior = jobs.get(key);
    if (prior) {
      promote(key, priority);
      return prior.result;
    }
    let resolve!: Job['finish'];
    const result = new Promise<ItemArtResult>(done => { resolve = done; });
    const job: Job = {
      priority, run, result,
      finish(value) {
        jobs.delete(key);
        active--;
        resolve(value);
        pump();
      },
    };
    jobs.set(key, job);
    waiting.push(job);
    pump();
    return result;
  }
  return { add, promote };
}
const artQueue = createArtQueue();
const keyOf = (item: GardenItem) => looseKey(item.word);

/** 沿用已有的播种、提竿预取。图已在缓存时无需排队。 */
export function prepareItemArt(word: string, rarity: GardenItem['rarity']) {
  if (!word.trim() || cachedArt(word, rarity)) return;
  void artQueue.add(looseKey(word), async () => {
    if (!cachedArt(word, rarity)) await prefetchArt(word, rarity);
    const art = cachedArt(word, rarity);
    return art ? { ok: true, art } : { ok: false, error: '暂时没有收到插画' };
  }, 2);
}

/** 优先使用同档现图，再用已有的同词图。只填空位，不覆盖已有画面或改动数量。 */
export function fillKnown<T extends ItemsStore | StorageStore>(store: T, known: Map<string, string>): T {
  let changed = false;
  const items = store.items.map(item => {
    if (item.art) return item;
    const art = known.get(artKey(item.word, item.rarity)) ?? cachedArt(item.word, item.rarity) ?? known.get(keyOf(item));
    if (!art) return item;
    changed = true;
    return { ...item, art };
  });
  return changed ? { ...store, items } : store;
}

function refreshArt() {
  // 完成时重新读两边，物品可能已经卖掉，或从背包搬到储物房。
  const bag = loadItems(), storage = loadStorage();
  const known = new Map<string, string>();
  for (const item of [...bag.items, ...storage.items]) {
    if (!item.art) continue;
    known.set(artKey(item.word, item.rarity), item.art);
    known.set(keyOf(item), item.art);
  }
  const nextBag = fillKnown(bag, known), nextStorage = fillKnown(storage, known);
  if (bag !== nextBag) saveItems(nextBag);
  if (storage !== nextStorage) saveStorage(nextStorage);
  return { bag: nextBag, storage: nextStorage };
}

export function useItemArtwork(
  items: ItemsStore, storage: StorageStore, hovered: string | null,
  setItems: (s: ItemsStore) => void, setStorage: (s: StorageStore) => void,
) {
  const [failures, setFailures] = useState<Record<string, string>>({});
  const active = useRef(new Set<string>());
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function request(item: GardenItem, priority: number) {
    const key = keyOf(item);
    if (active.current.has(key)) {
      artQueue.promote(key, priority);
      return;
    }
    active.current.add(key);
    void artQueue.add(key, async () => {
      const remaining = loadItems().items.find(t => !t.art && keyOf(t) === key);
      if (!remaining) return { ok: true };
      return ensureItemArt(remaining);
    }, priority).then(result => {
      active.current.delete(key);
      if (result.ok) {
        const current = refreshArt();
        if (mounted.current) {
          setItems(current.bag);
          setStorage(current.storage);
        }
      } else if (mounted.current) {
        setFailures(prev => ({ ...prev, [key]: result.error || '暂时没有收到插画' }));
      }
    });
  }

  useEffect(() => {
    if (items.items.every(item => item.art)) return;
    // 批量复用背包、储物房或上次会话中的图。缓存命中不受网络队列限制。
    const owned = [...items.items, ...storage.items];
    const hits = new Set(owned.filter(i => i.art).map(keyOf));
    const missing = items.items.filter(i => !i.art);
    if (missing.some(i => hits.has(keyOf(i)) || cachedArt(i.word, i.rarity))) {
      const current = refreshArt();
      if (current.bag.items.some(t => t.art && missing.some(i => i.id === t.id))) {
        setItems(current.bag);
        setStorage(current.storage);
        return;
      }
    }
    // 新收获在前。失败留给明确的「重画」，不因 React 重渲染而反复重试。
    for (const item of missing.reverse()) {
      if (!failures[keyOf(item)]) request(item, 0);
    }
  }, [items, storage, failures]);

  useEffect(() => {
    const item = items.items.find(t => t.id === hovered);
    if (item && !item.art) artQueue.promote(keyOf(item), 4);
  }, [hovered, items]);

  function redrawArt(item: GardenItem) {
    setFailures(prev => {
      const next = { ...prev };
      delete next[keyOf(item)];
      return next;
    });
    request(item, 5);
  }
  return { redrawArt, artFailure: (item: GardenItem) => failures[keyOf(item)] };
}
