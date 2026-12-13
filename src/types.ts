/** 稀有度：N / R / SR / SSR */
export type Rarity = 'N' | 'R' | 'SR' | 'SSR';

/**
 * 卡牌是种子，四态：seed → sprout → bud → bloom
 *
 * 推进规则（决策记录 D32）：
 * - `seed` 是抽到时的初始态，**不算一次浇水**；
 * - 浇水 3 次到 `bloom`（=「获得」，可收进卡册）；
 * - 每张卡**每天最多浇 1 次**（按现实日期，跨 0 点算新的一天），
 *   浇水、钓鱼、NPC、任务奖励**任何渠道都不能突破**；
 * - 浇完立即升阶（不等第二天）；
 * - `bloom` 之后进纯复习队列（1/3/7/21 天），不再改 `stage` / `waterCount`。
 */
export type Stage = 'seed' | 'sprout' | 'bud' | 'bloom';

/**
 * 一条今日任务。
 *
 * `day` 是「这条任务属于哪一天」，不是完成日 —— 跨零点时今天页只看 day === 今天，
 * 昨天没做完的会留在归档里，不会把今天的进度条撑住。
 */
export type Task = {
  id: string;
  title: string;
  done: boolean;
  /** YYYY-MM-DD，本地时区 */
  day: string;
  createdAt: number;
  doneAt?: number;
  goalId?: string;
  deleted?: boolean;
  /**
   * 截止日 YYYY-MM-DD。有 due 的就是「长期任务」——它不进今天的清单，
   * 只在便签的长期区里按剩余天数排。没有 due 的照旧算当天任务。
   */
  due?: string;
  /** 手账行下方那行小字（「约 20 分钟」「由愿望折成」「昨天没做完，接着做」） */
  meta?: string;
  /**
   * 长期任务：'daily' = 从 day 起每天都要做一遍（像「背 50 个词」这种习惯型）。
   * 它只有一条数据，但在日历上从 day 起每个未来日都会出现一份；
   * 每天做完的记号记在 doneDays，不能用 done（done 会把整条习惯一起标死）。
   */
  repeat?: 'daily';
  /** 长期任务按天记的完成日期（YYYY-MM-DD），只有 repeat 用得到 */
  doneDays?: string[];
  /**
   * 长期任务的最后一天（YYYY-MM-DD，含）。超过这天就不再出现在日历上——
   * 习惯要有期限，否则会一直挂在未来每一天。
   */
  until?: string;
  /**
   * 任务组：一次许愿折出来的几条任务合成一组，手账里只占一行（显示 groupName），
   * 点开才能逐条打勾，组内全部勾上后外层组行才算完成。
   * 同一个 groupId 的任务就是一组。
   */
  groupId?: string;
  /** 组名（由 AI 在拆愿望时起），同一组的每条都存一份，读的时候不用再查表 */
  groupName?: string;
  /** 是否由许愿/家园折进来（主页旧的 garden 字段，保留兼容） */
  garden?: boolean;
};

/**
 * 一个衍生词形（词形变化）。
 *
 * 词表按「词目 / lemma」统计：abandon / abandoned / abandonment 只算一个词，
 * 变形不会在词表里单独占一行——但考试考。所以每张卡单独列出来（D32 定案五）。
 */
export type CardForm = {
  /** 变形后的词，如 abandoned */
  word: string;
  /** 词性，如 adj. */
  pos: string;
  /** 中文，如 被遗弃的 */
  zh: string;
  /** 考试常考的搭配或易错点，可空，如 "abandon oneself to 沉溺于" */
  note?: string;
};

/** 一张知识卡（字段与 docs/接口契约.md 一致） */
export type WordCard = {
  id: string;
  word: string;
  phonetic: string;
  pos: string;
  enDef: string;
  example: string;
  exampleZh: string;
  zh: string;
  rarity: Rarity;
  stage: Stage;
  waterCount: number;
  /**
   * 学习次数（浇水 + 钓鱼 + NPC 累计），与 `waterCount` 是两套计数（D32）。
   *
   * - `learnCount < 3` → 下次浇水是「学习」（展示释义/例句/中文）
   * - `learnCount >= 3` → 下次浇水是「复习」（出题）
   * - 钓鱼/ NPC **只加这个，不加 `waterCount`**：学得快不代表长得快，
   *   田里这张卡照样要浇满 3 次水才 `bloom`。
   */
  learnCount?: number;
  lastWateredAt: number | null;
  nextReviewAt: number | null;
  /** 收获时间：bloom 之后再按一次收获，产出道具、田垄位置腾出（D34） */
  harvestedAt?: number | null;
  /**
   * 复习时自评「忘了 / 有点模糊」的累计次数（自主学习用，2026-11-25 加）。
   *
   * 之前没记：`applyWrong` 只把下次复习时间拨到 10 分钟后，错几次不落盘，
   * 于是「复习答错的卡」筛不出来。加上它之后，答错才有数据（历史补不回来）。
   */
  wrongCount?: number;
  /** 最近一次答错的时间（用于「最近 7 天答错」这类筛选） */
  lastWrongAt?: number | null;
  /**
   * 种进田垄的时间。`undefined / null` = 这张卡还在卡册里躺着，不占田垄位置。
   * 只有玩家在田垄面板里「种下」才写入，抽到卡不等于种下。
   */
  plantedAt?: number | null;
  /**
   * 种在田垄第几格（0–8，田垄是 3×3）。
   *
   * 之前只记 `plantedAt`、不记格位，UI 只能把在地里的卡排成一行列表，
   * 没法让玩家「点某一格种下」。现在每张在地里的卡都绑定一个格子；
   * 老数据没有这个字段时，`gardenSlots()` 会按 `plantedAt` 顺序补进空格。
   */
  slot?: number | null;
  createdAt: number;
  sourceTaskId?: string;
  artSrc: string;
  /** AI 按这个词写的英文画面描述：生图时作为 subject，保证图和词有关 */
  artScene?: string;
  /**
   * 这张卡是从哪件做完的任务里折出来的（抽卡时按任务标题匹配主题词）。
   * 抽卡弹层会显示「由今天做的『X』折出来」，让卡与当天的完成记录对得上。
   */
  fromTask?: string;
  /**
   * 卡面插画提示词（英文，**画面内不得出现任何文字**）。
   *
   * 由词卡生成器产出，只是「画什么」的文字描述；
   * 画面质量与出图归 P2（卡牌），字段规范见 `docs/词卡生成规范.md`。
   */
  artPrompt?: string;
  /**
   * 衍生词形变化（D32 定案五）：词表按词目统计不会单列，但考试考。
   * 卡背/详情页单独一栏「变形 / 搭配」展示，不要塞进 enDef。
   */
  forms?: CardForm[];
};

export type CardMeta = {
  /** 可抽次数（P2 接管后按此扣减；P1 阶段由「今日完成数」推导） */
  drawTokens: number;
  pity: number;
  totalDrawn: number;
  lastDrawAt: number | null;
};

export type CardsStore = {
  version: 1;
  cards: WordCard[];
  meta: CardMeta;
};
