import { H, W, type Facing, type Player, type WorldScene } from './scene';
import { obstacle } from './collision';
import { terrain, type Kind } from './terrain';

const obstacles: Record<Kind, string> = {
  house: '房屋', fence: '围栏', water: '水面', plant: '花木', tree: '树干',
  prop: '摆件', npc: '村民', furniture: '家具', edge: '地图边缘',
};
const axes: Record<Facing, [number, number, string]> = {
  up: [0,-1,'上'], down: [0,1,'下'], left: [-1,0,'左'], right: [1,0,'右'],
  upRight: [Math.SQRT1_2,-Math.SQRT1_2,'右上'], downRight: [Math.SQRT1_2,Math.SQRT1_2,'右下'],
  upLeft: [-Math.SQRT1_2,-Math.SQRT1_2,'左上'], downLeft: [-Math.SQRT1_2,Math.SQRT1_2,'左下'],
};
const names = { court: '庭院', village: '村庄', room: '小屋' };

/** F3 才创建。直接询问移动使用的判定函数，栈桥、脚印余量和地图边界都算在内。 */
function makeMask(scene: WorldScene) {
  const map = document.createElement('canvas');
  map.className = 'town-check-map';
  map.width = W;
  map.height = H;
  const ctx = map.getContext('2d');
  if (!ctx) return map;
  const image = ctx.createImageData(W, H);
  const d = image.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!obstacle(scene, x, y)) continue;
      const i = (y * W + x) * 4;
      d[i] = 183;
      d[i+1] = 41;
      d[i+2] = 42;
      d[i+3] = (x + y) % 12 < 2 ? 113 : 69;
    }
  }
  ctx.putImageData(image, 0, 0);
  ctx.lineJoin = 'round';
  for (const { cover } of terrain[scene]) {
    if (!cover) continue;
    ctx.beginPath();
    for (const [x,y] of cover) ctx.lineTo(x,y);
    ctx.closePath();
    ctx.strokeStyle = '#1d484d';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#96ffeb';
    ctx.stroke();
  }
  return map;
}

export function inspectWorld(scene: WorldScene, stage: HTMLElement, wrap: HTMLElement) {
  const map = makeMask(scene);
  const feet = document.createElement('span');
  feet.className = 'town-check-feet';
  const label = document.createElement('div');
  label.className = 'town-check-label';
  const coordinates = document.createElement('b');
  const legend = document.createElement('span');
  legend.textContent = '红色斜纹挡路　青色轮廓遮挡　F3 关闭';
  label.append(coordinates, legend);
  stage.append(map, feet);
  wrap.append(label);
  let last = '';
  return {
    update(player: Player, screenY: number) {
      const x = Math.round(player.x), y = Math.round(player.y);
      const [sx, sy, facing] = axes[player.facing];
      const hit = obstacle(scene, player.x + sx * 7, player.y + sy * 7);
      const line = `${names[scene]}　X ${x}　Y ${y}　向${facing} · ${hit ? obstacles[hit] : '可走'}`;
      if (line === last) return;
      last = line;
      coordinates.textContent = line;
      label.classList.toggle('at-top', screenY > 360);
      feet.style.transform = `translate(${x}px, ${y}px)`;
    },
    destroy() {
      map.remove();
      feet.remove();
      label.remove();
    },
  };
}
