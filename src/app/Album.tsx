import { useEffect, useMemo, useRef, useState } from 'react';
import type { Rarity, WordCard } from '../types';
import { LayeredCard } from '../features/cards/LayeredCard';
import { loadCards } from '../lib/draw';
import { DECK, RARITY_ORDER, cardMetaLine } from './deck';

/**
 * 卡册 —— 结构照 docs/设计/home-v2/index.html 的 #album 搬，翻页是一本书。
 *
 * 卡面不再是「框和字都烧进图里的成品图」，而是：
 *   ink/*.jpg 只放插画（图内无字）→ .cr-card 的工艺层按 data-rarity 加框、加箔、加字。
 *
 * 数据来自真实卡册 `cleo.cards.v1`（抽卡写进去的那份）。
 *
 * 重要：**卡册没有卡位上限**。卡有多少，册子就有多少页：
 *   按稀有度从高到低、同档按拿到的时间排，然后每 8 张摊成一跨页（左右各 4）。
 *   8 张 SSR + 20 张 N 就是 28 张、4 页，一张不少、也不会有「只能放 2 张 SSR」这种事。
 *   只有整本一张卡都没有时，才显示一页空位当引导。
 *
 * 翻页：书两侧的 ‹ ›、键盘 ← →、在书上左右拖。
 * 交互：点缩略卡 → 原尺寸预览 → 再点一下翻面看释义 → ← → 换卡 / Esc 退出。
 * 调试：?album=1&page=N 直达某页；?album=1&demo=1 用演示卡（8 张 SSR + 20 张 N）看满册效果。
 */
type Props = {
  onClose: () => void;
  /** 从主页点某张卡进来时，直接张开那一张 */
  initialCardId?: string;
};

/** 一跨页放几张卡：左右两页各 4 张，排成 2 × 2 */
/**
 * 这张卡该拿哪张图去渲染。
 *
 * 旧数据里（2026-11-20 之前的抽卡）生图失败会退回 /cards/ink/*.jpg —— 那张是
 * 按稀有度共用的图库底图，和这个词没有关系（「猫」会显示成书架）。这类路径
 * 一律当作「还没画」：卡面留空纸，而不是把图库图当成这张卡的插画。
 * 运行时现画的图是 data: URL 或 /cards/art/ 下的词专属图，正常显示。
 */
function artOf(card: WordCard): string {
  const src = card.artSrc ?? '';
  if (src.startsWith('/cards/ink/')) return '';
  return src;
}

const CARDS_PER_SPREAD = 8;
const CARDS_PER_PAGE = CARDS_PER_SPREAD / 2;

/** 演示卡：验证「卡多到几十张」时的排版，不写进 localStorage */
function buildDemoCards(): WordCard[] {
  const base = (rarity: Rarity) => DECK.find((card) => card.rarity === rarity) ?? DECK[0];
  const make = (rarity: Rarity, index: number): WordCard => {
    const seed = base(rarity);
    const no = index + 1;
    return {
      ...seed,
      id: `demo-${rarity}-${no}`,
      word: `${rarity.toLowerCase()}-${no}`,
      zh: `${rarity} 演示 ${no}`,
      createdAt: index,
    };
  };
  return [
    ...Array.from({ length: 8 }, (_, index) => make('SSR', index)),
    ...Array.from({ length: 20 }, (_, index) => make('N', index)),
  ];
}

/** 排序：稀有度从高到低，同档按拿到的时间（没有时间就按数组顺序） */
function orderCards(cards: WordCard[]): WordCard[] {
  return cards
    .map((card, index) => ({ card, index }))
    .sort((left, right) => {
      const rank =
        RARITY_ORDER.indexOf(left.card.rarity) - RARITY_ORDER.indexOf(right.card.rarity);
      if (rank !== 0) return rank;
      const byTime = (left.card.createdAt ?? 0) - (right.card.createdAt ?? 0);
      return byTime !== 0 ? byTime : left.index - right.index;
    })
    .map((item) => item.card);
}

export default function Album({ onClose, initialCardId }: Props) {
  /** 真实卡册（抽卡写入 cleo.cards.v1）；?demo=1 时用演示卡 */
  const [cards] = useState<WordCard[]>(() => {
    if (/[?&]demo=1/.test(location.href)) return buildDemoCards();
    return loadCards().cards;
  });

  const ordered = useMemo(() => orderCards(cards), [cards]);
  const pageCount = Math.max(1, Math.ceil(ordered.length / CARDS_PER_SPREAD));

  /** 当前翻到第几跨页（0 起）；`?album=1&page=2` 可直接翻到某页 */
  const [page, setPage] = useState(() => {
    const hit = /[?&]page=(\d+)/.exec(location.href);
    if (!hit) return 0;
    return Math.max(0, Number(hit[1]) - 1);
  });
  /** 这一页是怎么翻过来的，决定播放哪段翻页动画 */
  const [turn, setTurn] = useState<'next' | 'prev' | null>(null);
  /** 拖拽翻页：按下时的横坐标 */
  const dragFrom = useRef<number | null>(null);

  /**
   * 预览中的卡在 cards 里的下标；null = 没开预览。
   * 优先看调用方传的卡 id，其次支持 ?album=1&preview=0 直接张开某一张、&back=1 翻到背面。
   */
  const [viewer, setViewer] = useState<number | null>(() => {
    if (initialCardId) {
      const index = cards.findIndex((card) => card.id === initialCardId);
      if (index >= 0) return index;
    }
    const hit = /[?&]preview=(\d+)/.exec(location.href);
    return hit ? Math.min(Number(hit[1]), cards.length - 1) : null;
  });
  /** 预览里的卡是否翻到背面 */
  const [flipped, setFlipped] = useState(() => {
    const hasPreview = /[?&]preview=\d+/.test(location.href);
    return hasPreview && /[?&]back=1/.test(location.href);
  });

  const collected = cards.length;
  const empty = collected === 0;
  const active = viewer === null ? null : cards[viewer];

  /** 每档各有几张（副标题用） */
  const countByRarity = useMemo(() => {
    const map = new Map<Rarity, number>();
    for (const rarity of RARITY_ORDER) map.set(rarity, 0);
    for (const card of cards) map.set(card.rarity, (map.get(card.rarity) ?? 0) + 1);
    return map;
  }, [cards]);

  const spread = empty ? [] : ordered.slice(page * CARDS_PER_SPREAD, (page + 1) * CARDS_PER_SPREAD);
  const leftPage = spread.slice(0, CARDS_PER_PAGE);
  const rightPage = spread.slice(CARDS_PER_PAGE);

  /** 这一页上有哪些稀有度（每种几张），印在页码旁边 */
  const spreadRarities = RARITY_ORDER.map((rarity) => ({
    rarity,
    count: spread.filter((card) => card.rarity === rarity).length,
  })).filter((item) => item.count > 0);

  /** 某个稀有度第一次出现在第几页（没有这种卡就返回 null） */
  const firstPageOf = (rarity: Rarity): number | null => {
    const index = ordered.findIndex((card) => card.rarity === rarity);
    return index < 0 ? null : Math.floor(index / CARDS_PER_SPREAD);
  };

  const turnPage = (step: 1 | -1) => {
    setPage((prev) => {
      const next = Math.min(pageCount - 1, Math.max(0, prev + step));
      if (next !== prev) setTurn(step === 1 ? 'next' : 'prev');
      return next;
    });
  };

  /** 打开某张卡的预览 */
  const openCard = (card: WordCard) => {
    setFlipped(false);
    const index = cards.findIndex((item) => item.id === card.id);
    if (index >= 0) setViewer(index);
  };

  // 预览打开时接管键盘：← → 换卡、空格翻面、Esc 逐层退出
  useEffect(() => {
    if (viewer === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (flipped) setFlipped(false);
        else setViewer(null);
        return;
      }
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        setFlipped((prev) => !prev);
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const step = event.key === 'ArrowRight' ? 1 : -1;
        setFlipped(false);
        setViewer((prev) => (prev === null ? prev : (prev + step + cards.length) % cards.length));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewer, flipped, cards.length]);

  // 没开预览时：← → 翻页、Esc 关卡册（预览里的 Esc 由上面那个监听负责逐层退）
  useEffect(() => {
    if (viewer !== null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') turnPage(1);
      if (event.key === 'ArrowLeft') turnPage(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const renderCard = (card: WordCard) => (
    <figure
      key={card.id}
      className="album-slot-card"
      onClick={() => openCard(card)}
      role="button"
      tabIndex={0}
      aria-label={`查看 ${card.zh}`}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openCard(card);
        }
      }}
    >
      <LayeredCard
        rarity={card.rarity}
        zh={card.zh}
        en={card.word}
        pos={cardMetaLine(card)}
        stage={card.stage}
        artSrc={artOf(card)}
      />
    </figure>
  );

  return (
    <div
      className="overlay open"
      role="presentation"
      // 点遮罩空白处关卡册；点面板内部不关（target 不是遮罩本身）
      onClick={(event) => {
        if (event.target === event.currentTarget && viewer === null) onClose();
      }}
    >
      <div className="panel album-panel">
        <button className="x" type="button" onClick={onClose} aria-label="关闭卡册">
          ×
        </button>
        <h3>卡 册</h3>
        <div className="sub">
          已 收 {collected} 张 · 共 {pageCount} 页
        </div>
        {empty ? null : (
          <div className="album-counts">
            {RARITY_ORDER.map((rarity) => {
              const target = firstPageOf(rarity);
              return (
                <button
                  key={rarity}
                  type="button"
                  className={`album-tab${target === page ? ' on' : ''}`}
                  disabled={target === null}
                  // 页签：点了直接翻到这种稀有度第一次出现的那一页
                  onClick={() => {
                    if (target === null || target === page) return;
                    setTurn(target > page ? 'next' : 'prev');
                    setPage(target);
                  }}
                  title={target === null ? `还没有 ${rarity}` : `翻到 ${rarity} 第 ${target + 1} 页`}
                >
                  {rarity} {countByRarity.get(rarity) ?? 0}
                </button>
              );
            })}
          </div>
        )}

        <div
          className="album-book"
          onPointerDown={(event) => {
            dragFrom.current = event.clientX;
          }}
          onPointerUp={(event) => {
            if (dragFrom.current === null) return;
            const delta = event.clientX - dragFrom.current;
            dragFrom.current = null;
            if (Math.abs(delta) < 56) return;
            turnPage(delta < 0 ? 1 : -1);
          }}
          onPointerLeave={() => {
            dragFrom.current = null;
          }}
        >
          {page > 0 ? (
            <button
              className="album-turn album-turn-prev"
              type="button"
              onClick={() => turnPage(-1)}
              aria-label="上一页"
            >
              ‹
            </button>
          ) : null}

          <div className={`album-sheet${turn ? ` turn-${turn}` : ''}`} key={page}>
            <div className="album-page">
              {leftPage.map(renderCard)}
              {empty
                ? null
                : Array.from({ length: CARDS_PER_PAGE - leftPage.length }, (_, index) => (
                    <div
                      className="album-slot album-slot-blank"
                      key={`empty-l-${page}-${index}`}
                      aria-hidden="true"
                    />
                  ))}
            </div>
            <div className="album-page">
              {rightPage.map(renderCard)}
              {empty
                ? null
                : Array.from({ length: CARDS_PER_PAGE - rightPage.length }, (_, index) => (
                    <div
                      className="album-slot album-slot-blank"
                      key={`empty-r-${page}-${index}`}
                      aria-hidden="true"
                    />
                  ))}
            </div>
          </div>

          {page < pageCount - 1 ? (
            <button
              className="album-turn album-turn-next"
              type="button"
              onClick={() => turnPage(1)}
              aria-label="下一页"
            >
              ›
            </button>
          ) : null}

          {empty ? (
            <div className="album-empty">
              <p>还没有卡。</p>
              <p>完成三件今日任务，点底部的「今日卡」抽第一张。</p>
            </div>
          ) : null}
        </div>

        <div className="album-book-meta">
          <span>
            第 {page + 1} / {pageCount} 页
          </span>
          {spreadRarities.length > 0 ? (
            <span className="album-book-tip">
              本页 {spreadRarities.map((item) => `${item.rarity} ${item.count}`).join(' · ')}
            </span>
          ) : null}
          {pageCount > 1 ? <span className="album-book-tip">点两侧箭头或左右拖动翻页</span> : null}
        </div>

        <p className="album-note">
          {empty
            ? '卡册没有容量上限：抽到多少张，册子就有多少页。'
            : '点卡片放大看工艺；放大后再点一下翻面看释义。← → 换卡，Esc 退出。'}
        </p>

        {active ? (
          <div
            className="album-viewer album-viewer-solid"
            role="dialog"
            aria-label={`${active.zh} 详情`}
            onClick={() => setViewer(null)}
          >
            <div className="album-viewer-hint">
              第 {(viewer ?? 0) + 1} / {cards.length} 张 · 点卡翻面 · Esc 退出
            </div>
            <div
              className={flipped ? 'album-flip flipped' : 'album-flip'}
              onClick={(event) => {
                event.stopPropagation();
                setFlipped((prev) => !prev);
              }}
            >
              <div className="album-face front">
                <LayeredCard
                  rarity={active.rarity}
                  zh={active.zh}
                  en={active.word}
                  pos={cardMetaLine(active)}
                  stage={active.stage}
                  artSrc={artOf(active)}
                />
              </div>
              <div className="album-face back">
                <div className="album-back-inner">
                  <div className="album-back-rarity">{active.rarity}</div>
                  <div className="album-back-word">{active.word}</div>
                  {active.phonetic ? <div className="album-back-phonetic">{active.phonetic}</div> : null}
                  <div className="album-back-def">{active.enDef}</div>
                  {active.example ? (
                    <>
                      <div className="album-back-example">{active.example}</div>
                      <div className="album-back-example-zh">{active.exampleZh}</div>
                    </>
                  ) : null}
                  <div className="album-back-meta">
                    <span>{active.stage}</span>
                    <span>浇水 {active.waterCount} 次</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="album-viewer-nav">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setFlipped(false);
                  setViewer((prev) => (prev === null ? prev : (prev - 1 + cards.length) % cards.length));
                }}
                aria-label="上一张"
              >
                ←
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setFlipped(false);
                  setViewer((prev) => (prev === null ? prev : (prev + 1) % cards.length));
                }}
                aria-label="下一张"
              >
                →
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
