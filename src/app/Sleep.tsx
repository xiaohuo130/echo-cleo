





type Props = { onReopen: () => void };

export default function Sleep({ onReopen }: Props) {
  return (
    <div className="sleep open">
      <div>
        <div className="t">她合上了账本。</div>
        <div className="s">明 天 的 回 声 ， 明 天 再 记</div>
        <button type="button" onClick={onReopen}>
          再 打 开
        </button>
      </div>
    </div>
  );
}
