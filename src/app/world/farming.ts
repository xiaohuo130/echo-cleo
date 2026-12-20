import { COURT_PLOT_CENTERS, type Player } from './scene';
import type { FarmKind } from './frames';
import type { Farming } from './actor';
import { move } from './collision';
import { motionFacing, WALK_SPEED } from './motion';

export interface FarmJob extends Farming {
  slot: number;
  standX: number;
  standY: number;
  approaching: boolean;
  committed: boolean;
}

/** 走到所选田格内离自己更近的那侧。壶嘴、手和作物根部使用同一组坐标。 */
export function beginJob(kind: FarmKind, slot: number, player: Player): FarmJob {
  const plot = COURT_PLOT_CENTERS[slot];
  const left = player.x > plot.x || (player.x === plot.x &&
    (player.facing === 'left' || player.facing === 'upLeft' || player.facing === 'downLeft'));
  const offset = kind === 'water' ? 42 : 29;
  return {
    kind, slot, plot, elapsed: 0, side: left ? 'left' : 'right',
    standX: plot.x + (left ? offset : -offset), standY: plot.y + 2,
    approaching: true, committed: kind === 'plant',
  };
}

export function stepJob(job: FarmJob, player: Player, seconds: number, reduced: boolean) {
  let distance = 0;
  if (job.approaching && !reduced) {
    const dx = job.standX - player.x, dy = job.standY - player.y;
    const remaining = Math.hypot(dx, dy);
    if (remaining > .1) {
      const fraction = Math.min(1, seconds * WALK_SPEED / remaining);
      distance = move('court', player, dx * fraction, dy * fraction);
      // 贴近作物时面向田格挪半步，避免刚走到位又瞬间转身。
      player.facing = remaining < 16 ? job.side : motionFacing(dx, dy, player.facing);
      if (fraction < 1 && (distance > 0 || !seconds)) return { distance, commit: false, done: false };
    }
  }
  job.approaching = false;
  player.facing = job.side;
  job.elapsed += seconds * 1000;
  const end = job.kind === 'harvest' ? 860 : job.kind === 'water' ? 735 : 645;
  const commit = !job.committed && (reduced || job.elapsed >= (job.kind === 'harvest' ? 340 : end));
  if (commit) job.committed = true;
  return { distance, commit, done: reduced || job.elapsed >= end };
}
