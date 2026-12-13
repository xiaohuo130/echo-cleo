import type { Rarity, WordCard } from '../types';

/**
 * 内置卡池（首期）。
 *
 * 插画只画物件、图内无字，按稀有度共用 `cards/ink/{n,r,sr,ssr}.jpg`
 * （每词一张插画是终态，资产还没补齐前先共用，卡面工艺由 CSS 按 data-rarity 切）。
 * 释义用初中可读的英文写，避免超纲（T0 口径）。
 */
type PoolWord = Pick<
  WordCard,
  'word' | 'phonetic' | 'pos' | 'enDef' | 'example' | 'exampleZh' | 'zh'
> & { rarity: Rarity };

export const CARD_POOL: PoolWord[] = [
  // ---------------- N ----------------
  {
    word: 'desk', phonetic: '/desk/', pos: 'n.', rarity: 'N',
    enDef: 'a table you sit at to read or write',
    example: 'My books are on the desk.', exampleZh: '我的书在书桌上。', zh: '书桌',
  },
  {
    word: 'lamp', phonetic: '/læmp/', pos: 'n.', rarity: 'N',
    enDef: 'a thing that gives light in a room',
    example: 'She turned on the lamp.', exampleZh: '她打开了灯。', zh: '灯',
  },
  {
    word: 'seed', phonetic: '/siːd/', pos: 'n.', rarity: 'N',
    enDef: 'a small thing you plant to grow a plant',
    example: 'Every card starts as a seed.', exampleZh: '每一张卡都从一粒种子开始。', zh: '种子',
  },
  {
    word: 'cup', phonetic: '/kʌp/', pos: 'n.', rarity: 'N',
    enDef: 'a small round thing you drink from',
    example: 'A cup of tea helps me wake up.', exampleZh: '一杯茶帮我清醒。', zh: '杯子',
  },
  {
    word: 'rain', phonetic: '/reɪn/', pos: 'n.', rarity: 'N',
    enDef: 'water that falls from the sky',
    example: 'The rain stopped before noon.', exampleZh: '雨在中午前停了。', zh: '雨',
  },
  {
    word: 'window', phonetic: '/ˈwɪndəʊ/', pos: 'n.', rarity: 'N',
    enDef: 'a glass part of a wall that lets in light',
    example: 'Open the window, please.', exampleZh: '请打开窗户。', zh: '窗户',
  },
  {
    word: 'path', phonetic: '/pɑːθ/', pos: 'n.', rarity: 'N',
    enDef: 'a way you walk along',
    example: 'A narrow path leads to the lake.', exampleZh: '一条小路通向湖边。', zh: '小路',
  },
  {
    word: 'cat', phonetic: '/kæt/', pos: 'n.', rarity: 'N',
    enDef: 'a small animal with soft fur and a long tail',
    example: 'The cat sleeps by the fire.', exampleZh: '猫在火边睡觉。', zh: '猫',
  },
  {
    word: 'bread', phonetic: '/bred/', pos: 'n.', rarity: 'N',
    enDef: 'food made from flour and baked',
    example: 'She bought fresh bread for breakfast.', exampleZh: '她买了新鲜面包当早餐。', zh: '面包',
  },
  {
    word: 'note', phonetic: '/nəʊt/', pos: 'n.', rarity: 'N',
    enDef: 'a short thing you write down to remember',
    example: 'He left a note on the door.', exampleZh: '他在门上留了一张便条。', zh: '便条；笔记',
  },

  // ---------------- R ----------------
  {
    word: 'corridor', phonetic: '/ˈkɒrɪdɔː(r)/', pos: 'n.', rarity: 'R',
    enDef: 'a long narrow room that connects other rooms',
    example: 'She walked down the long corridor.', exampleZh: '她沿着长长的回廊走过去。', zh: '回廊；走廊',
  },
  {
    word: 'bookshelf', phonetic: '/ˈbʊkʃelf/', pos: 'n.', rarity: 'R',
    enDef: 'a piece of furniture for holding books',
    example: 'The bookshelf is full of old books.', exampleZh: '书架上摆满了旧书。', zh: '书架',
  },
  {
    word: 'garden', phonetic: '/ˈɡɑːdn/', pos: 'n.', rarity: 'R',
    enDef: 'a small piece of land where you grow plants',
    example: 'We grow tomatoes in the garden.', exampleZh: '我们在园子里种番茄。', zh: '花园；园子',
  },
  {
    word: 'kettle', phonetic: '/ˈketl/', pos: 'n.', rarity: 'R',
    enDef: 'a pot for boiling water',
    example: 'The kettle is singing on the stove.', exampleZh: '水壶在炉子上响着。', zh: '水壶',
  },
  {
    word: 'lantern', phonetic: '/ˈlæntən/', pos: 'n.', rarity: 'R',
    enDef: 'a light you can carry, often with a cover',
    example: 'A paper lantern hung by the gate.', exampleZh: '门边挂着一盏纸灯。', zh: '灯笼',
  },
  {
    word: 'pillow', phonetic: '/ˈpɪləʊ/', pos: 'n.', rarity: 'R',
    enDef: 'a soft thing you rest your head on',
    example: 'The pillow smells of sun.', exampleZh: '枕头有阳光的味道。', zh: '枕头',
  },
  {
    word: 'umbrella', phonetic: '/ʌmˈbrelə/', pos: 'n.', rarity: 'R',
    enDef: 'a cover you hold to keep off the rain',
    example: 'Take an umbrella; it may rain.', exampleZh: '带把伞吧，可能会下雨。', zh: '伞',
  },

  // ---------------- SR ----------------
  {
    word: 'first snow', phonetic: '/fɜːst snəʊ/', pos: 'n.', rarity: 'SR',
    enDef: 'the first snow of winter',
    example: 'The kids ran out to catch the first snow.', exampleZh: '孩子们跑出去接初雪。', zh: '初雪',
  },
  {
    word: 'tide', phonetic: '/taɪd/', pos: 'n.', rarity: 'SR',
    enDef: 'the rise and fall of the sea',
    example: 'The tide came in slowly.', exampleZh: '潮水慢慢涨上来。', zh: '潮；潮水',
  },
  {
    word: 'echo', phonetic: '/ˈekəʊ/', pos: 'n.', rarity: 'SR',
    enDef: 'a sound that comes back to you',
    example: 'Her voice left an echo in the empty room.', exampleZh: '她的声音在空房间里留下了回声。', zh: '回声；回响',
  },
  {
    word: 'compass', phonetic: '/ˈkʌmpəs/', pos: 'n.', rarity: 'SR',
    enDef: 'a small tool that points north',
    example: 'Without a compass, we lost the way.', exampleZh: '没有指南针，我们迷了路。', zh: '指南针',
  },
  {
    word: 'firefly', phonetic: '/ˈfaɪəflaɪ/', pos: 'n.', rarity: 'SR',
    enDef: 'a small flying insect that gives light',
    example: 'A firefly blinked over the grass.', exampleZh: '一只萤火虫在草地上闪了一下。', zh: '萤火虫',
  },

  // ---------------- SSR ----------------
  {
    word: 'starfall', phonetic: '/ˈstɑːfɔːl/', pos: 'n.', rarity: 'SSR',
    enDef: 'the moment many stars seem to fall',
    example: 'We stayed up to watch the starfall.', exampleZh: '我们熬夜看流星落下来。', zh: '星落；流星雨',
  },
  {
    word: 'homecoming', phonetic: '/ˈhəʊmkʌmɪŋ/', pos: 'n.', rarity: 'SSR',
    enDef: 'the act of coming back home',
    example: 'Her homecoming made the whole house warm.', exampleZh: '她回家让整间屋子暖了起来。', zh: '归家；回家',
  },
];

/**
 * 每个词的主题标签（中英混排）。
 *
 * 抽卡不再纯随机：拿「今天做完的那几件任务」的标题去和这些标签对，
 * 命中越多的词越优先——这样抽到的卡和刚做的事真有关（比如刚背完单词更容易抽到 note/notebook）。
 */
export const WORD_TAGS: Record<string, string[]> = {
  desk: ['书桌', '桌子', '学习', '写字', '整理', 'desk', 'study', 'read', 'homework'],
  lamp: ['灯', '台灯', '晚上', '夜', '学习', 'lamp', 'light', 'night', 'study'],
  seed: ['种', '种子', '开始', '起步', '生长', 'seed', 'plant', 'grow', 'start'],
  cup: ['杯', '喝水', '茶', '咖啡', '早餐', 'cup', 'tea', 'coffee', 'drink', 'water'],
  rain: ['雨', '下雨', '天气', '伞', 'rain', 'weather', 'umbrella'],
  window: ['窗', '透气', '阳光', '房间', 'window', 'sun', 'room', 'air'],
  note: ['便条', '记下', '提醒', '笔记', '复习', '错题', '本子', 'note', 'remind', 'memo', 'write', 'review'],
  path: ['路', '小路', '走廊', '校园', '去上课', '回宿舍', 'path', 'road', 'way', 'walk', 'school'],
  bread: ['面包', '早餐', '吃', '烘焙', 'bread', 'breakfast', 'eat', 'bake'],
  corridor: ['走廊', '教学楼', '图书馆', '路过', 'corridor', 'hall', 'school', 'walk'],
  bookshelf: ['书架', '书', '看书', '阅读', '图书馆', 'bookshelf', 'book', 'read', 'library'],
  garden: ['花园', '种', '浇水', '植物', '院子', 'garden', 'plant', 'water', 'yard'],
  kettle: ['水壶', '烧水', '茶', '泡', 'kettle', 'boil', 'tea', 'hot water'],
  lantern: ['灯笼', '夜', '晚自习', '回宿舍', ' lantern', 'lantern', 'night', 'light'],
  pillow: ['枕头', '睡', '睡觉', '午休', '起床', 'pillow', 'sleep', 'nap', 'bed', 'rest'],
  umbrella: ['伞', '雨', '天气', '出门', 'umbrella', 'rain', 'weather', 'go out'],
  'first snow': ['雪', '初雪', '冬天', '冷', 'snow', 'winter', 'cold'],
  tide: ['潮', '海', '浪', 'tide', 'sea', 'wave', 'beach'],
  echo: ['回声', '声音', '朗读', '跟读', '背书', 'echo', 'voice', 'read aloud', 'repeat'],
  compass: ['方向', '规划', '目标', '迷路', '找路', 'compass', 'direction', 'plan', 'goal'],
  firefly: ['萤火虫', '夜', '夏', '散步', 'firefly', 'night', 'summer', 'walk'],
  starfall: ['星', '流星', '夜', '许愿', '目标', 'star', 'meteor', 'night', 'wish', 'goal'],
  homecoming: ['回家', '回宿舍', '归家', '家', 'home', 'homecoming', 'back', 'dorm'],
  cat: ['猫', '摸猫', '喂猫', '撸猫', '小动物', 'cat', 'kitten', 'pet', 'animal'],
};

/** 一卡一图：public/cards/art/w-<slug>.jpg（没图的词由卡面 onError 回退到稀有度底图） */
export function artForWord(word: string): string {
  const slug = word.trim().toLowerCase().replace(/\s+/g, '-');
  return `/cards/art/w-${slug}.jpg`;
}

/** 词 → 主题标签；查不到返回空数组 */
export function tagsForWord(word: string): string[] {
  return WORD_TAGS[word.trim().toLowerCase()] ?? [];
}
