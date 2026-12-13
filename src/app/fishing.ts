/**
 * 钓鱼（规则真源：docs/决策记录.md D30 / D32 / D39）
 *
 * 三条不能偏的规则：
 *   1. 钓鱼产出的是**道具**（鱼/杂物，每件带一个单词），**不是卡**——卡只能由「完成任务 ×3」生成。
 *   2. 钓到鱼只有「单词回顾」：鱼名 + 音标 + 中文 + 朗读，记一条「学过」，**不 push 进卡册**。
 *   3. 钓鱼命中的词若**已有卡**，只给那张卡 `learnCount + 1`；`waterCount` 和 `stage` 一律不动
 *      （学得快不代表长得快），也不受「每卡每天浇 1 次」约束。
 *
 * 玩家要求「复习范围也要能看到钓鱼的词」，所以这里单独存一份渔获记录（`cleo.fish.log.v1`），
 * 复习选题页里的「钓鱼的」一档直接读它，不经过卡册。
 */
import type { WordCard } from '../types';

export type FishRarity = 'N' | 'R' | 'SR' | 'SSR';

/** 池塘里的一个词：只有英文 / 音标 / 中文，**没有稀有度**。
 *  用户口径（2026-11-27）：单词本身没有排行；排行是「钓上来的那件道具」的。 */
export type FishWord = {
  key: string;
  en: string;
  zh: string;
  phonetic: string;
  /** 单词回顾气泡里的一句话 */
  note: string;
};

/** 一件渔获道具 = 一个词 + 提竿那一刻掷出的稀有度（同词可以落在任何档） */
export type FishSpecies = FishWord & { rarity: FishRarity };

/** 池塘里可能钓到的一切：鱼、水边的东西、旧物、宝物。
 *
 *  这里只有词，**没有稀有度**——稀有度是「钓上来的那件道具」的，不属于单词本身。
 *  同一个 pearl 可以是传说中的大珍珠，也可以是一颗最小的垃圾珍珠；
 *  档位在提竿那一刻单独掷，与抽到哪个词无关。 */
export const FISH_WORDS: FishWord[] = [
  { key: 'clam', en: 'clam', zh: '蛤蜊', phonetic: '/klæm/', note: '' },
  { key: 'sardine', en: 'sardine', zh: '沙丁鱼', phonetic: '/sɑːˈdiːn/', note: '' },
  { key: 'herring', en: 'herring', zh: '鲱鱼', phonetic: '/ˈheriŋ/', note: '' },
  { key: 'minnow', en: 'minnow', zh: '小鱼', phonetic: '/ˈminəu/', note: '' },
  { key: 'goldfish', en: 'goldfish', zh: '金鱼', phonetic: '/ˈgəuldfiʃ/', note: '' },
  { key: 'guppy', en: 'guppy', zh: '孔雀鱼', phonetic: '/ˈʌpi/', note: '' },
  { key: 'mussel', en: 'mussel', zh: '贻贝', phonetic: '/ˈmʌsl/', note: '' },
  { key: 'oyster', en: 'oyster', zh: '牡蛎', phonetic: '/ˈɒistə/', note: '' },
  { key: 'snail', en: 'snail', zh: '螺', phonetic: '/sneil/', note: '' },
  { key: 'tadpole', en: 'tadpole', zh: '蝌蚪', phonetic: '/ˈtædpəul/', note: '' },
  { key: 'krill', en: 'krill', zh: '磷虾', phonetic: '/kril/', note: '' },
  { key: 'anchovy', en: 'anchovy', zh: '鳀鱼', phonetic: '/ˈæntʃəvi/', note: '' },
  { key: 'sprat', en: 'sprat', zh: '西鲱', phonetic: '/spræt/', note: '' },
  { key: 'scallop', en: 'scallop', zh: '扇贝', phonetic: '/ˈskɒləp/', note: '' },
  { key: 'carp', en: 'carp', zh: '鲤鱼', phonetic: '/kɑːp/', note: '' },
  { key: 'trout', en: 'trout', zh: '鳟鱼', phonetic: '/traut/', note: '' },
  { key: 'salmon', en: 'salmon', zh: '鲑鱼', phonetic: '/ˈsæmən/', note: '' },
  { key: 'bass', en: 'bass', zh: '鲈鱼', phonetic: '/bæs/', note: '' },
  { key: 'cod', en: 'cod', zh: '鳕鱼', phonetic: '/kɒd/', note: '' },
  { key: 'perch', en: 'perch', zh: '河鲈', phonetic: '/pəːtʃ/', note: '' },
  { key: 'mackerel', en: 'mackerel', zh: '鲭鱼', phonetic: '/ˈmækərəl/', note: '' },
  { key: 'flounder', en: 'flounder', zh: '比目鱼', phonetic: '/ˈflaundə/', note: '' },
  { key: 'mullet', en: 'mullet', zh: '鲻鱼', phonetic: '/ˈmʌlit/', note: '' },
  { key: 'pike', en: 'pike', zh: '狗鱼', phonetic: '/paik/', note: '' },
  { key: 'catfish', en: 'catfish', zh: '鲶鱼', phonetic: '/ˈkætfiʃ/', note: '' },
  { key: 'tilapia', en: 'tilapia', zh: '罗非鱼', phonetic: '/tiˈleipiə/', note: '' },
  { key: 'haddock', en: 'haddock', zh: '黑线鳕', phonetic: '/ˈhædək/', note: '' },
  { key: 'halibut', en: 'halibut', zh: '大比目鱼', phonetic: '/ˈhælibət/', note: '' },
  { key: 'pollock', en: 'pollock', zh: '狭鳕', phonetic: '/ˈpɔlək/', note: '' },
  { key: 'bream', en: 'bream', zh: '鳊鱼', phonetic: '/briːm/', note: '' },
  { key: 'tench', en: 'tench', zh: '丁鲷', phonetic: '/tenʃ/', note: '' },
  { key: 'eel', en: 'eel', zh: '鳗鱼', phonetic: '/iːl/', note: '' },
  { key: 'loach', en: 'loach', zh: '泥鳅', phonetic: '/ləutʃ/', note: '' },
  { key: 'grouper', en: 'grouper', zh: '石斑鱼', phonetic: '/ˈgruːpə/', note: '' },
  { key: 'snapper', en: 'snapper', zh: '笛鲷', phonetic: '/ˈsnæpə/', note: '' },
  { key: 'tuna', en: 'tuna', zh: '金枪鱼', phonetic: '/ˈtjuːnə/', note: '' },
  { key: 'koi', en: 'koi', zh: '锦鲤', phonetic: '/kɔɪ/', note: '' },
  { key: 'puffer', en: 'puffer', zh: '河豚', phonetic: '/ˈpʌfə/', note: '' },
  { key: 'lobster', en: 'lobster', zh: '龙虾', phonetic: '/ˈlɒbstə/', note: '' },
  { key: 'crayfish', en: 'crayfish', zh: '小龙虾', phonetic: '/ˈkreifiʃ/', note: '' },
  { key: 'abalone', en: 'abalone', zh: '鲍鱼', phonetic: '/æbəˈləuni/', note: '' },
  { key: 'seahorse', en: 'seahorse', zh: '海马', phonetic: '/ˈsiːhɔːrs/', note: '' },
  { key: 'starfish', en: 'starfish', zh: '海星', phonetic: '/ˈstɑːfiʃ/', note: '' },
  { key: 'stingray', en: 'stingray', zh: '黄貂鱼', phonetic: '/ˈstiŋrei/', note: '' },
  { key: 'barracuda', en: 'barracuda', zh: '梭鱼', phonetic: '/,bærəˈkuːdə/', note: '' },
  { key: 'piranha', en: 'piranha', zh: '水虎鱼', phonetic: '/piˈrɑːnjə/', note: '' },
  { key: 'anglerfish', en: 'anglerfish', zh: '鮟鱇', phonetic: '/ˈængləfɪʃ/', note: '' },
  { key: 'swordfish', en: 'swordfish', zh: '剑鱼', phonetic: '/ˈsɒːdfiʃ/', note: '' },
  { key: 'angelfish', en: 'angelfish', zh: '神仙鱼', phonetic: '/ˈeɪndʒlfɪʃ/', note: '' },
  { key: 'shark', en: 'shark', zh: '鲨鱼', phonetic: '/ʃɑːk/', note: '' },
  { key: 'orca', en: 'orca', zh: '虎鲸', phonetic: '/ɔːkə/', note: '' },
  { key: 'narwhal', en: 'narwhal', zh: '独角鲸', phonetic: '/ˈnɑːhwəlˌ -hwɑːl/', note: '' },
  { key: 'beluga', en: 'beluga', zh: '白鲸', phonetic: '/bəˈluːgə/', note: '' },
  { key: 'marlin', en: 'marlin', zh: '枪鱼', phonetic: '/ˈmɑːlin/', note: '' },
  { key: 'sailfish', en: 'sailfish', zh: '旗鱼', phonetic: '/ˈseilfiʃ/', note: '' },
  { key: 'oarfish', en: 'oarfish', zh: '皇带鱼', phonetic: '/ˈɔːfiʃ/', note: '' },
  { key: 'coelacanth', en: 'coelacanth', zh: '腔棘鱼', phonetic: '/ˈsiːləkænθ/', note: '' },
  { key: 'water', en: 'water', zh: '水', phonetic: '/ˈwɒːtə/', note: '' },
  { key: 'sea', en: 'sea', zh: '海', phonetic: '/siː/', note: '' },
  { key: 'fish', en: 'fish', zh: '鱼', phonetic: '/fiʃ/', note: '' },
  { key: 'boat', en: 'boat', zh: '小船', phonetic: '/bəut/', note: '' },
  { key: 'beach', en: 'beach', zh: '沙滩', phonetic: '/biːtʃ/', note: '' },
  { key: 'sand', en: 'sand', zh: '沙子', phonetic: '/sænd/', note: '' },
  { key: 'stone', en: 'stone', zh: '石头', phonetic: '/stəun/', note: '' },
  { key: 'shell', en: 'shell', zh: '贝壳', phonetic: '/ʃel/', note: '' },
  { key: 'net', en: 'net', zh: '渔网', phonetic: '/net/', note: '' },
  { key: 'rope', en: 'rope', zh: '绳子', phonetic: '/rəup/', note: '' },
  { key: 'wind', en: 'wind', zh: '风', phonetic: '/wind/', note: '' },
  { key: 'sun', en: 'sun', zh: '太阳', phonetic: '/sʌn/', note: '' },
  { key: 'wave', en: 'wave', zh: '浪', phonetic: '/weiv/', note: '' },
  { key: 'foam', en: 'foam', zh: '泡沫', phonetic: '/fəum/', note: '' },
  { key: 'mud', en: 'mud', zh: '泥', phonetic: '/mʌd/', note: '' },
  { key: 'reed', en: 'reed', zh: '芦苇', phonetic: '/riːd/', note: '' },
  { key: 'weed', en: 'weed', zh: '水草', phonetic: '/wiːd/', note: '' },
  { key: 'leaf', en: 'leaf', zh: '叶子', phonetic: '/liːf/', note: '' },
  { key: 'stick', en: 'stick', zh: '树枝', phonetic: '/stik/', note: '' },
  { key: 'log', en: 'log', zh: '圆木', phonetic: '/lɒg/', note: '' },
  { key: 'bottle', en: 'bottle', zh: '瓶子', phonetic: '/ˈbɒtl/', note: '' },
  { key: 'boot', en: 'boot', zh: '靴子', phonetic: '/buːt/', note: '' },
  { key: 'can', en: 'can', zh: '罐子', phonetic: '/kæn/', note: '' },
  { key: 'bucket', en: 'bucket', zh: '桶', phonetic: '/ˈbʌkit/', note: '' },
  { key: 'paper', en: 'paper', zh: '纸', phonetic: '/ˈpeipə/', note: '' },
  { key: 'feather', en: 'feather', zh: '羽毛', phonetic: '/ˈfeðə/', note: '' },
  { key: 'crab', en: 'crab', zh: '蟹', phonetic: '/kræb/', note: '' },
  { key: 'shrimp', en: 'shrimp', zh: '虾', phonetic: '/ʃrimp/', note: '' },
  { key: 'pipe', en: 'pipe', zh: '管子', phonetic: '/paip/', note: '' },
  { key: 'nail', en: 'nail', zh: '钉子', phonetic: '/neil/', note: '' },
  { key: 'coin', en: 'coin', zh: '硬币', phonetic: '/kɒin/', note: '' },
  { key: 'key', en: 'key', zh: '钥匙', phonetic: '/kiː/', note: '' },
  { key: 'ring', en: 'ring', zh: '戒指', phonetic: '/riŋ/', note: '' },
  { key: 'button', en: 'button', zh: '纽扣', phonetic: '/ˈbʌtən/', note: '' },
  { key: 'spoon', en: 'spoon', zh: '勺子', phonetic: '/spuːn/', note: '' },
  { key: 'river', en: 'river', zh: '河', phonetic: '/ˈrivə/', note: '' },
  { key: 'lake', en: 'lake', zh: '湖', phonetic: '/leik/', note: '' },
  { key: 'pond', en: 'pond', zh: '池塘', phonetic: '/pɒnd/', note: '' },
  { key: 'sail', en: 'sail', zh: '帆', phonetic: '/seil/', note: '' },
  { key: 'bridge', en: 'bridge', zh: '桥', phonetic: '/bridʒ/', note: '' },
  { key: 'island', en: 'island', zh: '岛', phonetic: '/ˈailənd/', note: '' },
  { key: 'rock', en: 'rock', zh: '岩石', phonetic: '/rɒk/', note: '' },
  { key: 'dock', en: 'dock', zh: '码头', phonetic: '/dɒk/', note: '' },
  { key: 'shore', en: 'shore', zh: '岸', phonetic: '/ʃɒː/', note: '' },
  { key: 'tide', en: 'tide', zh: '潮水', phonetic: '/taid/', note: '' },
  { key: 'bait', en: 'bait', zh: '鱼饵', phonetic: '/beit/', note: '' },
  { key: 'stream', en: 'stream', zh: '小溪', phonetic: '/striːm/', note: '' },
  { key: 'canoe', en: 'canoe', zh: '独木舟', phonetic: '/kəˈnuː/', note: '' },
  { key: 'seagull', en: 'seagull', zh: '海鸥', phonetic: '/ˈsiːʌl/', note: '' },
  { key: 'pelican', en: 'pelican', zh: '鹈鹕', phonetic: '/ˈpelikən/', note: '' },
  { key: 'duck', en: 'duck', zh: '鸭子', phonetic: '/dʌk/', note: '' },
  { key: 'swan', en: 'swan', zh: '天鹅', phonetic: '/swɒn/', note: '' },
  { key: 'goose', en: 'goose', zh: '鹅', phonetic: '/guːs/', note: '' },
  { key: 'frog', en: 'frog', zh: '青蛙', phonetic: '/frɒg/', note: '' },
  { key: 'turtle', en: 'turtle', zh: '乌龟', phonetic: '/ˈtəːtl/', note: '' },
  { key: 'seal', en: 'seal', zh: '海豹', phonetic: '/siːl/', note: '' },
  { key: 'otter', en: 'otter', zh: '水獭', phonetic: '/ˈɒtə/', note: '' },
  { key: 'beaver', en: 'beaver', zh: '河狸', phonetic: '/ˈbiːvə/', note: '' },
  { key: 'seaweed', en: 'seaweed', zh: '海藻', phonetic: '/ˈsiːwiːd/', note: '' },
  { key: 'coral', en: 'coral', zh: '珊瑚', phonetic: '/ˈkɒrəl/', note: '' },
  { key: 'sponge', en: 'sponge', zh: '海绵', phonetic: '/spʌndʒ/', note: '' },
  { key: 'urchin', en: 'urchin', zh: '海胆', phonetic: '/ˈəːtʃin/', note: '' },
  { key: 'driftwood', en: 'driftwood', zh: '浮木', phonetic: '/ˈdriftwud/', note: '' },
  { key: 'buoy', en: 'buoy', zh: '浮标', phonetic: '/bɒiˌ ˈbuːi/', note: '' },
  { key: 'pier', en: 'pier', zh: '栈桥', phonetic: '/piə/', note: '' },
  { key: 'ferry', en: 'ferry', zh: '渡船', phonetic: '/ˈferi/', note: '' },
  { key: 'kettle', en: 'kettle', zh: '水壶', phonetic: '/ˈketl/', note: '' },
  { key: 'basket', en: 'basket', zh: '篮子', phonetic: '/ˈbɑːskit/', note: '' },
  { key: 'fence', en: 'fence', zh: '栅栏', phonetic: '/fens/', note: '' },
  { key: 'path', en: 'path', zh: '小路', phonetic: '/pɑːθ/', note: '' },
  { key: 'hook', en: 'hook', zh: '鱼钩', phonetic: '/huk/', note: '' },
  { key: 'lighthouse', en: 'lighthouse', zh: '灯塔', phonetic: '/ˈlaithaus/', note: '' },
  { key: 'jellyfish', en: 'jellyfish', zh: '水母', phonetic: '/ˈdʒelifiʃ/', note: '' },
  { key: 'octopus', en: 'octopus', zh: '章鱼', phonetic: '/ˈɒktəpəs/', note: '' },
  { key: 'squid', en: 'squid', zh: '鱿鱼', phonetic: '/skwid/', note: '' },
  { key: 'dolphin', en: 'dolphin', zh: '海豚', phonetic: '/ˈdɒlfin/', note: '' },
  { key: 'chest', en: 'chest', zh: '箱子', phonetic: '/tʃest/', note: '' },
  { key: 'crown', en: 'crown', zh: '王冠', phonetic: '/kraun/', note: '' },
  { key: 'sword', en: 'sword', zh: '剑', phonetic: '/sɒːd/', note: '' },
  { key: 'shield', en: 'shield', zh: '盾牌', phonetic: '/ˈʃiːld/', note: '' },
  { key: 'horn', en: 'horn', zh: '号角', phonetic: '/hɒːn/', note: '' },
  { key: 'bell', en: 'bell', zh: '铃', phonetic: '/bel/', note: '' },
  { key: 'lantern', en: 'lantern', zh: '灯笼', phonetic: '/ˈlæntən/', note: '' },
  { key: 'compass', en: 'compass', zh: '罗盘', phonetic: '/ˈkʌmpəs/', note: '' },
  { key: 'telescope', en: 'telescope', zh: '望远镜', phonetic: '/ˈteliskəup/', note: '' },
  { key: 'map', en: 'map', zh: '地图', phonetic: '/mæp/', note: '' },
  { key: 'letter', en: 'letter', zh: '信', phonetic: '/ˈletə/', note: '' },
  { key: 'diary', en: 'diary', zh: '日记本', phonetic: '/ˈdaiəri/', note: '' },
  { key: 'camera', en: 'camera', zh: '相机', phonetic: '/ˈkæmərə/', note: '' },
  { key: 'statue', en: 'statue', zh: '雕像', phonetic: '/ˈstætju/', note: '' },
  { key: 'mirror', en: 'mirror', zh: '镜子', phonetic: '/ˈmirə/', note: '' },
  { key: 'hammock', en: 'hammock', zh: '吊床', phonetic: '/ˈhæmək/', note: '' },
  { key: 'barrel', en: 'barrel', zh: '木桶', phonetic: '/ˈbærəl/', note: '' },
  { key: 'mast', en: 'mast', zh: '桅杆', phonetic: '/mɑːst/', note: '' },
  { key: 'parrot', en: 'parrot', zh: '鹦鹉', phonetic: '/ˈpærət/', note: '' },
  { key: 'pearl', en: 'pearl', zh: '珍珠', phonetic: '/pəːl/', note: '' },
  { key: 'anchor', en: 'anchor', zh: '锚', phonetic: '/ˈæŋkə/', note: '' },
  { key: 'whale', en: 'whale', zh: '鲸', phonetic: '/hweil/', note: '' },
  { key: 'treasure', en: 'treasure', zh: '宝藏', phonetic: '/ˈtreʒə/', note: '' },
  { key: 'mermaid', en: 'mermaid', zh: '美人鱼', phonetic: '/ˈməːmeid/', note: '' },
  { key: 'shipwreck', en: 'shipwreck', zh: '沉船', phonetic: '/ˈʃiprek/', note: '' },
  { key: 'gold', en: 'gold', zh: '金子', phonetic: '/gəuld/', note: '' },
  { key: 'jewel', en: 'jewel', zh: '宝石', phonetic: '/ˈdʒuːəl/', note: '' },
  { key: 'trident', en: 'trident', zh: '三叉戟', phonetic: '/ˈtraidnt/', note: '' },
  { key: 'whirlpool', en: 'whirlpool', zh: '漩涡', phonetic: '/ˈhwəːlpuːl/', note: '' },
];

const FISH_LOG_KEY = 'cleo.fish.log.v1';
const MAX_LOG = 300;

/**
 * 一条渔获（= 一件带单词的道具）
 *
 * 排期字段和卡册的 WordCard 是同一套口径（1/3/7/21），钓到即入排期：
 *   · `nextReviewAt`：钓到时给「+1 天」，之后按复习结果往后推；
 *   · `learnCount`：认出过几次（和卡册的 learnCount 含义一致）；
 *   · `lastReviewedAt / wrongCount / lastWrongAt`：排序与「答错的」范围要用。
 */
export type FishCatch = {
  key: string;
  en: string;
  zh: string;
  phonetic: string;
  rarity: FishRarity;
  at: number;
  learnCount?: number;
  nextReviewAt?: number | null;
  lastReviewedAt?: number | null;
  wrongCount?: number;
  lastWrongAt?: number | null;
};

function hasStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function loadFishLog(): FishCatch[] {
  if (!hasStorage()) return [];
  try {
    const raw = window.localStorage.getItem(FISH_LOG_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is FishCatch => {
      if (!item || typeof item !== 'object') return false;
      const it = item as Record<string, unknown>;
      return typeof it.en === 'string' && typeof it.zh === 'string' && typeof it.at === 'number';
    });
  } catch {
    return [];
  }
}

export function saveFishLog(list: FishCatch[]): void {
  if (!hasStorage()) return;
  try {
    window.localStorage.setItem(FISH_LOG_KEY, JSON.stringify(list.slice(-MAX_LOG)));
  } catch {
    /* 存不下就算了，钓鱼不该因为 quota 崩掉 */
  }
}

/** 复习间隔的首档（天）：和 srs.ts 的 REVIEW_INTERVALS_DAYS[0] 保持一致 */
const FIRST_REVIEW_DAYS = 1;
const DAY_MS = 86400000;

/**
 * 记一条渔获。
 *
 * 钓鱼的单词和卡册走**同一套 1/3/7/21 排期**：第一次钓到就给 `nextReviewAt = 现在 + 1 天`，
 * 之后由复习评分决定往后推；
 * 同一条鱼重复钓到时**保留原排期**（只刷新 at 与 learnCount），不能把复习时间重置回 1 天。
 */
export function addFishCatch(sp: FishSpecies): FishCatch[] {
  const now = Date.now();
  const list = loadFishLog();
  const at = list.findIndex((item) => item.en === sp.en);
  const prev = at >= 0 ? list[at] : null;
  const catchItem: FishCatch = {
    key: sp.key,
    en: sp.en,
    zh: sp.zh,
    phonetic: sp.phonetic,
    rarity: sp.rarity,
    at: now,
    learnCount: (prev?.learnCount ?? 0) + 1,
    nextReviewAt: prev?.nextReviewAt ?? now + FIRST_REVIEW_DAYS * DAY_MS,
    lastReviewedAt: prev?.lastReviewedAt ?? null,
    wrongCount: prev?.wrongCount ?? 0,
    lastWrongAt: prev?.lastWrongAt ?? null,
  };
  if (at >= 0) list.splice(at, 1);
  list.push(catchItem);
  saveFishLog(list);
  return list;
}

/** 复习评分后把排期写回渔获记录（口径与卡册的 WordCard 排期相同） */
export function updateFishSchedule(
  en: string,
  patch: Pick<
    FishCatch,
    'learnCount' | 'nextReviewAt' | 'lastReviewedAt' | 'wrongCount' | 'lastWrongAt'
  >,
): FishCatch[] {
  const list = loadFishLog().map((item) => (item.en === en ? { ...item, ...patch } : item));
  saveFishLog(list);
  return list;
}

/** 钓鱼学过的词条（去重，最近在前）——复习范围要用到中文与音标，所以给整条 */
export function fishLearnedEntries(): FishCatch[] {
  const seen = new Set<string>();
  const list: FishCatch[] = [];
  for (const item of [...loadFishLog()].reverse()) {
    if (seen.has(item.en)) continue;
    seen.add(item.en);
    list.push(item);
  }
  return list;
}

/** 钓鱼学过的词（去重，最近在前） */
export function fishLearnedWords(): string[] {
  return fishLearnedEntries().map((item) => item.en);
}

/** 按稀有度权重掷一个档：N 55% / R 30% / SR 12% / SSR 3% */
export function rollRarity(rand: () => number = Math.random): FishRarity {
  const roll = rand();
  if (roll < 0.03) return 'SSR';
  if (roll < 0.15) return 'SR';
  if (roll < 0.45) return 'R';
  return 'N';
}

/** 从池塘词池里随机挑一个词——词本身不分档 */
export function rollWord(rand: () => number = Math.random): FishWord {
  return FISH_WORDS[Math.floor(rand() * FISH_WORDS.length)] ?? FISH_WORDS[0];
}

/** 给一个词配一个档（同词可落在任意档：珍珠也可以是垃圾珍珠） */
export function speciesOfRarity(
  rarity: FishRarity,
  rand: () => number = Math.random,
): FishSpecies {
  return { ...rollWord(rand), rarity };
}

/** 提竿：先掷道具档位，再随机挑一个词。两者互不影响。 */
export function rollSpecies(rand: () => number = Math.random): FishSpecies {
  return { ...rollWord(rand), rarity: rollRarity(rand) };
}

/** 咬钩后要等多久（D30：0.8–3 秒，挂饵 ×0.6） */
export function rollBiteDelay(rand: () => number = Math.random, baited = false): number {
  const base = 800 + rand() * 2200;
  return Math.max(500, Math.round(baited ? base * 0.6 : base));
}

export type FishQuestion = {
  /** 中文题干 */
  prompt: string;
  /** 英文选项（2–4 个） */
  choices: string[];
  answer: string;
  from: 'card' | 'fish';
  /** 题目来自哪张卡（答对后给这张卡 learnCount + 1） */
  cardId?: string;
  /** 答对后给的单词回顾（中文/音标都来自这里） */
  word: string;
  wordZh: string;
  wordPhonetic: string;
  /**
   * 这一竿的稀有度：**提竿那一刻就定了**，跟题目一起返回。
   * 这样下游可以立刻按精确档预生成道具图，收货/答题时不用再掷一次。
   */
  rarity: FishRarity;
  /**
   * 这一竿钓到的鱼种：同样在提竿时定死。
   * 道具图按**鱼种**画（鲑鱼画鲑鱼、锦鲤画锦鲤），不再按题目里的词画。
   */
  species: FishSpecies;
};

function shuffle<T>(list: T[], rand: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 出题：从**自适应题库**取词。
 *
 * 口径（2026-11-27 用户定，覆盖此前「玩家自己切词库标签」的写法）：
 *   · 玩家看不到、也不选词库；系统按 `level.ts` 的水平状态自动决定
 *     这一竿考目标库（如四级）还是低一级的辅助库（如高中）；
 *   · 开局先摸底几题辅助库，答得顺就快速切到目标库为主，答不顺就多补底子；
 *   · 钓上来的东西 = 题目里考的那个词 = 道具图画的也是它；
 *   · 稀有度与词无关，提竿时另掷（决定鱼的档位与道具图品质）。
 * `_cards` 只为不打断调用处保留，出题不再依赖卡册（卡册空也能玩）。
 */
export function buildQuestion(_cards: WordCard[], rand: () => number = Math.random): FishQuestion {
  const rarity = rollRarity(rand);
  /* 词与档位分开掷：先从整张池塘词池随机挑一个词，再给它配这一竿的档位。
     所以「珍珠」既可能是传说大珍珠，也可能是一颗最小的垃圾珍珠——
     单词没有排行，排行属于钓上来的那件道具。 */
  const target = rollWord(rand);
  /* 干扰项也从这张表里抽：四个选项都来自同一片水域，才像一道题；
     不掺考试词库，否则选项里混进 sad / handle，一眼就能排除 */
  const others = Array.from(new Set(FISH_WORDS.filter((one) => one.en !== target.en).map((one) => one.en)));
  const distractors = shuffle(others, rand).slice(0, 3);
  return {
    prompt: `「${target.zh}」用英文怎么说？`,
    choices: shuffle([target.en, ...distractors], rand),
    answer: target.en,
    from: 'fish',
    word: target.en,
    wordZh: target.zh,
    wordPhonetic: target.phonetic,
    /* 档位在提竿时定死：下游按这一档预生成道具图，收货时不用再掷 */
    rarity,
    species: { ...target, rarity },
  };
}

/** 钓鱼命中已有卡：只 learnCount + 1，waterCount / stage 不动（D32 定案四） */
export function bumpLearnCount(cards: WordCard[], word: string): WordCard[] {
  const target = word.trim().toLowerCase();
  let touched = false;
  const next = cards.map((card) => {
    if (card.word.trim().toLowerCase() !== target) return card;
    touched = true;
    return { ...card, learnCount: (card.learnCount ?? 0) + 1 };
  });
  return touched ? next : cards;
}

export const FISH_RARITY_LABEL: Record<FishRarity, string> = {
  N: '普通',
  R: '少见',
  SR: '稀有',
  SSR: '传说',
};
