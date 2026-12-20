/** pnpm test:world —— 使用与游戏相同的脚下碰撞、交互区、步态和图集元数据。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false, appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, logLevel: 'error',
});
let count = 0;
function check(name, test) {
  test();
  count++;
  console.log('通过  ' + name);
}

// 与相机或图片无关。四邻域从入口扩散，不允许借对角线穿过墙角。
function routes(scene, step, obstacle, { W, H, arrival }, boundary) {
  const width = Math.floor(W / step);
  const height = Math.floor(H / step);
  const cells = new Uint8Array(width * height);
  let open = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (obstacle(scene, x * step, y * step)) cells[y * width + x] = 1;
      else open++;
    }
  }
  const start = arrival(scene);
  const queue = new Int32Array(cells.length);
  const index = (x, y) => Math.round(y / step) * width + Math.round(x / step);
  let head = 0, tail = 1;
  queue[0] = index(start.x, start.y);
  assert.equal(cells[queue[0]], 0, scene + ' 入口落进障碍');
  cells[queue[0]] = 2;
  const directions = [-width, width, -1, 1];
  while (head < tail) {
    const i = queue[head++];
    let nearWall = false;
    for (const offset of directions) {
      const j = i + offset;
      if (cells[j] === 1) nearWall = true;
      if (cells[j] !== 0) continue;
      cells[j] = 2;
      queue[tail++] = j;
    }
    if (nearWall) boundary?.push(i);
  }
  const bad = cells.indexOf(0);
  assert.equal(tail, open, `${scene} 步长 ${step} 的孤岛从 ${(bad % width) * step},${Math.floor(bad / width) * step} 开始`);
  return (x, y) => cells[index(x, y)] === 2;
}

function size(file) {
  const bytes = fs.readFileSync('public' + file);
  if (file.endsWith('.png')) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  if (bytes.toString('ascii', 12, 16) === 'VP8X') {
    assert(bytes[20] & 16, 'WebP 缺失透明通道');
    return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
  }
  assert.equal(bytes.toString('ascii', 12, 16), 'VP8L');
  const dimensions = bytes.readUInt32LE(21);
  assert(dimensions & (1 << 28), 'WebP 缺失透明通道');
  return [1 + (dimensions & 0x3fff), 1 + ((dimensions >>> 14) & 0x3fff)];
}

try {
  const [scene, { terrain }, { move, obstacle, resumePlayer }, { targetAt, lookAt, routeTip }, motion, farm, frames, stride] =
    await Promise.all(['scene', 'terrain', 'collision', 'interaction', 'motion', 'farming', 'frames', 'stride']
      .map(name => server.ssrLoadModule('/src/app/world/' + name + '.ts')));
  const { W, H, COURT_PLOT_CENTERS: centers, courtPlotAt, arrival } = scene;
  const scenes = ['court', 'village', 'room'];
  const free = (name, x, y) => assert.equal(obstacle(name, x, y), null, `${name} (${x},${y}) 必须能落脚`);
  const target = (name, x, y) => targetAt(name, { x, y })?.kind;
  const critical = {
    court: [[257,440,'house'],[1108,372,'fish'],[1418,518,'travel'],[330,781,'farm']],
    village: [[356,506,'shop'],[1101,516,'workshop'],[627,410,'library'],[961,1000,'collection'],
      [565,877,'tea'],[1050,760,'storage'],[48,672,'travel']],
    room: [[315,590,'review'],[713,563,'album'],[1162,731,'rest'],[718,998,'leave']],
  };
  check('三张图和所有前景都有明确坐标，标识不重复', () => {
    for (const name of scenes) {
      assert(fs.existsSync('public' + scene.GROUNDS[name]));
      assert.equal(terrain[name].length, new Set(terrain[name].map(item => item.id)).size);
      for (const item of terrain[name]) {
        for (const polygon of [item.foot, item.cover].filter(Boolean)) {
          assert(polygon.length >= 3);
          for (const pair of polygon) assert(pair.length === 2 && pair.every(Number.isFinite));
        }
        if (item.cover) assert(item.depth > 0);
      }
    }
  });
  check('所有入场点、五位村民、储物房门、栈桥和室内操作可达', () => {
    for (const name of scenes) {
      for (const entry of ['home', 'west', 'north']) {
        const p = arrival(name, entry);
        free(name, p.x, p.y);
        assert(!target(name, p.x, p.y), '进场不应立即弹出反向出口');
      }
      for (const [x, y, kind] of critical[name]) {
        free(name, x, y);
        assert.equal(target(name, x, y), kind);
      }
    }
  });
  const borders = { court: [], village: [], room: [] };
  for (const step of [1, 4, 8, 12]) {
    check(`三张地图从入口均连通，步长 ${step} 像素`, () => {
      for (const name of scenes) {
        const reaches = routes(name, step, obstacle, scene, step === 1 ? borders[name] : undefined);
        for (const [x,y,kind] of critical[name]) {
          // 粗网格的最近格心可能刚好在墙内，检查包围坐标的四个相邻采样点。
          const xs = [Math.floor(x/step)*step,Math.ceil(x/step)*step];
          const ys = [Math.floor(y/step)*step,Math.ceil(y/step)*step];
          assert(xs.some(a => ys.some(b => reaches(a,b) && target(name,a,b) === kind)), name + ' 交互点不可达 ' + kind);
        }
        if (name === 'court') for (const {x,y} of centers) assert(reaches(x,y));
      }
    });
  }
  check('每个紧邻障碍的整数落脚点都能靠方向键离开', () => {
    // 连通不代表按键就能走出来。用真实的八个输入方向，在窄角逐点试走五帧。
    const directions = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
    for (const name of scenes) {
      assert(borders[name].length > 0);
      for (const cell of borders[name]) {
        const x = cell % W, y = Math.floor(cell / W);
        let canLeave = false;
        for (const [dx,dy] of directions) {
          const p = { x, y, facing: 'down' };
          for (let t = 0; t < 5; t++) {
            const travel = motion.walk(name, p, { x: dx, y: dy }, true, 1 / 60);
            if (obstacle(name, p.x, p.y)) assert.fail(`${name} 在 ${x},${y} 贴墙移动时穿入障碍`);
            if (travel <= .1) break;
          }
          if (Math.hypot(p.x - x, p.y - y) >= 10) canLeave = true;
        }
        if (!canLeave) assert.fail(`${name} 在 ${x},${y} 无法走出`);
      }
      console.log('  ', name, borders[name].length, '处边界落点');
    }
  });
  check('屋后、树冠下、栈桥、门垫可以走，墙体、水面、树根、家具不能走', () => {
    const examples = [
      ['court',254,230,254,260], ['court',1239,753,1418,930], ['court',1108,365,1062,366],
      ['court',805,860,805,945], ['court',1085,673,904,329], ['court',45,462,107,465],
      ['village',351,273,351,350], ['village',688,192,700,290], ['village',1334,216,1334,341],
      ['village',571,502,571,532], ['village',850,593,852,633], ['village',385,583,386,627],
      ['village',713,501,711,553], ['village',192,677,190,869],
      ['room',711,610,711,500], ['room',315,590,305,485], ['room',970,640,1063,595],
      ['room',723,1010,517,1000],
    ];
    for (const [name, a, b, x, y] of examples) {
      free(name,a,b);
      assert(obstacle(name,x,y), `${name} 穿过障碍 ${x},${y}`);
    }
    for (const npc of scene.RESIDENTS) assert.equal(obstacle('village',npc.x,npc.y),'npc');
  });
  check('挡住湖面与三道栏杆，能从右侧踏脚石双向进出，长步不会穿栏', () => {
    for (const y of [705,798,914,981]) {
      const p = { x: 670, y, facing: 'left' };
      move('court',p,-300,0);
      assert(p.x > 615);
      free('court',p.x,p.y);
    }
    for (const y of [832,859,882]) {
      const p = { x: 672, y, facing: 'left' };
      move('court',p,-214,0);
      assert(Math.abs(p.x - 458) < .01);
      move('court',p,214,0);
      assert(Math.abs(p.x - 672) < .01);
    }
    const p = { x: 275, y: 487, facing: 'up' };
    move('court',p,0,340);
    assert(p.y <= 516);
    const dock = { x: 1108, y: 543, facing: 'up' };
    move('court',dock,0,-370);
    assert(Math.abs(dock.y - 345) < .2);
    move('court',dock,128,0);
    assert(Math.abs(dock.x - 1137) < .2);
    move('court',dock,0,181);
    assert(dock.y > 523);
  });
  check('屏幕提示与交互同源，不能隔水或从屋后开启储物房', () => {
    for (const [x,y] of [[1070,362],[1100,433],[1142,405],[1099,490]]) assert.notEqual(target('court',x,y),'fish');
    assert.equal(target('village',1072,580), undefined);
    assert.equal(target('court',260,230), undefined);
    assert.equal(target('village',850,607), undefined);
    assert.equal(target('village',961,1000), 'collection');
  });
  check('田垄固定 25 格，含边界、已浇水和成熟收获', () => {
    assert.equal(centers.length,25);
    centers.forEach((p, slot) => {
      free('court',p.x,p.y);
      assert.equal(courtPlotAt(p.x,p.y),slot);
      const at = stage => targetAt('court',p,{ farmStages: { [slot]: stage }, farmWatered: { [slot]: true } });
      assert.equal(at(null).label,'种卡');
      assert(at('sprout').watered);
      assert.equal(at('bloom').label,'收获');
    });
    assert.equal(courtPlotAt(70,565),0);
    assert.equal(courtPlotAt(589.9,1007.9),24);
    for (const p of [[69,565],[590,700],[83,1008],[412,564]]) assert.equal(courtPlotAt(...p),-1);
  });
  check('四向与斜向等速，贴墙沿实际位移转身，到墙停步', () => {
    for (const fps of [15,30,60,90,144]) {
      const p = { x: 498, y: 663, facing: 'down' };
      const diagonal = { x: 718, y: 613, facing: 'down' };
      for (let i=0;i<fps;i++) {
        motion.walk('village',p,{x:1,y:0},false,1/fps);
        motion.walk('room',diagonal,{x:1,y:1},false,1/fps);
      }
      assert(Math.abs(p.x - 498 - motion.WALK_SPEED) < .001);
      assert(Math.abs(Math.hypot(diagonal.x - 718,diagonal.y - 613) - motion.WALK_SPEED) < .001);
    }
    const p = { x: 241, y: 515, facing: 'down' };
    motion.walk('court',p,{x:1,y:1},false,.14);
    assert.equal(p.facing,'right');
    assert(p.x > 260 && p.y === 515);
    assert.equal(motion.walk('court',p,{x:0,y:1},false,.14),0);
    assert.equal(p.facing,'down');
  });
  check('不同帧率都能斜向贴着东栏滑进入口，从屋后沿花丛走回庭院', () => {
    for (const rate of [15,30,60,90,120,144,165]) {
      const press = (p,x,y,seconds,fast=false) => {
        for (let i=0;i<Math.round(rate*seconds);i++) motion.walk('court',p,{x,y},fast,1/rate);
      };
      const gate = {x:648,y:856,facing:'left'};
      press(gate,0,-1,.48);
      press(gate,-1,0,.25);
      assert(gate.x > 619);
      press(gate,-1,1,.7);
      assert(gate.x < 600 && gate.y > 820 && gate.y < 897, '卡在倾斜木栏，帧率 '+rate);
      const flowers = {x:278,y:194,facing:'down'};
      press(flowers,0,1,.749,true);
      assert(Math.abs(flowers.y-238) < .15);
      press(flowers,-1,0,.96);
      press(flowers,0,1,1.3);
      assert(flowers.x < 70 && flowers.y > 494, '屋后回程被花丛拦住，帧率 '+rate);
    }
  });
  check('村口与屋前能沿小路双向直走，圆木桩不挂脚，正面依旧挡路', () => {
    for (const rate of [15,24,30,50,60,90,120,144,165,240]) for (const fast of [false,true]) {
      const hold = (p,x,y,stop) => {
        for (let i=0; i<7*rate && !stop(); i++) {
          if (motion.walk('court',p,{x,y},fast,1/rate) <= .1) break;
        }
      };
      const out = arrival('court','home');
      hold(out,1,0,() => out.x >= 1360);
      assert.equal(target('court',out.x,out.y),'travel');
      const back = arrival('court','west');
      hold(back,-1,0,() => back.x <= 260);
      assert(back.x <= 260 && back.y <= 515.1, `回家挂在圆桩 ${rate} Hz，${back.x},${back.y}`);
      hold(back,0,-1,() => back.y < 455);
      assert.equal(target('court',back.x,back.y),'house');
      const side = {x: 670, y: 550, facing: 'left'};
      hold(side,-1,0,() => side.x < 600);
      assert(side.x > 619, '不能正面穿入田地');
    }
  });
  check('桥口左右两边都能向上走到下竿点，桥外仍然是岸边', () => {
    for (const rate of [15,30,60,120,165]) for (const fast of [false,true]) {
      for (const x of [1055,1069,1073,1078,1079,1108,1137,1143,1146,1156]) {
        const p = { x, y: 547, facing: 'up' };
        for (let i = 0; i < rate * 1.5; i++) motion.walk('court',p,{x:0,y:-1},fast,1/rate);
        free('court',p.x,p.y);
        if (x < 1069 || x > 1146) assert(p.y > 460 && !target('court',p.x,p.y));
        else assert.equal(target('court',p.x,p.y),'fish',`桥口卡住 x=${x} 帧率 ${rate}`);
      }
    }
  });
  check('连续行走和反复贴墙都不进障碍物', () => {
    let seed = 207;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (const name of scenes) {
      const player = arrival(name,'west');
      for (let i=0;i<18000;i++) {
        const angle = Math.floor(random()*8) * Math.PI / 4;
        move(name,player,Math.cos(angle)*37,Math.sin(angle)*37);
        free(name,player.x,player.y);
      }
    }
  });
  check('旧存档位置可用时原样保留，卡墙、水中或越界时就近纠正', () => {
    const good = {x:337.2,y:470.8,facing:'right'};
    assert.deepEqual(resumePlayer('court','home',{scene:'court',...good}),good);
    assert.deepEqual(resumePlayer('room','home',{scene:'court',...good}),arrival('room'));
    for (const [name,x,y] of [['court',612,790],['court',830,166],['room',1207,526],
      ['village',712,550],['room',NaN,Infinity],['court',-22,95]]) {
      const p = resumePlayer(name,'home',{scene:name,x,y,facing:'left'});
      free(name,p.x,p.y);
      if (x === 612) assert(Math.hypot(p.x-x,p.y-y) < 24);
    }
  });
  check('镜头保持边界，室内整图居中，停下后收敛', () => {
    for (const size of [{width:980,height:582},{width:510,height:362},{width:1800,height:1200}]) {
      for (const p of [{x:21,y:112},{x:671,y:609},{x:1405,y:1036}]) {
        const v = motion.viewAt('court',p,size);
        assert(v.x <= 0 && v.y <= 0 && v.x + W*v.scale >= size.width - .01 && v.y + H*v.scale >= size.height - .01);
        const r = motion.viewAt('room',p,size);
        assert(Math.abs(r.x*2+W*r.scale-size.width) < .001 && Math.abs(r.y*2+H*r.scale-size.height) < .001);
        let next = motion.viewAt('court',{ x:417,y:423 },size);
        for(let i=0;i<120;i++) next = motion.viewAt('court',p,size,next,1/60);
        assert.deepEqual(next,motion.viewAt('court',p,size,next,1/60));
      }
    }
  });
  check('播种、浇水、收获两侧有落点，动作中不越格、业务只触发一次', () => {
    for (const [slot,plot] of centers.entries()) for (const sign of [-1,1]) for (const kind of ['plant','water','harvest']) {
      const p = {x:plot.x+sign*37,y:plot.y-31,facing:'down'};
      const job = farm.beginJob(kind,slot,p);
      let commits = 0, done = false;
      for (let i=0;i<150 && !done;i++) {
        const result = farm.stepJob(job,p,1/60,false);
        if (result.commit) commits++;
        done = result.done;
        free('court',p.x,p.y);
        assert.equal(courtPlotAt(p.x,p.y),slot);
      }
      assert(done);
      assert.equal(commits,kind === 'plant' ? 0 : 1);
      assert.equal(p.facing,sign < 0 ? 'right' : 'left');
    }
  });
  check('每帧裁切、鞋底和工具端点在图集内部，八向慢走和快走均有动作', () => {
    const dims = Object.fromEntries(frames.imagePaths.map(file => [file, size(file)]));
    for (const frame of frames.allFrames) {
      const [w,h] = dims[frame.src];
      const [x,y,sw,sh] = frame.crop;
      assert(x >= 0 && y >= 0 && sw > 0 && sh > 0 && sw+x <= w && sh+y <= h && frame.height > 0, frame.src);
      for (const [u,v] of [frame.feet,frame.tip].filter(Boolean)) assert(u >= x && u < x+sw && v >= y && v < y+sh, frame.src);
    }
    for (const facing of scene.COMPASS) {
      for (const fast of [false,true]) {
        const poses = new Set(Array.from({length:40},(_,d)=>frames.walkFrame(facing,true,d,fast)));
        assert(poses.size >= 3);
      }
    }
  });
  check('走跑切换保留支撑脚，原地撞墙不积攒步相', () => {
    const start = frames.stepPhase(1,8,false);
    assert.equal(start,1.5);
    assert.equal(frames.stepPhase(start,0,true),start);
    assert.equal(frames.stepPhase(start,10.5,true),2);
    assert.equal(frames.stepPhase(39,21,true),0);
  });
  check('八向输入、站姿和存档朝向一致，兼容四向旧存档', () => {
    const keys = ['w','wd','d','sd','s','sa','a','wa'];
    const poses = new Set();
    let saved;
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      setItem(k, v) { assert.equal(k,'cleo.home.pos.v1'); saved = v; },
      getItem() { return saved; },
    }});
    try {
      for (const [i,dir] of scene.COMPASS.entries()) {
        const p = { x:700,y:751,facing:'down' };
        motion.walk('room',p,motion.inputVector(new Set(keys[i])),false,.2);
        assert.equal(p.facing,dir);
        poses.add(frames.walkFrame(dir,false,0,false));
        scene.writeHomePos('room',p);
        assert.deepEqual(scene.readHomePos(),{scene:'room',...p});
      }
      assert.equal(poses.size,8);
      saved = JSON.stringify({scene:'room',x:706,y:722,facing:'unknown'});
      assert.equal(scene.readHomePos().facing,'down');
    } finally {
      if (original) Object.defineProperty(globalThis,'localStorage',original);
      else delete globalThis.localStorage;
    }
  });
  const rates = [15,24,30,50,60,90,120,144,165,240];
  check('顶着围栏、桥边、出门两侧或报社后墙时，提示的第一步确实可走', () => {
    for (const [name,x,y,dx,dy,dir,word] of [
      ['court',577,515,0,1,1,'往右'], ['court',108,1041,0,-1,1,'往右'],
      ['court',1079,445,-1,0,0,'往上'], ['room',576,946,0,1,1,'向右'],
      ['room',889,946,0,1,-1,'向左'], ['village',983,816,0,1,-1,'往左'],
      ['village',1168,816,0,1,1,'往右'],
    ]) {
      const p = {x,y,facing:'up'};
      const hit = obstacle(name,x+4*dx,y+4*dy);
      assert(hit);
      assert(routeTip(name,p,hit).includes(word));
      assert(motion.walk(name,p,{x:dir,y:dir?0:-1},false,.08)>16);
    }
  });
  function follow(name, p, x, y, rate, fast, distance) {
    const speed = fast ? motion.FAST_SPEED : motion.WALK_SPEED;
    for (let i = 0; i < Math.ceil(distance * rate / speed); i++) {
      const d = motion.walk(name,p,{x,y},fast,1/rate);
      free(name,p.x,p.y);
      if (d <= .1) break;
    }
    return p;
  }
  check('连续按键走过西路树根、报社、茶摊、商店和床尾，回程也能过', () => {
    for (const rate of rates) for (const fast of [false,true]) {
      const v = (x,y,a,b,d) => follow('village',{x,y,facing:'down'},a,b,rate,fast,d);
      const west = v(687,657,-1,0,720);
      assert.equal(target('village',west.x,west.y),'travel');
      assert(v(50,657,1,0,615).x > 610);
      assert(v(830,1028,1,0,365).x > 1150);
      assert(v(1190,1028,-1,0,365).x < 870);
      assert(v(543,680,0,1,330).y > 980);
      assert(v(543,1002,0,-1,340).y < 700);
      assert(v(323,455,1,-1,136).x > 408);
      assert(v(41,307,1,-1,107).y < 258);
      const p = follow('room',{x:1090,y:827,facing:'up'},0,-1,rate,fast,240);
      assert(Math.abs(p.y-695)<.15);
      assert(follow('room',p,-1,0,rate,fast,215).x < 895);
      assert(follow('room',p,1,0,rate,fast,270).x > 1090);
    }
    for (const [x,kind,dir] of [[105,'review','right'],[1346,'rest','left']]) {
      const p = {x,y:477};
      free('room',p.x,p.y);
      const spot = targetAt('room',p);
      assert.equal(spot.kind,kind);
      assert.equal(lookAt(spot,p),dir);
    }
  });
  check('不同帧率经过两段岸线接缝、桥头、篱笆转角与花丛都能继续前进', () => {
    for (const rate of rates) for (const fast of [false,true]) {
      const go = (x,y,a,b,d) => follow('court',{x,y,facing:'left'},a,b,rate,fast,d);
      assert(go(1304,458,0,-1,111).x > 1340,'池塘东岸 '+rate);
      assert(go(1386,413,-1,0,113).x < 1315,'水岸转弯 '+rate);
      assert(go(1079,480,-1,-1,126).y < 401,'左桥桩 '+rate);
      assert(go(1137,480,1,-1,126).y < 401,'右桥桩 '+rate);
      assert(go(630,1039,-1,0,106).x < 550,'田地东南角 '+rate);
      assert(go(21,1041,1,-1,106).x > 87,'田地西南角 '+rate);
      assert(go(131,429,0,1,110).y > 507,'绣球花右侧 '+rate);
      const old = resumePlayer('court','home',{scene:'court',x:73,y:429,facing:'upRight'});
      assert(Math.hypot(old.x-73,old.y-429) < 6);
      assert(go(old.x,old.y,1,-1,110).y < 367,'绣球花左侧 '+rate);
      assert(go(817,535,-1,0,335).x < 546,'回家圆木桩 '+rate);
      assert(go(817,563,-1,0,335).x > 619,'正面不能穿栏 '+rate);
    }
  });
  check('帧间隔不均时贴住芦苇能停稳，离桥绕到左桩再向上能回到下竿区', () => {
    // 连着走完一段路。固定帧率从整数点出发，容易错过两块占地相接的窄缝。
    const trips = [
      [1108,345,[['d',320],['ds',980],['s',290],['aw',750],['a',465],['w',615]]],
      [257,499,[['w',400],['d',900],['wd',900]]],
    ];
    for (const [x,y,actions] of trips) for (let seed = 1; seed <= 64; seed++) {
      let state = (seed+471)*1373;
      const random = () => (state = (Math.imul(state,1664525)+1013904223)>>>0) / 4294967296;
      const p = {x,y,facing:'down'}, s = stride.createStride(p.facing);
      for (const [dir,duration] of actions) {
        const input = motion.inputVector(new Set(dir));
        const intent = motion.motionFacing(input.x,input.y,p.facing);
        let stopped = 0, restarts = 0;
        for (let left = duration; left > 1e-6;) {
          const span = random()<.09 ? 42+33*random() : 5+random()*(seed%2?14:24);
          let ms = Math.min(left,span);
          if (ms<left && left-ms<4) ms = left/2;
          left -= ms;
          const d = motion.walk('court',p,input,false,ms/1000);
          const settling = stride.advanceStride(s,p.facing,d>.1?d:0,false,ms,false,intent);
          free('court',p.x,p.y);
          if (d<=.1) stopped += ms;
          else {
            if (stopped) restarts++;
            stopped = 0;
          }
          if (stopped>=280 && !settling) break;
        }
        assert.equal(restarts,0,`芦苇边停下后又迈步 ${x},${y} ${dir} 时序 ${seed}`);
      }
      if (x===1108) assert.equal(target('court',p.x,p.y),'fish',`左桥桩回程被挡，时序 ${seed}`);
      else assert(p.x>522 && p.x<527 && p.y>407 && p.y<412 && !s.moving);
    }
  });
  check('贴边保持按键时，角色不会在相邻方向间来回闪动', () => {
    const paths = [
      ['court',640,789,-1,-1], ['court',1104,546,-1,-1], ['court',698,541,1,-1],
      ['court',296,458,1,-1], ['village',1208,555,-1,-1], ['village',1331,375,1,-1],
      ['village',1071,749,1,-1], ['room',1100,782,1,-1], ['room',1051,822,-1,1],
    ];
    for (const [name,x,y,a,b] of paths) for (const rate of rates) for (const fast of [false,true]) {
      const p = {x,y,facing:'up'}, s = stride.createStride(p.facing);
      const intent = motion.motionFacing(a,b,p.facing);
      const history = [];
      for (let i=0;i<rate*2.5;i++) {
        const d = motion.walk(name,p,{x:a,y:b},fast,1/rate);
        if (d <= .1) break;
        stride.advanceStride(s,p.facing,d/motion.bodyScale(name),fast,1000/rate,false,intent);
        if (s.heading === history.at(-1)?.dir) continue;
        const old = history.at(-2);
        assert(!old || old.dir !== s.heading || (i-old.i)/rate >= .14, `${name} ${x},${y} 帧率 ${rate}`);
        history.push({i,dir:s.heading});
      }
    }
  });
  check('起步、换档、转身与收脚不会累积额外行程，短按不急刹，减少动态时直接停稳', () => {
    const s = stride.createStride('right');
    stride.advanceStride(s,'right',5,true,16,false);
    assert(!s.fast);
    stride.advanceStride(s,'right',18,true,55,false);
    assert(s.fast);
    stride.advanceStride(s,'left',12,true,16,false);
    assert.equal(s.heading,'downRight');
    for (let i=0;i<6;i++) stride.advanceStride(s,'left',5,true,16,false);
    assert.equal(s.heading,'left');
    const step = s.step;
    assert(stride.advanceStride(s,'left',0,false,16,false));
    const brake = stride.strideFrame(s);
    assert(stride.advanceStride(s,'left',0,false,61,false));
    assert.notEqual(stride.strideFrame(s),brake);
    assert(!stride.advanceStride(s,'left',0,false,55,false));
    assert.equal(s.step,step);
    assert.equal(stride.strideFrame(s),frames.walkFrame('left',false,0,false));
    stride.advanceStride(s,'left',4,false,16,false);
    assert(!stride.advanceStride(s,'left',0,false,16,false));
    stride.advanceStride(s,'right',44,true,16,true);
    assert(!stride.advanceStride(s,'right',0,false,16,true));
    assert.equal(s.heading,'right');
  });
  check('左右手弯腰、收花和抛竿有连续姿态，减少动态时直接显示等待和咬钩', () => {
    for (const side of ['left','right']) {
      const poses = (kind,times) => new Set(times.map(elapsed=>frames.farmFrame({kind,side,elapsed})));
      assert.equal(poses('harvest',[0,80,154,282,340,470,620]).size,7);
      assert.equal(poses('plant',[0,100,186,280]).size,4);
      assert.equal(poses('water',[0,125,265]).size,3);
    }
    const cast = [0,110,280,398,620].map(ms=>frames.fishFrame('waiting',ms));
    assert.equal(new Set(cast).size,5);
    assert(cast.every(f=>f.tip));
    assert.equal(frames.fishFrame('waiting',0,true),cast.at(-1));
    assert.equal(frames.fishFrame('bite',0,true),frames.fishFrame('bite',200));
    assert.notEqual(frames.fishFrame('bite',0),frames.fishFrame('bite',200));
    const poses = [...cast,frames.fishFrame('bite',0),frames.fishFrame('bite',200)];
    // 按图集鞋底的实际外缘检查，散开的两脚都要留在木板上。
    const shoes = [[262,358],[230,436],[757,1011],[140,432],[860,950],[834,1060],[245,459]];
    for (const [i,frame] of poses.entries()) for (const x of [1079,1086,1108,1124,1137]) {
      const shift = frames.fishingStep(frame,x);
      if (x === 1108) assert.equal(shift,0);
      for (const shoe of shoes[i]) {
        const foot = x + shift + (shoe-frame.feet[0]) * motion.BODY_HEIGHT / frame.height;
        assert(foot>=1068 && foot<=1148);
      }
    }
  });
  // 每个贴边动作重复四次，帧间隔随机起伏。脚步第一次停住后继续按住，
  // 才能看见长帧停、短帧重新动一下造成的反复转头。
  function variedWalk(name, x, y, input, intent, fast, sample) {
    const scale = motion.bodyScale(name);
    const p = {x,y,facing:'down'}, s = stride.createStride('down');
    let seed = ((x+7)*1957+y*731+(input.x*3+input.y)*13+(fast?619:0)+Math.imul(sample,378021))>>>0;
    const random = () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 4294967296;
    let time = 0, steps = 0, blocked = 0, restarts = 0, flips = 0;
    let last, prior, lastAt, priorAt, stop;
    const fail = reason => assert.fail(`${name} (${x},${y}) ${intent} ${fast?'跑':'走'} 变帧率 ${sample} · ${reason}`);
    while (time < 520) {
      const ms = random() < .13 ? 43+32*random() : 4.1+19*random();
      const fromX = p.x, fromY = p.y;
      const d = motion.walk(name,p,input,fast,ms/1000);
      const settling = stride.advanceStride(s,p.facing,d>.1?d/scale:0,fast,ms,false,intent);
      steps++;
      time += ms;
      if (obstacle(name,p.x,p.y)) fail('落在障碍内');
      if ((p.x-fromX)*input.x + (p.y-fromY)*input.y < -1e-5) fail('逆着按键滑退');
      if (d<=.1) {
        stop ??= {x:p.x, y:p.y};
        blocked += ms;
      } else {
        if (blocked && ++restarts>2) fail('在同一处反复起步');
        if (stop && Math.hypot(p.x-stop.x,p.y-stop.y)>5) fail('停住后自行滑出');
        blocked = 0;
      }
      if (last !== s.heading) {
        if (prior === s.heading && time-priorAt<140 && ++flips>2) fail('连续来回转头');
        prior = last; priorAt = lastAt;
        last = s.heading; lastAt = time;
      }
      if (blocked>=280 && !settling) break;
    }
    return steps;
  }
  // 改碰撞或步态时用 node scripts/test-world.mjs --sweep 全量重走，日常测试保留上面的短路线。
  if (process.argv.includes('--sweep')) check('全图贴边走跑，复查不同帧率下的落点和转向', () => {
    const inputs = ['w','wd','d','ds','s','sa','a','aw'].map(keys => motion.inputVector(new Set(keys)));
    const compare = [60,...rates.filter(n=>n!==60)];
    for (const name of scenes) {
      const scale = motion.bodyScale(name);
      let attempts = 0, steps = 0, varied = 0, variedSteps = 0;
      for (const cell of borders[name]) {
        const x = cell % W, y = Math.floor(cell/W);
        for (const input of inputs) {
          if (!obstacle(name,x+4*input.x,y+4*input.y)) continue;
          const intent = motion.motionFacing(input.x,input.y,'down');
          for (const fast of [false,true]) {
            let reference;
            for (const rate of compare) {
              const p = {x,y,facing:'down'}, s = stride.createStride('down');
              let last, prior, lastAt, priorAt, flips = 0, path = 0, n = 0;
              const fail = reason => assert.fail(`${name} (${x},${y}) ${intent} ${fast?'跑':'走'} ${rate} Hz · ${reason}`);
              attempts++;
              for (let i=0;i<Math.round(.48*rate);i++) {
                const fromX = p.x, fromY = p.y;
                const d = motion.walk(name,p,input,fast,1/rate);
                steps++;
                n++;
                if (obstacle(name,p.x,p.y)) fail('落在障碍内');
                if (d <= .1) break;
                if ((p.x-fromX)*input.x + (p.y-fromY)*input.y < -1e-5) fail('逆着按键滑退');
                path += d;
                stride.advanceStride(s,p.facing,d/scale,fast,1000/rate,false,intent);
                if (last !== s.heading) {
                  if (prior === s.heading && i-priorAt < .14*rate && ++flips > 2) fail('连续来回转头');
                  prior = last; priorAt = lastAt;
                  last = s.heading; lastAt = i;
                }
              }
              const distance = Math.hypot(p.x-x,p.y-y);
              if ((n > .3*rate && distance < 4) || (path > 10 && path > 1.55*distance)) fail('原地反复移动');
              // 约半个身宽。更大的差别通常表示某个帧率在接缝停住，另一档却继续走。
              const end = {x:Math.round(p.x), y:Math.round(p.y)};
              reference ??= end;
              if (Math.hypot(end.x-reference.x,end.y-reference.y) > 28) fail('落点与 60 Hz 相差超过 28 像素');
            }
            for (let sample = 0; sample < 4; sample++) {
              variedSteps += variedWalk(name,x,y,input,intent,fast,sample);
              varied++;
            }
          }
        }
      }
      console.log('  ',name,borders[name].length,'个起点',attempts,'次试走',steps,'步');
      console.log('  ',name,varied,'次变帧率试走',variedSteps,'步');
    }
  });
  console.log('手绘家园检查通过 ' + count + ' 组');
} finally {
  await server.close();
}
