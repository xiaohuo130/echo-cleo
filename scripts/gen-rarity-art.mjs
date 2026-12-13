/**
 * P2 卡面生图（按稀有度，4 张档位原图）。
 *
 * 用法：
 *   node scripts/gen-rarity-art.mjs --only n     只生成 N
 *   node scripts/gen-rarity-art.mjs --all        生成 n / r / sr / ssr
 *
 * 产物：public/cards/_raw/{rarity}.jpg（原始图，未后处理）
 * 之后必须跑：
 *   python scripts/postprocess-card-art.py --batch public/cards/_raw
 * 得到 public/cards/pixel/{rarity}.png（768x1120、≤24 色、≤300KB）。
 *
 * 口径：docs/团队分工/11-P2学习总结与生图手册.md §四
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'cards', '_raw');

const API = {
  base: 'https://tokendance.space/gateway/v1',
  model: 'seedream-5.0-lite',
  keyEnv: 'TOKENDANCE_API_KEY',
  size: '1600x2400', // 面积 3,840,000 >= 3,686,400
};

function loadKey(name) {
  const credPath = path.join(os.homedir(), '.dsh', '.credentials.yaml');
  const raw = fs.readFileSync(credPath, 'utf8');
  const m = raw.match(new RegExp(`^ {2}${name}:\\s*(\\S+)\\s*$`, 'm'));
  if (!m) throw new Error(`凭证文件里没有 ${name}`);
  return m[1];
}

const STYLE =
  'retro 16-bit pixel art, crisp square pixels, hard 1px dark outline (#141B2E), ' +
  'limited 18-color palette (ink #141B2E, navy #1E2A4A, crimson #D2273F, ' +
  'blue #3C8CE8, warm white #F7F6F2, gold #E8B84B, violet #6E5AA8), ' +
  'no anti-aliasing, no gradients, no text, no letters, no numbers, no words, ' +
  'no watermark, no signature, no logo, light from top-left, clean composition.';

/** 卡面是「物 / 场景」，不是角色肖像；SSR 才允许可莉欧少量客串。 */
const SCENES = {
  n:
    'A vertical 59:86 trading card illustration, N rarity, a quiet old bookshelf ' +
    'beside a classroom window in soft daylight. A few worn books, a paper note, ' +
    'a pencil; flat muted blue-grey and warm paper-white palette, wide negative space. ' +
    'Bottom 18% slightly darker for a CSS title overlay, but NO text in the image.',
  r:
    'A vertical 59:86 trading card illustration, R rarity, a night study desk lit by ' +
    'a warm desk lamp: an open book, a tea cup, a pencil, cold blue moonlight mixed with ' +
    'warm lamp yellow. Side lighting, close-up tabletop composition. ' +
    'Bottom 18% slightly darker for a CSS title overlay, but NO text in the image.',
  sr:
    'A vertical 59:86 trading card illustration, SR rarity, a deep echo corridor ' +
    'through a violet archway, floating paper pages and soft light motes, strong ' +
    'perspective and depth. Violet and navy palette with cool rim light. ' +
    'Bottom 18% slightly darker for a CSS title overlay, but NO text in the image.',
  ssr:
    'A vertical 59:86 trading card illustration, SSR rarity, a snow night at a village ' +
    'torii gate, falling snow, a single glowing paper lantern, a light pillar, gold and ' +
    'navy palette with snow white. A tiny white fox-eared girl in a white sailor uniform ' +
    'with crimson-tipped hair may appear small at the lower third (optional, keep her small). ' +
    'Grand scene, cinematic depth. ' +
    'Bottom 18% slightly darker for a CSS title overlay, but NO text in the image.',
};

async function gen(rarity, key) {
  const prompt = `${SCENES[rarity]} ${STYLE}`;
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
    signal: AbortSignal.timeout(240000),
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
  const file = path.join(OUT, `${rarity}.${ext}`);
  fs.writeFileSync(file, buf);
  return { file, bytes: buf.length, isJpeg };
}

async function main() {
  const args = process.argv.slice(2);
  const onlyIdx = args.indexOf('--only');
  const targets = onlyIdx >= 0 ? [args[onlyIdx + 1]] : ['n', 'r', 'sr', 'ssr'].filter(() => args.includes('--all'));

  if (!targets.length) {
    console.error('用法: node scripts/gen-rarity-art.mjs --only <n|r|sr|ssr> | --all');
    process.exit(1);
  }
  for (const t of targets) {
    if (!SCENES[t]) throw new Error(`未知稀有度 ${t}`);
  }

  fs.mkdirSync(OUT, { recursive: true });
  const key = loadKey(API.keyEnv);
  let ok = 0;
  for (const rarity of targets) {
    const t0 = Date.now();
    try {
      const { file, bytes, isJpeg } = await gen(rarity, key);
      ok++;
      console.log(`✓ ${rarity}  ${Date.now() - t0}ms  ${(bytes / 1024).toFixed(0)}KB  ${isJpeg ? 'JPEG' : 'PNG'}  → ${path.relative(ROOT, file)}`);
    } catch (err) {
      console.error(`✗ ${rarity}  失败: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  console.log(`\n完成 ${ok}/${targets.length}；下一步：python scripts/postprocess-card-art.py --batch public/cards/_raw`);
}

main().catch((err) => {
  console.error('脚本异常：', err);
  process.exit(1);
});
