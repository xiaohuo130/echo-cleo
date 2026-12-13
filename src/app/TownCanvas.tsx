/**
 * 回声庭院 / 村子 —— 可走的世界（canvas）。
 *
 * 这一版把独立预览里已经跑通的三张地图引擎搬进正式工程：
 *   · 庭院（courtyard）：屋子、池塘、田垄、西口进村
 *   · 村子（village）：广场与六位村民、西口回家
 *   · 小屋（interior）不在这里 —— 主工程原有 DOM 室内场景保留不动
 *
 * 设计口径（跟预览一致）：
 *   · 世界坐标固定 1448×1086，canvas 不缩放，靠 transform 做相机跟随
 *   · 轴分离碰撞：整步走不过去就只走 x 或只走 y，蹭着墙也能滑
 *   · 门洞是庭院屋门中央的一条缝，走进去自动进屋（带开关门动画）
 *   · 屋顶是前景层：走到屋后会被屋顶盖住，再半透明补画一次，保证看得见自己
 *
 * 与主工程的分工：
 *   · 卡册 / 存档 / 田垄面板仍在 HomeWindow 里（本组件不碰 localStorage）
 *   · 这里只负责「世界长什么样、人怎么走、走到哪儿触发什么」
 */
import { useEffect, useRef } from 'react';

export type WorldScene = 'court' | 'village' | 'room';
export type EntryGate = 'home' | 'west' | 'north';

type Props = {
  scene: WorldScene;
  from?: EntryGate;
  /** 走进屋门（HomeWindow 切到室内场景） */
  onEnterRoom: () => void;
  /** 走到田垄按 E（HomeWindow 打开田垄面板） */
  /** 走到栈桥尽头按 E：下竿钓鱼（D30，先答题再收竿） */
  onFish: () => void;
  /** 钓鱼状态（沿用设计稿 idle / wait / bite）：水面浮标就在画布上，不弹假水面 */
  fishPhase?: 'idle' | 'waiting' | 'bite';
  /** 钓鱼中按 E 收竿 */
  onReel?: () => void;
  onOpenFarm: () => void;
  /** 站在商店店主跟前按 E：打开商店（卖道具换墨点 / 升级背包） */
  onOpenShop?: () => void;
  /** 站在图书馆（图书管理员）跟前按 E：打开「学习」面板（D57） */
  onOpenLibrary?: () => void;
  /** 站在收藏室（馆员）跟前按 E：打开储物房（存/取道具，D61） */
  onOpenStorage?: () => void;
  /** 站在木匠跟前按 E：扩建土地 / 储物房（花墨点） */
  onOpenCarpenter?: () => void;
  /** 站在收藏室那位先生（时报员）跟前按 E：阅读题 / 英文新闻 / 翻译题 */
  onOpenPress?: () => void;
  /** 站在茶馆那位先生（听说先生）跟前按 E：听力 + 口语 */
  onOpenListen?: () => void;
  /** 站在田垄的某一格上按 E：直接操作那一格（0–N²-1），不打开面板 */
  onFarmAction?: (slot: number) => void;
  /* 每格今天是否已经浇过水：已浇的格子按 E 不再浇水，只提示明天再来 */
  farmWatered?: boolean[];
  farmStages?: readonly (string | null)[];
  /** 田垄边长 3/4/5：格子在同一片围栏里均分，sprite 等比缩。默认 3 */
  /** 两个户外场景之间走动 */
  onTravel: (next: WorldScene) => void;
  /** 一句话提示（给 HomeWindow 的状态条用） */
  onNotice: (text: string) => void;
  /** 从室内出来时门先全开、再自动关闭（首次打开家园不传） */
  doorOpenOnMount?: boolean;
  /**
   * 有面板盖在地图上（学习答题、田垄、商店、背包…）：整张地图的键盘输入全部停掉。
   * 否则面板里的按键会同时触发地图交互——2026-11-28 实测：种下后答完题再按 E，
   * 又被当成「对田垄按 E」，立刻弹出下一道题。
   */
  frozen?: boolean;
  /** 室内：走到门口按 E 回庭院 */
  onLeaveRoom?: () => void;
  /** 室内：书桌 / 书架 / 床 */
  onRoomAction?: (kind: 'review' | 'album' | 'rest') => void;
};

const W = 1448;
const H = 1086;

/* 下线位置：退出重进要回到上次站的地方，而不是每次回固定落点 */
const POS_KEY = 'cleo.home.pos.v1';
type SavedPos = { scene: WorldScene; x: number; y: number; facing: string };

/** 读上次的位置（HomeWindow 也用它决定进来是室内还是户外、哪张图） */
export function readHomePos(): SavedPos | null {
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<SavedPos>;
    if (!v || typeof v.x !== 'number' || typeof v.y !== 'number') return null;
    if (v.scene !== 'court' && v.scene !== 'village' && v.scene !== 'room') return null;
    return { scene: v.scene, x: v.x, y: v.y, facing: typeof v.facing === 'string' ? v.facing : 'down' };
  } catch {
    return null;
  }
}

function writeHomePos(pos: SavedPos) {
  try {
    localStorage.setItem(POS_KEY, JSON.stringify(pos));
  } catch {
    /* 隐私模式 / 配额满：忽略，不影响走路 */
  }
}

/* ---------- 素材：public/assets/town-* ---------- */

const FRAME_SRC: Record<string, string> = {
  idle: '/assets/town-cleo-idle.png',
  'front-a': '/assets/town-cleo-front-a.png',
  'front-b': '/assets/town-cleo-front-b.png',
  'back-a': '/assets/town-cleo-back-a.png',
  'back-b': '/assets/town-cleo-back-b.png',
  'walk-a': '/assets/town-cleo-walk-a.png',
  'walk-b': '/assets/town-cleo-walk-b.png',
  'walk-c': '/assets/town-cleo-walk-c.png',
  'walk-a-flip': '/assets/town-cleo-walk-a-flip.png',
  'walk-b-flip': '/assets/town-cleo-walk-b-flip.png',
  'walk-c-flip': '/assets/town-cleo-walk-c-flip.png',
};

/* 田垄作物四态（public/assets/farm/）：透明底 PNG，图底边中点就是根部，
   渲染时按 (格心 x − 宽/2, 根部 y − 高) 贴上去，不需要再裁切。 */
const CROP_SRC: Record<string, string> = {
  seed: '/assets/farm/crop-seed.png',
  sprout: '/assets/farm/crop-sprout.png',
  bud: '/assets/farm/crop-bud.png',
  bloom: '/assets/farm/crop-bloom.png',
};

const WALKING: Record<Facing, string[]> = {
  left: ['walk-a-flip', 'walk-b-flip', 'walk-c-flip'],
  right: ['walk-a', 'walk-b', 'walk-c'],
  up: ['back-a', 'back-b'],
  down: ['front-a', 'front-b'],
};

const SETTLED: Record<Facing, string> = {
  left: 'walk-b-flip',
  right: 'walk-b',
  up: 'back-a',
  down: 'idle',
};

const FOOT_ANCHOR: Record<string, number> = {
  idle: 292 / 308,
  'walk-a': 297 / 320,
  'walk-b': 297 / 320,
  'walk-c': 297 / 320,
  'walk-a-flip': 297 / 320,
  'walk-b-flip': 297 / 320,
  'walk-c-flip': 297 / 320,
  'front-a': 297 / 320,
  'front-b': 297 / 320,
  'back-a': 297 / 320,
  'back-b': 297 / 320,
};

type Facing = 'left' | 'right' | 'up' | 'down';

type Point = [number, number];

/* ---------- 村子里的六位村民（预览里的站位） ---------- */
const RESIDENTS = [
  { key: 'shop', x: 356, y: 474, name: '店主' },
  { key: 'workshop', x: 1101, y: 485, name: '木匠' },
  { key: 'library', x: 627, y: 380, name: '图书管理员' },
  { key: 'collection', x: 961, y: 1025, name: '馆员' },
  { key: 'tea', x: 561, y: 912, name: '茶馆店主' },
] as const;

/* 村口没有邮差立绘时也能显示；post 有立绘，留一组兜底不参与绘制 */
const NPC_SRC: Record<string, string> = {
  shop: '/assets/town-npc-shop.png',
  workshop: '/assets/town-npc-workshop.png',
  library: '/assets/town-npc-library.png',
  collection: '/assets/town-npc-collection.png',
  tea: '/assets/town-npc-tea.png',
  post: '/assets/town-npc-post.png',
};

/* ---------- 几何工具 ---------- */

function insidePolygon(px: number, py: number, vertices: Point[]): boolean {
  let inside = false;
  for (let i = 0; i < vertices.length; i++) {
    const [ax, ay] = vertices[i];
    const [bx, by] = vertices[(i + 1) % vertices.length];
    if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function nearEdge(px: number, py: number, vertices: Point[], padding: number): boolean {
  return vertices.some(([ax, ay], i) => {
    const [bx, by] = vertices[(i + 1) % vertices.length];
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - dx * t, py - ay - dy * t) < padding;
  });
}

/* 室内碰撞：墙、书架、床、桌都算实心（与预览 roomBlocked 一致） */
function roomBlocked(px: number, py: number): boolean {
  return (
    px < 80 ||
    px > 1365 ||
    py < 460 ||
    py > 1030 ||
    (py > 948 && (px < 594 || px > 855)) ||
    (px > 136 && px < 507 && py < 559) ||
    (px > 520 && px < 991 && py < 516) ||
    (px > 1003 && px < 1323 && py < 688)
  );
}

/* ---------- 场景数据（与预览逐点一致） ---------- */

const COURT_HOUSE: Point[] = [
  [69, 248], [90, 145], [91, 105], [251, 103], [308, 104], [408, 105],
  [411, 151], [431, 249], [411, 268], [411, 416], [92, 430], [92, 269],
];

const COURT_LAKE: Point[] = [
  [448, 235], [486, 174], [578, 154], [628, 143], [662, 90], [713, 68],
  [810, 55], [905, 51], [955, 26], [1034, 1], [1448, 0], [1448, 329],
  [1426, 368], [1392, 401], [1346, 426], [1301, 453], [1244, 483],
  [1205, 488], [1152, 474], [1108, 461], [1067, 473], [1020, 482],
  [969, 492], [910, 485], [830, 467], [744, 452], [700, 434], [636, 417],
  [585, 394], [550, 369], [531, 338], [524, 313], [501, 284], [466, 270],
];

const COURT_GARDEN = { left: 36, right: 623, top: 529, bottom: 1025 };
const COURT_GATE = { top: 820, bottom: 897 };

const COURT_BEDS: Point[][] = [
  [[1042, 1086], [1032, 1046], [1060, 990], [1119, 957], [1183, 939], [1241, 939], [1290, 917], [1352, 888], [1375, 850], [1448, 831], [1448, 1086]],
  [[718, 1086], [719, 1030], [742, 979], [763, 945], [768, 913], [796, 878], [818, 866], [853, 859], [904, 863], [940, 884], [958, 912], [946, 955], [913, 989], [877, 1008], [835, 1025], [787, 1062], [778, 1086]],
  [[715, 487], [731, 451], [762, 436], [797, 442], [821, 465], [831, 493], [806, 513], [758, 510]],
  [[0, 398], [29, 375], [72, 373], [106, 394], [144, 412], [151, 452], [118, 483], [78, 500], [29, 506], [0, 502]],
  [[398, 100], [465, 100], [500, 179], [540, 213], [566, 282], [568, 345], [612, 376], [666, 423], [721, 452], [754, 485], [736, 490], [662, 469], [586, 429], [515, 396], [462, 375], [404, 403]],
  [[713, 1086], [717, 1010], [735, 952], [750, 904], [770, 872], [790, 836], [822, 829], [837, 779], [866, 790], [914, 810], [958, 848], [980, 914], [972, 978], [928, 1010], [844, 1050], [810, 1086]],
  [[1077, 824], [1094, 750], [1158, 687], [1242, 639], [1310, 592], [1379, 555], [1448, 544], [1448, 1086], [1120, 1086], [1105, 1000], [1145, 927], [1180, 884]],
];

const COURT_ROOFS: Point[][] = [
  [[72, 244], [94, 150], [95, 110], [401, 110], [406, 151], [425, 240], [420, 251], [77, 254]],
];

const VILLAGE_BEDS: Point[][] = [
  [[205, 295], [504, 295], [504, 409], [458, 441], [207, 441]],
  [[542, 212], [826, 212], [826, 346], [542, 346]],
  [[914, 292], [1245, 292], [1245, 448], [959, 442], [916, 419]],
  [[247, 797], [502, 797], [502, 910], [247, 922]],
  [[1019, 605], [1236, 605], [1236, 726], [1085, 726], [1019, 720]],
  [[903, 818], [1214, 818], [1214, 986], [1062, 987], [952, 986], [903, 973]],
  [[1276, 168], [1360, 168], [1360, 354], [1283, 359]],
  [[76, 703], [231, 703], [231, 821], [76, 821]],
  [[160, 622], [224, 622], [224, 648], [160, 648]],
  [[178, 816], [224, 816], [224, 888], [162, 891], [162, 830]],
];

const VILLAGE_ROOFS: Point[][] = [
  [[182, 293], [210, 247], [211, 224], [504, 224], [504, 242], [529, 291], [528, 303], [185, 305]],
  [[517, 222], [546, 169], [548, 148], [816, 148], [825, 162], [848, 217], [848, 231], [519, 231]],
  [[890, 291], [915, 247], [918, 223], [1250, 223], [1253, 245], [1278, 291], [1278, 303], [893, 305]],
  [[991, 607], [1017, 558], [1020, 544], [1227, 543], [1235, 557], [1258, 602], [1258, 614], [995, 616]],
  [[227, 808], [249, 761], [252, 740], [494, 740], [503, 765], [525, 786], [519, 811], [230, 819]],
  [[879, 825], [904, 771], [908, 751], [1211, 751], [1217, 768], [1241, 819], [1240, 833], [884, 836]],
  [[1277, 158], [1313, 128], [1333, 128], [1363, 154], [1362, 168], [1282, 174]],
];

const COURT_SPOTS = [
  /* 自家屋门：站在门口按 E 进屋（2026-12-02 补：之前这里只有「前面走不过去」） */
  { kind: 'house' as const, x: 250, y: 470, name: '进屋' },
  { kind: 'farm' as const, x: 330, y: 780, name: '田垄 · 浇水' },
  /* 池塘栈桥尽头：站在这里按 E 下竿（先答题，答对才收得了鱼，D30 / D32） */
  { kind: 'fish' as const, x: 1108, y: 372, name: '下竿钓鱼' },
  { kind: 'travel' as const, x: 1418, y: 518, name: '沿西路进村' },
];

/* 田垄的横向范围（世界坐标 x）。底图里这块地的犁沟是横的，列方向没有纹理约束，
   所以列始终在围栏内均分；行不行 —— 行必须贴住底图上真实存在的那几条垄。 */
const COURT_FIELD = { left: 70, right: 590 };

const COURT_ROWS = [610, 696, 781, 871, 964];
const COURT_ROW_EDGES = [565, 653, 739, 826, 918, 1008];
const COURT_COLUMN_WIDTH = (COURT_FIELD.right - COURT_FIELD.left) / 5;
export const COURT_PLOT_CENTERS = COURT_ROWS.flatMap(y =>
  Array.from({ length: 5 }, (_, column) => ({ x: COURT_FIELD.left + (column + .5) * COURT_COLUMN_WIDTH, y }))
);

function paintPlotMark(ctx: CanvasRenderingContext2D, slot: number, selected: boolean) {
  const row = Math.floor(slot / 5);
  const column = slot % 5;
  const left = COURT_FIELD.left + column * COURT_COLUMN_WIDTH + 8;
  const right = left + COURT_COLUMN_WIDTH - 16;
  const top = COURT_ROW_EDGES[row] + 8;
  const bottom = COURT_ROW_EDGES[row + 1] - 8;
  ctx.strokeStyle = selected ? 'rgba(255,241,204,.92)' : 'rgba(249,219,169,.32)';
  ctx.lineWidth = selected ? 2 : 1;
  ctx.beginPath();
  for (const [x, y, dx, dy] of [[left, top, 1, 1], [right, top, -1, 1], [left, bottom, 1, -1], [right, bottom, -1, -1]]) {
    ctx.moveTo(x + dx * 9, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * 9);
  }
  ctx.stroke();
}

export function courtPlotAt(px: number, py: number): number {
  if (px < COURT_FIELD.left || px >= COURT_FIELD.right || py < 565 || py >= 1008) return -1;
  const column = Math.floor((px - COURT_FIELD.left) / COURT_COLUMN_WIDTH);
  const row = COURT_ROW_EDGES.findIndex(boundary => py < boundary) - 1;
  return row * 5 + column;
}

/* 储物房入口（D61）：认房子不认人。每栋房子的门前取围合多边形底边中点再往外 30px，
   玩家离它 90px 内就能按 E。商店 / 图书馆门口会先被各自 NPC 抢走，不冲突。 */
function doorSpotOf(poly: Point[]): { x: number; y: number } {
  let maxY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  for (const [px, py] of poly) {
    if (py > maxY) maxY = py;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
  }
  return { x: (minX + maxX) / 2, y: maxY + 30 };
}

/* 储物房入口（D61）：广场右上、邮筒隔壁那间小屋（VILLAGE_BEDS[4]，馆员正上方）。
   触发不靠单一坐标点：整栋屋子 + 门前一大片空地都算，站近一点按 E 就能开。 */
const STORAGE_BED = VILLAGE_BEDS[4];
const STORAGE_DOOR = doorSpotOf(STORAGE_BED);
const STORAGE_ZONE = (() => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [px, py] of STORAGE_BED) {
    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minY = Math.min(minY, py);
    maxY = Math.max(maxY, py);
  }
  return { left: minX - 90, right: maxX + 90, top: minY - 40, bottom: maxY + 170 };
})();
function inStorageZone(px: number, py: number) {
  return px >= STORAGE_ZONE.left && px <= STORAGE_ZONE.right && py >= STORAGE_ZONE.top && py <= STORAGE_ZONE.bottom;
}

const VILLAGE_SPOTS = [{ kind: 'travel' as const, x: 31, y: 670, name: '沿西路回家' }];

/* 室内四个点：与预览一致（门口 / 复习书 / 卡册 / 床） */
const ROOM_SPOTS = [
  { kind: 'room' as const, x: 723, y: 991, name: '回到庭院', act: 'leave' as const },
  { kind: 'room' as const, x: 315, y: 584, name: '复习词卡', act: 'review' as const },
  { kind: 'room' as const, x: 711, y: 541, name: '看看卡册', act: 'album' as const },
  { kind: 'room' as const, x: 1163, y: 711, name: '睡一会儿', act: 'rest' as const },
];

/* ---------- 组件 ---------- */

export default function TownCanvas({ scene, from, onEnterRoom, onLeaveRoom, onRoomAction, onFish, fishPhase = 'idle', onReel, onOpenFarm, onOpenShop, onOpenLibrary, onOpenStorage, onOpenCarpenter, onOpenPress, onOpenListen, onFarmAction, farmStages, farmWatered, onTravel, onNotice, doorOpenOnMount, frozen = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;
  /* 钓鱼状态走 ref：写进 deps 会重建画布、把角色弹回落点 */
  const fishPhaseRef = useRef(fishPhase);
  fishPhaseRef.current = fishPhase;
  /* 田垄回调同样走 ref：它依赖 garden 数据、每次浇水都会换新引用，
     写进 deps 会重建画布并把角色弹回落点 */
  const farmActionRef = useRef(onFarmAction);
  farmActionRef.current = onFarmAction;
  const farmStagesRef = useRef(farmStages);
  farmStagesRef.current = farmStages;
  const farmWateredRef = useRef(farmWatered);
  farmWateredRef.current = farmWatered;
  /* 面板开着时冻住键盘：走 ref 才不会因为 deps 加 frozen 而重建整张画布 */
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;
  /* 所有由 HomeWindow 传进来的回调都走 ref：
     HomeWindow 每次重渲染这些函数都是新引用，写进 effect deps 会让整张画布重建
     （重载底图+人物图），表现就是切 chip / 开面板时闪一下黑。 */
  const cbRef = useRef({
    onEnterRoom, onLeaveRoom, onRoomAction, onFish, onReel, onOpenFarm, onOpenShop, onOpenLibrary, onOpenStorage, onOpenCarpenter, onOpenPress, onOpenListen, onTravel,
  });
  cbRef.current = {
    onEnterRoom, onLeaveRoom, onRoomAction, onFish, onReel, onOpenFarm, onOpenShop, onOpenLibrary, onOpenStorage, onOpenCarpenter, onOpenPress, onOpenListen, onTravel,
  };
  /* 田垄边长放 ref：切 3×3 / 4×4 / 5×5 不该让整个 effect 重启（会重载底图和人物图） */

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    /* 底图已用 Real-ESRGAN 超分成 2 倍（庭院/室内 2896×2172、村庄 3440×2560）。
       画布缓冲同样按 2 倍建、上下文整体放大 2 倍：所有绘制代码仍写世界坐标（W/H），
       底图 drawImage(ground,0,0,W,H) 刚好 1:1 铺满缓冲，最后浏览器把 2896 缩到
       ~1929 设备像素显示——只缩不放，边缘才是实的。 */
    const S = 2;
    canvas.width = W * S;
    canvas.height = H * S;
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    ctx.setTransform(S, 0, 0, S, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    let disposed = false;
    let raf = 0;
    let cleanups: Array<() => void> = [];

    const load = (src: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(src));
        img.src = src;
      });

    const room = scene === 'room';
    const village = scene === 'village';
    const entry = from ?? (village ? 'west' : 'home');

    /* 庭院底图换成「空田」版：围栏内已是裸土，作物全部由 crop-*.png 现画 */
    const groundSrc = room
      ? '/assets/town-interior.jpg'
      : village
        ? '/assets/town-village.jpg'
        : '/assets/farm/farm-empty.jpg';
    const npcKeys = village ? RESIDENTS.map((r) => r.key) : [];
    const frameKeys = Object.keys(FRAME_SRC);
    /* 作物只在庭院需要 */
    const cropKeys = room || village ? [] : Object.keys(CROP_SRC);

    Promise.all([
      load(groundSrc),
      ...frameKeys.map((name) => load(FRAME_SRC[name])),
      ...npcKeys.map((key) => load(NPC_SRC[key])),
      ...cropKeys.map((key) => load(CROP_SRC[key])),
    ])
      .then(async ([groundImage, ...rest]) => {
        if (disposed) return;
        /* 底图按原尺寸 1:1 画进缓冲，缩放交给浏览器一次性完成 */
        const ground = groundImage;
        const frames = rest.slice(0, frameKeys.length) as HTMLImageElement[];
        const npcFrames = rest.slice(
          frameKeys.length,
          frameKeys.length + npcKeys.length,
        ) as HTMLImageElement[];
        const cropFrames = rest.slice(frameKeys.length + npcKeys.length) as HTMLImageElement[];
        const crops: Record<string, HTMLImageElement> = {};
        cropKeys.forEach((key, i) => {
          crops[key] = cropFrames[i];
        });
        const sprites: Record<string, HTMLImageElement> = {};
        Object.keys(FRAME_SRC).forEach((name, i) => {
          sprites[name] = frames[i];
        });
        const npcSprites: Record<string, HTMLImageElement> = {};
        npcKeys.forEach((key, i) => {
          npcSprites[key] = npcFrames[i];
        });

        /* 场景常量 */
        const house = village || room ? [] : COURT_HOUSE;
        const lake = village || room ? [] : COURT_LAKE;
        const beds = room ? [] : village ? VILLAGE_BEDS : COURT_BEDS;
        const roofs = room ? [] : village ? VILLAGE_ROOFS : COURT_ROOFS;
        const spots = room ? ROOM_SPOTS : village ? VILLAGE_SPOTS : COURT_SPOTS;
        const residents = village ? RESIDENTS.filter((r) => npcSprites[r.key]) : [];

        const roofLayers = roofs.map((outline) => {
          const path = new Path2D();
          path.moveTo(outline[0][0], outline[0][1]);
          for (const [vx, vy] of outline.slice(1)) path.lineTo(vx, vy);
          path.closePath();
          return { path, depth: Math.max(...outline.map(([, y]) => y)), outline };
        });

        const garden = village || room ? { left: 0, right: 0, top: 0, bottom: 0 } : COURT_GARDEN;
        const gate = COURT_GATE;
        const fence = (px: number, py: number) => {
          if (village || room) return false;
          const alongTopOrBottom =
            px >= garden.left && px <= garden.right && (Math.abs(py - garden.top) < 9 || Math.abs(py - garden.bottom) < 9);
          const alongSide =
            py > garden.top &&
            py < garden.bottom &&
            (Math.abs(px - garden.left) < 9 || (Math.abs(px - garden.right) < 9 && (py < gate.top || py > gate.bottom)));
          return alongTopOrBottom || alongSide;
        };
        const onDock = (px: number, py: number) => !village && !room && px >= 1081 && px <= 1135 && py >= 345 && py <= 503;
        const villageEdge = (px: number, py: number) => (px < 40 && (py < 645 || py > 695)) || py < 100 || py > 1040;
        const inDoorway = (px: number, py: number) => !village && !room && px > 232 && px < 282 && py > 404 && py < 438;

        const blocked = (px: number, py: number) =>
          room
            ? roomBlocked(px, py)
            : px < 22 ||
          px > 1426 ||
          py < 96 ||
          py > 1064 ||
          (village && villageEdge(px, py)) ||
          (!onDock(px, py) && (insidePolygon(px, py, lake) || nearEdge(px, py, lake, 16))) ||
          ((insidePolygon(px, py, house) || nearEdge(px, py, house, 6)) && !inDoorway(px, py)) ||
          fence(px, py) ||
          beds.some((bed) => insidePolygon(px, py, bed) || nearEdge(px, py, bed, 5)) ||
          roofs.some((roof) => insidePolygon(px, py, roof) || nearEdge(px, py, roof, 5)) ||
          (village && residents.some((npc) => Math.hypot(npc.x - px, npc.y - py) < 19));

        /* 落点：都推到出口交互半径（77px）之外，避免一进场就提示反向出口 */
        const initial = room
          ? { x: 723, y: 880 }
          : village
            ? entry === 'west'
              ? { x: 150, y: 670 }
              : { x: 670, y: 670 }
            : entry === 'west'
              ? { x: 1320, y: 518 }
              : entry === 'home'
                ? { x: 257, y: 520 }
                : { x: 257, y: 436 };

        const arrivalFacing: Facing = room ? 'up' : village ? (entry === 'west' ? 'right' : 'down') : entry === 'west' ? 'left' : 'down';

        /* 上次下线位置：还是这张地图就接着站，换了场景才用默认落点 */
        const saved = readHomePos();
        const resume = saved && saved.scene === scene ? saved : null;
        let x = resume ? Math.min(Math.max(resume.x, 40), W - 40) : initial.x;
        let y = resume ? Math.min(Math.max(resume.y, 40), H - 40) : initial.y;
        let facing: Facing = (resume?.facing as Facing) || arrivalFacing;
        let step = 0;
        let moving = false;
        /* 顶着障碍按住方向键不动时，隔一会儿提示一句「这边走不过去」（D62） */
        let blockedFor = 0;
        let lastBlockedNotice = -9999;
        let last = performance.now();
        let lastSave = 0;
        const keys = new Set<string>();

        /* 门：0=关，1=全开；只在开/关动画期间画，静止时保留底图那扇拱门 */
        const door = { p: doorOpenOnMount && !village && !room ? 1 : 0 };
        let doorTarget = 0;
        let entering = false;

        const paintDoor = () => {
          if (village || room || door.p <= 0.01 || door.p >= 0.99) return;
          const L = 233;
          const R = 281;
          const T = 318;
          const B = 430;
          const half = (R - L) / 2;
          ctx.save();
          ctx.beginPath();
          ctx.rect(L, T, R - L, B - T);
          ctx.clip();
          ctx.fillStyle = 'rgba(28,20,14,.78)';
          ctx.fillRect(L, T, R - L, B - T);
          ctx.fillStyle = '#a9784b';
          ctx.fillRect(L - door.p * half, T, half, B - T);
          ctx.fillRect(R - half + door.p * half, T, half, B - T);
          ctx.restore();
        };

        const nearSpot = () =>
          spots.find((spot) => Math.hypot(spot.x - x, spot.y - y) < 77) ?? null;

        const paintResidents = (front: boolean) => {
          for (const npc of residents) {
            if ((npc.y > y) !== front) continue;
            const sprite = npcSprites[npc.key];
            if (!sprite) continue;
            const height = 102;
            const width = (sprite.width * height) / sprite.height;
            ctx.fillStyle = 'rgba(92,68,44,.22)';
            ctx.beginPath();
            ctx.ellipse(npc.x, npc.y - 1, 13, 4, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.drawImage(sprite, npc.x - width / 2, npc.y - height, width, height);
          }
        };

        const camera = () => {
          const vw = wrap.clientWidth;
          const vh = wrap.clientHeight;
          if (!vw || !vh) return;
          // 室内是一间小屋：整图缩放到一屏看全（书桌 / 书架 / 床 / 门口都在画面里），
          // 不做相机跟随，否则视口只有 1.77 宽高比、会裁掉上半间屋子。
          if (room) {
            const k = Math.min(vw / W, vh / H);
            const ox = (vw - W * k) / 2;
            const oy = (vh - H * k) / 2;
            canvas.style.transformOrigin = '0 0';
            canvas.style.transform = `translate(${ox}px, ${oy}px) scale(${k})`;
            return;
          }
          const cx = Math.max(0, Math.min(W - vw, x - vw / 2));
          const cy = Math.max(0, Math.min(H - vh, y - vh / 2));
          canvas.style.transform = `translate(${-cx}px, ${-cy}px)`;
        };

        /* 站在门口按 E 进屋：不做开门动画，门就是画在底图上的那扇门 */
        const enterRoom = () => {
          if (village || room || entering) return;
          entering = true;
          keys.clear();
          cbRef.current.onEnterRoom();
        };

        const onKeyDown = (event: KeyboardEvent) => {
          /* 面板盖在地图上（答题 / 田垄 / 商店…）：整张地图一个键都不接。
             否则面板里的 E 会被地图再吃一次——种下答完题马上按 E 又弹一道题。 */
          if (frozenRef.current) {
            keys.clear();
            return;
          }
          /* 焦点在输入框里（田里答题、图书馆、搜索等）：一个键都不抢。
             否则 w/a/s/d 会被 preventDefault 吃掉——玩家输「ad」输不进去，
             角色却还在走（2026-11-28 用户实测就是这个现象）。 */
          const target = event.target as HTMLElement | null;
          const tag = target?.tagName?.toLowerCase();
          if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
            return;
          }
          const key = event.key.toLowerCase();
          if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
            event.preventDefault();
            keys.add(key);
            return;
          }
          if (key !== 'e' || event.repeat) return;
          /* 钓鱼中（浮标在水里）：E 等于收竿，交给 HomeWindow 判定咬没咬钩 */
          if (fishPhaseRef.current !== 'idle') {
            event.preventDefault();
            cbRef.current.onReel?.();
            return;
          }
          /* 庭院：站在自家门前按 E 进屋（不做门洞过场，门保持底图原样） */
          if (!village && !room && x > 200 && x < 330 && y > 390 && y < 535) {
            event.preventDefault();
            enterRoom();
            return;
          }
          /* 田垄：站在哪一格旁边就操作哪一格（设计稿 nearestPlot 的同一套逻辑），
             不再先弹一个 3×3 面板再点。空格交给 HomeWindow 打开选卡。 */
          if (!village && !room && farmActionRef.current) {
            const plot = courtPlotAt(x, y);
            if (plot >= 0) {
              event.preventDefault();
              /* 每格每天只能浇一次：已浇过的格子按 E 只提醒，不再打开浇水面板 */
              if (farmWateredRef.current?.[plot] && farmStagesRef.current?.[plot] !== 'bloom') {
                noticeRef.current('这格今天浇过了，明天再来');
                return;
              }
              farmActionRef.current(plot);
              return;
            }
          }
          /* 商店店主：站在他跟前按 E 打开商店（卖道具换墨点 / 升级背包）。
             这个判定要排在 nearSpot() 之前，否则站在店门口会被传送点抢走。 */
          if (village && !room && cbRef.current.onOpenShop) {
            const shopNpc = RESIDENTS.find((r) => r.key === 'shop');
            if (shopNpc && Math.hypot(shopNpc.x - x, shopNpc.y - y) < 48) {
              event.preventDefault();
              cbRef.current.onOpenShop?.();
              return;
            }
          }
          /* 图书馆：站在图书管理员跟前按 E 打开「学习」（选范围 / 数量或时间 / 混着复习） */
          if (village && !room && cbRef.current.onOpenLibrary) {
            const libraryNpc = RESIDENTS.find((r) => r.key === 'library');
            if (libraryNpc && Math.hypot(libraryNpc.x - x, libraryNpc.y - y) < 48) {
              event.preventDefault();
              cbRef.current.onOpenLibrary?.();
              return;
            }
          }
          /* 储物房：只认广场右上那间小屋的门口（认房子不认人，D61） */
          if (village && !room && cbRef.current.onOpenStorage) {
            if (inStorageZone(x, y)) {
              event.preventDefault();
              cbRef.current.onOpenStorage?.();
              return;
            }
          }
          /* 木匠：给他扩建土地 / 储物房（花墨点，站在摊位前就能开） */
          if (village && !room && cbRef.current.onOpenCarpenter) {
            const carpenterNpc = RESIDENTS.find((r) => r.key === 'workshop');
            if (carpenterNpc && Math.hypot(carpenterNpc.x - x, carpenterNpc.y - y) < 58) {
              event.preventDefault();
              cbRef.current.onOpenCarpenter?.();
              return;
            }
          }
          /* 时报员：收藏室门前那位先生，做阅读题 / 英文新闻 / 翻译题 */
          if (village && !room && cbRef.current.onOpenPress) {
            const pressNpc = RESIDENTS.find((r) => r.key === 'collection');
            if (pressNpc && Math.hypot(pressNpc.x - x, pressNpc.y - y) < 58) {
              event.preventDefault();
              cbRef.current.onOpenPress?.();
              return;
            }
          }
          /* 听说先生：茶馆门口那位，练听力和口语 */
          if (village && !room && cbRef.current.onOpenListen) {
            const listenNpc = RESIDENTS.find((r) => r.key === 'tea');
            if (listenNpc && Math.hypot(listenNpc.x - x, listenNpc.y - y) < 58) {
              event.preventDefault();
              cbRef.current.onOpenListen?.();
              return;
            }
          }
          const spot = nearSpot();
          if (!spot) return;
          event.preventDefault();
          if (room) {
            const rs = spot as (typeof ROOM_SPOTS)[number];
            if (rs.act === 'leave') cbRef.current.onLeaveRoom?.();
            else cbRef.current.onRoomAction?.(rs.act);
            return;
          }
          if (spot.kind === 'farm') return;
          if (spot.kind === 'house') {
            enterRoom();
            return;
          }
          if (spot.kind === 'fish') {
            if (!onDock(x, y) || y > 405) return;
            x = 1108;
            y = 372;
            facing = 'up';
            keys.clear();
            cbRef.current.onFish();
          }
          else cbRef.current.onTravel(village ? 'court' : 'village');
        };
        const onKeyUp = (event: KeyboardEvent) => keys.delete(event.key.toLowerCase());
        const onBlur = () => keys.clear();

        let visibleStages = farmStagesRef.current?.slice() ?? [];
        /* 格心按当前边长算一次：边长不变就不重算（每帧算 25 个点没必要） */
        const plotCenters = COURT_PLOT_CENTERS;
        let farmMotion: { x: number; y: number; started: number; water: boolean; harvest: boolean } | null = null;
        let castStarted: number | null = null;
        const tick = (now: number) => {
          const dt = Math.min((now - last) / 1000, 0.05);
          last = now;
          /* 边长被切了（?field=4/5 或开地升级）：格心重算，已种的仍按 slot 落在新格心上 */

          const currentStages = farmStagesRef.current;
          if (!village && !room && currentStages) {
            const changed = currentStages.findIndex((stage, i) => stage !== visibleStages[i]);
            if (changed >= 0 && plotCenters[changed]) {
              const plot = plotCenters[changed];
              const stage = currentStages[changed];
              if (Math.hypot(plot.x - x, plot.y - y) <= 75) {
                farmMotion = { ...plot, started: now, water: !!stage && stage !== 'seed', harvest: !stage };
                const dx = plot.x - x;
                const dy = plot.y - y;
                facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
              }
              visibleStages = currentStages.slice();
            }
          }
          if (farmMotion && now - farmMotion.started >= 620) farmMotion = null;
          if (fishPhaseRef.current === 'idle') castStarted = null;
          else castStarted ??= now;

          if (door.p !== doorTarget) {
            door.p += (doorTarget - door.p) * Math.min(1, dt * 9);
            if (Math.abs(doorTarget - door.p) < 0.02) door.p = doorTarget;
          }
          /* 进屋只按 E（预览里那套「走进门洞自动过场」已按用户要求去掉，
             门就是画在底图上的门，不做滑动动画） */

          let dx = Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'));
          let dy = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
          /* 下竿时人钉在栈桥上：浮标固定落在那片水面，走动会把鱼线扯断 */
          if (fishPhaseRef.current !== 'idle' || farmMotion) { dx = 0; dy = 0; }
          const distance = Math.hypot(dx, dy);
          const stride = dt * 240;
          moving = false;
          if (distance > 0) {
            const nx = x + (dx / distance) * stride;
            const ny = y + (dy / distance) * stride;
            const px = x;
            const py = y;
            if (!blocked(nx, y)) x = nx;
            if (!blocked(x, ny)) y = ny;
            moving = x !== px || y !== py;
            if (moving) {
              facing = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
              step += dt;
              blockedFor = 0;
            } else {
              /* 按住方向键却走不动：0.35s 后提示一次，之后 3 秒不再重复 */
              blockedFor += dt;
              if (blockedFor >= 0.35 && now - lastBlockedNotice > 3000) {
                lastBlockedNotice = now;
                blockedFor = 0;
                noticeRef.current('这个方向走不过去');
              }
            }
          }

          ctx.clearRect(0, 0, W, H);
          ctx.drawImage(ground, 0, 0, W, H);
          if (!village && !room) {
            /* 空田底图已经画好裸土，这里只按阶段贴作物 sprite：
               锚点 (格心 x − 宽/2, 根部 y − 高)，sprite 底边中点就是根部。
               4×4、5×5 格子变小，sprite 按 3/边长 等比缩，脚底仍钉在格心。 */
            const cropScale = 0.6;
            const selectedPlot = courtPlotAt(x, y);
            plotCenters.forEach(({ x: px, y: py }, index) => {
              paintPlotMark(ctx, index, index === selectedPlot);
              const stage = farmStagesRef.current?.[index];
              if (!stage) return;
              const art = crops[stage];
              if (!art) return;
              const sw = art.width * cropScale;
              const sh = art.height * cropScale;
              ctx.drawImage(art, px - sw / 2, py - sh, sw, sh);
            });
          }
          camera();
          paintResidents(false);

          /* 室内是整图缩放到一屏（k≈0.48），124 的老尺寸会缩成 60px、比书桌还矮；
             按屋子里的家具尺度（床约 420 世界像素长）把人放到 300。 */
          const size = room ? 300 : 124;

          ctx.fillStyle = 'rgba(92,68,44,.22)';
          ctx.beginPath();
          ctx.ellipse(x, y - 2, size * 0.16, size * 0.042, 0, 0, Math.PI * 2);
          ctx.fill();

          const sequence = WALKING[facing];
          const frame = moving ? sequence[Math.floor(step / 0.13) % sequence.length] : SETTLED[facing];
          const sprite = sprites[frame] ?? sprites.idle;
          const anchor = FOOT_ANCHOR[frame] ?? FOOT_ANCHOR.idle;
          const progress = farmMotion ? (now - farmMotion.started) / 620 : 0;
          const height = size - 8 * Math.sin(Math.PI * progress);
          ctx.drawImage(sprite, x - size / 2, y - height * anchor, size, height);
          if (farmMotion) {
            ctx.fillStyle = farmMotion.water ? '#86aeb1' : '#d3b17a';
            for (let i = 0; i < 4; i++) {
              const t = Math.max(0, Math.min(1, progress * 1.4 - i * .09));
              const travel = farmMotion.harvest ? 1 - t : t;
              ctx.beginPath();
              ctx.ellipse(x + (farmMotion.x - x) * travel + (i - 1.5) * 4,
                y - 52 + (farmMotion.y - y + 47) * travel - Math.sin(Math.PI * travel) * 12,
                2.5, 4, -.35, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          paintDoor();
          paintResidents(true);

          /* ── 钓鱼：鱼线 + 浮标就画在池塘水面上（沿设计稿：wait 上下浮、bite 急速下潜） ── */
          if (fishPhaseRef.current !== 'idle' && !room) {
            const cast = Math.min(1, (now - (castStarted ?? now)) / 520);
            const bobX = x + 32 + (1120 - x - 32) * cast;
            const t = now / 1000;
            const bobY = y - 105 + (300 - y + 105) * cast - Math.sin(Math.PI * cast) * 30
              + (fishPhaseRef.current === 'bite' ? Math.abs(Math.sin(t * 9)) * 5 : Math.sin(t * 2.2) * 2.4);
            ctx.save();
            /* 鱼线：从手边甩到浮标，带一点弧度 */
            const tipX = x + 32;
            const tipY = y - 105;
            ctx.strokeStyle = '#82674d';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(x + 14, y - 49);
            ctx.quadraticCurveTo(x + 28, y - 82, tipX, tipY);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(244,239,228,.75)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(tipX, tipY);
            ctx.quadraticCurveTo((tipX + bobX) / 2 + 12, (tipY + bobY) / 2 - 8, bobX, bobY);
            ctx.stroke();
            /* 水面涟漪 */
            ctx.strokeStyle = 'rgba(244,239,228,.34)';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.ellipse(bobX, bobY + 4, 16 + Math.sin(t * 2.2) * 3, 5, 0, 0, Math.PI * 2);
            ctx.stroke();
            /* 浮标：上朱下纸，咬钩时放大一圈 */
            const bs = fishPhaseRef.current === 'bite' ? 1.3 : 1;
            ctx.beginPath();
            ctx.arc(bobX, bobY, 5.4 * bs, 0, Math.PI * 2);
            ctx.fillStyle = '#f4efe4';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(bobX, bobY, 5.4 * bs, Math.PI, Math.PI * 2);
            ctx.fillStyle = '#c0392b';
            ctx.fill();
            ctx.strokeStyle = 'rgba(34,48,79,.5)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.arc(bobX, bobY, 5.4 * bs, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();

            /* 头顶提示：与「E · …」同一套墨色胶囊，咬钩时转朱 */
            const fLabel = fishPhaseRef.current === 'bite' ? '咬钩了 · 按 E 收竿' : '等鱼咬钩 · 按 E 收竿';
            const fFont = 24;
            ctx.save();
            ctx.font = `${fFont}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const fw = ctx.measureText(fLabel).width;
            const padX = 12;
            const fh = fFont + 12;
            const fbX = Math.max(8, Math.min(bobX - fw / 2 - padX, W - fw - padX * 2 - 8));
            const fbY = bobY - 46 - fh;
            const canRound = typeof ctx.roundRect === 'function';
            ctx.fillStyle = fishPhaseRef.current === 'bite' ? 'rgba(192,57,43,.84)' : 'rgba(34,48,79,.66)';
            ctx.beginPath();
            if (canRound) ctx.roundRect(fbX, fbY, fw + padX * 2, fh, fh / 2);
            else ctx.rect(fbX, fbY, fw + padX * 2, fh);
            ctx.fill();
            ctx.strokeStyle = 'rgba(179,146,90,.55)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            if (canRound) ctx.roundRect(fbX, fbY, fw + padX * 2, fh, fh / 2);
            else ctx.rect(fbX, fbY, fw + padX * 2, fh);
            ctx.stroke();
            ctx.fillStyle = '#f4efe4';
            ctx.fillText(fLabel, fbX + fw / 2 + padX, fbY + fh / 2 + 1);
            ctx.restore();
          }

          /* 前景：屋顶/树丛盖在角色上面 */
          for (const layer of roofLayers) {
            if (y >= layer.depth) continue;
            ctx.save();
            ctx.clip(layer.path);
            ctx.drawImage(ground, 0, 0, W, H);
            ctx.restore();
          }
          /* 被屋顶盖住时半透明补画一次，否则看不见自己 */
          if (roofLayers.some((layer) => y < layer.depth && insidePolygon(x, y, layer.outline))) {
            ctx.save();
            ctx.globalAlpha = 0.38;
            ctx.drawImage(sprite, x - size / 2, y - size * anchor, size, size);
            ctx.restore();
          }

          /* 靠近 NPC 的交互提示：画在 NPC 头顶，和玩家头顶的田垄/门提示分开，
             免得两个胶囊叠在一起。只有真的能按 E 的 NPC 才提示。 */
          const npcHint = (() => {
            if (!village || room || fishPhaseRef.current !== 'idle') return null;
            /* 商店 / 图书馆 / 木匠 / 时报员的 NPC 优先：站在他们跟前时先提示各自的面板 */
            const near = RESIDENTS
              .filter(
                (r) =>
                  r.key === 'shop' ||
                  r.key === 'library' ||
                  r.key === 'workshop' ||
                  r.key === 'collection' ||
                  r.key === 'tea',
              )
              .map((r) => ({ key: r.key, x: r.x, y: r.y, d: Math.hypot(r.x - x, r.y - y) }))
              .filter((r) => r.d < (r.key === 'workshop' || r.key === 'collection' || r.key === 'tea' ? 58 : 48))
              .sort((a, b) => a.d - b.d)[0];
            if (near) {
              const label =
                near.key === 'shop'
                  ? 'E · 商店'
                  : near.key === 'library'
                    ? 'E · 图书馆'
                    : near.key === 'workshop'
                      ? 'E · 木匠'
                      : near.key === 'collection'
                        ? 'E · 时报员'
                        : 'E · 听说先生';
              return { label, x: near.x, y: near.y };
            }
            /* 其余情况：站进那间储物房的触发区就提示；其他屋子不提示 */
            if (inStorageZone(x, y)) {
              return { label: 'E · 储物房', x: STORAGE_DOOR.x, y: STORAGE_DOOR.y };
            }
            return null;
          })();
          if (npcHint) {
            const font = Math.round(size * 0.15);
            const boxH = Math.round(font * 1.6);
            ctx.font = `${font}px "Noto Serif SC", "Songti SC", system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const boxW = Math.round(ctx.measureText(npcHint.label).width + font * 1.6);
            const bx = Math.max(12, Math.min(npcHint.x - boxW / 2, W - boxW - 12));
            const top = npcHint.y - 148;
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') ctx.roundRect(bx, top, boxW, boxH, boxH / 2);
            else ctx.rect(bx, top, boxW, boxH);
            /* 朱色胶囊：一眼看出「这里能按 E」 */
            ctx.fillStyle = 'rgba(192, 57, 43, 0.82)';
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(179, 146, 90, 0.55)';
            ctx.stroke();
            ctx.fillStyle = '#f4efe4';
            ctx.fillText(npcHint.label, bx + boxW / 2, top + boxH / 2);
            ctx.textBaseline = 'alphabetic';
          }

          /* 钓鱼中不显示「下竿钓鱼」，头顶换成浮标上方那条提示 */
          const plot = !village && !room ? courtPlotAt(x, y) : -1;
          const targetSpot = nearSpot();
          const plotStage = farmStagesRef.current?.[plot];
          /* 今天已浇过：提示不再写「E」，改成明天再来；按 E 由上面的拦截负责 */
          const plotWatered = plot >= 0 && !!plotStage && plotStage !== 'bloom' && !!farmWateredRef.current?.[plot];
          const spot = fishPhaseRef.current !== 'idle' ? null : plot >= 0
            ? { name: !plotStage ? '种卡' : plotStage === 'bloom' ? '收获' : plotWatered ? '今天浇过了 · 明天再来' : '浇水' }
            : targetSpot?.kind === 'farm' ? null : targetSpot;
          /* 站在 NPC 跟前时，NPC 头顶已经有提示了，玩家头顶不再叠一个 */
          if (spot && !npcHint) {
            /* 交互提示做轻：小字号 + 墨色半透明胶囊 + 纸色字。
               室内是整图缩到一屏（约 0.48 倍），字号按世界像素给，别跟着 300 的人物尺寸放大。 */
            const labelFont = room ? 24 : Math.round(size * 0.15);
            const boxH = Math.round(labelFont * 1.6);
            const labelTop = y - size * 0.91 - boxH - 6;
            ctx.font = `${labelFont}px "Noto Serif SC", "Songti SC", system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            /* 已浇过：提示换成纸底墨字的「说明」，不带 E 键前缀，视觉上也弱一档 */
            const dimTip = plot >= 0 && plotWatered;
            const label = dimTip ? spot.name : 'E · ' + spot.name;
            const boxW = Math.round(ctx.measureText(label).width + labelFont * 1.6);
            const bx = Math.max(12, Math.min(x - boxW / 2, W - boxW - 12));
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') {
              ctx.roundRect(bx, labelTop, boxW, boxH, boxH / 2);
            } else {
              ctx.rect(bx, labelTop, boxW, boxH);
            }
            ctx.fillStyle = dimTip ? 'rgba(244, 239, 228, 0.9)' : 'rgba(34, 48, 79, 0.62)';
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = dimTip ? 'rgba(34, 48, 79, 0.3)' : 'rgba(179, 146, 90, 0.5)';
            ctx.stroke();
            ctx.fillStyle = dimTip ? '#5a6478' : '#f4efe4';
            ctx.fillText(label, bx + boxW / 2, labelTop + boxH / 2);
            ctx.textBaseline = 'alphabetic';
          }

          /* 面向走不过去的地方：不用撞上、也不用按键，靠近就提示一句（D63）。
             只在没有 E 提示时出现，免得两个胶囊叠在一起。 */
          const aheadDx = facing === 'left' ? -1 : facing === 'right' ? 1 : 0;
          const aheadDy = facing === 'up' ? -1 : facing === 'down' ? 1 : 0;
          const aheadBlocked =
            fishPhaseRef.current === 'idle' &&
            [26, 44, 64].some((d) => blocked(x + aheadDx * d, y + aheadDy * d));
          if (aheadBlocked && !spot && !npcHint) {
            const tipFont = room ? 22 : Math.round(size * 0.13);
            const tipH = Math.round(tipFont * 1.7);
            const tipTop = y - size * 0.98 - tipH - 4;
            const tipLabel = '前面走不过去';
            ctx.font = `${tipFont}px "Noto Serif SC", "Songti SC", system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const tipW = Math.round(ctx.measureText(tipLabel).width + tipFont * 1.5);
            const tipX = Math.max(12, Math.min(x - tipW / 2, W - tipW - 12));
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') ctx.roundRect(tipX, tipTop, tipW, tipH, tipH / 2);
            else ctx.rect(tipX, tipTop, tipW, tipH);
            /* 纸底朱字：说明型提示，比 E 提示弱一档 */
            ctx.fillStyle = 'rgba(244, 239, 228, 0.92)';
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(192, 57, 43, 0.38)';
            ctx.stroke();
            ctx.fillStyle = '#a8372c';
            ctx.fillText(tipLabel, tipX + tipW / 2, tipTop + tipH / 2);
            ctx.textBaseline = 'alphabetic';
          }

          /* 位置落盘：约 0.8 秒一次，退出重登从这里接着站 */
          const stamp = performance.now();
          if (stamp - lastSave > 800) {
            lastSave = stamp;
            writeHomePos({ scene, x, y, facing });
          }

          raf = requestAnimationFrame(tick);
        };

        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', onBlur);
        raf = requestAnimationFrame(tick);

        cleanups = [
          () => window.removeEventListener('keydown', onKeyDown),
          () => window.removeEventListener('keyup', onKeyUp),
          () => window.removeEventListener('blur', onBlur),
        ];
      })
      .catch(() => {
        noticeRef.current('场景素材没加载出来');
      });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      cleanups.forEach((fn) => fn());
    };
  }, [scene, from]);

  return (
    <div className="town-world" ref={wrapRef} data-scene={scene}>
      <canvas ref={canvasRef} width={W} height={H} className="town-canvas" />
    </div>
  );
}
