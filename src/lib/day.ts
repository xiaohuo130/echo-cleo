/**
 * 「今天」的唯一定义。
 *
 * 任务板、抽卡次数、热力图都必须走这里，禁止在组件里各自 new Date()，
 * 否则跨零点时会出现「任务板已经翻篇、抽卡次数还是昨天」的错位。
 */

/** 本地时区的 YYYY-MM-DD，例：2026-10-19 */
export function dayKey(timestamp: number = Date.now()): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 给老存档补 day 用：优先用 createdAt 归日，没有就归今天 */
export function dayKeyOf(timestamp: number | undefined): string {
  return dayKey(typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : Date.now());
}

export function isToday(timestamp: number, today: string = dayKey()): boolean {
  return dayKey(timestamp) === today;
}
