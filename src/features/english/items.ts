/**
 * 道具的「收藏信息」：品质中文名 + AI 生成的随机词条。
 *
 * 分工（D47）：
 *   · 品质由产出它的那张卡的稀有度固定，不重新掷；
 *   · 词条是道具自己的随机性 —— 每件道具一组 1~2 条短句，由 AI 现场写，
 *     写进 `traits` 就存住，不重复生成；失败留空，下次进背包再试。
 *
 * 词条纯展示、纯收藏：不上属性、不作为任何数值加成。
 */
import { chatJson } from '../../lib/ai';
import { loadItems, saveItems, type GardenItem, type ItemQuality } from './garden';

/** 品质中文名。用户拍板：品质跟卡牌固定，这里只负责翻译 */
export const QUALITY_CN: Record<ItemQuality, string> = {
  common: '普通',
  fine: '良品',
  rare: '珍品',
  precious: '绝品',
};

export function qualityLabel(quality: ItemQuality): string {
  return QUALITY_CN[quality] ?? QUALITY_CN.common;
}

/** 一句话品质说明：让四档不只是颜色深浅，还各有一句人话（背包详情用） */
export const QUALITY_BLURB: Record<ItemQuality, string> = {
  common: '干净，但街上一抓一把',
  fine: '成色好，收着不亏',
  rare: '少见的一件，边角已有年头',
  precious: '只此一件，见者不多',
};

export function qualityBlurb(quality: ItemQuality): string {
  return QUALITY_BLURB[quality] ?? QUALITY_BLURB.common;
}

/** 单件道具最多留几条词条 */
export const MAX_TRAITS = 2;

const SYSTEM_PROMPT =
  '你在为一款「和纸淡彩」风格的收藏小游戏写道具题词。每条题词都必须只能形容眼前这一件东西，换到别的物件上就说不通。只输出 JSON，不要解释，不要 markdown 代码块。';

/**
 * 让 AI 给一件道具写 1~2 条中文短词条。
 * 失败（未配置 / 超时 / 返回不合法）返回空数组，调用方保留空 traits 即可。
 */
export async function generateTraits(item: GardenItem): Promise<string[]> {
  try {
    const { data, degraded } = await chatJson<{ traits?: string[] }>(
      [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            `道具：${item.word}${item.zh ? `（中文：${item.zh}）` : ''}（品质：${qualityLabel(item.quality)}）`,
            '这是从田里种出来、收进背包当藏品的一件实物。',
            '',
            '写 2 条题词，每条 6~14 个汉字，两条各取一个角度：',
            '1. 看得见的细节：材质、做法、某个部件的状态、磨损、颜色变化',
            '2. 猜得到的来历：谁用过它、留下过什么痕迹、为什么会在你手里',
            '',
            '硬规则：',
            '- 每条必须点到只有这件东西才有的部位、材质或用途（桌子写桌面/抽屉/刻痕，马灯写灯罩/灯芯/提梁），不能是任何物件都成立的套话',
            '- 禁止这些词：完整、完好、精致、古老、陈旧、崭新、漂亮、带着岁月的痕迹',
            '- 不要写数值，不要出现「攻击 / 防御 / 加成 / 效果」，不要用「仿佛 / 似乎 / 诉说着」',
            '',
            '反例（太泛，不合格）：「叶脉完整」「带着晨露」「做工精细」',
            '正例：「抽屉底板粘着干掉的墨点」「灯罩内侧熏出一圈黑」「提梁上缠了两圈旧麻绳」',
            '',
            '返回格式：{"traits":["…","…"]}',
          ].join('\n'),
        },
      ],
      { purpose: 'item-trait' as never, fallback: () => ({ traits: [] }) },
    );
    if (degraded) return [];
    const list = Array.isArray(data?.traits) ? data.traits : [];
    return list
      .filter((t): t is string => typeof t === 'string')
      .map((t) => t.trim().replace(/[「」""]/g, '').slice(0, 8))
      .filter((t) => t.length > 0)
      .slice(0, MAX_TRAITS);
  } catch {
    return [];
  }
}

/** 把 AI 写好的词条落盘（只改这一件道具，其余字段不动） */
export function saveTraits(itemId: string, traits: string[]): void {
  const store = loadItems();
  saveItems({
    ...store,
    items: store.items.map((item) => (item.id === itemId ? { ...item, traits } : item)),
  });
}
