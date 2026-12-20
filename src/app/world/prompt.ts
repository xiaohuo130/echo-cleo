import { clamp, type FishPhase, type Player } from './scene';
import type { Spot } from './interaction';
import { BODY_HEIGHT } from './motion';
import type { View, Viewport } from './motion';

export interface HintParts {
  bubble: HTMLDivElement;
  text: HTMLSpanElement;
  key: HTMLElement;
}

/** 提示留在屏幕坐标，室内不缩成小字。只在文案改变时测宽。 */
export function makeHint({ bubble, text, key }: HintParts) {
  let old = '', boxWidth = 0;
  return (player: Player, scale: number, view: View, size: Viewport, spot: Spot | null,
    fish: FishPhase, guidance: string, hide: boolean) => {
    const dim = spot?.kind === 'farm' && spot.watered;
    const label = hide ? '' : fish === 'waiting' ? '等鱼咬钩' : fish === 'bite' ? '咬钩了，收竿' :
      spot?.label ?? guidance;
    if (!label) {
      if (old) bubble.hidden = true;
      old = '';
      return;
    }
    const type = fish === 'bite' ? 'bite' : dim || (!spot && fish === 'idle') || fish === 'waiting' ? 'note' : 'use';
    const cache = type + label;
    if (old !== cache) {
      old = cache;
      bubble.hidden = false;
      key.hidden = type === 'note';
      bubble.dataset.type = type;
      text.textContent = label;
      boxWidth = bubble.offsetWidth;
    }
    const half = boxWidth * .5 + 10;
    const anchorX = view.x + player.x * view.scale;
    const anchorY = view.y + player.y * view.scale;
    const x = clamp(anchorX, half, size.width - half);
    const top = anchorY - (BODY_HEIGHT * scale + (fish !== 'idle' ? 28 : 0)) * view.scale - 12;
    const y = top < 45 ? anchorY + 55 : top;
    const side = top < 45 ? 'below' : 'above';
    if (bubble.dataset.side !== side) bubble.dataset.side = side;
    bubble.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-100%)`;
  };
}
