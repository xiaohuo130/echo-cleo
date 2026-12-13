/**
 * 个人资料页的真实数字。
 *
 * 之前这几处是写死的：第 42 天 / 今日 3 / 9 格 / 12 藏卡 / 86 已掌握 / 5 连续天数，
 * 看着像数据，其实谁都没接 —— 用户一眼看出来「怎么都是静态的」。
 * 这里统一从本机已存的数据算：卡册、复习队列、手账连续天数、田垄格数。
 */
import { loadCards } from '../lib/draw';
import { loadArchive, loadTasks, streakDays } from '../lib/taskStore';
import { loadQueue } from './reviewQueue';
import { fieldSizeOf, gardenCards } from '../features/english/garden';

const FIRST_KEY = 'cleo.firstday.v1';

export type ProfileStats = {
  /** 从第一次打开到今天，第几天（>=1） */
  dayNo: number;
  /** 卡册里的卡数 */
  cards: number;
  /** 复习队列里已经升到第 4 档及以上的词数 */
  mastered: number;
  /** 连续记手账的天数 */
  streak: number;
  /** 田里在长的卡数 */
  planted: number;
  /** 田垄总格数（3×3=9 / 4×4=16 / 5×5=25） */
  slots: number;
};

function todayKey(): string {
  const d = new Date();
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** 第一次打开的日子；没有就记下今天 */
function firstDay(): string {
  try {
    const saved = localStorage.getItem(FIRST_KEY);
    if (saved && /^\d{4}-\d{2}-\d{2}$/.test(saved)) return saved;
    const today = todayKey();
    localStorage.setItem(FIRST_KEY, today);
    return today;
  } catch {
    return todayKey();
  }
}

export function readProfileStats(): ProfileStats {
  let cards = 0;
  let planted = 0;
  let slots = 9;
  let mastered = 0;
  let streak = 0;
  try {
    const store = loadCards();
    cards = store.cards.length;
    planted = gardenCards(store).length;
  } catch {
    /* 没数据就从 0 开始，不要让设置页打不开 */
  }
  try {
    slots = fieldSizeOf();
  } catch {
    /* 保持 9 */
  }
  try {
    mastered = loadQueue().filter((q) => q.step >= 4).length;
  } catch {
    /* 队列坏了当 0 */
  }
  try {
    streak = streakDays(loadTasks(), loadArchive());
  } catch {
    /* 同上 */
  }
  const start = new Date(`${firstDay()}T00:00:00`);
  const dayNo = Math.max(1, Math.floor((Date.now() - start.getTime()) / 86_400_000) + 1);
  return { dayNo, cards, mastered, streak, planted, slots };
}
