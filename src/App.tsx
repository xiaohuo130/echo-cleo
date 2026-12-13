import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CardsStore, Task } from './types';
import { useLocalStorage } from './hooks/useLocalStorage';
import { dayKey, dayKeyOf } from './lib/day';
import { drawDemoCard } from './lib/demoCards';
import { CharacterPanel } from './features/character/CharacterPanel';
import { TodayBoard } from './features/tasks/TodayBoard';
import { CardShelf } from './features/cards/CardShelf';

/** 今日完成几件任务换 1 次抽卡 */
const UNLOCK_NEED = 3;
/** 每日抽卡次数上限已取消：只保留「每完成 3 件得 1 次」，不封顶。保留常量名兼容现有判断 */
const MAX_DRAWS_PER_DAY = Number.POSITIVE_INFINITY;

const EMPTY_CARDS: CardsStore = {
  version: 1,
  cards: [],
  meta: { drawTokens: 0, pity: 0, totalDrawn: 0, lastDrawAt: null },
};

export default function App() {
  const [tasks, setTasks] = useLocalStorage<Task[]>('cleo.tasks', []);
  const [cardStore, setCardStore] = useLocalStorage<CardsStore>('cleo.cards.v1', EMPTY_CARDS);

  /** 当前「今天」。跨零点要自己翻篇，否则任务板和抽卡次数会停在昨天 */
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

  /** 老存档没有 day 字段：按 createdAt 归日，缺 createdAt 的归今天。只跑一次（补完就不再触发） */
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
  const archivedCount = visibleTasks.length - todayTasks.length;

  const todayDone = useMemo(
    () => todayTasks.filter((task) => task.done).length,
    [todayTasks],
  );

  const cards = useMemo(
    () => cardStore.cards.filter((card) => !('deleted' in card && card.deleted)),
    [cardStore.cards],
  );
  /** 今日已获得次数：每 3 件 1 次，封顶 3 次 */
  const earnedToday = Math.min(MAX_DRAWS_PER_DAY, Math.floor(todayDone / UNLOCK_NEED));
  const drawnToday = cards.filter((card) => dayKey(card.createdAt) === today).length;
  const availableDraws = Math.max(0, earnedToday - drawnToday);

  const nextUnlockIn = useMemo(() => {
    if (earnedToday >= MAX_DRAWS_PER_DAY) return 0;
    return UNLOCK_NEED - (todayDone % UNLOCK_NEED);
  }, [earnedToday, todayDone]);

  const drawLabel = useMemo(() => {
    if (availableDraws > 0) return `抽一张卡（今日还可抽 ${availableDraws} 次）`;
    if (earnedToday >= MAX_DRAWS_PER_DAY) return '今日 3 次已抽完，明天再来';
    return `再完成 ${nextUnlockIn} 件解锁抽卡`;
  }, [availableDraws, earnedToday, nextUnlockIn]);

  const characterHint = useMemo(() => {
    if (availableDraws > 0) return '回声攒够了，抽一张卡吧。';
    if (earnedToday >= MAX_DRAWS_PER_DAY) return '今天的 3 次抽卡都用完了，明天再来。';
    if (todayDone === 0) return '今天想先做哪一件？';
    return `今日已完成 ${todayDone} 件，再 ${nextUnlockIn} 件又能抽一张。`;
  }, [availableDraws, earnedToday, nextUnlockIn, todayDone]);

  const addTask = useCallback(
    (title: string) => {
      const text = title.trim();
      if (!text) return;
      setTasks((prev) => [
        {
          id: crypto.randomUUID(),
          title: text,
          done: false,
          day: dayKey(),
          createdAt: Date.now(),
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

  const removeTask = useCallback(
    (id: string) => {
      setTasks((prev) => prev.filter((task) => task.id !== id));
    },
    [setTasks],
  );

  /** P1 的临时抽卡：P2 接入词表后整段替换，存储仍是 CardsStore */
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

  return (
    <div className="cleo-app">
      <header className="cleo-header">
        <div className="cleo-brand">
          <span className="cleo-brand-dot" aria-hidden />
          <span className="cleo-brand-cn">知识回响</span>
          <span className="cleo-brand-en">Echo Cleo</span>
          <span className="cleo-brand-short" title="正式名「知识回响」，内部一律用缩写">
            知响
          </span>
        </div>
        <div className="cleo-header-meta">
          今日已完成 {todayDone} / {todayTasks.length} · 卡册 {cards.length} 张
        </div>
      </header>

      <main className="cleo-main">
        <CharacterPanel
          doneCount={todayDone}
          canDraw={availableDraws > 0}
          hint={characterHint}
        />
        <TodayBoard
          tasks={todayTasks}
          archivedCount={archivedCount}
          onAdd={addTask}
          onToggle={toggleTask}
          onRemove={removeTask}
        />
        <CardShelf
          cards={cards}
          canDraw={availableDraws > 0}
          drawLabel={drawLabel}
          onDraw={drawCard}
        />
      </main>
    </div>
  );
}
