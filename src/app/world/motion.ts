import { clamp, H, W, type Facing, type Player, type Position, type WorldScene } from './scene';
import { move } from './collision';

export const DIRECTIONS = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
export const WALK_SPEED = 220;
export const FAST_SPEED = 312;
export const BODY_HEIGHT = 104;

export function bodyScale(scene: WorldScene) {
  return scene === 'room' ? 2.2 : 1;
}

export function inputVector(keys: Set<string>) {
  return {
    x: Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft')),
    y: Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup')),
  };
}

/** 斜坡和圆角上，进入和离开斜向的角度略有差别，避免在相邻两帧反复转头。 */
export function motionFacing(x: number, y: number, previous: Facing): Facing {
  const ax = Math.abs(x), ay = Math.abs(y);
  if (!ax && !ay) return previous;
  const across = y > 0 ? (x > 0 ? 'downRight' : 'downLeft') : (x > 0 ? 'upRight' : 'upLeft');
  if (Math.min(ax, ay) > Math.max(ax, ay) * (previous === across ? .34 : .5)) return across;
  if (ax > ay) return x > 0 ? 'right' : 'left';
  return y > 0 ? 'down' : 'up';
}

/** 以实际行程驱动步相。贴墙只走了一半，就只累加那一半。 */
export function walk(scene: WorldScene, p: Player, input: Position, fast: boolean, seconds: number) {
  const length = Math.hypot(input.x, input.y);
  if (!length || seconds <= 0) return 0;
  const stride = (fast ? FAST_SPEED : WALK_SPEED) * seconds / length;
  const oldX = p.x, oldY = p.y;
  const travel = move(scene, p, input.x * stride, input.y * stride);
  p.facing = travel > .1 ? motionFacing(p.x - oldX, p.y - oldY, p.facing)
    : motionFacing(input.x, input.y, p.facing);
  return travel;
}

export interface View extends Position { scale: number }
export interface Viewport { width: number; height: number }

/** 室内整图居中。室外限制在地图内，微小位移留在镜头的自由区内。 */
export function viewAt(scene: WorldScene, player: Position, size: Viewport, previous?: View, elapsed = 0): View {
  const { width, height } = size;
  if (scene === 'room') {
    const scale = Math.min(width / W, height / H);
    return { x: (width - W * scale) / 2, y: (height - H * scale) / 2, scale };
  }
  const scale = Math.max(1, width / W, height / H);
  function axis(focus: number, span: number, world: number, before: number | undefined) {
    const centered = span / 2 - focus * scale;
    const limit = Math.min(0, span - world * scale);
    if (before === undefined) return clamp(centered, limit, 0);
    const band = Math.min(20, span * .04);
    const target = clamp(clamp(before, centered - band, centered + band), limit, 0);
    const diff = target - before;
    return Math.abs(diff) < .15 ? target : before + diff * (1 - Math.exp(-13 * elapsed));
  }
  return {
    x: axis(player.x, width, W, previous?.x),
    y: axis(player.y - 35, height, H, previous?.y),
    scale,
  };
}
