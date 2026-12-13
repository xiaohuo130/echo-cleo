/**
 * 路由表与 hash 路由。
 *
 * 刻意不引 react-router：项目只有六个页面，手写 hash 路由约 40 行，
 * 少一个依赖就少一处合并冲突（见 docs/团队分工/07-剩余任务总表.md 的「明确砍掉」）。
 *
 * 产品口径（2026-11-04 拍板，见 docs/决策记录.md D31）：
 * - **「英语角」= 家园 = 同一个可走的世界**，不是两个页面（D22 / D28）；
 * - 顶部导航只出现「今天 / 卡册 / 英语角 / 成长 / 设置」五项；
 * - `#/english` 保留，但它是**世界内学习面板**的直链，仅用于单独调试，
 *   不出现在导航里（`hiddenInNav: true`），正式入口由世界里的热区打开。
 *
 * 约定：
 * - 每个页面默认导出、不接收 props、不自己读路由；
 * - 页面需要的全局状态通过 useAppState() 拿（后续 P1 补）；
 * - 队友只替换自己目录下的 index.tsx。
 */

export type RouteId =
  | 'today'
  | 'cards'
  | 'english'
  | 'homestead'
  | 'growth'
  | 'settings';

export type RouteDef = {
  id: RouteId;
  /** 顶栏与侧栏显示的中文名 */
  label: string;
  /** hash 里的路径，如 #/cards */
  path: string;
  /** 一句话说明，占位页会显示，方便队友知道这里该做什么 */
  brief: string;
  /** 归属人，合并时只看这一个人 */
  owner: 'P1' | 'P2' | 'P3' | 'P4' | 'P5';
  /** 是否出现在顶部导航；false = 只能通过 hash 或代码内跳转进入 */
  hiddenInNav?: boolean;
};

export const ROUTES: RouteDef[] = [
  {
    id: 'today',
    label: '今天',
    path: '/today',
    brief: '今日任务、连续打卡、抽卡入口',
    owner: 'P1',
  },
  {
    id: 'cards',
    label: '卡册',
    path: '/cards',
    brief: '抽卡、卡牌列表、四阶段养育',
    owner: 'P2',
  },
  {
    id: 'homestead',
    label: '英语角',
    path: '/homestead',
    brief: '可走的世界：小屋、田垄、池塘、鸟居；走进热区按 E 学习',
    owner: 'P4',
  },
  {
    id: 'english',
    label: '学习面板',
    path: '/english',
    brief: '世界内的学习面板（由家园热区打开；此处保留直链便于单独调试）',
    owner: 'P3',
    hiddenInNav: true,
  },
  {
    id: 'growth',
    label: '成长',
    path: '/growth',
    brief: '统计、周目标、遗忘曲线',
    owner: 'P1',
  },
  {
    id: 'settings',
    label: '设置',
    path: '/settings',
    brief: 'AI 连接、主题、数据与存档、关于',
    owner: 'P1',
  },
];

export const DEFAULT_ROUTE: RouteId = 'today';

/** 顶部导航要显示的项（hiddenInNav 的路由不进导航） */
export const NAV_ROUTES = ROUTES.filter((route) => !route.hiddenInNav);

/** 从 location.hash 解析出 RouteId，认不出就回默认页 */
export function parseHash(hash: string): RouteId {
  const raw = hash.replace(/^#/, '').replace(/\/+$/, '');
  const path = raw === '' ? '/' + DEFAULT_ROUTE : raw;
  const hit = ROUTES.find((route) => route.path === path);
  return hit ? hit.id : DEFAULT_ROUTE;
}

export function pathOf(id: RouteId): string {
  return ROUTES.find((route) => route.id === id)?.path ?? '/' + DEFAULT_ROUTE;
}

export function go(id: RouteId) {
  const next = '#' + pathOf(id);
  if (window.location.hash !== next) window.location.hash = next;
}
