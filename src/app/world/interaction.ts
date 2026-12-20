import { courtPlotAt, RESIDENTS, type Facing, type Position, type WorldScene } from './scene';
import { onDock, type Kind } from './terrain';
import { motionFacing } from './motion';

export type Resident = typeof RESIDENTS[number]['key'];
export type Spot =
  | { kind: Resident | 'storage' | 'house' | 'travel' | 'fish' | 'leave' | 'review' | 'album' | 'rest'; label: string }
  | { kind: 'farm'; slot: number; label: string; watered: boolean };

export interface Crops {
  farmStages?: readonly (string | null)[];
  farmWatered?: readonly boolean[];
}

export function lookAt(spot: Spot, player: Position): Facing | null {
  const person = RESIDENTS.find(npc => npc.key === spot.kind);
  if (person) {
    const dx = person.x - player.x, dy = person.y - player.y;
    return motionFacing(dx, dy, 'down');
  }
  switch (spot.kind) {
    case 'review': return player.x < 136 ? 'right' : 'up';
    case 'house': case 'album': case 'storage': return 'up';
    case 'leave': return 'down';
    case 'fish': return 'right';
    case 'rest': return player.x < 1016 ? 'right' : player.x > 1320 ? 'left' : 'up';
    default: return null;
  }
}

/** 按 E 和显示提示走同一条判定，房屋背面、栈桥岸边均不会隔墙触发。 */
export function targetAt(scene: WorldScene, { x, y }: Position, crops: Crops = {}): Spot | null {
  if (scene === 'room') {
    if (x >= 588 && x <= 861 && y >= 916) return { kind: 'leave', label: '回到庭院' };
    if (x <= 507 && y < 646 && (x >= 133 || y <= 574)) return { kind: 'review', label: '复习词卡' };
    if (x >= 508 && x <= 899 && y < 625) return { kind: 'album', label: '看看卡册' };
    if ((x > 920 && (y > 530 || x > 1320) && y < 708) || (x > 982 && y >= 708 && y < 788)) {
      return { kind: 'rest', label: '睡一会儿' };
    }
    return null;
  }
  if (scene === 'village') {
    if (x <= 101 && y >= 637 && y <= 703) return { kind: 'travel', label: '沿西路回家' };
    for (const npc of RESIDENTS) {
      if ((npc.x - x) ** 2 + (npc.y - y) ** 2 < npc.radius ** 2) return { kind: npc.key, label: npc.label };
    }
    // 邮筒东侧的小屋。门在图上偏左，门前的窄路和台阶均可使用。
    if (x >= 973 && x <= 1184 && y >= 714 && y <= 803) return { kind: 'storage', label: '储物房' };
    return null;
  }
  if (x >= 192 && x <= 322 && y >= 406 && y <= 492) return { kind: 'house', label: '进屋' };
  if (x >= 1350 && y >= 475 && y <= 566) return { kind: 'travel', label: '沿小路进村' };
  if (onDock(x, y) && y <= 409) return { kind: 'fish', label: '下竿钓鱼' };
  const slot = courtPlotAt(x, y);
  if (slot < 0) return null;
  const stage = crops.farmStages?.[slot];
  const watered = !!stage && stage !== 'bloom' && !!crops.farmWatered?.[slot];
  return {
    kind: 'farm', slot, watered,
    label: !stage ? '种卡' : stage === 'bloom' ? '收获' : watered ? '今天浇过了，明天再来' : '浇水',
  };
}

/** 只有实际顶到障碍才给方向指引。普通花草与村民无需反复提示。 */
export function routeTip(scene: WorldScene, p: Position, kind: Kind | null) {
  if (scene === 'room') {
    if (p.y > 886 && p.x < 588) return '向右走到门垫，再往下出屋';
    if (p.y > 886 && p.x > 861) return '向左走到门垫，再往下出屋';
    if (p.y > 886) return '从下方的门垫出屋';
    return '';
  }
  if (scene === 'court') {
    if (kind === 'water' && onDock(p.x,p.y)) return '沿木板往上，到桥头下竿';
    if (kind === 'water' || (kind === 'plant' && p.x > 424 && p.y < 527)) return '从池塘南边的木栈桥下竿';
    if (kind === 'fence') {
      if (p.y < 534) return '先往右绕过木桩，再往下找踏脚石';
      if (p.y > 1034) return '先往右绕过栏角，再往上找踏脚石';
      if (p.x < 576) return '田地的入口在右侧，两块踏脚石旁';
      return p.y < 820 ? '沿围栏往下，到踏脚石处进出' : '沿围栏往上，到踏脚石处进出';
    }
    if (kind === 'house') return '从屋子下方的拱门进屋';
    if (kind === 'edge') return '沿池塘下方的小路往右进村';
  }
  if (scene === 'village') {
    if (kind === 'edge') return '沿广场左边的小路回家';
    if (kind === 'house' && p.y >= 810 && p.y <= 826 && p.x >= 893 && p.x <= 1223) {
      return p.x < 1058 ? '沿屋后往左，绕到报社门前' : '沿屋后往右，绕到报社门前';
    }
    if (kind === 'house' && p.x > 960 && p.y > 535 && p.y < 795) return '储物房的门在屋子左下方';
  }
  return '';
}
