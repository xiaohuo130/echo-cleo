/** 以鞋底中点为位置的 2D 地图。坐标与原画、碰撞数据、相机共用。 */
export const W = 1448;
export const H = 1086;
export type WorldScene = 'court' | 'village' | 'room';
export type EntryGate = 'home' | 'west' | 'north';
export const COMPASS = ['up', 'upRight', 'right', 'downRight', 'down', 'downLeft', 'left', 'upLeft'] as const;
export type Facing = typeof COMPASS[number];
export type FishPhase = 'idle' | 'waiting' | 'bite';
export interface Position { x: number; y: number }
export interface Player extends Position { facing: Facing }
export interface SavedPos extends Player { scene: WorldScene }
export type Point = readonly [number, number];
export type Polygon = readonly Point[];
export interface Bounds { left: number; top: number; right: number; bottom: number }

export const GROUNDS: Record<WorldScene, string> = {
  court: '/assets/farm/farm-empty.jpg',
  village: '/assets/town-village.jpg',
  room: '/assets/town-interior.jpg',
};

export const RESIDENTS = [
  { key: 'shop', x: 356, y: 480, label: '商店', radius: 48 },
  { key: 'workshop', x: 1101, y: 485, label: '木匠', radius: 58 },
  { key: 'library', x: 627, y: 380, label: '图书馆', radius: 48 },
  // 报社门前的横路一直通到台阶。让时报员站在门的左侧，脚下留出通道。
  { key: 'collection', x: 934, y: 1003, label: '时报员', radius: 58 },
  { key: 'tea', x: 570, y: 912, label: '听说先生', radius: 58 },
] as const;

export const FIELD_LEFT = 70;
export const COL_WIDTH = 104;
export const ROW_EDGES = [565, 653, 739, 826, 918, 1008];
export const COURT_PLOT_CENTERS: Position[] = [610, 696, 781, 871, 964].flatMap(y =>
  Array.from({ length: 5 }, (_, i) => ({ x: FIELD_LEFT + (i + .5) * COL_WIDTH, y })),
);

export function courtPlotAt(x: number, y: number): number {
  const col = Math.floor((x - FIELD_LEFT) / COL_WIDTH);
  if (col < 0 || col >= 5 || y < ROW_EDGES[0]) return -1;
  const bottom = ROW_EDGES.findIndex(edge => y < edge);
  return bottom < 1 ? -1 : (bottom - 1) * 5 + col;
}

export function arrival(scene: WorldScene, from: EntryGate = 'home'): Player {
  if (scene === 'room') return { x: 723, y: 866, facing: 'up' };
  if (scene === 'village') return from === 'west'
    ? { x: 145, y: 680, facing: 'right' } : { x: 670, y: 670, facing: 'down' };
  return from === 'west' ? { x: 1310, y: 523, facing: 'left' }
    : { x: 257, y: 499, facing: 'down' };
}

const POSITION_KEY = 'cleo.home.pos.v1';

export function readHomePos(): SavedPos | null {
  try {
    const raw = localStorage.getItem(POSITION_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<SavedPos> | null;
    if (!v || typeof v.x !== 'number' || typeof v.y !== 'number' ||
        !Number.isFinite(v.x) || !Number.isFinite(v.y)) return null;
    if (v.scene !== 'court' && v.scene !== 'village' && v.scene !== 'room') return null;
    const facing = v.facing && COMPASS.includes(v.facing) ? v.facing : 'down';
    return { scene: v.scene, x: v.x, y: v.y, facing };
  } catch {
    return null;
  }
}

export function writeHomePos(scene: WorldScene, { x, y, facing }: Player) {
  try {
    localStorage.setItem(POSITION_KEY, JSON.stringify({ scene, x, y, facing }));
  } catch {
    // 隐私模式或配额不足不影响移动。
  }
}

export function boundsOf(points: Polygon): Bounds {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

export function rect(l: number, t: number, r: number, b: number): Polygon {
  return [[l, t], [r, t], [r, b], [l, b]];
}

export function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}
