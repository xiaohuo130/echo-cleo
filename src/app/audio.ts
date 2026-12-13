/**
 * 单词发音（D50，2026-11-27 用户定「在线三级降级」）。
 *
 * 顺序：内存缓存 → dictionaryapi.dev（Wiktionary 真人录音）→ 有道词典发音 → 浏览器 speechSynthesis。
 *   · 只有播放，不落盘、不装依赖；两个接口都拿不到（断网/限流）时退回系统朗读，不会静默失败。
 *   · audio 标签跨域播放不受 CORS 限制；查词典 JSON 走 fetch，dictionaryapi 带 CORS 头，
 *     拿不到就自动走有道，不需要 Tauri 侧转发。
 *   · 有道的发音是词典录音，自己学没问题；要公开发布前应换成 CC 授权的音源（Wiktionary）。
 */

export type VoiceSource = 'dictionaryapi' | 'youdao' | 'speech';

type Accent = 'us' | 'uk';

/** 词 → 真人音频地址；空字符串表示「查过，没有真人录音」，避免每次都打一遍接口 */
const urlCache = new Map<string, string>();

let current: HTMLAudioElement | null = null;

function normalize(word: string): string {
  return word.trim().toLowerCase();
}

function cacheKey(word: string, accent: Accent): string {
  return `${word}:${accent}`;
}

/** 带超时的 fetch：接口慢了就放弃，不拖住整道题 */
async function fetchWithTimeout(url: string, ms: number): Promise<Response | null> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    return res;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** dictionaryapi.dev 的返回里翻出第一条可用的真人音频 */
async function fromDictionaryApi(word: string): Promise<string | null> {
  const res = await fetchWithTimeout(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
    1500,
  );
  if (!res || !res.ok) return null;
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  for (const entry of data) {
    const phonetics = (entry as { phonetics?: unknown })?.phonetics;
    if (!Array.isArray(phonetics)) continue;
    for (const one of phonetics) {
      const url = (one as { audio?: unknown })?.audio;
      if (typeof url === 'string' && url.length > 0) {
        return url.startsWith('//') ? `https:${url}` : url;
      }
    }
  }
  return null;
}

/** 有道词典发音：type=2 美音、type=1 英音 */
export function youdaoAudioUrl(word: string, accent: Accent = 'us'): string {
  return `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word)}&type=${accent === 'uk' ? 1 : 2}`;
}

/** 播放一个地址；播不出来（404/被拦/断网）返回 false */
function playUrl(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    try {
      const audio = new Audio(url);
      audio.preload = 'auto';
      audio.onended = () => {
        if (current === audio) current = null;
        done(true);
      };
      audio.onerror = () => {
        if (current === audio) current = null;
        done(false);
      };
      current?.pause();
      current = audio;
      void audio.play().catch(() => done(false));
      /* 兜底：超过 3 秒还没播完就当它播了，别把题目卡住 */
      window.setTimeout(() => {
        if (current === audio) current = null;
        done(true);
      }, 3000);
    } catch {
      done(false);
    }
  });
}

/** 最后的兜底：系统朗读 */
function speakFallback(word: string) {
  try {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const say = new SpeechSynthesisUtterance(word);
    say.lang = 'en-US';
    say.rate = 0.9;
    window.speechSynthesis.speak(say);
  } catch {
    /* 没语音就算了，题还能做 */
  }
}

/**
 * 读一个英文单词。
 * 返回实际用到的音源，调用方一般不需要它，调试时可以看。
 */
export async function playWord(word: string, accent: Accent = 'us'): Promise<VoiceSource> {
  const id = normalize(word);
  if (!id) return 'speech';
  const key = cacheKey(id, accent);

  const known = urlCache.get(key);
  if (known) {
    if (known && (await playUrl(known))) {
      return known.includes('dictvoice') ? 'youdao' : 'dictionaryapi';
    }
    urlCache.delete(key);
  }

  const real = await fromDictionaryApi(id);
  if (real) {
    urlCache.set(key, real);
    if (await playUrl(real)) return 'dictionaryapi';
  }

  const yd = youdaoAudioUrl(id, accent);
  if (await playUrl(yd)) {
    urlCache.set(key, yd);
    return 'youdao';
  }

  speakFallback(word);
  return 'speech';
}

/** 立刻停掉正在播的（关面板/切题时用） */
export function stopVoice(): void {
  if (current) {
    try {
      current.pause();
    } catch {
      /* 忽略 */
    }
    current = null;
  }
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* 忽略 */
  }
}
