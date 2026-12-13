/**
 * 卡面插画：抽到哪个词，当场让模型画一张。
 *
 * 这里**不做「预生成图库」**——每抽到一张卡就发一次生图请求，
 * 同一个词下次抽到会是另一张画（这是产品要的「每次生成」）。
 * public/cards/art/w-<slug>.jpg 只作为接口没配 / 请求失败时的兜底，
 * 不让卡面开天窗。
 *
 * 画风铁律（docs/设计/画风标准-和纸淡彩.md）：
 * - 暖棕细线勾轮廓、低保和淡彩铺面、米色和纸底；
 * - 只画物件，**图内不许出现任何文字/字母/数字/水印/边框**——
 *   卡面的字是 CSS 叠上去的，画里再出字就重影了。
 */
import { generateImage } from './ai';

/** 和纸淡彩的统一画风描述，所有词共用，保证同一套卡看起来是一个世界 */
const STYLE =
  'Washi-tinted picture-book watercolor illustration, warm brown thin outlines, ' +
  'low saturation muted palette of olive, terracotta, sakura pink, grey-blue and cream, ' +
  'soft paper grain, large area of warm beige washi paper as background, ' +
  'simple centered composition with generous empty paper margins, calm quiet mood, ' +
  'absolutely no text, no letters, no numbers, no words, no watermark, no logo, no frame.';

/**
 * 每个词画什么：只描述物件本身 + 一点场景，不写词、不写中文。
 * 键必须与 CARD_POOL 的 word 完全一致（小写、空格变连字符）。
 */
const SUBJECTS: Record<string, string> = {
  desk: 'a small wooden writing desk with an open book and a pencil, seen from a slight angle',
  lamp: 'a small table lamp with a warm paper shade, glowing softly on a desk at dusk',
  seed: 'a single small seed resting in a little hollow of dark soil, two tiny green shoots beside it',
  cup: 'a round ceramic teacup with pale steam rising, on a woven mat',
  rain: 'thin rain falling over a quiet courtyard, ripples in a stone basin',
  window: 'a wooden window with light coming through, a potted plant on the sill',
  path: 'a narrow stepping-stone path curving through low grass toward a wooden gate',
  cat: 'a small orange tabby cat sitting quietly on a wooden veranda, tail wrapped around its paws',
  bread: 'a round loaf of freshly baked bread on a wooden board, one slice cut',
  note: 'a small folded paper note held by a wooden clip on a bulletin board',
  corridor: 'a long quiet wooden corridor with paper doors and soft daylight at the far end',
  bookshelf: 'a wooden bookshelf filled with old cloth-bound books, warm dim light',
  garden: 'a small walled garden with tomato plants and a watering can, morning light',
  kettle: 'a round iron kettle on a stove with gentle steam curling upward',
  lantern: 'a paper lantern hanging by a wooden gate, glowing warm at night',
  pillow: 'a soft cotton pillow on a folded quilt, morning sunlight across it',
  umbrella: 'a closed paper umbrella leaning against a wall beside a pair of shoes',
  'first-snow': 'the first snow of winter falling over a small stone lantern and bare branches',
  tide: 'gentle sea waves at the tide line on wet sand, foam spreading thin',
  echo: 'an empty tatami room with a single hanging bell, faint ripples in the air',
  compass: 'a small brass compass resting on an old paper map',
  firefly: 'a single firefly glowing above tall grass at night, soft golden light',
  starfall: 'many streaks of falling stars over a dark hillside and a tiny house window',
  homecoming: 'a warm lit doorway at dusk with a pair of shoes left outside, path leading home',
};

const slug = (word: string) => word.trim().toLowerCase().replace(/\s+/g, '-');

/**
 * 词 → 生图 prompt。
 * 没有预设画面的词（比如以后加的）退回「画这个词所指的物件」，
 * 只给英文词、不给中文，避免模型把字画进画面。
 */
export function wordArtPrompt(word: string, scene?: string): string {
  const subject =
    (scene && scene.trim()) ||
    (SUBJECTS[slug(word)] ??
    `a simple symbolic picture that shows the meaning of "${word}", one clear subject in the center, empty margins`);
  return `${subject}. ${STYLE}`;
}

/** 卡面显影的耐心上限：超过就当作失败，让界面给出「重画」而不是无限空白 */
export const ART_TIMEOUT_MS = 60_000;

/**
 * 现画一张卡面插画。
 * 成功返回 data URL；失败/超时返回 null（调用方显示「没画出来 · 重画」）。
 * 不抛异常：生图失败只影响这一张卡的画面，不能让抽卡流程崩。
 *
 * 为什么要自己再套一层超时：生图链内部的预算是 180s（可连试几个模型），
 * 玩家抽完卡盯着空白纸面等 3 分钟是没法接受的。这里 60s 到点就返回 null，
 * 底层请求仍在后台跑完（结果丢掉），界面先恢复成「可重画」。
 */
export async function generateWordArt(word: string, scene?: string): Promise<string | null> {
  const job = generateImage(wordArtPrompt(word, scene))
    .then((res) => res.dataUrl)
    .catch(() => null);
  let timer = 0;
  const timeout = new Promise<null>((resolve) => {
    timer = window.setTimeout(() => resolve(null), ART_TIMEOUT_MS);
  });
  try {
    return await Promise.race([job, timeout]);
  } finally {
    window.clearTimeout(timer);
  }
}
