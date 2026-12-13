/**
 * AI 调用层。
 *
 * 设计约束（来自 docs/决策记录.md 与 07-剩余任务总表 T02/T03）：
 * - 只走 OpenAI 兼容协议，不绑死某一家厂商；
 * - 8 秒超时、最多 3 次重试；
 * - 任何失败都不许把界面搞崩，一律降级到 mock；
 * - 每次调用都留一条日志，供项目文档「AI 使用记录」章节举证。
 *
 * 密钥不进仓库：开发期读 Vite env，正式演示前由设置页写入 localStorage。
 */

export type AiStatus = 'online' | 'degraded' | 'offline';

export type AiPurpose = 'card' | 'quiz' | 'npc' | 'plan';

export type AiCallLog = {
  id: string;
  at: number;
  purpose: AiPurpose;
  model: string;
  /** 实际发出的 user prompt 原文，文档要引用 */
  prompt: string;
  ms: number;
  ok: boolean;
  degraded: boolean;
  error?: string;
};

export type AiConfig = {
  baseUrl: string;
  apiKey: string;
  /** 文字模型：折愿望、问问题、拆任务都走它 */
  model: string;
  /** 生图模型：只用于开卡面。留空则用 DEFAULT_IMAGE_MODEL */
  imageModel?: string;
  /** 生图若走别家，可单独填地址/密钥；留空沿用上面的 baseUrl / apiKey */
  imageBaseUrl?: string;
  imageApiKey?: string;
};

/** 生图默认值：TokenDance 网关上可用的一把 */
/**
 * 生图默认模型。
 * 2026-11-28 复测：seedream-5.0-lite 端点已关（InvalidEndpoint.ClosedEndpoint）、
 * seedream-5.5 仍不支持 openai:image-generations 协议（400 no_endpoints_available），
 * seedream-5.0-flash 是当前唯一实测能出图的默认值。
 */
export const DEFAULT_IMAGE_MODEL = 'seedream-5.0-flash';

const CFG_KEY = 'cleo.ai.config';
const LOG_KEY = 'cleo.ai.log';
const LOG_LIMIT = 200;

/**
 * 对话超时。推理型模型（kimi-k3 等）想清楚再答，8 秒必然被砍，
 * 表现为浏览器抛 "signal is aborted without reason"，看着像「连不上」。
 */
export const TIMEOUT_MS = 45_000;
/** 「测试连接」用的短超时：只想知道通不通，不想让人等太久 */
export const PROBE_TIMEOUT_MS = 15_000;
export const MAX_RETRY = 1; // 首次 + 1 次重试 = 最多 2 次（单次已 45s，不宜再叠）

/**
 * 读环境变量里的默认配置。
 *
 * ⚠️ 安全铁律（2026-11-28 实测踩坑，别再犯）：
 * Vite 打包时会把 `import.meta.env.VITE_XXX` **直接替换成字符串字面量**。
 * 这里曾经写了 `const env = import.meta.env` 再取 `env.VITE_AI_KEY`，
 * 结果整把 key 原样进了 dist/assets/index-*.js —— 安装包里用 strings 就能捞出来。
 *
 * 所以：
 * ① 密钥永远不从 VITE_ 变量读，只认用户在问名页/设置页填的（存 localStorage）；
 * ② 每个字段都写全 `import.meta.env.XXX`，不要整体引用 `import.meta.env`
 *    （整体引用会把环境里所有 VITE_* 一起打进包）。
 */
export function envConfig(): AiConfig {
  return {
    baseUrl: import.meta.env.VITE_AI_BASE_URL ?? '',
    apiKey: '',
    model: import.meta.env.VITE_AI_MODEL ?? '',
    imageModel: import.meta.env.VITE_AI_IMAGE_MODEL ?? '',
  };
}

/** 用户在设置页填的配置优先于环境变量 */
export function loadConfig(): AiConfig {
  try {
    const raw = localStorage.getItem(CFG_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<AiConfig>;
      const base = envConfig();
      return {
        baseUrl: saved.baseUrl || base.baseUrl,
        apiKey: saved.apiKey || base.apiKey,
        model: saved.model || base.model,
        imageModel: saved.imageModel || base.imageModel || '',
        imageBaseUrl: saved.imageBaseUrl || '',
        imageApiKey: saved.imageApiKey || '',
      };
    }
  } catch {
    // 存档坏了就当没配
  }
  return envConfig();
}

export function saveConfig(cfg: Partial<AiConfig>) {
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
  } catch {
    // 忽略
  }
}

export function isConfigured(cfg = loadConfig()): boolean {
  return Boolean(cfg.baseUrl && cfg.apiKey && cfg.model);
}

/**
 * 生图用的配置：文字与图片分开。
 * 只需填「生图模型」就够（同地址同密钥）；换别家时再填 imageBaseUrl / imageApiKey。
 */
export function imageConfig(cfg = loadConfig()) {
  return {
    baseUrl: (cfg.imageBaseUrl || cfg.baseUrl || '').replace(/\/+$/, ''),
    apiKey: cfg.imageApiKey || cfg.apiKey || '',
    model: (cfg.imageModel || '').trim() || DEFAULT_IMAGE_MODEL,
  };
}

// ---------------------------------------------------------------- 日志

export function readLogs(): AiCallLog[] {
  try {
    const raw = localStorage.getItem(LOG_KEY);
    return raw ? (JSON.parse(raw) as AiCallLog[]) : [];
  } catch {
    return [];
  }
}

function appendLog(entry: AiCallLog) {
  try {
    const next = [entry, ...readLogs()].slice(0, LOG_LIMIT);
    localStorage.setItem(LOG_KEY, JSON.stringify(next));
  } catch {
    // 配额满就算了，日志不能影响主流程
  }
}

export function clearLogs() {
  try {
    localStorage.removeItem(LOG_KEY);
  } catch {
    // 忽略
  }
}

/** 导出成 Markdown，直接贴进 docs/AI使用记录/ */
export function exportLogsMarkdown(): string {
  const logs = readLogs();
  if (logs.length === 0) return '# AI 调用记录\n\n（还没有调用记录）\n';
  const lines = ['# AI 调用记录', '', `共 ${logs.length} 条，最新在前。`, ''];
  for (const log of logs) {
    lines.push(`## ${new Date(log.at).toLocaleString()} · ${log.purpose}`);
    lines.push('');
    lines.push(`- 模型：\`${log.model}\``);
    lines.push(`- 耗时：${log.ms} ms`);
    lines.push(`- 结果：${log.ok ? '成功' : '失败'}${log.degraded ? '（已降级）' : ''}`);
    if (log.error) lines.push(`- 错误：\`${log.error}\``);
    lines.push('');
    lines.push('**Prompt**');
    lines.push('');
    lines.push('```text');
    lines.push(log.prompt);
    lines.push('```');
    lines.push('');
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- 调用

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export class AiError extends Error {
  constructor(
    message: string,
    readonly kind: 'timeout' | 'http' | 'parse' | 'config',
  ) {
    super(message);
    this.name = 'AiError';
  }
}

async function callOnce(
  cfg: AiConfig,
  messages: ChatMessage[],
  signal: AbortSignal,
): Promise<string> {
  const url = cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    // 只发最小必需字段：不同厂商对 temperature / response_format / max_tokens
    // 的支持不一致（kimi-k3 会直接 400「Parameter 'temperature' is not supported」）。
    // JSON 由 prompt 约束，这里不再强制 response_format，换取跨模型兼容。
    body: JSON.stringify({
      model: cfg.model,
      messages,
      stream: false,
    }),
    signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new AiError(`HTTP ${res.status}: ${text.slice(0, 200)}`, 'http');
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new AiError('响应里没有 content', 'parse');
  return content;
}

/**
 * 宽松解析：模型经常把 JSON 包在 ```json 代码块里，或在前后加一句解释。
 * 先剥代码块，再退化成「截第一个 { 到最后一个 }」。
 */
function parseJsonLoose<T>(raw: string): T {
  const text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fence ? fence[1] : text];
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  for (const c of candidates) {
    try {
      return JSON.parse(c.trim()) as T;
    } catch {
      /* 换下一个候选 */
    }
  }
  throw new AiError(`响应不是 JSON：${text.slice(0, 120)}`, 'parse');
}

/**
 * 发一次带重试与超时的请求，返回解析后的 JSON。
 * 失败时不抛错（除非调用方要求），由上层决定是否降级。
 */
export async function chatJson<T>(
  messages: ChatMessage[],
  options: { purpose: AiPurpose; fallback: () => T },
): Promise<{ data: T; degraded: boolean; log: AiCallLog }> {
  const cfg = loadConfig();
  const started = Date.now();
  const prompt = messages
    .filter((m) => m.role === 'user')
    .map((m) => m.content)
    .join('\n\n');
  const id = `${started}-${Math.random().toString(36).slice(2, 8)}`;

  const fail = (error: string): { data: T; degraded: boolean; log: AiCallLog } => {
    const log: AiCallLog = {
      id,
      at: started,
      purpose: options.purpose,
      model: cfg.model || '(未配置)',
      prompt,
      ms: Date.now() - started,
      ok: false,
      degraded: true,
      error,
    };
    appendLog(log);
    return { data: options.fallback(), degraded: true, log };
  };

  if (!isConfigured(cfg)) return fail('未配置 baseUrl / apiKey / model');

  for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const raw = await callOnce(cfg, messages, controller.signal);
      const data = parseJsonLoose<T>(raw);
      const log: AiCallLog = {
        id,
        at: started,
        purpose: options.purpose,
        model: cfg.model,
        prompt,
        ms: Date.now() - started,
        ok: true,
        degraded: false,
      };
      appendLog(log);
      return { data, degraded: false, log };
    } catch (err) {
      const isTimeout =
        (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'TimeoutError')) ||
        (err instanceof Error && /abort/i.test(`${err.name} ${err.message}`));
      const message = isTimeout
        ? `超时 ${TIMEOUT_MS / 1000}s：模型迟迟没吐完（推理型较慢），或网络走不通；换更快的模型再试`
        : err instanceof Error
          ? err.message
          : String(err);
      // 最后一次也失败才降级
      if (attempt === MAX_RETRY) return fail(message);
    } finally {
      clearTimeout(timer);
    }
  }

  return fail('重试耗尽');
}

/**
 * 探活：真正发一次最小请求，返回当前状态。
 * 设置页的「测试连接」按钮与顶栏状态 chip 都用它。
 */
export async function probe(): Promise<{ status: AiStatus; detail: string }> {
  const cfg = loadConfig();
  if (!isConfigured(cfg)) return { status: 'offline', detail: '未配置' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    await callOnce(
      cfg,
      [
        { role: 'system', content: 'Reply with JSON only.' },
        { role: 'user', content: '{"ok":true}' },
      ],
      controller.signal,
    );
    return { status: 'online', detail: '连接正常' };
  } catch (err) {
    const isTimeout =
      (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'TimeoutError')) ||
      (err instanceof Error && /abort/i.test(`${err.name} ${err.message}`));
    const message = isTimeout
      ? `超时 ${PROBE_TIMEOUT_MS / 1000}s：服务器迟迟不回。模型可能太慢（换 deepseek-v4.1-flash 这类快的），或网络走不通`
      : err instanceof Error
        ? err.message
        : String(err);
    return { status: 'degraded', detail: message.slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------------ */
/* 愿望拆解：把用户自己也讲不清的大目标，拆成当天/本周能做的几步        */
/* ------------------------------------------------------------------ */

export type SplitGoalResult = {
  /** 拆出来的步骤；空数组 = 没拆成（未配置 / 请求失败 / 模型没按格式回） */
  steps: string[];
  degraded: boolean;
};

const SPLIT_PROMPT = `你是考试与学习任务的拆解助手。用户给的是一个他自己也讲不清的大目标。
请把它拆成「今天就能动手」的具体任务，条数按目标实际情况判断（1–6 条，不要凑数）。要求：
1. 必须写清具体做什么、带数量或时长，例如「背 40 个高频词」「做 1 篇仔细阅读，限时 8 分钟」；
2. 如果目标是考试（四六级、雅思、托福、考研、某门课），按该考试的真实题型拆
   （单词 / 听力 / 阅读 / 写作 / 翻译），不要只写「背单词」一项，也不要把时间全给单词；
3. 禁止出现「摸底」「定量」「排期」「定计划」「明确目标」这类元步骤，也不许写「努力」「认真」「多练」；
4. 每条不超过 24 个汉字，动词开头。
只输出 JSON，不要任何解释，格式：{"steps":["第一条","第二条","第三条"]}
用户的目标是：`;

/**
 * 拆解一个愿望。失败不抛错——调用方拿到空数组后走「让用户自己写」的兜底。
 */
export async function splitGoal(
  goal: string,
  answers?: string[],
): Promise<SplitGoalResult> {
  const extra =
    answers && answers.length
      ? `\n用户补充：\n${answers.map((a, i) => `${i + 1}. ${a}`).join('\n')}`
      : '';
  const { data, degraded } = await chatJson<{ steps?: unknown }>(
    [{ role: 'user', content: `${SPLIT_PROMPT}${goal}${extra}` }],
    { purpose: 'plan', fallback: () => ({}) },
  );
  const raw = Array.isArray(data.steps) ? data.steps : [];
  const steps = raw
    .map((s) => String(s).trim())
    .filter(Boolean)
    .slice(0, 6);
  return { steps, degraded: degraded || steps.length === 0 };
}

/* ------------------------------------------------------------------ */
/* 许愿：AI 先分析缺口 → 问必要的问题 → 生成 4 条具体任务              */
/* ------------------------------------------------------------------ */

export type WishQuestion = {
  q: string;
  /** 快捷选项，可以为空：空的时候只显示输入框，让用户自己写 */
  options: string[];
  /** 输入框里的提示语（例：12 月 14 日 / 每天 40 分钟） */
  placeholder?: string;
};

export type WishPlan = {
  /** 至少 1 个问题：产品要求先问再出任务，模型不问题目时由调用方补兜底问题 */
  questions: WishQuestion[];
  steps: string[];
  /**
   * 这一组任务的名字（手上几句任务在手账里只占一行，组名由 AI 起）。
   * 模型没给时调用方用愿望文字兜底。
   */
  group: string;
  /**
   * 这组任务怎么落地，由 AI 判断：
   * - daily：每天都要练的同一组（单词/听力/泛读），每天一遍，铺到截止那天；
   * - dated：有先后顺序的活（第几章、第几套卷、每周一篇），每条排到具体某天。
   */
  mode: 'daily' | 'dated';
  /** 这轮计划覆盖多少天（含今天），夹在 1–180 */
  spanDays: number;
  /** dated 模式：每条任务排在第几天（1 起，与 steps 一一对应）；daily 模式为空 */
  days: number[];
  degraded: boolean;
};

function normSteps(raw: unknown, max = 20): string[] {
  if (!Array.isArray(raw)) return [];
  // 条数由模型按目标实际情况判断，这里只做上限保护（用户说拆几天就给几天，最多 60 条）
  return raw
    .map((s) => String(s).trim())
    .filter(Boolean)
    .slice(0, Math.max(1, Math.min(60, max)));
}

function normQuestions(raw: unknown): WishQuestion[] {
  if (!Array.isArray(raw)) return [];
  const out: WishQuestion[] = [];
  for (const item of raw) {
    const rec = item as { q?: unknown; question?: unknown; options?: unknown; placeholder?: unknown };
    const q = String(rec.q ?? rec.question ?? '').trim();
    const options = Array.isArray(rec.options)
      ? rec.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 4)
      : [];
    // 没有选项也可以：这一题就是让用户自己写（日期 / 时长 / 章节这类没有固定答案的）
    if (!q) continue;
    const placeholder = String(rec.placeholder ?? '').trim().slice(0, 24) || undefined;
    out.push({ q, options, placeholder });
    if (out.length >= 3) break;
  }
  return out;
}

/** 组名：手账里这一组只显示这一个名字，要短、要像人取的名字 */
function normGroup(raw: unknown): string {
  const text = String(raw ?? '').trim().replace(/^["'「『《]+|["'」』》]+$/g, '');
  return text.slice(0, 12);
}

/** 把模型给的 mode / spanDays / days 洗成能用的一组值 */
function normPlan(raw: { mode?: unknown; spanDays?: unknown; days?: unknown }, stepCount: number): {
  mode: 'daily' | 'dated';
  spanDays: number;
  days: number[];
} {
  const mode = raw.mode === 'dated' ? 'dated' : 'daily';
  const span = Math.round(Number(raw.spanDays));
  const spanDays = Number.isFinite(span) && span > 0 ? Math.min(180, Math.max(1, span)) : 30;
  let days: number[] = [];
  if (mode === 'dated' && Array.isArray(raw.days)) {
    days = raw.days
      .map((d) => Math.round(Number(d)))
      .filter((d) => Number.isFinite(d) && d >= 1)
      .slice(0, stepCount);
  }
  if (mode === 'dated' && days.length === 0) {
    // 说好逐日却没给天号：退回每天一遍，别排出一堆同一天的任务
    return { mode: 'daily' as const, spanDays, days: [] };
  }
  return { mode, spanDays, days };
}

const WISH_ASK_PROMPT = `你是学习与目标规划的顾问。用户给了一个他自己讲不清的大目标。

第一步：判断要把它拆成几步「今天就能动手」的具体任务，你还缺哪些信息。
规则：
- **时间必须先问清**：用户没说「到哪天截止」或「要几天」时，第一个问题必须是时间（哪天考试/交活，或打算几天做完）；不许自己假定天数就把任务排了；
- 用户已经说了日期或天数时，不要再问时间，改问真正还缺的那一个信息；
- 这是你和用户的第一次对话，你必须先问，至少 1 个、最多 3 个；哪怕信息够了也要挑最影响拆法的那一个问；
- **问题要具体到能直接答**：问「四级具体哪天考」而不是「还有多久」；问「每天能挤出多少分钟」而不是「时间多不多」；问「词汇书到第几个 List / 真题做到哪一年」而不是「基础怎么样」；
- 每题可以给 0–4 个快捷选项（选项也必须是具体值，如「12 月 14 日」「每天 40 分钟」），用户还能自己打字；没有标准答案的题（日期、数量、章节）就只给 placeholder，不要给空泛选项；
- placeholder 写输入框里的示例（如「12 月 14 日」「第 3 个 List 起」）；
- 不要问「你想怎么安排」这种让用户做设计的问题。

第二步：同时给出一版任务草稿（用户答完后会按回答重算）。
条数按实际情况判断（1–20 条）；用户说了「拆成 N 天」就给足 N 条、一天一条；每条不超过 24 个汉字、动词开头、必须带数量或时长；
考试类按真实题型拆（单词 / 听力 / 阅读 / 写作 / 翻译），不许写「摸底」「定计划」「努力」这类空话。

第三步：判断这组任务怎么落地（mode）：
- "daily"：每天都要练的同一组（背单词、听力、泛读）→ 每天一遍；
- "dated"：有先后顺序、要按天推进的（第几章、第几套真题、每周一篇作文）→ 每个步骤给一个天号；
并按用户给的考试日期/周期给出 spanDays（从今天算，含今天，1–180）；
dated 时同时给 days 数组，与 steps 一一对应（第几天做这条，1 起）。

第四步：给这组任务取个名字（group）：4–10 个汉字，不要标点，不要重复第一条任务。

只输出 JSON，不要解释，格式：
{"group":"组名","mode":"daily","spanDays":30,"questions":[{"q":"问题","options":["具体选项1","具体选项2"],"placeholder":"示例答案"}],"steps":["任务1","任务2"],"days":[]}
（mode 为 dated 时 days 形如 [1,3,5]，与 steps 对齐）
用户的目标是：`;

/** AI 一个都没问时的兜底：产品上要求「先问再出任务」，不能直接甩任务 */
const WISH_FALLBACK_QUESTION: WishQuestion = {
  q: '你打算什么时候把这件事做出个样子？',
  options: ['今天先动手', '这两三天内', '这周内', '一个月内'],
};

const WISH_REFINE_PROMPT = `你是学习与目标规划的顾问。下面是一个目标，以及用户对追问的回答。
请据此给出「今天就能动手」的具体任务，条数按实际情况判断（1–20 条；用户说了「拆成 N 天」就给足 N 条，一天一条，不要凑数也不要漏步）。
要求：
- 每条不超过 24 个汉字，动词开头，必须带数量或时长；
- 回答里的时间/周期/基础要真正体现在任务的数量和节奏上；
- 考试类按真实题型拆（单词 / 听力 / 阅读 / 写作 / 翻译）；
- 禁止「摸底」「定量」「排期」「定计划」这类元步骤，也不许写「努力」「认真」。
再判断这组任务怎么落地（mode）：
- "daily"：每天都要练的同一组（背单词、听力、泛读）→ 每天一遍，铺到截止那天；
- "dated"：有先后顺序、按天推进的（第几章、第几套真题、每周一篇）→ 每个步骤给一个天号；
spanDays = 从今天算起覆盖多少天（含今天，1–180，按用户答的考试日期/周期算）；
dated 时给 days 数组，与 steps 一一对应（第几天做这条，1 起）。
另外给这一组任务取个名字（group）：4–10 个汉字，不带标点，不重复第一条任务。
只输出 JSON：{"group":"组名","mode":"daily","spanDays":30,"steps":["任务1","任务2"],"days":[]}
目标是：`;

/** AI 分析目标、给出问题与 4 条初稿 */
export async function askWish(
  goal: string,
  due?: { label: string; offset: number } | null,
  spanWanted?: number | null,
): Promise<WishPlan> {
  const dueHint = due
    ? `\n\n注意：用户提到了「${due.label}」有安排（距今 ${due.offset} 天）。spanDays 必须至少覆盖到那一天（至少 ${due.offset + 1} 天）；如果这件事适合按天推进，就用 dated，并让最后一条任务落在第 ${due.offset + 1} 天。`
    : '';
  const spanHint = spanWanted
    ? `\n\n用户明确要求「拆成 ${spanWanted} 天」。spanDays 必须等于 ${spanWanted}；用 dated 模式，让 ${spanWanted} 天里每天都有明确该做什么，steps 给足 ${spanWanted} 条（一天一条），days 数组要覆盖 1 到 ${spanWanted}，不要把几条都堆在第一天。`
    : '';
  const cap = spanWanted ? Math.min(60, Math.max(1, spanWanted)) : 20;
  const { data, degraded } = await chatJson<{
    questions?: unknown;
    steps?: unknown;
    group?: unknown;
    mode?: unknown;
    spanDays?: unknown;
    days?: unknown;
  }>([{ role: 'user', content: `${WISH_ASK_PROMPT}${goal}${dueHint}${spanHint}` }], {
    purpose: 'plan',
    fallback: () => ({}),
  });
  const steps = normSteps(data.steps, cap);
  const questions = normQuestions(data.questions);
  const plan = normPlan(data, steps.length);
  return {
    // 产品上要求「先问再出任务」：模型一个都没问时，补一个兜底问题，别直接把任务甩出来
    questions: questions.length > 0 ? questions : [WISH_FALLBACK_QUESTION],
    steps,
    group: normGroup(data.group),
    ...plan,
    degraded: degraded || steps.length === 0,
  };
}

/** 用户答完后，按回答重出一版任务，并给这一组起名 */
export async function refineWish(
  goal: string,
  answers: { q: string; a: string }[],
  due?: { label: string; offset: number } | null,
  spanWanted?: number | null,
): Promise<Pick<WishPlan, 'steps' | 'group' | 'mode' | 'spanDays' | 'days' | 'degraded'>> {
  const lines = answers.map((x, i) => `${i + 1}. ${x.q} → ${x.a}`).join('\n');
  const dueHint = due
    ? `\n注意：用户提到了「${due.label}」有安排（距今 ${due.offset} 天）。spanDays 必须至少覆盖到那一天（至少 ${due.offset + 1} 天），dated 时最后一条要落在第 ${due.offset + 1} 天。`
    : '';
  const spanHint = spanWanted
    ? `\n用户明确要求「拆成 ${spanWanted} 天」：spanDays 必须等于 ${spanWanted}，用 dated，steps 给足 ${spanWanted} 条（一天一条），days 覆盖 1 到 ${spanWanted}，每天都要有明确任务。`
    : '';
  const cap = spanWanted ? Math.min(60, Math.max(1, spanWanted)) : 20;
  const { data, degraded } = await chatJson<{
    steps?: unknown;
    group?: unknown;
    mode?: unknown;
    spanDays?: unknown;
    days?: unknown;
  }>([{ role: 'user', content: `${WISH_REFINE_PROMPT}${goal}${dueHint}${spanHint}\n用户回答：\n${lines}` }], {
    purpose: 'plan',
    fallback: () => ({}),
  });
  const steps = normSteps(data.steps, cap);
  const plan = normPlan(data, steps.length);
  return {
    steps,
    group: normGroup(data.group),
    ...plan,
    degraded: degraded || steps.length === 0,
  };
}

/* ------------------------------------------------------------------ */
/* 抽卡出词：按今天做的事，让模型直接想一个词、写好整张卡的数据        */
/* ------------------------------------------------------------------ */

export type GeneratedCard = {
  word: string;
  phonetic: string;
  pos: string;
  zh: string;
  enDef: string;
  example: string;
  exampleZh: string;
  rarity: 'N' | 'R' | 'SR' | 'SSR';
  scene: string;
};

const CARD_PROMPT = `你在给一个英语学习应用出「今日单词卡」。
根据用户今天完成的任务，想一个与这些任务最相关、且值得他学的英文单词。
规则：
- 必须是**单个英文单词或两词以内的常用短语**，小写，不要专有名词；
- **pos 按这个词的真实词性填**，只能取 n. / v. / adj. / adv. / prep. / conj. / pron. / num. / phr. 之一；**不要一律填 n.**。任务里含动作就优先给动词，含状态/感受就优先给形容词或副词；
- 不要用已有的词（后面会给一份，避开它们）；
- 画面描述（scene）用英文写 1-2 句：只描述这个词所指的**一个物件或场景**，居中、留白、安静；不要出现文字、字母、数字、水印；
- rarity 由词本身定：日常小物件 N / R；抽象或少见的词 SR / SSR；
- 中文释义、英文释义、例句都要准确；例句 8–14 个词，贴近学生日常；
- 音标用 /.../ 形式，不确定就给合理拼读。
只输出 JSON，不要解释：
{"word":"keyboard","phonetic":"/ˈkiːbɔːrd/","pos":"n.","zh":"键盘","enDef":"a set of keys you type on","example":"I type my C code on a small keyboard.","exampleZh":"我在一个小键盘上敲 C 代码。","rarity":"R","scene":"a small mechanical keyboard with round keycaps on a wooden desk, soft daylight"}
今天的任务：`;

export async function createTaskCard(tasks: string[], owned: string[]): Promise<GeneratedCard | null> {
  if (tasks.length === 0) return null;
  const { data } = await chatJson<Record<string, unknown>>(
    [
      {
        role: 'user',
        content: `${CARD_PROMPT}${tasks.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n\n已有的词（避开）：${owned.slice(-60).join(', ') || '（还没有）'}`,
      },
    ],
    { purpose: 'plan', fallback: () => ({}) },
  );
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const word = str(data.word).toLowerCase();
  const zh = str(data.zh);
  if (!word || !zh || !/^[a-z][a-z '-]*$/.test(word)) return null;
  const rarity = ['N', 'R', 'SR', 'SSR'].includes(str(data.rarity)) ? (str(data.rarity) as GeneratedCard['rarity']) : 'R';
  return {
    word,
    phonetic: str(data.phonetic) || `/${word}/`,
    pos: str(data.pos) || 'n.',
    zh,
    enDef: str(data.enDef) || '',
    example: str(data.example) || '',
    exampleZh: str(data.exampleZh) || '',
    rarity,
    scene: str(data.scene) || `a single small everyday object that means "${word}", placed alone in the center`,
  };
}

/* ------------------------------------------------------------------ */
/* 抽卡选词：让模型判断「今天做完的事」跟卡池里哪个词真有关            */
/* ------------------------------------------------------------------ */

export type WordPick = { word: string; zh: string };

const WORD_PICK_PROMPT = `你在帮一个英语学习应用挑今天要生成的单词卡。
下面给你可选的词表，格式是「英文(中文)」。

挑出 1–4 个与这些任务**语义上真有关**的词，按相关度从高到低排序。
规则：
- 只挑真的有关的，宁缺毋滥；一个都不相关就给空数组；
- 不要因为「学习」「复习」这种泛词就选书桌/台灯，要看任务的具体内容（比如「C 语言学习」→ 代码/键盘/屏幕这类，而不是水壶）；
- 只能从词表里选，输出小写英文，原样抄；
- 只输出 JSON：{"words":["desk","note"]}
词表：`;

export async function pickRelevantWords(tasks: string[], words: WordPick[]): Promise<string[]> {
  if (tasks.length === 0 || words.length === 0) return [];
  const list = words.map((w) => `${w.word}(${w.zh})`).join('、');
  const { data } = await chatJson<{ words?: unknown }>(
    [
      {
        role: 'user',
        content: `${WORD_PICK_PROMPT}${list}\n\n今天的任务：\n${tasks.map((t, i) => `${i + 1}. ${t}`).join('\n')}`,
      },
    ],
    { purpose: 'plan', fallback: () => ({}) },
  );
  if (!Array.isArray(data.words)) return [];
  const allowed = new Set(words.map((w) => w.word.trim().toLowerCase()));
  const picked = data.words
    .map((w) => String(w).trim().toLowerCase())
    .filter((w) => allowed.has(w));
  return [...new Set(picked)].slice(0, 4);
}

/* ------------------------------------------------------------------ */
/* 生图：抽到词就现画一张卡面插画（不走预生成图库）                    */
/* ------------------------------------------------------------------ */

/** 生图超时：seedream 一张 1600×2400 常要 20–60s，留足 180s */
export const IMAGE_TIMEOUT_MS = 180_000;

/**
 * 生图默认模型的降级链：第一个能出图就用，出不来立刻换下一个。
 * 2026-11-27 实测：seedream-5.0-lite 端点已关（InvalidEndpoint.ClosedEndpoint）、
 * seedream-5.5 不支持 openai:image-generations 协议，所以把已知能出图的放最前，
 * 后面几个是同网关常见的别名 / 别的生图模型，纯当备用。
 * 设置里手填了 imageModel 时，它排在这条链的最前面。
 */
export const IMAGE_MODEL_CHAIN = [
  'seedream-5.0-flash',
  'seedream-5.0-pro',
  'qwen-image-2.1-pro',
  'qwen-image-2.1-turbo',
  'kling-image-4.0',
] as const;

/** 整条链的总预算：超过就不再往下试，避免收货时干等好几分钟 */
export const IMAGE_CHAIN_BUDGET_MS = 180_000;
/** 单个模型自己的超时：比整条链短，撞墙就尽快换下一个 */
export const IMAGE_TRY_TIMEOUT_MS = 75_000;

/** 本会话里确认用不了的模型（模型名不对/协议不支持）：撞一次就记住，后面直接跳过 */
const badImageModels = new Set<string>();

/** 真正要试的模型顺序：设置里的优先，再依次接默认链，跳过已确认不可用的 */
export function imageModelChain(preferred = ''): string[] {
  const head = preferred.trim();
  const list = head ? [head, ...IMAGE_MODEL_CHAIN] : [...IMAGE_MODEL_CHAIN];
  return [...new Set(list.filter((one) => one && !badImageModels.has(one)))];
}

/** 这个错误是不是「模型不存在 / 协议不支持」——是的话以后别再试它 */
function modelUnusable(status: number, text: string): boolean {
  if (status === 404 || status === 405 || status === 422) return true;
  if (status !== 400) return false;
  return /model|unsupported|invalid|not\s*found|not\s*exist|does\s*not\s*support|InvalidEndpoint/i.test(
    text,
  );
}


export type ImageResult = {
  /** 成功时是可直接塞进 <img src> 的 data URL */
  dataUrl: string | null;
  error?: string;
  ms: number;
};

export type ImageGenOptions = {
  /** 尺寸；卡面默认竖版 2:3，道具小图用 1024x1024 */
  size?: string;
  /** 覆盖生图模型（默认用设置里的） */
  model?: string;
};

/**
 * 按 prompt 现生成一张插画。
 * 失败不抛错——调用方拿 null 走「用预生成的兜底图」那条路，界面不许因此崩。
 * 2026-11-27 起：一个模型出不来就立刻换链上的下一个默认模型；
 * 模型名不对/协议不支持会被记进 badImageModels，本会话不再重复撞它。
 */
export async function generateImage(prompt: string, opts: ImageGenOptions = {}): Promise<ImageResult> {
  const cfg = imageConfig();
  const started = Date.now();
  if (!cfg.baseUrl || !cfg.apiKey) {
    return { dataUrl: null, error: '未配置生图地址 / 密钥', ms: 0 };
  }

  const chain = imageModelChain(opts.model || cfg.model);
  if (chain.length === 0) {
    return {
      dataUrl: null,
      error: `生图模型都用不了（${[...badImageModels].join(' / ')}）`,
      ms: 0,
    };
  }

  const errors: string[] = [];
  for (const model of chain) {
    const left = IMAGE_CHAIN_BUDGET_MS - (Date.now() - started);
    if (left < 15_000) {
      errors.push('总预算用完');
      break;
    }
    const one = await requestImage(cfg, model, prompt, opts, Math.min(IMAGE_TRY_TIMEOUT_MS, left));
    if (one.dataUrl) return { dataUrl: one.dataUrl, ms: Date.now() - started };
    if (one.error) errors.push(one.error);
    if (one.fatalModel) badImageModels.add(model);
    /* 超时不是模型的问题，是网关慢/不可达，换模型大概率还是慢，别让玩家干等 */
    if (one.timeout) break;
  }

  return {
    dataUrl: null,
    error: errors.length > 0 ? `试过 ${chain.length} 个模型 — ${errors[errors.length - 1]}` : '生图失败',
    ms: Date.now() - started,
  };
}

/** 用指定模型发一次请求；出错时把「要不要换模型」的信息一并带回去 */
async function requestImage(
  cfg: { baseUrl: string; apiKey: string },
  model: string,
  prompt: string,
  opts: ImageGenOptions,
  timeoutMs: number,
): Promise<ImageResult & { fatalModel?: boolean; timeout?: boolean }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.baseUrl}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model,
        prompt,
        n: 1,
        // 卡面是竖版 2:3；这个尺寸也刚好满足 seedream 的最小面积要求
        size: opts.size ?? '1600x2400',
        response_format: 'b64_json',
        watermark: false,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        dataUrl: null,
        error: `${model}: HTTP ${res.status}: ${text.slice(0, 160)}`,
        ms: Date.now() - started,
        fatalModel: modelUnusable(res.status, text),
      };
    }

    const data = (await res.json()) as {
      data?: { b64_json?: string; url?: string }[];
    };
    const item = data.data?.[0];
    const b64 = item?.b64_json;
    const dataUrl = b64 ? `data:image/jpeg;base64,${b64}` : (item?.url ?? null);
    return {
      dataUrl,
      error: dataUrl ? undefined : `${model}: 响应里没有图片数据`,
      ms: Date.now() - started,
    };
  } catch (err) {
    const aborted =
      (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'TimeoutError')) ||
      (err instanceof Error && /abort/i.test(`${err.name} ${err.message}`));
    return {
      dataUrl: null,
      error: aborted
        ? `${model}: 超时 ${Math.round(timeoutMs / 1000)}s`
        : err instanceof Error
          ? `${model}: ${err.message}`
          : `${model}: ${String(err)}`,
      ms: Date.now() - started,
      timeout: aborted,
    };
  } finally {
    clearTimeout(timer);
  }
}
