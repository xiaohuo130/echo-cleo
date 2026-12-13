/**
 * T0 校验回归测试。
 * 运行：node --experimental-strip-types scripts/test-t0.mjs
 *
 * 这个测试存在的理由：校验器的误报率决定它有没有用。
 * 线上 AI 写的 enDef 一旦被误判超纲，会触发无谓的重写，白烧 API 和时间。
 * 所以每次改词表或改词形还原，都跑一遍这里。
 */
import fs from 'node:fs';
import { validateT0, wordVariants, FUNCTION_WORDS } from '../src/data/t0.ts';

const json = JSON.parse(fs.readFileSync(new URL('../public/data/t0.json', import.meta.url), 'utf8'));
const words = new Set(FUNCTION_WORDS.map((w) => w.toLowerCase()));
const cardable = new Set();
for (const e of json) {
  words.add(e.word);
  if (e.cardable) cardable.add(e.word);
}
const dict = { words, cardable, loaded: true, size: json.length };

const primary = json.filter((e) => !e.cardable).length;
console.log(`词表: ${json.length} 条（白名单合法词 ${words.size}，其中不可做卡 ${primary}）\n`);

// [名称, 文本, 期望通过]
const cases = [
  ['纯 T0 短句', 'The boy is very happy.', true],
  ['小学词（只进白名单、不做卡）', 'A girl and her mother made a small cake for the party.', true],
  ['词形变化 ing/ed/复数', 'The old building was running well and the children made cakes.', true],
  ['缩写', "It's not don't and I can't say it's wrong.", true],
  ['数字标点', 'He has 3 apples, 2 pears (2024).', true],
  ['复合从句', 'She wanted to know whether he had already finished his homework.', true],
  ['真有超纲词', 'The magnificent chandelier was abandoned.', false],
];

let pass = 0;
let fail = 0;
const failed = [];
for (const [name, text, shouldPass] of cases) {
  const r = validateT0(text, dict);
  const ok = r.ok === shouldPass;
  if (ok) pass++;
  else {
    fail++;
    failed.push(name);
  }
  console.log(`${ok ? '✅' : '❌'} ${name}`);
  console.log(`   "${text}"`);
  console.log(`   ${r.tokens} 词 -> ${r.ok ? '全通过' : '超纲: ' + r.unknown.join(', ')}`);
}

// 词形还原单独抽查：命中的应当是真正的原形，不是补 e 造出来的伪词
console.log('\n=== 词形还原抽查 ===');
const expectHit = ['running', 'making', 'children', 'went', 'better', 'apples'];
const expectMiss = ['magnificent', 'chandelier', 'abandoned'];
for (const w of expectHit) {
  const hit = wordVariants(w).find((v) => words.has(v));
  const ok = !!hit;
  if (!ok) failed.push(w);
  console.log(`  ${ok ? '✅' : '❌'} ${w.padEnd(14)} -> ${hit ?? '应命中却未命中'}`);
}
for (const w of expectMiss) {
  const hit = wordVariants(w).find((v) => words.has(v));
  const ok = !hit;
  if (!ok) failed.push(w);
  console.log(`  ${ok ? '✅' : '❌'} ${w.padEnd(14)} -> ${hit ? '应超纲却命中 ' + hit : '正确判超纲'}`);
}

console.log(`\n结果: ${pass}/${cases.length} 用例通过；抽查失败项 ${failed.length} 个`);
if (failed.length) {
  console.log('失败: ' + failed.join(', '));
  process.exit(1);
}
