// 卡牌配方 · 生成服务
// 职责只有一件事：把「一个词」变成「一张卡要用的插画」，其余交给前端套配方。
// 密钥从 ~/.dsh/.credentials.yaml 读，绝不进浏览器。
// 运行：node examples/card-recipe/server.mjs  然后打开 http://127.0.0.1:5310

import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, 'out');
const PORT = 5310;

// ---------- 1. 读密钥 ----------
function loadKey(name) {
  const p = join(homedir(), '.dsh', '.credentials.yaml');
  if (!existsSync(p)) return null;
  const text = readFileSync(p, 'utf8');
  const m = text.match(new RegExp(`^\\s*${name}\\s*:\\s*["']?([^"'\\s]+)`, 'm'));
  return m ? m[1] : null;
}

// ---------- 2. 画风配方（与《卡牌工艺配方》§三 保持一致） ----------
const STYLE = [
  'Japanese ink-and-wash picture-book illustration of {SUBJECT}',
  'clean dark indigo ink outlines with rich layered watercolour washes',
  'medium-saturation colours: deep indigo blue, warm ochre yellow, terracotta and muted vermilion',
  'visible tonal depth and soft shading inside the shapes, several overlapping colour layers',
  'warm off-white washi paper background',
  'the subject occupies about 60 percent of the frame, balanced empty space around it',
  'flat simple shapes but clearly coloured, not a line drawing',
  'no harsh cast shadows, no texture noise, no gradients',
  'centred composition, vertical portrait framing',
  'no text, no letters, no people, no frame, no border',
].join(', ');

function buildPrompt(subject) {
  return STYLE.replace('{SUBJECT}', subject);
}

// ---------- 3. 调生图 API ----------
async function generateImage(subject) {
  const key = loadKey('TOKENDANCE_API_KEY');
  if (!key) throw new Error('找不到 TOKENDANCE_API_KEY（~/.dsh/.credentials.yaml）');

  const prompt = buildPrompt(subject);
  const res = await fetch('https://tokendance.space/gateway/v1/images/generations', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: 'seedream-5.0-lite',
      prompt,
      n: 1,
      size: '1600x2400',
      response_format: 'b64_json',
      watermark: false,
    }),
  });

  const text = await res.text();
  if (!res.ok) throw new Error(`生图 API ${res.status}: ${text.slice(0, 300)}`);

  const json = JSON.parse(text);
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) throw new Error(`返回里没有 b64_json：${text.slice(0, 300)}`);

  // 按魔数判断真实格式——seedream 以 response_format:'b64_json' 请求，返回的其实是 JPEG。
  // 存成 .png 会让浏览器 / read_image 都按「扩展名与字节不符」拒读，必须按字节定扩展名。
  const buf = Buffer.from(b64, 'base64');
  const ext = buf[0] === 0xff && buf[1] === 0xd8 ? '.jpg'
    : buf[0] === 0x89 && buf[1] === 0x50 ? '.png'
    : buf.subarray(0, 4).toString('ascii') === 'RIFF' ? '.webp'
    : '.jpg';

  // 按 prompt 哈希落盘，同一个主体重复生成可直接复用
  const hash = createHash('sha1').update(prompt).digest('hex').slice(0, 12);
  await mkdir(OUT_DIR, { recursive: true });
  const file = join(OUT_DIR, `${hash}${ext}`);
  await writeFile(file, buf);
  return { url: `/out/${hash}${ext}`, prompt, bytes: buf.length };
}

// ---------- 4. 极简 HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.mjs': 'text/javascript; charset=utf-8' };

async function serveFile(res, path) {
  try {
    const buf = await readFile(path);
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
    res.end(buf);
  } catch {
    res.writeHead(404).end('not found');
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (req.method === 'POST' && url.pathname === '/api/generate') {
    let body = '';
    for await (const chunk of req) body += chunk;
    try {
      const { subject } = JSON.parse(body || '{}');
      if (!subject || !subject.trim()) throw new Error('subject 不能为空');
      const t0 = Date.now();
      const out = await generateImage(subject.trim());
      console.log(`[gen] ${Date.now() - t0}ms  ${out.url}  ${subject}`);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ...out, promptText: buildPrompt(subject.trim()), ms: Date.now() - t0 }));
    } catch (e) {
      console.error('[gen] 失败:', e.message);
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // 静态：/ → live.html，/card-rarity.css，/out/*.png
  if (url.pathname === '/') return serveFile(res, join(HERE, 'live.html'));
  if (url.pathname === '/card-rarity.css') return serveFile(res, join(HERE, 'card-rarity.css'));
  if (url.pathname.startsWith('/out/')) {
    const name = url.pathname.slice('/out/'.length).replace(/[^a-zA-Z0-9._-]/g, '');
    return serveFile(res, join(OUT_DIR, name));
  }
  res.writeHead(404).end('not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`卡牌配方演示台  http://127.0.0.1:${PORT}`);
  console.log(loadKey('TOKENDANCE_API_KEY') ? '密钥已读到' : '⚠ 没读到 TOKENDANCE_API_KEY');
});
