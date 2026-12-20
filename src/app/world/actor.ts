import { boundsOf, clamp, type FishPhase, type Player, type Position, type WorldScene } from './scene';
import { bodyScale, BODY_HEIGHT } from './motion';
import { drawFrame, farmFrame, fishFrame, fishingStep, releaseTip, releaseX, toolTip, type Art, type FarmPose, type Frame } from './frames';
import { strideFrame, type Stride } from './stride';
import { onDock, terrain } from './terrain';

export interface Farming extends FarmPose { plot: Position }
export interface Pose {
  stride: Stride;
  farm: Farming | null;
  fish: FishPhase;
  castTime: number;
  reduced: boolean;
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
}

function paintRod(ctx: CanvasRenderingContext2D, frame: Frame, pose: Pose, foot: number, step: number) {
  const tip = toolTip(frame);
  tip.x += step;
  const pull = pose.fish === 'bite';
  const t = pose.castTime / 1000;
  if (!pull && !pose.reduced && t < .085) return;
  const cast = pose.reduced || pull ? 1 : clamp((t - .185) / .34, 0, 1);
  const arc = Math.sin(cast * Math.PI);
  const bob = pose.reduced ? 0 : pull ? 6 * Math.abs(Math.sin(t * 11)) : Math.sin(t * 2.8) * 1.8;
  const x = releaseX(foot) * (1 - cast) + 99 * cast + 23 * arc;
  const y = releaseTip.y + 13 + (-54 - releaseTip.y + bob) * cast - 33 * arc;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.quadraticCurveTo((tip.x + x) * .5 + (pull ? 1 : 5), (tip.y + y) * .5 - 6 * arc, x, y);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(45,73,85,.49)';
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#fff5d8';
  ctx.stroke();
  if (cast >= .99) {
    for (let i = 0; i < 2; i++) {
      const s = pose.reduced ? .25 + .4 * i : (t * (pull ? 1.7 : .72) + i * .5) % 1;
      ellipse(ctx, x, -37, 7 + s * 18, 2 + s * 5);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = `rgba(255,250,224,${.76 * (1 - s)})`;
      ctx.stroke();
    }
  }
  ellipse(ctx, x, y, 4.6, 6);
  ctx.fillStyle = '#fff1ce';
  ctx.fill();
  ctx.strokeStyle = '#74533b';
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x, y, 4.6, 6, 0, Math.PI, Math.PI * 2);
  ctx.fillStyle = '#cb4233';
  ctx.fill();
  if (pull) {
    ctx.strokeStyle = '#fff8d2';
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + sign * 8, y - 4);
      ctx.lineTo(x + sign * 13, y - 10);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function farmEffect(ctx: CanvasRenderingContext2D, frame: Frame, job: Farming, player: Player) {
  const dx = job.plot.x - player.x, dy = job.plot.y - player.y;
  const time = job.elapsed;
  ctx.save();
  if (job.kind === 'water' && time >= 210 && time < 555) {
    const nozzle = toolTip(frame);
    const sign = job.side === 'left' ? -1 : 1;
    for (let i = 0; i < 9; i++) {
      const p = (time - 210 - i * 25) / 134;
      if (p < 0 || p > 1) continue;
      const x = nozzle.x + (dx - nozzle.x + (i % 3 - 1) * 4) * p;
      const y = nozzle.y + (dy - nozzle.y) * p * p;
      ctx.beginPath();
      ctx.ellipse(x, y, 1.45, 2.5, -sign * .55, 0, 2 * Math.PI);
      ctx.fillStyle = '#94d9df';
      ctx.fill();
      ctx.strokeStyle = '#fff2d4';
      ctx.lineWidth = .75;
      ctx.stroke();
    }
  }
  const progress = clamp((time - (job.kind === 'water' ? 320 : 260)) / 360, 0, 1);
  if (progress > 0 && progress < 1) {
    const radius = Math.sin(progress * Math.PI);
    ctx.globalAlpha = radius;
    for (let i = 0; i < 5; i++) {
      const x = dx + (i - 2) * (3 + progress * 8);
      const y = dy - radius * (i % 2 ? 14 : 8) - (job.kind === 'harvest' ? progress * 67 : 0);
      ellipse(ctx, x, y, 1.8, 2.5);
      ctx.fillStyle = job.kind === 'water' ? '#bcf1eb' : job.kind === 'harvest' ? '#ffdf84' : '#e8ae62';
      ctx.fill();
    }
  }
  ctx.restore();
}

function coversFor(scene: WorldScene) {
  return terrain[scene].flatMap(({ cover, depth }) => {
    if (!cover || !depth) return [];
    const path = new Path2D();
    for (const [x, y] of cover) path.lineTo(x, y);
    path.closePath();
    return [{ path, depth, ...boundsOf(cover) }];
  });
}

/**
 * 独立的小块透明人物层。位置变化只移动图层；换动作、穿过前景或手持工具时
 * 才重绘。背景、田地、NPC 和界面文字都不拷进这块缓冲。
 */
export function createActor(canvas: HTMLCanvasElement, art: Art, scene: WorldScene) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化角色画布');
  const scale = bodyScale(scene);
  const width = scene === 'room' ? 376 : 276;
  const height = scene === 'room' ? 310 : 184;
  const footX = width / 2, footY = height - (scene === 'room' ? 42 : 30);
  const dpr = 2;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.imageSmoothingQuality = 'high';
  const covers = coversFor(scene);
  let lastFrame: Frame | undefined;
  let lastLayer = -1, lastX = -1, lastY = -1;
  let masked = false, animated = false;

  return (player: Player, pose: Pose) => {
    const { x, y } = player;
    const { stride, farm, fish, reduced } = pose;
    const { moving, heading: facing } = stride;
    const depth = Math.round(y);
    if (x !== lastX || y !== lastY) {
      canvas.style.transform = `translate(${x - footX}px, ${y - footY}px)`;
      lastX = x;
      lastY = y;
    }
    if (depth !== lastLayer) {
      canvas.style.zIndex = String(depth);
      lastLayer = depth;
    }
    const fishing = fish !== 'idle' && (reduced || facing === 'right');
    const frame = farm ? farmFrame(farm) : fishing
      ? fishFrame(fish, pose.castTime, reduced) : strideFrame(stride);
    const step = fishing ? fishingStep(frame, x) : 0;
    const near = (c: typeof covers[number]) => y < c.depth && y > c.top - 8 &&
      y - BODY_HEIGHT * scale < c.bottom && x + 65 * scale > c.left && x - 65 * scale < c.right;
    const overlap = covers.some(near);
    const dust = moving && stride.fast && stride.heading === stride.goal && !reduced && (facing === 'left' || facing === 'right')
      && scene !== 'room' && !(scene === 'court' && onDock(x, y));
    const effects = !!farm || fish !== 'idle' || dust;
    if (lastFrame === frame && !masked && !overlap && !effects && !animated) return;
    lastFrame = frame;
    masked = overlap;
    animated = effects;

    ctx.resetTransform();
    ctx.clearRect(0, 0, width * dpr, height * dpr);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, footX * dpr, footY * dpr);
    if (step) ctx.translate(step, 0);
    ellipse(ctx, 0, -1, 19, 4.5);
    ctx.fillStyle = 'rgba(92,62,51,.19)';
    ctx.fill();
    ellipse(ctx, 0, -.7, 12, 2.7);
    ctx.fillStyle = 'rgba(86,57,45,.19)';
    ctx.fill();
    if (dust) {
      const t = (stride.step % 2) / 2;
      const sign = facing === 'left' ? 1 : -1;
      ellipse(ctx, sign * (14 + 21 * t), -3 - t * 5, 1.6 + t, 1.6 + t);
      ctx.fillStyle = `rgba(255,236,186,${.65 * (1 - t)})`;
      ctx.fill();
    }
    drawFrame(ctx, art, frame);
    if (step) ctx.translate(-step, 0);
    if (fishing) paintRod(ctx, frame, pose, x, step);
    if (farm && !reduced) farmEffect(ctx, frame, farm, player);
    if (!overlap) return;

    // 正常遮住下半身。脸也被挡住时只在重叠处留淡影和定位标记，避免角色消失。
    let hiddenFace = false;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, (footX - x) * dpr, (footY - y) * dpr);
    ctx.globalCompositeOperation = 'destination-out';
    // 遮罩必须不透明，不能沿用上一笔半透明脚影的 fillStyle。
    ctx.fillStyle = '#fff';
    for (const c of covers) {
      if (!near(c)) continue;
      const hidden = ctx.isPointInPath(c.path, footX * dpr, (footY - 73 * scale) * dpr);
      hiddenFace ||= hidden;
      ctx.globalAlpha = hidden ? .67 : 1;
      ctx.fill(c.path);
    }
    ctx.restore();
    if (hiddenFace) {
      ctx.beginPath();
      ctx.moveTo(-5, -118);
      ctx.lineTo(0, -112);
      ctx.lineTo(5, -118);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(109,72,42,.72)';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = '#fff3c2';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  };
}
