/**
 * 许愿 → AI 分析 → 追问 → 4 条任务。
 *
 * 流程由 AI 决定：先把这个目标交给模型，它自己判断「要拆成 4 条具体任务还缺什么」，
 * 缺几项就问几个问题（0–3 个，目标足够清楚时一个都不问）；用户点完答案，
 * 再把回答回传给模型重出 4 条。本地面板只在 AI 连不上时兜底，并如实标注。
 */
import { useEffect, useState } from 'react';
import type { WishQuestion } from '../lib/ai';

type Props = {
  open: boolean;
  wish: string;
  /** AI 判断要问的问题；空数组 = 信息够了，不占版面 */
  questions: WishQuestion[];
  /** 与 questions 一一对应的已选答案，未选为空串 */
  answers: string[];
  steps: string[];
  /** AI 正在分析或按回答重算 */
  busy: boolean;
  /** 这版步骤是谁给的 */
  source: 'ai' | 'local';
  /** 降级说明（AI 连不上等），没有就不显示 */
  notes: string;
  onAnswer: (index: number, value: string) => void;
  onSteps: (next: string[]) => void;
  onRedo: () => void;
  /** AI 判断的落地方式与跨度，用来在确认区说清楚「每天一遍」还是「逐日安排」 */
  planMode: 'daily' | 'dated';
  spanDays: number;
  onAccept: () => void;
  onClose: () => void;
};

export default function WishSheet(props: Props) {
  const { open, wish, questions, answers, steps, busy, source, notes, planMode, spanDays, onAnswer, onSteps, onRedo, onAccept, onClose } =
    props;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // 输入框先写本地，离开/回车才提交：逐字提交会让 AI 每敲一个字就重算一遍。
  // 注意：hooks 必须写在任何 early return 之前——open 由 false→true 时，
  // 若上一次渲染少跑了 hooks，React 会抛 "Rendered more hooks than during
  // the previous render" 并卸载整棵树，表现就是「点折之后只剩背景色」。
  const [typed, setTyped] = useState<string[]>([]);
  useEffect(() => {
    setTyped(questions.map((_, i) => answers[i] ?? ''));
  }, [questions, answers.length]);

  if (!open) return null;

  const commitTyped = (i: number) => {
    const value = (typed[i] ?? '').trim();
    if (!value) return;
    onAnswer(i, value);
  };

  // 还有没答的问题时，先只给问题；任务列表等问完再出（避免一进来就看见「折成这几条」）
  const asking = questions.length > 0 && answers.some((a) => !a.trim());

  return (
    <div
      className="wish-mask"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="wish-sheet" role="dialog" aria-modal="true" aria-label="把愿望折成任务">
        <header className="ws-head">
          <div className="ws-head-t">
            <p className="ws-kicker">许愿</p>
            <h2 className="ws-title">{wish}</h2>
          </div>
          <button type="button" className="ws-close" onClick={onClose} aria-label="关掉">
            ×
          </button>
        </header>

        {questions.length > 0 && (
          <div className="ws-qa">
            {questions.map((item, i) => (
              <div className="ws-question" key={`${i}-${item.q}`}>
                <p className="ws-q">{item.q}</p>
                <div className="ws-opts">
                  {item.options.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className={answers[i] === option ? 'on' : ''}
                      onClick={() => onAnswer(i, option)}
                    >
                      {option}
                    </button>
                  ))}
                </div>
                <input
                  className="ws-input"
                  value={typed[i] ?? ''}
                  maxLength={40}
                  placeholder={item.placeholder ?? '也可以直接写，比如「12 月 14 日」'}
                  aria-label={`第 ${i + 1} 个问题的回答`}
                  onChange={(e) => {
                    const next = [...typed];
                    next[i] = e.target.value;
                    setTyped(next);
                  }}
                  onBlur={() => commitTyped(i)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitTyped(i);
                    }
                  }}
                />
              </div>
            ))}
          </div>
        )}

        {asking ? (
          <p className="ws-wait">
            答完上面的问题，AI 再折成几步。
            <span className="ws-hint">{busy ? '正在准备…' : '后面这几条现在先不显示，免得你先看到一半的草稿'}</span>
          </p>
        ) : (
          <div className="ws-steps">
            <p className="ws-q">
              折成这几条
              <span className="ws-hint">
                {busy
                  ? 'AI 正在分析…'
                  : source === 'ai'
                    ? planMode === 'dated'
                      ? `逐日安排 · 覆盖 ${spanDays} 天；做完打勾`
                      : `每天一遍 · 覆盖 ${spanDays} 天；做完打勾`
                    : 'AI 连不上，先给一版本地草稿'}
              </span>
            </p>
            {notes && <p className="ws-note">{notes}</p>}
            {steps.length === 0 ? (
              // AI 还没交出结果时列表必须是空的：不显示任何旧草稿、也不给「再加一条」
              <p className="ws-empty">{busy ? 'AI 正在折，等它想完再出。' : '还没折出来。'}</p>
            ) : (
              <>
                <ol className="ws-list">
                  {steps.map((step, i) => (
                    <li key={i}>
                      <span className="ws-n">{i + 1}</span>
                      <input
                        value={step}
                        maxLength={60}
                        aria-label={`第 ${i + 1} 条`}
                        onChange={(e) => onSteps(steps.map((s, j) => (j === i ? e.target.value : s)))}
                      />
                      {steps.length > 1 && (
                        <button
                          type="button"
                          className="ws-drop"
                          aria-label="去掉这条"
                          onClick={() => onSteps(steps.filter((_, j) => j !== i))}
                        >
                          ×
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
                <button type="button" className="ws-add" onClick={() => onSteps([...steps, ''])}>
                  + 再加一条
                </button>
              </>
            )}
          </div>
        )}

        <footer className="ws-foot">
          <button type="button" className="ws-ghost" onClick={onRedo} disabled={busy}>
            {busy ? 'AI 正在想…' : asking ? '换个问法' : '换一版'}
          </button>
          {/* 还有问题没答、或 AI 还没折出结果时，落库入口整个不出现：不能让面板看着像可以直接给任务 */}
          {!asking && steps.length > 0 && (
            <button type="button" className="ws-ok" onClick={onAccept}>
              就按这个落进手账
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
