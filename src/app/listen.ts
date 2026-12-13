/**
 * 听说练习（茶馆那位先生）—— 听力 + 口语，全部由 AI 现做，浏览器自带 TTS/识别。
 *
 * 听力：AI 给一段 6–10 句的英文对话/短文（逐句带中文）+ 4 道四选一，可逐句播放。
 * 口语：AI 给一句英文（带中文提示和发音要点），跟着说；用 Web Speech API 识别后
 *       按关键词命中率给分。识别不可用（Tauri WebView 常见）时降级为「自己说完点完成」。
 */
import { chatJson } from '../lib/ai';

export type ListenLevel = 'cet4' | 'cet6' | 'kaoyan';

export const LISTEN_LEVELS: { id: ListenLevel; label: string }[] = [
  { id: 'cet4', label: '四级' },
  { id: 'cet6', label: '六级' },
  { id: 'kaoyan', label: '考研' },
];

export function listenLevelLabel(level: ListenLevel): string {
  return LISTEN_LEVELS.find((one) => one.id === level)?.label ?? '四级';
}

export type ListenLine = { en: string; zh: string };

export type ListenQuestion = { stem: string; options: string[]; answer: number; why: string };

export type ListeningSet = {
  title: string;
  lines: ListenLine[];
  questions: ListenQuestion[];
  source: 'ai' | 'bank';
};

export type SpeakTask = {
  en: string;
  zh: string;
  tips: string[];
  source: 'ai' | 'bank';
};

/* ---------- 本地兜底 ---------- */

const BANK_LISTEN: ListeningSet[] = [
  {
    title: 'At the Tea House',
    lines: [
      { en: 'Good morning. What would you like to drink?', zh: '早上好，你想喝点什么？' },
      { en: 'I would like a cup of green tea, please.', zh: '我想要一杯绿茶。' },
      { en: 'Would you like it hot or iced?', zh: '你要热的还是冰的？' },
      { en: 'Hot, please. And could I have a small cake too?', zh: '热的。另外能再要一块小蛋糕吗？' },
      { en: 'Of course. That will be twelve yuan.', zh: '当然可以，一共十二元。' },
      { en: 'Here you are. Thank you very much.', zh: '给你，非常感谢。' },
    ],
    questions: [
      {
        stem: 'What does the customer order to drink?',
        options: ['Black coffee', 'Green tea', 'Orange juice', 'Cold milk'],
        answer: 1,
        why: '第二句 “I would like a cup of green tea”。',
      },
      {
        stem: 'How does the customer want the drink?',
        options: ['Hot', 'Iced', 'With sugar', 'Without milk'],
        answer: 0,
        why: '店员问 hot or iced，顾客回答 “Hot, please.”',
      },
      {
        stem: 'What else does the customer ask for?',
        options: ['A sandwich', 'A small cake', 'A newspaper', 'A second cup'],
        answer: 1,
        why: '第四句 “could I have a small cake too”。',
      },
      {
        stem: 'How much does it cost?',
        options: ['Two yuan', 'Ten yuan', 'Twelve yuan', 'Twenty yuan'],
        answer: 2,
        why: '第五句 “That will be twelve yuan.”',
      },
    ],
    source: 'bank',
  },
  {
    title: 'A Rainy Morning',
    lines: [
      { en: 'It is raining heavily this morning.', zh: '今天早上雨下得很大。' },
      { en: 'I think I will take the bus instead of walking.', zh: '我想我坐公交而不是走路。' },
      { en: 'The bus stop is just across the street.', zh: '公交站就在马路对面。' },
      { en: 'Many people are waiting there with umbrellas.', zh: '很多人打着伞在那里等。' },
      { en: 'The bus is late, but nobody seems angry.', zh: '公交晚点了，但似乎没人生气。' },
      { en: 'We all know the rain will stop soon.', zh: '我们都知道雨很快就会停。' },
    ],
    questions: [
      {
        stem: 'What is the weather like?',
        options: ['Sunny', 'Snowy', 'Rainy', 'Windy'],
        answer: 2,
        why: '第一句 “It is raining heavily”。',
      },
      {
        stem: 'How will the speaker go to work?',
        options: ['By car', 'By bus', 'On foot', 'By bike'],
        answer: 1,
        why: '第二句 “take the bus instead of walking”。',
      },
      {
        stem: 'Where is the bus stop?',
        options: ['Next to the house', 'Across the street', 'Behind the shop', 'Far away'],
        answer: 1,
        why: '第三句 “just across the street”。',
      },
      {
        stem: 'How do people feel about the late bus?',
        options: ['Very angry', 'Quite calm', 'A little afraid', 'Very excited'],
        answer: 1,
        why: '第四、五句说明大家都在等、没人生气。',
      },
    ],
    source: 'bank',
  },
];

const BANK_SPEAK: SpeakTask[] = [
  {
    en: 'Could I have a cup of green tea, please?',
    zh: '请给我一杯绿茶，可以吗？',
    tips: ['Could I 连读成 /kʊdaɪ/', '句尾 please 降调'],
    source: 'bank',
  },
  {
    en: 'I am sorry, but I cannot come to the party tonight.',
    zh: '抱歉，我今晚不能来参加聚会。',
    tips: ['cannot 重读，tonight 重读', 'but 轻读'],
    source: 'bank',
  },
  {
    en: 'The weather is getting colder, so remember to bring a coat.',
    zh: '天气越来越冷了，所以记得带件外套。',
    tips: ['getting colder 连读', 'so 后面稍停'],
    source: 'bank',
  },
];

function pickOne<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/* ---------- AI：听力 ---------- */

export async function askListening(level: ListenLevel): Promise<ListeningSet> {
  const levelText = listenLevelLabel(level);
  const res = await chatJson<{
    title?: string;
    lines?: unknown;
    questions?: unknown;
  }>(
    [
      {
        role: 'system',
        content:
          'You write short English listening scripts for Chinese college students. Always return strict JSON, no markdown.',
      },
      {
        role: 'user',
        content: `写一段英语听力材料，严格按中国大学英语${levelText}听力考试的题型与语速规则：四级=短篇新闻 + 长对话（语速较慢、句子短）；六级=长对话 + 讲座/讲话（语速中快、信息密度高）；考研=Part A 对话 + Part B 短文（学术话题、长句多）。\n\n要求：\n1. lines 是 6–10 句，每句 {"en":"英文句子","zh":"中文翻译"}，句子能一句一句播放\n2. 4 道四选一理解题（与对应考试一致：细节 / 推断 / 主旨 / 数字信息），题干与选项英文，answer 是 0–3 的下标，why 用中文写一句依据\n3. 不写政治人物、不编具体谣言数据\n\n只返回 JSON：{"title":"...","lines":[{"en":"...","zh":"..."}],"questions":[{"stem":"...","options":["...","...","...","..."],"answer":1,"why":"..."}]}`,
      },
    ],
    { purpose: 'quiz', fallback: () => ({}) },
  );
  const d = res.data ?? {};
  const lines: ListenLine[] = [];
  if (Array.isArray(d.lines)) {
    for (const row of d.lines) {
      if (!row || typeof row !== 'object') continue;
      const en = asString((row as Record<string, unknown>).en);
      const zh = asString((row as Record<string, unknown>).zh);
      if (en) lines.push({ en, zh });
      if (lines.length >= 12) break;
    }
  }
  const questions: ListenQuestion[] = [];
  if (Array.isArray(d.questions)) {
    for (const row of d.questions) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const stem = asString(r.stem);
      const options = Array.isArray(r.options)
        ? r.options.map((o) => asString(o)).filter(Boolean).slice(0, 4)
        : [];
      const answer = Number(r.answer);
      if (!stem || options.length !== 4) continue;
      if (!Number.isInteger(answer) || answer < 0 || answer > 3) continue;
      questions.push({ stem, options, answer, why: asString(r.why) });
      if (questions.length >= 4) break;
    }
  }
  if (res.degraded || lines.length < 4 || questions.length < 3) {
    return pickOne(BANK_LISTEN);
  }
  return { title: asString(d.title) || levelText, lines, questions, source: 'ai' };
}

/* ---------- AI：口语 ---------- */

export async function askSpeak(level: ListenLevel): Promise<SpeakTask> {
  const levelText = listenLevelLabel(level);
  const res = await chatJson<{ en?: string; zh?: string; tips?: unknown }>(
    [
      {
        role: 'system',
        content:
          'You design one-sentence English speaking drills for Chinese college students. Return strict JSON.',
      },
      {
        role: 'user',
        content: `给一句英语跟读练习句（${levelText}难度，8–16 词，日常口语）。再给中文意思，和 1–3 条中文发音要点（连读 / 重音 / 语调）。\n\n只返回 JSON：{"en":"...","zh":"...","tips":["...","..."]}`,
      },
    ],
    { purpose: 'quiz', fallback: () => ({}) },
  );
  const d = res.data ?? {};
  const en = asString(d.en);
  const zh = asString(d.zh);
  if (res.degraded || !en || en.length < 8) {
    return pickOne(BANK_SPEAK);
  }
  const tips = Array.isArray(d.tips)
    ? d.tips.map((t) => asString(t)).filter(Boolean).slice(0, 4)
    : [];
  return { en, zh, tips, source: 'ai' };
}

/* ---------- 播放（浏览器 TTS） ---------- */

let remoteAudio: HTMLAudioElement | null = null;
let playing = false;
const playSubs = new Set<(v: boolean) => void>();

/** 订阅「是否正在播」，用于切换 ▶ / ⏸ */
export function onPlayState(fn: (v: boolean) => void): () => void {
  playSubs.add(fn);
  fn(playing);
  return () => {
    playSubs.delete(fn);
  };
}

function emitPlaying(v: boolean): void {
  playing = v;
  playSubs.forEach((fn) => fn(v));
}

export function isSpeaking(): boolean {
  return playing;
}

/** 暂停当前朗读（再点一次播放键会从暂停处继续） */
export function pauseSpeak(): void {
  paused = true;
  if (webActive) {
    if (webSource) {
      const ctx = ensureCtx();
      webOffset += (ctx.currentTime - webStart) * webRate;
      stopWebSource();
    }
    emitPlaying(false);
    return;
  }
  try {
    window.speechSynthesis?.pause();
  } catch {
    /* 不支持暂停 */
  }
  ttsPausedRate = currentRate;
  try {
    remoteAudio?.pause();
  } catch {
    /* 已经停了 */
  }
  emitPlaying(false);
}

let queue: string[] = [];
let queueIndex = 0;
let paused = false;
let currentRate = 0.92;
let fellBack = false;

let needGestureCb: (() => void) | null = null;

/** 浏览器拦截自动播放时通知界面：提示用户点一下播放键 */
export function onNeedGesture(fn: () => void): () => void {
  needGestureCb = fn;
  return () => {
    if (needGestureCb === fn) needGestureCb = null;
  };
}

type TauriInternals = {
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
};

function tauriInvoke(): TauriInternals['invoke'] | null {
  const w = window as unknown as { __TAURI_INTERNALS__?: TauriInternals };
  return w.__TAURI_INTERNALS__?.invoke ?? null;
}

/* ---------- 桌面端播放器：Rust 取字节 + Web Audio 解码（可实时变速） ---------- */

let webCtx: AudioContext | null = null;
const webCache = new Map<string, AudioBuffer>();
let webSource: AudioBufferSourceNode | null = null;
let webQueue: string[] = [];
let webIndex = 0;
let webOffset = 0;
let webRate = 0.92;
let webStart = 0;
let webActive = false;

function ensureCtx(): AudioContext {
  if (!webCtx) webCtx = new AudioContext();
  if (webCtx.state === 'suspended') void webCtx.resume();
  return webCtx;
}

async function loadBuffer(text: string): Promise<AudioBuffer | null> {
  const invoke = tauriInvoke();
  if (!invoke) return null;
  const url = youdaoUrl(text);
  const cached = webCache.get(url);
  if (cached) return cached;
  try {
    const raw = await invoke('fetch_audio', { url });
    const bytes = new Uint8Array(raw as number[]);
    const buffer = await ensureCtx().decodeAudioData(bytes.buffer);
    webCache.set(url, buffer);
    return buffer;
  } catch {
    return null;
  }
}

function stopWebSource(): void {
  if (!webSource) return;
  try {
    webSource.onended = null;
    webSource.stop();
  } catch {
    /* 已经停了 */
  }
  webSource = null;
}

function playWebBuffer(buffer: AudioBuffer, offset: number): void {
  const ctx = ensureCtx();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = webRate;
  source.connect(ctx.destination);
  const from = Math.min(Math.max(offset, 0), buffer.duration);
  source.start(0, from);
  webSource = source;
  webStart = ctx.currentTime;
  webOffset = from;
  source.onended = () => {
    if (webSource !== source) return;
    webSource = null;
    if (paused) return;
    webOffset = 0;
    void playWebNext();
  };
}

async function playWebNext(): Promise<void> {
  if (!webActive || paused) return;
  if (webIndex >= webQueue.length) {
    webActive = false;
    emitPlaying(false);
    return;
  }
  const buffer = await loadBuffer(webQueue[webIndex]);
  webIndex += 1;
  if (!buffer) {
    /* 桌面端取不到音频（在线词典不支持整句）：退到系统 TTS，至少让听力出声 */
    const rest = webQueue.slice(Math.max(0, webIndex - 1)).join(' ');
    webActive = false;
    if (rest) speakTts(rest, webRate);
    else notifySpeakFail();
    return;
  }
  playWebBuffer(buffer, 0);
}

async function speakWebQueue(text: string, rate: number): Promise<void> {
  webActive = true;
  webRate = rate;
  webQueue = splitChunks(text);
  webIndex = 0;
  webOffset = 0;
  paused = false;
  stopWebSource();
  emitPlaying(true);
  await playWebNext();
}

/**
 * 播放英文。优先用在线朗读（点一下就能出声，不受系统英文语音缺失影响），
 * 按句子拆成短块依次播；在线失败才退回浏览器 TTS。
 * 暂停/继续会保留队列位置和当前音频进度，倍速可实时改。
 */
/**
 * 有道 dictvoice 只认单个单词：短语和整句一律返回 HTTP 500（2026-11-28 实测
 * library=200 / library workshop=500 / 整句=500）。凡是带空格、标点或稍长的文本
 * 都直接交给系统 TTS，别再去请求一个必然失败的音频。
 */
function needsTts(text: string): boolean {
  const t = text.trim();
  return /\s/.test(t) || /[.,?!;:]/.test(t) || t.length > 24;
}

let speakFailCb: (() => void) | null = null;

/** 所有播放方式都失败时通知界面（多数是这台机器没装英文语音） */
export function onSpeakFail(fn: () => void): () => void {
  speakFailCb = fn;
  return () => {
    if (speakFailCb === fn) speakFailCb = null;
  };
}

function notifySpeakFail(): void {
  emitPlaying(false);
  speakFailCb?.();
}

export function speakEn(text: string, rate = 0.92): boolean {
  if (typeof window === 'undefined') return false;
  /* 整句 / 短语：直接走系统 TTS（在线词典发音对整句不可用） */
  if (needsTts(text)) {
    queue = splitChunks(text);
    queueIndex = 0;
    paused = false;
    fellBack = true;
    currentRate = rate;
    stopRemote();
    stopWebSource();
    webActive = false;
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* 没有 TTS */
    }
    emitPlaying(true);
    speakTts(text, rate);
    return true;
  }
  // 桌面端：Rust 取字节 + Web Audio，绕开浏览器自动播放与 TTS 的限制
  if (tauriInvoke() && typeof AudioContext !== 'undefined') {
    void speakWebQueue(text, rate);
    return true;
  }
  queue = splitChunks(text);
  queueIndex = 0;
  paused = false;
  fellBack = false;
  currentRate = rate;
  stopRemote();
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* 没有 TTS */
  }
  emitPlaying(true);
  playNextChunk();
  return true;
}

function playNextChunk(): void {
  if (paused) return;
  if (queueIndex >= queue.length) {
    pauseSpeak();
    paused = false;
    emitPlaying(false);
    return;
  }
  const chunk = queue[queueIndex];
  queueIndex += 1;
  const audio = new Audio(youdaoUrl(chunk));
  remoteAudio = audio;
  audio.playbackRate = currentRate;
  // 有些 WebView 会在元数据加载前忽略 playbackRate，加载完再设一次
  audio.addEventListener('loadedmetadata', () => {
    if (remoteAudio === audio) {
      try {
        audio.playbackRate = currentRate;
      } catch {
        /* 不支持变速 */
      }
    }
  });
  audio.onended = () => {
    if (remoteAudio === audio && !paused) playNextChunk();
  };
  audio.onerror = () => {
    if (remoteAudio === audio) fallbackToTts();
  };
  audio.play().catch((err: unknown) => {
    if (remoteAudio !== audio) return;
    // 自动播放被浏览器拦截：不要退化成系统语音（那样倍速/暂停都不可控）
    if ((err as DOMException)?.name === 'NotAllowedError') {
      paused = true;
      emitPlaying(false);
      needGestureCb?.();
      return;
    }
    fallbackToTts();
  });
}

function fallbackToTts(): void {
  if (fellBack) return;
  fellBack = true;
  stopRemote();
  speakTts(queue.slice(Math.max(0, queueIndex - 1)).join(' '), currentRate);
}

export function isPaused(): boolean {
  return paused;
}

/** 记录倍速：桌面端 Web Audio 会立即作用到当前音频 */
export function setPlaybackRate(rate: number): void {
  currentRate = rate;
  webRate = rate;
  if (webSource) {
    try {
      webSource.playbackRate.value = rate;
    } catch {
      /* 不支持变速 */
    }
  }
  if (remoteAudio) {
    try {
      remoteAudio.playbackRate = rate;
    } catch {
      /* 不支持变速 */
    }
  }
}

/** 从暂停处继续（不是从头） */
export function resumeSpeak(): void {
  if (!paused) return;
  paused = false;
  if (webActive) {
    const text = webQueue[Math.max(0, webIndex - 1)];
    if (!text) return;
    void loadBuffer(text).then((buffer) => {
      if (!buffer) return;
      playWebBuffer(buffer, webOffset);
      emitPlaying(true);
    });
    return;
  }
  const audio = remoteAudio;
  if (audio && !fellBack && audio.currentTime > 0 && !audio.ended) {
    audio.playbackRate = currentRate;
    void audio.play().catch(() => playNextChunk());
    emitPlaying(true);
    return;
  }
  if (fellBack) {
    // 暂停期间改过倍速：从当前句用新速度重读，否则直接接着读
    if (currentRate !== ttsPausedRate) {
      try {
        window.speechSynthesis?.cancel();
      } catch {
        /* 没有 TTS */
      }
      ttsIndex = Math.max(0, ttsIndex - 1);
      speakTtsNext(currentRate);
      emitPlaying(true);
      return;
    }
    try {
      window.speechSynthesis?.resume();
    } catch {
      /* 不支持继续 */
    }
    emitPlaying(true);
    return;
  }
  emitPlaying(true);
  playNextChunk();
}

function youdaoUrl(text: string): string {
  return `https://dict.youdao.com/dictvoice?type=2&audio=${encodeURIComponent(text)}`;
}

/** 按句号/问号/感叹号切块，长句再按逗号切；单块不超过 220 字符 */
function splitChunks(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  const out: string[] = [];
  for (const sentence of sentences.length ? sentences : [clean]) {
    if (sentence.length <= 220) {
      out.push(sentence);
      continue;
    }
    let buf = '';
    for (const piece of sentence.split(/(?<=[,;:])\s+/)) {
      const next = buf ? `${buf} ${piece}` : piece;
      if (next.length > 220 && buf) {
        out.push(buf);
        buf = piece;
      } else {
        buf = next;
      }
    }
    if (buf) out.push(buf);
  }
  return out.length ? out : [clean];
}

function stopRemote(): void {
  if (!remoteAudio) return;
  try {
    remoteAudio.pause();
  } catch {
    /* 已经停了 */
  }
  remoteAudio = null;
}

let ttsChunks: string[] = [];
let ttsIndex = 0;
let ttsPausedRate = 0.92;

/** 浏览器 TTS：在线朗读不可用时的兜底（按句切，切倍速时只重读当前句） */
function speakTts(text: string, rate: number): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    notifySpeakFail();
    return;
  }
  ttsChunks = splitChunks(text);
  ttsIndex = 0;
  speakTtsNext(rate);
}

function speakTtsNext(rate: number): void {
  if (paused) return;
  if (ttsIndex >= ttsChunks.length) {
    emitPlaying(false);
    return;
  }
  const synth = window.speechSynthesis;
  const chunk = ttsChunks[ttsIndex];
  ttsIndex += 1;
  const pickVoice = (voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined =>
    voices.find((v) => v.lang.startsWith('en') && /Microsoft|Google|Natural|Samantha/i.test(v.name)) ||
    voices.find((v) => v.lang.startsWith('en'));
  const speak = (voice?: SpeechSynthesisVoice) => {
    const u = new SpeechSynthesisUtterance(chunk);
    u.lang = 'en-US';
    u.rate = rate;
    if (voice) u.voice = voice;
    u.onstart = () => emitPlaying(true);
    u.onend = () => {
      if (!paused) speakTtsNext(currentRate);
    };
    u.onerror = () => notifySpeakFail();
    synth.speak(u);
  };
  const voices = synth.getVoices();
  if (voices.length) {
    speak(pickVoice(voices));
    return;
  }
  /* WebView2 首次取语音列表是异步的：等一次 voiceschanged（最多 600ms）再念 */
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    const list = synth.getVoices();
    speak(list.length ? pickVoice(list) : undefined);
  };
  synth.addEventListener?.('voiceschanged', start);
  window.setTimeout(start, 600);
}

export function stopSpeak(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  stopRemote();
  stopWebSource();
  webActive = false;
  webQueue = [];
  webIndex = 0;
  webOffset = 0;
  queue = [];
  queueIndex = 0;
  ttsChunks = [];
  ttsIndex = 0;
  paused = false;
  emitPlaying(false);
}

/* ---------- 识别（Web Speech API，可能不可用） ---------- */

type RecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onend: (() => void) | null;
};

export function speechAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return typeof w.SpeechRecognition === 'function' || typeof w.webkitSpeechRecognition === 'function';
}

export function startRecognize(
  onResult: (transcript: string) => void,
  onError: (message: string) => void,
  onEnd?: () => void,
): (() => void) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const Ctor = (w.SpeechRecognition || w.webkitSpeechRecognition) as
    | (new () => RecognitionLike)
    | undefined;
  if (!Ctor) {
    onError('这个环境不支持语音识别，先用「我读完了」自评。');
    return null;
  }
  let rec: RecognitionLike;
  try {
    rec = new Ctor();
  } catch {
    onError('语音识别启动失败，先用「我读完了」自评。');
    return null;
  }
  rec.lang = 'en-US';
  rec.interimResults = false;
  rec.continuous = false;
  rec.onresult = (event: unknown) => {
    const e = event as {
      results?: { [index: number]: { [index: number]: { transcript?: string } } };
    };
    const text = e.results?.[0]?.[0]?.transcript ?? '';
    onResult(text.trim());
  };
  rec.onerror = (event: unknown) => {
    const e = event as { error?: string };
    onError(
      e.error === 'not-allowed'
        ? '麦克风权限被拒绝，先在系统里允许麦克风。'
        : e.error === 'no-speech'
          ? '没听到声音，靠近麦克风再试。'
          : '没听清，再试一次。',
    );
  };
  rec.onend = () => onEnd?.();
  try {
    rec.start();
  } catch {
    onError('语音识别启动失败，先用「我读完了」自评。');
    return null;
  }
  return () => {
    try {
      rec.stop();
    } catch {
      /* 已经停了 */
    }
  };
}

/* ---------- 比对 ---------- */

/** 播放倍速（精听时放慢，冲刺时加快） */
export const LISTEN_RATES: { id: number; label: string }[] = [
  { id: 0.6, label: '0.6×' },
  { id: 0.85, label: '1×' },
  { id: 1.15, label: '1.25×' },
  { id: 1.45, label: '1.5×' },
];

/* ---------- 口语：情景对话 ---------- */

export type Scenario = {
  scene: string;
  sceneZh: string;
  myRole: string;
  aiRole: string;
  opening: string;
  openingZh: string;
  source: 'ai' | 'bank';
};

export type DialogueTurn = {
  role: 'ai' | 'me';
  en: string;
  zh?: string;
  /** AI 对用户这句的简短中文点评 */
  feedback?: string;
  /** 更地道的说法 */
  correction?: string;
};

const BANK_SCENARIO: Scenario = {
  scene: 'Ordering coffee at a small cafe',
  sceneZh: '在小咖啡馆点单',
  myRole: 'Customer',
  aiRole: 'Barista',
  opening: 'Hi there! What can I get for you today?',
  openingZh: '你好！今天想喝点什么？',
  source: 'bank',
};

export async function askScenario(level: ListenLevel): Promise<Scenario> {
  const levelText = listenLevelLabel(level);
  const res = await chatJson<{
    scene?: string;
    sceneZh?: string;
    myRole?: string;
    aiRole?: string;
    opening?: string;
    openingZh?: string;
  }>(
    [
      {
        role: 'system',
        content: 'You design short English role-play scenarios for Chinese college students. Return strict JSON.',
      },
      {
        role: 'user',
        content: `设计一个英语情景对话（${levelText}难度，日常可用的场景：咖啡店、问路、酒店入住、面试、机场、租房等）。用户扮演一个角色，你扮演另一个角色。\n\n要求：\n1. scene 英文场景名（不超过 8 词）+ sceneZh 中文\n2. myRole / aiRole 用英文写角色（如 Customer / Barista）\n3. opening 是 AI 角色的第一句英文（自然口语，1–2 句）+ openingZh 中文\n\n只返回 JSON：{"scene":"...","sceneZh":"...","myRole":"...","aiRole":"...","opening":"...","openingZh":"..."}`,
      },
    ],
    { purpose: 'quiz', fallback: () => ({}) },
  );
  const d = res.data ?? {};
  const scene = asString(d.scene);
  const opening = asString(d.opening);
  if (res.degraded || !scene || !opening) return BANK_SCENARIO;
  return {
    scene,
    sceneZh: asString(d.sceneZh) || scene,
    myRole: asString(d.myRole) || 'You',
    aiRole: asString(d.aiRole) || 'Partner',
    opening,
    openingZh: asString(d.openingZh) || '',
    source: 'ai',
  };
}

export type DialogueReply = {
  reply: string;
  replyZh: string;
  feedback: string;
  correction: string;
};

export async function askDialogueReply(
  scenario: Scenario,
  turns: DialogueTurn[],
  userText: string,
): Promise<DialogueReply> {
  const history = turns
    .slice(-8)
    .map((t) => `${t.role === 'ai' ? scenario.aiRole : scenario.myRole}: ${t.en}`)
    .join('\n');
  const res = await chatJson<{
    reply?: string;
    replyZh?: string;
    feedback?: string;
    correction?: string;
  }>(
    [
      {
        role: 'system',
        content:
          'You play one role in an English role-play with a Chinese learner. Stay in character, keep replies short. Return strict JSON.',
      },
      {
        role: 'user',
        content: `场景：${scenario.scene}（${scenario.sceneZh}）。你演 ${scenario.aiRole}，学生演 ${scenario.myRole}。\n\n已有对话：\n${history || '(无)'}\n\n学生刚说：${userText}\n\n请：\n1. 用 ${scenario.aiRole} 的身份回一句英文（1–2 句，自然口语，推动对话）\n2. 给这句中文意思\n3. 用中文点评学生这句：语法/用词/是否得体，1 句，没大问题就鼓励\n4. 如果学生这句有明显毛病，给一个更地道的英文说法；没有就留空\n\n只返回 JSON：{"reply":"...","replyZh":"...","feedback":"...","correction":"..."}`,
      },
    ],
    { purpose: 'quiz', fallback: () => ({}) },
  );
  const d = res.data ?? {};
  const reply = asString(d.reply);
  if (res.degraded || !reply) {
    return {
      reply: 'Sorry, could you say that again?',
      replyZh: '抱歉，你能再说一遍吗？',
      feedback: 'AI 没接上，先用通用回复继续练。',
      correction: '',
    };
  }
  return {
    reply,
    replyZh: asString(d.replyZh),
    feedback: asString(d.feedback),
    correction: asString(d.correction),
  };
}

/* ---------- 口语：AI 点评 ---------- */

export type SpeakReview = { score: number; comment: string; better: string };

export async function askSpeakReview(task: SpeakTask, heard: string): Promise<SpeakReview> {
  const res = await chatJson<{ score?: number; comment?: string; better?: string }>(
    [
      {
        role: 'system',
        content: 'You are a friendly English speaking coach. Return strict JSON.',
      },
      {
        role: 'user',
        content: `目标句：${task.en}\n学生说出的（语音识别结果）：${heard}\n\n按发音清晰度、语法、流畅度给 0–10 分（整数），用中文写 2 句点评（问题 + 怎么改），再给一句更自然/更地道的英文版本。\n\n只返回 JSON：{"score":7,"comment":"...","better":"..."}`,
      },
    ],
    { purpose: 'quiz', fallback: () => ({}) },
  );
  const d = res.data ?? {};
  const comment = asString(d.comment);
  if (res.degraded || !comment) {
    return { score: 0, comment: 'AI 没接上，先按命中率自己对照目标句。', better: task.en };
  }
  const raw = Number(d.score);
  return {
    score: Number.isFinite(raw) ? Math.max(0, Math.min(10, Math.round(raw))) : 0,
    comment,
    better: asString(d.better) || task.en,
  };
}

export type SpeakScore = { hit: number; total: number; percent: number; missed: string[] };

export function scoreSpeaking(target: string, heard: string): SpeakScore {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z' ]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
  const targetWords = norm(target).filter((w) => w.length > 2);
  const heardSet = new Set(norm(heard));
  const missed = targetWords.filter((w) => !heardSet.has(w));
  const total = targetWords.length;
  const hit = total - missed.length;
  return { hit, total, percent: total ? Math.round((hit / total) * 100) : 0, missed };
}
