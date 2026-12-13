/**
 * 词库（题库）真源
 *
 * 数据来自 ECDICT（skywind3000/ECDICT，MIT）按考试 tag 过滤：
 *   gk → 高中、cet4 → 四级、cet6 → 六级、ky → 考研、ielts → 雅思
 * 每库按 BNC 词频取前 1500 个最常用的词；词组表另建（443 条常用短语/搭配）。
 *
 * 钓鱼出题只从这里取词：**题库选哪个库，钓上来的就是哪个库的词**。
 * 想换/扩词库只改 `src/data/wordbanks/*.json`，代码不用动。
 */
import highRaw from '../data/wordbanks/high.json';
import cet4Raw from '../data/wordbanks/cet4.json';
import cet6Raw from '../data/wordbanks/cet6.json';
import kaoyanRaw from '../data/wordbanks/kaoyan.json';
import ieltsRaw from '../data/wordbanks/ielts.json';
import phraseRaw from '../data/wordbanks/phrase.json';

export type BankKey = 'high' | 'cet4' | 'cet6' | 'kaoyan' | 'ielts' | 'phrase';

export type BankWord = {
  en: string;
  zh: string;
  /** 词组没有音标，可能是空串 */
  phonetic: string;
  bank: BankKey;
};

export type BankMeta = {
  key: BankKey;
  label: string;
  kind: 'word' | 'phrase';
};

/** JSON 里每条是 [英文, 音标, 中文] */
type RawRow = [string, string, string];

const RAW: Record<BankKey, RawRow[]> = {
  high: highRaw as RawRow[],
  cet4: cet4Raw as RawRow[],
  cet6: cet6Raw as RawRow[],
  kaoyan: kaoyanRaw as RawRow[],
  ielts: ieltsRaw as RawRow[],
  phrase: phraseRaw as RawRow[],
};

export const BANKS: BankMeta[] = [
  { key: 'high', label: '高中', kind: 'word' },
  { key: 'cet4', label: '四级', kind: 'word' },
  { key: 'cet6', label: '六级', kind: 'word' },
  { key: 'kaoyan', label: '考研', kind: 'word' },
  { key: 'ielts', label: '雅思', kind: 'word' },
  { key: 'phrase', label: '词组', kind: 'phrase' },
];

const STORE_KEY = 'cleo.wordbank.v1';
const CACHE = new Map<BankKey, BankWord[]>();

/** 取某个词库的全部词（构建一次，后续复用） */
export function bankWords(bank: BankKey): BankWord[] {
  let list = CACHE.get(bank);
  if (!list) {
    list = (RAW[bank] ?? []).map(([en, phonetic, zh]) => ({
      en,
      zh,
      phonetic: phonetic ?? '',
      bank,
    }));
    CACHE.set(bank, list);
  }
  return list;
}

export function bankCount(bank: BankKey): number {
  return bankWords(bank).length;
}

export function bankMeta(bank: BankKey): BankMeta {
  return BANKS.find((one) => one.key === bank) ?? BANKS[1];
}

export function isPhraseBank(bank: BankKey): boolean {
  return bank === 'phrase';
}

/** 当前选中的词库（钓鱼面板顶部切换，存在 localStorage） */
export function loadBankKey(): BankKey {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved && BANKS.some((one) => one.key === saved)) return saved as BankKey;
  } catch {
    /* 隐私模式读不到就退回默认 */
  }
  return 'cet4';
}

export function saveBankKey(bank: BankKey): void {
  try {
    localStorage.setItem(STORE_KEY, bank);
  } catch {
    /* 存不了也不影响本次游玩 */
  }
}
