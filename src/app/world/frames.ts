import { clamp, readHomePos, GROUNDS, type Facing, type FishPhase, type WorldScene } from './scene';
import { BODY_HEIGHT } from './motion';

export type FarmKind = 'plant' | 'water' | 'harvest';
export type Side = 'left' | 'right';
export interface FarmPose { kind: FarmKind; side: Side; elapsed: number }

export interface Frame {
  src: string;
  crop: readonly [number, number, number, number];
  /** 锚点和工具端点都是原图坐标，feet 为两鞋之间的承重点。 */
  feet: readonly [number, number];
  height: number;
  tip?: readonly [number, number];
}

/** 图集并非等分，逐格登记裁切边界、鞋底中点、站高和工具端点。 */
function atlas(src: string, xs: number[], ys: number[]) {
  return (row: number, col: number, x: number, y: number, height: number, tip?: Frame['tip']): Frame => ({
    src, crop: [xs[col], ys[row], xs[col + 1] - xs[col], ys[row + 1] - ys[row]],
    feet: [x, y], height, tip,
  });
}

const east = atlas('/town/cleo-right.webp', [0,435,854,1301,1774], [0,445,887]);
const west = atlas('/town/cleo-left.webp', [0,325,628,933,1246], [0,315,620,926,1263]);
const field = atlas('/town/cleo-field.webp', [0,472,970,1536], [0,508,1024]);
const pond = atlas('/town/cleo-pond.webp', [0,627,1254], [0,627,1254]);
const swing = atlas('/town/cleo-fishing-turn.webp', [0,616,1254], [0,650,1254]);

const vertical = atlas('/town/cleo-vertical.webp', [0,313,627,939,1254], [0,313,627,938,1254]);
const toward = atlas('/town/cleo-diagonal-front.webp', [0,313,627,941,1254], [0,314,627,942,1254]);
const away = atlas('/town/cleo-diagonal-back.webp', [0,313,627,941,1254], [0,314,627,942,1254]);
const pivot = atlas('/town/cleo-pivot.webp', [0,313,627,936,1254], [0,310,614,926,1254]);
const front = vertical(0,0,159,293,278);
const right: Frame = { src: '/assets/town-cleo-walk-b.png', crop: [0,0,320,320], feet: [206,297], height: 251 };
const left = west(2,0,142,916,292);
const back = vertical(2,0,158,922,278);

const settled: Record<Facing, Frame> = {
  up: back, down: front, right, left,
  downRight: pivot(0,0,211,300,292), downLeft: pivot(0,1,453,300,291),
  upRight: pivot(0,2,804,300,292), upLeft: pivot(0,3,1066,300,291),
};
const stopping = {
  right: [pivot(1,0,193,605,294), pivot(1,1,506,604,288)],
  left: [pivot(1,2,762,600,291), pivot(1,3,1051,604,288)],
};
const gait: Record<Facing, Frame[]> = {
  right: [east(0,0,258,424,413), east(0,1,699,427,413), east(0,2,1143,425,413), east(0,3,1584,427,413)],
  left: [west(0,0,149,301,293), west(0,1,445,302,293), west(0,2,749,301,293), west(0,3,1050,302,293)],
  down: [vertical(0,1,470,296,282), front, vertical(0,2,785,297,282), front],
  up: [vertical(2,1,471,924,281), back, vertical(2,2,784,924,281), back],
  downRight: [toward(0,0,190,303,292), toward(0,1,500,303,292), toward(0,2,814,303,292), toward(0,3,1127,304,292)],
  downLeft: [toward(2,0,124,933,295), toward(2,1,447,928,292), toward(2,2,766,932,294), toward(2,3,1071,930,292)],
  upRight: [away(0,0,215,302,284), away(0,1,518,301,284), away(0,2,825,298,283), away(0,3,1134,300,284)],
  upLeft: [away(2,0,110,920,282), away(2,1,425,920,282), away(2,2,729,918,282), away(2,3,1040,921,283)],
};

// 腾空帧的支撑点留在地面，双脚与影子自然分开。
const jog: Record<Facing, Frame[]> = {
  right: [east(1,0,232,884,413), east(1,1,673,868,413), east(1,2,1109,884,413), east(1,3,1551,868,413)],
  left: [west(1,0,135,618,296), west(1,1,444,604,296), west(1,2,753,617,296), west(1,3,1062,604,296)],
  down: [vertical(1,0,162,615,283), vertical(1,3,1099,611,283), vertical(1,2,785,616,283), vertical(1,1,473,611,283)],
  up: [vertical(3,0,158,1244,284), vertical(3,2,784,1238,284), vertical(3,3,1098,1244,284), vertical(3,1,472,1239,284)],
  downRight: [toward(1,0,181,617,289), toward(1,1,482,613,287), toward(1,2,806,617,289), toward(1,3,1101,613,287)],
  downLeft: [toward(3,0,133,1244,286), toward(3,1,452,1239,285), toward(3,2,769,1244,286), toward(3,3,1088,1240,285)],
  upRight: [away(1,0,204,611,285), away(1,1,505,618,286), away(1,2,812,612,286), away(1,3,1122,618,286)],
  upLeft: [away(3,0,132,1232,284), away(3,1,437,1238,285), away(3,2,751,1232,284), away(3,3,1059,1238,286)],
};

const work = {
  right: {
    ready: field(0,0,288,490,482), crouch: field(0,1,765,485,482,[900,474]), flower: field(0,2,1315,490,482),
    bow: pivot(2,0,181,911,306), bend: pivot(2,1,480,909,310),
    lift: pivot(2,2,779,909,302), hold: pivot(2,3,1096,911,292),
    can: field(1,0,287,1000,482,[419,784]), tilt: field(1,1,755,998,482,[913,862]),
    pour: field(1,2,1259,998,482,[1426,944]),
  },
  left: {
    ready: west(2,1,448,916,292), crouch: west(2,2,775,901,292,[687,892]), flower: west(2,3,1053,916,292),
    bow: pivot(3,0,152,1222,304), bend: pivot(3,1,464,1221,310),
    lift: pivot(3,2,769,1221,302), hold: pivot(3,3,1061,1221,292),
    can: west(3,0,143,1236,298,[54,1108]), tilt: west(3,1,451,1236,298,[356,1142]),
    pour: west(3,2,761,1231,298,[648,1185]),
  },
};

const grip = swing(0,0,307,598,490,[524,156]);
const cast = pond(0,0,331,606,488,[395,14]);
const extend = swing(0,1,886,598,490,[1146,71]);
const follow = swing(1,0,288,1205,490,[609,941]);
const pull = swing(1,1,946,1204,490,[1203,795]);
const wait = pond(0,1,900,606,488,[1230,222]);
const bite = pond(1,0,349,1211,488,[599,796]);

const movement = [
  ...Object.values(settled), ...Object.values(gait).flat(), ...Object.values(jog).flat(),
  ...stopping.right, ...stopping.left,
];
export const allFrames = [
  ...movement, ...Object.values(work.right), ...Object.values(work.left),
  grip, cast, extend, follow, wait, pull, bite,
];
export const imagePaths = [...new Set(allFrames.map(frame => frame.src))];
const movementPaths = [...new Set(movement.map(frame => frame.src))];
export type Art = Map<string, HTMLImageElement>;
const images = new Map<string, Promise<HTMLImageElement>>();

function decode(src: string) {
  let pending = images.get(src);
  if (!pending) {
    const image = new Image();
    image.src = src;
    pending = image.decode().then(() => image).catch(error => {
      images.delete(src);
      throw error;
    });
    images.set(src, pending);
  }
  return pending;
}

/** 从小屋或村庄继续时无需等农具和鱼竿。换场共用已解码图集，失败仅重试缺少的图。 */
export async function loadArt(scene: WorldScene = 'court'): Promise<Art> {
  const paths = scene === 'court' ? imagePaths : movementPaths;
  return new Map(await Promise.all(paths.map(async src => [src, await decode(src)] as const)));
}

/** 鼠标或键盘抵达家园入口时才预读存档所在地图。这里不创建游戏，也不触发远程请求。 */
export async function prepareHomeArt() {
  const scene = readHomePos()?.scene ?? 'court';
  await Promise.all([loadArt(scene), decode(GROUNDS[scene])]);
}

/** 换挡保留当前摆腿相位。按实际位移累积，四帧走完一次左右腿循环。 */
export function stepPhase(previous: number, distance: number, fast: boolean) {
  return (previous + distance / (fast ? 21 : 16)) % 40;
}

export function walkFrame(facing: Facing, moving: boolean, step: number, fast: boolean) {
  if (!moving) return settled[facing];
  const phase = Math.floor(step) % 4;
  // 左跑的闭眼笑是偶发表情，不能每个循环都连续眨眼。
  if (facing === 'left' && fast && phase === 3 && step < 39) return jog.left[1];
  return (fast ? jog : gait)[facing][phase];
}

export function stopFrame(facing: Facing, braking: boolean, step: number) {
  if (facing === 'left' || facing === 'right') return stopping[facing][braking ? 0 : 1];
  return walkFrame(facing, true, Math.floor(step / 2) * 2 + 1, braking);
}

export function farmFrame({ kind, side, elapsed: t }: FarmPose) {
  const { ready, bow, bend, crouch, lift, hold, flower, can, tilt, pour } = work[side];
  if (kind === 'water') return t < 115 ? can : t < 210 ? tilt : t < 555 ? pour : t < 637 ? tilt : can;
  if (kind === 'harvest') {
    if (t < 340) return t < 70 ? ready : t < 135 ? bow : t < 210 ? bend : crouch;
    return t < 435 ? lift : t < 525 ? hold : t < 775 ? flower : hold;
  }
  if (t < 392) return t < 75 ? ready : t < 150 ? bow : t < 217 ? bend : crouch;
  return t < 478 ? bend : t < 566 ? bow : ready;
}

export function fishFrame(phase: FishPhase, elapsed: number, reduced = false) {
  if (phase === 'bite') return reduced || elapsed >= 155 ? bite : pull;
  if (reduced || elapsed >= 475) return wait;
  return elapsed < 85 ? grip : elapsed < 255 ? cast : elapsed < 365 ? extend : follow;
}

/** 木板画在 x=1068..1148。靠岸侧的鞋不离开木板，另一只向内跨；不改玩家坐标。 */
export function fishingStep(frame: Frame, x: number) {
  const span = frame === follow ? 32 : frame === extend ? 28 :
    frame === cast ? 23 : frame === pull || frame === bite ? 25 : 10;
  return clamp(x, 1069 + span, 1147 - span) - x;
}

// 抛出后鱼漂有自己的轨迹。换持竿姿势只换鱼线起点。
export const releaseTip = toolTip(cast);
export function releaseX(x: number) {
  return releaseTip.x + fishingStep(cast, x);
}

/** 只按原画等比绘制。裁切窗包含透明留白，不能把它当作身体或脚底。 */
export function drawFrame(ctx: CanvasRenderingContext2D, art: Art, frame: Frame) {
  const image = art.get(frame.src);
  if (!image) return;
  const [sx, sy, w, h] = frame.crop;
  const k = BODY_HEIGHT / frame.height;
  ctx.drawImage(image, sx, sy, w, h, (sx - frame.feet[0]) * k, (sy - frame.feet[1]) * k, w * k, h * k);
}

export function toolTip(frame: Frame) {
  if (!frame.tip) return { x: 0, y: 0 };
  const k = BODY_HEIGHT / frame.height;
  return {
    x: (frame.tip[0] - frame.feet[0]) * k,
    y: (frame.tip[1] - frame.feet[1]) * k,
  };
}
