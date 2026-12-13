/**
 * 成长页（占位）。
 *
 * 归属未定。见 docs/团队分工/08（「砍单顺序」第 1 项：进度不够时优先砍成长页）
 * 与 09（P5 已改为只做材料、不写代码）。
 * 不要再按 05 旧文档把这一页派给 P5 —— 那份已被 09 覆盖。
 * 正式实现时把 <PagePlaceholder /> 整个换掉即可，路由不用改。
 *
 * 待实现：
 * - 连续打卡日历（哪几天有学习记录）
 * - 周目标与完成率
 * - 遗忘曲线示意：哪些词快到复习点了
 * - 累计学词数 / 已掌握词数统计
 */
import PagePlaceholder from '../../app/PagePlaceholder';

export default function GrowthPage() {
  return (
    <PagePlaceholder
      title="成长"
      owner="待定"
      items={[
      '连续打卡日历（哪几天有学习记录）',
      '周目标与完成率',
      '遗忘曲线示意：哪些词快到复习点了',
      '累计学词数 / 已掌握词数统计',
      ]}
    />
  );
}
