/**
 * 家园页（占位）。
 *
 * 这一页归 P4，其他人不要动这个文件。
 * 正式实现时把 <PagePlaceholder /> 整个换掉即可，路由不用改。
 *
 * 待实现：
 * - 小屋与花园两张背景，先做小屋
 * - 角色走位与朝向（静态稿在 docs/设计/home-v2/index.html，可直接参考）
 * - 四个热区：书桌 / 书架 / 床 / 地垫，走到能交互
 * - 一个 NPC 对话框 + 三个像素事件文案
 */
import PagePlaceholder from '../../app/PagePlaceholder';

export default function HomesteadPage() {
  return (
    <PagePlaceholder
      title="家园"
      owner="P4"
      items={[
      '小屋与花园两张背景，先做小屋',
      '角色走位与朝向（静态稿在 docs/设计/home-v2/index.html，可直接参考）',
      '四个热区：书桌 / 书架 / 床 / 地垫，走到能交互',
      '一个 NPC 对话框 + 三个像素事件文案',
      ]}
    />
  );
}
