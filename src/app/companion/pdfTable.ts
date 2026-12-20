import { compact, termLabel, weekdayNumber, weeklyCourse, type Course, type WeeklyTable } from './weekly';

export type PdfSpan = { text: string; left: number; top: number; width: number };
const weekday = /^(?:星期|周)[一二三四五六日天]$/;
const period = /^第?\d{1,2}(?:-\d{1,2})?节?$/;
const gridPeriod = /\(第?(\d{1,2}(?:-\d{1,2})?)节\)/;
const badLayout = '部分课程的节次、周数或星期无法确认。请试试教务系统的列表版，或使用表格模板。';

function course(title: string, day: number, hours: string, info: string) {
  const weeks = info.split('/')[0].replace(/^周[数次]:/, '');
  const room = /\/(?:场地|教室|地点):([^/]*)/.exec(info)?.[1] ?? '';
  return weeklyCourse(title, room, day, hours, weeks);
}

/** 列表的日期和节次使用合并单元格，标签的基线往往在两门课程中间。
 * 按教务导出的内容流顺序继承它们，并在星期切换时清空上一天的节次。 */
function readList(body: PdfSpan[]) {
  let day = 0, hours = '';
  const courses: Course[] = [];
  for (let i = 0; i < body.length; i++) {
    const text = compact(body[i].text);
    if (weekday.test(text)) { day = weekdayNumber(text); hours = ''; continue; }
    if (!day) continue;
    if (period.test(text) && (text.includes('-') || !hours || text.endsWith('节'))) { hours = text; continue; }
    if (!/^周[数次]:/.test(text)) continue;
    if (!hours || !i) throw new Error(badLayout);
    let title = body[i - 1].text;
    const titleX = body[i - 1].left;
    for (let j = i - 2; j >= 0 && Math.abs(body[j].left - titleX) < 1; j--) title = body[j].text + title;
    let info = text;
    for (let j = i + 1; j < body.length && Math.abs(body[j].left - body[i].left) < 2; j++) {
      info += compact(body[j].text);
    }
    courses.push(course(title, day, hours, info));
  }
  return courses;
}

/** 按表头实际位置分列。页尾的教室、周次、长课名都可能断行，下一页还会续写同一列。 */
function readGrid(body: PdfSpan[], headers: PdfSpan[]) {
  const cols = headers.map(h => ({ center: h.left + h.width / 2, day: weekdayNumber(h.text), parts: [] as string[] }));
  cols.sort((a, b) => a.center - b.center);
  const width = (cols[cols.length - 1].center - cols[0].center) / (cols.length - 1);
  if (width <= 0 || cols.some((col, i) => col.day !== i + 1)) throw new Error(badLayout);
  const first = body.indexOf(headers[headers.length - 1]) + 1;
  for (const span of body.slice(first)) {
    const text = compact(span.text);
    if (weekday.test(text) || text.includes('学期') || /^(?:学号:|打印时间:)|课表$/.test(text)) continue;
    const col = Math.round((span.left - cols[0].center) / width);
    if (cols[col]) cols[col].parts.push(text);
  }
  const courses: Course[] = [];
  for (const col of cols) {
    const raw = col.parts.join('');
    for (const block of raw.split(/\/学分:\d+(?:\.\d+)?/)) {
      const match = gridPeriod.exec(block);
      if (!match) continue;
      const title = block.slice(0, match.index);
      const info = block.slice(match.index + match[0].length);
      if (title.includes('/') || gridPeriod.test(info)) throw new Error(badLayout);
      courses.push(course(title, col.day, match[1], info));
    }
  }
  return courses;
}

export function parsePdfSpans(spans: PdfSpan[]): WeeklyTable {
  if (!spans.length) throw new Error('这份 PDF 没有可读取的文字。请导出文字版 PDF 或 Excel 课表。');
  const footer = spans.findIndex(s => /^其他课程/.test(compact(s.text)));
  const body = footer < 0 ? spans : spans.slice(0, footer);
  const extra = footer < 0 ? '' : spans.slice(footer).map(s => compact(s.text)).join('')
    .replace(/^其他课程:?/, '').split('打印时间')[0];
  const untimed = extra.split(';').filter(Boolean).length;
  const head = body.find(s => compact(s.text) === '星期一' || compact(s.text) === '周一');
  const headers = head ? body.filter(s => Math.abs(s.top - head.top) < 2 && weekday.test(compact(s.text))) : [];
  const grid = headers.length >= 5;
  const courses = grid ? readGrid(body, headers) : readList(body);
  if (!courses.length) throw new Error('未识别到带星期、节次和周数的课程。请选教务系统导出的表格版或列表版 PDF。');
  const all = body.map(s => compact(s.text)).join('');
  const count = grid ? (all.match(/\(第?\d{1,2}(?:-\d{1,2})?节\)/g) ?? []).length : (all.match(/周[数次]:/g) ?? []).length;
  if (courses.length !== count || courses.length > 600) throw new Error(badLayout);
  const campuses = new Set([...all.matchAll(/\/校区:([^/]{1,32})\//g)].map(m => m[1]));
  return {
    layout: grid ? 'PDF 表格版' : 'PDF 列表版', term: termLabel(all.slice(0, 240)),
    campus: campuses.size === 1 ? [...campuses][0] : '', courses, untimed,
  };
}

/** 只有选了 PDF 才加载阅读器和本机 worker。不渲染附件、页面脚本和图像。 */
export async function readPdf(bytes: ArrayBuffer) {
  const [pdf, { default: worker }] = await Promise.all([
    import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker;
  const cmaps = import.meta.env.DEV ? '/node_modules/pdfjs-dist/cmaps/' : '/pdf-cmaps/';
  const task = pdf.getDocument({
    data: new Uint8Array(bytes), cMapUrl: new URL(cmaps, location.href).href,
    cMapPacked: true, useWorkerFetch: true, useSystemFonts: false, useWasm: false, disableFontFace: true,
    maxImageSize: 0, verbosity: 0,
  });
  const timer = window.setTimeout(() => { void task.destroy(); }, 20000);
  const spans: PdfSpan[] = [];
  try {
    const doc = await task.promise;
    if (doc.numPages > 20) throw new RangeError('请选择不超过 20 页的单学期课表。');
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const [left, top] = view.convertToViewportPoint(item.transform[4], item.transform[5]);
        spans.push({ left, top, width: item.width, text: item.str.trim() });
        if (spans.length > 24000) throw new RangeError('课表内容过多，请按学期拆分。');
      }
      page.cleanup();
    }
  } catch (e) {
    if (e instanceof RangeError) throw e;
    if (e instanceof Error && e.name === 'PasswordException') throw new Error('请在本机解锁 PDF 后重新选择。');
    throw new Error('未能读取 PDF。请确认文件完整，或用教务系统重新导出。');
  } finally {
    window.clearTimeout(timer);
    await task.destroy();
  }
  return parsePdfSpans(spans);
}
