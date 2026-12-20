import { isTime, readMap, writeMap } from './agenda';
import { verifyTerm, type Period, type TermSettings, type WeeklyTable } from './weekly';

type Profile = {
  id: string; name: string; duration: number; starts: string; source?: string;
  /** 个别课时和常规时长不同，以节号为键。 */
  adjustments?: Record<number, number>;
};
/** 按校方节号存，空位不前移。通用作息只是方便修改的起点。 */
export const profileGroups: { label: string; options: Profile[] }[] = [
  { label: '浙江', options: [
    { id: 'hdu-sx', name: '杭州电子科技大学 · 绍兴', duration: 45,
      starts: '08:40 09:30 10:25 11:15 - 13:30 14:20 15:15 16:05 18:00 18:50 19:40',
      source: 'https://www.hdu.edu.cn/sxxq/list.htm' },
    { id: 'hdu-xs', name: '杭州电子科技大学 · 下沙', duration: 45,
      starts: '08:05 08:55 10:00 10:50 11:40 13:30 14:20 15:15 16:05 18:30 19:20 20:10',
      source: 'https://www.hdu.edu.cn/705/list.htm' },
    { id: 'hdu-qsh', name: '杭州电子科技大学 · 青山湖', duration: 45,
      starts: '08:20 09:10 10:05 10:55 11:45 13:30 14:20 15:10 16:00 18:15 19:05 19:55',
      source: 'https://www.hdu.edu.cn/771/list.htm' },
    { id: 'hziee', name: '杭电信息工程学院', duration: 45,
      starts: '08:20 09:10 10:05 10:55 11:45 13:30 14:20 15:15 16:05 18:15 19:05 19:55',
      source: 'https://www.hziee.edu.cn/jwc/1176/list.htm' },
    { id: 'hznu', name: '杭州师范大学', duration: 45,
      starts: '08:05 08:50 09:45 10:40 11:25 13:20 14:10 15:05 15:55 18:00 18:50 19:40',
      source: 'https://jwc.hznu.edu.cn/upload/resources/file/2026/06/04/LA5DQ23ZKU5DCPPBEQ5XWQ32LE2DO.pdf#page=1' },
    { id: 'zju-pi', name: '浙江大学 · 卓越工程师学院', duration: 45,
      starts: '08:00 08:50 10:00 10:50 11:40 13:25 14:15 15:05 16:15 17:05 18:00 18:50 19:40 20:30',
      source: 'https://pi.zju.edu.cn/_upload/article/files/dc/9c/930fd4c04eada2efc424c1adc094/1d4b4a70-7d2a-457a-a971-3e3194c5b4ea.pdf#page=1' },
    { id: 'cjlu', name: '中国计量大学', duration: 45,
      starts: '08:00 08:50 09:55 10:45 11:35 13:30 14:20 15:15 16:05 18:00 18:50 19:40',
      source: 'https://www.cjlu.edu.cn/__local/8/18/E2/021C1DE22CF5BA82665D4FE4365_80C5CF4D_21D46.pdf#page=1' },
    { id: 'usx-sy', name: '绍兴文理学院上虞分院 · 10 至 4 月', duration: 45,
      starts: '08:00 08:55 09:50 10:45 13:10 14:05 15:00 15:55 18:00 18:55 19:50',
      source: 'https://sy.usx.edu.cn/__local/5/21/BA/18A92FC2BAE65667219E5978576_FC6431B7_96DEE3.pdf#page=5' },
  ] },
  { label: '通用作息', options: [
    { id: '40', name: '通用 · 40 分钟', duration: 40,
      starts: '08:00 08:50 09:50 10:40 13:30 14:20 15:20 16:10 18:30 19:20 20:10 21:00' },
    { id: '45', name: '通用 · 45 分钟', duration: 45,
      starts: '08:00 08:55 10:00 10:55 13:30 14:25 15:30 16:25 18:30 19:25 20:20 21:15' },
    { id: '50', name: '通用 · 50 分钟', duration: 50,
      starts: '08:00 09:00 10:10 11:10 13:30 14:30 15:40 16:40 18:30 19:30 20:30 21:30' },
    { id: '90', name: '通用 · 90 分钟大节', duration: 90,
      starts: '08:00 09:50 13:30 15:20 18:30 20:20' },
  ] },
  { label: '上海、江苏', options: [
    { id: 'ecnu', name: '华东师范大学', duration: 45,
      starts: '08:00 08:50 09:50 10:40 11:30 13:00 13:50 14:50 15:40 16:30 18:00 18:50 19:40 20:30',
      source: 'https://yjsy.ecnu.edu.cn/ba/3c/c42087a571964/page.htm' },
    { id: 'fdu', name: '复旦大学 · 本科', duration: 45,
      starts: '08:00 08:55 09:55 10:50 11:45 13:30 14:25 15:25 16:20 17:15 18:30 19:25 20:20',
      source: 'https://jwc.fudan.edu.cn/_upload/article/files/80/7c/95ad0a614228a3bc5a74a9d9855f/d0182c24-0d29-4ed9-b4ac-f5520b792fdd.pdf#page=2' },
    { id: 'sspu', name: '上海第二工业大学', duration: 45,
      starts: '08:00 08:50 09:50 10:40 11:25 13:00 13:50 14:50 15:40 16:30 18:00 18:50 19:40',
      source: 'https://jwc.sspu.edu.cn/zxsj/list.htm' },
    { id: 'nju', name: '南京大学', duration: 50,
      starts: '08:00 09:00 10:10 11:10 14:00 15:00 16:10 17:10 18:30 19:30 20:30',
      source: 'https://jw.nju.edu.cn/_upload/article/files/68/ec/fc0966b047b68ce99911ff41b9ca/06289f8a-1630-49fc-bfe6-4171446ff244.pdf#page=1' },
    { id: 'nuaa-jj', name: '南京航空航天大学 · 将军路、明故宫', duration: 50,
      starts: '08:00 08:55 10:15 11:10 14:00 14:55 16:15 17:10 18:45 19:40 20:35',
      source: 'https://aao.nuaa.edu.cn/_t753/2025/0828/c7829a381643/page.htm' },
    { id: 'nuaa-tm', name: '南京航空航天大学 · 天目湖', duration: 50,
      starts: '08:30 09:25 10:30 11:25 14:00 14:55 16:00 16:55 18:45 19:40 20:35',
      source: 'https://aao.nuaa.edu.cn/_t753/2025/0828/c7829a381643/page.htm' },
    { id: 'nufe', name: '南京财经大学', duration: 40,
      starts: '08:20 09:05 10:00 10:45 11:35 13:30 14:15 15:10 15:55 16:45 18:30 19:20 20:10',
      source: 'https://jwc.nufe.edu.cn/info/1044/6822.htm' },
    { id: 'cpu', name: '中国药科大学 · 江宁本科', duration: 45,
      starts: '08:00 08:55 09:55 10:50 13:30 14:25 15:25 16:20 18:30 19:25 20:20',
      source: 'https://jwc.cpu.edu.cn/868/list.htm' },
  ] },
  { label: '安徽、江西', options: [
    { id: 'ustc', name: '中国科学技术大学', duration: 45,
      starts: '07:50 08:40 09:45 10:35 11:25 14:00 14:50 15:55 16:45 17:35 19:30 20:20 21:10',
      source: 'https://www.teach.ustc.edu.cn/calendar/20135.html' },
    { id: 'ncu', name: '南昌大学 · 本科', duration: 40,
      starts: '07:50 08:40 09:40 10:30 11:20 13:50 14:40 15:40 16:30 17:20 19:00 19:50 20:40',
      source: 'https://jwc.ncu.edu.cn/pub/jwc/docs/2023-10/22b5247ead1247e8ad36d5cab180d89f.pdf#page=43' },
  ] },
  { label: '北京、天津', options: [
    { id: 'pku', name: '北京大学 · 校本部', duration: 50,
      starts: '08:00 09:00 10:10 11:10 13:00 14:00 15:10 16:10 17:10 18:40 19:40 20:40',
      source: 'https://dean.pku.edu.cn/web/notice_details.php?id=771' },
    { id: 'thu', name: '清华大学', duration: 45,
      starts: '08:00 08:50 09:50 10:40 11:30 13:30 14:20 15:20 16:10 17:05 17:55 19:20 20:10 21:00',
      source: 'https://www.rxc.tsinghua.edu.cn/__local/A/DC/57/5676BB00C2D673752ADBA0D52D6_B626842D_1D58BD.pdf#page=173' },
    { id: 'bnu', name: '北京师范大学 · 北京', duration: 45,
      starts: '08:00 08:55 10:00 10:55 13:30 14:25 15:30 16:25 18:00 18:55 19:50 20:45',
      source: 'https://jwb.bnu.edu.cn/bszn/xl/596e8f3e8d9e4d9da6bd85c51b830538.htm' },
    { id: 'bupt', name: '北京邮电大学 · 研究生', duration: 50,
      starts: '08:00 09:00 10:10 11:10 13:30 14:30 15:30 16:30 18:30 19:30 20:30',
      source: 'https://grs.bupt.edu.cn/__local/2/9A/41/C755120F44DC8CC767D1C8EF56E_956B1FCF_54C19.pdf?e=.pdf#page=9' },
    { id: 'bit', name: '北京理工大学', duration: 45,
      starts: '08:00 08:50 09:55 10:45 11:35 13:20 14:10 15:15 16:05 16:55 18:30 19:20 20:10',
      source: 'https://jwb.bit.edu.cn/old/docs/2026-04/ed48198b59c445ed96a6a3c8f0f7f8ad.pdf#page=1' },
    { id: 'cup', name: '中国石油大学（北京）', duration: 50,
      starts: '08:00 08:55 10:05 11:00 13:30 14:25 15:30 16:25 18:30 19:25 20:20',
      source: 'https://www.cup.edu.cn/jwc/runedu/sksj/index.htm' },
    { id: 'cueb', name: '首都经济贸易大学', duration: 45,
      starts: '08:00 08:50 09:55 10:45 11:35 13:30 14:20 15:25 16:15 18:00 18:50 19:40',
      source: 'https://jwc.cueb.edu.cn/jwgg/8029898e6e784447b1213d82b0c8d51f.htm' },
    { id: 'nku', name: '南开大学', duration: 45,
      starts: '08:00 08:55 10:00 10:55 12:00 12:55 14:00 14:55 16:00 16:55 18:30 19:25 20:20 21:15',
      source: 'https://chem.nankai.edu.cn/2023/0822/c24093a517637/page.htm' },
  ] },
  { label: '东北', options: [
    { id: 'jlu', name: '吉林大学', duration: 45,
      starts: '08:00 08:55 10:00 10:55 13:30 14:25 15:30 16:25 18:20 19:05 20:00 20:45',
      source: 'https://jwc.jlu.edu.cn/sksj.htm' },
    { id: 'hit', name: '哈尔滨工业大学 · 哈尔滨', duration: 50,
      starts: '08:00 08:55 10:00 10:55 13:45 14:40 15:45 16:40 18:30 19:25 20:30 21:25',
      source: 'https://civil.hit.edu.cn/2018/0419/c8473a204743/page.htm' },
  ] },
  { label: '湖北、湖南', options: [
    { id: 'scuec', name: '中南民族大学', duration: 45,
      starts: '08:00 08:55 10:00 10:55 14:10 15:05 16:00 16:55 18:40 19:30 20:20',
      source: 'https://www.scuec.edu.cn/jwc/index/zxsj.htm' },
    { id: 'csu', name: '中南大学', duration: 45,
      starts: '08:00 08:55 10:00 10:55 14:00 14:55 16:00 16:55 19:00 19:55',
      source: 'https://www.csu.edu.cn/info/1050/1215.htm' },
  ] },
  { label: '广东、广西', options: [
    { id: 'sysu', name: '中山大学', duration: 45,
      starts: '08:00 08:55 10:10 11:05 14:20 15:15 16:30 17:25 19:00 19:55 20:50',
      source: 'https://jwb.sysu.edu.cn/' },
    { id: 'scut-ws', name: '华南理工大学 · 五山', duration: 45,
      starts: '08:00 08:55 10:00 10:55 14:30 15:25 16:20 17:15 19:00 19:55 20:50',
      source: 'https://www2.scut.edu.cn/_upload/article/files/8d/32/1dbbcf9a47729b8e2b85e4c02e01/a25ee229-19e8-4f09-afd5-3ea70b02bec6.pdf#page=3' },
    { id: 'scut-dxc', name: '华南理工大学 · 大学城、国际', duration: 45,
      starts: '08:50 09:40 10:40 11:30 14:00 14:50 15:45 16:35 19:00 19:55 20:50',
      source: 'https://www2.scut.edu.cn/_upload/article/files/8d/32/1dbbcf9a47729b8e2b85e4c02e01/a25ee229-19e8-4f09-afd5-3ea70b02bec6.pdf#page=3' },
    { id: 'gdut', name: '广东工业大学', duration: 45,
      starts: '08:30 09:20 10:25 11:15 13:50 14:40 15:30 16:30 17:20 18:30 19:20 20:10',
      source: 'https://www.gdut.edu.cn/info/1900/8883.htm' },
    { id: 'jnu-zh', name: '暨南大学 · 校本部、珠海', duration: 45,
      starts: '08:00 08:55 10:00 10:55 12:40 13:35 14:30 15:25 16:20 17:15 19:00 19:55 20:50',
      source: 'https://cybsec.jnu.edu.cn/2023/1117/c39719a781573/page.htm' },
    { id: 'jnu-py', name: '暨南大学 · 华文、番禺', duration: 45,
      starts: '08:30 09:25 10:30 11:25 13:05 14:00 14:55 15:50 16:45 18:30 19:25 20:20',
      source: 'https://cybsec.jnu.edu.cn/2023/1117/c39719a781573/page.htm' },
    { id: 'jnu-sz', name: '暨南大学 · 深圳', duration: 45,
      starts: '08:00 08:55 10:00 10:55 13:30 14:25 15:20 16:15 18:00 18:55 19:50 20:45',
      source: 'https://cybsec.jnu.edu.cn/2023/1117/c39719a781573/page.htm' },
    { id: 'gxu', name: '广西大学', duration: 45,
      starts: '08:00 08:55 10:00 10:55 14:30 15:20 16:25 17:15 - - 19:40 20:30 21:20',
      source: 'https://jwc.gxu.edu.cn/info/1323/1551.htm' },
  ] },
  { label: '四川、重庆', options: [
    { id: 'scu-wj', name: '四川大学 · 望江、华西', duration: 45,
      starts: '08:00 08:55 10:00 10:55 14:00 14:55 15:50 16:55 17:50 19:30 20:25 21:20',
      source: 'https://jwc.scu.edu.cn/info/1065/8056.htm' },
    { id: 'scu-ja', name: '四川大学 · 江安', duration: 45,
      starts: '08:15 09:10 10:15 11:10 13:50 14:45 15:40 16:45 17:40 19:20 20:15 21:10',
      source: 'https://jwc.scu.edu.cn/info/1065/8056.htm' },
    { id: 'swjtu', name: '西南交通大学', duration: 45,
      starts: '08:00 08:50 09:50 10:40 11:30 14:00 14:50 15:40 16:40 17:30 19:30 20:20 21:10',
      source: 'https://jwc.swjtu.edu.cn/web/date.html' },
    { id: 'cqu', name: '重庆大学', duration: 45,
      starts: '08:30 09:25 10:30 11:25 13:30 14:25 15:20 16:25 17:20 19:00 19:55 20:50',
      source: 'https://graduate.cqu.edu.cn/__local/B/25/E0/D911983C7B14CC064A941512CF0_98D28401_75C143.pdf#page=55' },
  ] },
  { label: '陕西', options: [
    { id: 'xjtu-w', name: '西安交通大学 · 冬春', duration: 50,
      starts: '08:00 09:00 10:10 11:10 14:00 15:00 16:10 17:10 19:10 20:10',
      source: 'https://jwc.xjtu.edu.cn/xxfw/zxsj.htm' },
    { id: 'xjtu-s', name: '西安交通大学 · 夏秋', duration: 50,
      starts: '08:00 09:00 10:10 11:10 14:30 15:30 16:40 17:40 19:40 20:40',
      source: 'https://jwc.xjtu.edu.cn/xxfw/zxsj.htm' },
    { id: 'nwpu-w', name: '西北工业大学 · 友谊、长安冬季', duration: 50, adjustments: { 5: 45, 6: 45 },
      starts: '08:00 09:00 10:10 11:10 12:20 13:05 14:00 15:00 16:10 17:10 19:00 20:00',
      source: 'https://jiaowu.nwpu.edu.cn/index.htm' },
    { id: 'nwpu-s', name: '西北工业大学 · 友谊、长安夏季', duration: 50, adjustments: { 5: 45, 6: 45 },
      starts: '08:00 09:00 10:10 11:10 12:20 13:05 14:30 15:30 16:40 17:40 19:30 20:30',
      source: 'https://jiaowu.nwpu.edu.cn/index.htm' },
  ] },
];
export const profiles = profileGroups.flatMap(group => group.options);
export const timeValue = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(-2));
export function plusMinutes(start: string, minutes: number) {
  const total = timeValue(start) + minutes;
  if (!isTime(start) || !Number.isInteger(total) || total < 0 || total > 1439) return '';
  return [Math.floor(total / 60), total % 60].map(n => String(n).padStart(2, '0')).join(':');
}
export function profileTimes(id: string, count: number) {
  const source = profiles.find(p => p.id === id) ?? profiles.find(p => p.id === '45')!;
  const starts = source.starts.split(' ');
  const periods = Array.from({ length: Math.max(count, starts.length) }, (_, i) => {
    const start = isTime(starts[i]) ? starts[i] : '';
    return { start, end: plusMinutes(start, source.adjustments?.[i + 1] ?? source.duration) };
  });
  return { profile: source.id, duration: source.duration, periods };
}

/** 改单节时长时保留午间、晚间的开课时间及每个原有课间。 */
export function changeDuration(periods: Period[], minutes: number) {
  const result: Period[] = [];
  for (const [i, p] of periods.entries()) {
    const prev = periods[i - 1];
    let start = p.start;
    if (isTime(start) && prev && isTime(prev.end)) {
      const gap = timeValue(start) - timeValue(prev.end);
      if (gap >= 0 && gap <= 30) start = plusMinutes(result[i - 1].end, gap);
    }
    result.push({ start, end: plusMinutes(start, minutes) });
  }
  return result;
}

const KEY = 'echo.periods.v1';
const settingKey = (t: WeeklyTable) => t.term + '/' + t.campus;
export function storeTerm(table: WeeklyTable, term: TermSettings) {
  const settings = readMap(KEY);
  const { profile, periods, duration } = term;
  // 不存课表文件、姓名或学号。下一学期只沿用钟点，不照搬上学期日期。
  const saved = { ...settings, ['times/' + table.campus]: { profile, periods, duration } };
  if (table.term) Object.assign(saved, { [settingKey(table)]: term });
  return writeMap(KEY, saved);
}

export function defaultTerm(table: WeeklyTable): TermSettings {
  const saved = readMap(KEY);
  const previous = saved[settingKey(table)] as TermSettings | undefined;
  const last = saved['times/' + table.campus] as TermSettings | undefined;
  const count = Math.max(...table.courses.map(c => c.to));
  const campus = table.campus.replace(/校区$/, '').replace(/^杭州电子科技大学[ ·]*/, '');
  // 只认可以唯一匹配的校名或校区名，同校多个季节或校区时交给用户选择。
  const match = profiles.filter(p => p.source && p.name.replace(/[ ·]/g, '') === campus.replace(/[ ·]/g, ''));
  const hdu = ({ '绍兴': 'hdu-sx', '下沙': 'hdu-xs', '青山湖': 'hdu-qsh' } as Record<string, string>)[campus];
  // 杭电 2026 秋季开课及停课考试日期。https://job.hdu.edu.cn/news/view?aid=373903&tag=tzgg
  const fall = hdu && table.term === '2026-2027 学年第 1 学期';
  const term = { ...profileTimes(hdu || (match.length === 1 ? match[0].id : '45'), count), first: fall ? '2026-09-14' : '', end: fall ? '2027-01-09' : '' };
  const candidate = previous ?? last;
  if (candidate && (candidate.profile === 'personal' || profiles.some(p => p.id === candidate.profile)) && Array.isArray(candidate.periods)
    && candidate.periods.length >= count && candidate.periods.length <= 24
    && candidate.periods.every(p => p && typeof p.start === 'string' && typeof p.end === 'string')) {
    const { profile, periods, duration } = candidate;
    if (previous && !verifyTerm(table, previous)) return previous;
    if (Number.isInteger(duration)) return { ...term, profile, periods, duration };
  }
  return term;
}

/** 从校方作息表复制的文字，既可带「第一节」这样的标签，也可一行一个时段。
 * 有节号时按原号对齐，不能把跳过的午间空节挤掉。 */
export function parsePeriodText(raw: string, count: number) {
  const lines = raw.normalize('NFKC').split(/[\r\n;]+/).filter(s => s.trim());
  const entries = new Map<number, Period>();
  const durations = new Map<number, number>();
  const numberOf = (s: string) => {
    if (/^\d+$/.test(s)) return Number(s);
    const digit = (c: string) => '零一二三四五六七八九'.indexOf(c);
    const [tens, ones] = s.split('十');
    return ones === undefined ? digit(s) : (tens ? digit(tens) : 1) * 10 + (ones ? digit(ones) : 0);
  };
  let labeled: boolean | undefined;
  for (const line of lines) {
    if (/课间|休息|预备|午休|早餐|晚餐|不排课|空节/.test(line)) continue;
    const match = /(\d{1,2}):(\d\d)(?:\s*[-—–~至到|,]\s*|\s+)(\d{1,2}):(\d\d)/.exec(line);
    if (!match) {
      if (/\d:\d/.test(line)) throw new Error('请把每一节的起止时间写在同一行。');
      continue;
    }
    if (/\d:\d/.test(line.slice(match.index + match[0].length))) throw new Error('每行只能放一节课的起止时间。');
    const prefix = line.slice(0, match.index);
    const label = /第?\s*([一二三四五六七八九十\d]{1,3})\s*(?:小?节(?:课)?)?[\s:|,、.]*$/.exec(prefix);
    if (labeled !== undefined && labeled !== !!label) throw new Error('请统一填写节号，或按顺序每行一个时段。');
    labeled = !!label;
    const index = label ? numberOf(label[1]) : entries.size + 1;
    if (index < 1 || index > 24 || entries.has(index)) throw new Error('请检查重复或无效的节次。');
    const start = match[1].padStart(2,'0') + ':' + match[2], end = match[3].padStart(2,'0') + ':' + match[4];
    const duration = timeValue(end) - timeValue(start);
    if (!isTime(start) || !isTime(end) || duration < 10 || duration > 180) throw new Error('请检查第 ' + index + ' 节起止时间。');
    entries.set(index, { start, end });
    durations.set(duration, (durations.get(duration) ?? 0) + 1);
  }
  if (!entries.size) throw new Error('请粘贴上课及下课时间，每行一节。');
  const periods = Array.from({ length: Math.max(count, ...entries.keys()) }, (_, i) => entries.get(i + 1) ?? { start: '', end: '' });
  const duration = [...durations].sort((a,b) => b[1] - a[1])[0][0];
  return { profile: 'personal', periods, duration };
}

export function hasMixedHours(term: TermSettings) {
  return term.periods.some(p => p.start && p.end && timeValue(p.end) - timeValue(p.start) !== term.duration);
}
