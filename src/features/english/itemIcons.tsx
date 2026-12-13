/* 道具图标：和纸淡彩线稿。
 * 依据单词（英文/中文关键词）映射到一张内置 SVG，画在 32×32 视口里。
 * 拿不到具体图形时退到 default（一页纸/墨点），后续可换成真图：
 * 只要把对应槽位换成 <img src=...> 即可，调用方不用改。
 */
import type { JSX } from 'react';
import type { ItemQuality } from './garden';

const INK = '#5f4b38';
const WASH = '#e8dcc6'; // 纸/木
const LEAF = '#b7c39a'; // 植物
const WATER = '#b6c9cf'; // 水/瓷
const METAL = '#cbc2ae'; // 金属
const CLOTH = '#dcc3b4'; // 布料/皮
const FLOWER = '#e7c3c6'; // 花

type Key =
  | 'desk' | 'chair' | 'lamp' | 'book' | 'pen' | 'cup' | 'bottle' | 'key' | 'clock'
  | 'bell' | 'feather' | 'leaf' | 'flower' | 'stone' | 'shell' | 'rope' | 'box'
  | 'basket' | 'hat' | 'shoe' | 'umbrella' | 'fish' | 'cat' | 'window' | 'default';

const S = { stroke: INK, strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

const ICONS: Record<Key, JSX.Element> = {
  desk: (
    <g {...S}>
      <rect x="5" y="11" width="22" height="3.4" rx="1.2" fill={WASH} />
      <path d="M8 14.4V25M24 14.4V25" />
      <path d="M8 20h16" opacity=".45" />
    </g>
  ),
  chair: (
    <g {...S}>
      <path d="M10 6v12h12" fill="none" />
      <rect x="9" y="16" width="14" height="3" rx="1.2" fill={WASH} />
      <path d="M11 19v7M21 19v7" />
    </g>
  ),
  lamp: (
    <g {...S}>
      <path d="M16 5v3" />
      <path d="M12 8h8l3.2 9H8.8z" fill={WASH} />
      <path d="M16 17v7" />
      <path d="M12 25h8" />
      <path d="M16 19v3" opacity=".5" />
    </g>
  ),
  book: (
    <g {...S}>
      <path d="M6 9c3-1.4 5.4-1.4 8 0v15c-2.6-1.4-5-1.4-8 0z" fill={WASH} />
      <path d="M26 9c-3-1.4-5.4-1.4-8 0v15c2.6-1.4 5-1.4 8 0z" fill="#efe3cc" />
      <path d="M10 12.5h6M10 16h6" opacity=".45" />
    </g>
  ),
  pen: (
    <g {...S}>
      <path d="M9.5 22.5l1.6-4.6 8.6-8.6 3.3 3.3-8.6 8.6-4.9 1.3z" fill={WASH} />
      <path d="M18 11l3.3 3.3" />
      <path d="M9.5 22.5l2.2-.6" />
    </g>
  ),
  cup: (
    <g {...S}>
      <path d="M9 12h12v7a6 6 0 0 1-12 0z" fill={WATER} />
      <path d="M21 14h2.6a3 3 0 0 1 0 6H21" />
      <path d="M13 6.5v3M17 6.5v3" opacity=".5" />
    </g>
  ),
  bottle: (
    <g {...S}>
      <path d="M13 6h6v4l2 3v12H11V13l2-3z" fill={WATER} />
      <path d="M11 16h10" opacity=".5" />
      <rect x="13" y="4" width="6" height="2.6" rx="1" fill={WASH} />
    </g>
  ),
  key: (
    <g {...S}>
      <circle cx="11" cy="16" r="4.6" fill={METAL} />
      <path d="M15.6 16H26M22.5 16v4M25.5 16v3" />
    </g>
  ),
  clock: (
    <g {...S}>
      <circle cx="16" cy="16" r="9" fill={WASH} />
      <path d="M16 10.5V16l3.6 2.4" />
      <path d="M16 5.5V6M26.5 16h-.5M5.5 16H6" opacity=".5" />
    </g>
  ),
  bell: (
    <g {...S}>
      <path d="M16 6v2" />
      <path d="M9 21c1.6-2 1.6-4.2 1.6-6.4a5.4 5.4 0 0 1 10.8 0c0 2.2 0 4.4 1.6 6.4z" fill={METAL} />
      <path d="M14 24a2 2 0 0 0 4 0" />
    </g>
  ),
  feather: (
    <g {...S}>
      <path d="M24 8c-6 .2-11 5-11 11L11 24l5-2c6 0 10.8-5 8-14z" fill={WASH} />
      <path d="M12 22l12-12" />
      <path d="M15.5 17.5l3.5 1M18 15l3.5 1" opacity=".45" />
    </g>
  ),
  leaf: (
    <g {...S}>
      <path d="M24.5 7.5c-10 0-16.5 6-16.5 14 0 1.6.9 2.6 2.2 2.6 8 0 14.3-6.2 14.3-16.6z" fill={LEAF} />
      <path d="M10 24C14 18 18.5 13.5 23 9.5" />
    </g>
  ),
  flower: (
    <g {...S}>
      <circle cx="16" cy="11" r="3.6" fill={FLOWER} />
      <circle cx="21" cy="14.4" r="3.6" fill={FLOWER} />
      <circle cx="19" cy="20.4" r="3.6" fill={FLOWER} />
      <circle cx="13" cy="20.4" r="3.6" fill={FLOWER} />
      <circle cx="11" cy="14.4" r="3.6" fill={FLOWER} />
      <circle cx="16" cy="16" r="2.2" fill="#e6cf92" />
    </g>
  ),
  stone: (
    <g {...S}>
      <path d="M7.5 21.5c0-5 3.8-9 9-9s8.5 3 8.5 7-3.4 6-9 6-8.5-1-8.5-4z" fill={METAL} />
      <path d="M11 17.5c1.5-2 3.4-3 5.6-3" opacity=".45" />
    </g>
  ),
  shell: (
    <g {...S}>
      <path d="M16 25.5c-6.2 0-9.5-4.2-9.5-8.4C6.5 11.6 10.8 7 16 7s9.5 4.6 9.5 10.1c0 4.2-3.3 8.4-9.5 8.4z" fill={CLOTH} />
      <path d="M16 25.5L10.5 9.5M16 25.5V7.5M16 25.5l5.5-16" opacity=".6" />
    </g>
  ),
  rope: (
    <g {...S} fill="none">
      <ellipse cx="16" cy="16" rx="9" ry="7" strokeWidth="3.2" opacity=".85" />
      <ellipse cx="16" cy="16" rx="9" ry="7" strokeWidth="1" opacity=".4" />
      <path d="M23 20l3 3" strokeWidth="1.6" />
    </g>
  ),
  box: (
    <g {...S}>
      <rect x="6" y="10" width="20" height="3.4" rx="1" fill={WASH} />
      <path d="M7 13.4h18V25H7z" fill="#efe3cc" />
      <path d="M16 13.4V25" opacity=".5" />
      <rect x="13.5" y="17" width="5" height="3" rx=".8" fill={METAL} />
    </g>
  ),
  basket: (
    <g {...S}>
      <path d="M8 14h16l-2 10.5H10z" fill={WASH} />
      <path d="M12 14a4 4 0 0 1 8 0" fill="none" />
      <path d="M12 17v5M16 17v5M20 17v5" opacity=".4" />
    </g>
  ),
  hat: (
    <g {...S}>
      <path d="M11.5 21.5c0-7.5 1.8-11 4.5-11s4.5 3.5 4.5 11" fill={CLOTH} />
      <path d="M8 21.5h16" strokeWidth="3" />
      <path d="M10 17.5h12" opacity=".45" />
    </g>
  ),
  shoe: (
    <g {...S}>
      <path d="M7 22.5h13.5c3 0 5.5-2 5.5-4.2 0-1.2-1-1.9-2.8-1.9h-3.3l-4-3.4H9v4l-2 1.2z" fill={CLOTH} />
      <path d="M9.5 17.5h6" opacity=".5" />
    </g>
  ),
  umbrella: (
    <g {...S}>
      <path d="M5.5 17a10.5 10.5 0 0 1 21 0z" fill={WATER} />
      <path d="M16 17v8.5a3 3 0 0 0 5.2 0" fill="none" />
      <path d="M16 6.5V17" opacity=".4" />
    </g>
  ),
  fish: (
    <g {...S}>
      <path d="M25.5 16c-4-4.2-9.4-5.2-13.4-3-2 1-3 2-3 3s1 2 3 3c4 2.2 9.4 1.2 13.4-3z" fill={WATER} />
      <path d="M9.1 16L5 12.2v7.6z" fill={WASH} />
      <circle cx="21.6" cy="15" r=".9" fill={INK} stroke="none" />
    </g>
  ),
  cat: (
    <g {...S}>
      <path d="M9.8 9.5l1 4.4c-1 1-1.4 2-1.4 3.2 0 4.2 3 7.2 6.6 7.2s6.6-3 6.6-7.2c0-1.2-.4-2.2-1.4-3.2l1-4.4-3.4 2.2c-.8-.4-1.8-.6-2.8-.6s-2 .2-2.8.6z" fill={WASH} />
      <circle cx="13.4" cy="16" r=".9" fill={INK} stroke="none" />
      <circle cx="18.6" cy="16" r=".9" fill={INK} stroke="none" />
      <path d="M15.2 19.2h1.6" opacity=".6" />
    </g>
  ),
  window: (
    <g {...S}>
      <rect x="7.5" y="5.5" width="17" height="20" rx="1.5" fill={WATER} fillOpacity=".5" />
      <path d="M16 5.5v20M7.5 15.5h17" />
    </g>
  ),
  default: (
    <g {...S}>
      <path d="M10 6h9l4 4v16H10z" fill={WASH} />
      <path d="M19 6v4h4" fill="none" />
      <path d="M13 14h7M13 18h7M13 22h4" opacity=".5" />
    </g>
  ),
};

const RULES: Array<[Key, string[]]> = [
  ['desk', ['desk', 'table', 'written', '书桌', '桌子', '课桌']],
  ['chair', ['chair', 'stool', 'bench', '椅', '凳']],
  ['lamp', ['lamp', 'lantern', 'candle', 'light', '灯', '烛']],
  ['book', ['book', 'notebook', 'dictionary', 'diary', 'journal', '书', '本', '册']],
  ['pen', ['pen', 'pencil', 'brush', 'ink', 'write', '笔', '墨']],
  ['cup', ['cup', 'mug', 'tea', 'coffee', 'bowl', '杯', '茶', '碗']],
  ['bottle', ['bottle', 'jar', 'flask', 'vase', '瓶', '罐', '壶']],
  ['key', ['key', 'lock', '钥匙', '锁']],
  ['clock', ['clock', 'watch', 'timer', '钟', '表']],
  ['bell', ['bell', 'chime', '铃', '钟']],
  ['feather', ['feather', 'quill', 'wing', '羽', '翅']],
  ['leaf', ['leaf', 'plant', 'tree', 'grass', 'herb', 'seed', '叶', '草', '树', '苗']],
  ['flower', ['flower', 'blossom', 'rose', 'petal', '花', '瓣']],
  ['stone', ['stone', 'rock', 'pebble', 'brick', '石', '砖']],
  ['shell', ['shell', 'snail', 'clam', '壳']],
  ['rope', ['rope', 'string', 'thread', 'wire', '绳', '线']],
  ['box', ['box', 'chest', 'case', 'drawer', '箱', '盒', '抽屉']],
  ['basket', ['basket', 'bag', 'basket', '篮', '篓']],
  ['hat', ['hat', 'cap', 'hood', '帽']],
  ['shoe', ['shoe', 'boot', 'sock', 'slipper', '鞋', '靴', '袜']],
  ['umbrella', ['umbrella', 'rain', '伞']],
  ['fish', [
    'fish', 'carp', 'trout', 'seal', 'whale', 'dolphin', 'otter', 'beaver', 'penguin',
    'turtle', 'octopus', 'crab', 'shrimp', 'eel', 'koi', 'bass', 'salmon', 'tuna',
    'pearl', 'coral', '海豹', '鲸', '鱼', '贝', '螺', '蟹', '虾',
  ]],
  ['cat', ['cat', 'kitten', 'dog', 'rabbit', 'fox', '猫', '狗', '兔', '狐']],
  ['window', ['window', 'door', 'gate', '窗', '门']],
];

export function iconKeyFor(word: string): Key {
  const w = (word || '').toLowerCase();
  for (const [key, needles] of RULES) {
    for (const n of needles) {
      if (w.includes(n)) return key;
    }
  }
  /* 认不出来的词不再给一张空白纸（截图里像「图没加载」），统一用鱼兜底 */
  return 'fish';
}

export function ItemIcon({
  word,
  art,
  className,
  quality,
}: {
  word: string;
  /** 收获后由 AI 按这个词现画的道具图（320px webp data URL）；有图就优先用它 */
  art?: string;
  className?: string;
  quality?: ItemQuality;
}) {
  if (art) {
    return (
      <img
        className={className ?? 'item-icon'}
        src={art}
        alt=""
        draggable={false}
        data-quality={quality}
      />
    );
  }
  const gilded = quality === 'rare' || quality === 'precious';
  return (
    <svg
      className={className ?? 'item-icon'}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      data-quality={quality}
    >
      {/* 描金轮廓：垫在原图下面，让金色从墨线外侧露出来（真的「描过一遍金」） */}
      {gilded ? (
        <g className="item-halo" aria-hidden="true">
          {ICONS[iconKeyFor(word)]}
        </g>
      ) : null}
      {ICONS[iconKeyFor(word)]}
      {/* 描金层：只有珍品以上才画。不是换图，是在同一件东西上加一道箔光和几粒金屑 */}
      {gilded ? (
        <g
          className="item-gild"
          fill="none"
          stroke="#b3925a"
          strokeWidth={quality === 'precious' ? 0.85 : 0.7}
          strokeLinecap="round"
          opacity={quality === 'precious' ? 0.95 : 0.75}
        >
          <path d="M6.6 28.6h18.8" />
          {quality === 'precious' ? (
            <>
              <circle cx="8.6" cy="26.9" r="0.85" fill="#b3925a" stroke="none" />
              <circle cx="20.4" cy="26.5" r="0.5" fill="#b3925a" stroke="none" />
              <circle cx="23.4" cy="27.4" r="0.65" fill="#b3925a" stroke="none" />
            </>
          ) : null}
        </g>
      ) : null}
    </svg>
  );
}
