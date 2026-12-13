import type { Rarity, Stage } from '../../types';

/**
 * 一张卡（工艺层）。
 *
 * 这里只做一件事：按稀有度把 DOM 摆出来。工艺全部在 CSS 里，
 * 只认 `.cr-card[data-rarity]` 一个属性——换档不改这个文件。
 *
 * 结构照《卡牌工艺配方》§二：
 *   .cr-card > .cr-inner > .cr-art(img) + .cr-meta(.cr-zh / .cr-en / .cr-pos)
 *
 * 三行字的分工（D44）：
 *   cr-zh  中文主名，四档里唯一会换字体的一行（宋体 / 隶书 / 楷体）
 *   cr-en  英文词，卡面的"小体英文"副标，四档同字形只是材质不同
 *   cr-pos 词性 · 释义，最弱的一级
 */
type LayeredCardProps = {
  rarity: Rarity;
  /** 中文名（主名） */
  zh: string;
  /** 英文词（副标）。不传则不占位 */
  en?: string;
  /** 词性 · 释义，例如「名 · 可随身携带的小表」 */
  pos?: string;
  /** 成长四态；目前只写进 data-stage 供后续叠层用 */
  stage?: Stage;
  /** 插画地址；不传则画一块空的纸 */
  artSrc?: string;
};

/** 词卡专属插画缺失时的兜底（按稀有度共用的底图） */
const FALLBACK_ART: Record<Rarity, string> = {
  N: '/cards/ink/n.jpg',
  R: '/cards/ink/r.jpg',
  SR: '/cards/ink/sr.jpg',
  SSR: '/cards/ink/ssr.jpg',
};

export function LayeredCard({ rarity, zh, en, pos, stage = 'seed', artSrc }: LayeredCardProps) {
  // 中文只留一个义项：数据里常用「；」并列两个译法，卡面只放得下一个，
  // 两个一起排会换行，把下面的英文和释义挤出卡片。
  const mainZh = zh.split(/[；;]/)[0]?.trim() || zh;
  return (
    <div
      className="cr-card"
      data-rarity={rarity}
      data-stage={stage}
      role="img"
      aria-label={en ? `${mainZh}（${en}），${rarity} 级` : `${mainZh}，${rarity} 级`}
    >
      <div className="cr-inner">
        <div className="cr-art">
          {artSrc ? (
            <img
              src={artSrc}
              alt=""
              draggable={false}
              // 专属插画还没生成 / 加载失败时退回稀有度底图，避免破图
              onError={(e) => {
                const img = e.currentTarget;
                if (img.dataset.fallback) return;
                // 预生成的专属插画（/cards/art/w-*.jpg）对新词通常不存在。
                // 这时绝不能退回稀有度底图——那是图库的图，和这个词毫无关系，
                // 会让人以为「词是 integral、画的是走廊」。留空纸，等运行时生图。
                if (img.getAttribute('src')?.startsWith('/cards/art/')) {
                  img.dataset.fallback = 'missing';
                  img.style.visibility = 'hidden';
                  return;
                }
                img.dataset.fallback = '1';
                img.src = FALLBACK_ART[rarity];
              }}
            />
          ) : (
            <span className="cr-art-empty" />
          )}
        </div>
        <div className="cr-meta">
          <div className="cr-zh">{mainZh}</div>
          {en ? <div className="cr-en">{en}</div> : null}
          {pos ? <div className="cr-pos">{pos}</div> : null}
        </div>
      </div>
    </div>
  );
}
