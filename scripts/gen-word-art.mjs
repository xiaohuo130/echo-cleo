/**
 * 一卡一图：给 CARD_POOL 里的每个词生成专属插画（和纸淡彩、物件特写、图内无字）。
 *
 * 用法：
 *   node scripts/gen-word-art.mjs             缺图补齐
 *   node scripts/gen-word-art.mjs cat lamp    只生成指定词
 *
 * 产物：public/cards/art/w-<slug>.jpg
 *
 * 硬约束（来自 .dsh 记忆实测）：
 * - 模型只能 seedream-5.0-lite；size 面积需 >= 3,686,400，1600x2400 刚好；
 * - 返回 b64 实为 JPEG（FF D8），按魔数定扩展名；
 * - prompt 只写视觉描述，绝不出文字（图内无字是项目硬规则）；
 * - 画风：和纸淡彩（暖棕细线 + 低保和淡彩 + 米色和纸底），不是像素风、不是水墨。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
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

/** 每个词画什么：只描述物件本身，加一点场景，不加任何文字 */
const SUBJECTS = {
  desk: 'a small wooden writing desk with an open book and a pencil, seen from a slight angle',
  lamp: 'a small table lamp with a warm paper shade, glowing softly on a desk at dusk',
  seed: 'a single small seed resting in a little hollow of dark soil, two tiny green shoots beside it',
  cup: 'a round ceramic teacup with pale steam rising, on a woven mat',
  rain: 'thin rain falling over a quiet courtyard, ripples in a stone basin',
  window: 'a wooden window with light coming through, a potted plant on the sill',
  notebook: 'a cloth-bound notebook lying open with a pencil beside it on a desk',
  pencil: 'a short wooden pencil with a sharpened tip, resting on a sheet of paper',
  bread: 'a round loaf of freshly baked bread on a wooden board, one slice cut',
  note: 'a small folded paper note held by a wooden clip on a bulletin board',
  corridor: 'a long quiet wooden corridor with paper doors and soft daylight at the far end',
  bookshelf: 'a wooden bookshelf filled with old cloth-bound books, warm dim light',
  garden: 'a small walled garden with tomato plants and a watering can, morning light',
  kettle: 'a round iron kettle on a stove with gentle steam curling upward',
  lantern: 'a paper lantern hanging by a wooden gate, glowing warm at night',
  pillow: 'a soft cotton pillow on a folded quilt, morning sunlight across it',
  umbrella: 'a closed paper umbrella leaning against a wall beside a pair of shoes',
  'first-snow': 'the first snow of winter falling over a small stone lantern and bare branches',
  tide: 'gentle sea waves at the tide line on wet sand, foam spreading thin',
  echo: 'an empty tatami room with a single hanging bell, faint ripples in the air',
  compass: 'a small brass compass resting on an old paper map',
  firefly: 'a single firefly glowing above tall grass at night, soft golden light',
  starfall: 'many streaks of falling stars over a dark hillside and a tiny house window',
  homecoming: 'a warm lit doorway at dusk with a pair of shoes left outside, path leading home',
};

/** 和纸淡彩：暖棕细线 + 低保和淡彩 + 米色和纸底，竖版卡面 */
const STYLE =
  'Washi-tinted picture-book watercolor illustration, warm brown thin outlines, ' +
  'low saturation muted palette of olive, terracotta, sakura pink, grey-blue and cream, ' +
  'soft paper grain, large area of warm beige washi paper as background, ' +
  'simple centered composition with generous empty paper margins, calm quiet mood, ' +
  'absolutely no text, no letters, no numbers, no words, no watermark, no logo, no frame.';

const slug = (word) => word.trim().toLowerCase().replace(/\s+/g, '-');
const outPath = (word) => path.join(ART_DIR, `w-${slug(word)}.jpg`);

async function genOne(word) {
  const subject = SUBJECTS[slug(word)] ?? SUBJECTS[word];
  if (!subject) throw new Error(`没有 ${word} 的画面描述`);
  const key = loadKey(API.keyEnv);
  const res = await fetch(`${API.base}/images/generations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: API.model,
      prompt: `${subject}. ${STYLE}`,
      n: 1,
      size: API.size,
      response_format: 'b64_json',
      watermark: false,
    }),
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  const data = await res.json();
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) throw new Error('响应里没有 b64_json');
  const buf = Buffer.from(b64, 'base64');
  fs.mkdirSync(ART_DIR, { recursive: true });
  fs.writeFileSync(outPath(word), buf);
  return buf.length;
}

async function main() {
  const want = process.argv.slice(2).filter((a) => !a.startsWith('-'));
  const words = Object.keys(SUBJECTS).map((s) => s.replace(/-/g, ' ')).filter((w) => !want.length || want.includes(w));
  let ok = 0;
  let fail = 0;
  for (const word of words) {
    const file = outPath(word);
    if (!want.length && fs.existsSync(file) && fs.statSync(file).size > 100_000) {
      console.log(`skip ${word}（已有）`);
      continue;
    }
    process.stdout.write(`gen ${word} ... `);
    try {
      const bytes = await genOne(word);
      console.log(`ok ${(bytes / 1024).toFixed(0)}KB`);
      ok++;
    } catch (err) {
      console.log(`FAIL ${err.message}`);
      fail++;
    }
  }
  console.log(`\n完成：${ok} 张成功，${fail} 张失败`);
  if (fail > 0) process.exitCode = 1;
}

main();
