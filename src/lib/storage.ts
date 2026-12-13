/**
 * 版本化本地存储（D2）。
 *
 * 目标不是「能存能读」，而是「**格式变了以后，老数据还能读**」。
 * 项目已经改过两次语义：D27 改了设置字段、D32 改了 stage/waterCount 的含义。
 * 没有迁移层的话，用户存下来的旧存档会在升级后变成看不懂的数据。
 *
 * 存储格式（内层信封）：
 *   { "__v": 1, "data": <真正的值> }
 *
 * 兼容裸数据：早期版本直接存 `JSON.stringify(value)`，没有信封。
 * 读到没有 `__v` 的值时按 v0 处理，跑一遍迁移链，然后立刻回写成新格式。
 */

/** 五个固定的数据 key（外加 AI 日志，仅用于导出/清空） */
export const STORE_KEYS = {
  tasks: 'cleo.tasks.v1',
  cards: 'cleo.cards.v1',
  english: 'cleo.english.v1',
  homestead: 'cleo.homestead.v1',
  settings: 'cleo.settings.v1',
} as const;

/** 只导出、不参与迁移的 key */
const EXTRA_KEYS = ['cleo.ai.log.v1'] as const;

/** 当前 schema 版本。改数据结构时 +1，并在 MIGRATIONS 里补一条。 */
export const SCHEMA_VERSION = 1;

/** 每个 key 当前应为的版本。不同 key 可以独立演进。 */
const CURRENT_VERSION: Record<string, number> = {
  'cleo.tasks.v1': 1,
  'cleo.cards.v1': 1,
  'cleo.english.v1': 1,
  'cleo.homestead.v1': 1,
  'cleo.settings.v1': 1,
};

/**
 * 迁移函数表：`MIGRATIONS[key][n]` 表示「把 v(n-1) 的数据改成 v(n)」。
 *
 * 约定：
 * - 只加不改历史。已经有了的迁移不要动，否则老用户的数据会二次错乱。
 * - 迁移函数必须**容错**：拿到脏数据时返回 fallback 语义的值，不要 throw。
 * - 现在全是空表（没有版本 2），留好位置即可。
 */
const MIGRATIONS: Record<string, Record<number, (old: unknown) => unknown>> = {
  'cleo.tasks.v1': {},
  'cleo.cards.v1': {},
  'cleo.english.v1': {},
  'cleo.homestead.v1': {},
  'cleo.settings.v1': {},
};

/** 老 key → 新 key 的一次性搬迁表（历史遗留：任务表曾经不带 .v1） */
const LEGACY_KEYS: Record<string, string> = {
  'cleo.tasks': 'cleo.tasks.v1',
};

type Envelope = { __v: number; data: unknown };

function isEnvelope(v: unknown): v is Envelope {
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof (v as Envelope).__v === 'number' &&
    'data' in (v as object)
  );
}

function backupCorrupt(key: string, raw: string) {
  try {
    localStorage.setItem(`cleo.${nameOf(key)}.corrupt.${Date.now()}`, raw);
  } catch {
    // 备份失败也不能影响主流程
  }
}

function nameOf(key: string) {
  return key.replace(/^cleo\./, '').replace(/\.v\d+$/, '');
}

/**
 * 把任意历史形态的值升级到当前版本。
 * 返回 `{ ok: false }` 表示「版本比代码还新」，调用方应放弃读数、保留磁盘原值。
 */
function migrate(key: string, parsed: unknown): { ok: boolean; value?: unknown; migrated?: boolean } {
  const target = CURRENT_VERSION[key] ?? SCHEMA_VERSION;

  // 裸数据 = v0
  const from = isEnvelope(parsed) ? parsed.__v : 0;
  const value = isEnvelope(parsed) ? parsed.data : parsed;

  if (from > target) {
    // 用户先用了更新的版本又退回旧版本。不覆盖、不迁移，直接让调用方用默认值。
    console.warn(`[store] ${key} 的版本 v${from} 比当前 v${target} 新，暂不读取（原始数据保留）`);
    return { ok: false };
  }

  if (from === target && isEnvelope(parsed)) return { ok: true, value };

  let cur = value;
  const table = MIGRATIONS[key] ?? {};
  try {
    for (let v = from + 1; v <= target; v++) {
      const fn = table[v];
      if (fn) cur = fn(cur);
    }
  } catch (err) {
    console.error(`[store] ${key} 迁移失败，改用默认值`, err);
    return { ok: false };
  }
  return { ok: true, value: cur, migrated: true };
}

/** 读一个 key；任何异常都返回 fallback，绝不让调用方拿到 undefined。 */
export function readStore<T>(key: string, fallback: T): T {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);

    // 历史 key 搬迁（只搬一次）
    if (raw === null) {
      const legacy = LEGACY_KEYS[key];
      if (legacy) {
        const old = localStorage.getItem(legacy);
        if (old !== null) {
          localStorage.setItem(key, old);
          localStorage.removeItem(legacy);
          raw = old;
        }
      }
    }
  } catch {
    return fallback;
  }

  if (raw === null) return fallback;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.warn(`[store] ${key} 解析失败，已备份原值并回退默认值`);
    backupCorrupt(key, raw);
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    return fallback;
  }

  const result = migrate(key, parsed);
  if (!result.ok) return fallback;

  // 迁移过就立刻回写，避免每次启动都重跑
  if (result.migrated) writeStore(key, result.value);
  return result.value as T;
}

/** 写一个 key。序列化失败时不写（宁可不存，也不存半截数据）。 */
export function writeStore<T>(key: string, value: T): void {
  let payload: string;
  try {
    payload = JSON.stringify({ __v: CURRENT_VERSION[key] ?? SCHEMA_VERSION, data: value });
  } catch (err) {
    console.error(`[store] ${key} 序列化失败，本次不写入`, err);
    return;
  }
  try {
    localStorage.setItem(key, payload);
  } catch (err) {
    // 配额满 / 隐私模式：静默降级，界面继续可用
    console.warn(`[store] ${key} 写入失败`, err);
  }
}

export function removeStore(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/**
 * 导出全部存档为一个 JSON 字符串。
 * 结构：{ version, exportedAt, data: { <key>: <裸值> } }
 * 注意：导出的是**裸值**（不带信封），这样别的工具看也直观。
 */
export function exportAll(): string {
  const data: Record<string, unknown> = {};
  for (const key of [...Object.values(STORE_KEYS), ...EXTRA_KEYS]) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      const parsed = JSON.parse(raw);
      data[key] = isEnvelope(parsed) ? parsed.data : parsed;
    } catch {
      // 单个 key 坏了不影响整体导出
    }
  }
  return JSON.stringify({ version: SCHEMA_VERSION, exportedAt: new Date().toISOString(), data }, null, 2);
}

/** 导出文件名：echo-cleo-backup-YYYYMMDD-HHmm.json */
export function exportFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `echo-cleo-backup-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.json`;
}

/**
 * 从导出的 JSON 恢复。
 * 白名单校验：只认 STORE_KEYS + EXTRA_KEYS，其余 key 一律忽略（不报错）。
 * 写入前把值包上当前版本信封，等于「旧备份导入后被升级到今天」。
 */
export function importAll(json: string): { ok: boolean; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: '不是合法的 JSON 文件' };
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return { ok: false, error: '文件内容不是对象' };
  }

  const root = parsed as { version?: unknown; data?: unknown };
  const data = (root.data ?? parsed) as Record<string, unknown>;
  if (typeof data !== 'object' || data === null) {
    return { ok: false, error: '文件里没有可导入的数据' };
  }

  const allow = new Set<string>([...Object.values(STORE_KEYS), ...EXTRA_KEYS]);
  let applied = 0;
  for (const [key, value] of Object.entries(data)) {
    if (!allow.has(key)) continue;
    writeStore(key, value);
    applied++;
  }

  if (applied === 0) return { ok: false, error: '文件里没有本应用认识的数据' };
  return { ok: true };
}

/** 清空全部存档（设置页「重置」用）。会先导出一次备份由调用方负责。 */
export function clearAll(): void {
  for (const key of [...Object.values(STORE_KEYS), ...EXTRA_KEYS]) removeStore(key);
}
