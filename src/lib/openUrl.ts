/**
 * 用系统默认浏览器打开外链。
 *
 * 为什么需要它：Tauri 的 WebView 里 `<a target="_blank">` 默认不会把链接交给系统浏览器
 * （链接看着能点，实际没反应——问名页的 tokendance.space 就是这个问题）。
 * 桌面壳里调 Rust 的 open_external 命令；浏览器开发模式（pnpm dev）退回 window.open。
 */
export async function openExternal(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_external', { url });
    return;
  } catch {
    /* 浏览器里没有这个命令，退回新标签页 */
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
