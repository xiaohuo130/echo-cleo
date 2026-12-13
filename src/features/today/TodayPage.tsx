/**
 * 「今天」页 —— 和纸手账版（按 docs/设计/home-v2/index.html 还原）。
 *
 * 视觉全部交给 `src/styles/hansho.css`：那套样式是从设计稿 1:1 抽出来、
 * 并把所有选择器收进 `.hansho` 作用域内的（原稿是整页 body 样式，直接搬会污染全站）。
 *
 * 坐标系固定 1280×840（设计稿的 .stage），外层用 transform:scale 自适应容器。
 *
 * 数据逻辑与旧版一致：localStorage 存 tasks，跨零点翻篇，完成 3 件解锁 1 次抽卡。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CardsStore, Task } from '../../types';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { dayKey, dayKeyOf } from '../../lib/day';
import { splitGoal } from '../../lib/ai';

/** 拆解前的五问：每题给选项，答完再把话拆成能勾的动作 */
const SPLIT_QUESTIONS = [
  {
    q: '这件事现在卡在哪？',
    opts: ['不知道从哪下手', '知道做什么，就是没开始', '开始了，做不完整'],
  },
  {
    q: '主要是什么活儿？',
    opts: ['背 / 记（单词、公式、概念）', '练 / 做（刷题、写代码、算）', '看 / 懂（看书、看课、听讲）'],
  },
  {
    q: '你一次能给它多少时间？',
    opts: ['10 分钟以内', '半小时左右', '一小时以上'],
  },
  {
    q: '想什么时候看到点结果？',
    opts: ['今天就得动', '这周之内', '这个月内'],
  },
  {
    q: '这次的范围划到哪儿？',
    opts: ['一小块（一章 / 一个题型）', '一整块（一本书 / 一门课）', '还没定，动着看'],
  },
];

/** 按「活儿 × 时间」估一次的能量，用来把任务写成带数字的具体动作 */
const PACE: { unit: string; per: [number, number, number] }[] = [
  { unit: '个', per: [30, 90, 180] }, // 背 / 记
  { unit: '道', per: [3, 8, 15] }, // 练 / 做
  { unit: '节', per: [1, 2, 3] }, // 看 / 懂
];

function fmtDate(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** 本月底 */
function monthEnd(): string {
  const now = new Date();
  return fmtDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
}

/** 学期末：8 月～次年 1 月算秋季学期（1/15），2～7 月算春季学期（7/15） */
function termEnd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  if (m >= 8) return `${y + 1}-01-15`;
  if (m === 1) return `${y}-01-15`;
  return `${y}-07-15`;
}

/** N 天后 */
function addDays(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}

/** 距截止还有几天（负数为已过期） */
function daysLeft(due: string): number {
  const now = new Date();
  const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const [y, m, d] = due.split('-').map(Number);
  const t1 = new Date(y, m - 1, d).getTime();
  return Math.round((t1 - t0) / 86400000);
}

/** AI 没接上时的本地拼装：按五个答案拼出带数量、能直接做的任务 */
function localSteps(goal: string, answers: (number | null)[], scope: string): string[] {
  const g = goal.length > 12 ? `${goal.slice(0, 12)}…` : goal;
  const block = answers[0] ?? 0;
  const kind = answers[1] ?? 0;
  const timeIdx = answers[2] ?? 1;
  const due = ['今天', '这周', '这个月'][answers[3] ?? 1];
  const n = PACE[kind].per[timeIdx];
  const unit = PACE[kind].unit;
  const area = scope.trim() ? `（${scope.trim()}）` : '';
  const gq = `「${g}」${area}`;

  const first =
    kind === 0
      ? `今天背 ${n} ${unit}${gq}`
      : kind === 1
        ? `今天做 ${n} ${unit}${gq}`
        : `今天读 ${n} ${unit}${gq}`;
  const second =
    kind === 0
      ? `明天先复习昨天的 ${n} ${unit}，再背 ${n} ${unit}新的`
      : kind === 1
        ? `对答案，把错的抄到一张纸上，明天重做一遍`
        : '合上书，用三句话写出刚看的是什么';
  const tail =
    block === 0
      ? `${due}结束前把卡住的地方记下来，下回从那儿接着`
      : block === 1
        ? '不管做多少，先动起来就算数，明天接着'
        : '一次只做这一块，做完打勾，别回头改';

  return [first, second, tail];
}
import { drawDemoCard } from '../../lib/demoCards';

/** 今日完成几件任务换 1 次抽卡 */
const UNLOCK_NEED = 3;
/** 每日抽卡次数上限已取消：只保留「每完成 3 件得 1 次」，不封顶。保留常量名兼容现有判断 */
const MAX_DRAWS_PER_DAY = Number.POSITIVE_INFINITY;
/** 设计稿画布尺寸 */
const BASE_W = 1280;
const BASE_H = 840;

const EMPTY_CARDS: CardsStore = {
  version: 1,
  cards: [],
  meta: { drawTokens: 0, pity: 0, totalDrawn: 0, lastDrawAt: null },
};

const CN_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
const CN_WEEK = ['日', '一', '二', '三', '四', '五', '六'];

function cnMonth(m: number) {
  // CN_NUM 只有「一」…「十」，11、12 月要自己拼，否则取到 undefined
  if (m <= 10) return CN_NUM[m - 1] + '月';
  return '十' + CN_NUM[m - 11] + '月';
}
function cnDay(d: number) {
  if (d <= 10) return d === 10 ? '初十' : '初' + CN_NUM[d - 1];
  if (d < 20) return '十' + CN_NUM[d - 11];
  if (d === 20) return '二十';
  if (d < 30) return '廿' + CN_NUM[d - 21];
  return d === 30 ? '三十' : '三十一';
}
function cnDate(date: Date) {
  return `${cnMonth(date.getMonth() + 1)}${cnDay(date.getDate())}`;
}
function fmtTime(ts?: number) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 底部卡牌排：稀有度固定四档，图内无字，文字由前端叠加 */
const RARITY = [
  { key: 'n', label: 'echo', tag: 'N', src: '/cards/ink/n.jpg' },
  { key: 'r', label: 'sprout', tag: 'R', src: '/cards/ink/r.jpg' },
  { key: 'sr', label: 'ripple', tag: 'SR', src: '/cards/ink/sr.jpg' },
  { key: 'ssr', label: 'snow', tag: 'SSR', src: '/cards/ink/ssr.jpg' },
] as const;

export default function TodayPage() {
  const [tasks, setTasks] = useLocalStorage<Task[]>('cleo.tasks', []);
  const [cardStore, setCardStore] = useLocalStorage<CardsStore>('cleo.cards.v1', EMPTY_CARDS);

  /* ---------------- 画布自适应缩放 ---------------- */
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      setScale(Math.min(r.width / BASE_W, r.height / BASE_H));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ---------------- 今天的日期 & 跨零点 ---------------- */
  const [today, setToday] = useState(() => dayKey());
  useEffect(() => {
    const tick = () => setToday(dayKey());
    const timer = window.setInterval(tick, 60_000);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  /** 老存档没有 day 字段：按 createdAt 归日，缺 createdAt 的归今天。只跑一次 */
  useEffect(() => {
    if (!tasks.some((task) => !task.day)) return;
    setTasks((prev) =>
      prev.map((task) => (task.day ? task : { ...task, day: dayKeyOf(task.createdAt) })),
    );
  }, [tasks, setTasks]);

  const visibleTasks = useMemo(() => tasks.filter((task) => !task.deleted), [tasks]);
  const todayTasks = useMemo(
    () => visibleTasks.filter((task) => task.day === today),
    [visibleTasks, today],
  );
  /** 有截止日的长期任务：跟普通任务同在一张清单，只是排到最前面 */
  const longTasks = useMemo(
    () =>
      todayTasks
        .filter((task) => task.due && !task.done)
        .sort((a, b) => ((a.due as string) < (b.due as string) ? -1 : 1)),
    [todayTasks],
  );
  /** 清单实际渲染顺序：长期未完成在上，其余按原顺序 */
  const boardTasks = useMemo(
    () => [...longTasks, ...todayTasks.filter((task) => !(task.due && !task.done))],
    [longTasks, todayTasks],
  );
  const archivedCount = visibleTasks.length - todayTasks.length;
  const todayDone = useMemo(() => todayTasks.filter((task) => task.done).length, [todayTasks]);

  const cards = useMemo(
    () => cardStore.cards.filter((card) => !('deleted' in card && card.deleted)),
    [cardStore.cards],
  );
  const earnedToday = Math.min(MAX_DRAWS_PER_DAY, Math.floor(todayDone / UNLOCK_NEED));
  const drawnToday = cards.filter((card) => dayKey(card.createdAt) === today).length;
  const availableDraws = Math.max(0, earnedToday - drawnToday);
  const nextUnlockIn = useMemo(() => {
    if (earnedToday >= MAX_DRAWS_PER_DAY) return 0;
    return UNLOCK_NEED - (todayDone % UNLOCK_NEED);
  }, [earnedToday, todayDone]);

  /* ---------------- 任务增删改 ---------------- */
  const addTask = useCallback(
    (title: string, due?: string) => {
      const text = title.trim();
      if (!text) return;
      setTasks((prev) => [
        {
          id: crypto.randomUUID(),
          title: text,
          done: false,
          day: dayKey(),
          createdAt: Date.now(),
          ...(due ? { due } : {}),
        },
        ...prev,
      ]);
    },
    [setTasks],
  );

  const toggleTask = useCallback(
    (id: string) => {
      setTasks((prev) =>
        prev.map((task) =>
          task.id === id
            ? { ...task, done: !task.done, doneAt: task.done ? undefined : Date.now() }
            : task,
        ),
      );
    },
    [setTasks],
  );

  /** 改期限：传 undefined 就退回「只是今天的任务」 */
  const setTaskDue = useCallback(
    (id: string, due?: string) => {
      setTasks((prev) =>
        prev.map((task) =>
          task.id === id ? { ...task, due: due ?? undefined } : task,
        ),
      );
      setDueEdit(null);
    },
    [setTasks],
  );

  const removeTask = useCallback(
    (id: string) => {
      setTasks((prev) => prev.filter((task) => task.id !== id));
    },
    [setTasks],
  );

  const drawCard = useCallback(() => {
    if (availableDraws <= 0) return;
    const card = drawDemoCard();
    setCardStore((prev) => ({
      ...prev,
      cards: [...prev.cards, card],
      meta: {
        ...prev.meta,
        totalDrawn: prev.meta.totalDrawn + 1,
        lastDrawAt: card.createdAt,
      },
    }));
  }, [availableDraws, setCardStore]);

  /* ---------------- 许愿便签（= 新建任务的入口） ---------------- */
  const [wish, setWish] = useState('');
  const [wishMode, setWishMode] = useState<'wish' | 'task'>('wish');
  /** 愿望拆解草稿：非 null 时便签切到「拆成几步」编辑态 */
  const [splitDraft, setSplitDraft] = useState<{ goal: string; steps: string[] } | null>(null);
  /** 拆解前的问答：非 null 时便签切到提问态（像人一样问，答案给选项） */
  const [splitAsk, setSplitAsk] = useState<{ qi: number; answers: (number | null)[] } | null>(null);
  /** 范围自填（第 4 题留空就用选项里的说法） */
  const [splitScope, setSplitScope] = useState('');
  const [splitBusy, setSplitBusy] = useState(false);
  const [splitNote, setSplitNote] = useState('');
  /** 正在改期限的那条任务 id */
  const [dueEdit, setDueEdit] = useState<string | null>(null);

  const submitWish = useCallback(() => {
    const goal = wish.trim();
    if (!goal || splitBusy) return;
    // 任务模式：一句话直接进清单，不拆
    if (wishMode === 'task') {
      addTask(goal);
      setWish('');
      return;
    }
    // 愿望模式：先问四道题把话补全，补完再拆
    setSplitScope('');
    setSplitAsk({ qi: 0, answers: [null, null, null, null] });
  }, [addTask, wish, wishMode, splitBusy]);

  /**
   * 答一题：不是最后一题就翻页；最后一题（范围）就带着四个答案去拆。
   * scopeOverride 只给第 4 题的自由输入用——填了就用填的，没填就用点的选项。
   */
  const answerSplit = useCallback(
    async (choice: number, scopeOverride?: string) => {
      if (!splitAsk) return;
      const qi = splitAsk.qi;
      const answers = splitAsk.answers.map((a, i) => (i === qi ? choice : a));
      const next = qi + 1;
      if (next < SPLIT_QUESTIONS.length) {
        setSplitAsk({ qi: next, answers });
        return;
      }
      const goal = wish.trim();
      const scope = (scopeOverride ?? splitScope).trim();
      const area = scope || SPLIT_QUESTIONS[4].opts[answers[4] ?? 0];
      setSplitAsk(null);
      setSplitBusy(true);
      const chosen = answers.map((a, i) =>
        a === null ? SPLIT_QUESTIONS[i].opts[0] : SPLIT_QUESTIONS[i].opts[a],
      );
      if (scope) chosen[4] = `范围：${scope}`;
      const { steps } = await splitGoal(goal, chosen);
      setSplitBusy(false);
      setSplitDraft({ goal, steps: steps.length ? steps : localSteps(goal, answers, area) });
      setSplitNote('数字是按你答的估的，不对就直接改。');
    },
    [splitAsk, splitScope, wish],
  );

  const backSplit = useCallback(() => {
    setSplitAsk((cur) => (cur && cur.qi > 0 ? { ...cur, qi: cur.qi - 1 } : cur));
  }, []);

  const confirmSplit = useCallback(
    (due?: string) => {
      if (!splitDraft) return;
      const steps = splitDraft.steps.map((s) => s.trim()).filter(Boolean);
      if (steps.length === 0) addTask(splitDraft.goal, due);
      else steps.forEach((s) => addTask(s, due));
      setSplitDraft(null);
      setSplitNote('');
      setWish('');
    },
    [addTask, splitDraft],
  );

  const cancelSplit = useCallback(() => {
    setSplitAsk(null);
    setSplitDraft(null);
    setSplitNote('');
    setSplitScope('');
  }, []);

  /** 觉得拆歪了：带着原来的目标回到第一题重答 */
  const backToAsk = useCallback(() => {
    setSplitDraft(null);
    setSplitNote('');
    setSplitScope('');
    setSplitAsk({ qi: 0, answers: [null, null, null, null, null] });
  }, []);

  const setStep = useCallback((index: number, value: string) => {
    setSplitDraft((cur) =>
      cur ? { ...cur, steps: cur.steps.map((s, i) => (i === index ? value : s)) } : cur,
    );
  }, []);

  const addStep = useCallback(() => {
    setSplitDraft((cur) => (cur ? { ...cur, steps: [...cur.steps, ''] } : cur));
  }, []);

  const removeStep = useCallback((index: number) => {
    setSplitDraft((cur) =>
      cur && cur.steps.length > 1
        ? { ...cur, steps: cur.steps.filter((_, i) => i !== index) }
        : cur,
    );
  }, []);

  const now = new Date();
  const remaining = todayTasks.length - todayDone;
  const ratio = `${todayDone}/${Math.max(todayTasks.length, 1)}`;
  const epCount = Math.min(todayDone, UNLOCK_NEED);

  return (
    <div className="hansho" ref={wrapRef}>
      <div
        className="stage"
        style={{ transform: `scale(${scale})`, transformOrigin: 'center center' }}
      >
        <div className="app">
          {/* ==================== 左：书桌一角 ==================== */}
          <section className="left">
            <div className="hang-scroll" aria-hidden="true">
              <span className="rod top" />
              <div className="hang-paper">
                <div className="hang-text">回声手账</div>
                <div className="hang-sub">二〇二六 · 秋</div>
                <div className="hang-seal">
                  知
                  <br />
                  响
                </div>
              </div>
              <span className="rod bottom" />
            </div>
            <svg className="hang-string" viewBox="0 0 330 70" aria-hidden="true">
              <path d="M165 6 L14 42 M165 6 L320 42" />
              <circle className="nail" cx="165" cy="4" r="2.6" />
            </svg>

            <button className="homestead" type="button" aria-label="进入回声庭院家园">
              <span className="hs-mat" />
              <span className="hs-frame">
                <img src="/hansho/homestead-a.jpg" alt="回声庭院" />
              </span>
              <span className="hs-ui">
                <span className="hs-corner tl" />
                <span className="hs-corner tr" />
                <span className="hs-corner bl" />
                <span className="hs-corner br" />
                <span className="hs-title">
                  <b>回声庭院</b>
                  <small>可莉欧的家 · Lv.3</small>
                </span>
                <span className="hs-bottom">
                  <span className="hs-enter">
                    进入家园 <b>→</b>
                  </span>
                </span>
              </span>
            </button>

            <svg className="sprig" viewBox="0 0 96 84" aria-hidden="true">
              <path className="wood" d="M92 80 C80 60 68 46 52 38 C42 33 38 26 36 18" />
              <path className="wood" d="M52 38 C46 31 40 27 34 25" strokeWidth="1.6" />
              <path className="wood" d="M72 55 C76 46 82 40 90 36" strokeWidth="1.6" />
              <ellipse className="leaf" cx="60" cy="30" rx="6" ry="2.2" transform="rotate(-40 60 30)" />
              <ellipse className="leaf" cx="42" cy="20" rx="5" ry="1.9" transform="rotate(-50 42 20)" />
              <ellipse className="leaf" cx="88" cy="34" rx="4.5" ry="1.8" transform="rotate(-34 88 34)" />
              <ellipse className="leaf" cx="70" cy="48" rx="5" ry="2" transform="rotate(-24 70 48)" />
              <g transform="translate(64 42) rotate(-8)">
                <path className="cord" d="M0 0 L0 8" />
                <rect className="tag" x="-6" y="8" width="12" height="18" rx="1.5" />
                <path d="M-3 13h6M-3 17h6" stroke="#c8b28c" strokeWidth=".55" />
              </g>
            </svg>

            <span className="fox-mat" aria-hidden="true" />
            <img className="fox" src="/hansho/fox-sleep.png" alt="" />
            <img
              className="cleo cleo-day"
              src="/hansho/cleo-pose-write.png"
              alt="正在写手账的可莉欧"
            />
            <div className="note">
              完成了 <em>{todayDone}</em> 件。
              <br />
              {remaining > 0
                ? `还差 ${remaining} 件。`
                : todayTasks.length === 0
                  ? '还没有开始。'
                  : '今天齐了。'}
            </div>
            <span className="cleo-sign" aria-hidden="true">
              可莉欧<i />
            </span>
          </section>

          {/* ==================== 中：今日手账 ==================== */}
          <section className="center">
            <div className="scroll">
              <div className="scroll-head">
                <div className="scroll-date">
                  <div className="d1">
                    {cnDate(now)}
                    <span>周{CN_WEEK[now.getDay()]} · 晴</span>
                  </div>
                  <div className="d2">今 日 手 账</div>
                </div>
                <div className="scroll-meta">
                  把做过的事
                  <br />
                  折成回声　<b>{ratio}</b>
                </div>
              </div>
              <div className="rule" />
              <ol className="tasks">
                {boardTasks.map((task) => (
                  <li
                    key={task.id}
                    className={task.done ? 'task done' : 'task'}
                    onClick={() => toggleTask(task.id)}
                  >
                    <span className="check">
                      <svg viewBox="0 0 12 12" aria-hidden="true">
                        <path
                          d="M2 6.2 L4.8 9 L10 3.4"
                          stroke="currentColor"
                          strokeWidth="2"
                          fill="none"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                    <span className="body">
                      <span className="t-title">{task.title}</span>
                      {dueEdit === task.id ? (
                        <span className="t-when-pick">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTaskDue(task.id, undefined);
                            }}
                          >
                            只今天
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTaskDue(task.id, monthEnd());
                            }}
                          >
                            这个月
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTaskDue(task.id, termEnd());
                            }}
                          >
                            这学期
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTaskDue(task.id, addDays(90));
                            }}
                          >
                            三个月
                          </button>
                          <button
                            type="button"
                            className="t-when-cancel"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDueEdit(null);
                            }}
                          >
                            ×
                          </button>
                        </span>
                      ) : (
                        <span className="t-meta">
                          {task.due
                            ? `长期 · ${task.done ? '已完成' : `还剩 ${daysLeft(task.due)} 天`}`
                            : task.done
                              ? `${fmtTime(task.doneAt ?? task.createdAt)} · 已完成`
                              : `${fmtTime(task.createdAt)} · 未完`}
                          {task.due && (
                            <button
                              type="button"
                              className="t-when"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDueEdit(task.id);
                              }}
                            >
                              改
                            </button>
                          )}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      className="t-del"
                      aria-label="删除这条"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeTask(task.id);
                      }}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ol>
              {boardTasks.length === 0 ? (
                <div className="empty">
                  <span className="empty-seal">空</span>
                  <span className="empty-title">今天的纸还空着</span>
                  <span className="empty-hint">
                    在右边的便签上写一句，
                    <br />
                    可莉欧会把它折成今天的任务。
                  </span>
                  <span className="empty-arrow">右边便签 →</span>
                </div>
              ) : (
                <div className="scroll-quote">把做过的事，折成回声。</div>
              )}
              {archivedCount > 0 && (
                <div className="scroll-quote">
                  另有 {archivedCount} 件往期任务已归档，不占今天的进度。
                </div>
              )}
            </div>
            <svg className="vine" viewBox="0 0 44 430" aria-hidden="true">
              <path d="M22 2C8 66 38 122 21 184C6 240 34 300 21 356C16 378 20 404 20 428" />
              <ellipse className="leaf" cx="12" cy="88" rx="6" ry="2.6" transform="rotate(-28 12 88)" />
              <ellipse className="leaf" cx="31" cy="150" rx="6" ry="2.6" transform="rotate(26 31 150)" />
              <ellipse className="leaf" cx="12" cy="236" rx="6" ry="2.6" transform="rotate(-30 12 236)" />
              <ellipse className="leaf" cx="31" cy="312" rx="6" ry="2.6" transform="rotate(24 31 312)" />
              <circle className={epCount >= 1 ? 'node on' : 'node'} cx="22" cy="66" r="3.2" />
              <circle className={epCount >= 2 ? 'node on' : 'node'} cx="34" cy="184" r="3.2" />
              <circle className={epCount >= 3 ? 'node on' : 'node'} cx="15" cy="302" r="3.2" />
            </svg>
          </section>

          {/* ==================== 右：许愿便签 ==================== */}
          <aside className="right">
            <svg className="hanger" viewBox="0 0 120 58" aria-hidden="true">
              <path
                d="M60 0C60 18 58 34 60 56"
                stroke="rgba(34,48,79,.35)"
                strokeWidth="1"
                fill="none"
              />
              <path
                d="M18 4c14 6 28 8 42 8s28-2 42-8"
                stroke="rgba(34,48,79,.18)"
                strokeWidth="1"
                fill="none"
              />
            </svg>
            <div className="tanzaku">
              <span className="tz-tie" aria-hidden="true" />
              <div className="tz-title">许愿</div>
              <div className="modes">
                <button
                  type="button"
                  className={wishMode === 'wish' ? 'on' : ''}
                  onClick={() => setWishMode('wish')}
                >
                  愿望
                </button>
                <button
                  type="button"
                  className={wishMode === 'task' ? 'on' : ''}
                  onClick={() => setWishMode('task')}
                >
                  任务
                </button>
              </div>
              {splitAsk ? (
                <div className="tz-area ask">
                  <p className="sp-goal">{wish}</p>
                  <p className="sp-q">
                    <span className="sp-progress">
                      {splitAsk.qi + 1} / {SPLIT_QUESTIONS.length}
                    </span>
                    {SPLIT_QUESTIONS[splitAsk.qi].q}
                  </p>
                  <div className="sp-opts">
                    {SPLIT_QUESTIONS[splitAsk.qi].opts.map((opt, i) => (
                      <button
                        key={i}
                        type="button"
                        className="sp-opt"
                        onClick={() => void answerSplit(i)}
                      >
                        <span className="sp-key">{'ABC'[i]}</span>
                        {opt}
                      </button>
                    ))}
                  </div>
                  {splitAsk.qi === SPLIT_QUESTIONS.length - 1 && (
                    <div className="sp-scope">
                      <input
                        value={splitScope}
                        onChange={(e) => setSplitScope(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void answerSplit(0, splitScope);
                        }}
                        placeholder="更具体也行，比如：第二章 / 四级词汇前 500"
                      />
                      <button
                        type="button"
                        className="sp-scope-go"
                        disabled={!splitScope.trim()}
                        onClick={() => void answerSplit(0, splitScope)}
                      >
                        按这个拆
                      </button>
                    </div>
                  )}
                  <div className="sp-acts">
                    {splitAsk.qi > 0 ? (
                      <button type="button" className="sp-more" onClick={backSplit}>
                        ← 上一题
                      </button>
                    ) : (
                      <span />
                    )}
                    <button type="button" className="sp-cancel" onClick={cancelSplit}>
                      算了
                    </button>
                  </div>
                </div>
              ) : splitDraft ? (
                <div className="tz-area split">
                  <p className="sp-goal">{splitDraft.goal}</p>
                  <p className="sp-confirm">准备加这几条 —— 先看一眼，不对就改：</p>
                  <ol className="sp-list">
                    {splitDraft.steps.map((step, i) => (
                      <li key={i}>
                        <span className="sp-no">{i + 1}</span>
                        <input
                          value={step}
                          onChange={(e) => setStep(i, e.target.value)}
                          placeholder={`第 ${i + 1} 步`}
                        />
                        <button
                          type="button"
                          className="sp-del"
                          title="删掉这步"
                          onClick={() => removeStep(i)}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ol>
                  <p className="sp-note">{splitNote}</p>
                  <div className="sp-acts">
                    <button type="button" className="sp-more" onClick={addStep}>
                      + 一条
                    </button>
                    <button type="button" className="sp-more" onClick={backToAsk}>
                      ← 重新答一遍
                    </button>
                  </div>
                  <div className="sp-when">
                    <span className="sp-when-lead">放进</span>
                    <button type="button" onClick={() => confirmSplit()}>
                      今天
                    </button>
                    <button type="button" onClick={() => confirmSplit(monthEnd())}>
                      这个月
                    </button>
                    <button type="button" onClick={() => confirmSplit(termEnd())}>
                      这学期
                    </button>
                    <button type="button" onClick={() => confirmSplit(addDays(90))}>
                      三个月
                    </button>
                    <button
                      type="button"
                      className="sp-cancel"
                      onClick={cancelSplit}
                    >
                      算了
                    </button>
                  </div>
                </div>
              ) : (
                <div className="tz-area">
                  <textarea
                    value={wish}
                    onChange={(e) => setWish(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submitWish();
                    }}
                    placeholder={
                      wishMode === 'wish'
                        ? '比如：这周想把英语捡起来'
                        : '比如：背 20 个单词'
                    }
                  />
                  <p className="tz-hint">
                    <i />
                    <span>
                      {splitBusy
                        ? '正在拆…'
                        : wishMode === 'wish'
                          ? '讲不清也没关系 · 她拆成 3 步给你改'
                          : '一句话就行 · 直接进今天的清单'}
                    </span>
                  </p>
                </div>
              )}
              <div className="tz-submit">
                <small>
                  <b>写下来</b>她来折
                </small>
                <button
                  type="button"
                  className="go"
                  title="放进今天"
                  disabled={splitBusy}
                  onClick={() => void submitWish()}
                >
                  {splitBusy ? '…' : wishMode === 'wish' ? '拆' : '加'}
                </button>
              </div>
            </div>
            <div className="quote">回声不会骗人。</div>
            <div className="echo-panel">
              <div className="ep-top">
                <span className="ep-label">今 日 回 声</span>
                <span className="ep-count">
                  <b>{epCount}</b>
                  <i>/{UNLOCK_NEED}</i>
                </span>
              </div>
              <div className="ep-track">
                {Array.from({ length: UNLOCK_NEED }).map((_, i) => (
                  <span key={i} className={i < epCount ? 'ep-seg on' : 'ep-seg'} />
                ))}
                <span className="ep-card" aria-hidden="true" />
              </div>
              <div className="ep-note">
                {availableDraws > 0
                  ? `可以抽卡了 · 今日还剩 ${availableDraws} 次`
                  : earnedToday >= MAX_DRAWS_PER_DAY
                    ? '今天 3 次都抽完了 · 明天再来'
                    : `再完成 ${nextUnlockIn} 件 · 卡面显影`}
              </div>
            </div>
          </aside>

          {/* ==================== 底：卡牌排 ==================== */}
          <footer className="dock">
            <div className="fan">
              {RARITY.map((r) => (
                <div className="fan-card" key={r.key}>
                  <img src={r.src} alt="" />
                  <span className="cap">
                    {r.label}
                    <i>{r.tag}</i>
                  </span>
                </div>
              ))}
              <div className="fan-card back">
                <span className="cap">
                  未 抽<i>—</i>
                </span>
              </div>
            </div>
            <div className="dock-meta">
              <div className="seal-count">
                藏卡<b>{cards.length}</b>张
              </div>
              <button
                type="button"
                className="draw"
                onClick={drawCard}
                disabled={availableDraws <= 0}
              >
                <span>今 日 卡</span>
                <small>
                  {availableDraws > 0 ? `可抽 ${availableDraws} 次` : `完成 ${UNLOCK_NEED} 件显影`}
                </small>
              </button>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
