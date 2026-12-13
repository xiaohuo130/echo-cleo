/**
 * 英语角：浇水与形态推进（纯函数，规则真源 = 决策记录 D32）。
 *
 * 口径（别再按旧文档做）：
 *   · 抽到的卡是 `seed`，**不算一次浇水**；
 *   · 浇 1 次 → `sprout`、2 次 → `bud`、3 次 → `bloom`（三次浇水定形）；
 *   · 每张卡**每天最多浇 1 次**，任何渠道都不能突破（按本地日期算，跨 0 点算新的一天）；
 *   · 浇完**立刻**升阶，不等第二天；
 *   · `bloom` 之后再按一次「收获」，产出一件道具，田垄里的位置腾出来；
 *   · `1/3/7/21` 天只在 `bloom` **之后**的复习排期里出现，不是浇水次数。
 *
 * 这些函数不碰 localStorage、不碰 React，存储层（garden.ts / draw.ts）自己调。
 */
import type { Stage, WordCard } from '../../types';

/** 浇几次水到 bloom（seed 不算） */
export const WATER_TO_BLOOM = 3;
/** 答错后多久重来（分钟） */
export const RETRY_MINUTES = 10;
/** bloom 之后的复习间隔（天），只用于排期，不推进形态 */
export const REVIEW_INTERVALS_DAYS = [1, 3, 7, 21] as const;

const STAGE_BY_WATER: readonly Stage[] = ['seed', 'sprout', 'bud', 'bloom'];

/** 本地日期键 YYYY-MM-DD（按用户所在时区，不按 UTC） */
export function localDay(ts: number = Date.now()): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 浇水次数 → 形态：0 seed / 1 sprout / 2 bud / >=3 bloom */
export function stageFor(waterCount: number): Stage {
  const i = Math.max(0, Math.min(WATER_TO_BLOOM, Math.floor(waterCount || 0)));
  return STAGE_BY_WATER[i];
}

/** 兼容旧签名：D32 起「显示上一形态」已废，直接返回当前形态 */
export function visibleStage(waterCount: number): Stage {
  return stageFor(waterCount);
}

type WaterState = Pick<WordCard, 'waterCount' | 'lastWateredAt'>;

/** 这张卡今天能不能浇：已开花 / 今天浇过的都不行 */
export function canWaterCardToday(card: WaterState, today: string = localDay()): boolean {
  if ((card.waterCount ?? 0) >= WATER_TO_BLOOM) return false;
  if (!card.lastWateredAt) return true;
  return localDay(card.lastWateredAt) !== today;
}

/** 同一张卡每天最多一次的理由文案 */
export function waterBlockedReason(card: WaterState, today: string = localDay()): string {
  if ((card.waterCount ?? 0) >= WATER_TO_BLOOM) return '已经开花了，去收获吧';
  if (canWaterCardToday(card, today)) return '';
  return '今天已经浇过了，明天再来';
}

/** 浇一次水：次数 +1、记时间、立刻升阶。调用前先用 canWaterCardToday 把关。 */
export function waterCard(card: WordCard, now: number = Date.now()): WordCard {
  const waterCount = Math.min(WATER_TO_BLOOM, (card.waterCount ?? 0) + 1);
  return {
    ...card,
    waterCount,
    lastWateredAt: now,
    stage: stageFor(waterCount),
  };
}

/** 浇满三次、还没收获的卡 */
export function canHarvest(card: WordCard): boolean {
  return (card.waterCount ?? 0) >= WATER_TO_BLOOM && card.stage === 'bloom' && !card.harvestedAt;
}

/** 还差几次浇水开花 */
export function waterRemaining(card: WordCard): number {
  return Math.max(0, WATER_TO_BLOOM - (card.waterCount ?? 0));
}

/** bloom 之后第 round 次复习的间隔（天）；round 从 1 起，超出就取最后一档 */
export function reviewIntervalDays(round: number): number {
  const i = Math.max(0, Math.min(REVIEW_INTERVALS_DAYS.length - 1, Math.floor(round) - 1));
  return REVIEW_INTERVALS_DAYS[i];
}

/** 下一次复习时间：只在开花后才有意义 */
export function nextReviewAt(waterCount: number, from: number): number | null {
  if (waterCount < WATER_TO_BLOOM) return null;
  return from + reviewIntervalDays(1) * 86400000;
}

/** 到期该复习了吗 */
export function isDue(card: Pick<WordCard, 'nextReviewAt'>, now: number = Date.now()): boolean {
  return card.nextReviewAt != null && card.nextReviewAt <= now;
}

/** 答错：10 分钟后重来 */
export function retryAt(now: number = Date.now()): number {
  return now + RETRY_MINUTES * 60000;
}

/** 答对一次（学习/复习通用）：只加 learnCount，不推进形态 */
export function applyCorrect(card: WordCard, now: number = Date.now()): WordCard {
  return {
    ...card,
    learnCount: (card.learnCount ?? 0) + 1,
    nextReviewAt: isDue(card, now) ? nextReviewAt(card.waterCount, now) : card.nextReviewAt,
  };
}

/** 答错：进错题本由调用方处理，这里排 10 分钟后的重来，并累计错次（自主学习用） */
export function applyWrong(card: WordCard, now: number = Date.now()): WordCard {
  return {
    ...card,
    nextReviewAt: retryAt(now),
    wrongCount: (card.wrongCount ?? 0) + 1,
    lastWrongAt: now,
  };
}

/** 最近 days 天内答错过的卡（自主学习「复习答错的卡」用；没答错记录的老卡不算） */
export function wrongWithin(card: WordCard, days: number = 7, now: number = Date.now()): boolean {
  if (!card.lastWrongAt) return false;
  return card.lastWrongAt >= now - days * 86400000;
}

/** 下次浇水是「学习」还是「复习」：learnCount < 3 → 学习，否则复习 */
export function nextAction(card: Pick<WordCard, 'learnCount'>): 'learn' | 'review' {
  return (card.learnCount ?? 0) >= 3 ? 'review' : 'learn';
}
