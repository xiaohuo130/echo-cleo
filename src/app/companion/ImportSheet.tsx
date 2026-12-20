import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Task } from '../../types';
import { todayKey } from '../../lib/taskStore';
import { slotLabel, type Slots } from './agenda';
import { EXAMPLE, parseTimetable, type ImportReport, type Lesson } from './timetable';
import { WEEKLY_EXAMPLE, fromText, hasWeekHeader, readTableFile } from './tableFiles';
import { defaultTerm, hasMixedHours, profiles, storeTerm } from './periods';
import { expandWeekly, verifyTerm, type WeeklyTable, type TermSettings } from './weekly';
import { TermFields } from './TermFields';
import { Glyph } from './Controls';

const csv = (text: string) => 'data:text/csv;charset=utf-8,' + encodeURIComponent('\uFEFF' + text);
const message = (e: unknown) => e instanceof Error ? e.message : '请检查文件格式。';
const empty = (): ImportReport => ({ lessons: [], duplicate: 0, skipped: 0, invalid: [] });
const lessonKey = ({ title, slot }: Lesson) => JSON.stringify([title, slot.day, slot.start, slot.end]);

export function ImportSheet({ tasks, slots, onClose, onConfirm }: {
  tasks: Task[]; slots: Slots; onClose: () => void; onConfirm: (lessons: Lesson[]) => boolean;
}) {
  const today = todayKey();
  const input = useRef<HTMLInputElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const [text, setText] = useState('');
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [weekly, setWeekly] = useState<{ table: WeeklyTable; term: TermSettings }>();
  const [review, setReview] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  // 切换步骤时，原按钮可能卸载。保持焦点在课表内，避免底下手账被空格误勾。
  useLayoutEffect(() => {
    sheet.current?.focus({ preventScroll: true });
  }, [!!weekly, review, busy]);
  useLayoutEffect(() => () => {
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.journal-import')?.focus({ preventScroll: true }));
  }, []);
  const template = EXAMPLE + '\n' + today + ',09:00,10:00,高等数学,1\n';
  const weekTemplate = WEEKLY_EXAMPLE + '\n周一,1-2,高等数学,1-16周,教学楼301,\n周三,3-4,大学英语,2-16周(双),教学楼102,\n';
  const known = useMemo(() => tasks.filter(t => !t.deleted && slots[t.id])
    .map(t => ({ title: t.title, slot: slots[t.id] })), [tasks, slots]);
  const result = useMemo(() => {
    if (weekly && !review) return;
    if (!weekly && !text.trim()) return;
    try {
      if (weekly) return expandWeekly(weekly.table, weekly.term, new Date(), known);
      const parsed = parseTimetable(text, today, known);
      const now = Date.now();
      const future = parsed.lessons.filter(l => new Date(l.slot.day + 'T' + l.slot.end).getTime() > now);
      return { ...parsed, lessons: future, skipped: parsed.skipped + parsed.lessons.length - future.length };
    } catch (e) {
      return { ...empty(), invalid: [message(e)] };
    }
  }, [text, today, weekly, review, known]);
  const selected = result?.lessons.filter(l => !excluded.has(lessonKey(l))) ?? [];
  const clockError = weekly && !review ? verifyTerm(weekly.table, weekly.term) : '';
  const move = (next: boolean) => {
    setReview(next);
    setPasting(false);
    setError('');
    setExcluded(new Set());
    if (sheet.current) sheet.current.scrollTop = 0;
  };
  function editText(value: string, label = '') {
    setSource(label);
    setError('');
    setText(value);
    setExcluded(new Set());
  }
  function setTable(table: WeeklyTable) {
    setWeekly({ table, term: defaultTerm(table) });
    setText('');
    move(false);
  }
  async function read(file?: File) {
    if (!file || busy) return;
    editText('');
    setWeekly(undefined);
    setBusy(true);
    try {
      const parsed = await readTableFile(file);
      if (parsed.table) setTable(parsed.table);
      else editText(parsed.text, file.name);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  const pasteWeekly = !weekly && hasWeekHeader(text);
  function confirm() {
    if (!selected.length) return;
    const now = Date.now();
    const fresh = selected.filter(l => new Date(l.slot.day + 'T' + l.slot.end).getTime() > now);
    if (fresh.length !== selected.length) {
      setExcluded(new Set([...excluded, ...selected.filter(l => !fresh.includes(l)).map(lessonKey)]));
      setError('已取消刚刚结束的课程，请再核对一次。');
      return;
    }
    if (!onConfirm(fresh)) { setError('写入失败，请检查本机存储和日期。'); return; }
    if (weekly) storeTerm(weekly.table, weekly.term);
  }

  return (
    <div className="timetable-veil">
      <section ref={sheet} tabIndex={-1} role="dialog" aria-modal="true" aria-label="导入课表"
        className={'timetable-sheet' + (weekly ? ' is-weekly' : '')}
        onKeyDown={e => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
            e.stopPropagation();
            onClose();
          }
        }}>
        <div className="sheet-heading">
          <h2>{weekly ? review ? '核对上课日期' : '确认学期与课时' : '导入课表'}</h2>
          <button type="button" aria-label="关闭导入" onClick={onClose}><Glyph name="close" /></button>
        </div>
        <input hidden type="file" accept=".pdf,.xlsx,.docx,.csv,.tsv,.ics,.txt,.json" ref={input}
          onChange={e => { void read(e.target.files?.[0]); e.target.value = ''; }}/>
        {!weekly ? <>
          <button className="file-choice" type="button" disabled={busy} onClick={() => input.current?.click()}>
            <Glyph name="import" size={23}/><b>{busy ? '正在本机读取…' : '选择课表文件'}</b>
            <span>教务 PDF 表格版或列表版 · Excel (.xlsx) · Word (.docx)</span>
            <span>CSV · TSV · ICS 日历 · TXT · JSON</span>
          </button>
          <p>文件只在本机读取，确认后才写入手账。Excel 和 Word 请按模板分列，课表放在第一张表。</p>
          <div className="sheet-tools">
            <span>{source || '也可以粘贴表格'}</span>
            <a download="知响-周课表模板.csv" href={csv(weekTemplate)}>周次模板</a>
            <a download="知响-日期模板.csv" href={csv(template)}>日期模板</a>
          </div>
          <textarea aria-label="粘贴课表" disabled={busy} placeholder={template} value={text} maxLength={1048576}
            onChange={e => editText(e.target.value)}/>
          {!text && <p>周次模板适合整学期课表。日期模板按周重复，最后一列可留空。ICS 支持单次或按周重复。</p>}
        </> : !review ? <TermFields table={weekly.table} term={weekly.term} onPasteChange={setPasting} onChange={term => {
          setWeekly({ ...weekly, term }); setError('');
        }}/> : <div className="term-intro">
          <b>{profiles.find(p => p.id === weekly.term.profile)?.name ?? '我的作息'}</b>
          <span>{weekly.term.first} 至 {weekly.term.end}　{hasMixedHours(weekly.term) ? '按逐节作息' : '每节 ' + weekly.term.duration + ' 分钟'}</span>
        </div>}
        {result && !pasteWeekly && <div className="sheet-results" aria-live="polite">
          <b>将写入 {selected.length} 节课</b>
          <span>跳过 {result.duplicate} 节重复、{result.skipped} 节已结束或学期外的课</span>
          {!!result.invalid.length && <p role="alert">有 {result.invalid.length} 条无法导入。{result.invalid[0]}</p>}
          {!!result.lessons.length && <>
            <p>遇到停课或调课，可取消勾选。确认后只写入选中的课。</p>
            <ul>
              {result.lessons.map(lesson => {
                const key = lessonKey(lesson), { title, slot } = lesson;
                return <li key={key}><label>
                  <input type="checkbox" checked={!excluded.has(key)} onChange={e => {
                    const next = new Set(excluded);
                    if (e.target.checked) next.delete(key); else next.add(key);
                    setExcluded(next);
                  }}/>
                  <time>{slot.day.slice(5)} 周{'日一二三四五六'[new Date(slot.day + 'T12:00').getDay()]}　{slotLabel(slot)}</time>
                  <span>{title}</span>
                </label></li>;
              })}
            </ul>
          </>}
          {!result.lessons.length && !result.invalid.length && <p>
            {result.duplicate ? '剩余课程已在手账里，不会重复添加。' : '这段时间没有待导入的课程，请核对起始周和结束日。'}</p>}
        </div>}
        {(error || clockError) && <p role="alert">{error || clockError}</p>}
        <div className="sheet-actions">
          {weekly && <button type="button" className="paper-link sheet-back" onClick={() => {
            if (!review) setWeekly(undefined);
            move(false);
          }}>{review ? '返回修改作息' : '重选文件'}</button>}
          <button type="button" className="paper-link" onClick={onClose}>取消</button>
          {pasteWeekly ? <button type="button" className="paper-primary" onClick={() => {
            try {
              const parsed = fromText(text);
              if (parsed.table) setTable(parsed.table);
            } catch (e) { setError(message(e)); }
          }}>识别周课表</button> : weekly && !review ?
            <button type="button" className="paper-primary" disabled={!!clockError || pasting} onClick={() => move(true)}>确认课时，预览日期</button> :
            <button type="button" className="paper-primary" disabled={!selected.length || busy} onClick={confirm}>
              {result?.invalid.length ? '仅导入有效课程' : '确认导入'}
            </button>}
        </div>
      </section>
    </div>
  );
}
