// 生成 public/data/t0.json —— T0 初中词表 + 常考概率分档
//
// 依据：docs/决策记录.md D35、docs/词卡生成规范.md §四之二
// 重跑方式：node scripts/build-t0.mjs
//
// 数据源（两个都放 D:/dsh/_worddata/，见 README 里的下载命令）：
//   1. candidates.json  — 课标分级词表（word -> primary/junior/senior/cet4/cet6/...）
//      https://github.com/Reichen13/DictionaryByGPT4-Curriculum-Levels
//   2. coca60000.txt    — COCA 词频表，每行一个词，行序即频率排名
//      https://github.com/mahavivo/vocabulary/blob/master/vocabulary/COCA60000.txt
//
// 输出：数组，每项 { word, freq, band, cardable }
//   freq     = COCA 排名（1 = 最常用；查不到为 null）
//   band     = 四档 S/A/B/C，只在可做卡的词里按 freq 升序四分位算；虚词为 null
//   cardable = 能不能抽成卡
//
// 为什么要有 cardable（2026-11-14 补）：
//   词表同时干两件事——① 抽卡的池子；② 释义白名单（enDef/example 超纲校验）。
//   ② 必须包含虚词（任何英文解释都用到 the/is/of），① 必须排除虚词
//   （the/as/if 无形象可画，初中生也早会了）。所以不删，只标记。
//   第一版没做这个过滤，结果 S 档全是 i/as/if/would，C 档反而是 chocolate/communicate。

// 功能词黑名单：冠词、介词、代词、连词、助动词/情态动词、be/have/do 变形、数词、常见限定词。
// 只收「没有具体形象、不适合做成图卡」的；有争议的（back/up/down/first/one）先留着。
const FUNCTION_WORDS = new Set(`
a an the
i me my mine myself you your yours yourself yourselves he him his himself she her hers herself
it its itself we us our ours ourselves they them their theirs themselves
this that these those there here
who whom whose which what where when why how whether
and or but so because if unless although though while as than since until before after
of in on at to for with by from about into over under above below between among through
during without within across along behind beyond beside besides toward towards upon off out up down
away back around near past per via against onto
be am is are was were been being
have has had having
do does did done doing
will would shall should can could may might must ought need
not no yes
very just only also too more most much many some any all both each every either neither few little
other another such same own
one two three four five six seven eight nine ten hundred thousand million
`.split(/\s+/).filter(Boolean));

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'scripts/data-src');
const OUT = path.join(ROOT, 'public/data/t0.json');

const CARD_LEVEL = 'junior'; // 做卡池：只要初中词
const BASE_LEVELS = ['primary', 'junior']; // 释义白名单：小学 + 初中

// ---------- 读源 ----------
const levels = JSON.parse(fs.readFileSync(path.join(SRC, 'word-levels.json'), 'utf8'));
const coca = fs
  .readFileSync(path.join(SRC, 'coca60000.txt'), 'utf8')
  .split(/\r?\n/)
  .map((w) => w.trim())
  .filter(Boolean);

// COCA 排名（同词取首次出现的排名）
const rank = new Map();
coca.forEach((w, i) => {
  const k = w.toLowerCase();
  if (!rank.has(k)) rank.set(k, i + 1);
});

// ---------- 取词 ----------
// 词表要干两件事，所以取两个学段：
//   ① 白名单（释义里能出现的词）＝ primary + junior。
//      课标分级是「本学段新增」，小学词不会出现在初中档里，
//      而 AI 写解释必然用到 boy / happy / make 这类词——只取 junior 会大面积误报。
//   ② 做卡池（可抽成卡）＝ 只要 junior。小学词基础到不用教，标 cardable:false。
const levelOf = new Map(); // word -> 学段（junior 覆盖 primary）
for (const [w, lv] of Object.entries(levels)) {
  if (!BASE_LEVELS.includes(lv)) continue;
  const k = w.toLowerCase();
  if (levelOf.get(k) === CARD_LEVEL) continue;
  levelOf.set(k, lv);
}
const words = [...levelOf.keys()].sort();

// ---------- 赋 freq + cardable ----------
const items = words.map((word) => ({
  word,
  freq: rank.get(word) ?? null,
  band: null,
  cardable: levelOf.get(word) === CARD_LEVEL && !FUNCTION_WORDS.has(word),
}));

// ---------- 分档：只在可做卡的词里按 freq 升序四分位 ----------
// 虚词（cardable=false）不参与分档，band 保持 null
const scored = items
  .filter((it) => it.cardable && it.freq !== null)
  .sort((a, b) => a.freq - b.freq);
const n = scored.length;
const cuts = [0.25, 0.5, 0.75].map((p) => Math.floor(n * p));
const bands = ['S', 'A', 'B', 'C'];
scored.forEach((it, i) => {
  it.band = bands[cuts.filter((c) => i >= c).length];
});
// 可做卡但查不到 freq 的（多为专有名词）兜底进 C
items.filter((it) => it.cardable && it.freq === null).forEach((it) => (it.band = 'C'));

// 排序：可做卡的在前（按 band 再按 freq），虚词排最后
const order = { S: 0, A: 1, B: 2, C: 3 };
const bandRank = (b) => (b === null ? 9 : order[b]);
items.sort((a, b) => {
  if (bandRank(a.band) !== bandRank(b.band)) return bandRank(a.band) - bandRank(b.band);
  if (a.freq === null) return 1;
  if (b.freq === null) return -1;
  return a.freq - b.freq;
});

// ---------- 写 ----------
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(items, null, 2) + '\n', 'utf8');

// ---------- 报告 ----------
const count = (b) => items.filter((it) => it.band === b).length;
const cardable = items.filter((it) => it.cardable);
const funcWords = items.filter((it) => !it.cardable);
const byLevel = {};
for (const lv of levelOf.values()) byLevel[lv] = (byLevel[lv] ?? 0) + 1;
console.log(`源: ${words.length} 个词（primary ${byLevel.primary ?? 0} + junior ${byLevel.junior ?? 0}）→ 全部进释义白名单，可做卡只取 junior`);
console.log(`查到 COCA 排名: ${words.length - items.filter((it) => it.freq === null).length}   查不到: ${items.filter((it) => it.freq === null).length}`);
console.log('');
console.log(`可做卡（cardable=true）: ${cardable.length}`);
console.log(`虚词（cardable=false，只用于释义白名单）: ${funcWords.length}`);
console.log('');
console.log(`四档（只算可做卡的）: S=${count('S')}  A=${count('A')}  B=${count('B')}  C=${count('C')}`);
console.log(`四分位切点: ${cuts.join(' / ')}  （共 ${n} 个参与分档）`);
console.log('');
console.log('每档样本（前 8 个）:');
for (const b of bands) {
  const s = items
    .filter((it) => it.band === b)
    .slice(0, 8)
    .map((it) => `${it.word}(${it.freq ?? '-'})`);
  console.log(`  ${b}: ${s.join(', ')}`);
}
console.log('');
console.log(`写出: ${path.relative(ROOT, OUT)}  ${fs.statSync(OUT).size} 字节`);
