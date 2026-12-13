/**
 * AI 判分（D58 增补，2026-11-27 用户要求）
 *
 * 中文释义没有唯一写法，本地近义表只是廉价预筛；预筛不中时让 AI 再判一次
 * 「玩家写的中文」和「标准释义」是不是同一个意思。
 *
 * 只用来「放过」：AI 判对 → 直接算对；AI 判错或没接上 → 交给玩家对照自评，
 * 不扣分、不打扰。这样 AI 误判最多是「没帮上忙」，不会冤枉人。
 */
import { chatJson, type ChatMessage } from '../lib/ai';

export type AiGrade = 'yes' | 'no' | 'unknown';

export async function aiGradeMeaning(word: string, zh: string, answer: string): Promise<AiGrade> {
  if (!answer.trim()) return 'no';
  const system =
    '你是英语学习 App 的判题员。学生看到英文单词，要写出它的中文意思。' +
    '判断学生写的中文与标准释义是否表达同一个意思：近义、口语与书面差异、词性标注差异（如“adj.”）、' +
    '多义项里只要有一个对上，都算对；只写词性、明显是另一个意思、写反义、完全跑偏，算错。' +
    '只输出 JSON，不要解释。';
  const user =
    `单词：${word}\n标准释义：${zh}\n学生写：${answer}\n` +
    '只输出 {"correct": true} 或 {"correct": false}';
  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  const { data, degraded } = await chatJson<{ correct?: boolean }>(messages, {
    purpose: 'quiz',
    fallback: () => ({}),
  });
  if (degraded) return 'unknown';
  if (data.correct === true) return 'yes';
  if (data.correct === false) return 'no';
  return 'unknown';
}
