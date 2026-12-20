import { EXAMPLE, fields } from './timetable';
import { compact, termLabel, weekdayNumber, weeklyCourse, type WeeklyTable } from './weekly';

export const WEEKLY_EXAMPLE = '星期,节次,课程名称,周次,地点,校区';
type Input = { text: string; table?: undefined } | { text?: undefined; table: WeeklyTable };
type Rows = string[][];
const toCsv = (rows: Rows) => rows.map(row => row.map(value => /[，,"\t\n]/.test(value)
  ? '"' + value.replaceAll('"', '""') + '"' : value).join(',')).join('\n');
const weekHeader = /^(?:星期|星期几|周几|上课星期|上课日|weekday)$/i;
const dateHeader = /^(?:日期|上课日期|date|day)$/i;
const titleHeader = /^(?:课名|课程|课程名|课程名称|名称|title|subject)$/i;

function readWeekRows(rows: Rows, heads: string[], layout: string, term: string): Input {
  const col = (key: RegExp) => heads.findIndex(s => key.test(s));
  const dayCol = col(weekHeader), titleCol = col(titleHeader);
  const periodCol = col(/^(?:节次|课节|上课节次|第几节|period)$/i);
  const weekCol = col(/^(?:周次|周数|教学周|上课周次|weeks?)$/i);
  const placeCol = col(/^(?:地点|上课地点|教室|场地|place|room)$/i);
  const campusCol = col(/^(?:校区|campus)$/i);
  if (Math.min(dayCol, titleCol, periodCol, weekCol) < 0) throw new Error('周课表需要星期、节次、课程名称、周次四列。');
  const table: WeeklyTable = { layout, term, courses: [], campus: '', untimed: 0 };
  const campuses = new Set<string>();
  let day = '', period = '';
  for (const row of rows) {
    if (!row.some(Boolean) || weekHeader.test(row[dayCol])) continue;
    if (row[dayCol]) { day = row[dayCol]; period = ''; }
    if (row[periodCol]) period = row[periodCol];
    if (row[campusCol]) campuses.add(row[campusCol]);
    if (!row[titleCol] || !row[weekCol] || !day || !period) throw new Error('有一行缺少课名、星期、节次或周次，请检查后再选。');
    table.courses.push(weeklyCourse(row[titleCol], row[placeCol] ?? '', weekdayNumber(day), period, row[weekCol]));
  }
  if (!table.courses.length || table.courses.length > 600) throw new Error('请一次选择 1 到 600 条课程安排。');
  if (campuses.size === 1) table.campus = [...campuses][0];
  return { table };
}

function serialDate(s: string, mac: boolean) {
  if (!/^\d{5}(?:\.0+)?$/.test(s)) return s;
  return new Date((Number(s) - (mac ? 24107 : 25569)) * 86400000).toISOString().slice(0, 10);
}
function excelTime(s: string) {
  if (!/^(?:0?\.\d+|0)$/.test(s)) return s.replace(/^(\d{1,2}:\d\d):00$/, '$1');
  const m = Math.round(Number(s) * 1440);
  return [Math.floor(m / 60), m % 60].map(v => String(v).padStart(2, '0')).join(':');
}
function tabular(rows: Rows, layout: string, mac = false): Input {
  const idx = rows.slice(0, 12).findIndex(r => r.some(s => weekHeader.test(s) || dateHeader.test(s)) && r.some(s => titleHeader.test(s)));
  let head = idx === -1 ? EXAMPLE.split(',') : rows[idx];
  head = head.map(s => compact(s));
  const body = rows.slice(idx + 1).filter(r => r.some(Boolean));
  if (head.some(s => weekHeader.test(s))) return readWeekRows(body, head, layout, termLabel(rows.slice(0, idx).flat().join('')));
  const columns = [dateHeader, /^(?:开始时间|开始|上课时间|start)$/i, /^(?:结束时间|结束|下课时间|end)$/i,
    titleHeader, /^(?:重复周数|周数|weeks)$/i].map(re => head.findIndex(s => re.test(s)));
  if (columns.slice(0, 4).includes(-1)) throw new Error('请按模板填写日期、开始时间、结束时间、课程名称。');
  const result = body.map(r => {
    const [d, start, end, subject, times] = columns.map(i => r[i] ?? '');
    return [serialDate(d, mac), excelTime(start), excelTime(end), subject, times];
  });
  return { text: toCsv(result) };
}
export function hasWeekHeader(text: string) {
  if (!text.trim() || /BEGIN:VCALENDAR|BEGIN:VEVENT/i.test(text)) return false;
  return text.trim().split(/\r?\n/, 12).some(v => {
    const row = fields(v).map(compact);
    return row.some(h => weekHeader.test(h)) && row.some(h => titleHeader.test(h));
  });
}
export function fromText(text: string, layout = '粘贴的周课表'): Input {
  if (!text.trim()) throw new Error('课表为空。');
  if (/BEGIN:VCALENDAR|BEGIN:VEVENT/i.test(text)) return { text };
  const lines = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  if (hasWeekHeader(text)) {
    return tabular(lines.map(fields), layout);
  }
  return { text };
}

export async function readTableFile(file: File): Promise<Input> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  const binary = ext === 'pdf' || ext === 'xlsx' || ext === 'docx';
  const limit = binary ? 8 : 1;
  if (!file.size || file.size > limit * 1024 * 1024) throw new Error('文件为空或超过 ' + limit + ' MB，请按学期分开导入。');
  const bytes = await file.arrayBuffer();
  if (ext === 'pdf' || String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 5))) === '%PDF-') {
    return { table: await (await import('./pdfTable')).readPdf(bytes) };
  }
  if (ext === 'xlsx' || ext === 'docx') {
    const { rows, mac } = await (await import('./officeTables')).readOffice(bytes, ext);
    return tabular(rows, ext === 'xlsx' ? 'Excel 周课表' : 'Word 周课表', mac);
  }
  if (ext === 'xls' || ext === 'doc') throw new Error('请先在本机另存为 .xlsx 或 .docx，再选择文件。');
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { text = new TextDecoder('gb18030').decode(bytes); }
  if (text.includes('\u0000')) throw new Error('文件格式无法识别，请按模板导出。');
  if (ext === 'json') {
    let data: unknown;
    try { data = JSON.parse(text); }
    catch { throw new Error('请检查 JSON 语法。'); }
    if (!Array.isArray(data) || !data.length || data.some(v => typeof v !== 'object' || !v))
      throw new Error('JSON 需要由课程对象组成的数组。');
    const keys = Object.keys(data[0]);
    return tabular([keys, ...data.map(obj => keys.map(k => String(obj[k] ?? '').trim()))], 'JSON 周课表');
  }
  return fromText(text, '文本周课表');
}
