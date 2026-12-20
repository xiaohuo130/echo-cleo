import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 每次构建都把版本号与构建时刻打进前端，设置页据此显示「装的是哪一版」。
// 之前关于页把 v0.1 写死在代码里，重打包后看起来永远没更新。
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};
const buildStamp = new Date().toLocaleString('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour12: false,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

// 端口固定 1420：与 Tauri 的 devUrl 保持一致，桌面壳接上后不用再改配置。
export default defineConfig({
  plugins: [react(), {
    name: 'local-timetable-cmaps',
    apply: 'build',
    // 中文教务 PDF 常用内置 CMap。按原名随桌面包发布，导入不访问 CDN。
    buildStart() {
      const dir = new URL('./node_modules/pdfjs-dist/cmaps/', import.meta.url);
      for (const name of readdirSync(dir)) {
        if (name === 'LICENSE' || name.endsWith('.bcmap')) {
          this.emitFile({ type: 'asset', fileName: 'pdf-cmaps/' + name, source: readFileSync(new URL(name, dir)) });
        }
      }
      for (const pkg of ['pdfjs-dist', 'fflate']) {
        this.emitFile({ type: 'asset', fileName: 'licenses/' + pkg + '.txt',
          source: readFileSync(new URL('./node_modules/' + pkg + '/LICENSE', import.meta.url)) });
      }
    },
  }],
  build: {
    rollupOptions: { input: ['index.html', 'companion.html'] },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_BUILD__: JSON.stringify(buildStamp),
  },
  server: {
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
    watch: {
      // 三个已经踩过的坑，一并挡在监视器之外：
      // 1. 编辑器/工具做原子写会在 src 里落 `.xxx.tmpdir/` 临时目录；
      // 2. Tauri 的 src-tauri/target 是 cargo 产物（近 1 GB、含被占用的 exe）；
      // 3. node_modules / dist 本来就不需要 HMR。
      // 任一个被 chokidar 撞上锁定文件都会抛 EBUSY，并直接杀掉整个 dev server。
      ignored: [
        '**/src-tauri/**',
        '**/node_modules/**',
        '**/dist/**',
        '**/.git/**',
        '**/*.tmpdir/**',
        '**/*.tmp',
        '**/*.bak-*',
      ],
      // Windows 上原生事件回调偶发锁冲突，改用轮询最稳（本项目文件量小，代价可忽略）
      usePolling: true,
      interval: 400,
    },
  },
});
