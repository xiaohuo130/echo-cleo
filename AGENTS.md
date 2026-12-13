# 给 AI 的协作须知

> 任何接手本仓库的 AI 编码助手，动手前先读完这一页。人也建议读。
> 最后更新：2026-11-17

## 这是什么

一个把「完成待办」变成「英语词卡」的桌面学习工具。**Tauri 2 + React 19 + TypeScript + Vite 6**。
产品视觉是「和纸墨朱印」：纸 `#f4efe4` / 墨 `#22304f` / 朱 `#c0392b` / 金 `#b3925a`。

## 分支拓扑

| 分支 | 负责内容 | 状态 |
|---|---|---|
| `master` | 主页「回声纸境」单页 | 2026-11-15 完成 |
| `feat/p1-docs` | AI 服务与 T0 校验 | 开发中 |
| `feat/p2-cards` | 卡牌数据与卡面 | 开发中 |
| `feat/p3-english` | 英语角：释义 / 复习 / 浇水 | 开发中 |
| `feat/p4-homestead` | 家园小镇世界 | 开发中 |
| `feat/p5-product` | 连续打卡 / 统计 / 封面 | 开发中 |

**动手前先 `git branch --show-current` 确认自己在哪条分支。** 五条支线互不干扰，不要跨分支改别人的活。

## 先读什么（按顺序）

1. `README.md` → 「现在能跑什么」+「给各支线的说明」
2. `docs/决策记录.md` → 真源。与首页强相关的四条：D24（设置弹窗）/ D25（问名页）/ D27（主题换色）/ D28（家园小窗）
3. `docs/设计/home-v2/index.html` → 首页唯一设计稿，2561 行，一切以它为准

## 硬约束（违反会返工或被拒）

- ❌ **不要 `git add -A`**。仓库里常有别人未提交的在制品（P2 的 `tauri.conf.json`、素材台账等），一把梭会抢走别人的活。
- ⚠️ **`public/assets/` 被 `.gitignore` 整层忽略**，只放行 8 张被代码引用的图。加新图必须先补 `!public/assets/<文件名>` 或用 `git add -f`，否则会被**静默忽略**——`git status` 里看不见，推上去才发现图没进仓库。
- 🔒 `src/features/**`、`src/lib/**` 是各支线的地盘。不在你的分支就别改。
- 🔌 起 dev server 用 **5200** 端口；**8899 是静态设计稿**（纯 HTML），两者别混淆。
- 🚫 提交信息用中文，写清楚「改了什么、为什么」。

## 踩过的坑（省你半小时）

1. **改完 `.tsx` 立刻截图会看到旧画面** —— Vite 还没编译完。等 3 秒再截。
2. **2D 小人世界排障顺序**：① `z-index` 断层（`position:absolute` 没写 z-index 就落在 auto 层，会被任何写了数字的元素压过，哪怕数字很小）→ ② 世界坐标 / 屏幕坐标混用（地图内元素用 0~2400 的 world 坐标，窗口 chrome 和 HUD 用相对 `.win-body` 的屏幕坐标）→ ③ 素材锚点（`object-fit:contain` 的方盒子里塞竖图会缩窄并移动脚底位置）。
3. **`.home-player` 的 `left/top` 是脚底坐标**，靠 CSS `transform:translate(-50%,-91%)` + `transform-origin:50% 91%` 把精灵往上提。改这两个值会让角色悬空或陷地。
4. **主题换色：一个颜色通常有两种写法** —— `var(--red)` 和硬编码 `rgba(192,57,43,…)`。只改变量会漏掉后者（夜读主题第一版就漏了按钮/勾选/进度节点）。
5. **本机 PowerShell 是 5.1**：读写含中文的 UTF-8 文件必须用 `node fs`，`Get-Content` 会按 GBK 读成乱码（README 看起来像乱码就是这原因，文件本身没问题）。

## 验证方式

```bash
npx tsc --noEmit     # 类型检查，必须过
pnpm dev             # http://127.0.0.1:5200
```

截图验收（headless Chrome 可用）：

```bash
chrome --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
  --force-device-scale-factor=1 --window-size=1280,840 \
  --virtual-time-budget=10000 --user-data-dir=<每次换一个临时目录> \
  --screenshot=out.png "http://127.0.0.1:5200/?welcome=0#/today"
```

## URL 参数（调试直达）

| 参数 | 作用 |
|---|---|
| `?welcome=0` | 跳过首次问名页 |
| `?home=1` | 直接开家园小窗 |
| `?settings=1` | 打开设置弹窗 |
| `?album=1` | 打开卡册 |
| `?avatar=1` | 打开换头像 |
| `?sleep=1` | 睡眠页 |

## 卡面口径（2026-11-16 更新，别再按旧文档做）

卡面 = **一张插画 + CSS 叠工艺**。不是"每个稀有度单独出图"，也不是像素风。

- 插画只画物件、**图内无字无框**：`public/cards/ink/{n,r,sr,ssr}.jpg`（1600×2400）
- 框 / 箔 / 字全部由 `src/styles/card-rarity.css` 按 **`data-rarity` 一个属性**切换 —— 换档不改图、不新增文件
- 四档靠**工艺种类**区分，不是"更亮更花"：N 无箔 / R 光在**框** / SR 光在**画** / SSR **无框全幅**
- 字层另有一条独立轴：N 排 / R 镀 / SR 刻 / SSR 写；字的颜色从插画里取（`background-clip:text`）
- 真源：`docs/设计/卡面版面规格.md`、`docs/决策记录.md` D42–D45、`examples/card-recipe/`
- ⚠️ `docs/团队分工/` 与 `docs/素材台账/P2.md` 里关于「像素卡面 / 16 张图 / 768×1120」的段落**已作废**（那些文件顶部有覆盖说明）

## 画风口径（2026-11-17 定名，所有实景物料共用）

**和纸淡彩**（washi-tinted picture-book watercolor）。一句话：暖棕细线勾轮廓，低保和淡彩铺面，整张画面像印在同一张米色和纸上。

- **不是水墨**（水墨无彩、无勾线、靠墨分五色）；**不是动漫赛璐璐**（那是纯黑硬描边）；**不是像素**（已否决）
- 线：暖褐 `#6b4f3a` 一带，1–2px，只勾轮廓不排线
- 色：橄榄绿 / 陶土 / 樱粉 / 水灰蓝 / 米黄，整体压饱和；阴影一律**紫褐**不用黑；高光用留白不加白层
- 纸：**任何大面积场景容器都要盖一层纸纹**（`feTurbulence` + `opacity .10` + `multiply`，见 `hansho.css` `.home-world::after`）——这是把不同画法的东西粘成一个世界的唯一手段
- 角色**首选重绘成同一套淡彩**（`feat/p1-map-scale` 的 `342daa9` 已这么做：保留造型只换画法，无高光无硬阴影）；重绘后仍要补：① 透明区填暖米 `rgb(179,167,159)`（留纯黑会渗暗边）；② 轻压 `contrast(.96) saturate(.94) sepia(.05)`（图本身已低饱和，别再按 `.88/.78` 压，会发灰）；③ 投影用暖棕 `rgba(92,68,44,…)`
- 赛璐璐只是过渡：只有旧素材时用 `contrast(.88) saturate(.78) sepia(.15) brightness(.97)` 硬压，不算达标
- 尺度：角色 **132px**（底图一颗菜约 100 世界像素，76px 时人比菜矮），脚底锚点仍 91%
- 判据：把角色放地图上，**看不出它和背景不是同一笔画的**，才算过关
- 真源：`docs/设计/画风标准-和纸淡彩.md`；基准样张 `public/assets/town@2600.jpg`、`public/assets/home-interior-a.jpg`

## 决策真源

`docs/决策记录.md` 是唯一权威。与它冲突时以它为准，改了决策要同步更新这个文件，不要在代码里悄悄偏离。
