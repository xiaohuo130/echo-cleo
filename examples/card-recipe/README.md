# 卡牌工艺配方 · 可运行示例

> 这不是一张设计稿，是**软件的生成配方**。
> 软件本身不画卡：它调任意图片生成 API 拿一张插画，再按下表套一层工艺，最后把中文名 / 英文 / 释义写上去。
> 工艺全是 CSS，配方里没有任何「需要提前画好的素材」。

## 文件

| 文件 | 作用 |
|---|---|
| `card-rarity.css` | **配方本体**。四档工艺全在这一个文件里，可被任意项目直接引用 |
| `index.html` | 静态演示台。改图、改字，四张卡实时跟着变（双击即可打开，零依赖） |
| `live.html` | **完整链路演示**。填一个词 → 拼 prompt → 真调生图 API → 套配方出卡 |
| `server.mjs` | 上面那页的服务端。读密钥、拼 prompt、调 API、把图落盘（零依赖，只用 Node 内置模块） |

## 直接看

**只看工艺**：双击 `index.html`（或拖进浏览器）。顶部填插画 URL 和三个文本字段，下面四张卡同步更新。

**看完整链路**（会真调 API，一次约 20–40 秒、会花额度）：

```bash
node examples/card-recipe/server.mjs
# 然后打开 http://127.0.0.1:5310
```

密钥从 `~/.dsh/.credentials.yaml` 的 `TOKENDANCE_API_KEY` 读，**不进浏览器**。
想换别的生图 API，只改 `server.mjs` 里的 `generateImage()`，前端和配方一行都不用动。

## 在自己的项目里用

```html
<link rel="stylesheet" href="card-rarity.css">

<div class="cr-card" data-rarity="SR">
  <div class="cr-inner">
    <div class="cr-art"><img src="你的插画地址" alt=""></div>
    <div class="cr-meta">
      <div class="cr-zh">回廊</div>
      <div class="cr-en">CORRIDOR</div>
      <div class="cr-pos">名 · 有柱的长廊</div>
    </div>
  </div>
</div>
```

**只改 `data-rarity` 一个值**（`N` / `R` / `SR` / `SSR`），DOM 结构完全不变。

## 四档的区别

| 档 | 光落在哪 | 工艺 | 字 |
|---|---|---|---|
| N | 无 | 1.2px 细墨线 | 宋体 |
| R | 框 | 4px 银蓝渐变框 + 外发光，插画压哑 | 宋体 |
| SR | 框边 | 6px 烫金裱边（**插画上不打光**） | 隶书 |
| SSR | 整幅 | 无外框满幅出血 + 距边 9px 内描金线 + 蚀刻网格 + 深底题签带 | 隶书 |

## 接生图 API 时改哪里

**什么都不用改。**

工艺层只依赖三样东西：
1. `data-rarity` 的值
2. 一张插画的 URL
3. 三个文本字段

所以换供应商（Seedream / DALL·E / SD / 本地模型）、换词库、换语言，卡面都不动。

插画本身的 prompt 与硬约束（图内不能有字、面积 ≥ 3,686,400 像素、主体约占六成）见
[`docs/设计/卡牌工艺配方.md`](../../docs/设计/卡牌工艺配方.md)。

## 两条踩过的坑

1. **R 与 SR 有 padding，内层必须自带纸色**（`.cr-inner { background: var(--cr-paper-lt) }`）。否则文字区会透出框的渐变，SR 尤其明显——整块字区会变成金色。
2. **图片高度用比例（66%）不要用固定 px**。四档的 padding 不同（0 / 4px / 6px），固定 276px 会把 R 和 SR 的字区挤扁。
