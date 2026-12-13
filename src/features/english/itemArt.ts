/**
 * 道具图：**提前在用户学习的那段时间里画好**，收货时直接取缓存，不让用户等。
 *
 * 三个触发点（都不进背包，只写缓存）：
 *   1. 种下种子那一刻 —— 卡片的词与稀有度都已确定，画出来的图 100% 是将来要收的那件；
 *   2. 钓鱼咬钩提竿那一刻 —— 题目里的词已确定，先按「良品」画一版垫底；
 *   3. 收货时兜底 —— 缓存没命中（比如钓鱼换了档）才现画。
 *
 * 缓存 key：`<稀有度>:<词>`（精确档）+ `?:<词>`（不分档的垫底版）。
 * 图本身是 320px 透明 webp（20–40KB），存在 localStorage，按时间裁剪到 60 条。
 */
import { generateImage } from '../../lib/ai';
import { readStore, writeStore } from '../../lib/storage';
import { loadItems, saveItems, QUALITY_BY_RARITY, type GardenItem, type ItemQuality } from './garden';
import type { Rarity } from '../../types';

const CACHE_KEY = 'cleo.itemart.v1';
const CACHE_MAX = 60;

type CacheEntry = { art: string; at: number };
type ArtCache = Record<string, CacheEntry>;

const mem: { loaded: boolean; data: ArtCache } = { loaded: false, data: {} };

/** 品质 → 画面完成度。不是换题材，是同一件东西「画得精不精」 */
const QUALITY_FINISH: Record<ItemQuality, string> = {
  common:
    'poorly finished: thin pale washes, the colour almost washed out, as if the artist stopped early',
  fine: 'properly finished: normal washes and clean edges',
  rare: 'carefully finished: deeper washes, a thin antique gold line tracing the silhouette',
  precious:
    'a showpiece: richest washes, gilded silhouette, a few gold flakes, the faintest vermilion glow',
};

/**
 * 只写英文——中文写进 prompt 会被模型当成「图上要写的字」画出来。
 * 形状由 word 决定：词是什么，就画那个东西。
 */
export function artPrompt(word: string, quality: ItemQuality): string {
  return [
    `A single small object that the English word "${word}" means —`,
    `the thing a learner pictures when they hear "${word}".`,
    'ART STYLE: Japanese washi paper watercolour. Soft translucent washes, warm brown ink',
    'contour lines instead of black, muted earthy palette (cream, terracotta, sage, dusty blue,',
    'faded gold), visible paper grain, gentle pigment bloom, flat matte colour, no glossy',
    'highlight, no cel shading, no hard black lineart, no 3D render, no text, no letters,',
    'no watermark, no logo.',
    `CONDITION: ${QUALITY_FINISH[quality]}.`,
    'Plain pure white background, no shadow, no ground, no scenery, no frame, no border.',
    'Exactly one object, centred, fully inside the frame with even margins.',
  ].join(' ');
}

export function artKey(word: string, rarity: Rarity): string {
  return `${rarity}:${word.trim().toLowerCase()}`;
}

/** 不分档的垫底版：钓鱼提竿时还不知道最终稀有度，先按良品画一版 */
export function looseKey(word: string): string {
  return `?:${word.trim().toLowerCase()}`;
}

function loadCache(): ArtCache {
  if (mem.loaded) return mem.data;
  const raw = readStore<ArtCache>(CACHE_KEY, {});
  mem.data = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  mem.loaded = true;
  return mem.data;
}

function saveCache(): void {
  const cache = loadCache();
  const keys = Object.keys(cache);
  if (keys.length > CACHE_MAX) {
    keys
      .sort((a, b) => (cache[a]?.at ?? 0) - (cache[b]?.at ?? 0))
      .slice(0, keys.length - CACHE_MAX)
      .forEach((k) => delete cache[k]);
  }
  writeStore(CACHE_KEY, cache);
}

/** 取已画好的图：精确档优先，其次不分档的垫底版 */
export function cachedArt(word: string, rarity: Rarity): string | null {
  const cache = loadCache();
  return cache[artKey(word, rarity)]?.art ?? cache[looseKey(word)]?.art ?? null;
}

function storeArt(key: string, art: string): void {
  const cache = loadCache();
  cache[key] = { art, at: Date.now() };
  saveCache();
}

/** data URL → 载入成 Image（给 canvas 用） */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败'));
    img.src = src;
  });
}

/**
 * 把 AI 出的白底大图压成 320px 的透明小图标。
 * 去底用的是「离白多远」——水彩的淡色边缘会保留一点半透明，正好当柔边。
 */
export async function toIconDataUrl(src: string, size = 320): Promise<string> {
  const img = await loadImage(src);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('拿不到 canvas 2d 上下文');

  const k = Math.min(size / img.width, size / img.height);
  const w = img.width * k;
  const h = img.height * k;
  ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);

  const data = ctx.getImageData(0, 0, size, size);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const off = 255 - Math.min(px[i], px[i + 1], px[i + 2]); // 离白多远
    const a = off < 8 ? 0 : off < 24 ? Math.round(((off - 8) / 16) * 255) : 255;
    if (a < px[i + 3]) px[i + 3] = a;
  }
  ctx.putImageData(data, 0, 0);
  return canvas.toDataURL('image/webp', 0.86);
}

/** 同一张图正在画就别重复请求（会重复计费） */
const inflight = new Set<string>();

/**
 * 提前画：种下种子 / 钓鱼提竿时调用。失败静默——收货时还会再兜一次。
 */
export async function prefetchArt(word: string, rarity: Rarity): Promise<void> {
  const w = word.trim();
  if (!w) return;
  const exact = artKey(w, rarity);
  const cache = loadCache();
  if (cache[exact]?.art) return;
  if (inflight.has(exact)) return;

  inflight.add(exact);
  try {
    const res = await generateImage(artPrompt(w, QUALITY_BY_RARITY[rarity] ?? 'fine'), {
      size: '1024x1024',
    });
    if (!res.dataUrl) {
      console.warn('[itemArt] 预热没拿到图', w, res.error);
      return;
    }
    const art = await toIconDataUrl(res.dataUrl);
    storeArt(exact, art);
    /* 稀有度未知时（钓鱼）也留一份垫底，收货时立刻有图可显示 */
    if (!cache[looseKey(w)]?.art) storeArt(looseKey(w), art);
  } catch (err) {
    /* 预生成失败不算错：收货那一刻 ensureItemArt 还会再来一次；但要能在控制台看见原因 */
    console.warn('[itemArt] 预热失败', w, err);
  } finally {
    inflight.delete(exact);
  }
}

export type ItemArtResult = { ok: boolean; art?: string; error?: string; skipped?: boolean; cached?: boolean };

/**
 * 收货时给这件道具补图：先取缓存（提前画好的），没有才现画。
 */
export async function ensureItemArt(item: GardenItem): Promise<ItemArtResult> {
  if (item.art) return { ok: true, art: item.art, cached: true };

  const hit = cachedArt(item.word, item.rarity);
  if (hit) {
    const store = loadItems();
    saveItems({
      ...store,
      items: store.items.map((it) => (it.id === item.id ? { ...it, art: hit } : it)),
    });
    return { ok: true, art: hit, cached: true };
  }

  if (inflight.has(artKey(item.word, item.rarity))) {
    return { ok: false, skipped: true, error: '正在画' };
  }

  const key = artKey(item.word, item.rarity);
  inflight.add(key);
  try {
    const res = await generateImage(artPrompt(item.word, item.quality), { size: '1024x1024' });
    if (!res.dataUrl) return { ok: false, error: res.error ?? '没有拿到图' };

    const art = await toIconDataUrl(res.dataUrl);
    storeArt(key, art);
    if (!loadCache()[looseKey(item.word)]?.art) storeArt(looseKey(item.word), art);

    const store = loadItems();
    saveItems({
      ...store,
      items: store.items.map((it) => (it.id === item.id ? { ...it, art } : it)),
    });
    return { ok: true, art };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    inflight.delete(key);
  }
}
