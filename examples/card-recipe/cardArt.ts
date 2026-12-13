/**
 * 卡面插画层（cardArt）。
 *
 * 职责边界（与 docs/设计/卡牌工艺配方.md 对齐）：
 * - 本文件**只负责拿到一张插画**，一点都不碰卡面工艺；
 * - 工艺是 CSS，只认 `data-rarity` 一个属性，不知道图从哪来，也不该知道；
 * - 换任意生图 API 只需要改 `generateOnce()` 一个函数。
 *
 * 资产策略（docs/决策记录.md D22）：
 * 1. 同一个词复用同一张图，不重复花钱；
 * 2. 索引按 promptHash 去重：不同词但画面描述一样，也复用；
 * 3. 用户完全掌握该词后删掉图（保留文字、复习历史、卡册条目、缩略图）；
 * 4. 遗忘后重新生成。
 *
 * 与 ai.ts 的三处刻意不同：
 * - 超时 120s（生图比文本慢一个量级，ai.ts 的 8s 会必然超时）；
 * - **不做 mock 降级**：假图比没图更糟，失败就返回 null 让调用方画占位；
 * - 不重试 HTTP 4xx（参数/鉴权错了重试只是白花钱），只重试一次 5xx/网络错误。
 */

export type ArtConfig = {
  /** OpenAI 兼容的生图接口根地址，例如 https://tokendance.space/gateway/v1 */
  baseUrl: string;
  apiKey: string;
  /** 例如 seedream-5.0-lite */
  model: string;
  /** 面积必须 ≥ 3,686,400 像素（1600x2400 刚好过） */
  size: string;
};

export type ArtAsset = {
  cardId: string;
  promptHash: string;
  prompt: string;
  /** 取图地址：blob: / data: / Tauri asset 协议 / 绝对路径，由 store 决定 */
  src: string;
  /** 真实字节数（不是字符数） */
  bytes: number;
  ext: 'jpg' | 'png' | 'webp';
  createdAt: number;
  lastUsedAt: number;
};

export type ArtResult =
  | { ok: true; asset: ArtAsset; reused: boolean; ms: number }
  | { ok: false; error: string; ms: number };

export type ArtStore = {
  /** 存一张图进去，返回可用的 src */
  save(key: string, bytes: Uint8Array, ext: string): Promise<string>;
  /** 这个 src 现在还能读吗（跨会话后 blob URL 会失效） */
  has(src: string): Promise<boolean>;
  remove(src: string): Promise<void>;
};

const CFG_KEY = 'cleo.art.config';
const INDEX_KEY = 'cleo.art.index';

export const TIMEOUT_MS = 120_000;
export const MAX_RETRY = 1;
/** 生图接口要求的最小面积，低于它服务端直接 400 */
export const MIN_AREA = 3_686_400;

// ---------------------------------------------------------------- 画风配方

/**
 * 画风模板：与《卡牌工艺配方》§三 逐字一致。
 * 任何人换掉 subject 就能出同一批画；改动这里等于改整批卡的画风，必须同步改配方文档。
 */
export const STYLE_TEMPLATE = [
  'Japanese ink-and-wash picture-book illustration of {SUBJECT}',
  'clean dark indigo ink outlines with rich layered watercolour washes',
  'medium-saturation colours: deep indigo blue, warm ochre yellow, terracotta and muted vermilion',
  'visible tonal depth and soft shading inside the shapes, several overlapping colour layers',
  'warm off-white washi paper background',
  'the subject occupies about 60 percent of the frame, balanced empty space around it',
  'flat simple shapes but clearly coloured, not a line drawing',
  'no harsh cast shadows, no texture noise, no gradients',
  'centred composition, vertical portrait framing',
  'no text, no letters, no people, no frame, no border',
].join(', ');

/** 主体必须由调用方给英文视觉描述；把中文词直接塞进去会被画成图上的标题字 */
export function buildArtPrompt(subject: string): string {
  return STYLE_TEMPLATE.replace('{SUBJECT}', subject.trim());
}

/**
 * FNV-1a 64 位哈希，取 16 进制串。
 * 用途只是「同一 prompt 共用一张图」，不需要密码学强度，所以不用 crypto.subtle（它是异步的）。
 */
export function hashPrompt(text: string): string {
  let h1 = 0xcbf29ce4;
  let h2 = 0x84222325;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 16);
}

// ---------------------------------------------------------------- 配置

function readLocal(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    /* 隐私模式 / 配额满，静默降级成「本次会话有效」 */
  }
}

/** 环境变量给默认值，设置页写入的优先 */
export function loadArtConfig(): ArtConfig {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  const fromEnv: ArtConfig = {
    baseUrl: env.VITE_ART_BASE_URL ?? 'https://tokendance.space/gateway/v1',
    apiKey: env.VITE_ART_KEY ?? '',
    model: env.VITE_ART_MODEL ?? 'seedream-5.0-lite',
    size: env.VITE_ART_SIZE ?? '1600x2400',
  };
  const raw = readLocal(CFG_KEY);
  if (!raw) return fromEnv;
  try {
    const saved = JSON.parse(raw) as Partial<ArtConfig>;
    return {
      baseUrl: saved.baseUrl || fromEnv.baseUrl,
      apiKey: saved.apiKey || fromEnv.apiKey,
      model: saved.model || fromEnv.model,
      size: saved.size || fromEnv.size,
    };
  } catch {
    return fromEnv;
  }
}

export function saveArtConfig(cfg: Partial<ArtConfig>): ArtConfig {
  const next = { ...loadArtConfig(), ...cfg };
  writeLocal(CFG_KEY, JSON.stringify(next));
  return next;
}

export function isArtConfigured(cfg: ArtConfig): boolean {
  return Boolean(cfg.baseUrl && cfg.apiKey && cfg.model);
}

/** 「1600x2400」→ 1600*2400，用来提前拦住一定被服务端拒掉的尺寸 */
export function areaOf(size: string): number {
  const m = size.match(/^(\d+)\s*[x×]\s*(\d+)$/i);
  return m ? Number(m[1]) * Number(m[2]) : 0;
}

// ---------------------------------------------------------------- 格式嗅探

/**
 * 按魔数判断真实图片格式。
 *
 * 踩过的坑：seedream 在 `response_format: 'b64_json'` 请求下返回的其实是 **JPEG**。
 * 存成 .png 会让浏览器和读图工具都按「扩展名与字节不符」拒读，所以扩展名只能由字节决定。
 */
export function detectExt(bytes: Uint8Array): 'jpg' | 'png' | 'webp' {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'png';
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45
  ) {
    return 'webp';
  }
  return 'jpg';
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------- 资产索引

type IndexMap = Record<string, ArtAsset>;

/** 索引只存元数据（含 promptHash / 路径 / 字节数），不存图本身 */
export function loadArtIndex(): IndexMap {
  const raw = readLocal(INDEX_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as IndexMap;
  } catch {
    return {};
  }
}

function saveArtIndex(index: IndexMap): void {
  writeLocal(INDEX_KEY, JSON.stringify(index));
}

/** 按 promptHash 找一张已经生成过的资产（不同卡、不同词，画面描述一样就复用） */
function findByHash(index: IndexMap, hash: string): ArtAsset | null {
  for (const asset of Object.values(index)) {
    if (asset.promptHash === hash) return asset;
  }
  return null;
}

export function artStats(): { count: number; bytes: number } {
  const list = Object.values(loadArtIndex());
  return {
    count: list.length,
    bytes: list.reduce((sum, a) => sum + (a.bytes || 0), 0),
  };
}

// ---------------------------------------------------------------- 存储适配器

/**
 * 会话内存储：blob URL，刷新即失效。
 *
 * 现在项目只能跑浏览器端（Tauri 桌面壳还没链接），所以默认是它。
 * 接 Tauri 时实现一个基于 tauri-plugin-fs 的 ArtStore（save → 写
 * `$APPDATA/cards/<hash>.jpg` 并返回 convertFileSrc 的地址），互换即可，
 * 上层 resolveArt / dropCardArt 完全不用改。
 */
export function memoryStore(): ArtStore {
  const map = new Map<string, string>();
  return {
    async save(key, bytes, ext) {
      const blob = new Blob([bytes as unknown as BlobPart], {
        type: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg',
      });
      const url = URL.createObjectURL(blob);
      const old = map.get(key);
      if (old) URL.revokeObjectURL(old);
      map.set(key, url);
      return url;
    },
    async has(src) {
      return [...map.values()].includes(src);
    },
    async remove(src) {
      for (const [key, url] of map) {
        if (url === src) {
          URL.revokeObjectURL(url);
          map.delete(key);
        }
      }
    },
  };
}

let store: ArtStore = memoryStore();

/** 桌面壳可用后，在应用启动处换成落盘的实现 */
export function setArtStore(next: ArtStore): void {
  store = next;
}

// ---------------------------------------------------------------- 调 API

async function generateOnce(cfg: ArtConfig, prompt: string, signal: AbortSignal): Promise<Uint8Array> {
  const url = cfg.baseUrl.replace(/\/+$/, '') + '/images/generations';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      prompt,
      n: 1,
      size: cfg.size,
      response_format: 'b64_json',
      watermark: false,
    }),
    signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw Object.assign(new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`), {
      status: res.status,
    });
  }

  const data = (await res.json()) as { data?: { b64_json?: string; url?: string }[] };
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) {
    // 有的网关只回 url 不回 b64，这里退一步去下载
    const remote = data.data?.[0]?.url;
    if (!remote) throw new Error('响应里既没有 b64_json 也没有 url');
    const img = await fetch(remote, { signal });
    if (!img.ok) throw new Error(`下载远程图失败 HTTP ${img.status}`);
    return new Uint8Array(await img.arrayBuffer());
  }
  return base64ToBytes(b64);
}

/**
 * 拿一张卡要用的插画：先查索引能复用就复用，否则生成一张。
 *
 * @param cardId 卡的唯一 id（卡牌数据里的 id，用于「同卡复用 + 掌握后删资产」）
 * @param subject 英文画面描述（`a brass pocket watch lying on an open notebook`），
 *                不是中文词；中文词要经过 LLM 或人工映射成具象英文再传进来
 */
export async function resolveArt(
  cardId: string,
  subject: string,
  options: { force?: boolean } = {},
): Promise<ArtResult> {
  const started = Date.now();
  const prompt = buildArtPrompt(subject);
  const hash = hashPrompt(prompt);
  const index = loadArtIndex();

  // 1. 复用：同卡 + 同 prompt，或别的卡用过同一条 prompt
  if (!options.force) {
    const own = index[cardId];
    const candidate =
      own && own.promptHash === hash && (await store.has(own.src)) ? own : findByHash(index, hash);
    if (candidate && (await store.has(candidate.src))) {
      candidate.lastUsedAt = started;
      index[candidate.cardId] = candidate;
      if (candidate.cardId !== cardId) index[cardId] = { ...candidate, cardId };
      saveArtIndex(index);
      return { ok: true, asset: index[cardId], reused: true, ms: Date.now() - started };
    }
  }

  // 2. 生成
  const cfg = loadArtConfig();
  if (!isArtConfigured(cfg)) {
    return { ok: false, error: '未配置生图接口（baseUrl / apiKey / model）', ms: Date.now() - started };
  }
  if (areaOf(cfg.size) < MIN_AREA) {
    return {
      ok: false,
      error: `尺寸 ${cfg.size} 面积不足 ${MIN_AREA}，服务端会直接拒绝`,
      ms: Date.now() - started,
    };
  }

  let lastError = '';
  for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const bytes = await generateOnce(cfg, prompt, controller.signal);
      const ext = detectExt(bytes);
      const src = await store.save(hash, bytes, ext);
      const asset: ArtAsset = {
        cardId,
        promptHash: hash,
        prompt,
        src,
        bytes: bytes.byteLength,
        ext,
        createdAt: started,
        lastUsedAt: started,
      };
      index[cardId] = asset;
      saveArtIndex(index);
      return { ok: true, asset, reused: false, ms: Date.now() - started };
    } catch (err) {
      const e = err as Error & { status?: number };
      lastError = e.name === 'AbortError' ? `超时 ${TIMEOUT_MS}ms` : e.message;
      // 4xx 是参数或鉴权问题，重试只是重复花钱
      if (e.status && e.status >= 400 && e.status < 500) break;
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: lastError, ms: Date.now() - started };
}

/** 用户完全掌握该词后调用：删掉图，保留索引以外的文字与复习记录由卡牌数据负责 */
export async function dropCardArt(cardId: string): Promise<boolean> {
  const index = loadArtIndex();
  const asset = index[cardId];
  if (!asset) return false;
  await store.remove(asset.src);
  delete index[cardId];
  // 别的卡还引用同一张图时，不要连带删掉它们的索引项
  for (const [id, other] of Object.entries(index)) {
    if (other.promptHash === asset.promptHash) index[id] = other;
  }
  saveArtIndex(index);
  return true;
}

/** 遗忘后重新生成：强制跳过复用 */
export function regenerateArt(cardId: string, subject: string): Promise<ArtResult> {
  return resolveArt(cardId, subject, { force: true });
}
