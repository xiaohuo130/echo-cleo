/**
 * 生图连通性自检 —— 问名页（首次接入）与设置页共用。
 *
 * 为什么单独一个文件：开局门禁要求「真的生出一张图」才放行，
 * 而 generateImage 读的是已落盘的配置，所以这里负责
 * 「把这次草稿写进去 → 真发一次生图 → 把结果翻成人话」。
 */
import { DEFAULT_IMAGE_MODEL, generateImage, loadConfig, saveConfig } from '../lib/ai';

export type ImageCheckInput = {
  /** 生图接口地址；留空＝沿用文字那组 */
  baseUrl: string;
  /** 生图密钥；留空＝沿用文字那组 */
  apiKey: string;
  /** 生图模型名；留空＝默认 */
  model: string;
  /** 文字的地址/密钥，生图留空时兜底 */
  textBaseUrl?: string;
  textApiKey?: string;
};

export type ImageCheckResult = { ok: boolean; text: string; ms: number };

/** 生图失败原文 → 人话；认不出来就把原文附上 */
export function friendlyImageError(detail: string): string {
  const d = detail || '生图失败，原因未知';
  if (/401|unauthorized|invalid.*(api.*)?key/i.test(d)) return `密钥不对或已失效 → 回控制台重新生成。原文：${d}`;
  if (/403|forbidden|无权/i.test(d)) return `这把 key 没有该生图模型的权限。原文：${d}`;
  if (/404|not\s*found/i.test(d)) return `地址不对 → 必须以 /v1 结尾（如 https://tokendance.space/gateway/v1）。原文：${d}`;
  if (/abort|timeout|超时/i.test(d)) return `生图超时（网关慢或不可达）→ 稍后重试或换模型。原文：${d}`;
  if (/model|unsupported|invalid|不存在/i.test(d)) return `生图模型名不对，或这个模型不出图。原文：${d}`;
  return d;
}

/** 小尺寸、无中文名的稳定 prompt：只为验证「能不能出图」 */
const PROMPT = 'A small red plum blossom on textured paper, watercolor, minimal';

export async function checkImageOnce(input: ImageCheckInput): Promise<ImageCheckResult> {
  const base = (input.baseUrl || '').trim() || (input.textBaseUrl || '').trim();
  const key = (input.apiKey || '').trim() || (input.textApiKey || '').trim();
  if (!base) return { ok: false, text: '生图地址还没填（留空时要用上面的文字地址）。', ms: 0 };
  if (!key) return { ok: false, text: '生图密钥还没填（留空时要用上面的文字密钥）。', ms: 0 };
  const model = (input.model || '').trim() || DEFAULT_IMAGE_MODEL;

  // saveConfig 是整份覆盖，先把现有配置读出来再改这三格，别把文字那组冲掉
  saveConfig({
    ...loadConfig(),
    imageBaseUrl: (input.baseUrl || '').trim(),
    imageApiKey: (input.apiKey || '').trim(),
    imageModel: (input.model || '').trim(),
  });

  try {
    const r = await generateImage(PROMPT, { size: '1024x1024', model });
    if (r.dataUrl) return { ok: true, text: `出图成功 · 用时 ${r.ms}ms`, ms: r.ms };
    return { ok: false, text: friendlyImageError(r.error || ''), ms: r.ms };
  } catch (e) {
    return { ok: false, text: friendlyImageError(e instanceof Error ? e.message : String(e)), ms: 0 };
  }
}

/** 生图配置的一行摘要，给界面显示用 */
export function imageHostLabel(cfg: { imageBaseUrl?: string; baseUrl?: string }): string {
  const raw = cfg.imageBaseUrl || cfg.baseUrl || '';
  try {
    return new URL(raw).host;
  } catch {
    return raw;
  }
}
