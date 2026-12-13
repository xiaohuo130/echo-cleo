/**
 * 应用入口 = 静态稿那一页。
 *
 * 设计真源 docs/设计/home-v2/index.html 是**单页**：
 * 只有「今天」一个主屏，卡册 / 家园 / 设置都是主屏上弹出来的层，
 * 问名页与睡眠页是铺满全屏的两张。没有「卡册页」「英语角页」这种独立路由。
 *
 * 上一版的六页导航（cards / english / homestead / growth / settings）因此收掉；
 * 那些页面的代码仍在 src/features/*，需要时可直接取回，这里只是不再挂上去。
 */
import HomeShell from './HomeShell';

export default function AppShell() {
  return <HomeShell />;
}
