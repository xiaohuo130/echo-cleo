/**
 * 卡册页（占位）。
 *
 * 这一页归 P2，其他人不要动这个文件。
 * 正式实现时把 <PagePlaceholder /> 整个换掉即可，路由不用改。
 *
 * 待实现：
 * - 抽卡动作与结果展示（翻卡动效可选）
 * - 四阶段 seed → sprout → bud → bloom 的卡面切换
 * - 卡详情：英文释义 / 例句 / 中文 / 下次复习时间
 * - 空态：一张卡都没有时给出「先去完成任务」的引导
 */
import PagePlaceholder from '../../app/PagePlaceholder';

export default function CardsPage() {
  return (
    <PagePlaceholder
      title="卡册"
      owner="P2"
      items={[
      '抽卡动作与结果展示（翻卡动效可选）',
      '四阶段 seed → sprout → bud → bloom 的卡面切换',
      '卡详情：英文释义 / 例句 / 中文 / 下次复习时间',
      '空态：一张卡都没有时给出「先去完成任务」的引导',
      ]}
    />
  );
}
