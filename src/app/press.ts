/**
 * 时报员（村庄那位灰发先生）—— 阅读题 / 英文国际新闻 / 翻译题。
 *
 * 全部走 AI：出题、判分、给解析都由模型现做；没配 AI 或断网时退回本地题库，
 * 并在界面上标「AI 没接上」，不让面板变成空白。
 *
 * 三种玩法：
 *   · 阅读（press-reading）：按考试等级出一篇短文 + 4 道四选一，本地判分（题里带答案）
 *   · 新闻（press-news）：一次只给一篇英文国际新闻 + 生词表；点正文里的词看中文，
 *     点「下一篇」再让 AI 调一篇
 *   · 翻译（press-trans）：给一段中文（四六级翻译风格），自己写英文，再对照参考译文
 */
import { chatJson } from '../lib/ai';

export type PressLevel = 'cet4' | 'cet6' | 'kaoyan';

export const PRESS_LEVELS: { id: PressLevel; label: string }[] = [
  { id: 'cet4', label: '四级' },
  { id: 'cet6', label: '六级' },
  { id: 'kaoyan', label: '考研' },
];

export function levelLabel(level: PressLevel): string {
  return PRESS_LEVELS.find((one) => one.id === level)?.label ?? '四级';
}

/* ---------- 数据形状 ---------- */

export type GlossaryWord = { word: string; zh: string };

export type NewsPiece = {
  /** 英文标题 */
  title: string;
  /** 中文标题（一句话） */
  titleZh: string;
  /** 英文正文，2–3 段 */
  body: string;
  /** 生词表：正文里点这些词能看中文 */
  glossary: GlossaryWord[];
  source: 'ai' | 'bank';
};

export type ReadingQuestion = {
  stem: string;
  options: string[];
  /** 正确选项下标 0–3 */
  answer: number;
  /** 解析 */
  why: string;
};

export type ReadingSet = {
  title: string;
  passage: string;
  questions: ReadingQuestion[];
  source: 'ai' | 'bank';
};

export type TransPiece = {
  zh: string;
  en: string;
  source: 'ai' | 'bank';
};

/* ---------- 本地兜底 ---------- */

const BANK_NEWS: NewsPiece[] = [
  {
    title: 'Coastal Cities Agree to Share Early-Warning Data',
    titleZh: '沿海城市同意共享灾害预警数据',
    body: `A group of coastal cities has agreed to share weather and ocean data in real time. Officials say the new system will help them warn residents earlier when storms are forming offshore.

The agreement covers tide levels, wind speed and satellite images. Each city will keep its own data but publish a common summary every hour. Researchers welcome the move, noting that storms rarely stop at a border.

Some mayors also asked for money to upgrade old sea walls. They argue that better data is useless if the streets cannot handle a sudden flood. The next meeting is planned for spring.`,
    glossary: [
      { word: 'coastal', zh: '沿海的' },
      { word: 'real time', zh: '实时' },
      { word: 'residents', zh: '居民' },
      { word: 'offshore', zh: '近海的' },
      { word: 'tide', zh: '潮位' },
      { word: 'satellite', zh: '卫星' },
      { word: 'upgrade', zh: '升级、翻修' },
      { word: 'sea walls', zh: '海堤' },
    ],
    source: 'bank',
  },
  {
    title: 'Libraries Lend Tools as Well as Books',
    titleZh: '图书馆不只借书，也开始借工具',
    body: `Several city libraries have started lending household tools, from drills to sewing machines. The idea is simple: many people need a tool once or twice a year, and buying one is a waste.

Members can borrow a tool for three days, the same as a book. Staff check that each item is safe before it goes out. If a tool is broken, the borrower pays a small fee.

Supporters say the program brings new visitors into libraries and helps people repair things instead of throwing them away. Critics worry about storage space and insurance.`,
    glossary: [
      { word: 'lend', zh: '出借' },
      { word: 'household', zh: '家用的' },
      { word: 'drill', zh: '电钻' },
      { word: 'borrow', zh: '借入' },
      { word: 'staff', zh: '工作人员' },
      { word: 'borrower', zh: '借用者' },
      { word: 'insurance', zh: '保险' },
    ],
    source: 'bank',
  },
];

const BANK_READING: ReadingSet[] = [
  {
    title: 'The Quiet Cost of Fast Delivery',
    passage: `Online shopping has trained us to expect next-day delivery. That speed looks free to the shopper, but it is not. Companies must store goods in many small warehouses close to cities, and vans must drive short, inefficient routes every day.

Researchers compared two models. In the first, one large warehouse serves a whole region and deliveries take two or three days. In the second, ten small warehouses serve the same region with same-day delivery. The second model used almost twice as much energy, mostly for heating, lighting and short trips.

The study suggests a simple rule: faster is not always better. A two-day window lets companies fill each van, which cuts both cost and pollution. Customers may accept it too, provided the delivery time is clear before they pay.`,
    questions: [
      {
        stem: 'What does the passage say about next-day delivery?',
        options: [
          'It is completely free for shoppers.',
          'It appears free but carries hidden costs.',
          'It uses less energy than slower delivery.',
          'It requires fewer warehouses.',
        ],
        answer: 1,
        why: '第一段开头就说 speed “looks free to the shopper, but it is not”，后面解释仓储与短途运输的成本。',
      },
      {
        stem: 'Why did the second model use more energy?',
        options: [
          'Because it used longer routes.',
          'Because it relied on trains.',
          'Because of heating, lighting and short trips.',
          'Because customers returned more goods.',
        ],
        answer: 2,
        why: '第二段末尾明确写了 “mostly for heating, lighting and short trips”。',
      },
      {
        stem: 'What is the suggested rule?',
        options: [
          'Faster is not always better.',
          'Every city needs ten warehouses.',
          'Customers should pay for delivery.',
          'All deliveries should take a week.',
        ],
        answer: 0,
        why: '第三段 “fast is not always better” 就是研究给的结论。',
      },
      {
        stem: 'What condition may help customers accept slower delivery?',
        options: [
          'A lower price.',
          'A clear delivery time before paying.',
          'Free returns.',
          'A larger warehouse.',
        ],
        answer: 1,
        why: '最后一句 “provided the delivery time is clear before they pay”。',
      },
    ],
    source: 'bank',
  },
];

const BANK_TRANS: TransPiece[] = [
  {
    zh: '随着越来越多的人选择远程办公，城市的交通拥堵状况有所改善，但同时也带来了新的挑战，例如团队沟通变得更加困难。',
    en: 'As more and more people choose to work remotely, traffic congestion in cities has improved, but it also brings new challenges, such as the growing difficulty of team communication.',
    source: 'bank',
  },
  {
    zh: '中国传统文化强调家庭和睦与尊老爱幼，这些价值观至今仍然影响着人们的日常生活。',
    en: 'Traditional Chinese culture emphasizes family harmony and respect for the elderly and care for the young, and these values still influence people’s daily lives today.',
    source: 'bank',
  },
  {
    zh: '阅读经典文学作品不仅能够开阔视野，还能帮助我们更好地理解他人的情感与处境。',
    en: 'Reading classic works of literature not only broadens our horizons but also helps us better understand the feelings and situations of others.',
    source: 'bank',
  },
];

/* ---------- 小工具 ---------- */

function pick<T>(list: T[], avoid?: string): T {
  if (list.length === 1) return list[0];
  // 尽量避免和上一篇同题：只有标题相同才算同题
  for (let i = 0; i < 6; i++) {
    const one = list[Math.floor(Math.random() * list.length)];
    if (!avoid || JSON.stringify(one).slice(0, 60) !== avoid) return one;
  }
  return list[Math.floor(Math.random() * list.length)];
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function cleanGlossary(v: unknown): GlossaryWord[] {
  if (!Array.isArray(v)) return [];
  const out: GlossaryWord[] = [];
  for (const row of v) {
    if (!row || typeof row !== 'object') continue;
    const word = asString((row as Record<string, unknown>).word);
    const zh = asString((row as Record<string, unknown>).zh);
    if (word && zh && out.length < 12) out.push({ word, zh });
  }
  return out;
}

/* ---------- AI：新闻 ---------- */

export async function askNews(level: PressLevel, avoidTitle = ''): Promise<NewsPiece> {
  const levelText = levelLabel(level);
  const res = await chatJson<{
    title?: string;
    titleZh?: string;
    body?: string;
    glossary?: unknown;
  }>(
    [
      {
        role: 'system',
        content:
          'You write short English news items for Chinese college students. Always return strict JSON, no markdown.',
      },
      {
        role: 'user',
        content: `写一篇英文国际新闻（不要编造具体人物姓名、股价或精确数字），话题可以是科技、环境、教育、城市生活等。难度按中国大学英语${levelText}阅读水平：正文 180–260 词，2–3 段。\n\n要求：\n1. 标题英文（不超过 12 词）+ 标题中文（一句话）\n2. body 只用英文正文，段落之间用 \\n\\n 分隔\n3. glossary 给 6–10 个正文中真正出现的稍难词汇，每项 {"word":"原文里的词或词组","zh":"中文意思"}，word 必须能在 body 里原样找到\n4. 不要写日期、不要写“据报道”这类空话，直接讲事实与观点\n\n上一次已经给过标题：${avoidTitle || '（无）'}，这次换一个话题。\n\n只返回 JSON：{"title":"...","titleZh":"...","body":"...","glossary":[{"word":"...","zh":"..."}]}`,
      },
    ],
    { purpose: 'quiz', fallback: () => ({}) },
  );
  const d = res.data ?? {};
  const title = asString(d.title);
  const body = asString(d.body);
  if (res.degraded || !title || body.length < 80) {
    return pick(BANK_NEWS, avoidTitle);
  }
  return {
    title,
    titleZh: asString(d.titleZh) || '',
    body,
    glossary: cleanGlossary(d.glossary),
    source: 'ai',
  };
}

/* ---------- AI：阅读题 ---------- */

export async function askReading(level: PressLevel): Promise<ReadingSet> {
  const levelText = levelLabel(level);
  const res = await chatJson<{
    title?: string;
    passage?: string;
    questions?: unknown;
  }>(
    [
      {
        role: 'system',
        content:
          'You are an experienced CET/考研 reading item writer. Always return strict JSON, no markdown.',
      },
      {
        role: 'user',
        content: `出一篇英语阅读理解（中国大学英语${levelText}难度），题材可以是科普、社会、教育、科技，不要涉及具体政治人物。\n\n要求：\n1. passage 180–260 词，3 段左右，英文\n2. 4 道四选一，题干和选项都用英文，每题 4 个选项\n3. answer 是正确选项的下标（0–3，不是字母）\n4. why 用中文写一句解析，指出答案在原文哪一句\n5. 题目要考主旨、细节、推断、词义各一道\n\n只返回 JSON：{"title":"...","passage":"...","questions":[{"stem":"...","options":["...","...","...","..."],"answer":1,"why":"..."}]}`,
      },
    ],
    { purpose: 'quiz', fallback: () => ({}) },
  );
  const d = res.data ?? {};
  const passage = asString(d.passage);
  const rawQs = Array.isArray(d.questions) ? d.questions : [];
  const questions: ReadingQuestion[] = [];
  for (const row of rawQs) {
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
  if (res.degraded || !passage || passage.length < 80 || questions.length < 3) {
    return pick(BANK_READING);
  }
  return { title: asString(d.title) || `Reading · ${levelText}`, passage, questions, source: 'ai' };
}

/* ---------- AI：翻译 ---------- */

export async function askTrans(level: PressLevel): Promise<TransPiece> {
  const levelText = levelLabel(level);
  const res = await chatJson<{ zh?: string; en?: string }>(
    [
      {
        role: 'system',
        content: 'You write CET-style Chinese-to-English translation exercises. Return strict JSON.',
      },
      {
        role: 'user',
        content: `出 1 段中文，按中国大学英语${levelText}翻译题风格：1–2 句，60–100 字，话题可以是文化、科技、教育、城市生活。再给一段参考英文译文（自然、准确，不要逐字硬译）。\n\n只返回 JSON：{"zh":"...","en":"..."}`,
      },
    ],
    { purpose: 'quiz', fallback: () => ({}) },
  );
  const d = res.data ?? {};
  const zh = asString(d.zh);
  const en = asString(d.en);
  if (res.degraded || zh.length < 10 || en.length < 10) {
    return pick(BANK_TRANS);
  }
  return { zh, en, source: 'ai' };
}

/* ---------- AI：批改翻译 ---------- */

export type TransReview = { score: number; comment: string };

export async function askTransReview(item: TransPiece, mine: string): Promise<TransReview> {
  const res = await chatJson<{ score?: number; comment?: string }>(
    [
      {
        role: 'system',
        content:
          'You are a CET-4/6 translation grader. Be strict but encouraging. Return strict JSON, no markdown.',
      },
      {
        role: 'user',
        content: `原题中文：\n${item.zh}\n\n参考译文：\n${item.en}\n\n学生译文：\n${mine}\n\n按四六级翻译标准给 0–15 分（整数），并用中文写 2–3 句点评：先指出 1–2 个主要问题（漏译 / 语法 / 用词 / 句式），再给一句具体改进建议。\n\n只返回 JSON：{"score":12,"comment":"..."}`,
      },
    ],
    { purpose: 'quiz', fallback: () => ({}) },
  );
  const d = res.data ?? {};
  const comment = asString(d.comment);
  if (res.degraded || !comment) {
    return {
      score: 0,
      comment: 'AI 没接上，先自己对照参考译文：检查漏译、时态和主谓一致。',
    };
  }
  const raw = Number(d.score);
  const score = Number.isFinite(raw) ? Math.max(0, Math.min(15, Math.round(raw))) : 0;
  return { score, comment };
}

/* ---------- AI：查一个词 ---------- */
const wordCache = new Map<string, string>();

export async function askWordZh(word: string): Promise<string> {
  const key = word.trim().toLowerCase();
  if (!key) return '';
  const hit = wordCache.get(key);
  if (hit !== undefined) return hit;
  const res = await chatJson<{ zh?: string }>(
    [
      { role: 'system', content: 'You are a concise English-Chinese dictionary. Return strict JSON.' },
      {
        role: 'user',
        content: `单词或词组："${word}"，在当前新闻语境下的中文意思。只给 1 个最贴切的短释义（不超过 12 个汉字），必要时带词性。\n\n只返回 JSON：{"zh":"..."}`,
      },
    ],
    { purpose: 'quiz', fallback: () => ({}) },
  );
  const zh = asString((res.data ?? {}).zh);
  if (!zh) return '';
  wordCache.set(key, zh);
  return zh;
}

/* ---------- 判分 ---------- */

export type ReadingGrade = {
  score: number;
  total: number;
  rows: { index: number; picked: number; answer: number; right: boolean; why: string }[];
};

export function gradeReading(set: ReadingSet, picked: (number | null)[]): ReadingGrade {
  const rows = set.questions.map((q, i) => {
    const choice = picked[i] ?? -1;
    return {
      index: i,
      picked: choice,
      answer: q.answer,
      right: choice === q.answer,
      why: q.why,
    };
  });
  return { score: rows.filter((r) => r.right).length, total: rows.length, rows };
}

/** 新闻正文点词：优先用本篇生词表，查不到返回空串 */
export function glossaryZh(piece: NewsPiece, word: string): string {
  const key = word.trim().toLowerCase();
  const hit = piece.glossary.find((one) => one.word.trim().toLowerCase() === key);
  return hit?.zh ?? '';
}

/** 把正文切成「可点的英文词 / 原样标点」，供界面渲染 */
export function splitWords(text: string): { text: string; isWord: boolean }[] {
  const out: { text: string; isWord: boolean }[] = [];
  const re = /([A-Za-z][A-Za-z'’-]*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), isWord: false });
    out.push({ text: m[0], isWord: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), isWord: false });
  return out;
}
