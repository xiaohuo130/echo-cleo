import { useState } from 'react';
import { LayeredCard } from './LayeredCard';
import type { WordCard } from '../../types';

type CardShelfProps = {
  cards: WordCard[];
  canDraw: boolean;
  /** 按钮文案由 App 决定（还差几件 / 今日还能抽几次 / 已抽完） */
  drawLabel: string;
  onDraw: () => void;
};

/** 首期只做两个场景，但结构上是数据驱动：加场景只需往这里加一条 */
const SCENES = [
  { id: 'home', name: '小屋', hint: '还没摆东西' },
  { id: 'garden', name: '花园', hint: '还没种东西' },
];

/**
 * 卡册为空时的样张：四档各一张，把工艺差别摆出来。抽到第一张真卡后自动让位。
 *
 * 数据按卡面的三行结构写：zh 中文主名 / word 英文副标 / pos + enDef 合成最下面那行。
 * 注意 word 一定是英文词——卡面上中文是主名，英文只做小体副标。
 */
const SAMPLES: WordCard[] = [
  {
    id: 'sample-n',
    word: 'pocket watch',
    phonetic: '',
    pos: '名',
    enDef: '可随身携带的小表',
    example: '',
    exampleZh: '',
    zh: '怀表',
    rarity: 'N',
    stage: 'seed',
    waterCount: 0,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: 0,
    artSrc: '/cards/ink/n.jpg',
  },
  {
    id: 'sample-r',
    word: 'desk lamp',
    phonetic: '',
    pos: '名',
    enDef: '看书时照亮桌面的灯',
    example: '',
    exampleZh: '',
    zh: '台灯',
    rarity: 'R',
    stage: 'sprout',
    waterCount: 0,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: 0,
    artSrc: '/cards/ink/r.jpg',
  },
  {
    id: 'sample-sr',
    word: 'corridor',
    phonetic: '',
    pos: '名',
    enDef: '两侧有柱的长廊',
    example: '',
    exampleZh: '',
    zh: '回廊',
    rarity: 'SR',
    stage: 'bud',
    waterCount: 0,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: 0,
    artSrc: '/cards/ink/sr.jpg',
  },
  {
    id: 'sample-ssr',
    word: 'first snow',
    phonetic: '',
    pos: '名',
    enDef: '入冬后的第一场雪',
    example: '',
    exampleZh: '',
    zh: '初雪',
    rarity: 'SSR',
    stage: 'bloom',
    waterCount: 0,
    lastWateredAt: null,
    nextReviewAt: null,
    createdAt: 0,
    artSrc: '/cards/ink/ssr.jpg',
  },
];

/** 词性 + 释义拼成卡面第三行；两者都空就返回 undefined，那一行不占位 */
function metaLine(card: WordCard): string | undefined {
  const parts = [card.pos, card.enDef].map((item) => (item ?? '').trim()).filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

export function CardShelf({ cards, canDraw, drawLabel, onDraw }: CardShelfProps) {
  const [sceneId, setSceneId] = useState(SCENES[0].id);
  const scene = SCENES.find((item) => item.id === sceneId) ?? SCENES[0];

  /** 最近抽到的 4 张，新的在前 */
  const shown = cards.length > 0 ? cards.slice(-4).reverse() : SAMPLES;

  return (
    <section className="cleo-panel shelf-panel" aria-label="卡牌与家园">
      <header className="shelf-head">
        <h2 className="shelf-title">卡牌</h2>
        <span className="shelf-count">{cards.length} 张</span>
      </header>

      <button className="shelf-draw" type="button" disabled={!canDraw} onClick={onDraw}>
        {drawLabel}
      </button>

      <div className="shelf-samples" aria-label={cards.length > 0 ? '最近抽到的卡' : '卡面样张'}>
        {shown.map((card) => (
          <LayeredCard
            key={card.id}
            rarity={card.rarity}
            zh={card.zh}
            en={card.word}
            pos={metaLine(card)}
            stage={card.stage}
            artSrc={card.artSrc}
          />
        ))}
      </div>
      <p className="shelf-hint">
        {cards.length > 0
          ? `已收 ${cards.length} 张。抽到的卡只是种子，去英语角浇水才会开花。`
          : '还没抽到卡。上面四张是四档样张：光落在框上是 R，落在画上是 SR，整张铺满无框就是 SSR。'}
      </p>

      <div className="shelf-tabs" role="tablist" aria-label="家园场景">
        {SCENES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === sceneId}
            className={item.id === sceneId ? 'shelf-tab shelf-tab-active' : 'shelf-tab'}
            onClick={() => setSceneId(item.id)}
          >
            {item.name}
          </button>
        ))}
      </div>

      <div className="shelf-scene">
        <div className="shelf-grid">
          {Array.from({ length: 6 }, (_, index) => (
            <span key={index} className="shelf-slot" />
          ))}
        </div>
        <p className="shelf-note">
          {scene.name}：{scene.hint}。学完的卡会变成物品，落在这里。
        </p>
      </div>
    </section>
  );
}
