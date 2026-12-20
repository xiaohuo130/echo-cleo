/* global worldArt */
import { GROUNDS, W, H, RESIDENTS, clamp } from '../../src/app/world/scene.ts';
import { obstacle } from '../../src/app/world/collision.ts';
import { targetAt, routeTip } from '../../src/app/world/interaction.ts';
import { DIRECTIONS, inputVector, walk } from '../../src/app/world/motion.ts';
import { terrain } from '../../src/app/world/terrain.ts';

const art = worldArt;
const byId = id => document.getElementById(id);
const buttons = [...document.querySelectorAll('[data-map]')];
const layers = [...document.querySelectorAll('[data-layer]')];
const stage = byId('stage');
const result = byId('result');
const point = byId('dot');
const report = byId('report');
const message = report.textContent;
const keySet = new Set();
const names = { house:'房屋', fence:'围栏', water:'水面', plant:'花木', tree:'树干',
  prop:'摆件', npc:'村民', furniture:'家具', edge:'地图边界' };
const routes = {
  court: [
    ['回家绕桩',827,523,'按住 ← 经过木桩，到门前再按 ↑。'],
    ['进出田地',672,854,'按住 ← 经过两块踏脚石，再沿田垄上下走，能检查不同格子的边界。'],
    ['栈桥左边',1070,547,'按住 ↑ 贴着左侧木板上桥，再按 ← 试试桥边的阻挡。'],
    ['池塘边',901,560,'按住 ↑ 走到池岸。岸边可以沿着走，水面会挡住脚步。'],
    ['屋后花丛',278,196,'按 ← 走到屋左侧，再按 ↓，从花丛旁绕到门前。'],
    ['树冠下',1239,753,'沿树冠往右下走。青色轮廓表示前景，只有树根和花丛挡路。'],
    ['沿岸斜走',1104,546,'按住左上，从桥下沿池岸向西走。接近花丛后继续向左。'],
    ['东岸弯道',1304,458,'按住 ↑，沿岸线向右上滑过两块石头之间的弯道。'],
    ['南栏转角',630,1039,'按住 ←，从田地外侧沿南栏往西走。'],
  ],
  village: [
    ['广场西路',690,680,'按住 ← 走西路到村口，经过树梢下方。'],
    ['屋后小路',123,275,'按住 → 经商店屋后走向图书馆。可以经过青色屋檐，红色墙体会挡路。'],
    ['告示牌',514,503,'按住 → 从告示牌后经过，贴近底下的两根木柱会被挡住。'],
    ['储物房',1052,759,'这里是储物房门口。沿着屋外绕到背面，检查互动范围。'],
    ['钟楼',1323,266,'从塔顶的投影下穿过去，只有立柱底部会挡路。'],
    ['村民附近',356,507,'按 ↑ 走近店员。勾选互动范围可看见按 E 交谈的区域。'],
    ['西路树根',687,657,'按住 ← 从广场走回村口，鞋底贴着树根边缘经过。'],
    ['报社门前',830,1028,'按住 → 经过时报员和门阶，再按 ← 原路返回。'],
    ['茶摊旁',543,680,'按住 ↓ 走过茶屋与听说先生之间的小路。'],
  ],
  room: [
    ['门口',723,865,'按住 ↓ 走到门垫。门口可以出屋，门垫两侧是墙。'],
    ['书桌',315,590,'靠近书桌可以复习词卡。按 ↑ 能检查桌沿的阻挡。'],
    ['书架',713,563,'这里可以打开卡册。往下走到地毯，看看互动提示何时消失。'],
    ['床边',970,641,'从床边往右走，检查床脚的落点和休息范围。'],
    ['绕过床尾',1090,827,'按住 ↑ 到床尾，再按 ← 走回地毯。靠墙按相反方向也能走回来。'],
  ],
};

const brush = {};
for (const node of stage.querySelectorAll('canvas')) {
  node.width = W;
  node.height = H;
  brush[node.id] = node.getContext('2d');
}
const visitors = RESIDENTS.map(person => {
  const img = new Image();
  img.src = art['/assets/town-npc-' + person.key + '.png'];
  img.onload = drawPeople;
  return { ...person, img };
});
let scene, pin, frame = 0, lastTime = 0, selected = '', hiddenLayers = null, pendingTap = false;
const cache = new Map();
function drawPeople() {
  const ctx = brush.people;
  ctx.clearRect(0,0,W,H);
  if (scene !== 'village') return;
  for (const {img,x,y} of visitors) if (img.naturalHeight) {
    const w = 104 * img.naturalWidth / img.naturalHeight;
    ctx.drawImage(img,x-w/2,y-104,w,104);
  }
}

function fillMaps() {
  let maps = cache.get(scene);
  if (!maps) {
    const solids = brush.solid.createImageData(W,H);
    const zones = brush.use.createImageData(W,H);
    const p = { x:0, y:0 };
    for (let y=0; y<H; y++) for (let x=0; x<W; x++) {
      const i = (y*W+x)*4;
      p.x=x;
      p.y=y;
      if (obstacle(scene,x,y)) {
        const d=solids.data;
        d[i]=173; d[i+1]=43; d[i+2]=44; d[i+3]=(x+y)%14<3 ? 116 : 70;
      } else if (targetAt(scene,p)) {
        const d=zones.data;
        d[i]=255; d[i+1]=205; d[i+2]=55; d[i+3]=(x-y+H)%16<3 ? 174 : 101;
      }
    }
    maps = { solids, zones };
    cache.set(scene,maps);
  }
  brush.solid.putImageData(maps.solids,0,0);
  brush.use.putImageData(maps.zones,0,0);
  const ctx = brush.cover;
  ctx.clearRect(0,0,W,H);
  ctx.lineJoin='round';
  for (const {cover} of terrain[scene]) if (cover) {
    ctx.beginPath();
    for (const [x,y] of cover) ctx.lineTo(x,y);
    ctx.closePath();
    ctx.lineWidth=4; ctx.strokeStyle='#214d58'; ctx.stroke();
    ctx.lineWidth=2; ctx.strokeStyle='#88fce2'; ctx.stroke();
  }
}

function update(wall) {
  const {x,y}=pin;
  const hit=obstacle(scene,x,y);
  const spot=hit ? null : targetAt(scene,pin);
  const label=spot?.kind==='farm' ? '田地第 '+(Math.floor(spot.slot/5)+1)+' 行 · 第 '+(spot.slot%5+1)+' 列' : spot?.label;
  byId('coords').textContent='X '+x.toFixed(1)+'   Y '+y.toFixed(1);
  result.textContent=hit?'挡路':wall?'前方受阻':'可走';
  result.classList.toggle('blocked',!!(hit||wall));
  byId('label').textContent=hit ? names[hit] : wall ? names[wall]+(label ? ' · '+label : '') : label || '可通行地面';
  point.setAttribute('transform',`translate(${x} ${y})`);
  point.classList.toggle('blocked',!!hit);
  const delta=inputVector(keySet);
  const direction=(delta.y===1?'下':delta.y===-1?'上':'')+(delta.x===1?'右':delta.x===-1?'左':'');
  const heading=direction ? '向'+direction+(keySet.has('shift')?'快走':'')+'　' : '';
  report.textContent=byId('area').textContent+'　'+byId('coords').textContent+'　'+heading+result.textContent+' · '+byId('label').textContent;
  byId('guide').textContent=hit?'这里无法落脚。选旁边的空地，就能按方向键试走。':(wall && routeTip(scene,pin,wall))||selected||message;
}

function clearPath() { brush.trail.clearRect(0,0,W,H); }
function stop() {
  keySet.clear();
  pendingTap=false;
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
}
function locate(x,y,tip='') {
  stop();
  pin={x,y,facing:'down'};
  selected=tip;
  clearPath();
  update();
  for (const el of byId('spots').children) el.setAttribute('aria-pressed',String(el.textContent===routes[scene].find(r=>r[3]===tip)?.[0]));
  stage.focus({preventScroll:true});
}
function changeMap(button) {
  scene=button.dataset.map;
  for (const b of buttons) b.setAttribute('aria-pressed',String(b===button));
  byId('area').textContent=button.textContent;
  byId('ground').src=art[GROUNDS[scene]];
  byId('ground').alt=button.textContent+'手绘地图';
  fillMaps();
  drawPeople();
  byId('spots').replaceChildren(...routes[scene].map(([name,x,y,tip])=>{
    const btn=document.createElement('button');
    btn.textContent=name;
    btn.onclick=()=>locate(x,y,tip);
    return btn;
  }));
  byId('spots').firstElementChild.click();
}

function advance(dt) {
  pendingTap=false;
  const before={...pin};
  const delta=inputVector(keySet);
  if (!(delta.x||delta.y) || obstacle(scene,pin.x,pin.y)) return false;
  const dist=walk(scene,pin,delta,keySet.has('shift'),dt);
  if (dist>.001) {
    const ctx=brush.trail;
    ctx.beginPath();
    ctx.moveTo(before.x,before.y);
    ctx.lineTo(pin.x,pin.y);
    ctx.lineCap='round';
    ctx.lineWidth=5; ctx.strokeStyle='#15384a'; ctx.stroke();
    ctx.lineWidth=2.8; ctx.strokeStyle='#ffefad'; ctx.stroke();
  }
  update(dist<=.1 ? obstacle(scene,pin.x+delta.x*5,pin.y+delta.y*5) : null);
  return dist>.1;
}
function tick(t) {
  frame=0;
  const dt=clamp((t-lastTime)/1000,0,.075);
  lastTime=t;
  if (dt===0 || advance(dt)) frame=requestAnimationFrame(tick);
}
function wake() {
  if (frame || !keySet.size) return;
  lastTime=performance.now();
  frame=requestAnimationFrame(tick);
}
function showLayers() {
  for (const el of layers) byId(el.dataset.layer).hidden=!el.checked;
}
stage.addEventListener('click', event=>{
  const r=stage.getBoundingClientRect();
  locate(clamp(Math.floor((event.clientX-r.left)*W/r.width),0,W-1),
    clamp(Math.floor((event.clientY-r.top)*H/r.height),0,H-1));
});
window.addEventListener('keydown',event=>{
  if (event.isComposing||event.altKey||event.ctrlKey||event.metaKey) return;
  const key=event.key.toLowerCase();
  if (key==='f3') {
    event.preventDefault();
    if (event.repeat) return;
    if (hiddenLayers) {
      layers.forEach((el,i)=>el.checked=hiddenLayers[i]);
      hiddenLayers=null;
    } else {
      hiddenLayers=layers.map(el=>el.checked);
      layers.forEach(el=>el.checked=false);
    }
    showLayers();
    return;
  }
  if (!(key==='shift'||DIRECTIONS.includes(key))) return;
  if (key!=='shift') event.preventDefault();
  if (event.repeat||keySet.has(key)) return;
  keySet.add(key);
  if (key!=='shift') pendingTap=true;
  wake();
});
window.addEventListener('keyup',e=>{
  const key=e.key.toLowerCase();
  if (!keySet.has(key)) return;
  if (key!=='shift' && pendingTap) advance(1/60);
  keySet.delete(key);
  wake();
});
window.addEventListener('blur',stop);
document.addEventListener('visibilitychange',stop);
layers.forEach(el=>el.onchange=()=>{hiddenLayers=null;showLayers();});
buttons.forEach(b=>b.onclick=()=>changeMap(b));
byId('copy').onclick=async event=>{
  const button=event.currentTarget;
  try {
    await navigator.clipboard.writeText(report.textContent);
    button.textContent='已复制';
  } catch {
    const range=document.createRange();
    range.selectNodeContents(report);
    const sel=getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    button.textContent='按 Ctrl+C';
  }
  setTimeout(()=>button.textContent='复制点位',1600);
};
byId('reset').onclick=clearPath;
showLayers();
changeMap(buttons[0]);
