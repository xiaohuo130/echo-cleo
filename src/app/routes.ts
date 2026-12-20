

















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
