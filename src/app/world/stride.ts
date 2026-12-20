import { COMPASS, type Facing } from './scene';
import { stepPhase, stopFrame, walkFrame } from './frames';

/** 只控制画出来的姿态，不能写人物坐标。方向键松开时鞋底立刻停在当前落点。 */
export function createStride(heading: Facing) {
  return {
    heading, goal: heading, intent: heading, edgeMs: 0, turnMs: 0, step: 1, moving: false, fast: false,
    traveled: 0, gearMs: 0, settleMs: 0,
  };
}

export type Stride = ReturnType<typeof createStride>;

export function resetStride(s: Stride, heading: Facing) {
  Object.assign(s, createStride(heading));
}

function turn(s: Stride, target: Facing, ms: number) {
  if (s.goal !== target) {
    s.goal = target;
    s.turnMs = 0;
    s.edgeMs = 0;
  }
  if (s.heading === target) return;
  // 新方向立即迈出第一步。正反向切换经由侧身，每 34 毫秒转八分之一圈。
  s.turnMs -= ms;
  while (s.turnMs <= 0 && s.heading !== target) {
    const from = COMPASS.indexOf(s.heading);
    const delta = (COMPASS.indexOf(target) - from + 8) % 8;
    const clockwise = delta < 4 || (delta === 4 && from < 4);
    s.heading = COMPASS[(from + (clockwise ? 1 : 7)) % 8];
    s.turnMs += 34;
  }
}

/** 走跑换档在换脚时完成。只在实际走开过一段距离后才收步，避免轻点和顶墙抖腿。 */
export function advanceStride(s: Stride, target: Facing, distance: number, fast: boolean,
  ms: number, reduced: boolean, intent: Facing = target) {
  const moving = distance > 0;
  // 保持同一个按键绕过圆角时，忽略极短的方向毛刺。用户换键、起步或停步立即响应。
  const alongEdge = moving && s.moving && intent === s.intent && s.goal === s.heading && target !== s.goal;
  s.intent = intent;
  s.edgeMs = alongEdge ? s.edgeMs + ms : 0;
  if (reduced) {
    s.heading = s.goal = target;
    s.turnMs = s.settleMs = 0;
  } else {
    turn(s, alongEdge && s.edgeMs < 36 ? s.goal : target, ms);
  }
  if (moving) {
    if (!s.moving) {
      if (!s.settleMs) s.step = 1;
      s.traveled = 0;
      s.gearMs = 0;
      s.fast = false;
    }
    s.settleMs = 0;
    s.traveled += distance;
    const last = Math.floor(s.step);
    s.step = stepPhase(s.step, distance, fast);
    s.gearMs = fast === s.fast ? 0 : s.gearMs + ms;
    if (reduced || Math.floor(s.step) !== last || s.gearMs >= 60) {
      s.fast = fast;
      s.gearMs = 0;
    }
  } else {
    if (!reduced && s.moving && s.traveled >= 10) {
      s.settleMs = s.fast && s.traveled >= 30 ? 116 : 64;
    }
    s.settleMs = Math.max(0, s.settleMs - ms);
    s.fast = false;
  }
  s.moving = moving;
  return s.heading !== target || s.settleMs > 0;
}

export function strideFrame(s: Stride) {
  if (s.heading !== s.goal) return walkFrame(s.heading, false, 0, false);
  return s.settleMs ? stopFrame(s.heading, s.settleMs > 64, s.step) :
    walkFrame(s.heading, s.moving, s.step, s.fast);
}
