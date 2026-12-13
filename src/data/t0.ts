/**
 * T0 词表与超纲校验（D4 后半）。
 *
 * 只做一件事：**判断一段英文里的词，是不是都在初中词表内**。
 * 这是 T08「词卡生成」的验收闸门——AI 写的 enDef / example 必须只用 T0 词，
 * 否则用户看不懂解释本身。
 *
 * 数据源只有一个：`public/data/t0.json`（由 scripts/build-t0.mjs 生成，见 D35）。
 * 这里**不复制词表**——复制就是两份会漂移的数据，今天已经踩过这个坑。
 */

export type T0Band = 'S' | 'A' | 'B' | 'C';

export type T0Entry = {
  word: string;
  /** COCA 排名，越小越常用；查不到为 null */
  freq: number | null;
  /** 常考档位；虚词为 null */
  band: T0Band | null;
  /** 能不能做成卡；虚词 false */
  cardable: boolean;
};

/** 运行时路径：dev 与 build 都会从 public/ 拷贝到站点根 */
export const T0_URL = '/data/t0.json';

/**
 * 功能词白名单。
 *
 * 这些词**在 t0.json 里也有**（标了 cardable:false），这里再列一遍是有意的：
 * 校验器可能在词表加载失败时工作（离线兜底），不能因为 fetch 挂了就把
 * 「the / is / of」判成超纲。
 *
 * 判定标准：**任何一句英文解释都几乎必然用到的词**。不要往里塞名词。
 */
export const FUNCTION_WORDS: readonly string[] = [
  'a', 'an', 'the',
  'i', 'you', 'he', 'she', 'it', 'we', 'they',
  'me', 'him', 'her', 'us', 'them',
  'my', 'your', 'his', 'its', 'our', 'their',
  'mine', 'yours', 'hers', 'ours', 'theirs',
  'this', 'that', 'these', 'those',
  'who', 'whom', 'whose', 'which', 'what', 'where', 'when', 'why', 'how',
  'some', 'any', 'no', 'none', 'all', 'both', 'each', 'every', 'either', 'neither',
  'other', 'another', 'such', 'same', 'own',
  'one', 'two', 'three', 'first', 'second', 'last', 'next',
  'much', 'many', 'more', 'most', 'few', 'little', 'less', 'least', 'enough',
  'be', 'am', 'is', 'are', 'was', 'were', 'been', 'being',
  'have', 'has', 'had', 'having',
  'do', 'does', 'did', 'done', 'doing',
  'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must',
  'and', 'or', 'but', 'nor', 'so', 'yet', 'for', 'because', 'if', 'unless',
  'while', 'although', 'though', 'since', 'until', 'than', 'as', 'like',
  'of', 'in', 'on', 'at', 'to', 'from', 'by', 'with', 'without', 'about',
  'into', 'onto', 'over', 'under', 'above', 'below', 'between', 'among',
  'through', 'across', 'along', 'around', 'behind', 'beside', 'near',
  'before', 'after', 'during', 'against', 'toward', 'towards', 'upon',
  'up', 'down', 'out', 'off', 'away', 'back', 'here', 'there',
  'not', 'no', 'yes', 'too', 'very', 'just', 'only', 'also', 'even', 'still',
  'again', 'ever', 'never', 'always', 'often', 'sometimes', 'usually',
  'now', 'then', 'soon', 'later', 'already', 'almost', 'quite', 'rather',
  "n't", "'s", "'re", "'ve", "'ll", "'d", "'m",
];

/**
 * 不规则变形表。只收**高频、且规则还原会失败**的那些。
 * 目标是覆盖率，不是完整性——查不到就走规则还原，再不行就算超纲。
 */
const IRREGULAR: Record<string, string> = {
  children: 'child', men: 'man', women: 'woman', feet: 'foot', teeth: 'tooth',
  mice: 'mouse', geese: 'goose', people: 'person',
  went: 'go', gone: 'go', goes: 'go', did: 'do', done: 'do', does: 'do',
  was: 'be', were: 'be', been: 'be', am: 'be', is: 'be', are: 'be',
  had: 'have', has: 'have', having: 'have',
  said: 'say', says: 'say', made: 'make', took: 'take', taken: 'take',
  came: 'come', saw: 'see', seen: 'see', knew: 'know', known: 'know',
  got: 'get', gotten: 'get', gave: 'give', given: 'give', found: 'find',
  thought: 'think', told: 'tell', became: 'become', left: 'leave',
  felt: 'feel', brought: 'bring', began: 'begin', begun: 'begin',
  kept: 'keep', held: 'hold', wrote: 'write', written: 'write',
  stood: 'stand', heard: 'hear', let: 'let', meant: 'mean', met: 'meet',
  ran: 'run', paid: 'pay', sat: 'sit', spoke: 'speak', spoken: 'speak',
  lay: 'lie', led: 'lead', grew: 'grow', grown: 'grow', lost: 'lose',
  fell: 'fall', fallen: 'fall', sent: 'send', built: 'build', understood: 'understand',
  drew: 'draw', drawn: 'draw', broke: 'break', broken: 'break', spent: 'spend',
  cut: 'cut', rose: 'rise', risen: 'rise', drove: 'drive', driven: 'drive',
  bought: 'buy', wore: 'wear', worn: 'wear', chose: 'choose', chosen: 'choose',
  ate: 'eat', eaten: 'eat', threw: 'throw', thrown: 'throw', caught: 'catch',
  taught: 'teach', sold: 'sell', flew: 'fly', flown: 'fly', forgot: 'forget',
  forgotten: 'forget', hid: 'hide', hidden: 'hide', hit: 'hit', hurt: 'hurt',
  put: 'put', read: 'read', set: 'set', shut: 'shut', slept: 'sleep',
  swam: 'swim', swum: 'swim', won: 'win',
  better: 'good', best: 'good', worse: 'bad', worst: 'bad', further: 'far',
  most: 'much', more: 'much', less: 'little',
};

/** 把词还原成若干候选原形，供查表用。顺序无所谓，命中一个就算通过。 */
export function wordVariants(raw: string): string[] {
  const w = raw.toLowerCase().replace(/^[^a-z']+|[^a-z']+$/g, '');
  if (!w) return [];

  const out = new Set<string>([w]);

  // 缩写：don't → do / not；it's → it / is；I'll → i / will
  if (w.includes("'")) {
    const [head, tail] = w.split("'");
    if (head) out.add(head);
    if (tail === 's' || tail === 're' || tail === 've' || tail === 'll' || tail === 'd' || tail === 'm') {
      out.add(head);
    }
    if (tail === 't') {
      // don't / can't / won't / isn't
      out.add(head + 't');
      const neg = { don: 'do', can: 'can', won: 'will', isn: 'is', aren: 'are', didn: 'did', doesn: 'does', wasn: 'was', weren: 'were', haven: 'have', hasn: 'has', hadn: 'had', couldn: 'could', wouldn: 'would', shouldn: 'should', mustn: 'must', needn: 'need' }[head];
      if (neg) out.add(neg);
    }
  }

  if (IRREGULAR[w]) out.add(IRREGULAR[w]);

  // 规则还原
  const add = (s: string) => {
    if (s.length >= 2) out.add(s);
    // 双写辅音：stopped → stop / running → run
    if (/([bdfglmnprt])\1$/.test(s)) out.add(s.slice(0, -1));
  };
  const undo = (suffix: string, extra = '') => {
    if (w.endsWith(suffix) && w.length > suffix.length + 1) {
      const stem = w.slice(0, -suffix.length);
      add(stem + extra);
      // 补 e：mak(ing) → make；hop(ed) → hope
      add(stem + extra + 'e');
    }
  };

  if (w.endsWith('ies') && w.length > 4) add(w.slice(0, -3) + 'y');
  if (w.endsWith('ves') && w.length > 4) { add(w.slice(0, -3) + 'f'); add(w.slice(0, -3) + 'fe'); }
  undo('es'); undo('s');
  if (w.endsWith('ied') && w.length > 4) add(w.slice(0, -3) + 'y');
  undo('ed');
  undo('ing');
  if (w.endsWith('ily') && w.length > 4) add(w.slice(0, -3) + 'y');
  undo('ly');
  undo('er'); undo('est');
  undo('ness'); undo('ment'); undo('ful'); undo('less');

  return [...out];
}

/** 把一段文本切成候选英文词。跳过数字、单字符符号。 */
export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? []).filter((w) => w.length > 1 || w === 'a' || w === 'i');
}

export type T0Dict = {
  /** 全部合法词（含功能词） */
  words: Set<string>;
  /** 可做成卡的词 */
  cardable: Set<string>;
  /** 词表是否真的加载成功；false 时只靠功能词白名单兜底 */
  loaded: boolean;
  size: number;
};

function buildDict(entries: T0Entry[]): T0Dict {
  const words = new Set<string>(FUNCTION_WORDS);
  const cardable = new Set<string>();
  for (const e of entries) {
    if (!e || typeof e.word !== 'string') continue;
    words.add(e.word.toLowerCase());
    if (e.cardable) cardable.add(e.word.toLowerCase());
  }
  return { words, cardable, loaded: entries.length > 0, size: entries.length };
}

let cache: Promise<T0Dict> | null = null;
let cached: T0Dict | null = null;

/**
 * 加载词表（带进程内缓存）。
 * 失败时返回**只有功能词**的降级词典——绝不让校验器抛错。
 */
export function loadT0(url = T0_URL): Promise<T0Dict> {
  if (cache) return cache;
  cache = (async () => {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as T0Entry[];
      cached = buildDict(Array.isArray(data) ? data : []);
      if (!cached.loaded) console.warn('[t0] 词表为空，校验退化为只认功能词');
    } catch (err) {
      console.warn('[t0] 词表加载失败，校验退化为只认功能词', err);
      cached = buildDict([]);
    }
    return cached;
  })();
  return cache;
}

/** 同步取已加载的词表；没加载过就先给函数词兜底。 */
export function getT0Dict(): T0Dict {
  return cached ?? buildDict([]);
}

/** 重置缓存（测试用） */
export function __resetT0(): void {
  cache = null;
  cached = null;
}

export type T0CheckResult = {
  /** 没有超纲词 */
  ok: boolean;
  /** 超纲候选词（已去重，保持出现顺序） */
  unknown: string[];
  /** 原始 token 数，便于判断是不是空文本 */
  tokens: number;
  /** 词表是否加载成功；false 时结果可信度低 */
  reliable: boolean;
};

/**
 * 校验一段文本。
 *
 * @param text   要检查的英文
 * @param dict   词表；不传则用已加载的
 * @param opts.ignore 额外允许的词（比如卡片正在教的那个词本身）
 */
export function validateT0(
  text: string,
  dict: T0Dict = getT0Dict(),
  opts: { ignore?: Iterable<string> } = {},
): T0CheckResult {
  const allow = new Set<string>();
  for (const w of opts.ignore ?? []) {
    for (const v of wordVariants(w)) allow.add(v);
  }

  const unknown: string[] = [];
  const seen = new Set<string>();
  const tokens = tokenize(text ?? '');

  for (const tok of tokens) {
    const variants = wordVariants(tok);
    const hit = variants.some((v) => dict.words.has(v) || allow.has(v));
    if (hit) continue;

    // 展示用**原词**：variants 会还原出 abandone 这种伪形，给用户看没有意义。
    const display = tok;
    if (seen.has(display)) continue;
    seen.add(display);
    unknown.push(display);
  }

  return { ok: unknown.length === 0, unknown, tokens: tokens.length, reliable: dict.loaded };
}

/** 异步版：确保词表已加载后再校验。 */
export async function validateT0Async(
  text: string,
  opts: { ignore?: Iterable<string> } = {},
): Promise<T0CheckResult> {
  const dict = await loadT0();
  return validateT0(text, dict, opts);
}

/**
 * 统计一段文本的「T0 覆盖率」。
 * 用于给 AI 生成结果打分：覆盖率 1.0 才允许直接过，低于阈值触发重写。
 */
export function t0Coverage(text: string, dict: T0Dict = getT0Dict()): number {
  const tokens = tokenize(text ?? '');
  if (tokens.length === 0) return 1;
  const bad = validateT0(text, dict).unknown.length;
  return Math.max(0, (tokens.length - bad) / tokens.length);
}
