// 生成 docs/团队分工/10-一键粘贴.md
// 把 02/03/04/05 的提示词正文 + 09 的铁律/覆盖段/交付模板 拼成四份可直接复制的整块文本。
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', 'docs', '团队分工');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

// 1) 从 0X 提示词文件里取出「=== 提示词开始 ===」到「=== 提示词结束 ===」之间的正文
function extractPrompt(file) {
  const text = read(file);
  const startMark = '=== 提示词开始 ===';
  const endMark = '=== 提示词结束 ===';
  const i = text.indexOf(startMark);
  if (i < 0) throw new Error('缺少开始标记: ' + file);
  const s = i + startMark.length;
  const j = text.indexOf(endMark);
  const e = j < 0 ? text.length : j;
  return text.slice(s, e).trim();
}

// 2) 从 09 里按顺序取出代码块
const nine = read('09-贴给AI时加这段.md');
const blocks = [];
const re = /```[a-zA-Z]*\n([\s\S]*?)```/g;
let m;
while ((m = re.exec(nine))) blocks.push(m[1].trim());
if (blocks.length < 5) throw new Error('09 代码块数量异常: ' + blocks.length);

const rules = blocks[0];        // 四条铁律
const coverP3 = blocks[1];
const coverP4 = blocks[2];
const coverP5 = blocks[3];
const deliverTpl = blocks[4];   // 交付汇报模板

const parts = [
  ['P2', '卡牌', '02-成员P2-卡牌系统.md', null],
  ['P3', '学习系统', '03-成员P3-英语角学习.md', coverP3],
  ['P4', '世界', '04-成员P4-小镇世界与事件.md', coverP4],
  ['P5', '材料', '05-成员P5-任务成长与视觉材料.md', coverP5],
];

const lines = [];
lines.push('# 10 · 一键粘贴（按角色）');
lines.push('');
lines.push('> 找到你那一节，把 `=== 复制开始 ===` 到 `=== 复制结束 ===` 之间的**全部内容**一次贴给你的 AI。');
lines.push('> 不要只贴一半；不要自己删减；一次开新会话就贴一次。');
lines.push('');
lines.push('| 你是谁 | 复制哪一节 | 你的分支 |');
lines.push('|---|---|---|');
lines.push('| P2 卡牌 | [P2 · 卡牌](#p2--卡牌) | `feat/p2-cards` |');
lines.push('| P3 学习系统 | [P3 · 学习系统](#p3--学习系统) | `feat/p3-english` |');
lines.push('| P4 世界 | [P4 · 世界](#p4--世界) | `feat/p4-homestead` |');
lines.push('| P5 材料 | [P5 · 材料](#p5--材料) | `feat/p5-product` |');
lines.push('');
lines.push('> 四个分支已经建好了，不用自己建。克隆后直接 `git switch feat/pX-xxx` 即可。');
lines.push('');
lines.push('---');
lines.push('');

for (const [code, name, file, cover] of parts) {
  const body = extractPrompt(file);
  lines.push(`## ${code} · ${name}`);
  lines.push('');
  lines.push('=== 复制开始 ===');
  lines.push('');
  lines.push('（一）四条铁律 —— 四个人通用');
  lines.push('');
  lines.push(rules);
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push(`（二）${code} 的模块提示词`);
  lines.push('');
  lines.push(body);
  lines.push('');
  lines.push('---');
  lines.push('');
  if (cover) {
    lines.push(`（三）范围覆盖 —— 以这一段为准，覆盖上面与它冲突的地方`);
    lines.push('');
    lines.push(cover);
    lines.push('');
    lines.push('---');
    lines.push('');
  } else {
    lines.push('（三）范围覆盖');
    lines.push('');
    lines.push('无变化。上面的提示词就是最终口径，按它执行。');
    lines.push('');
    lines.push('---');
    lines.push('');
  }
  lines.push('（四）交付时按这个格式汇报');
  lines.push('');
  lines.push(deliverTpl);
  lines.push('');
  lines.push('=== 复制结束 ===');
  lines.push('');
  lines.push('---');
  lines.push('');
}

lines.push('## 附：四个分支是怎么切的');
lines.push('');
lines.push('```');
lines.push('master（受保护，只有 P1 合并）');
lines.push(' ├─ feat/p2-cards       P2');
lines.push(' ├─ feat/p3-english     P3');
lines.push(' ├─ feat/p4-homestead   P4');
lines.push(' └─ feat/p5-product     P5');
lines.push('```');
lines.push('');
lines.push('四条分支都从同一个 master 提交切出，起点一致。谁先合谁的，P1 按 PR 逐个合。');
lines.push('');

const out = lines.join('\n');
fs.writeFileSync(path.join(root, '10-一键粘贴.md'), out, 'utf8');
console.log('已生成 10-一键粘贴.md，' + out.length + ' 字符，' + out.split('\n').length + ' 行');
console.log('各段长度：铁律 ' + rules.length + ' / P3覆盖 ' + coverP3.length + ' / P4覆盖 ' + coverP4.length + ' / P5覆盖 ' + coverP5.length);
