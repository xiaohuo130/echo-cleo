import { arrival, boundsOf, clamp, H, W, type EntryGate, type Player, type Polygon, type SavedPos, type WorldScene } from './scene';
import { onDock, terrain, type Kind } from './terrain';

/** 128 像素分桶，按占地的包围盒编入。帧内只检查脚边的几件物品。 */
const TILE = 128;
const COLS = Math.ceil(W / TILE);

function indexScene(scene: WorldScene) {
  const shapes = terrain[scene].map(({ kind, foot, padding }) => {
    const r = padding ?? (scene === 'room' ? 24 : 10);
    const box = boundsOf(foot);
    return {
      kind, foot, limit: r * r,
      left: box.left - r, right: box.right + r, top: box.top - r, bottom: box.bottom + r,
    };
  });
  const buckets = Array.from({ length: COLS * Math.ceil(H / TILE) }, (): typeof shapes => []);
  for (const shape of shapes) {
    const minX = Math.max(0, Math.floor(shape.left / TILE));
    const minY = Math.max(0, Math.floor(shape.top / TILE));
    for (let j = minY; j * TILE <= Math.min(H, shape.bottom); j++) {
      for (let i = minX; i * TILE <= Math.min(W, shape.right); i++) buckets[j * COLS + i].push(shape);
    }
  }
  return buckets;
}

const regions = { court: indexScene('court'), village: indexScene('village'), room: indexScene('room') };

/** 射线判内与脚印到线段的距离合并到一次遍历。支持凹多边形及零长边。 */
function touches(x: number, y: number, polygon: Polygon, radius2: number) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const ax = polygon[j][0], ay = polygon[j][1];
    const bx = polygon[i][0], by = polygon[i][1];
    const dx = bx - ax, dy = by - ay;
    if ((ay > y) !== (by > y) && (x - ax) < dx * (y - ay) / dy) inside = !inside;
    const vx = x - ax, vy = y - ay;
    const t = clamp((vx * dx + vy * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const u = vx - dx * t, v = vy - dy * t;
    if (u * u + v * v < radius2) return true;
  }
  return inside;
}

function hitAt(scene: WorldScene, x: number, y: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 'edge';
  if (scene === 'room') {
    if (x < 96 || x > 1350 || y < 465 || y > 1040) return 'edge';
  } else if (scene === 'village') {
    if (x < 19 || (x < 41 && (y < 649 || y > 691)) || x > 1405 || y < 112 || y > 1036) return 'edge';
  } else {
    if (x < 21 || x > 1427 || y < 112 || y > 1069) return 'edge';
    if (onDock(x, y)) return null;
  }
  const nearby = regions[scene][Math.floor(y / TILE) * COLS + Math.floor(x / TILE)];
  for (const s of nearby) {
    if (x < s.left || x > s.right || y < s.top || y > s.bottom) continue;
    if (touches(x, y, s.foot, s.limit)) return s;
  }
  return null;
}

export function obstacle(scene: WorldScene, x: number, y: number): Kind | null {
  const hit = hitAt(scene, x, y);
  return hit && hit !== 'edge' ? hit.kind : hit;
}

// 单次分步每轴至多 3 像素。细分到 1/256，夹角里的余量也小于行走换帧阈值。
const CONTACT_UNIT = 1 / 256;

/** 已知末端被挡。缩短这一步，求抵达障碍之前的最后一段可行距离。 */
function beforeContact(scene: WorldScene, p: Player, dx: number, dy: number) {
  let lo = 0, hi = 1;
  while (hi - lo > CONTACT_UNIT) {
    const t = (lo + hi) * .5;
    if (hitAt(scene, p.x + dx * t, p.y + dy * t)) hi = t;
    else lo = t;
  }
  return lo;
}

/** 取离脚心最近的边或端点，把余下的位移投到切线上。解决斜栏边两轴都被挡住的问题。 */
function slide(scene: WorldScene, p: Player, foot: Polygon, sx: number, sy: number, atX = p.x, atY = p.y, retry = true): boolean {
  let x = 0, y = 0, nearest = Infinity;
  for (let i = 0, j = foot.length - 1; i < foot.length; j = i++) {
    const ax = foot[j][0], ay = foot[j][1];
    const dx = foot[i][0] - ax, dy = foot[i][1] - ay;
    const t = clamp(((atX - ax) * dx + (atY - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const rx = atX - ax - t * dx, ry = atY - ay - t * dy;
    const distance = rx * rx + ry * ry;
    if (distance < nearest) {
      x = rx;
      y = ry;
      nearest = distance;
    }
  }
  if (!nearest) return false;
  if (Math.abs(x) < 1e-8) x = 0;
  if (Math.abs(y) < 1e-8) y = 0;
  // 恰好落在斜边上的两个等距点可能相差一个浮点舍入位。给法线留十万分之一像素。
  const projection = (x * sx + y * sy) / nearest - (x && y ? .00001 / Math.sqrt(nearest) : 0);
  const tx = sx - x * projection, ty = sy - y * projection;
  // 正面顶墙时保持原位。斜边接缝处只再试一次下一条边的切线，落点仍须畅通。
  if (tx * tx + ty * ty < (sx * sx + sy * sy) * .09) return false;
  const hit = hitAt(scene, p.x + tx, p.y + ty);
  if (hit) {
    if (!retry) return false;
    const passed = hit !== 'edge' && (hit.foot === foot
      ? slide(scene, p, hit.foot, sx, sy, p.x + tx, p.y + ty, false)
      : slide(scene, p, hit.foot, sx, sy, p.x, p.y, false));
    if (passed) return true;
    // 两条边夹成凹角时，走完第一条边上仍能走的那一截。否则长帧停住，
    // 紧接的短帧却还能走半个像素，看起来会在站立和侧身之间反复切换。
    const part = beforeContact(scene, p, tx, ty);
    if (!part) return false;
    p.x += tx * part;
    p.y += ty * part;
    return true;
  }
  p.x += tx;
  p.y += ty;
  return true;
}

/** 碰到斜边先求接触点，再投影剩余位移。逐帧改走单轴会在斜向和横向间不停翻转。 */
export function move(scene: WorldScene, p: Player, dx: number, dy: number) {
  const parts = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 3);
  if (!parts) return 0;
  const sx = dx / parts, sy = dy / parts;
  const startX = p.x, startY = p.y;
  for (let i = 0; i < parts; i++) {
    const nx = p.x + sx, ny = p.y + sy;
    // 从两侧桥桩之间斜着上桥时，前脚已经踏上木板。沿板边继续向上，回岸不受限。
    if (scene === 'court' && sy < 0 && p.y <= 486 && onDock(p.x, p.y) &&
        !onDock(nx, ny) && onDock(p.x, ny)) {
      p.y = ny;
      continue;
    }
    const hit = hitAt(scene, nx, ny);
    if (!hit) {
      p.x = nx;
      p.y = ny;
    } else {
      // 短步逼近障碍边缘，使低帧率和高帧率的停脚位置一致。
      const part = beforeContact(scene, p, sx, sy);
      p.x += sx * part;
      p.y += sy * part;
      // 一步可能同时落入两件物品，实际先碰到的那一面才决定滑行方向。
      const first = hitAt(scene, p.x + sx * CONTACT_UNIT, p.y + sy * CONTACT_UNIT) ?? hit;
      const onBoard = scene === 'court' && onDock(p.x, p.y);
      if (first !== 'edge' && !onBoard &&
          slide(scene, p, first.foot, sx * (1 - part), sy * (1 - part))) continue;
      // 地图和栈桥的边界平行于坐标轴。两件物品相接时也保留确实畅通的轴。
      if (!sx || !sy) break;
      if (!obstacle(scene, nx, p.y)) p.x = nx;
      else if (!obstacle(scene, p.x, ny)) p.y = ny;
      else {
        // 向角落斜走时，两轴都走不满一步。把最后几像素走完，避免停住后在短帧又动一下。
        if (first !== 'edge' && !onBoard) break;
        const dx = nx - p.x, dy = ny - p.y;
        const tx = beforeContact(scene, p, dx, 0), ty = beforeContact(scene, p, 0, dy);
        if (Math.abs(dx * tx) >= Math.abs(dy * ty)) p.x += dx * tx;
        else p.y += dy * ty;
        break;
      }
    }
  }
  return Math.hypot(p.x - startX, p.y - startY);
}

/** 只在进场时修复旧版留在新障碍里的位置。优先找最近地面，坏坐标回到本场入口。 */
export function resumePlayer(scene: WorldScene, from: EntryGate | undefined, saved: SavedPos | null): Player {
  const fallback = arrival(scene, from);
  if (!saved || saved.scene !== scene) return fallback;
  const { x, y, facing } = saved;
  if (!obstacle(scene, x, y)) return { x, y, facing };
  if (x >= 0 && x <= W && y >= 0 && y <= H) {
    for (let d = 3; d <= 180; d += 3) {
      for (let i = 0; i < 32; i++) {
        const angle = i * Math.PI / 16;
        const px = Math.round(x + Math.sin(angle) * d), py = Math.round(y + Math.cos(angle) * d);
        if (!obstacle(scene, px, py)) return { x: px, y: py, facing };
      }
    }
  }
  return fallback;
}
