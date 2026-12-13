import type { FormEvent } from 'react';
import { useState } from 'react';
import type { Task } from '../../types';

type TodayBoardProps = {
  /** 只传「今天」这一天的任务；往期任务不要进来 */
  tasks: Task[];
  /** 归档里的任务数，用来告诉用户「昨天的没丢」 */
  archivedCount: number;
  onAdd: (title: string) => void;
  onToggle: (id: string) => void;
  onRemove: (id: string) => void;
};

export function TodayBoard({
  tasks,
  archivedCount,
  onAdd,
  onToggle,
  onRemove,
}: TodayBoardProps) {
  const [draft, setDraft] = useState('');

  const done = tasks.filter((task) => task.done).length;
  const total = tasks.length;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onAdd(draft);
    setDraft('');
  }

  return (
    <section className="cleo-panel board-panel" aria-label="今日任务">
      <header className="board-head">
        <h2 className="board-title">今天</h2>
        <span className="board-count">
          {done} / {total}
        </span>
      </header>

      <div
        className="board-progress"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="今日完成度"
      >
        <span className="board-progress-fill" style={{ width: `${percent}%` }} />
      </div>

      <p className="board-history">
        {archivedCount === 0
          ? '只算今天。过了零点自动翻篇，昨天的不会拖住今天的进度。'
          : `已归档 ${archivedCount} 件往期任务（不占今天的进度）。`}
      </p>

      <form className="board-form" onSubmit={handleSubmit}>
        <input
          className="board-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="写一件今天要做的事，回车添加"
          aria-label="新任务"
        />
        <button className="board-add" type="submit">
          添加
        </button>
      </form>

      {total === 0 ? (
        <div className="board-empty">
          <strong>今天还没有任务</strong>
          <span>先写一件最小的事，做完它就会留下回声。</span>
        </div>
      ) : (
        <ul className="board-list">
          {tasks.map((task) => (
            <li
              key={task.id}
              className={task.done ? 'board-item board-item-done' : 'board-item'}
            >
              <button
                type="button"
                className="board-check"
                onClick={() => onToggle(task.id)}
                aria-pressed={task.done}
                aria-label={task.done ? '标记为未完成' : '标记为已完成'}
              >
                {task.done ? '✓' : ''}
              </button>

              <span className="board-text">{task.title}</span>

              <button
                type="button"
                className="board-remove"
                onClick={() => onRemove(task.id)}
                aria-label="删除任务"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
