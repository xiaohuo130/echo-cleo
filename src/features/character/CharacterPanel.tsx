import type { CSSProperties } from 'react';

type CharacterPanelProps = {
  doneCount: number;
  canDraw: boolean;
  /** 台词由 App 统一算（还差几件 / 今日已抽完 / 已解锁），避免面板里各算一套 */
  hint: string;
};

/**
 * 看板娘面板。
 * 立绘先用三视图原图（CSS 只露最左一格），等单独立绘定稿后换成一张图即可。
 */
export function CharacterPanel({ doneCount, canDraw, hint }: CharacterPanelProps) {
  const line = hint;

  const portraitStyle: CSSProperties = {
    backgroundImage: 'url(/character/cleo-chibi.jpg)',
  };

  return (
    <section className="cleo-panel char-panel" aria-label="可莉欧">
      <div className="char-stage">
        <div className="char-portrait" style={portraitStyle} role="img" aria-label="可莉欧立绘" />
        <span className="char-spark char-spark-a" aria-hidden />
        <span className="char-spark char-spark-b" aria-hidden />
      </div>

      <h2 className="char-name">可莉欧</h2>
      <p className="char-role">看板娘 · 回声记录员</p>

      <div className="char-bubble">{line}</div>

      <dl className="char-stats">
        <div>
          <dt>今日完成</dt>
          <dd>{doneCount}</dd>
        </div>
        <div>
          <dt>抽卡</dt>
          <dd>{canDraw ? '可用' : '未解锁'}</dd>
        </div>
      </dl>
    </section>
  );
}
