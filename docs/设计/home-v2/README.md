# home-v2 视觉稿目录

| 文件 | 说明 |
| --- | --- |
| `index.html` | **当前主稿**：首页 + 首次问名页 + 设置弹窗 + 换头像弹层 + **家园小窗（可操控世界）** + 三主题（2026-11-01 加 D28，见决策记录 D24–D28） |
| `index.html.bak-before-home-game` | 2026-11-01 改家园前的整份备份 |
| `index-v3.html` | 旧稿快照（与 10-21 的 `index.html` 逐字节相同），保留用于对比 |
| `preview.png` / `preview-ask.png` | 首页与拆解浮层旧截图 |
| `preview-welcome.png` | 首次进入的「问名」页 |
| `preview-settings-profile.png` | 设置弹窗 · 个人资料（问名页改版后） |
| `preview-settings-theme.png` | 设置弹窗 · 外观主题（和纸墨朱） |
| `preview-settings-theme-night.png` | 设置弹窗 · 墨夜（暗色，真正换了变量，不只是示意） |
| `preview-settings-theme-jade.png` | 设置弹窗 · 青笺 |
| `preview-settings-data.png` | 设置弹窗 · 数据与存档（含「媒体资产库」可改路径一行） |
| `preview-settings-about.png` | 设置弹窗 · 关于知识回响 |
| `preview-home-chip.png` | 首页右上角头像与昵称（手绘水彩版可莉欧） |
| `preview-home-night.png` | 首页 · 墨夜主题（夜读提灯立绘是**透明底 PNG，直接落在页面里**，不遮卡组与便签 / 朱红退成暗赭 + 金线漆纹 / 字体与「今日回声」整套换） |
| `preview-avatar.png` | 换头像弹层 · 默认态（四个预设 + 上传入口） |
| `preview-avatar-crop.png` | 换头像弹层 · 上传后 300×300 方框裁切 + 圆形预览（`#avatar-demo` 自动演示非方图） |
| `assets/` | 首页素材：`cleo-pose-write.png`（白天坐着写手账，**也是夜读立绘的画风参考图**）、`cleo-pose-night.png`（夜读：坐在摊开的大手账上提灯写字，白狐睡灯边，**透明底 PNG 2048×2048**，夜间主题专用；由 `cleo-night-sit2-raw.jpg` 绿幕图经 `.tools/keyout2.py` 抠出）、`cleo-ref-front.jpg`（角色参考图）；备用候选 `cleo-pose-night-chin.png`（托腮趴睡）/ `cleo-pose-night-knees.png`（抱膝坐）；头像 `avatar-cleo-ink.jpg` 是当前默认（手绘水彩），`avatar-cleo.jpg` 是上一版 Q 版，保留备用 |

## 怎么打开

直接用浏览器打开 `index.html` 即可（纯静态，无需构建）。

- 首次打开会先出现**问名页**（输昵称、挑头像）；点「开始记手账」后进首页，本机记住已问过，以后不再弹。
- 首页右上角的头像 → 弹出「用户与系统」菜单 → 点任一项 → 打开设置弹窗并定位到该分类。
- 设置弹窗**只有右上角 × 能关**，点遮罩、按 Esc 都不关（见 D24）。
- 调试 / 截图可带 hash 直接打开指定页面：

```
index.html#welcome            # 强制显示问名页
index.html#home               # 跳过问名页，直接看首页
index.html#avatar             # 直接打开「换头像」弹层
index.html#avatar-demo        # 换头像弹层 + 自动装一张非方图，演示方框裁切
index.html#settings=profile
index.html#settings=theme
index.html#settings=theme&theme=night    # 直接看墨夜主题
index.html#settings=theme&theme=jade     # 直接看青笺主题
index.html#settings=data
index.html#settings=about
```

## 家园小窗（D28，2026-11-01）

首页左侧「回声庭院」卡片 → 点「进入家园」→ 弹出一块仿系统窗口（可拖动标题栏、双击复位、右上 × 关）。

- **WASD / 方向键**走位，镜头跟随；**没有传送点**，去田垄/池塘/门口/鸟居都得自己跑过去。
- 靠近交互点时圆环高亮、头顶浮出 `E` 气泡；按 **E** 或点窗口任意处交互。
- 屋子与池塘水面走不进去；走到岛缘会被挡住（可沿边滑动）。
- 地图是 `assets/homestead-a.jpg` 放大到 2400²，角色是 `assets/home-cleo-walk.png`（Q 版透明底，320px）——**非像素**，与整站画风一致。

## 注意

这是一张**静态视觉稿**：一般按钮只有视觉反馈、不落盘、不接真实数据；只有家园小窗里的走位与交互是真的在跑（仍是前端演示状态，刷新即重置，不写存档）。
