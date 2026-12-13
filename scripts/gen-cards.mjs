/**
 * T08 词卡生成：输入英文词 → 输出一张学习卡。
 *
 * 用法：
 *   node scripts/gen-cards.mjs abandon
 *   node scripts/gen-cards.mjs abandon,benefit,challenge
 *
 * 产物：public/data/cards.json（同词覆盖，其余保留）
 *
 * 设计（对应 docs/决策记录.md D2 / T08）：
 * - 目标读者是初中生，enDef 和 example 里除目标词外只能用初中课标词汇；
 * - 模型只负责「写」，T0 校验由 verifyT0() 负责（词表未到位前先只做长度/结构校验）；
 * - 任何一张卡失败不影响其他卡，失败原因逐条打印。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'data', 'cards.json');

const API = {
  base: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  keyEnv: 'DEEPSEEK_API_KEY',
};

/** 从 ~/.dsh/.credentials.yaml 的 refs: 段取密钥（两空格缩进） */
function loadKey(name) {
  const credPath = path.join(os.homedir(), '.dsh', '.credentials.yaml');
  const raw = fs.readFileSync(credPath, 'utf8');
  const m = raw.match(new RegExp(`^ {2}${name}:\\s*(\\S+)\\s*$`, 'm'));
  if (!m) throw new Error(`凭证文件里没有 ${name}`);
  return m[1];
}

const SYSTEM = `你是英语学习卡牌的内容生成器。你只输出 JSON 对象，不输出任何解释文字。`;

function userPrompt(word) {
  return `请为英文单词 "${word}" 生成一张学习卡。

目标读者：中国初中生，词汇量约 1500-1600 词（初中课标）。

硬约束：
1. "enDef"（英文释义）和 "example"（例句）里，**除目标词本身外只用初中课标词汇**；
   绝对不要用四六级/雅思/托福级别或学术化的词。需要表达复杂意思时，换成简单说法。
2. "example" 必须包含目标词原形（或最常见的变形），长度 8-16 个词，像日常会说的话，不要教科书腔。
3. "artPrompt" 用于 AI 画图，只描述画面（具体物件或场景），**不得出现任何文字、字母、数字**。
4. 只输出 JSON，不要 markdown 代码块。

输出结构：
{
  "phonetic": "国际音标，带斜杠，如 /əˈbændən/",
  "pos": "词性缩写，如 v. / n. / adj.",
  "zh": "最常用的中文释义，不超过 8 个字",
  "enDef": "一句简单英文释义，不超过 12 个词",
  "example": "英文例句",
  "exampleZh": "例句的中文翻译",
  "rarity": "N 或 R 或 SR 或 SSR，按该词在初中课标的常用度与考点价值判断",
  "artPrompt": "英文画面描述，30-60 词，具体可画",
  "forms": [{"word":"变形词","pos":"词性","zh":"中文","note":"常考搭配或易错点，没有就空字符串"}]
}`;
}

/** 解析模型返回的 JSON（容错：去掉 ```json 包裹、截取首尾大括号） */
function parseJson(text) {
  let s = text.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) s = s.slice(start, end + 1);
  return JSON.parse(s);
}

async function chat(messages) {
  const key = loadKey(API.keyEnv);
  const res = await fetch(`${API.base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: API.model,
      messages,
      temperature: 0.3,
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${t.slice(0, 200)}`);
  }
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error('响应里没有 content');
  return content;
}

const RARITY_ART = {
  N: '/cards/card-n.jpg',
  R: '/cards/card-r.jpg',
  SR: '/cards/card-sr.jpg',
  SSR: '/cards/card-ssr.jpg',
};

/** 生成一张卡，返回 WordCard 形状的对象（进度字段给初始值） */
async function genCard(word) {
  const raw = await chat([
    { role: 'system', content: SYSTEM },
    { role: 'user', content: userPrompt(word) },
  ]);
  const c = parseJson(raw);

  // 结构校验：缺关键字段直接判失败，别把半张卡写进文件
  for (const f of ['phonetic', 'pos', 'zh', 'enDef', 'example', 'exampleZh', 'artPrompt']) {
    if (typeof c[f] !== 'string' || !c[f].trim()) throw new Error(`缺少字段 ${f}`);
  }
  const exampleWords = c.example.trim().split(/\s+/).length;
  if (exampleWords < 6) throw new Error(`例句太短（${exampleWords} 词）`);

  const rarity = ['N', 'R', 'SR', 'SSR'].includes(c.rarity) ? c.rarity : 'N';
  const now = Date.now();

  return {
    id: `w_${word.toLowerCase()}`,
    word,
    phonetic: c.phonetic,
    pos: c.pos,
    enDef: c.enDef,
    example: c.example,
    exampleZh: c.exampleZh,
    zh: c.zh,
    rarity,
    stage: 'seed',
    waterCount: 0,
    learnCount: 0,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: now,
    artSrc: RARITY_ART[rarity],
    artPrompt: c.artPrompt,
    forms: Array.isArray(c.forms) ? c.forms.filter((f) => f && f.word) : [],
  };
}

function loadExisting() {
  try {
    const j = JSON.parse(fs.readFileSync(OUT, 'utf8'));
    return Array.isArray(j) ? j : (j.cards ?? []);
  } catch {
    return [];
  }
}

async function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error('用法: node scripts/gen-cards.mjs abandon,benefit,challenge');
    process.exit(1);
  }
  const words = arg.split(',').map((w) => w.trim()).filter(Boolean);
  const cards = loadExisting();
  let ok = 0;
  let fail = 0;

  for (const word of words) {
    const started = Date.now();
    try {
      const card = await genCard(word);
      const idx = cards.findIndex((c) => c.id === card.id);
      if (idx >= 0) cards[idx] = card;
      else cards.push(card);
      ok++;
      console.log(`✓ ${word}  ${Date.now() - started}ms  [${card.rarity}] ${card.zh}`);
      console.log(`    ${card.enDef}`);
      console.log(`    ${card.example}`);
    } catch (err) {
      fail++;
      console.error(`✗ ${word}  失败: ${err.message}`);
    }
    // 相邻请求留点间隔，避免被限流
    await new Promise((r) => setTimeout(r, 600));
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(cards, null, 2) + '\n', 'utf8');
  console.log(`\n完成：成功 ${ok}，失败 ${fail}，共 ${cards.length} 张 → ${OUT}`);
}

main().catch((err) => {
  console.error('脚本异常：', err);
  process.exit(1);
});
