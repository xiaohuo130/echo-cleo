











export type PresetAvatar = { id: string; label: string; img?: string; text?: string };

export const PRESET_AVATARS: PresetAvatar[] = [
  { id: 'cleo', label: '可莉欧', img: '/companion/cleo.png' },
  { id: 'seal', label: '印章', text: '回' },
  { id: 'ink', label: '文字', text: '你' },
];

const KEY = 'echo.avatar';
const DEFAULT_SRC = '/companion/cleo.png';
export const MORE_AVATARS: PresetAvatar[] = [
  PRESET_AVATARS[0],
  { id: 'qcleo', label: '原版 Q 版', img: '/assets/avatar-cleo.jpg' },
  ...PRESET_AVATARS.slice(1),
];

/** 当前头像的原始值：预设 id 或 dataURL；没设过返回 'cleo'。 */
export function readAvatar(): string {
  try {
    return localStorage.getItem(KEY) || 'cleo';
  } catch {
    return 'cleo';
  }
}

/** 写头像；localStorage 满/被禁用时静默失败，不打断首屏。 */
export function writeAvatar(value: string) {
  try {
    localStorage.setItem(KEY, value);
    window.dispatchEvent(new Event('echo:avatar'));
  } catch {
    /* 存不下就算了，界面上当前这次仍然生效 */
  }
}

/** 头像值 → <img> 能用的地址（自定义 dataURL 直接用，预设映射到内置图）。 */
export function avatarImage(value: string): string {
  if (value && value.startsWith('data:')) return value;
  const p = MORE_AVATARS.find((a) => a.id === value);
  if (p?.text) {
    const color = p.id === 'seal' ? '#ad3428' : '#274d54';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><circle cx="40" cy="40" r="40" fill="${color}"/><text text-anchor="middle" x="40" y="55" font-size="44" font-family="KaiTi,serif" fill="#fff9ed">${p.text}</text></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }
  return p?.img || DEFAULT_SRC;
}

/** 头像值 → 文字（seal / ink 这类纯文字头像用）。 */
export function avatarText(value: string): string {
  return PRESET_AVATARS.find((a) => a.id === value)?.text || '';
}

/** 把用户选的文件居中裁成正方形、缩到 256px，转成 JPEG dataURL。 */
export function fileToAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('不是图片文件'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('这个环境不能处理图片');
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('图片处理失败'));
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('这张图读不出来'));
    };
    img.src = url;
  });
}
