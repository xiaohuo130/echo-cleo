/**
 * 睡眠页 —— 合上账本之后铺满全屏的那张纸。
 *
 * 结构照 docs/设计/home-v2/index.html 的 #sleep：
 * 一句主文、一句页脚、一个「再打开」。没有别的。
 */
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
