import { unzipSync } from 'fflate';

/** 只取第一张表涉及的 XML，绝不执行宏、公式、链接或嵌入对象。 */
function parts(bytes: ArrayBuffer, word: boolean) {
  let total = 0;
  let count = 0;
  try {
    return unzipSync(new Uint8Array(bytes), { filter: f => {
      if (++count > 4096) throw new Error();
      if (word ? f.name !== 'word/document.xml'
        : !/^xl\/(?:sharedStrings|workbook|_rels\/workbook\.xml|worksheets\/sheet\d+)\.(?:xml|rels)$/.test(f.name)) return false;
      total += f.originalSize;
      if (total > 12 * 1024 * 1024 || f.originalSize > 5 * 1024 * 1024) throw new Error();
      return true;
    } });
  } catch {
    throw new Error('无法读取 Office 课表。请解锁文件，或只留下本学期的表格后再试。');
  }
}

function xml(data: Uint8Array) {
  if (!data) throw new Error('没有找到需要的表格。');
  const content = new TextDecoder().decode(data);
  if (/<!DOCTYPE|<!ENTITY/i.test(content)) throw new Error('请另存为不含外部引用的课表。');
  const doc = new DOMParser().parseFromString(content, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('课表的 XML 格式有误。');
  return doc;
}
const tags = (parent: Element | Document, name: string) => Array.from(parent.getElementsByTagNameNS('*', name));
const text = (parent: Element) => tags(parent, 't').map(n => n.textContent ?? '').join('').trim();
function column(ref: string) {
  let value = 0;
  for (const ch of ref.match(/^[A-Z]+/)?.[0] ?? '') value = 26 * value + ch.charCodeAt(0) - 64;
  return value - 1;
}
export function readOffice(bytes: ArrayBuffer, ext: 'xlsx' | 'docx') {
  const files = parts(bytes, ext === 'docx');
  if (ext === 'docx') {
    const doc = xml(files['word/document.xml']);
    const first = tags(doc, 'tbl')[0];
    if (!first) throw new Error('Word 文件中没有表格，请插入按列填写的课表。');
    const rows = tags(first, 'tr').map(row => tags(row, 'tc').map(text));
    if (rows.length > 3000) throw new Error('请按学期拆分表格。');
    return { rows, mac: false };
  }
  const workbook = xml(files['xl/workbook.xml']);
  const mac = /^(?:true|1)$/.test(tags(workbook, 'workbookPr')[0]?.getAttribute('date1904') ?? '');
  const rels = xml(files['xl/_rels/workbook.xml.rels']);
  const sheet = tags(workbook, 'sheet')[0];
  const id = sheet?.getAttribute('r:id');
  const target = tags(rels, 'Relationship').find(r => r.getAttribute('Id') === id)?.getAttribute('Target');
  if (!target || !/^(?:\/?xl\/)?worksheets\/sheet\d+\.xml$/.test(target)) throw new Error('请把课表放到第一个工作表。');
  const name = 'xl/' + target.replace(/^\/?xl\//, '');
  const doc = xml(files[name]);
  const shared = files['xl/sharedStrings.xml'] ? tags(xml(files['xl/sharedStrings.xml']), 'si').map(text) : [];
  const rows = tags(doc, 'row');
  if (rows.length > 3000) throw new Error('请按学期拆分工作表。');
  return { mac, rows: rows.map(row => {
    const cells: string[] = [];
    for (const cell of tags(row, 'c')) {
      const index = column(cell.getAttribute('r') ?? '');
      if (index < 0 || index >= 64) continue;
      const type = cell.getAttribute('t');
      const value = tags(cell, 'v')[0]?.textContent ?? '';
      if (tags(cell, 'f').length && !value) throw new Error('有公式没有计算结果，请粘贴为值后重试。');
      while (cells.length < index) cells.push('');
      cells[index] = (type === 's' ? shared[Number(value)] ?? '' : type === 'inlineStr' ? text(cell) : value).trim();
    }
    return cells;
  }) };
}
