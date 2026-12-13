/**
 * 整句汉译英练习（D51）—— 书桌复习里的一个专门功能，不是卡册、也不是田里的背单词。
 *
 * 流程：出一句中文（AI 现编，没配 AI 就用本地题库）→ 自己写成英文
 *      → 点「对照参考」看标准译文 + 关键词命中，不判对错、不打分。
 *
 * 为什么不在本地硬凑判分：翻译没有唯一答案，AI 判分既贵又不稳；
 * 复习的价值在「先自己写、再对照」，所以只做对照 + 关键词提示。
 */
import { chatJson } from '../lib/ai';

export type TranslationItem = {
  zh: string;
  en: string;
  /** ai = 本次现编；bank = 本地题库 */
  source: 'ai' | 'bank';
};

/** 本地题库：四级常见句型，撑住没配 AI / 断网的时候 */
const BANK: TranslationItem[] = [
  { zh: '他每天早上六点起床，然后去公园跑步。', en: 'He gets up at six every morning and then goes running in the park.', source: 'bank' },
  { zh: '这本书值得再读一遍。', en: 'This book is worth reading again.', source: 'bank' },
  { zh: '我花了两个小时才完成这份报告。', en: 'It took me two hours to finish the report.', source: 'bank' },
  { zh: '随着科技的发展，人们的生活变得越来越方便。', en: 'With the development of technology, people’s lives are becoming more and more convenient.', source: 'bank' },
  { zh: '我们应当重视环境保护。', en: 'We should pay attention to environmental protection.', source: 'bank' },
  { zh: '他因为生病没能来参加聚会。', en: 'He could not come to the party because he was ill.', source: 'bank' },
  { zh: '学一门新语言并不容易，但很有趣。', en: 'Learning a new language is not easy, but it is interesting.', source: 'bank' },
  { zh: '图书馆里禁止大声说话。', en: 'Talking loudly is not allowed in the library.', source: 'bank' },
  { zh: '直到昨天我才知道这件事。', en: 'It was not until yesterday that I learned about it.', source: 'bank' },
  { zh: '他建议我们早点出发，以免迟到。', en: 'He suggested that we should set off early so as not to be late.', source: 'bank' },
  { zh: '这座城市以其美丽的风景而闻名。', en: 'The city is famous for its beautiful scenery.', source: 'bank' },
  { zh: '我宁愿在家看书，也不愿出去逛街。', en: 'I would rather read at home than go shopping outside.', source: 'bank' },
  { zh: '请务必在周五之前把表格填好。', en: 'Please make sure to fill in the form before Friday.', source: 'bank' },
  { zh: '尽管下着大雨，他们还是按时到了。', en: 'Although it was raining heavily, they arrived on time.', source: 'bank' },
  { zh: '越来越多的人开始在网上购物。', en: 'More and more people are starting to shop online.', source: 'bank' },
  { zh: '这个问题太难了，我解不出来。', en: 'The problem is too difficult for me to solve.', source: 'bank' },
  { zh: '他不但会说英语，还会说法语。', en: 'He can speak not only English but also French.', source: 'bank' },
  { zh: '我们最好现在就去，否则会错过火车。', en: 'We had better go now, or we will miss the train.', source: 'bank' },
  { zh: '安静的环境有助于提高学习效率。', en: 'A quiet environment helps improve study efficiency.', source: 'bank' },
  { zh: '他承认自己犯了错误。', en: 'He admitted that he had made a mistake.', source: 'bank' },
  { zh: '不管发生什么，我都会支持你。', en: 'Whatever happens, I will support you.', source: 'bank' },
  { zh: '这些书是给孩子们准备的。', en: 'These books are prepared for children.', source: 'bank' },
  { zh: '你需要花更多时间练习口语。', en: 'You need to spend more time practicing spoken English.', source: 'bank' },
  { zh: '他一边听音乐，一边做作业。', en: 'He listens to music while doing his homework.', source: 'bank' },
];

/** 从本地题库随机抽一句，尽量避开刚出过的那句 */
export function pickBankItem(avoid: string[] = []): TranslationItem {
  const pool = BANK.filter((one) => !avoid.includes(one.zh));
  const list = pool.length > 0 ? pool : BANK;
  return list[Math.floor(Math.random() * list.length)];
}

/** 剔除太常见、命中说明不了问题的词 */
const STOP = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'to', 'of', 'in', 'on', 'at',
  'and', 'or', 'but', 'it', 'this', 'that', 'these', 'those', 'he', 'she', 'they', 'we',
  'i', 'you', 'his', 'her', 'their', 'our', 'my', 'as', 'for', 'with', 'by', 'not', 'do',
  'does', 'did', 'will', 'would', 'can', 'could', 'should', 'have', 'has', 'had', 'so',
  'if', 'than', 'then', 'there', 'here', 'what', 'when', 'who', 'how', 'all', 'more',
]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z' ]+/g, ' ')
    .split(/\s+/)
    .filter((one) => one.length > 0);
}

export type TranslationCheck = {
  /** 参考译文的关键词总数 */
  total: number;
  /** 自己译文里命中了几个 */
  hit: number;
  /** 去掉标点后是否一字不差 */
  exact: boolean;
};

/** 本地对照：只数关键词命中，不判对错 */
export function compareTranslation(input: string, reference: string): TranslationCheck {
  const mine = new Set(words(input));
  const keys = words(reference).filter((one) => !STOP.has(one));
  const hit = keys.filter((one) => mine.has(one)).length;
  const norm = (text: string) => words(text).join(' ');
  return { total: keys.length, hit, exact: norm(input) === norm(reference) };
}

/**
 * 让 AI 现编一句翻译题。
 * 失败 / 未配置时退回本地题库，degraded 告知 UI（提示一句「AI 没接上」即可）。
 */
export async function askTranslation(
  avoid: string[] = [],
): Promise<{ item: TranslationItem; degraded: boolean }> {
  const fallback = () => ({ zh: '', en: '' });
  const { data, degraded } = await chatJson<{ zh?: string; en?: string }>(
    [
      {
        role: 'system',
        content:
          '你是一位大学英语老师，正在出汉译英练习题。只返回 JSON，不要解释。',
      },
      {
        role: 'user',
        content: [
          '出一道适合大学英语四级水平的整句汉译英题。',
          '要求：句长 10–20 个英文单词，语法点明确（时态、从句、非谓语、被动语态等任一），中文自然、不要文言。',
          avoid.length > 0 ? `不要和这句重复：「${avoid[0]}」` : '',
          '返回格式：{"zh":"中文原句","en":"参考英文译文"}',
        ]
          .filter(Boolean)
          .join('\n'),
      },
    ],
    { purpose: 'quiz', fallback },
  );

  const zh = typeof data.zh === 'string' ? data.zh.trim() : '';
  const en = typeof data.en === 'string' ? data.en.trim() : '';
  if (zh.length < 4 || en.length < 8) {
    return { item: pickBankItem(avoid), degraded: true };
  }
  return { item: { zh, en, source: 'ai' }, degraded };
}
