/**
 * 回声庭院 —— 主页上弹出来的小窗，窗里是一个能走动的世界。
 *
 * 按 D28 的定案做，2026-11 把独立预览里跑通的村子并了进来：
 *   · 户外两张图（庭院 / 村子）交给 TownCanvas：走位、碰撞、屋顶遮挡、门洞、NPC
 *   · 室内仍是原来的 DOM 场景（一屏看全，点热点）
 *   · 田垄面板也留在这一层：卡册读写、浇水、收获都在主工程自己的存档里
 *
 * 坐标系不再混用：canvas 世界固定 1448×1086，相机由 TownCanvas 管；
 * 这里只管小窗外壳、室内热点、田垄面板和 HUD。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CardsStore, WordCard } from '../types';
import { loadCards, saveCards } from '../lib/draw';
import { canHarvest, canWaterCardToday, localDay } from '../features/english/srs';
import { ItemIcon } from '../features/english/itemIcons';
import {
  bagCapacity,
  bagUpgradeCost,
  expandBag,
  expandField,
  fieldUpgradeCost,
  gardenCards,
  gardenSlots,
  harvestOne,
  inkOf,
  loadBag,
  loadFieldEdge,
  loadItems,
  normalizeFieldEdge,
  plantOne,
  QUALITY_BY_RARITY,
  saveFieldEdge,
  saveItems,
  seedableCards,
  waterOne,
  type BagStore,
  type FieldEdge,
  type GardenItem,
  type ItemsStore,
} from '../features/english/garden';
import {
  loadStorage,
  saveStorage,
  storageCapacity,
  storageUpgradeCost,
  type StorageStore,
} from './storage';
import {
  PRESS_LEVELS,
  askNews,
  askReading,
  askTrans,
  askTransReview,
  askWordZh,
  glossaryZh,
  gradeReading,
  levelLabel,
  splitWords,
  type NewsPiece,
  type PressLevel,
  type ReadingGrade,
  type ReadingSet,
  type TransPiece,
  type TransReview,
} from './press';
import {
  LISTEN_LEVELS,
  LISTEN_RATES,
  askDialogueReply,
  askListening,
  askScenario,
  askSpeak,
  askSpeakReview,
  isPaused,
  listenLevelLabel,
  onPlayState,
  onNeedGesture,
  onSpeakFail,
  pauseSpeak,
  resumeSpeak,
  scoreSpeaking,
  setPlaybackRate,
  speakEn,
  startRecognize,
  stopSpeak,
  type DialogueTurn,
  type ListenLevel,
  type ListeningSet,
  type Scenario,
  type SpeakReview,
  type SpeakScore,
  type SpeakTask,
} from './listen';
import { generateTraits, qualityBlurb, qualityLabel, saveTraits } from '../features/english/items';
import { ensureItemArt, prefetchArt } from '../features/english/itemArt';
import { sellAllItems, sellItem, sellPriceOf } from '../features/english/shop';
import TownCanvas, { readHomePos, type EntryGate, type WorldScene } from './TownCanvas';
import {
  FISH_RARITY_LABEL,
  addFishCatch,
  buildQuestion,
  bumpLearnCount,
  fishLearnedEntries,
  rollBiteDelay,
  updateFishSchedule,
  type FishCatch,
  type FishQuestion,
} from './fishing';
import { noteAnswer, pickLevelWord } from './level';
import {
  LIB_COUNTS,
  LIB_COUNT_MAX,
  LIB_COUNT_MIN,
  LIB_MASTER_NEED,
  LIB_MINUTES,
  LIB_MINUTES_MAX,
  LIB_MINUTES_MIN,
  LIB_SCOPES,
  loadLibPlan,
  loadLibLearned,
  pickLibWords,
  recordLibLearned,
  saveLibPlan,
  type LibLearnedWord,
  type LibPlan,
} from './library';
import { aiGradeMeaning } from './grading';
import { playWord, stopVoice } from './audio';
import { askTranslation, compareTranslation, type TranslationItem } from './translation';
import {
  answerQueue,
  checkTyped,
  enqueue,
  findItem,
  fromCard,
  fromFish,
  hintFor,
  kindOf,
  KIND_LABEL,
  loadQueue,
  saveQueue,
  sortQueue,
  countDue,
  pickDue,
  type QueueItem,
  type ReviewKind,
  type ReviewSource,
} from './reviewQueue';
import { applyCorrect, applyWrong, isDue, RETRY_MINUTES, wrongWithin } from '../features/english/srs';
import { LayeredCard } from '../features/cards/LayeredCard';
import { cardMetaLine } from './deck';

type Props = {
  onClose: () => void;
  onGardenChange?: () => void;
  /** 走到床边按 E：合上账本睡下（和主界面的睡眠页同一张，D62） */
  onSleep?: () => void;
};

const STAGE_CN: Record<WordCard['stage'], string> = {
  seed: '种子',
  sprout: '发芽',
  bud: '花苞',
  bloom: '开花',
};

const SCENE_CN: Record<WorldScene, string> = {
  court: '庭院 · 岛面',
  village: '村子 · 广场',
  room: '小屋 · 室内',
};

/* 钓鱼状态机：抛竿 → 等咬钩 → 限时收竿 → 答题 → 得鱼 / 跑鱼 */
type FishPhase = 'idle' | 'waiting' | 'bite' | 'first' | 'question' | 'result' | 'miss';

/* 自主学习：范围 = 用户自己挑的复习内容（参考 Anki「自定义学习」的预设筛选） */
type RevRange = 'all' | 'young' | 'ripe' | 'overdue' | 'soon' | 'wrong';
const REV_RANGES: { key: RevRange; label: string }[] = [
  { key: 'all', label: '全部卡' },
  // 刚学的 = 还没开花（浇水不满 3 次，含刚抽到还没种下的）
  { key: 'young', label: '刚学的' },
  // 已学会 = 已开花，也就是「除了刚学的以外的所有词」
  { key: 'ripe', label: '已学会' },
  { key: 'overdue', label: '已到期' },
  { key: 'soon', label: '未来 7 天' },
  { key: 'wrong', label: '答错的' },
];
type RevSize = '10' | '20' | 'all';
const REV_SIZES: { key: RevSize; label: string }[] = [
  { key: '10', label: '10 张' },
  { key: '20', label: '20 张' },
  { key: 'all', label: '全部' },
];
/* 排序：Anki 那份里对我们有意义的六种（其余要么重复、要么没有对应字段） */
type RevOrder = 'shuffle' | 'oldest' | 'newest' | 'stale' | 'dueOrder' | 'wrongMost';
const REV_ORDERS: { key: RevOrder; label: string }[] = [
  { key: 'shuffle', label: '乱序' },
  { key: 'oldest', label: '最早收的' },
  { key: 'newest', label: '最近收的' },
  { key: 'stale', label: '最久没碰' },
  { key: 'dueOrder', label: '快到期优先' },
  { key: 'wrongMost', label: '错得最多' },
];

/* 上一次的选题存在这里：下次打开书桌还是那套，不用每次重点 */
const REV_PREF_KEY = 'cleo.review.pref.v1';
type RevPref = { range: RevRange; size: RevSize; order: RevOrder };
const REV_DEFAULT_PREF: RevPref = { range: 'all', size: '10', order: 'shuffle' };
function loadRevPref(): RevPref {
  try {
    const raw = localStorage.getItem(REV_PREF_KEY);
    if (!raw) return { ...REV_DEFAULT_PREF };
    const got = JSON.parse(raw) as Partial<RevPref>;
    const pick = <T,>(list: readonly T[], value: unknown, fallback: T): T =>
      list.includes(value as T) ? (value as T) : fallback;
    return {
      range: pick(REV_RANGES.map((one) => one.key), got.range, 'all'),
      size: pick(REV_SIZES.map((one) => one.key), got.size, '10'),
      order: pick(REV_ORDERS.map((one) => one.key), got.order, 'shuffle'),
    };
  } catch {
    return { ...REV_DEFAULT_PREF };
  }
}

/* 自动标签：不新建标签体系，全部从卡上已有字段拼出来，用户不用手打 */
type TagGroup = 'pos' | 'rar' | 'lv' | 'stage';
const TAG_GROUPS: { key: TagGroup; label: string }[] = [
  { key: 'pos', label: '词性' },
  { key: 'rar', label: '稀有' },
];
/* 词性固定列全（英语就这九类），不按现有卡缩水——否则卡池全是名词时只剩一个选项 */
const POS_ALL = ['n.', 'v.', 'adj.', 'adv.', 'prep.', 'conj.', 'pron.', 'num.', 'phr.'];
const RAR_CN: Record<string, string> = { n: 'N', r: 'R', sr: 'SR', ssr: 'SSR' };
const LV_CN: Record<string, string> = { new: '没练过', drill: '练过 1–2 次', solid: '练过 3 次以上' };
function cardTagValue(card: WordCard, group: TagGroup): string {
  if (group === 'pos') return card.pos || '其他';
  if (group === 'rar') return card.rarity;
  if (group === 'stage') return card.stage;
  const n = card.learnCount ?? 0;
  return n === 0 ? 'new' : n < 3 ? 'drill' : 'solid';
}
function tagLabel(group: TagGroup, value: string): string {
  if (group === 'lv') return LV_CN[value] ?? value;
  if (group === 'rar') return RAR_CN[value] ?? value;
  if (group === 'stage') return STAGE_CN[value as WordCard['stage']] ?? value;
  return value;
}

/* 调试参数只认首帧：模块加载时把地址快照下来，组件挂载后再从地址栏抹掉。
   否则「?panel=fishing&inside=1」会一直留在地址栏，表现为「每次打开都是钓鱼面板、
   人也被按回室内默认落点」——这两个毛病其实是同一个成因。 */
const BOOT_SEARCH = typeof location === 'undefined' ? '' : location.search;
const BOOT_QUERY = new URLSearchParams(BOOT_SEARCH);

/* 调试参数只在本次页面会话的第一次加载时生效；刷新 / 再打开就按存档位置走。
   这样即使地址栏一直留着「?panel=fishing&inside=1」，也不会每次都强制开面板、
   每次都把人按回室内默认点。 */
const BOOT_DEBUG_KEY = 'cleo.boot.debug';
const BOOT_FIRST = (() => {
  try {
    if (sessionStorage.getItem(BOOT_DEBUG_KEY)) return false;
    sessionStorage.setItem(BOOT_DEBUG_KEY, '1');
    return true;
  } catch {
    return true;
  }
})();

function bootParam(name: string): string | null {
  return BOOT_FIRST ? BOOT_QUERY.get(name) : null;
}

export default function HomeWindow({ onClose, onGardenChange, onSleep }: Props) {
  const [toast, setToast] = useState('');
  /* 田垄面板只在玩家主动按 E（或点面板入口）时打开。
     以前这里允许「?farm=1」在加载时把它直接撑开，但那个参数一旦残留在地址栏，
     刷新、换窗口、重开应用都会让面板自己弹出来——已经踩过一次。
     现在彻底不认地址栏：调试时进家园走到田里按 E 即可，代价只是一步操作，
     换来的是「刷新永远不会弹」。 */
  const [gardenOpen, setGardenOpen] = useState(false);
  const [garden, setGarden] = useState<CardsStore>(() => loadCards());
  /* 田垄边长 3/4/5：?field=4 / ?field=5 可切（调试）——切了就写进存档，
     田垄读写（plantOne 的 slot 上界）与面板九宫格都跟着变。 */
  const [fieldEdge, setFieldEdge] = useState<FieldEdge>(() => {
    const q = bootParam('field');
    if (q === '3' || q === '4' || q === '5') {
      const n = normalizeFieldEdge(Number(q));
      saveFieldEdge(n);
      return n;
    }
    return loadFieldEdge();
  });
  const [items, setItems] = useState<ItemsStore>(() => loadItems());
  /** 商店面板（走到店主跟前按 E） */
  const [shopOpen, setShopOpen] = useState(false);
  /** 背包等级：只决定能装几件收获道具，容量表在 garden.ts */
  const [bag, setBag] = useState<BagStore>(() => loadBag());
  /** 储物房：背包之外的另一间屋子（D61） */
  const [storage, setStorage] = useState<StorageStore>(() => loadStorage());  /** 商店面板里的一行回执（卖出 / 升级的结果文案） */
  const [shopNote, setShopNote] = useState('');
  const [bagOpen, setBagOpen] = useState(false);
  /** 鼠标停在哪一格（星露谷式：悬停看详情） */
  const [bagHoverId, setBagHoverId] = useState<string | null>(null);
  /* 正在让 AI 写词条的道具 id：同一件不重复请求 */
  const [traitBusy, setTraitBusy] = useState<string[]>([]);
  /* 道具图画失败的原因（按道具 id）：有值就说明这件道具还停在占位图标上 */
  const [artFail, setArtFail] = useState<Record<string, string>>({});
  /* 正在让 AI 现画道具图的道具 id（串行，一次一件） */
  const [artBusy, setArtBusy] = useState<string[]>([]);
  /* 画失败的道具 id：内存里记住，避免每次重渲染都重试刷接口 */
  const [artFailed, setArtFailed] = useState<string[]>([]);

  /**
   * 道具图 = 收获后按「这张卡自己的词」现画（不是预制图库）。
   * 串行画：一次只画一件，避免并发把生图接口打爆；失败记下来不再自动重试。
   */
  useEffect(() => {
    if (artBusy.length > 0) return;
    const next = items.items.find((it) => !it.art && !artFailed.includes(it.id));
    if (!next) return;
    setArtBusy([next.id]);
    void (async () => {
      const res = await ensureItemArt(next);
      setItems(loadItems());
      if (!res.ok && !res.skipped) setArtFailed((prev) => [...prev, next.id]);
      setArtBusy([]);
    })();
  }, [items, artBusy, artFailed]);

  /* 背包面板只读：看品质与词条，卖出仍回商店 */
  /** 学习面板开着时，背包这类会盖住题目的面板一律不响应（2026-11-28 用户报） */
  function learnStayBlocked() {
    return Boolean(learnItem);
  }

  function openBag() {
    /* 正在做学习题时不开背包：它会盖在题目上，挡着作答（2026-11-28 用户报） */
    if (learnItem) return;
    setBagOpen(true);
    setGardenOpen(false);
    setShopOpen(false);
  }

  /* 把还没有词条的道具交给 AI 补一次（逐件，失败留空、下次进背包再试） */
  function fillMissingTraits(list: GardenItem[]) {
    const pending = list.filter((it) => it.traits.length === 0 && !traitBusy.includes(it.id));
    if (pending.length === 0) return;
    setTraitBusy((prev) => [...prev, ...pending.map((it) => it.id)]);
    void (async () => {
      try {
        for (const it of pending) {
          const traits = await generateTraits(it);
          if (traits.length > 0) saveTraits(it.id, traits);
        }
      } finally {
        /* 无论 AI 成功、失败还是抛错，都要把 busy 清掉——
           否则详情里会一直停在「正在题词…」 */
        setItems(loadItems());
        setTraitBusy((prev) => prev.filter((id) => !pending.some((it) => it.id === id)));
      }
    })();
  }

  /* 对没有 AI 图的道具逐件补图：道具图必须是「这个词画出来的那件东西」 */
  function fillMissingArt(list: GardenItem[]) {
    const pending = list.filter((it) => !it.art && !artFail[it.id]);
    if (pending.length === 0) return;
    void (async () => {
      let changed = false;
      const nextFail = { ...artFail };
      for (const it of pending) {
        const res = await ensureItemArt(it);
        if (res.ok) {
          changed = true;
          delete nextFail[it.id];
        } else {
          nextFail[it.id] = res.error ?? '未知错误';
        }
      }
      setArtFail(nextFail);
      if (changed) setItems(loadItems());
    })();
  }

  /* 手动重画一件道具的图（用在详情区的「重画」按钮上） */
  async function redrawArt(item: GardenItem) {
    const res = await ensureItemArt(item);
    setItems(loadItems());
    setArtFail((prev) => {
      const next = { ...prev };
      if (res.ok) delete next[item.id];
      else next[item.id] = res.error ?? '未知错误';
      return next;
    });
  }

  /* 对已有词条的道具重新题一次（旧词条可能太泛，或想换一组） */
  async function retrait(item: GardenItem) {
    if (traitBusy.includes(item.id)) return;
    setTraitBusy((prev) => [...prev, item.id]);
    try {
      const traits = await generateTraits(item);
      if (traits.length > 0) saveTraits(item.id, traits);
    } finally {
      setItems(loadItems());
      setTraitBusy((prev) => prev.filter((id) => id !== item.id));
    }
  }
  const [gardenNote, setGardenNote] = useState('');
  /* 3×3 田垄：点有作物的格子看详情，点空格子给那一格挑一张卡 */
  const [gardenSlot, setGardenSlot] = useState<number | null>(null);
  const [pickSlot, setPickSlot] = useState<number | null>(null);

  /* ?home=1&shop=1 直达商店面板（验收/调试用；参数随后被下面那段从地址栏抹掉） */
  useEffect(() => {
    if (!BOOT_FIRST || BOOT_QUERY.get('shop') !== '1') return;
    setShopOpen(true);
  }, []);

  /* ?home=1&bag=1 直达背包面板（验收/调试用） */
  useEffect(() => {
    if (!BOOT_FIRST || BOOT_QUERY.get('bag') !== '1') return;
    setBagOpen(true);
  }, []);

  /* 键盘 B 开关背包：输入框里不抢键，开面板时也用 B 关 */
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return;
      if (event.key !== 'b' && event.key !== 'B') return;
      /* 学习面板开着时不响应 B：否则背包会盖在题上（2026-11-28 用户报） */
      if (learnStayBlocked()) return;
      event.preventDefault();
      setBagOpen((open) => !open);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* 背包打开后，给还没有题词 / 还没有图的道具补一次（新道具进包时也会再跑） */
  useEffect(() => {
    if (!bagOpen) return;
    fillMissingTraits(items.items);
    fillMissingArt(items.items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bagOpen, items.items.length]);

  /* 调试参数只生效一次：挂载后把 home / farm / field 从地址栏抹掉（只改历史记录，
     不跳转、不动 hash 路由）。本次这个加载已经读过参数，抹掉不影响当前画面；
     抹掉之后无论刷新几次、开多少新窗口，地址栏都不会再带着它们。
     注意这里不能加「只在首帧才抹」的条件——那正是上一版的错：非首帧就永远不清，
     地址栏一路脏下去，下次换窗口又会被当成「首次」重新生效。 */
  useEffect(() => {
    if (!BOOT_SEARCH) return;
    const rest = new URLSearchParams(BOOT_SEARCH);
    let changed = false;
    for (const key of ['home', 'farm', 'field', 'shop', 'bag']) {
      if (rest.has(key)) {
        rest.delete(key);
        changed = true;
      }
    }
    if (!changed) return;
    const qs = rest.toString();
    try {
      history.replaceState(
        null,
        '',
        location.pathname + (qs ? `?${qs}` : '') + location.hash,
      );
    } catch {
      /* 改不了地址栏就算了，不影响本次打开 */
    }
  }, []);

  /* 屋内两块案头：书桌 = 复习（自己挑卡），书架 = 卡册。都在小窗里展开，不退出。 */
  const [panel, setPanel] = useState<'none' | 'review' | 'album' | 'fishing' | 'library' | 'storage' | 'carpenter' | 'press' | 'listen'>(() => {
    /* 只有「复习 / 卡册」允许从地址栏直接打开；
       钓鱼面板是答题用的临时面板，绝不能因为残留的 ?panel=fishing 自己弹出来。 */
    const p = bootParam('panel');
    return p === 'review' || p === 'album' ? p : 'none';
  });
  const [cards, setCards] = useState<WordCard[]>(() => loadCards().cards);
  /* 钓鱼学到的词（D32/D39：只记「学过」，不建卡、不进卡册）；复习范围里以临时卡出现 */
  const [fishEntries, setFishEntries] = useState<FishCatch[]>(() => fishLearnedEntries());
  const fishCards = useMemo<WordCard[]>(
    () =>
      fishEntries.map(
        (entry) =>
          ({
            id: `fish:${entry.en}`,
            word: entry.en,
            phonetic: entry.phonetic,
            pos: '',
            enDef: '',
            example: '',
            exampleZh: '',
            zh: entry.zh,
            rarity: entry.rarity,
            stage: 'bloom',
            // 钓鱼词没有浇水阶段，但对复习来说等于「已学会」，排期字段直接沿用渔获记录
            waterCount: 3,
            lastWateredAt: null,
            nextReviewAt: entry.nextReviewAt ?? null,
            learnCount: entry.learnCount ?? 1,
            wrongCount: entry.wrongCount ?? 0,
            lastWrongAt: entry.lastWrongAt ?? null,
            createdAt: entry.at,
            artSrc: '',
          }) as WordCard,
      ),
    [fishEntries],
  );
  /* 图书馆学过的词（复习范围要覆盖「所有学过的单词」，不只卡册） */
  const [libLearned, setLibLearned] = useState<LibLearnedWord[]>(() => loadLibLearned());
  const libCards = useMemo<WordCard[]>(
    () =>
      libLearned.map(
        (entry) =>
          ({
            id: `lib:${entry.en.toLowerCase()}`,
            word: entry.en,
            phonetic: entry.phonetic,
            pos: '',
            enDef: '',
            example: '',
            exampleZh: '',
            zh: entry.zh,
            rarity: 'N',
            stage: 'bloom',
            waterCount: 3,
            lastWateredAt: null,
            nextReviewAt: entry.at + 86400000,
            learnCount: 1,
            wrongCount: 0,
            lastWrongAt: null,
            createdAt: entry.at,
            artSrc: '',
          }) as WordCard,
      ),
    [libLearned],
  );
  const [view, setView] = useState(-1); // -1 = 列表/网格；>=0 = 看第几号卡
  const [flipped, setFlipped] = useState(false);
  /* 复习会话：当前在过哪张卡（id）、本轮已过几张、上一张的结果提示 */
  const [revId, setRevId] = useState<string | null>(null);
  const [revNote, setRevNote] = useState('');
  /* 自主学习：先选题（范围 / 标签 / 手选 / 张数 / 顺序）再开始；默认只练、不改强制排期 */
  const [revPool, setRevPool] = useState<string[]>([]);
  const [revPos, setRevPos] = useState(0);
  const [revFree, setRevFree] = useState(false);
  const [revResched, setRevResched] = useState(false);
  const revPref0 = useMemo(() => loadRevPref(), []);
  const [revRange, setRevRange] = useState<RevRange>(revPref0.range);
  const [revSize, setRevSize] = useState<RevSize>(revPref0.size);
  const [revOrder, setRevOrder] = useState<RevOrder>(revPref0.order);
  const [revTags, setRevTags] = useState<string[]>([]);
  const [revPicked, setRevPicked] = useState<string[]>([]);
  const [revPickOpen, setRevPickOpen] = useState(() => /[?&]pick=1/.test(location.href));
  const [revStats, setRevStats] = useState({ yes: 0, fuzzy: 0, no: 0 });
  /* 记住上次的选题：换范围/张数/顺序就落盘，下次打开书桌直接是这一套 */
  useEffect(() => {
    try {
      localStorage.setItem(REV_PREF_KEY, JSON.stringify({ range: revRange, size: revSize, order: revOrder }));
    } catch {
      /* 隐私模式下 localStorage 会抛，忽略即可 */
    }
  }, [revRange, revSize, revOrder]);

  /* 标签筛选：同组内是「或」、跨组是「与」——选了「词性 n.」+「熟练 没练过」，就是两条都要满足 */
  const revTagGroups = useMemo(() => {
    const groups = new Map<TagGroup, string[]>();
    revTags.forEach((tag) => {
      const [group, value] = tag.split(':') as [TagGroup, string];
      if (!group || !value) return;
      const list = groups.get(group) ?? [];
      list.push(value);
      groups.set(group, list);
    });
    return [...groups.entries()];
  }, [revTags]);
  const inTags = useCallback(
    (card: WordCard) => revTagGroups.every(([group, values]) => values.includes(cardTagValue(card, group))),
    [revTagGroups],
  );
  /* 每个标签组有哪些值（按现有卡动态生成，不硬编码） */
  const tagOptions = useMemo(
    () =>
      TAG_GROUPS.map((group) => {
        const fromCards = [...new Set(cards.map((card) => cardTagValue(card, group.key)))];
        const values = group.key === 'pos' ? POS_ALL : fromCards.sort();
        return { ...group, values: values.map((value) => ({ value, label: tagLabel(group.key, value) })) };
      }),
    [cards],
  );
  const [page, setPage] = useState(0);
  const perPage = 8;
  const pageCount = Math.max(1, Math.ceil(cards.length / perPage));
  /* 复习池 = 卡册 + 钓鱼学到的 + 图书馆学过的（同一个词以卡册那张为准） */
  const reviewable = useMemo(() => {
    const words = new Set(cards.map((card) => card.word));
    const fishOnly = fishCards.filter((card) => !words.has(card.word));
    fishOnly.forEach((card) => words.add(card.word));
    return [...cards, ...fishOnly, ...libCards.filter((card) => !words.has(card.word))];
  }, [cards, fishCards, libCards]);
  const dueCount = useMemo(() => reviewable.filter((card) => isDue(card)).length, [reviewable]);

  /* 自主学习：范围 + 标签 筛出候选；手选模式只取勾中的那几张 */
  const rangePool = useMemo(() => {
    const now = Date.now();
    // 钓鱼钓到的词和图书馆学过的词都用同一套分类：不建卡、不进卡册，但和卡册词一起参与全部/到期/答错等筛选
    const cardWords = new Set(cards.map((card) => card.word));
    const fishOnly = fishCards.filter((card) => !cardWords.has(card.word));
    fishOnly.forEach((card) => cardWords.add(card.word));
    const libOnly = libCards.filter((card) => !cardWords.has(card.word));
    const all = [...cards, ...fishOnly, ...libOnly];
    const base =
      revPickOpen && revPicked.length > 0
        ? all.filter((card) => revPicked.includes(card.id))
        : all;
    return base.filter((card) => {
      /* 2026-11-28 修：复习只收「学过的词」。
         从没浇过水、也没学过的卡（刚抽到、还没种下的）不该出现在复习里，
         否则「只有几张卡、一次没学」也能点复习（用户报的问题）。 */
      if ((card.waterCount ?? 0) <= 0 && (card.learnCount ?? 0) <= 0) return false;
      if (!inTags(card)) return false;
      if (revRange === 'all') return true;
      if (revRange === 'overdue') return card.nextReviewAt != null && card.nextReviewAt <= now;
      if (revRange === 'soon') {
        return card.nextReviewAt != null && card.nextReviewAt > now && card.nextReviewAt <= now + 7 * 86400000;
      }
      if (revRange === 'wrong') return wrongWithin(card, 7, now);
      // 刚学的 = 还没开花（浇水不满 3 次）；剩下的都算「已学会」。两档互斥，合起来正好是全部卡。
      if (revRange === 'young') return (card.waterCount ?? 0) < 3;
      return (card.waterCount ?? 0) >= 3;
    });
  }, [cards, fishCards, libCards, revRange, inTags, revPickOpen, revPicked]);
  const poolCount =
    revSize === 'all' ? rangePool.length : Math.min(Number(revSize), rangePool.length);

  /* 开始自主学习：范围 + 张数 + 顺序 排一个队列，评完一张自动跳下一张 */
  const startPractice = useCallback(() => {
    const ordered = [...rangePool];
    if (revOrder === 'shuffle') {
      for (let i = ordered.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
      }
    } else if (revOrder === 'oldest') {
      ordered.sort((a, b) => a.createdAt - b.createdAt);
    } else if (revOrder === 'newest') {
      ordered.sort((a, b) => b.createdAt - a.createdAt);
    } else if (revOrder === 'stale') {
      ordered.sort((a, b) => (a.lastWateredAt ?? 0) - (b.lastWateredAt ?? 0));
    } else if (revOrder === 'dueOrder') {
      ordered.sort(
        (a, b) => (a.nextReviewAt ?? Number.MAX_SAFE_INTEGER) - (b.nextReviewAt ?? Number.MAX_SAFE_INTEGER),
      );
    } else {
      ordered.sort((a, b) => (b.wrongCount ?? 0) - (a.wrongCount ?? 0));
    }
    const pool = ordered.slice(0, poolCount);
    if (pool.length === 0) return;
    setRevPool(pool.map((card) => card.id));
    setRevPos(0);
    setRevFree(true);
    setRevStats({ yes: 0, fuzzy: 0, no: 0 });
    setRevNote('');
    setView(cards.findIndex((card) => card.id === pool[0].id));
    setFlipped(false);
    setRevId(pool[0].id);
  }, [cards, rangePool, poolCount, revOrder]);

  /* 强制复习：只过今天到期的卡（日期到了第一次交互必定触发的那条线）。
     钓鱼学到的词走同一套 1/3/7/21 排期，所以也算在里面 */
  const startReview = useCallback(() => {
    const due = reviewable.filter((card) => isDue(card));
    if (due.length === 0) return;
    setRevPool(due.map((card) => card.id));
    setRevPos(0);
    setRevFree(false);
    setRevStats({ yes: 0, fuzzy: 0, no: 0 });
    setRevNote('');
    setView(cards.findIndex((card) => card.id === due[0].id));
    setFlipped(false);
    setRevId(due[0].id);
  }, [cards, reviewable]);

  /* 结束练习 / 中途退出：清空队列，回到选题页 */
  const stopReview = useCallback(() => {
    setRevId(null);
    setRevPool([]);
    setRevPos(0);
    setRevFree(false);
    setRevQuizOn(false);
    setRevQuizResult('');
  }, []);

  const gradeReview = useCallback((grade: 'yes' | 'fuzzy' | 'no') => {
    const card =
      cards.find((one) => one.id === revId) ??
      fishCards.find((one) => one.id === revId) ??
      libCards.find((one) => one.id === revId);
    if (!card) return;
    // 钓鱼学到的词不在卡册里，但有自己的一份排期（同一套 1/3/7/21）
    const isFish = card.id.startsWith('fish:');
    // 自主练习默认是「纯练习」：只记这一次的结果，不动下次复习时间；
    // 勾了同步、或本来就在强制复习里，才把结果写回排期
    const writeBack = !revFree || revResched;
    let nextCards = cards;
    if (writeBack) {
      const graded = grade === 'yes' ? applyCorrect(card) : applyWrong(card);
      if (isFish) {
        updateFishSchedule(card.word, {
          learnCount: graded.learnCount ?? 0,
          nextReviewAt: graded.nextReviewAt ?? null,
          lastReviewedAt: Date.now(),
          wrongCount: graded.wrongCount ?? 0,
          lastWrongAt: graded.lastWrongAt ?? null,
        });
        setFishEntries(fishLearnedEntries());
      } else {
        nextCards = cards.map((one) => (one.id === card.id ? graded : one));
        setCards(nextCards);
        const store = loadCards();
        saveCards({ ...store, cards: nextCards });
      }
    }
    setRevStats((prev) => ({ ...prev, [grade]: prev[grade] + 1 }));
    setRevNote(
      grade === 'yes'
        ? '记住了'
        : grade === 'fuzzy'
          ? '有点模糊 —— 下一轮会早点回来'
          : writeBack
            ? `忘了 —— ${RETRY_MINUTES} 分钟后强制复习会再来一次`
            : '忘了 —— 记一笔，回头再来',
    );
    const nextId = revPool[revPos + 1] ?? null;
    if (nextId) {
      setRevPos((pos) => pos + 1);
      setView(nextCards.findIndex((one) => one.id === nextId));
      setFlipped(false);
      setRevId(nextId);
    } else {
      setRevId(null);
      setRevPos(revPool.length);
    }
  }, [cards, fishCards, revFree, revId, revPool, revPos, revResched]);
  const openPanel = useCallback((next: 'review' | 'album') => {
    setCards(loadCards().cards); // 每次打开重读：刚抽的卡也在
    setLibLearned(loadLibLearned()); // 图书馆刚学过的词也在
    setPanel(next);
    setView(-1);
    setFlipped(false);
    setPage(0);
  }, []);
  /* 跨天刷新：应用会收进托盘常驻，日期不能只在挂载/浇水时算一次，
     否则第二天打开田垄仍拿昨天的 today，按钮一直显示「今天浇过了」。 */
  const [, setDayTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setDayTick((n) => n + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const today = localDay();
  const inField = useMemo(() => gardenCards(garden), [garden]);
  const seedable = useMemo(() => seedableCards(garden), [garden]);
  /* 3×3 田垄：长度固定 9，空格子是 null */
  const fieldSlots = useMemo(() => gardenSlots(garden), [garden]);
  const focusCard =
    gardenSlot === null ? null : fieldSlots[gardenSlot] ?? null;

  // 室内 / 户外；户外再分庭院与村子
  // 没有显式指定时，接着上次下线的地方站（退出重登不回到初始落点）
  const [inside, setInside] = useState(() => {
    if (bootParam('inside') === '1') return true;
    if (bootParam('outside') === '1') return false;
    return readHomePos()?.scene === 'room';
  });
  const [world, setWorld] = useState<WorldScene>(() => {
    if (bootParam('scene') === 'village') return 'village';
    if (bootParam('scene') === 'court') return 'court';
    return readHomePos()?.scene === 'village' ? 'village' : 'court';
  });
  const [entry, setEntry] = useState<EntryGate>(() =>
    bootParam('from') === 'west' ? 'west' : 'home',
  );
  const [fromRoom, setFromRoom] = useState(false); // 从室内出来：门先全开、再自动关
  const [off, setOff] = useState({ x: 0, y: 0 }); // 窗口拖动偏移

  const winDrag = useRef<{ dx: number; dy: number } | null>(null);
  const toastTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );


  const flash = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 1800);
  }, []);

  // ---- 窗口拖动 ----
  function barDown(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('.win-acts')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    winDrag.current = { dx: e.clientX - off.x, dy: e.clientY - off.y };
  }
  function barMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!winDrag.current) return;
    setOff({ x: e.clientX - winDrag.current.dx, y: e.clientY - winDrag.current.dy });
  }
  const barUp = () => {
    winDrag.current = null;
  };

  /** 田垄：浇水 / 收获。写库后同步本地状态，并让首页的卡册跟着刷新 */
  function applyGarden(res: ReturnType<typeof waterOne>) {
    const before = new Set(items.items.map((one) => one.id));
    setGarden(res.cards);
    /* 卡册 state 也要跟着刷：种下写的是磁盘，本地 cards 若停在种前，
       答题时拿它当基底回写会把 plantedAt/slot 抹掉，田里的作物就消失了。 */
    setCards(res.cards.cards);
    setItems(res.items);
    setGardenNote(res.message);
    if (res.ok) onGardenChange?.();
    /* 收货这一刻就把道具图画出来：先命中种下/提竿时预热好的缓存，没有才现画。
       失败不静默——把原因写进田垄提示，玩家能看见「为什么没图」。 */
    const added = res.ok ? res.items.items.filter((one) => !before.has(one.id)) : [];
    if (added.length === 0) return;
    void (async () => {
      const failed: string[] = [];
      for (const one of added) {
        const out = await ensureItemArt(one);
        if (!out.ok) failed.push(`${one.word}：${out.error ?? '没拿到图'}`);
      }
      setItems(loadItems());
      if (failed.length > 0) {
        setGardenNote(`${res.message} ｜ 图没画出来 —— ${failed.join('；')}`);
      }
    })();
  }

  /* ── 交互学习 → 连锁复习（D48） ──
     种下、浇水、钓到鱼，都会把这个词塞进复习队列；之后每次再进田里浇水、再钓鱼，
     都先把队列里**到期的**旧账还掉，这就是「此后必定连锁」。
     题型由队列项的 step 决定：认词义 → 选中文 → 选英文 → 拼单词 → 填空。 */
  const [queue, setQueue] = useState<QueueItem[]>(() => loadQueue());
  const [learnItem, setLearnItem] = useState<QueueItem | null>(null);
  /** 这一题实际用的题型（cloze 没例句时会降级成 cn2en-choice） */
  const [learnKind, setLearnKind] = useState<ReviewKind>('meaning');
  /** 选择题的选项（需要敲键盘的题为空） */
  const [learnChoices, setLearnChoices] = useState<string[]>([]);
  /** 拼词：已点出的字母 / 可点的字母池 */
  const [spellPicked, setSpellPicked] = useState<string[]>([]);
  const [spellPool, setSpellPool] = useState<string[]>([]);
  /** 输入型题（回忆中文 / 写英文 / 听音写词 / 造句）的作答 */
  const [learnInput, setLearnInput] = useState('');
  /** 本题是否已作答（显示对错 + 正确答案，等玩家点「继续」） */
  const [learnDone, setLearnDone] = useState(false);
  /** 学完当前词后还剩几个真正到期的旧账（按天排期，第二天才到期）。
   *  >0 时结果页只给「继续复习」，还完才给「完成」（D62 用户口径）。 */
  const [learnDueLeft, setLearnDueLeft] = useState(0);
  const learnDueRef = useRef<QueueItem | null>(null);
  /** 开放题（回忆中文 / 造句）判不中时先不扣分：亮出标准答案，让玩家自己说对不对 */
  const [learnPending, setLearnPending] = useState(false);
  /** 正在让 AI 判这一次的中文答案（判不中时） */
  const [learnGrading, setLearnGrading] = useState(false);
  /** AI 的判语：没认出 / 没接上，显示在对照卡里 */
  const [learnGradeNote, setLearnGradeNote] = useState('');

  /* ── 图书馆 · 学习（D57）──
     面板里能改学习范围、选「按数量 / 按时间」；复习不单列，到期旧词优先混进来。
     会话词序存在 ref 里（不触发重渲染），答题进度用 state 给面板显示。 */
  const [libPlan, setLibPlan] = useState<LibPlan>(() => loadLibPlan());
  const [libOn, setLibOn] = useState(false);
  /* 书桌复习：也走「一题接一题」的题型循环（和图书馆同一套题面/判定），
     不再只是翻面看释义 → 自评。2026-11-28 用户要求。 */
  const [revQuizOn, setRevQuizOn] = useState(false);
  const [revQuizStat, setRevQuizStat] = useState({ right: 0, total: 0 });
  const [revQuizResult, setRevQuizResult] = useState('');
  const [libLeft, setLibLeft] = useState(0);
  /** 本轮已经「熟练」的词数（同一个词累计答对 LIB_MASTER_NEED 次） */
  const [libMastered, setLibMastered] = useState(0);
  /** 本轮词池一共几个（进度显示用；按数量模式以实际抽到的词数为准） */
  const [libTotal, setLibTotal] = useState(0);
  const [libSummary, setLibSummary] = useState('');
  const libWords = useRef<string[]>([]);
  const libPos = useRef(0);
  const libLatest = useRef<QueueItem[]>([]);
  const libEndAt = useRef(0);
  const libEndTimer = useRef<number | null>(null);
  const libDoneRef = useRef(0);
  const libMasteredRef = useRef(0);
  /** 本轮每个词答对了几次（答错清零），达到 LIB_MASTER_NEED 即熟练 */
  const libMastery = useRef(new Map<string, number>());
  /** 答错后还要「隔几题」才再出现（同一题不会立刻重复，D60） */
  const libCool = useRef(new Map<string, number>());
  const libPlanRef = useRef(libPlan);
  libPlanRef.current = libPlan;

  /* 按时间的会话：每秒刷一次剩余时间，显示在学面板标题上 */
  useEffect(() => {
    if (!libOn || libPlan.mode !== 'time') return;
    const tick = () => setLibLeft(Math.max(0, Math.ceil((libEndAt.current - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [libOn, libPlan.mode]);
  const [learnRight, setLearnRight] = useState(false);
  /* 正在读音的词：让所有 ▶ 按钮在播放期间有可见变化（用户 2026-11-28 要求） */
  const [saying, setSaying] = useState<string | null>(null);
  /** 强制复习的紧跟计时器：答完当前题后，把到期的词紧接着排上 */
  const learnTimer = useRef<number | null>(null);
  const stopLearnTimer = useCallback(() => {
    if (learnTimer.current != null) {
      window.clearTimeout(learnTimer.current);
      learnTimer.current = null;
    }
  }, []);
  useEffect(() => stopLearnTimer, [stopLearnTimer]);

  /** 写回一张卡（其余卡原样） */
  function patchLearnCard(next: WordCard) {
    const store = loadCards();
    /* 只覆盖学习进度字段；田垄字段（plantedAt / slot / harvestedAt）一律以磁盘为准。
       答完题的 next 可能是种下前捕获的旧卡，整条替换会把田里的作物抹掉。 */
    const nextCards = store.cards.map((one) =>
      one.id === next.id
        ? {
            ...one,
            ...next,
            plantedAt: one.plantedAt ?? next.plantedAt,
            slot: one.slot ?? next.slot,
            harvestedAt: one.harvestedAt ?? next.harvestedAt,
          }
        : one,
    );
    saveCards({ ...store, cards: nextCards });
    setCards(nextCards);
    setGarden((prev) => ({ ...prev, cards: nextCards }));
    onGardenChange?.();
  }

  function shuffled<T>(list: T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** 干扰项：先拿卡册里的词，不够再从当前词库补 */
  function distractors(except: string, want: number): string[] {
    const seen = new Set<string>([except.toLowerCase()]);
    const out: string[] = [];
    for (const one of cards) {
      const key = one.word.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(one.word);
      if (out.length >= want) break;
    }
    while (out.length < want) {
      const extra = pickLevelWord().en;
      const key = extra.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(extra);
    }
    return out;
  }

  /** 朗读英文：真人录音优先（audio.ts 三级降级），拿不到才退回系统朗读 */
  const sayKey = (w: string) => w.trim().toLowerCase();

async function speak(word: string) {
  const id = sayKey(word);
  if (saying === id) {
    stopVoice();
    setSaying(null);
    return;
  }
  setSaying(id);
  const started = Date.now();
  try {
    await playWord(word);
  } catch {
    /* 播放失败也要复位，不能一直停在播放态 */
  }
  // 真人录音通常 0.6~1.2s；若接口只返回「开始播放」，也保证至少 700ms 的可见反馈
  const wait = Math.max(0, 700 - (Date.now() - started));
  window.setTimeout(() => setSaying((cur) => (cur === id ? null : cur)), wait);
}

  /* ── 整句翻译（D51）：书桌复习里的专门功能 ──
     出一句中文（AI 现编，没配 AI 用本地题库）→ 自己写 → 对照参考译文。
     只对照不判对错：翻译没有唯一答案，判分既贵又不稳。 */
  const [transOn, setTransOn] = useState(false);
  const [transItem, setTransItem] = useState<TranslationItem | null>(null);
  const [transInput, setTransInput] = useState('');
  const [transBusy, setTransBusy] = useState(false);
  const [transChecked, setTransChecked] = useState<{ en: string; hit: number; total: number; exact: boolean } | null>(null);
  const [transNote, setTransNote] = useState('');

  async function nextTranslation(avoid: string[] = []) {
    setTransBusy(true);
    setTransChecked(null);
    setTransInput('');
    setTransNote('');
    const res = await askTranslation(avoid);
    setTransItem(res.item);
    setTransBusy(false);
    if (res.degraded) setTransNote('AI 没接上，先用本地题库出题。');
  }

  function submitTranslation() {
    if (!transItem) return;
    const check = compareTranslation(transInput, transItem.en);
    setTransChecked({ en: transItem.en, ...check });
  }

  function openTranslation() {
    setTransOn(true);
    if (!transItem) void nextTranslation();
  }

  /**
   * 按队列项出这一题。题型由 kindOf 按阶段选池决定（L1 再认 / L2 线索 / L3 产出 / L4 应用）。
   * cloze 需要有例句，没有就退回「看中选英」，不出一道空题。
   */
  function openQuestion(item: QueueItem) {
    let kind: ReviewKind = kindOf(item);
    if (kind === 'cloze' && !(item.example && item.example.toLowerCase().includes(item.word.toLowerCase()))) {
      kind = 'cn2en-choice';
    }
    /* 词组带空格：拼写 / 听写 / 填空 / 造句都不适用，降级成「看英选中」 */
    if (
      /\s/.test(item.word.trim()) &&
      (kind === 'spell' || kind === 'dictation' || kind === 'cloze' || kind === 'make-sentence' || kind === 'cn2en-hint')
    ) {
      kind = 'en2cn-choice';
    }
    setLearnItem(item);
    setLearnKind(kind);
    setLearnDone(false);
    setLearnPending(false);
    setLearnGrading(false);
    setLearnGradeNote('');
    setLearnRight(false);
    setSpellPicked([]);
    setLearnInput('');
    const word = item.word.toLowerCase();
    const englishOptions = () => shuffled([item.word, ...distractors(item.word, 3)]);
    const chineseOptions = () => {
      const seen = new Set<string>([item.zh]);
      const out: string[] = [];
      for (const one of cards) {
        if (!one.zh || seen.has(one.zh)) continue;
        seen.add(one.zh);
        out.push(one.zh);
        if (out.length >= 3) break;
      }
      while (out.length < 3) {
        const extra = pickLevelWord().zh;
        if (!extra || seen.has(extra)) continue;
        seen.add(extra);
        out.push(extra);
      }
      return shuffled([item.zh, ...out]);
    };

    switch (kind) {
      case 'cn2en-choice':
        setLearnChoices(englishOptions());
        setSpellPool([]);
        break;
      case 'en2cn-choice':
        setLearnChoices(chineseOptions());
        setSpellPool([]);
        break;
      case 'cloze':
        setLearnChoices(englishOptions());
        setSpellPool([]);
        break;
      case 'spell':
        setLearnChoices([]);
        setSpellPool(shuffled(word.split('')));
        break;
      case 'dictation':
        setLearnChoices([]);
        setSpellPool([]);
        /* 进面板之后再读，免得语音和面板动画抢第一个字 */
        window.setTimeout(() => speak(item.word), 160);
        break;
      default:
        /* en2cn-recall / cn2en-hint / make-sentence / meaning：靠输入或按钮 */
        setLearnChoices([]);
        setSpellPool([]);
    }
  }

  /** 一次交互学习：先入队，再取当前该答的一道
   *  · 刚种下 / 刚浇水这个词是**新词**（step 0）→ 就出它，固定「认词义」，
   *    不能被队列里别人的旧账插队（否则第一次见就变成选择题）；
   *  · 它是复习（step > 0）→ 先还到期的旧账，没有就出它。 */
  function startLearn(info: Parameters<typeof enqueue>[1], source: ReviewSource) {
    const now = Date.now();
    const next = enqueue(queue, info, source, now);
    setQueue(next);
    saveQueue(next);
    /* 2026-11-28 修：用户刚点的那个词**必须就是这一题**。
       以前在「这个词已经学过（step>0）」时会改用队列里别的到期词，
       于是「种下 wipe」会跳出另一个词，答完又被判成复习、关不掉。 */
    const mine = findItem(next, info.word);
    if (mine) openQuestion(mine);
  }

  /** 答完一题：队列升/降档，卡册记一笔。
   *  有到期的词 → **立刻快速切**下一题（强制复习，期间不给退出）；
   *  没有到期词 → 才显示结果、允许关闭。 */
  function answerLearn(correct: boolean) {
    const item = learnItem;
    if (!item) return;
    const now = Date.now();
    const next = answerQueue(queue, item.id, correct, now);
    /* 进度统一：不管是在田里、钓鱼还是图书馆学的，都写回卡册 + 同一个复习队列 */
    const card = cards.find((one) => one.word.toLowerCase() === item.id);
    if (card) patchLearnCard(correct ? applyCorrect(card, now) : applyWrong(card, now));
    /* 书桌复习会话：答完自动下一题；最后一题出统计（和图书馆同一种循环） */
    if (revQuizOn) {
      setQueue(next);
      saveQueue(next);
      setLearnRight(correct);
      stopLearnTimer();
      const right = revQuizStat.right + (correct ? 1 : 0);
      const total = revQuizStat.total + 1;
      setRevQuizStat({ right, total });
      setRevStats((prev) => ({ ...prev, [correct ? 'yes' : 'no']: prev[correct ? 'yes' : 'no'] + 1 }));
      setLearnDone(true);
      const nextId = revPool[revPos + 1] ?? null;
      if (nextId) {
        learnTimer.current = window.setTimeout(() => {
          learnTimer.current = null;
          setRevPos((pos) => pos + 1);
          askReviewCard(nextId);
        }, 900);
      } else {
        setRevQuizResult(`这一轮 ${total} 题，答对 ${right} 题`);
        learnTimer.current = window.setTimeout(() => {
          learnTimer.current = null;
          closeReviewQuiz();
        }, 1200);
      }
      return;
    }
    /* 图书馆会话：答完先停在结果页，等玩家点「下一题」再切（不自动跳） */
    if (libOn) {
      libLatest.current = next;
      setQueue(next);
      saveQueue(next);
      libDoneRef.current += 1;
      /* 熟练度：同一个词累计答对 LIB_MASTER_NEED 次才算熟练，答错归零。
         没熟练的词下一步还会被重出（见 nextLibraryQuestion）。 */
      const prevHit = libMastery.current.get(item.id) ?? 0;
      const hit = correct ? Math.min(LIB_MASTER_NEED, prevHit + 1) : 0;
      libMastery.current.set(item.id, hit);
      /* 答错：熟练度清零，并隔 3 题再出现（不立刻重复） */
      if (!correct) libCool.current.set(item.id, 3);
      if (hit >= LIB_MASTER_NEED && prevHit < LIB_MASTER_NEED) {
        libMasteredRef.current += 1;
        setLibMastered(libMasteredRef.current);
      }
      setLearnRight(correct);
      stopLearnTimer();
      setLearnDone(true);
      return;
    }
    setQueue(next);
    saveQueue(next);
    setLearnRight(correct);
    stopLearnTimer();
    /* 学完当前词之后，才轮到「过往到期旧账」的强制复习（D62，用户口径）：
       · 到期只按天算（今天学的词第二天才到期），没学过 / 今天刚学的不会被拉进来；
       · 有到期旧账 → 结果页给「继续复习 · 还有 N 个」，点它才切下一题。
         绝不 setTimeout 自动切题——那种写法一旦切题失败就停在无按钮的死界面，
         正是用户报的「完成点不了、也不跳下一个」；
       · 还完了才给「完成」。 */
    const others = next.filter((one) => one.id !== item.id);
    learnDueRef.current = pickDue(others, now);
    setLearnDueLeft(countDue(others, now));
    setLearnDone(true);
  }

  /** 结果页点「继续复习」：切到下一个真正到期的旧词（只在玩家点的时候发生）。 */
  function continueDueReview() {
    const due = learnDueRef.current;
    if (!due) {
      setLearnDueLeft(0);
      return;
    }
    openQuestion(due);
    learnDueRef.current = null;
    setLearnDueLeft(0);
  }

  /* ——— 书桌复习 · 做题循环 ———
     复用学习面板的九种题型：按词的 step 选题型、答对升档 / 答错降档，
     走完 revPool 出统计。这样书桌复习和图书馆是同一个「做题循环」形态。 */
  function reviewCardOf(id: string) {
    return (
      cards.find((one) => one.id === id) ??
      fishCards.find((one) => one.id === id) ??
      libCards.find((one) => one.id === id)
    );
  }

  function queueItemOfCard(card: (typeof cards)[number]) {
    const found = findItem(queue, card.word.toLowerCase());
    if (found) return found;
    const next = enqueue(queue, fromCard(card), 'water', Date.now());
    setQueue(next);
    saveQueue(next);
    return findItem(next, card.word.toLowerCase());
  }

  function askReviewCard(id: string) {
    const card = reviewCardOf(id);
    if (!card) return;
    setRevId(id);
    const item = queueItemOfCard(card);
    if (item) openQuestion(item);
  }

  function startReviewQuiz() {
    const pool = revPool.length > 0 ? revPool : rangePool.map((card) => card.id);
    if (pool.length === 0) return;
    setRevPool(pool);
    setRevPos(0);
    setRevFree(true);
    setRevStats({ yes: 0, fuzzy: 0, no: 0 });
    setRevQuizStat({ right: 0, total: 0 });
    setRevQuizResult('');
    setRevNote('');
    setRevQuizOn(true);
    setFlipped(false);
    askReviewCard(pool[0]);
  }

  function closeReviewQuiz() {
    stopLearnTimer();
    setLearnItem(null);
    setLearnChoices([]);
    setSpellPool([]);
    setLearnDone(false);
    setLearnPending(false);
    setLearnGrading(false);
    setRevQuizOn(false);
  }

  function nextReviewQuizStep() {
    stopLearnTimer();
    const nextId = revPool[revPos + 1] ?? null;
    if (nextId) {
      setRevPos((pos) => pos + 1);
      askReviewCard(nextId);
      return;
    }
    closeReviewQuiz();
  }

  /** 关掉学习面板（随时可关；到期旧账留到下一次主动学习时再还） */
  function closeLearn() {
    stopLearnTimer();
    learnDueRef.current = null;
    setLearnDueLeft(0);
    setLearnItem(null);
    setLearnChoices([]);
    setSpellPool([]);
    setLearnDone(false);
    setLearnPending(false);
    setLearnGrading(false);
    setLearnGradeNote('');
  }

  /* ── 图书馆 · 学习（D57）────────────────────────────────────────
     走到图书管理员跟前按 E → 选范围 + 按数量/按时间 → 一题接一题。
     复习不单列：到期旧词排在会话词序最前面，和新词一起统称「学习」。 */

  function stopLibrary() {
    setLibOn(false);
    if (libEndTimer.current != null) {
      window.clearTimeout(libEndTimer.current);
      libEndTimer.current = null;
    }
  }

  /** 打开图书馆设置页（先把正在跑的会话停掉） */
  function openLibrary() {
    stopLibrary();
    setPanel('library');
  }

  /** 开始一轮学习：到期旧账优先，再按范围补新词 */
  function startLibrary() {
    const plan = libPlanRef.current;
    saveLibPlan(plan);
    const now = Date.now();
    let next = queue;
    const ids: string[] = [];
    /* 复习和新学混搭：到期旧账优先，再补没到期的旧词；新词按范围抽。
       两种词交错排（新、复、新、复…），避免一口气学一堆生词记不住。 */
    const reviewPool = sortQueue(queue).filter((one) => one.step > 0);
    const reviewCount = plan.mode === 'count' ? Math.max(1, Math.ceil(plan.count / 2)) : 8;
    const reviewIds = reviewPool.slice(0, reviewCount).map((one) => one.id);
    const exclude = new Set(queue.map((one) => one.id));
    for (const id of reviewIds) exclude.add(id);
    const newCount = plan.mode === 'count' ? Math.max(1, plan.count - reviewIds.length) : 12;
    const fresh = pickLibWords(plan.scope, newCount, exclude);
    const newIds: string[] = [];
    for (const word of fresh) {
      const info = {
        id: word.en.toLowerCase(),
        word: word.en,
        zh: word.zh,
        phonetic: word.phonetic,
        example: '',
        exampleZh: '',
      };
      next = enqueue(next, info, 'plant', now);
      newIds.push(info.id);
    }
    for (let i = 0; i < Math.max(newIds.length, reviewIds.length); i += 1) {
      if (newIds[i]) ids.push(newIds[i]);
      if (reviewIds[i]) ids.push(reviewIds[i]);
    }
    setQueue(next);
    saveQueue(next);
    libLatest.current = next;
    libWords.current = ids;
    libPos.current = 0;
    libDoneRef.current = 0;
    libMastery.current = new Map();
    libCool.current = new Map();
    setLibTotal(ids.length);
    libMasteredRef.current = 0;
    setLibMastered(0);
    setLibSummary('');
    setLearnDone(false);
    if (ids.length === 0) {
      setPanel('library');
      setLibSummary('这个范围里没有可学的词');
      return;
    }
    setLibOn(true);
    setPanel('none');
    if (plan.mode === 'time') {
      libEndAt.current = now + plan.minutes * 60_000;
      setLibLeft(plan.minutes * 60);
      libEndTimer.current = window.setTimeout(() => finishLibrary(), plan.minutes * 60_000);
    } else {
      libEndAt.current = 0;
      setLibLeft(0);
    }
    const first = pickLibNext(next);
    if (first) openQuestion(first);
    else advanceLibrary(next);
  }

  /** 从本轮词池里随机挑一个词出题。
      词池是固定的：这一轮抽到哪几个词，整轮就只出现这几个词，并且每个词都会反复出现很多次。
      练到熟练的词**不移出词池**，直到本轮全部熟练才一起结束（用户要求，D60）。 */
  function pickLibNext(latest: QueueItem[]): QueueItem | null {
    const pool = libWords.current.slice();
    if (pool.length === 0) return null;
    /* 每出一题，冷却减 1：答错的词隔几题再来，不当场重复 */
    for (const [id, left] of Array.from(libCool.current)) {
      if (left <= 1) libCool.current.delete(id);
      else libCool.current.set(id, left - 1);
    }
    let ready = pool.filter((id) => !libCool.current.has(id));
    if (ready.length === 0) {
      const sorted = pool
        .slice()
        .sort((a, b) => (libCool.current.get(a) ?? 0) - (libCool.current.get(b) ?? 0));
      ready = sorted.slice(0, 1);
    }
    /* 熟练的词继续出现，但先紧着还没熟练的：70% 概率从「未熟练」里挑。
       这样熟练词不会整轮不再出现，也不会把最后几个生词挤掉。 */
    if (Math.random() < 0.7) {
      const learn = ready.filter((id) => (libMastery.current.get(id) ?? 0) < LIB_MASTER_NEED);
      if (learn.length > 0) ready = learn;
    }
    const id = ready[Math.floor(Math.random() * ready.length)];
    return findItem(latest, id) ?? null;
  }

  /** 会话推进：随机挑一个没熟练的词（答错的要等冷却）→ 全熟练/到点才结束 */
  function advanceLibrary(latest: QueueItem[]) {
    const plan = libPlanRef.current;
    if (plan.mode === 'time' && Date.now() >= libEndAt.current) {
      finishLibrary();
      return;
    }
    /* 按数量：词池里每一个都练到熟练才算结束（不是答满 N 题） */
    if (libMasteredRef.current >= libWords.current.length) {
      finishLibrary();
      return;
    }
    let one = pickLibNext(latest);
    let next = latest;
    if (!one && plan.mode === 'time') {
      /* 时间模式：池子都熟练了，再补一批新词继续 */
      const exclude = new Set(next.map((item) => item.id));
      const fresh = pickLibWords(plan.scope, 10, exclude);
      if (fresh.length > 0) {
        const now = Date.now();
        for (const word of fresh) {
          const info = {
            id: word.en.toLowerCase(),
            word: word.en,
            zh: word.zh,
            phonetic: word.phonetic,
            example: '',
            exampleZh: '',
          };
          next = enqueue(next, info, 'plant', now);
          libWords.current.push(info.id);
        }
        setQueue(next);
        saveQueue(next);
        setLibTotal(libWords.current.length);
        one = pickLibNext(next);
      }
    }
    if (one) {
      openQuestion(one);
      return;
    }
    finishLibrary();
  }

  /** 图书馆「认词义」不是考试：把英文/音标/中文亮出来让玩家看，看完自己点「下一个」 */
  function nextLibMeaning() {
    const item = learnItem;
    if (!item) return;
    const now = Date.now();
    /* 看一遍也算学过：队列与卡册都记一笔（和田里点「记住了」同口径） */
    const next = answerQueue(queue, item.id, true, now);
    const card = cards.find((one) => one.word.toLowerCase() === item.id);
    if (card) patchLearnCard(applyCorrect(card, now));
    setQueue(next);
    saveQueue(next);
    libLatest.current = next;
    libDoneRef.current += 1;
    setLearnDone(false);
    const plan = libPlanRef.current;
    if (libMasteredRef.current >= libWords.current.length) {
      finishLibrary();
      return;
    }
    if (plan.mode === 'time' && Date.now() >= libEndAt.current) {
      finishLibrary();
      return;
    }
    advanceLibrary(next);
  }

  /** 结果页点「下一题」：从池子里随机挑下一个没熟练的词（答错的已冷却几题） */
  function nextLibraryQuestion() {
    const plan = libPlanRef.current;
    if (libMasteredRef.current >= libWords.current.length) {
      finishLibrary();
      return;
    }
    if (plan.mode === 'time' && Date.now() >= libEndAt.current) {
      finishLibrary();
      return;
    }
    advanceLibrary(libLatest.current);
  }

  /** 结束一轮：关掉学习面板，回到图书馆设置页并给出这一次的成绩 */
  function finishLibrary() {
    // 复习范围要覆盖「所有学过的单词」：这一轮学过的都记进图书馆学习记录
    const doneIds = new Set(libWords.current);
    const learned = libLatest.current.filter((one) => doneIds.has(one.id));
    if (learned.length > 0) {
      setLibLearned(
        recordLibLearned(
          learned.map((one) => ({ en: one.word, zh: one.zh, phonetic: one.phonetic })),
        ),
      );
    }
    const plan = libPlanRef.current;
    const done = libDoneRef.current;
    stopLibrary();
    setLearnItem(null);
    setLearnChoices([]);
    setSpellPool([]);
    setLearnDone(false);
    setLibSummary(
      done > 0
        ? plan.mode === 'count'
          ? `这一次把 ${libMasteredRef.current} / ${libWords.current.length} 个词练到熟练（共答 ${done} 题）`
          : `这一次学了 ${done} 题 · ${libMasteredRef.current} 个词练到熟练 · ${plan.minutes} 分钟`
        : '这一次还没答题就结束了',
    );
    setPanel('library');
  }

  /** 拼词：点一个字母 */
  function pickLetter(index: number) {
    if (!learnItem || learnDone) return;
    const letter = spellPool[index];
    if (letter == null) return;
    const picked = [...spellPicked, letter];
    setSpellPicked(picked);
    setSpellPool(spellPool.filter((_, i) => i !== index));
    if (picked.length >= learnItem.word.length) {
      answerLearn(picked.join('') === learnItem.word.toLowerCase());
    }
  }

  /** 输入型题（回忆中文 / 写英文 / 听音写词 / 造句）提交 */
  /** 输入型题提交（D58）：选择题/拼写/听写答案离散，仍然自动判；
      但「回忆中文」「造句」的正确答案有无数种说法，判不中时**不扣分**，
      转成「对一下答案」——把标准释义亮出来，玩家自己点「意思对」或「没答上」。 */
  function submitTyped() {
    const item = learnItem;
    if (!item || learnDone || learnGrading) return;
    const ok = checkTyped(item, learnKind, learnInput);
    if (ok) {
      answerLearn(true);
      return;
    }
    /* 回忆中文：本地没判中，让 AI 再判一次「是不是同一个意思」。
       只有 AI 说「对」才直接过；说「错」或没接上，都退回玩家自评（不扣分）。 */
    if (learnKind === 'en2cn-recall') {
      const answer = learnInput;
      const word = item.word;
      const zh = item.zh;
      setLearnGrading(true);
      void aiGradeMeaning(word, zh, answer)
        .then((verdict) => {
          if (verdict === 'yes') {
            answerLearn(true);
            return;
          }
          setLearnGradeNote(
            verdict === 'no' ? 'AI 没认出这个意思，你自己看算不算对。' : 'AI 没接上，你自己看算不算对。',
          );
          setLearnPending(true);
        })
        .finally(() => setLearnGrading(false));
      return;
    }
    if (learnKind === 'make-sentence') {
      setLearnPending(true);
      return;
    }
    answerLearn(false);
  }

  /** 走进屋门：切室内 */
  const enterRoom = useCallback(() => {
    setInside(true);
    setEntry('home');
    setFromRoom(false);
  }, []);

  /** 室内走到门口按 E：回庭院（不做开门动画，门就是底图上那扇） */
  const leaveRoom = useCallback(() => {
    setInside(false);
    setEntry('home');
  }, []);

  /** 室内按 E：书桌开复习、书架开卡册（都在小窗里展开，不退出）；
      床边按 E = 合上账本睡下（打开主界面那张睡眠页，D62） */
  const roomAction = useCallback(
    (kind: 'review' | 'album' | 'rest') => {
      if (kind === 'review') {
        openPanel('review');
        return;
      }
      if (kind === 'album') {
        openPanel('album');
        return;
      }
      if (onSleep) {
        onSleep();
        return;
      }
      flash('睡一会儿 —— 夜里再回来');
    },
    [flash, onSleep, openPanel],
  );

  /** 两个户外场景之间走 */
  const travel = useCallback((next: WorldScene) => {
    setWorld(next);
    setEntry('west');
    flash(next === 'village' ? '走到村子了' : '回到庭院');
  }, [flash]);

  const openFarm = useCallback(() => {
    setGardenOpen(true);
    setGardenNote('');
  }, []);

  /** 地图上站在某一格上按 E（设计稿的 nearestPlot 口径）：
      有作物就地浇水/收获；空地只弹「这一格种什么」的选卡器，
      不弹 3×3 田垄总览（总览另有入口：走到田垄按 E / openFarm）。 */
  function farmAction(slot: number) {
    const card = fieldSlots[slot] ?? null;
    if (!card) {
      if (inField.length >= fieldEdge * fieldEdge) {
        flash('已达种植上限，先收获或去木工房提升容量。');
        return;
      }
      setGardenSlot(null);
      setPickSlot(slot);
      setGardenNote('');
      return;
    }
    if (canHarvest(card)) {
      applyGarden(harvestOne(card.id));
      return;
    }
    /* 浇水当场就是一次学习/复习：面板自己弹出来，不用再点第二次 */
    const watered = waterOne(card.id);
    applyGarden(watered);
    const fresh = watered.cards.cards.find((one) => one.id === card.id);
    if (watered.ok && fresh) startLearn(fromCard(fresh), 'water');
  }

  /** 木工房开地：扣墨点换下一级格子（3×3 → 4×4 → 5×5）。
      田里已经种下的卡不受影响——slot 只是序号，格子变多不会动它。 */
  function expandPlot() {
    const res = expandField();
    setItems(res.items);
    setFieldEdge(res.edge);
    setGardenNote(res.message);
    if (res.ok) {
      setGardenSlot(null);
      setPickSlot(null);
    }
  }

  /* ── 商店（店主）：卖背包里的道具换墨点、花墨点升背包 ──
     走位到店主跟前按 E 由 TownCanvas 通知；卖出与升级都写同一份 items 存档。 */
  /** 打开储物房（村庄 SE 那间瓦顶屋，D61） */
  function openStorage() {
    setPanel('storage');
  }

  /** 打开木匠：给土地 / 储物房扩建（花墨点） */
  function openCarpenter() {
    setPanel('carpenter');
    setGardenNote('');
  }

  /* ── 时报员（收藏室门前那位先生）：阅读题 / 英文新闻 / 翻译题，全部走 AI ── */
  const [pressTab, setPressTab] = useState<'reading' | 'news' | 'trans'>('reading');
  const [pressLevel, setPressLevel] = useState<PressLevel>('cet4');
  const [pressBusy, setPressBusy] = useState(false);
  const [pressNote, setPressNote] = useState('');
  const [pressReading, setPressReading] = useState<ReadingSet | null>(null);
  const [pressPicked, setPressPicked] = useState<(number | null)[]>([]);
  const [pressGrade, setPressGrade] = useState<ReadingGrade | null>(null);
  const [pressNews, setPressNews] = useState<NewsPiece | null>(null);
  const [pressWord, setPressWord] = useState<{ word: string; zh: string } | null>(null);
  const [pressTrans, setPressTrans] = useState<TransPiece | null>(null);
  const [pressText, setPressText] = useState('');
  const [pressShowEn, setPressShowEn] = useState(false);
  const [pressReview, setPressReview] = useState<TransReview | null>(null);

  /* ── 听说先生（茶馆门口）：听力按考试规则，口语照课程跟读 ── */
  const [listenTab, setListenTab] = useState<'listening' | 'speaking'>('listening');
  const [listenLevel, setListenLevel] = useState<ListenLevel>('cet4');
  const [listenBusy, setListenBusy] = useState(false);
  const [listenNote, setListenNote] = useState('');
  const [listenSet, setListenSet] = useState<ListeningSet | null>(null);
  const [listenPicked, setListenPicked] = useState<(number | null)[]>([]);
  const [listenGraded, setListenGraded] = useState<boolean>(false);
  const [speakTask, setSpeakTask] = useState<SpeakTask | null>(null);
  const [speakHeard, setSpeakHeard] = useState('');
  const [speakScore, setSpeakScore] = useState<SpeakScore | null>(null);
  const [speakListening, setSpeakListening] = useState(false);
  /* 录音状态：红点 + 计时 + 用户可提前点「完成录音」收尾 */
  const speakStopRef = useRef<(() => void) | null>(null);
  const speakTickRef = useRef<number | null>(null);
  const speakHeardRef = useRef('');
  const [speakSecs, setSpeakSecs] = useState(0);
  const [listenRate, setListenRate] = useState(0.85);
  const [listenScript, setListenScript] = useState(false);
  const [speakMode, setSpeakMode] = useState<'shadow' | 'scene'>('shadow');
  const [speakReview, setSpeakReview] = useState<SpeakReview | null>(null);
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [turns, setTurns] = useState<DialogueTurn[]>([]);
  const [sceneBusy, setSceneBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speakingLine, setSpeakingLine] = useState<number | null>(null);

  useEffect(() => onPlayState(setSpeaking), []);
  useEffect(
    () => onNeedGesture(() => setListenNote('浏览器拦了自动播放，点「▶ 播放全文」开始。')),
    [],
  );
  /* 整段听力走系统 TTS；机器没装英文语音时 give 一句能照着做的提示 */
  useEffect(
    () =>
      onSpeakFail(() =>
        setListenNote(
          '这台机器没有英文朗读语音。到 Windows 设置 → 时间和语言 → 语音 → 添加英语（美国）语音包，装完重开本程序再点播放。',
        ),
      ),
    [],
  );

  function toggleFullListen() {
    if (!listenSet) return;
    if (speaking && speakingLine === -1) {
      pauseSpeak();
      setSpeaking(false);
      return;
    }
    if (isPaused() && speakingLine === -1) {
      resumeSpeak();
      setSpeaking(true);
      return;
    }
    setSpeakingLine(-1);
    setSpeaking(true);
    speakEn(
      listenSet.lines.map((l) => l.en).join(' '),
      listenRate,
    );
  }

  function toggleLine(i: number, text: string) {
    if (speaking && speakingLine === i) {
      pauseSpeak();
      setSpeaking(false);
      return;
    }
    if (isPaused() && speakingLine === i) {
      resumeSpeak();
      setSpeaking(true);
      return;
    }
    setSpeakingLine(i);
    setSpeaking(true);
    speakEn(text, listenRate);
  }

  function openListen() {
    setPanel('listen');
    setListenNote('');
  }

  async function listenNext() {
    if (listenBusy) return;
    setListenBusy(true);
    setListenNote('AI 正在按考试规则出听力…');
    const set = await askListening(listenLevel);
    setListenSet(set);
    setListenPicked([]);
    setListenGraded(false);
    setListenBusy(false);
    // 生成后先留 3 秒准备时间，再自动播放全文（点按钮本身就是用户手势）
    let left = 3;
    setListenNote(`准备好了吗？${left} 秒后自动播放全文…`);
    const timer = window.setInterval(() => {
      left -= 1;
      if (left > 0) {
        setListenNote(`准备好了吗？${left} 秒后自动播放全文…`);
        return;
      }
      window.clearInterval(timer);
      setListenNote(set.source === 'ai' ? '' : 'AI 没接上，先用本地题库。');
      setSpeakingLine(-1);
      setSpeaking(true);
      speakEn(
        set.lines.map((l) => l.en).join(' '),
        listenRate,
      );
    }, 1000);
  }

  function listenPick(qi: number, oi: number) {
    if (listenGraded) return;
    setListenPicked((prev) => {
      const next = prev.slice();
      next[qi] = oi;
      return next;
    });
  }

  function listenSubmit() {
    if (!listenSet) return;
    setListenGraded(true);
  }

  async function speakNext() {
    if (listenBusy) return;
    setListenBusy(true);
    setListenNote('AI 正在出跟读句…');
    stopSpeak();
    const task = await askSpeak(listenLevel);
    setSpeakTask(task);
    setSpeakHeard('');
    setSpeakScore(null);
    setListenNote(task.source === 'ai' ? '' : 'AI 没接上，先用本地题库。');
    setListenBusy(false);
  }

  function speakPlay() {
    if (speakTask) speakEn(speakTask.en, listenRate);
  }

  async function speakReviewNow() {
    if (!speakTask || !speakHeard || listenBusy) return;
    setListenBusy(true);
    setListenNote('AI 正在分析你的口语…');
    const review = await askSpeakReview(speakTask, speakHeard);
    setSpeakReview(review);
    setListenNote('');
    setListenBusy(false);
  }

  async function startScene() {
    if (listenBusy) return;
    setListenBusy(true);
    setListenNote('AI 正在搭情景…');
    const sc = await askScenario(listenLevel);
    setScenario(sc);
    setTurns([{ role: 'ai', en: sc.opening, zh: sc.openingZh }]);
    setSpeakReview(null);
    setListenNote(sc.source === 'ai' ? '' : 'AI 没接上，先用本地场景。');
    speakEn(sc.opening, listenRate);
    setListenBusy(false);
  }

  function sceneSpeak() {
    if (!scenario || sceneBusy) return;
    setSceneBusy(true);
    setListenNote('');
    const stop = startRecognize(
      (text) => {
        const mine = text.trim();
        if (!mine) {
          setSceneBusy(false);
          return;
        }
        const soFar = turns;
        setTurns((prev) => [...prev, { role: 'me', en: mine }]);
        void (async () => {
          const r = await askDialogueReply(scenario, soFar, mine);
          setTurns((prev) => [
            ...prev,
            { role: 'ai', en: r.reply, zh: r.replyZh, feedback: r.feedback, correction: r.correction },
          ]);
          speakEn(r.reply, listenRate);
          setSceneBusy(false);
        })();
      },
      (msg) => {
        setListenNote(msg);
        setSceneBusy(false);
      },
      () => setSceneBusy(false),
    );
    if (!stop) setSceneBusy(false);
  }

  function stopSpeakTick() {
    if (speakTickRef.current != null) {
      window.clearInterval(speakTickRef.current);
      speakTickRef.current = null;
    }
  }

  function speakStart() {
    if (!speakTask || speakListening) return;
    setSpeakHeard('');
    speakHeardRef.current = '';
    setSpeakScore(null);
    setListenNote('');
    setSpeakListening(true);
    setSpeakSecs(0);
    stopSpeakTick();
    const startedAt = Date.now();
    speakTickRef.current = window.setInterval(() => {
      setSpeakSecs(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);
    const stop = startRecognize(
      (text) => {
        speakHeardRef.current = text;
        setSpeakHeard(text);
        setSpeakScore(scoreSpeaking(speakTask.en, text));
      },
      (msg) => {
        setListenNote(msg);
        setSpeakListening(false);
        stopSpeakTick();
      },
      () => {
        setSpeakListening(false);
        stopSpeakTick();
      },
    );
    speakStopRef.current = stop;
    if (!stop) {
      setSpeakListening(false);
      stopSpeakTick();
    }
  }

  /** 用户读完了就点这里：立刻收尾，不等识别器自己判断「说完了」 */
  function speakFinish() {
    const stop = speakStopRef.current;
    speakStopRef.current = null;
    stop?.();
    stopSpeakTick();
    setSpeakListening(false);
    window.setTimeout(() => {
      if (!speakHeardRef.current) {
        setListenNote('这次没听清：靠近麦克风、读得连贯一点，再点「开始跟读」。');
      }
    }, 700);
  }

  function openPress() {
    setPanel('press');
    setPressNote('');
  }

  async function pressNextReading() {
    if (pressBusy) return;
    setPressBusy(true);
    setPressNote('AI 正在按等级出题…');
    const set = await askReading(pressLevel);
    setPressReading(set);
    setPressPicked([]);
    setPressGrade(null);
    setPressNote(set.source === 'ai' ? '' : 'AI 没接上，先用本地题库（题目同样可用）。');
    setPressBusy(false);
  }

  async function pressNextNews() {
    if (pressBusy) return;
    setPressBusy(true);
    setPressNote('AI 正在调取下一篇新闻…');
    const piece = await askNews(pressLevel, pressNews?.title ?? '');
    setPressNews(piece);
    setPressWord(null);
    setPressNote(piece.source === 'ai' ? '' : 'AI 没接上，先给本地示例新闻。');
    setPressBusy(false);
  }

  async function pressNextTrans() {
    if (pressBusy) return;
    setPressBusy(true);
    setPressNote('AI 正在出翻译题…');
    const piece = await askTrans(pressLevel);
    setPressTrans(piece);
    setPressText('');
    setPressShowEn(false);
    setPressReview(null);
    setPressNote(piece.source === 'ai' ? '' : 'AI 没接上，先用本地题库。');
    setPressBusy(false);
  }

  async function pressReviewTrans() {
    if (!pressTrans || !pressText.trim() || pressBusy) return;
    setPressBusy(true);
    setPressNote('AI 正在批改…');
    const review = await askTransReview(pressTrans, pressText.trim());
    setPressReview(review);
    setPressNote(review.score > 0 ? '' : 'AI 没接上，先自己对照参考译文。');
    setPressBusy(false);
  }

  function pressPick(qi: number, oi: number) {
    if (pressGrade) return;
    setPressPicked((prev) => {
      const next = prev.slice();
      next[qi] = oi;
      return next;
    });
  }

  function pressSubmit() {
    if (!pressReading) return;
    setPressGrade(gradeReading(pressReading, pressPicked));
  }

  async function pressWordTap(word: string) {
    if (!pressNews) return;
    const local = glossaryZh(pressNews, word);
    if (local) {
      setPressWord({ word, zh: local });
      return;
    }
    setPressWord({ word, zh: '查词中…' });
    const zh = await askWordZh(word);
    setPressWord({ word, zh: zh || '这篇没有它的注释，换个词试试' });
  }

  /** 背包 → 储物房：一件一件搬，满了提示去木工房扩容 */
  function putIntoStorage(item: GardenItem) {
    if (storage.items.length >= storageCapacity(storage.level)) {
      flash('储物房满了，先去木工房扩容。');
      return;
    }
    const nextItems = { ...items, items: items.items.filter((one) => one.id !== item.id) };
    const nextStorage = { ...storage, items: [...storage.items, item] };
    setItems(nextItems);
    saveItems(nextItems);
    setStorage(nextStorage);
    saveStorage(nextStorage);
  }

  /** 储物房 → 背包：背包满了就提示先卖几件 / 升背包 */
  function takeFromStorage(item: GardenItem) {
    if (items.items.length >= bagCapacity(bag.level)) {
      flash('背包满了，先卖几件或去商店升级背包。');
      return;
    }
    const nextStorage = { ...storage, items: storage.items.filter((one) => one.id !== item.id) };
    const nextItems = { ...items, items: [...items.items, item] };
    setStorage(nextStorage);
    saveStorage(nextStorage);
    setItems(nextItems);
    saveItems(nextItems);
  }

  /** 木工房：花墨点给储物房加格（每级 +8，最高 5 级） */
  function upgradeStorage() {
    const cost = storageUpgradeCost(storage.level);
    if (cost === null) return;
    const ink = inkOf(items);
    if (ink < cost) {
      flash(`墨点不够：储物房扩容要 ${cost}，现在 ${ink}`);
      return;
    }
    const nextItems = { ...items, ink: ink - cost };
    const nextStorage = { ...storage, level: storage.level + 1 };
    setItems(nextItems);
    saveItems(nextItems);
    setStorage(nextStorage);
    saveStorage(nextStorage);
    flash(`储物房扩到 ${storageCapacity(nextStorage.level)} 格（花 ${cost} 墨点）`);
    setGardenNote(`储物房扩到 ${storageCapacity(nextStorage.level)} 格（花 ${cost} 墨点）`);
  }

  function openShop() {
    setShopOpen(true);
    setShopNote('');
    setGardenOpen(false);
  }

  function sellOne(id: string) {
    const res = sellItem(id);
    setItems(res.items);
    setShopNote(res.message);
  }

  function sellEverything() {
    const res = sellAllItems();
    setItems(res.items);
    setShopNote(res.message);
  }

  function upgradeBag() {
    const res = expandBag();
    setItems(res.items);
    setBag(res.bag);
    setShopNote(res.message);
  }

  /* ── 钓鱼（D32 / D39）：栈桥尽头按 E 下竿 ──
     钓到的是「带单词的道具」，只记「学过」，不建卡、不占田垄；
     命中已有卡只加 learnCount，不动 waterCount / stage。 */
  const [fishPhase, setFishPhase] = useState<FishPhase>('idle');
  const [fishQ, setFishQ] = useState<FishQuestion | null>(null);
  /** 第一次见这个词：不考选择，只认一遍（和田里第一次见同一个规矩） */
  const [fishFirst, setFishFirst] = useState<FishQuestion['species'] | null>(null);
  const [fishGot, setFishGot] = useState<FishCatch | null>(null);
  const [fishNote, setFishNote] = useState('');
  /* 出题走自适应题库：玩家不选标签，系统按答题表现自动调目标库/辅助库比例 */
  const fishTimer = useRef<number | null>(null);

  const stopFishTimer = useCallback(() => {
    if (fishTimer.current != null) {
      window.clearTimeout(fishTimer.current);
      fishTimer.current = null;
    }
  }, []);

  /* 关掉小窗也要清掉，否则鱼会在看不见的地方继续咬钩 */
  useEffect(() => stopFishTimer, [stopFishTimer]);

  const closeFish = useCallback(() => {
    stopFishTimer();
    setPanel('none');
    setFishPhase('idle');
  }, [stopFishTimer]);

  /** 抛竿：等 0.8–3 秒；咬钩后 2.5 秒不收就跑了 */
  const castLine = useCallback(() => {
    stopFishTimer();
    setFishGot(null);
    setFishQ(null);
    setFishFirst(null);
    setFishNote('');
    setFishPhase('waiting');
    fishTimer.current = window.setTimeout(() => {
      setFishPhase('bite');
      fishTimer.current = window.setTimeout(() => {
        setFishPhase('miss');
        setFishNote('鱼跑了 —— 咬钩之后要赶紧收竿');
      }, 2500);
    }, rollBiteDelay(Math.random, false));
  }, [stopFishTimer]);

  /** 收竿：咬钩时收 → 出题；没咬钩就收 → 空竿 */
  const reelIn = useCallback(() => {
    if (fishPhase !== 'bite') {
      stopFishTimer();
      setFishPhase('miss');
      setFishNote('空竿 —— 还没咬钩，再等等');
      return;
    }
    stopFishTimer();
    const q = buildQuestion(cards, Math.random);
    /* 提竿这一刻鱼种和档位都定了：道具图按鱼种画（鲑鱼就是鲑鱼），收货时直接出图 */
    void prefetchArt(q.species.en, q.rarity);
    /* 第一次见这个词：先认一遍，不出选择题（和种下/浇水的规矩一致） */
    const known = findItem(queue, q.species.en);
    if (!known || known.step === 0) {
      setFishFirst(q.species);
      setFishQ(null);
      setFishPhase('first');
      setPanel('fishing');
      return;
    }
    setFishQ(q);
    setFishPhase('question');
    setPanel('fishing');
  }, [cards, fishPhase, queue, stopFishTimer]);

  /** 栈桥按 E：就地抛竿 —— 鱼线和浮标画在画布水面上，只有答题才开面板 */
  const openFish = useCallback(() => {
    setFishEntries(fishLearnedEntries());
    setFishGot(null);
    setFishQ(null);
    setFishNote('');
    setPanel('none');
    castLine();
  }, [castLine]);

  /** 得鱼：入渔获、记「学过」、进队列、进背包。答对与「第一次见·记住了」共用 */
  const grantFish = useCallback(
    (sp: FishQuestion['species']) => {
      const list = addFishCatch(sp);
      setFishGot(list[list.length - 1] ?? null);
      setFishEntries(fishLearnedEntries());
      if (cards.some((card) => card.word.toLowerCase() === sp.en.toLowerCase())) {
        const bumped = bumpLearnCount(cards, sp.en);
        setCards(bumped);
        saveCards({ ...loadCards(), cards: bumped });
      }
      setFishPhase('result');
      /* 钓到的词只进「连锁复习」队列；它的复习时机交给下次浇水 / 再下竿 */
      const queued = enqueue(queue, fromFish(sp), 'fish', Date.now());
      setQueue(queued);
      saveQueue(queued);
      /* 渔获就是一件道具：进背包、算收藏；背包满了只保留单词记录，不吞道具 */
      const bagNow = loadItems();
      const capacity = bagCapacity();
      if (bagNow.items.length < capacity) {
        const item: GardenItem = {
          id: `fish-${sp.en}-${Date.now()}`,
          word: sp.en,
          zh: sp.zh,
          rarity: sp.rarity,
          quality: QUALITY_BY_RARITY[sp.rarity] ?? 'common',
          traits: [],
          at: Date.now(),
        };
        const nextBag: ItemsStore = { ...bagNow, items: [...bagNow.items, item] };
        saveItems(nextBag);
        setItems(nextBag);
        /* 图不等下一位：入袋就按这个词现画一张（缓存里已在提竿时预先画过则直接命中） */
        void ensureItemArt(item);
        setFishNote(`钓到「${sp.en}」${sp.zh}，道具放进背包了（${nextBag.items.length}/${capacity}）`);
      } else {
        setFishNote(`钓到「${sp.en}」${sp.zh}，但背包满了（${capacity} 格），先卖掉几件道具`);
      }
    },
    [cards, queue],
  );

  /** 第一次见：只认一遍，点「记住了」就算收下（不考选择、不扣分） */
  const answerFishFirst = useCallback(() => {
    if (!fishFirst) return;
    noteAnswer(true);
    grantFish(fishFirst);
    setFishFirst(null);
  }, [fishFirst, grantFish]);

  /** 答题：答对得鱼并记「学过」；答错鱼跑 */
  const answerFish = useCallback(
    (choice: string) => {
      const q = fishQ;
      if (!q) return;
      if (choice !== q.answer) {
        /* 答错不罚：只是把水平权重往回压一点，下一竿多补底子 */
        noteAnswer(false);
        setFishPhase('miss');
        setFishNote(`鱼跑了 —— 正确答案是 ${q.answer}`);
        setFishQ(null);
        setFishGot(null);
        return;
      }
      /* 答对：答得越顺，后面的题越快切到目标库为主 */
      noteAnswer(true);
      grantFish(q.species);
    },
    [fishQ, grantFish],
  );

  /* 单卡视图：复习和卡册共用（先看词、再翻释义） */
  /* 钓鱼临时卡不在 cards 里，view 索引找不到它，所以优先按 revId 找 */
  const cur =
    (revId
      ? cards.find((card) => card.id === revId) ??
        fishCards.find((card) => card.id === revId) ??
        libCards.find((card) => card.id === revId)
      : undefined) ?? (view >= 0 ? cards[view] ?? null : null);
  const oneCard = cur ? (
    <div className="home-sheet-one">
      <div className="home-sheet-word">
        <b>{cur.word}</b>
        <button
          className={`home-sheet-say${saying === sayKey(cur.word) ? ' is-playing' : ''}`}
          type="button"
          onClick={() => speak(cur.word)}
          title="朗读"
          aria-label={`朗读 ${cur.word}`}
        >
          ▶
        </button>
        <em>{[cur.phonetic, cur.pos].filter(Boolean).join(' · ')}</em>
        {flipped ? (
          <div className="home-sheet-def">
            <p>{cur.zh}</p>
            {cur.enDef && <p className="dim">{cur.enDef}</p>}
            {cur.example && (
              <p className="dim">
                “{cur.example}”{cur.exampleZh ? ` —— ${cur.exampleZh}` : ''}
              </p>
            )}
          </div>
        ) : (
          <p className="home-sheet-hint">先自己回想，想好了再翻释义。</p>
        )}
      </div>
      <div className="home-sheet-acts">
        <button className="garden-btn is-session-hide" type="button" onClick={() => setView(-1)}>
          返回
        </button>
        <button className="garden-btn is-ripe" type="button" onClick={() => setFlipped((v) => !v)}>
          {flipped ? '收起释义' : '看释义'}
        </button>
        {view < cards.length - 1 && (
          <button
            className="garden-btn is-session-hide"
            type="button"
            onClick={() => {
              setView(view + 1);
              setFlipped(false);
            }}
          >
            下一张
          </button>
        )}
      </div>
    </div>
  ) : null;

  /** 整句翻译练习：书桌里的专门功能，和单词卡两套东西，切模式用 */
  const transPanel = (
    <div className="trans-panel">
      {transItem ? (
        <>
          <p className="trans-cn">{transItem.zh}</p>
          <textarea
            className="learn-input trans-input"
            rows={3}
            value={transInput}
            onChange={(e) => setTransInput(e.target.value)}
            placeholder="先自己翻，再对照参考译文"
            disabled={transBusy || !!transChecked}
          />
          {transChecked ? (
            <div className="trans-result">
              <p className="trans-ref">{transChecked.en}</p>
              <p className="trans-hit">
                {transChecked.exact
                  ? '一字不差。'
                  : `关键词命中 ${transChecked.hit} / ${transChecked.total} —— 对照上面的译文看差在哪。`}
              </p>
              <div className="home-sheet-acts">
                <button
                  className="garden-btn is-ripe"
                  type="button"
                  disabled={transBusy}
                  onClick={() => void nextTranslation([transItem.zh])}
                >
                  再来一句
                </button>
              </div>
            </div>
          ) : (
            <div className="home-sheet-acts">
              <button
                className="garden-btn is-ripe"
                type="button"
                disabled={transBusy || transInput.trim().length === 0}
                onClick={submitTranslation}
              >
                对照参考
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="review-pick-tip">{transBusy ? '正在出题…' : '还没有题目。'}</p>
      )}
      {transNote && <p className="trans-note">{transNote}</p>}
      <button className="review-quit" type="button" onClick={stopReview}>
        结束练习
      </button>
    </div>
  );

  /** 选卡器：田垄面板里和「地图上站在空格按 E」共用同一块 UI。
      注意 id 不要挂在面板上 —— 地图入口是独立浮层，不跟着面板走。 */
  const pickPanel = (() => {
    if (pickSlot === null) return null;
    return (
      <div className="garden-pick">
        <div className="garden-pick-head">
          <span>第 {pickSlot + 1} 格种什么</span>
          <button className="garden-pick-x" type="button" onClick={() => setPickSlot(null)}>
            取消
          </button>
        </div>
        {seedable.length === 0 ? (
          <p className="garden-empty">还没有卡可种 —— 完成今日任务抽一张卡再来。</p>
        ) : (
          <ul className="garden-list is-compact">
            {seedable.map((card) => (
              <li key={card.id} className="garden-row">
                <div className="garden-word">
                  <b>{card.word}</b>
                  <em>{card.zh}</em>
                </div>
                <button
                  className="garden-btn"
                  type="button"
                  onClick={() => {
                    const slot = pickSlot;
                    const res = plantOne(card.id, Date.now(), slot);
                    applyGarden(res);
                    setPickSlot(null);
                    /* 种子下地这一刻词与稀有度都定了：后台先把将来要收的那件画好 */
                    void prefetchArt(card.word, card.rarity);
                    /* 种下只落地，不出题：学习统一放在「浇水」那一刻（D64） */
                    if (res.ok) {
                      setGardenNote(`已把「${card.word}」种在第 ${slot + 1} 格 —— 浇水时会先认这个词`);
                    }
                  }}
                >
                  种这格
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  })();

  /** 种下 / 浇水后的学习面板：learn 先认词义，review 出选择题。
      面板本身不写库——只有「记住了 / 选一个」才落一笔，关掉不算学过。 */
  /** 学习 / 复习面板：题型由队列项的 step 决定（认词义 → 选中文 → 选英文 → 拼词 → 填空） */
  /** 输入型题目的公共外壳：一个输入框 + 「对一下 / 看答案」 */
  const typedAnswer = (question: string, hint: string, placeholder: string) => (
    <>
      <p className="learn-q">{question}</p>
      <p className="learn-hint">{hint}</p>
      <input
        className="learn-input"
        value={learnInput}
        disabled={learnDone}
        autoFocus
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => setLearnInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submitTyped();
        }}
        placeholder={placeholder}
      />
      {!learnDone && (
        <div className="learn-acts">
          <button className="garden-btn is-session-hide" type="button" onClick={() => answerLearn(false)}>
            不会，看答案
          </button>
          <button
            className="garden-btn is-ripe"
            type="button"
            disabled={learnGrading}
            onClick={submitTyped}
          >
            {learnGrading ? 'AI 对答案…' : '对一下'}
          </button>
        </div>
      )}
    </>
  );

  /** 学习/复习面板：九种题型按 learnKind 渲染，答完给对错 + 连锁「继续」 */
  const learnPanel = learnItem ? (
    <div className="learn-panel" role="dialog" aria-label={KIND_LABEL[learnKind]}>
      <div className="learn-head">
        <span>
          {libOn ? '图书馆 · 学习' : revQuizOn ? '复习 · ' : learnItem.source === 'fish' ? '钓鱼 · ' : learnItem.source === 'plant' ? '种下 · ' : '浇水 · '}
          {KIND_LABEL[learnKind]}
          {revQuizOn && (
            <em className="learn-lock">
              第 {Math.min(revPos + 1, revPool.length)} / {revPool.length} 题
            </em>
          )}
          {libOn && (
            <em className="learn-lock">
              {libPlan.mode === 'count'
                ? `${libMastered} / ${libTotal} 熟练`
                : `${Math.floor(libLeft / 60)}:${String(libLeft % 60).padStart(2, '0')}`}
            </em>
          )}
        </span>
        <button
          className="garden-x"
          type="button"
          onClick={() => {
            stopVoice();
            if (libOn) finishLibrary();
            else if (revQuizOn) closeReviewQuiz();
            else if (learnDueLeft > 0) flash(`还有 ${learnDueLeft} 个到期的词 —— 先还完再走`);
            else closeLearn();
          }}
          aria-label="先不学"
        >
          ×
        </button>
      </div>

      {/* L1 认词义：第一次见这个词固定走这里 */}
      {learnKind === 'meaning' && (
        <>
          <div className="learn-word">
            <b>{learnItem.word}</b>
            <em>{learnItem.phonetic}</em>
            <button className={`learn-say${saying === sayKey(learnItem.word) ? ' is-playing' : ''}`} type="button" onClick={() => speak(learnItem.word)} aria-label="朗读">
              ▶
            </button>
          </div>
          <p className="learn-zh">{learnItem.zh}</p>
          {learnItem.example && (
            <p className="learn-ex">
              {learnItem.example}
              {learnItem.exampleZh && (
                <>
                  <br />
                  <i>{learnItem.exampleZh}</i>
                </>
              )}
            </p>
          )}
          {!learnDone && (
            <div className="learn-acts">
              {libOn && learnItem.step === 0 ? (
                /* 图书馆第一遍：亮出中英让玩家自己记，读完点「下一个」，不自动跳 */
                <button className="garden-btn is-ripe" type="button" onClick={nextLibMeaning}>
                  下一个
                </button>
              ) : (
                <>
                  <button className="garden-btn is-session-hide" type="button" onClick={() => answerLearn(false)}>
                    没记住
                  </button>
                  <button className="garden-btn is-ripe" type="button" onClick={() => answerLearn(true)}>
                    记住了
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}

      {/* L1 看英选中文 */}
      {learnKind === 'en2cn-choice' && (
        <>
          <div className="learn-word">
            <b>{learnItem.word}</b>
            <em>{learnItem.phonetic}</em>
          </div>
          <p className="learn-q">它是什么意思？</p>
          <div className="learn-choices">
            {learnChoices.map((choice) => (
              <button
                key={choice}
                className="garden-btn"
                type="button"
                disabled={learnDone}
                onClick={() => answerLearn(choice === learnItem.zh)}
              >
                {choice}
              </button>
            ))}
          </div>
        </>
      )}

      {/* L1 看中选英 */}
      {learnKind === 'cn2en-choice' && (
        <>
          <p className="learn-q">「{learnItem.zh}」用英文怎么说？</p>
          <div className="learn-choices">
            {learnChoices.map((choice) => (
              <button
                key={choice}
                className="garden-btn"
                type="button"
                disabled={learnDone}
                onClick={() => answerLearn(choice === learnItem.word)}
              >
                {choice}
              </button>
            ))}
          </div>
        </>
      )}

      {/* L2 看英回忆中文（输入，首字提示） */}
      {learnKind === 'en2cn-recall' && (
        <>
          <div className="learn-word">
            <b>{learnItem.word}</b>
            <em>{learnItem.phonetic}</em>
          </div>
          {typedAnswer('它是什么意思？', hintFor(learnItem, learnKind), '写中文意思')}
        </>
      )}

      {/* L2 给中文写英文（首字母 + 字母数） */}
      {learnKind === 'cn2en-hint' && (
        <>
          {typedAnswer(`「${learnItem.zh}」用英文怎么写？`, hintFor(learnItem, learnKind), '写英文单词')}
        </>
      )}

      {/* L3 听音写词 */}
      {learnKind === 'dictation' && (
        <>
          <p className="learn-q">听读音，把单词写出来</p>
          <button className={`learn-say${saying === sayKey(learnItem.word) ? ' is-playing' : ''}`} type="button" onClick={() => speak(learnItem.word)}>
            ▶ 再听一遍
          </button>
          {typedAnswer('', '', '听到什么写什么')}
        </>
      )}

      {/* L3 拼单词（点字母） */}
      {learnKind === 'spell' && (
        <>
          <p className="learn-q">「{learnItem.zh}」—— 按顺序点字母拼出来</p>
          <div className="learn-spell">
            {spellPicked.length === 0 ? (
              <span className="learn-spell-empty">_ _ _</span>
            ) : (
              spellPicked.map((letter, index) => <i key={index}>{letter}</i>)
            )}
          </div>
          <div className="learn-choices">
            {spellPool.map((letter, index) => (
              <button
                key={`${letter}-${index}`}
                className="learn-letter"
                type="button"
                disabled={learnDone}
                onClick={() => pickLetter(index)}
              >
                {letter}
              </button>
            ))}
          </div>
          {!learnDone && (
            <div className="learn-acts">
              <button className="garden-btn is-session-hide" type="button" onClick={() => answerLearn(false)}>
                不会，看答案
              </button>
            </div>
          )}
        </>
      )}

      {/* L4 例句填空 */}
      {learnKind === 'cloze' && (
        <>
          <p className="learn-ex">
            {learnItem.example.replace(new RegExp(learnItem.word, 'i'), '______')}
          </p>
          <div className="learn-choices">
            {learnChoices.map((choice) => (
              <button
                key={choice}
                className="garden-btn"
                type="button"
                disabled={learnDone}
                onClick={() => answerLearn(choice === learnItem.word)}
              >
                {choice}
              </button>
            ))}
          </div>
        </>
      )}

      {/* L4 造句（本地先校验「含这个词 + 至少 3 个词」，AI 判句是后续接入点） */}
      {learnKind === 'make-sentence' && (
        <>
          {typedAnswer(
            `用「${learnItem.word}」造一个简单句`,
            hintFor(learnItem, learnKind),
            `e.g. I ${learnItem.word} ...`,
          )}
        </>
      )}

      {/* 开放题判不中：先亮标准答案让玩家自评，不直接扣分（D58）。
          中文释义、造句都没有唯一写法，字符串比对必然冤枉人。 */}
      {learnPending && (
        <div className="learn-result is-bad">
          <b>对一下答案</b>
          <span>
            {learnItem.word}「{learnItem.zh}」
          </span>
          <span>你写的是「{learnInput.trim() || '（空）'}」——意思对就算过。</span>
          {learnGradeNote && <span>{learnGradeNote}</span>}
          <div className="learn-acts">
            <button
              className="garden-btn is-ripe"
              type="button"
              onClick={() => {
                setLearnPending(false);
                answerLearn(true);
              }}
            >
              意思对，算我答对
            </button>
            <button
              className="garden-btn"
              type="button"
              onClick={() => {
                setLearnPending(false);
                answerLearn(false);
              }}
            >
              没答上
            </button>
          </div>
        </div>
      )}

      {/* 答完：只有在**没有到期词**时才会走到这里（有到期词时已快速切下一题）。
          所以这里只给「完成」，不给「下一个」。 */}
      {learnDone && (
        <div className={`learn-result${learnRight ? ' is-ok' : ' is-bad'}`}>
          <b>{learnRight ? '答对了' : '记错了'}</b>
          <span>
            {learnItem.word}「{learnItem.zh}」
          </span>
          <div className="learn-acts">
            {libOn ? (
              <button className="garden-btn is-ripe" type="button" onClick={nextLibraryQuestion}>
                {libTotal > 0 && libMastered >= libTotal ? '结束这一轮' : '下一题'}
              </button>
            ) : revQuizOn ? (
              <button className="garden-btn is-ripe" type="button" onClick={nextReviewQuizStep}>
                {revPos + 1 < revPool.length ? '下一题' : '结束这一轮'}
              </button>
            ) : learnDueLeft > 0 ? (
              <button className="garden-btn is-ripe" type="button" onClick={continueDueReview}>
                继续复习 · 还有 {learnDueLeft} 个到期的词
              </button>
            ) : (
              <button className="garden-btn is-ripe" type="button" onClick={closeLearn}>
                完成
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  ) : null;

  /** 图书馆设置页（D57）：选范围 → 选按数量/按时间 → 开始。
      复习不单列，和学习混在一起；这里只提供一次学习的计划。 */
  const libPanel =
    panel === 'library' ? (
      <div className="lib-panel" role="dialog" aria-label="图书馆">
        <div className="lib-head">
          <b>图书馆 · 学习</b>
          <button className="garden-x" type="button" onClick={() => setPanel('none')} aria-label="合上">
            ×
          </button>
        </div>
        {libSummary && <p className="lib-summary">{libSummary}</p>}
        <p className="lib-hint">单词和词组都在这里学：词组按每 5 个混 1 个，不单独列；学新词和复习混在一起，统称「学习」。</p>
        <div className="lib-row">
          <span className="lib-label">范围</span>
          <div className="lib-chips">
            {LIB_SCOPES.map((one) => (
              <button
                key={one.key}
                type="button"
                className={`lib-chip${libPlan.scope === one.key ? ' is-on' : ''}`}
                onClick={() => setLibPlan((prev) => ({ ...prev, scope: one.key }))}
              >
                {one.label}
              </button>
            ))}
          </div>
        </div>
        <div className="lib-row">
          <span className="lib-label">方式</span>
          <div className="lib-chips">
            <button
              type="button"
              className={`lib-chip${libPlan.mode === 'count' ? ' is-on' : ''}`}
              onClick={() => setLibPlan((prev) => ({ ...prev, mode: 'count' }))}
            >
              按数量
            </button>
            <button
              type="button"
              className={`lib-chip${libPlan.mode === 'time' ? ' is-on' : ''}`}
              onClick={() => setLibPlan((prev) => ({ ...prev, mode: 'time' }))}
            >
              按时间
            </button>
          </div>
        </div>
        {libPlan.mode === 'count' ? (
          <div className="lib-row">
            <span className="lib-label">学几个</span>
            <div className="lib-chips">
              {LIB_COUNTS.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`lib-chip${libPlan.count === n ? ' is-on' : ''}`}
                  onClick={() => setLibPlan((prev) => ({ ...prev, count: n }))}
                >
                  {n} 个
                </button>
              ))}
              <label className="lib-custom">
                <input
                  className="lib-num"
                  type="number"
                  min={LIB_COUNT_MIN}
                  max={LIB_COUNT_MAX}
                  value={libPlan.count}
                  onChange={(e) => {
                    const raw = Number(e.target.value);
                    const next = Number.isFinite(raw)
                      ? Math.max(LIB_COUNT_MIN, Math.min(LIB_COUNT_MAX, Math.round(raw)))
                      : LIB_COUNT_MIN;
                    setLibPlan((prev) => ({ ...prev, count: next }));
                  }}
                  aria-label="自定义学习个数"
                />
                <span>个（可自己填）</span>
              </label>
            </div>
          </div>
        ) : (
          <div className="lib-row">
            <span className="lib-label">学多久</span>
            <div className="lib-chips">
              {LIB_MINUTES.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`lib-chip${libPlan.minutes === n ? ' is-on' : ''}`}
                  onClick={() => setLibPlan((prev) => ({ ...prev, minutes: n }))}
                >
                  {n} 分钟
                </button>
              ))}
              <label className="lib-custom">
                <input
                  className="lib-num"
                  type="number"
                  min={LIB_MINUTES_MIN}
                  max={LIB_MINUTES_MAX}
                  value={libPlan.minutes}
                  onChange={(e) => {
                    const raw = Number(e.target.value);
                    const next = Number.isFinite(raw)
                      ? Math.max(LIB_MINUTES_MIN, Math.min(LIB_MINUTES_MAX, Math.round(raw)))
                      : LIB_MINUTES_MIN;
                    setLibPlan((prev) => ({ ...prev, minutes: next }));
                  }}
                  aria-label="自定义时长（分钟）"
                />
                <span>分钟（可自己填）</span>
              </label>
            </div>
          </div>
        )}
        <p className="lib-hint">
          {libPlan.mode === 'count'
            ? `这 ${libPlan.count} 个词都练到「熟练」才算结束（每个答对 ${LIB_MASTER_NEED} 次）；没熟练的会反复出现，不设时间。`
            : `学满 ${libPlan.minutes} 分钟就结束，能学多少学多少，题型混着出。`}
        </p>
        <div className="lib-acts">
          <button className="garden-btn is-ripe" type="button" onClick={startLibrary}>
            开始学习
          </button>
        </div>
      </div>
    ) : null;

  /* ── 键盘：Esc = 点 ×，Enter = 主按钮（2026-11-28 用户报） ──
     用户口径：一部分面板的 × 不等于 Esc；一部分「下一个 / 完成」不能按 Enter。
     这里统一补一层，不要求鼠标先点中按钮：
     · Esc：按弹层从上到下关一层，关法与点 × 完全一致（到期旧账没还完时只提示）。
     · Enter：焦点不在输入框 / 文本域时，触发当前学习面板的主按钮
       （下一个 / 下一题 / 继续复习 / 完成 / 记住了）。输入框里的 Enter 仍由输入框自己提交。 */
  useEffect(() => {
    function closeTopLayer() {
      if (learnItem) {
        stopVoice();
        if (libOn) finishLibrary();
        else if (revQuizOn) closeReviewQuiz();
        else if (learnDueLeft > 0) flash(`还有 ${learnDueLeft} 个到期的词 —— 先还完再走`);
        else closeLearn();
        return true;
      }
      if (panel === 'fishing') {
        closeFish();
        return true;
      }
      if (panel !== 'none') {
        setPanel('none');
        return true;
      }
      if (shopOpen) {
        setShopOpen(false);
        return true;
      }
      if (bagOpen) {
        setBagOpen(false);
        return true;
      }
      if (pickSlot !== null) {
        setPickSlot(null);
        return true;
      }
      if (gardenSlot !== null) {
        setGardenSlot(null);
        return true;
      }
      if (gardenOpen) {
        setGardenOpen(false);
        return true;
      }
      return false;
    }

    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const typing =
        tag === 'input' || tag === 'textarea' || Boolean(target?.isContentEditable);

      if (event.key === 'Escape') {
        if (closeTopLayer()) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (event.key !== 'Enter') return;
      if (typing) return;
      if (!learnItem) return;

      /* 结果页 / 自评页：Enter 就是主按钮，不要求焦点落在按钮上。
         这里统一 preventDefault，避免焦点在按钮上时浏览器再点一次。 */
      if (learnDone) {
        event.preventDefault();
        if (libOn) nextLibraryQuestion();
        else if (revQuizOn) nextReviewQuizStep();
        else if (learnDueLeft > 0) continueDueReview();
        else closeLearn();
        return;
      }
      if (learnPending) {
        event.preventDefault();
        setLearnPending(false);
        answerLearn(true);
        return;
      }
      /* 认词义页：主按钮是「记住了」/ 图书馆的「下一个」。
         焦点已在按钮上时交给浏览器点，避免执行两次。 */
      if (learnKind !== 'meaning' || tag === 'button') return;
      event.preventDefault();
      if (libOn && learnItem.step === 0) nextLibMeaning();
      else answerLearn(true);
    }

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    answerLearn,
    bagOpen,
    closeFish,
    closeLearn,
    closeReviewQuiz,
    continueDueReview,
    finishLibrary,
    flash,
    gardenOpen,
    gardenSlot,
    learnDone,
    learnDueLeft,
    learnItem,
    learnKind,
    learnPending,
    libOn,
    nextLibMeaning,
    nextLibraryQuestion,
    nextReviewQuizStep,
    panel,
    pickSlot,
    revQuizOn,
    setPanel,
    shopOpen,
  ]);

  return (
    <div className="overlay gate-modal open" role="presentation" style={{ display: 'grid' }}>
      <div className="win" style={{ ['--wx' as string]: `${off.x}px`, ['--wy' as string]: `${off.y}px` }}>
        <div
          className="win-bar"
          onPointerDown={barDown}
          onPointerMove={barMove}
          onPointerUp={barUp}
          onPointerCancel={barUp}
          onDoubleClick={() => setOff({ x: 0, y: 0 })}
        >
          <span className="win-dots" aria-hidden="true"><i /><i /><i /></span>
          <span className="win-title">回声庭院 <em>英语角 · 世界</em></span>
          <span className="win-tag">{inside ? '小屋 · 室内' : SCENE_CN[world]}</span>
          <span className="win-acts">
            <button className="win-x" type="button" onClick={onClose} title="关闭小窗" aria-label="关闭小窗">×</button>
          </span>
        </div>

        <div className="win-body">
          <TownCanvas
            scene={inside ? 'room' : world}
            from={entry}
            doorOpenOnMount={fromRoom}
            onEnterRoom={enterRoom}
            onLeaveRoom={leaveRoom}
            onRoomAction={roomAction}
            onFish={openFish}
            fishPhase={panel === 'none' && (fishPhase === 'waiting' || fishPhase === 'bite') ? fishPhase : 'idle'}
            onReel={reelIn}
            onOpenFarm={openFarm}
            onOpenShop={openShop}
            onOpenLibrary={openLibrary}
            onOpenStorage={openStorage}
          onOpenCarpenter={openCarpenter}
          onOpenPress={openPress}
          onOpenListen={openListen}
            onFarmAction={farmAction}
            farmStages={fieldSlots.map((card) => card?.stage ?? null)}
            farmWatered={fieldSlots.map((card) => (card ? !canWaterCardToday(card) : false))}
            onTravel={travel}
            onNotice={flash}
            frozen={panel !== 'none' || Boolean(learnItem) || bagOpen}
          />

          {bagOpen && (
            <div className="bag-panel" role="dialog" aria-label="背包">
              <div className="bag-head">
                <b>背包 · 收藏</b>
                <span className="bag-sub">
                  {items.items.length}/{bagCapacity(bag.level)} 格 · 墨点 {inkOf(items)}
                </span>
                <button
                  className="bag-x"
                  type="button"
                  onClick={() => setBagOpen(false)}
                  aria-label="关闭背包"
                >
                  ×
                </button>
              </div>
              <div className="bag-body">
                {items.items.length === 0 ? (
                  <p className="bag-empty">背包是空的。田垄开花后按 E 收获，道具会到这里。</p>
                ) : (
                  <>
                    <div className="bag-grid" role="list">
                      {[...items.items].reverse().map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          role="listitem"
                          className="bag-slot"
                          data-quality={item.quality}
                          data-active={bagHoverId === item.id ? 'true' : 'false'}
                          aria-label={`${item.word}${item.zh ? ` · ${item.zh}` : ''} ${qualityLabel(item.quality)}`}
                          onMouseEnter={() => setBagHoverId(item.id)}
                          onMouseLeave={() => setBagHoverId(null)}
                          onFocus={() => setBagHoverId(item.id)}
                          onBlur={() => setBagHoverId(null)}
                        >
                          <ItemIcon word={item.word} art={item.art} className="bag-slot-icon" quality={item.quality} />
                        </button>
                      ))}
                      {Array.from({
                        length: Math.min(12, Math.max(0, bagCapacity(bag.level) - items.items.length)),
                      }).map((_, i) => (
                        <span key={`empty-${i}`} className="bag-slot" data-empty="true" aria-hidden="true" />
                      ))}
                    </div>
                    <div className="bag-detail" aria-live="polite">
                      {(() => {
                        const hit = items.items.find((it) => it.id === bagHoverId);
                        if (!hit) return <p className="bag-detail-hint">把鼠标移到格子上看详情</p>;
                        const busy = traitBusy.includes(hit.id);
                        return (
                          <>
                            <span className="bag-detail-icon">
                              <ItemIcon word={hit.word} art={hit.art} className="bag-slot-icon" quality={hit.quality} />
                            </span>
                            <div className="bag-detail-main">
                              <div className="bag-detail-head">
                                <b>{hit.word}</b>
                                {hit.zh ? <span className="bag-detail-zh">{hit.zh}</span> : null}
                                <i className="bag-item-quality" data-quality={hit.quality}>
                                  {qualityLabel(hit.quality)}
                                </i>
                                <time>{new Date(hit.at).toLocaleDateString('zh-CN')}</time>
                              </div>
                              <p className="bag-detail-blurb">{qualityBlurb(hit.quality)}</p>
                              {!hit.art ? (
                                <p className="bag-item-traits">
                                  {artFail[hit.id] ? (
                                    <>
                                      图没画出来（{artFail[hit.id]}）{' '}
                                      <button
                                        className="bag-retrait"
                                        type="button"
                                        onClick={() => void redrawArt(hit)}
                                      >
                                        重画
                                      </button>
                                    </>
                                  ) : (
                                    '正在按「' + hit.word + '」画图…'
                                  )}
                                </p>
                              ) : null}
                              {hit.traits.length > 0 ? (
                                <p className="bag-item-traits">
                                  {hit.traits.map((t) => (
                                    <span key={t} className="bag-trait">
                                      「{t}」
                                    </span>
                                  ))}
                                </p>
                              ) : (
                                <p className="bag-item-traits bag-trait-pending">
                                  {busy ? '正在题词…' : '还没有题词'}
                                </p>
                              )}
                            </div>
                            <button
                              className="bag-retrait"
                              type="button"
                              onClick={() => void retrait(hit)}
                              disabled={busy}
                            >
                              {busy ? '题词中…' : '重题'}
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </>
                )}
                <p className="bag-note">道具只作收藏，不能用；要卖就去找店主（走到商店按 E）。</p>
              </div>
            </div>
          )}

          {shopOpen && (
            <div className="shop-panel" role="dialog" aria-label="商店">
              <div className="shop-head">
                <b>商店 · 店主</b>
                <span className="shop-sub">
                  墨点 {inkOf(items)} · 背包 {items.items.length}/{bagCapacity(bag.level)}
                </span>
                <button
                  className="shop-x"
                  type="button"
                  onClick={() => setShopOpen(false)}
                  aria-label="关闭商店"
                >
                  ×
                </button>
              </div>

              <div className="shop-body">
                <section className="shop-section">
                  <div className="shop-row-head">
                    <b>卖东西</b>
                    <button
                      type="button"
                      className="shop-all"
                      onClick={sellEverything}
                      disabled={items.items.length === 0}
                    >
                      全卖
                    </button>
                  </div>
                  {items.items.length === 0 ? (
                    <p className="shop-empty">背包是空的。去田垄收几件道具再来。</p>
                  ) : (
                    <ul className="item-grid">
                      {items.items
                        .slice()
                        .reverse()
                        .map((item) => (
                          <li key={item.id} className="item-card" data-quality={item.quality}>
                            <span className="item-card-art">
                              <ItemIcon word={item.word} art={item.art} className="item-card-img" quality={item.quality} />
                            </span>
                            <b className="item-card-name">{item.word}</b>
                            <span className="item-card-quality">
                              {qualityLabel(item.quality)} · {item.rarity}
                            </span>
                            <span className="item-card-price">{sellPriceOf(item)} 墨点</span>
                            <button type="button" className="item-card-btn" onClick={() => sellOne(item.id)}>
                              卖
                            </button>
                          </li>
                        ))}
                    </ul>
                  )}
                </section>

                <section className="shop-section">
                  <div className="shop-row-head">
                    <b>背包</b>
                  </div>
                  <p className="shop-bag-now">
                    现在 <b>{bagCapacity(bag.level)}</b> 格，装着 {items.items.length} 件
                  </p>
                  {/* 背包格：升级后格数立刻变多，放不下就在格区里滚动 */}
                  <div className="bag-grid shop-bag-grid" aria-label="背包格子">
                    {items.items.map((item) => (
                      <span key={`shop-bag-${item.id}`} className="bag-slot" data-quality={item.quality}>
                        <ItemIcon word={item.word} art={item.art} className="bag-slot-icon" quality={item.quality} />
                      </span>
                    ))}
                    {Array.from({
                      length: Math.min(80, Math.max(0, bagCapacity(bag.level) - items.items.length)),
                    }).map((_, i) => (
                      <span key={`shop-bag-empty-${i}`} className="bag-slot" data-empty="true" aria-hidden="true" />
                    ))}
                  </div>
                  <button
                    type="button"
                    className="shop-bag-up"
                    onClick={upgradeBag}
                    disabled={bagUpgradeCost(bag.level) === null}
                  >
                    {bagUpgradeCost(bag.level) === null
                      ? '背包已经最大'
                      : `扩到 ${bagCapacity(bag.level + 1)} 格 · ${bagUpgradeCost(bag.level)} 墨点`}
                  </button>
                </section>

                {shopNote && <p className="shop-note">{shopNote}</p>}
              </div>
            </div>
          )}

          {panel === 'storage' && (
            <div className="shop-panel" role="dialog" aria-label="储物房">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 12px' }}>
                <b>储物房</b>
                <span style={{ opacity: 0.7, fontSize: 13 }}>
                  储物 {storage.items.length}/{storageCapacity(storage.level)} 格 · 背包{' '}
                  {items.items.length}/{bagCapacity(bag.level)}
                </span>
                <button
                  type="button"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => setPanel('none')}
                  aria-label="关闭储物房"
                >
                  ×
                </button>
              </div>
              <p className="shop-note">
                点一下道具就能在背包和储物房之间搬运。扩容去木工房（木匠跟前按 E），花墨点加格。
              </p>
              <div className="shop-body">
                <section className="shop-section">
                  <div className="shop-row-head">
                    <b>背包</b>
                  </div>
                  {items.items.length === 0 ? (
                    <p className="shop-empty">背包是空的。</p>
                  ) : (
                    <ul className="item-grid">
                      {items.items.map((item) => (
                        <li key={item.id} className="item-card" data-quality={item.quality}>
                          <span className="item-card-art">
                            <ItemIcon word={item.word} art={item.art} className="item-card-img" quality={item.quality} />
                          </span>
                          <b className="item-card-name">{item.word}</b>
                          <span className="item-card-quality">
                            {qualityLabel(item.quality)} · {item.rarity}
                          </span>
                          <span className="item-card-price">{sellPriceOf(item)} 墨点</span>
                          <button type="button" className="item-card-btn" onClick={() => putIntoStorage(item)}>
                            存入 →
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section className="shop-section">
                  <div className="shop-row-head">
                    <b>储物房</b>
                  </div>
                  {storage.items.length === 0 ? (
                    <p className="shop-empty">储物房还是空的。</p>
                  ) : (
                    <ul className="item-grid">
                      {storage.items.map((item) => (
                        <li key={item.id} className="item-card" data-quality={item.quality}>
                          <span className="item-card-art">
                            <ItemIcon word={item.word} art={item.art} className="item-card-img" quality={item.quality} />
                          </span>
                          <b className="item-card-name">{item.word}</b>
                          <span className="item-card-quality">
                            {qualityLabel(item.quality)} · {item.rarity}
                          </span>
                          <span className="item-card-price">{sellPriceOf(item)} 墨点</span>
                          <button type="button" className="item-card-btn" onClick={() => takeFromStorage(item)}>
                            ← 取回
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          )}

          {panel === 'carpenter' && (
            <div className="shop-panel" role="dialog" aria-label="木匠">
              <div
                className="shop-head"
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px 6px' }}
              >
                <b style={{ fontFamily: 'var(--serif)', fontSize: 14, letterSpacing: '.08em' }}>木匠</b>
                <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--ink-2)' }}>
                  墨点 {inkOf(items)}
                </span>
                <button
                  className="shop-x"
                  type="button"
                  onClick={() => setPanel('none')}
                  aria-label="关闭木匠"
                >
                  ×
                </button>
              </div>
              <div className="shop-body">
                <section className="shop-section">
                  <div className="shop-row-head">
                    <b>开地</b>
                    <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>
                      现在 {fieldEdge}×{fieldEdge}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="shop-bag-up"
                    onClick={expandPlot}
                    disabled={fieldUpgradeCost(fieldEdge) === null}
                  >
                    {fieldUpgradeCost(fieldEdge) === null
                      ? '这块地已经扩到头了'
                      : `扩到 ${fieldEdge + 1}×${fieldEdge + 1} · ${fieldUpgradeCost(fieldEdge)} 墨点`}
                  </button>
                </section>
                <section className="shop-section">
                  <div className="shop-row-head">
                    <b>储物房</b>
                    <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>
                      现在 {storageCapacity(storage.level)} 格 · 存着 {storage.items.length} 件
                    </span>
                  </div>
                  <button
                    type="button"
                    className="shop-bag-up"
                    onClick={upgradeStorage}
                    disabled={storageUpgradeCost(storage.level) === null}
                  >
                    {storageUpgradeCost(storage.level) === null
                      ? '储物房已经扩到头了'
                      : `扩到 ${storageCapacity(storage.level + 1)} 格 · ${storageUpgradeCost(storage.level)} 墨点`}
                  </button>
                </section>
                {gardenNote && <p className="shop-note">{gardenNote}</p>}
                <p className="shop-note">
                  开地按方阵扩（3×3 → 4×4 → 5×5）；储物房每级 +12 格，最高 72 格。都得花墨点。
                </p>
              </div>
            </div>
          )}

          {panel === 'press' && (
            <div className="press-panel" role="dialog" aria-label="时报员">
              <div className="press-head">
                <b>时报员</b>
                <span className="press-sub">阅读题 · 英文新闻 · 翻译，都由 AI 现做</span>
                <button
                  className="garden-x"
                  type="button"
                  onClick={() => setPanel('none')}
                  aria-label="合上时报员"
                >
                  ×
                </button>
              </div>
              <div className="press-bar">
                <div className="press-tabs" role="tablist">
                  {(
                    [
                      ['reading', '阅读题'],
                      ['news', '国际新闻'],
                      ['trans', '翻译'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className="press-tab"
                      role="tab"
                      aria-selected={pressTab === id}
                      data-on={pressTab === id ? 'true' : 'false'}
                      onClick={() => {
                        setPressTab(id);
                        setPressNote('');
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="press-levels">
                  {PRESS_LEVELS.map((lv) => (
                    <button
                      key={lv.id}
                      type="button"
                      className="press-level"
                      data-on={pressLevel === lv.id ? 'true' : 'false'}
                      onClick={() => setPressLevel(lv.id)}
                    >
                      {lv.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="press-body">
                {pressTab === 'reading' && (
                  <>
                    <div className="press-actions">
                      <button
                        className="shop-bag-up"
                        type="button"
                        onClick={pressNextReading}
                        disabled={pressBusy}
                      >
                        来一篇阅读
                      </button>
                      {pressReading && <span className="press-tip">{levelLabel(pressLevel)}难度</span>}
                    </div>
                    {pressReading ? (
                      <>
                        <h4 className="press-title">{pressReading.title}</h4>
                        <p className="press-passage">{pressReading.passage}</p>
                        {pressReading.questions.map((q, qi) => (
                          <div key={qi} className="press-q">
                            <p className="press-stem">
                              {qi + 1}. {q.stem}
                            </p>
                            <div className="press-options">
                              {q.options.map((op, oi) => {
                                const picked = pressPicked[qi] === oi;
                                const row = pressGrade?.rows[qi];
                                return (
                                  <button
                                    key={oi}
                                    type="button"
                                    className="press-option"
                                    data-pick={picked ? 'true' : 'false'}
                                    data-answer={row && row.answer === oi ? 'true' : 'false'}
                                    data-wrong={row && row.picked === oi && !row.right ? 'true' : 'false'}
                                    onClick={() => pressPick(qi, oi)}
                                    disabled={!!pressGrade}
                                  >
                                    {String.fromCharCode(65 + oi)}. {op}
                                  </button>
                                );
                              })}
                            </div>
                            {pressGrade && (
                              <p className="press-why">
                                {pressGrade.rows[qi].right ? '✔ 对了' : `✘ 正确答案 ${String.fromCharCode(65 + q.answer)}`}
                                ：{q.why}
                              </p>
                            )}
                          </div>
                        ))}
                        {pressGrade ? (
                          <p className="press-score">
                            得分 {pressGrade.score} / {pressGrade.total}
                          </p>
                        ) : (
                          <button
                            className="shop-bag-up"
                            type="button"
                            onClick={pressSubmit}
                            disabled={pressReading.questions.some((_, i) => pressPicked[i] == null)}
                          >
                            交卷
                          </button>
                        )}
                      </>
                    ) : (
                      <p className="shop-note">
                        点「来一篇阅读」，AI 会按 {levelLabel(pressLevel)} 难度现出一篇短文和 4 道四选一。
                      </p>
                    )}
                  </>
                )}

                {pressTab === 'news' && (
                  <>
                    <div className="press-actions">
                      <button
                        className="shop-bag-up"
                        type="button"
                        onClick={pressNextNews}
                        disabled={pressBusy}
                      >
                        {pressNews ? '下一篇' : '来一篇新闻'}
                      </button>
                      <span className="press-tip">一次只给一篇 · 点单词看意思</span>
                    </div>
                    {pressNews ? (
                      <>
                        <h4 className="press-title">{pressNews.title}</h4>
                        {pressNews.titleZh && <p className="press-title-zh">{pressNews.titleZh}</p>}
                        <p className="press-news-body">
                          {splitWords(pressNews.body).map((seg, i) =>
                            seg.isWord ? (
                              <button
                                key={i}
                                type="button"
                                className="press-word"
                                onClick={() => pressWordTap(seg.text)}
                              >
                                {seg.text}
                              </button>
                            ) : (
                              <span key={i}>{seg.text}</span>
                            ),
                          )}
                        </p>
                        {pressWord && (
                          <p className="press-word-pop">
                            <b>{pressWord.word}</b> · {pressWord.zh}
                          </p>
                        )}
                        {pressNews.glossary.length > 0 && (
                          <div className="press-glossary">
                            {pressNews.glossary.map((g, i) => (
                              <button
                                key={i}
                                type="button"
                                className="press-gloss"
                                onClick={() => setPressWord({ word: g.word, zh: g.zh })}
                              >
                                {g.word} · {g.zh}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="shop-note">
                        点「来一篇新闻」，AI 调一篇英文国际新闻；正文里的词点一下看中文，看完点「下一篇」。
                      </p>
                    )}
                  </>
                )}

                {pressTab === 'trans' && (
                  <>
                    <div className="press-actions">
                      <button
                        className="shop-bag-up"
                        type="button"
                        onClick={pressNextTrans}
                        disabled={pressBusy}
                      >
                        来一段翻译
                      </button>
                      {pressTrans && (
                        <button
                          type="button"
                          className="press-ghost"
                          onClick={() => setPressShowEn((v) => !v)}
                        >
                          {pressShowEn ? '收起参考译文' : '对照参考译文'}
                        </button>
                      )}
                    </div>
                    {pressTrans ? (
                      <>
                        <p className="press-zh">{pressTrans.zh}</p>
                        <textarea
                          className="press-input"
                          value={pressText}
                          onChange={(e) => setPressText(e.target.value)}
                          placeholder="在这里写你的英文译文…"
                          rows={5}
                        />
                        <div className="press-actions">
                          <button
                            type="button"
                            className="press-ghost"
                            onClick={pressReviewTrans}
                            disabled={pressBusy || !pressText.trim()}
                          >
                            让 AI 改一下
                          </button>
                        </div>
                        {pressReview && (
                          <p className="press-en">
                            AI 批改：{pressReview.score} / 15
                            <br />
                            {pressReview.comment}
                          </p>
                        )}
                        {pressShowEn && <p className="press-en">{pressTrans.en}</p>}
                      </>
                    ) : (
                      <p className="shop-note">
                        点「来一段翻译」，AI 出 {levelLabel(pressLevel)} 风格的中文段落；写完再对照参考译文。
                      </p>
                    )}
                  </>
                )}

                {pressNote && <p className="shop-note">{pressNote}</p>}
              </div>
            </div>
          )}

          {panel === 'listen' && (
            <div className="press-panel" role="dialog" aria-label="听说先生">
              <div className="press-head">
                <b>听说先生</b>
                <span className="press-sub">听力按考试规则 · 口语照课程跟读</span>
                <button
                  className="garden-x"
                  type="button"
                  onClick={() => {
                    stopSpeak();
                    setPanel('none');
                  }}
                  aria-label="合上听说先生"
                >
                  ×
                </button>
              </div>
              <div className="press-bar">
                <div className="press-tabs" role="tablist">
                  {(
                    [
                      ['listening', '听力'],
                      ['speaking', '口语跟读'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className="press-tab"
                      data-on={listenTab === id ? 'true' : 'false'}
                      onClick={() => {
                        stopSpeak();
                        setListenTab(id);
                        setListenNote('');
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="press-levels">
                  {LISTEN_LEVELS.map((lv) => (
                    <button
                      key={lv.id}
                      type="button"
                      className="press-level"
                      data-on={listenLevel === lv.id ? 'true' : 'false'}
                      onClick={() => setListenLevel(lv.id)}
                    >
                      {lv.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="press-body">
                {listenTab === 'listening' && (
                  <>
                    <div className="press-actions">
                      <button
                        className="shop-bag-up"
                        type="button"
                        onClick={listenNext}
                        disabled={listenBusy}
                      >
                        来一段{listenLevelLabel(listenLevel)}听力
                      </button>
                      {listenSet && (
                        <button
                          className="shop-bag-up"
                          type="button"
                          onClick={toggleFullListen}
                        >
                          {speaking && speakingLine === -1 ? '⏸ 暂停' : '▶ 播放全文'}
                        </button>
                      )}
                    </div>
                    <div className="press-actions">
                      <span className="press-tip">倍速</span>
                      {LISTEN_RATES.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          className="press-level"
                          data-on={listenRate === r.id ? 'true' : 'false'}
                          disabled={speaking}
                          onClick={() => {
                            setListenRate(r.id);
                            setPlaybackRate(r.id);
                          }}
                        >
                          {r.label}
                        </button>
                      ))}
                      <span className="press-tip">
                        {speaking ? '播放中不能调倍速，想换先暂停' : '选好倍速再开始播放'}
                      </span>
                      <button
                        type="button"
                        className="press-ghost"
                        onClick={() => setListenScript((v) => !v)}
                        disabled={!listenGraded}
                      >
                        {!listenGraded ? '交卷后可看原文' : listenScript ? '隐藏原文' : '显示原文'}
                      </button>
                    </div>
                    {listenSet ? (
                      <>
                        <h4 className="press-title">{listenSet.title}</h4>
                        {!listenGraded && (
                          <p className="press-tip">
                            先完整听一遍并作答；交卷后解锁逐句精听与原文。
                          </p>
                        )}
                        {listenGraded && (
                        <ul className="listen-lines">
                          {listenSet.lines.map((line, i) => (
                            <li key={i} className="listen-line">
                              <button
                                type="button"
                                className="press-ghost"
                                onClick={() => toggleLine(i, line.en)}
                                aria-label="播放或暂停这句"
                              >
                                {speaking && speakingLine === i ? '⏸' : '▶'}
                              </button>
                              <span className="listen-en">
                                {listenScript ? line.en : `第 ${i + 1} 句（点 ▶ 重听）`}
                              </span>
                              {listenScript && <span className="listen-zh">{line.zh}</span>}
                            </li>
                          ))}
                        </ul>
                        )}
                        {listenSet.questions.map((q, qi) => (
                          <div key={qi} className="press-q">
                            <p className="press-stem">
                              {qi + 1}. {q.stem}
                            </p>
                            <div className="press-options">
                              {q.options.map((op, oi) => {
                                const picked = listenPicked[qi] === oi;
                                const isAnswer = listenGraded && q.answer === oi;
                                const isWrong = listenGraded && picked && q.answer !== oi;
                                return (
                                  <button
                                    key={oi}
                                    type="button"
                                    className="press-option"
                                    data-pick={picked ? 'true' : 'false'}
                                    data-answer={isAnswer ? 'true' : 'false'}
                                    data-wrong={isWrong ? 'true' : 'false'}
                                    onClick={() => listenPick(qi, oi)}
                                    disabled={listenGraded}
                                  >
                                    {String.fromCharCode(65 + oi)}. {op}
                                  </button>
                                );
                              })}
                            </div>
                            {listenGraded && <p className="press-why">{q.why}</p>}
                          </div>
                        ))}
                        {listenGraded ? (
                          <p className="press-score">
                            答对{' '}
                            {listenSet.questions.filter((q, i) => listenPicked[i] === q.answer).length} /{' '}
                            {listenSet.questions.length}
                          </p>
                        ) : (
                          <button
                            className="shop-bag-up"
                            type="button"
                            onClick={listenSubmit}
                            disabled={listenSet.questions.some((_, i) => listenPicked[i] == null)}
                          >
                            交卷
                          </button>
                        )}
                      </>
                    ) : (
                      <p className="shop-note">
                        按 {listenLevelLabel(listenLevel)} 听力考试的题型出材料：短新闻、长对话或讲座，
                        每题四选一，先听再看题。
                      </p>
                    )}
                  </>
                )}

                {listenTab === 'speaking' && (
                  <>
                    <div className="press-tabs" role="tablist">
                      {(
                        [
                          ['shadow', '跟读'],
                          ['scene', '情景对话'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          className="press-tab"
                          data-on={speakMode === id ? 'true' : 'false'}
                          onClick={() => {
                            stopSpeak();
                            setSpeakMode(id);
                            setListenNote('');
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {speakMode === 'shadow' ? (
                      <>
                        <div className="press-actions">
                          <button
                            className="shop-bag-up"
                            type="button"
                            onClick={speakNext}
                            disabled={listenBusy}
                          >
                            {speakTask ? '换一句' : '来一句跟读'}
                          </button>
                          {speakTask && (
                            <>
                              <button type="button" className="press-ghost" onClick={speakPlay}>
                                听示范
                              </button>
                              {speakListening ? (
                                <button
                                  type="button"
                                  className="garden-btn is-ripe"
                                  onClick={speakFinish}
                                >
                                  完成录音
                                </button>
                              ) : (
                                <button type="button" className="press-ghost" onClick={speakStart}>
                                  开始跟读
                                </button>
                              )}
                              <button
                                type="button"
                                className="press-ghost"
                                onClick={speakReviewNow}
                                disabled={listenBusy || !speakHeard}
                              >
                                AI 点评
                              </button>
                            </>
                          )}
                        </div>
                        {speakTask ? (
                          <>
                            {speakListening && (
                              <div className="speak-rec" role="status" aria-live="polite">
                                <span className="speak-rec-dot" aria-hidden="true" />
                                <b>正在录音</b>
                                <span className="speak-rec-time">
                                  {String(Math.floor(speakSecs / 60)).padStart(2, '0')}:
                                  {String(speakSecs % 60).padStart(2, '0')}
                                </span>
                                <span className="speak-rec-bars" aria-hidden="true">
                                  <i />
                                  <i />
                                  <i />
                                  <i />
                                </span>
                                <em>读完了就点「完成录音」，不用等它自己停</em>
                              </div>
                            )}
                            <p className="press-zh">{speakTask.en}</p>
                            <p className="press-title-zh">{speakTask.zh}</p>
                            {speakTask.tips.length > 0 && (
                              <p className="press-tip">发音要点：{speakTask.tips.join('；')}</p>
                            )}
                            {speakHeard && <p className="press-en">听到：{speakHeard}</p>}
                            {speakScore && (
                              <p className="press-score">
                                命中 {speakScore.percent}%（{speakScore.hit}/{speakScore.total}）
                                {speakScore.missed.length > 0
                                  ? ` · 漏了：${speakScore.missed.slice(0, 6).join(', ')}`
                                  : ''}
                              </p>
                            )}
                            {speakReview && (
                              <p className="press-en">
                                AI 点评：{speakReview.score} / 10
                                <br />
                                {speakReview.comment}
                                <br />
                                更自然：{speakReview.better}
                              </p>
                            )}
                          </>
                        ) : (
                          <p className="shop-note">
                            点「来一句跟读」，先听示范，再开始跟读；系统按你读出的词命中率算分，
                            之后点「AI 点评」看发音和表达的问题。
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="press-actions">
                          <button
                            className="shop-bag-up"
                            type="button"
                            onClick={startScene}
                            disabled={listenBusy}
                          >
                            {scenario ? '换个情景' : '开始情景对话'}
                          </button>
                          {scenario && (
                            <button
                              type="button"
                              className="press-ghost"
                              onClick={sceneSpeak}
                              disabled={sceneBusy || speakListening}
                            >
                              {sceneBusy ? 'AI 在想…' : '我来说'}
                            </button>
                          )}
                        </div>
                        {scenario ? (
                          <>
                            <p className="press-title-zh">
                              场景：{scenario.sceneZh}（{scenario.scene}）· 你演 {scenario.myRole}，
                              对方演 {scenario.aiRole}
                            </p>
                            <div className="listen-scene">
                              {turns.map((t, i) => (
                                <div key={i} className="listen-turn" data-role={t.role}>
                                  <p className="listen-en">
                                    {t.role === 'ai' ? `${scenario.aiRole}: ` : `${scenario.myRole}: `}
                                    {t.en}
                                  </p>
                                  {t.zh && <p className="listen-zh">{t.zh}</p>}
                                  {t.correction && <p className="press-tip">更地道：{t.correction}</p>}
                                  {t.feedback && <p className="press-tip">{t.feedback}</p>}
                                </div>
                              ))}
                            </div>
                          </>
                        ) : (
                          <p className="shop-note">
                            点「开始情景对话」，AI 出场景并先说第一句；你按「我来说」用英文回应，
                            AI 会接着演下去，并顺手点评你的表达。
                          </p>
                        )}
                      </>
                    )}
                  </>
                )}

                {listenNote && <p className="shop-note">{listenNote}</p>}
              </div>
            </div>
          )}

          {gardenOpen && (
            <div className="garden-panel" role="dialog" aria-label="田垄">
              <div className="garden-head">
                <b>田垄</b>
                <span className="garden-sub">
                  {inField.length} 株在地里 · 已收获 {items.items.length} 件 · 墨点{' '}
                  {inkOf(items)}
                </span>
                {/* 木工房开地：花墨点把田扩一格（3×3 → 4×4 → 5×5）。满级置灰。 */}
                <button
                  className="garden-expand"
                  type="button"
                  onClick={expandPlot}
                  disabled={fieldUpgradeCost(fieldEdge) === null}
                  title={
                    fieldUpgradeCost(fieldEdge) === null
                      ? '这块地已经扩到头了'
                      : `花 ${fieldUpgradeCost(fieldEdge)} 墨点，提高同时可种的数量`
                  }
                >
                  {fieldUpgradeCost(fieldEdge) === null
                    ? `已达种植上限`
                    : `再开一块 · ${fieldUpgradeCost(fieldEdge)} 墨点`}
                </button>
                {/* 木工房兼职给储物房扩容：花墨点加 8 格（D61） */}
                <button
                  className="garden-expand"
                  type="button"
                  onClick={upgradeStorage}
                  disabled={storageUpgradeCost(storage.level) === null}
                  title={
                    storageUpgradeCost(storage.level) === null
                      ? '储物房已经扩到头了'
                      : `花 ${storageUpgradeCost(storage.level)} 墨点，储物房扩到 ${storageCapacity(storage.level + 1)} 格`
                  }
                >
                  {storageUpgradeCost(storage.level) === null
                    ? '储物房已满级'
                    : `储物房扩到 ${storageCapacity(storage.level + 1)} 格 · ${storageUpgradeCost(storage.level)} 墨点`}
                </button>
                <button
                  className="garden-x"
                  type="button"
                  onClick={() => setGardenOpen(false)}
                  aria-label="关闭田垄"
                >
                  ×
                </button>
              </div>
              <div className="garden-body">
                <div
                  className="garden-grid"
                  data-edge={5}
                  role="group"
                  aria-label="田垄格子"
                  /* 格子数跟着边长走：4×4/5×5 靠 inline 覆盖 CSS 的 repeat(3,…) */
                  style={{ gridTemplateColumns: `repeat(5, minmax(0, 1fr))` }}
                >
                  {fieldSlots.map((card, index) => {
                    const isFocus = gardenSlot === index;
                    return (
                      <button
                        key={index}
                        type="button"
                        className={`garden-plot${card ? ' has-card' : ' is-empty'}${isFocus ? ' is-on' : ''}`}
                        data-stage={card ? card.stage : 'empty'}
                        onClick={() => {
                          setGardenNote('');
                          if (card) {
                            setPickSlot(null);
                            setGardenSlot(isFocus ? null : index);
                          } else {
                            setGardenSlot(null);
                            setPickSlot(pickSlot === index ? null : index);
                          }
                        }}
                        aria-label={
                          card
                            ? `第 ${index + 1} 格：${card.word}，${STAGE_CN[card.stage]}`
                            : `第 ${index + 1} 格：空地，点这里种下`
                        }
                      >
                        <span className="garden-plot-no">{index + 1}</span>
                        {card ? (
                          <>
                            <b>{card.word}</b>
                            <span className="garden-plot-stage">{STAGE_CN[card.stage]}</span>
                            <span className="garden-plot-steps">
                              {[0, 1, 2].map((i) => (
                                <i key={i} className={i < card.waterCount ? 'on' : ''} />
                              ))}
                            </span>
                          </>
                        ) : (
                          <span className="garden-plot-plus">＋</span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {focusCard && (
                  <div className="garden-detail">
                    <div className="garden-word">
                      <b>{focusCard.word}</b>
                      <em>{focusCard.zh}</em>
                    </div>
                    <span className="garden-state">{STAGE_CN[focusCard.stage]}</span>
                    {canHarvest(focusCard) ? (
                      <button
                        className="garden-btn is-ripe"
                        type="button"
                        onClick={() => applyGarden(harvestOne(focusCard.id))}
                      >
                        收获
                      </button>
                    ) : (
                      <button
                        className="garden-btn"
                        type="button"
                        disabled={!canWaterCardToday(focusCard, today)}
                        onClick={() => {
                          const watered = waterOne(focusCard.id);
                          applyGarden(watered);
                          const fresh = watered.cards.cards.find((one) => one.id === focusCard.id);
                          if (watered.ok && fresh) startLearn(fromCard(fresh), 'water');
                        }}
                      >
                        {canWaterCardToday(focusCard, today) ? '浇水' : '今天浇过了'}
                      </button>
                    )}
                  </div>
                )}

                {pickPanel}

                {gardenNote && <div className="garden-note">{gardenNote}</div>}
              </div>
            </div>
          )}

          {/* 地图上站在空格按 E：只弹这一格的选卡器，不弹 3×3 田垄总览 */}
          {pickSlot !== null && !gardenOpen && (
            <div
              className="garden-pick-float"
              role="dialog"
              aria-label={`第 ${pickSlot + 1} 格种什么`}
            >
              {pickPanel}
            </div>
          )}

          {learnPanel}

          {panel === 'fishing' && (
            <div className="fish-panel" role="dialog" aria-label="钓鱼">
              <div className="fish-head">
                <b>钓鱼</b>
                <span className="fish-sub">
                  {fishEntries.length > 0 ? `已认得 ${fishEntries.length} 个词` : '还没钓起过东西'}
                </span>
                <button className="garden-x" type="button" onClick={closeFish} aria-label="离开池塘">
                  ×
                </button>
              </div>

              {(fishPhase === 'first' || fishPhase === 'question' || fishPhase === 'result' || fishPhase === 'miss') && (
                <p className="fish-line">
                  {fishPhase === 'first' && '第一次见这个词 —— 先认一遍，记住了就进鱼篓。'}
                  {fishPhase === 'question' && '钓上来了 —— 答对这道题就进鱼篓。'}
                  {fishPhase === 'result' && '收进鱼篓。'}
                  {fishPhase === 'miss' && '水面又静了，再抛一竿。'}
                </p>
              )}

              {fishPhase === 'first' && fishFirst && (
                <div className="fish-quiz">
                  <div className="fish-catch">
                    <b>{fishFirst.en}</b>
                    {fishFirst.phonetic ? <em>{fishFirst.phonetic}</em> : null}
                    <span>{fishFirst.zh}</span>
                  </div>
                  <div className="fish-acts">
                    <button className="garden-btn is-ripe" type="button" onClick={answerFishFirst}>
                      记住了，收进鱼篓
                    </button>
                  </div>
                </div>
              )}

              {fishPhase === 'question' && fishQ && (
                <div className="fish-quiz">
                  <p className="fish-prompt">{fishQ.prompt}</p>
                  <div className="fish-choices">
                    {fishQ.choices.map((one) => (
                      <button
                        key={one}
                        className="garden-btn fish-choice"
                        type="button"
                        onClick={() => answerFish(one)}
                      >
                        {one}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {fishPhase === 'result' && fishGot && (
                <div className="fish-catch">
                  <b>{fishGot.en}</b>
                  {fishGot.phonetic ? <em>{fishGot.phonetic}</em> : null}
                  <span>
                    {fishGot.zh} · {FISH_RARITY_LABEL[fishGot.rarity]}
                  </span>
                </div>
              )}

              {fishNote && <p className="fish-note">{fishNote}</p>}

              {(fishPhase === 'result' || fishPhase === 'miss') && (
                <div className="fish-acts">
                  <button className="garden-btn is-ripe" type="button" onClick={closeFish}>
                    收竿回岸
                  </button>
                </div>
              )}
            </div>
          )}

          {libPanel}
          {panel === 'review' && (
            <div className="home-sheet is-session" role="dialog" aria-label="复习">
              <div className="home-sheet-head">
                <b>复 习</b>
                <span className="home-sheet-sub">
                  {transOn
                    ? transItem
                      ? `整句翻译 · ${transItem.source === 'ai' ? 'AI 出题' : '本地题库'}`
                      : '整句翻译 · 出题中'
                    : revPool.length > 0
                      ? `${revFree ? '自主练习' : '强制复习'} · 第 ${Math.min(revPos + 1, revPool.length)} / ${revPool.length} 张`
                      : '自主练习 · 自己挑范围'}
                </span>
                <button
                  className="garden-x"
                  type="button"
                  onClick={() => {
                    setPanel('none');
                    stopReview();
                  }}
                  aria-label="合上"
                >
                  ×
                </button>
              </div>
              {revNote && <div className="garden-note">{revNote}</div>}
              <div className="review-modes">
                <button
                  className={`review-chip${transOn ? '' : ' is-on'}`}
                  type="button"
                  onClick={() => setTransOn(false)}
                >
                  单词
                </button>
                <button
                  className={`review-chip${transOn ? ' is-on' : ''}`}
                  type="button"
                  onClick={openTranslation}
                >
                  整句翻译
                </button>
              </div>
              {transOn ? (
                transPanel
              ) : revId && cur ? (
                <>
                  <p className="review-pick-tip">
                    {revQuizResult || '这一轮用做题过一遍：一题接一题，答完自动下一张。'}
                  </p>
                  <div className="home-sheet-acts">
                    <button className="garden-btn is-ripe" type="button" onClick={startReviewQuiz}>
                      {revQuizOn ? '继续做题' : revQuizResult ? '再来一轮' : '开始做题'}
                    </button>
                    <button className="garden-btn" type="button" onClick={() => setFlipped((v) => !v)}>
                      {flipped ? '收起自评' : '自评模式'}
                    </button>
                    <button className="garden-btn" type="button" onClick={stopReview}>
                      换一批
                    </button>
                  </div>
                  {flipped && oneCard}
                  {flipped && (
                    <div className="review-grade">
                      <button className="garden-btn is-ripe" type="button" onClick={() => gradeReview('yes')}>
                        记住了
                      </button>
                      <button className="garden-btn" type="button" onClick={() => gradeReview('fuzzy')}>
                        有点模糊
                      </button>
                      <button className="garden-btn" type="button" onClick={() => gradeReview('no')}>
                        忘了
                      </button>
                    </div>
                  )}
                  <button className="review-quit" type="button" onClick={stopReview}>
                    结束练习
                  </button>
                </>
              ) : revPool.length > 0 ? (
                <>
                  <p className="review-done">
                    这一轮过完了 {revPool.length} 张 —— 记住 {revStats.yes} · 模糊 {revStats.fuzzy} · 忘了{' '}
                    {revStats.no}
                  </p>
                  <div className="home-sheet-acts">
                    <button className="garden-btn is-ripe" type="button" onClick={startPractice}>
                      再来一轮
                    </button>
                    <button className="garden-btn" type="button" onClick={() => setRevPool([])}>
                      换个范围
                    </button>
                  </div>
                </>
              ) : (
                <div className="review-setup">
                  <div className="review-row">
                    <span className="review-label">范围</span>
                    <div className="review-chips">
                      {REV_RANGES.map((item) => (
                        <button
                          key={item.key}
                          className={`review-chip${revRange === item.key ? ' is-on' : ''}`}
                          type="button"
                          onClick={() => setRevRange(item.key)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="review-row review-row-tags">
                    <span className="review-label">标签</span>
                    <div className="review-chips">
                      {tagOptions.every((group) => group.values.length === 0) && (
                        <span className="review-empty-hint">还没有卡，抽到卡后这里自动长出标签</span>
                      )}
                      {tagOptions.map((group) =>
                        group.values.map((item) => {
                          const tag = `${group.key}:${item.value}`;
                          const on = revTags.includes(tag);
                          return (
                            <button
                              key={tag}
                              className={`review-chip review-chip-tag${on ? ' is-on' : ''}`}
                              type="button"
                              onClick={() =>
                                setRevTags((prev) =>
                                  on ? prev.filter((one) => one !== tag) : [...prev, tag],
                                )
                              }
                            >
                              {group.key === 'pos' ? item.label : `${group.label}·${item.label}`}
                            </button>
                          );
                        }),
                      )}
                      {revTags.length > 0 && (
                        <button
                          className="review-chip review-chip-reset"
                          type="button"
                          onClick={() => setRevTags([])}
                        >
                          清空标签
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="review-row">
                    <span className="review-label">手选</span>
                    <div className="review-chips">
                      <button
                        className={`review-chip review-chip-tag${revPickOpen ? ' is-on' : ''}`}
                        type="button"
                        onClick={() => setRevPickOpen((open) => !open)}
                      >
                        {revPickOpen ? '收起手选' : '手选具体卡'}
                        {`（共 ${reviewable.length} 张）`}
                        {revPicked.length > 0 ? ` · 已选 ${revPicked.length} 张` : ''}
                      </button>
                    </div>
                  </div>
                  {revPickOpen && (
                    <div className="review-pick">
                      {cards.length === 0 ? (
                        <p className="review-pick-tip">还没有卡可以挑。</p>
                      ) : (
                        <>
                          <div className="review-pick-grid">
                            {reviewable.map((card) => {
                              const on = revPicked.includes(card.id);
                              return (
                                <button
                                  key={card.id}
                                  className={`review-pick-item${on ? ' is-on' : ''}`}
                                  type="button"
                                  onClick={() =>
                                    setRevPicked((prev) =>
                                      on ? prev.filter((one) => one !== card.id) : [...prev, card.id],
                                    )
                                  }
                                >
                                  <b>{card.word}</b>
                                  <i>{card.zh}</i>
                                </button>
                              );
                            })}
                          </div>
                          <p className="review-pick-tip">
                            {revPicked.length > 0
                              ? `只练勾中的这 ${revPicked.length} 张；再去点一次即取消。`
                              : '勾几张就只练这几张；一张都不勾 = 按上面的范围和标签筛。'}
                          </p>
                        </>
                      )}
                    </div>
                  )}
                  <div className="review-row">
                    <span className="review-label">张数</span>
                    <div className="review-chips">
                      {REV_SIZES.map((item) => (
                        <button
                          key={item.key}
                          className={`review-chip${revSize === item.key ? ' is-on' : ''}`}
                          type="button"
                          onClick={() => setRevSize(item.key)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="review-row">
                    <span className="review-label">顺序</span>
                    <div className="review-chips">
                      {REV_ORDERS.map((item) => (
                        <button
                          key={item.key}
                          className={`review-chip${revOrder === item.key ? ' is-on' : ''}`}
                          type="button"
                          onClick={() => setRevOrder(item.key)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="review-sync">
                    <input
                      type="checkbox"
                      checked={revResched}
                      onChange={(event) => setRevResched(event.target.checked)}
                    />
                    这次练习也更新下次复习时间（默认只练，不改强制排期）
                  </label>
                  {poolCount === 0 ? (
                    <p className="home-sheet-empty">
                      {cards.length === 0 && fishCards.length === 0
                        ? '书架还是空的 —— 抽到一张卡，或者去钓鱼钓起一个词再来。'
                        : '这套筛选一张都没筛到 —— 换个范围、去掉几个标签，或者把卡抽出来。'}
                    </p>
                  ) : (
                    <button className="garden-btn is-ripe" type="button" onClick={startPractice}>
                      开始练习 · {poolCount} 张
                    </button>
                  )}
                  {dueCount > 0 && (
                    <button className="review-due" type="button" onClick={startReview}>
                      今天还有 {dueCount} 张强制复习（排期到了），先过一遍
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {panel === 'album' && (
            <div className="home-sheet" role="dialog" aria-label="卡册">
              <div className="home-sheet-head">
                <b>卡 册</b>
                {cards.length > 0 && (
                  <span className="home-sheet-sub">
                    已收 {cards.length} 张 · 第 {page + 1} / {pageCount} 页
                  </span>
                )}
                <button className="garden-x" type="button" onClick={() => setPanel('none')} aria-label="合上">
                  ×
                </button>
              </div>
              {cards.length === 0 ? (
                <p className="home-sheet-empty">书架还是空的 —— 完成今天的任务抽一张卡再来。</p>
              ) : cur ? (
                oneCard
              ) : (
                <>
                  <div className="home-sheet-grid">
                    {cards.slice(page * perPage, page * perPage + perPage).map((card, i) => (
                      <figure
                        key={card.id}
                        className="home-sheet-card"
                        role="button"
                        tabIndex={0}
                        aria-label={`查看 ${card.zh}`}
                        onClick={() => {
                          setView(page * perPage + i);
                          setFlipped(false);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setView(page * perPage + i);
                            setFlipped(false);
                          }
                        }}
                      >
                        <LayeredCard
                          rarity={card.rarity}
                          zh={card.zh}
                          en={card.word}
                          pos={cardMetaLine(card)}
                          stage={card.stage}
                          artSrc={card.artSrc ?? ''}
                        />
                      </figure>
                    ))}
                  </div>
                  <div className="home-sheet-foot">
                    <button className="garden-btn" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
                      ‹ 上一页
                    </button>
                    <span>{page + 1} / {pageCount}</span>
                    <button
                      className="garden-btn"
                      type="button"
                      disabled={page >= pageCount - 1}
                      onClick={() => setPage(page + 1)}
                    >
                      下一页 ›
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <div className="home-hud">
            <div className="hud-line"><span>墨点</span><b>{inkOf(items)}</b></div>
            <div className="hud-line"><span>农田</span><b>{inField.length} / {fieldEdge * fieldEdge}</b></div>
            <button className="hud-bag" type="button" onClick={openBag} aria-label="打开背包">
              <span>背包 · B</span>
              <b>{items.items.length}/{bagCapacity(bag.level)}</b>
            </button>
          </div>
          {toast && !inside && <div className="home-toast">{toast}</div>}
        </div>

        <div className="win-foot">
          <span className="foot-dot" />
          {inside && <><span>走到门口按 E 出屋</span><i /></>}
          <span><b>E</b> 交互</span><i />
          <span>拖动标题栏可挪窗</span>
          <span className="foot-right">
            {inside ? '推门进来那一刻，灯还是亮的' : world === 'village' ? '村子里没有传送点 —— 沿西路走回家' : '庭院里没有传送点 —— 每一处都要自己走'}
          </span>
        </div>
      </div>
    </div>
  );
}
