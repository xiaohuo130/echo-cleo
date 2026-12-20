import { bodyScale, DIRECTIONS, inputVector, motionFacing, viewAt, walk, type Viewport } from './motion';
import { obstacle, resumePlayer } from './collision';
import { courtPlotAt, readHomePos, RESIDENTS, writeHomePos, type EntryGate, type FishPhase, type WorldScene } from './scene';
import { lookAt, routeTip, targetAt, type Crops, type Spot } from './interaction';
import { createActor, type Pose } from './actor';
import type { Art } from './frames';
import { advanceStride, createStride, resetStride } from './stride';
import { beginJob, stepJob, type FarmJob } from './farming';
import { makeHint, type HintParts } from './prompt';
import { inspectWorld } from './inspection';

export interface TownProps extends Crops {
  scene: WorldScene;
  from?: EntryGate;
  frozen?: boolean;
  fishPhase?: FishPhase;
  onEnterRoom: () => void;
  onLeaveRoom: () => void;
  onRoomAction: (kind: 'review' | 'album' | 'rest') => void;
  onFish: () => void;
  onReel: () => void;
  onOpenShop: () => void;
  onOpenLibrary: () => void;
  onOpenStorage: () => void;
  onOpenCarpenter: () => void;
  onOpenPress: () => void;
  onOpenListen: () => void;
  onFarmAction: (slot: number) => void;
  onTravel: (next: WorldScene) => void;
  onNotice: (text: string) => void;
}

interface Elements extends HintParts {
  wrap: HTMLDivElement;
  stage: HTMLDivElement;
  canvas: HTMLCanvasElement;
}

function typing(target: EventTarget | null) {
  return target instanceof HTMLElement &&
    (target.isContentEditable || target.matches('input,textarea,select,[role="textbox"]'));
}

function openSpot(props: TownProps, spot: Exclude<Spot, { kind: 'farm' }>) {
  switch (spot.kind) {
    case 'house': return props.onEnterRoom();
    case 'leave': return props.onLeaveRoom();
    case 'album': case 'review': case 'rest': return props.onRoomAction(spot.kind);
    case 'travel': return props.onTravel(props.scene === 'village' ? 'court' : 'village');
    case 'fish': return props.onFish();
    case 'shop': return props.onOpenShop();
    case 'workshop': return props.onOpenCarpenter();
    case 'library': return props.onOpenLibrary();
    case 'storage': return props.onOpenStorage();
    case 'tea': return props.onOpenListen();
    case 'collection': return props.onOpenPress();
  }
}

/** 每次进地图创建一份运行状态。React 刷新面板或存档只同步数据，保留玩家和镜头。 */
export function startWorld(elements: Elements, art: Art, initial: TownProps) {
  const { wrap, stage, canvas } = elements;
  const { scene, from } = initial;
  let props = initial;
  const player = resumePlayer(scene, from, readHomePos());
  const scale = bodyScale(scene);
  const positions = stage.querySelectorAll<HTMLElement>('.town-plot');
  const neighbors = stage.querySelectorAll<HTMLElement>('.town-neighbor');
  const actor = createActor(canvas, art, scene);
  const hint = makeHint(elements);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const pose: Pose = {
    stride: createStride(player.facing), farm: null, fish: props.fishPhase ?? 'idle',
    castTime: 0, reduced: motion.matches,
  };
  const size: Viewport = { width: wrap.clientWidth, height: wrap.clientHeight };
  let view = viewAt(scene, player, size);
  let currentPlot = -1;
  let inFront = -1;
  let pendingPlant = -1;
  let job: FarmJob | null = null;
  let blockedTime = 0;
  let guidance = '';
  const keys = new Set<string>();
  let tap = false;
  let focused = true;
  let last = 0, raf = 0;
  let savedX = NaN, savedY = NaN, savedFacing = '', savedAt = 0;
  let disposed = false;
  let inspection = wrap.dataset.inspect ? inspectWorld(scene, stage, wrap) : null;

  function save(now: number) {
    if (player.x === savedX && player.y === savedY && player.facing === savedFacing) return;
    savedX = player.x;
    savedY = player.y;
    savedFacing = player.facing;
    savedAt = now;
    writeHomePos(scene, player);
  }

  function blocked() {
    return disposed || props.frozen || document.hidden || !focused;
  }

  function stopWalking(keepHeld = false, turnToRod = false) {
    if (!keepHeld) keys.clear();
    tap = false;
    resetStride(pose.stride, turnToRod && !pose.reduced ? pose.stride.heading : player.facing);
    blockedTime = 0;
    guidance = '';
  }

  function draw() {
    const plot = scene === 'court' ? courtPlotAt(player.x, player.y) : -1;
    if (plot !== currentPlot) {
      positions[currentPlot]?.removeAttribute('data-selected');
      positions[plot]?.setAttribute('data-selected', '');
      currentPlot = plot;
    }
    pose.farm = job && !job.approaching ? job : null;
    actor(player, pose);
    inspection?.update(player, view.y + player.y * view.scale);
    const spot = targetAt(scene, player, props);
    // 对话提示落在两人头顶较高的位置，避免盖住村民的脸。
    let anchor = player;
    if (scene === 'village') {
      const i = spot ? RESIDENTS.findIndex(npc => npc.key === spot.kind) : -1;
      const npc = RESIDENTS[i];
      const overlap = npc && npc.y > player.y && npc.y - player.y < 46 && Math.abs(npc.x - player.x) < 18 ? i : -1;
      if (overlap !== inFront) {
        neighbors[inFront]?.removeAttribute('data-overlap');
        neighbors[overlap]?.setAttribute('data-overlap', '');
        inFront = overlap;
      }
      if (npc) anchor = { ...player, x: (player.x + npc.x) / 2, y: Math.min(npc.y, player.y) };
    }
    hint(anchor, scale, view, size, spot, pose.fish, guidance, !!job || !!props.frozen);
  }

  function camera(dt: number, snap = false) {
    const next = viewAt(scene, player, size, snap || pose.reduced ? undefined : view, dt);
    const changed = next.x !== view.x || next.y !== view.y || next.scale !== view.scale;
    if (snap || changed) {
      view = next;
      stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    }
    return changed && !pose.reduced;
  }

  function advance(input: ReturnType<typeof inputVector>, dt: number) {
    const fast = keys.has('shift');
    const travel = walk(scene, player, input, fast, dt);
    const intent = motionFacing(input.x, input.y, player.facing);
    const settling = advanceStride(pose.stride, player.facing, travel > .1 ? travel / scale : 0,
      fast, dt * 1000, pose.reduced, intent);
    if (!pose.stride.moving && (input.x || input.y)) {
      blockedTime += dt;
      if (blockedTime >= .28) {
        const wall = obstacle(scene, player.x + input.x * 4, player.y + input.y * 4);
        guidance = routeTip(scene, player, wall);
      }
    } else {
      blockedTime = 0;
      guidance = '';
    }
    tap = false;
    return settling;
  }

  function tick(now: number) {
    raf = 0;
    if (blocked()) return;
    const dt = Math.max(0, Math.min((now - last) / 1000, .075));
    last = now;
    const input = inputVector(keys);
    let settling = false;
    if (job) {
      const result = stepJob(job, player, dt, pose.reduced);
      if (job.approaching) {
        advanceStride(pose.stride, player.facing, result.distance, false, dt * 1000, pose.reduced);
      } else if (pose.stride.moving || pose.stride.heading !== job.side) {
        resetStride(pose.stride, job.side);
      }
      const slot = job.slot;
      if (job.elapsed >= 280 || result.done) positions[slot]?.removeAttribute('data-sowing');
      if (result.done) job = null;
      if (result.commit) props.onFarmAction(slot);
    } else if (pose.fish === 'waiting' && pose.stride.heading !== 'right' && !pose.reduced) {
      advanceStride(pose.stride, 'right', 0, false, dt * 1000, false);
    } else if (pose.fish !== 'idle') {
      pose.castTime += dt * 1000;
    } else {
      settling = advance(input, dt);
    }
    const tracking = camera(dt);
    draw();
    if (!pose.stride.moving || now - savedAt > 1000) save(now);
    const pressing = (input.x || input.y) && blockedTime < .28;
    if (tracking || pressing || settling || job || (pose.fish !== 'idle' && !pose.reduced)) raf = requestAnimationFrame(tick);
  }

  function wake() {
    if (raf || blocked()) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function keyDown(event: KeyboardEvent) {
    if (blocked() || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey ||
      event.isComposing || typing(event.target)) return;
    const key = event.key.toLowerCase();
    if (key === 'f3') {
      event.preventDefault();
      if (event.repeat) return;
      if (inspection) {
        inspection.destroy();
        inspection = null;
        delete wrap.dataset.inspect;
      } else {
        inspection = inspectWorld(scene, stage, wrap);
        wrap.dataset.inspect = 'true';
        inspection.update(player, view.y + player.y * view.scale);
      }
      return;
    }
    if (key === 'shift' || DIRECTIONS.includes(key)) {
      if (key !== 'shift') event.preventDefault();
      if (pose.fish !== 'idle' || event.repeat || keys.has(key)) return;
      keys.add(key);
      // 劳作中只记住仍按着的方向。收手前松开的按键不会变成之后多走的一步。
      tap ||= !job && key !== 'shift';
      blockedTime = 0;
      wake();
      return;
    }
    if (key !== 'e' || event.repeat || job) return;
    if (pose.fish !== 'idle') {
      event.preventDefault();
      props.onReel();
      return;
    }
    const spot = targetAt(scene, player, props);
    if (!spot) return;
    event.preventDefault();
    player.facing = lookAt(spot, player) ?? player.facing;
    const keepHeld = spot.kind === 'farm' && !spot.watered && !!props.farmStages?.[spot.slot];
    stopWalking(keepHeld, spot.kind === 'fish');
    save(performance.now());
    if (spot.kind === 'farm') {
      if (spot.watered) {
        props.onNotice(spot.label);
      } else if (!props.farmStages?.[spot.slot]) {
        pendingPlant = spot.slot;
        props.onFarmAction(spot.slot);
      } else {
        const kind = props.farmStages[spot.slot] === 'bloom' ? 'harvest' : 'water';
        job = beginJob(kind, spot.slot, player);
      }
    } else {
      openSpot(props, spot);
    }
    wake();
  }

  function keyUp(event: KeyboardEvent) {
    const key = event.key.toLowerCase();
    if (!keys.has(key)) return;
    // 在两次刷新之间完成的轻点也能移动一步，不让短按被整帧吞掉。
    if (tap && !job && pose.fish === 'idle' && key !== 'shift' && !blocked()) advance(inputVector(keys), 1 / 60);
    keys.delete(key);
    blockedTime = 0;
    guidance = '';
    wake();
  }

  function sync() {
    const paused = !!blocked();
    wrap.dataset.still = paused ? 'true' : 'false';
    if (paused) {
      stopWalking();
      cancelAnimationFrame(raf);
      raf = 0;
      save(performance.now());
    }
    if (pendingPlant >= 0 && !props.frozen) {
      if (props.farmStages?.[pendingPlant] === 'seed' && pendingPlant === courtPlotAt(player.x, player.y)) {
        job = beginJob('plant', pendingPlant, player);
        positions[pendingPlant]?.setAttribute('data-sowing', '');
      }
      pendingPlant = -1;
    }
    const phase = props.fishPhase ?? 'idle';
    wrap.dataset.fishing = phase;
    if (phase !== pose.fish) {
      stopWalking(false, phase === 'waiting');
      pose.castTime = 0;
      pose.fish = phase;
    }
    draw();
    if (!paused) wake();
  }

  function resize() {
    size.width = wrap.clientWidth;
    size.height = wrap.clientHeight;
    camera(0, true);
    draw();
  }

  const observer = new ResizeObserver(resize);
  const blur = () => { focused = false; sync(); };
  const focus = () => { focused = true; sync(); };
  const focusIn = (event: FocusEvent) => {
    if (typing(event.target)) { stopWalking(); wake(); }
  };
  const preference = () => { pose.reduced = motion.matches; sync(); };
  const pageHide = () => save(performance.now());
  const events = new AbortController();
  const options = { signal: events.signal };
  window.addEventListener('keydown', keyDown, options);
  window.addEventListener('keyup', keyUp, options);
  window.addEventListener('blur', blur, options);
  window.addEventListener('focus', focus, options);
  window.addEventListener('focusin', focusIn, options);
  window.addEventListener('pagehide', pageHide, options);
  document.addEventListener('visibilitychange', sync, options);
  motion.addEventListener('change', preference, options);
  observer.observe(wrap);
  camera(0, true);
  sync();
  save(performance.now());
  return {
    update(next: TownProps) {
      const changed = props.frozen !== next.frozen || props.fishPhase !== next.fishPhase ||
        props.farmStages !== next.farmStages || props.farmWatered !== next.farmWatered;
      props = next;
      if (changed) sync();
    },
    dispose() {
      disposed = true;
      inspection?.destroy();
      events.abort();
      observer.disconnect();
      cancelAnimationFrame(raf);
      save(performance.now());
    },
  };
}
