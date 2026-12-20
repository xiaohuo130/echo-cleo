/** node scripts/export-world-map.mjs <输出.html>。导出离线检查页，不改动桌面应用和存档。 */
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const base = fileURLToPath(new URL('../', import.meta.url));
const root = fileURLToPath(new URL('./world-map/', import.meta.url));
const target = process.argv[2];
if (!target || !/\.html$/i.test(target)) throw Error('请指定检查页的 .html 输出路径。');
if (resolve(target) === resolve(root,'index.html') || resolve(target) === resolve(base,'index.html')) {
  throw Error('检查页请单独输出，不能覆盖源页面。');
}

// 原画在脚本打包完成后放入 HTML，避免把几兆的图像数据送给压缩器。
async function embedArt() {
  const dir = resolve(base, 'public/assets');
  const names = ['farm/farm-empty.jpg', 'town-village.jpg', 'town-interior.jpg',
    ...(await readdir(dir)).filter(f => /^town-npc-(shop|workshop|tea|library|collection)\.png$/.test(f))];
  const files = await Promise.all(names.map(async n => {
    const mime = n.endsWith('.png') ? 'png' : 'jpeg';
    const src = (await readFile(resolve(dir,n))).toString('base64');
    return ['/assets/' + n, 'data:image/' + mime + ';base64,' + src];
  }));
  return JSON.stringify(Object.fromEntries(files));
}

const [template, pkg, images, result] = await Promise.all([
  readFile(resolve(root, 'index.html'), 'utf8'),
  readFile(resolve(base, 'package.json'), 'utf8'),
  embedArt(),
  build({
    root: base, configFile: false, publicDir: false, logLevel: 'error',
    build: {
      write: false, target: 'es2022', minify: 'esbuild',
      lib: { entry: resolve(root, 'main.js'), name: 'EchoWorldMap', formats: ['iife'] },
    },
  }),
]);
const output = (Array.isArray(result) ? result[0] : result).output;
const code = output.find(file => file.type === 'chunk' && file.isEntry)?.code;
if (!code || output.length !== 1) throw Error('检查页应只有一段自包含的脚本。');
const html = template.replace('@@VERSION', JSON.parse(pkg).version)
  .replace('<!-- SCRIPT -->', () => '<script>const worldArt=' + images + ';\n' + code.replace(/<\/script/gi, '<\\/script') + '</script>');
await mkdir(dirname(resolve(target)), { recursive: true });
await writeFile(resolve(target), html, 'utf8');
console.log('已导出 ' + resolve(target));
