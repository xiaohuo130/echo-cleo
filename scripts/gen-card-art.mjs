/**
 * 卡面生图：读 public/data/cards.json 里的 artPrompt，调 TokenDance 生成专属卡面。
 *
 * 用法：
 *   node scripts/gen-card-art.mjs abandon       只生成一张
 *   node scripts/gen-card-art.mjs --all         缺图的全部补齐
 *
 * 产物：public/cards/art/<id>.jpg，并回写 cards.json 的 artSrc
 *
 * 硬约束（来自 .dsh 记忆中实测结论）：
 * - 模型只能用 seedream-5.0-lite（pro 走 openai 必 400）；
 * - size 面积必须 >= 3,686,400 像素，1600x2400 刚好过；
 * - 返回的 b64 实际是 JPEG（FF D8 开头），按魔数定扩展名；
 * - prompt 只写视觉描述，绝不出现任何文字（图内无字是项目硬规则）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CARDS = path.join(ROOT, 'public', 'data', 'cards.json');
const ART_DIR = path.join(ROOT, 'public', 'cards', 'art');

const API = {
  base: 'https://tokendance.space/gateway/v1',
  model: 'seedream-5.0-lite',
  keyEnv: 'TOKENDANCE_API_KEY',
  size: '1600x2400',
};

function loadKey(name) {
  const credPath = path.join(os.homedir(), '.dsh', '.credentials.yaml');
  const raw = fs.readFileSync(credPath, 'utf8');
  const m = raw.match(new RegExp(`^ {2}${name}:\\s*(\\S+)\\s*$`, 'm'));
  if (!m) throw new Error(`凭证文件里没有 ${name}`);
  return m[1];
}

/** 风格约束：像素风、图内无字、和纸暖色，卡牌竖版封面 */
const STYLE =
  'Pixel art style, 16-bit game card cover illustration, warm cream paper texture, ' +
  'muted navy and vermilion accents, soft hand-drawn feel, centered composition, ' +
  'no text, no letters, no numbers, no words, no watermark, no logo.';

async function genArt(card) {
  const key = loadKey(API.keyEnv);
  const prompt = `${card.artPrompt} ${STYLE}`;
  const res = await fetch(`${API.base}/images/generations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: API.model,
      prompt,
      n: 1,
      size: API.size,
      response_format: 'b64_json',
      watermark: false,
    }),
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${t.slice(0, 300)}`);
  }
  const data = await res.json();
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) throw new Error('响应里没有 b64_json');

  const buf = Buffer.from(b64, 'base64');
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
  const ext = isJpeg ? 'jpg' : 'png';
  fs.mkdirSync(ART_DIR, { recursive: true });
  const file = path.join(ART_DIR, `${card.id}.${ext}`);
  fs.writeFileSync(file, buf);
  return { rel: `/cards/art/${card.id}.${ext}`, bytes: buf.length };
}

async function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error('用法: node scripts/gen-card-art.mjs <word|--all>');
    process.exit(1);
  }

  const cards = JSON.parse(fs.readFileSync(CARDS, 'utf8'));
  const targets =
    arg === '--all'
      ? cards.filter((c) => !fs.existsSync(path.join(ART_DIR, `${c.id}.jpg`)) && !fs.existsSync(path.join(ART_DIR, `${c.id}.png`)))
      : cards.filter((c) => c.word.toLowerCase() === arg.toLowerCase() || c.id === arg);

  if (targets.length === 0) {
    console.log('没有需要生成的目标');
    return;
  }

  let ok = 0;
  let fail = 0;
  for (const card of targets) {
    const started = Date.now();
    try {
      const { rel, bytes } = await genArt(card);
      card.artSrc = rel;
      ok++;
      console.log(`✓ ${card.word}  ${Date.now() - started}ms  ${(bytes / 1024).toFixed(0)}KB  → ${rel}`);
    } catch (err) {
      fail++;
      console.error(`✗ ${card.word}  失败: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }

  fs.writeFileSync(CARDS, JSON.stringify(cards, null, 2) + '\n', 'utf8');
  console.log(`\n完成：成功 ${ok}，失败 ${fail}`);
}

main().catch((err) => {
  console.error('脚本异常：', err);
  process.exit(1);
});
