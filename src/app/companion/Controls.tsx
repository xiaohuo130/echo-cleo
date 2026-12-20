import { useState } from 'react';
import { LEADS, isTime, leadLabel, localDay, slotLabel, type AgendaItem, type CompanionPrefs, type Notice, type Slot } from './agenda';

export function Glyph({ name, size = 16 }: { name: 'clock' | 'close' | 'fold' | 'check' | 'open' | 'import' | 'bell' | 'gear' | 'arrow'; size?: number }) {
  const paths = {
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6.8V12l3.5 2',
    close: 'M5 5l14 14M19 5 5 19',
    fold: 'M4 12h16',
    check: 'M4 12l5 5L20 6',
    open: 'M13 4h7v7M20 4 9 15M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4',
    import: 'M3 16v3a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-3M12 3v12m-5-5 5 5 5-5',
    bell: 'M6 10a6 6 0 1 1 12 0c0 3 1 5 2 6H4c1-1 2-3 2-6ZM10 20a3 3 0 0 0 4 0M12 2v2',
    gear: 'M4 7h8m4 0h4M4 17h3m4 0h9M16 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0M11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
    arrow: 'm9 5 7 7-7 7',
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
export function whenLabel(slot: Slot, prefs: CompanionPrefs) {
  const lead = slot.minutes ?? prefs.minutes;
  if (!prefs.enabled || lead < 0) return '不提醒';
  if (lead === 0) return '开始时提醒';
  return leadLabel(lead) + '提醒';
}

export function draftSlot(day: string, date = new Date()): Slot {
  const minute = date.getHours() * 60 + date.getMinutes();
  const next = date.getHours() === 23 ? Math.min(1438, minute + 1) : (date.getHours() + 1) * 60;
  const start = day === localDay(date) ? next : 9 * 60;
  const time = (n: number) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
  return { kind: 'task', day, start: time(start), end: time(Math.min(start + 60, 1439)), minutes: null };
}

export function SlotFields({ slot, onChange, prefs }: {
  slot: Slot; onChange: (next: Slot) => void; prefs: CompanionPrefs;
}) {
  const invalid = !isTime(slot.start) || !isTime(slot.end) || slot.start >= slot.end;
  const when = new Date(slot.day + 'T' + slot.start + ':00');
  when.setMinutes(when.getMinutes() - (slot.minutes ?? prefs.minutes));
  const prev = when.getDate() !== Number(slot.day.slice(-2));
  const alarm = when.toTimeString().slice(0, 5);
  return (
    <div className="slot-fields">
      <div className="slot-hours">
        <label>从<input value={slot.start} onChange={e => onChange({ ...slot, start: e.target.value })} aria-label="开始时间" type="time" required /></label>
        <label>到<input value={slot.end} onChange={e => onChange({ ...slot, end: e.target.value })} aria-label="结束时间" type="time" required /></label>
      </div>
      <div className="slot-prefs">
        <select aria-label="安排类型" value={slot.kind} onChange={e => onChange({ ...slot, kind: e.target.value === 'class' ? 'class' : 'task' })}>
          <option value="task">任务</option>
          <option value="class">课程</option>
        </select>
        <select aria-label="提前多久提醒" value={slot.minutes ?? 'auto'} onChange={e => onChange({ ...slot, minutes: e.target.value === 'auto' ? null : Number(e.target.value) })}>
          <option value="auto">默认 · {leadLabel(prefs.minutes)}</option>
          {[...LEADS, -1].map(n => <option key={n} value={n}>{leadLabel(n)}</option>)}
        </select>
      </div>
      <p className="slot-hint" role="status">
        {invalid ? '请填写同一天内的时段，结束要晚于开始。' : !prefs.enabled ? '时段提醒已在设置中关闭。' :
          slot.minutes === -1 ? '只记入手账。' : new Date(slot.day + 'T' + slot.end).getTime() <= Date.now() ?
            '这段时间已经过去，只记入手账。' : when.getTime() < Date.now() ? '原提醒时间已过，保存后提醒一次。' :
            `${prev ? '前一天 ' : ''}${alarm} 提醒你。`}
      </p>
    </div>
  );
}

export type Dismiss = (key: string, review?: 'snooze' | 'mute') => void;

export function NoticeCard({ notices, dismiss, mode, onView, onComplete }: {
  notices: Notice[]; dismiss: Dismiss; mode: CompanionPrefs['mode']; onView?: (notice: Notice) => void;
  onComplete?: () => void;
}) {
  const notice = notices[0];
  if (!notice) return null;
  const review = notice.kind === 'review';
  return (
    <aside className="agenda-notice" key={notice.key} role="status" aria-live="polite">
      <div className="notice-words">
        <small>{review ? '每日复习' : notice.kind === 'class' ? '上课提醒' : '任务提醒'}{notices.length > 1 && ` · 还有 ${notices.length - 1} 条`}</small>
        <strong title={notice.title}>{notice.title}</strong>
        <span>{!review && notice.caption + ' · '}{notice.detail}</span>
      </div>
      {mode !== 'system' && <img className={'notice-art ' + mode} src={mode === 'bell' ? '/companion/bell.png' : '/companion/peek.png'} alt="" />}
      <div className="notice-actions">
        <button type="button" onClick={() => dismiss(notice.key)}>{notices.length > 1 ? '下一条' : '知道了'}</button>
        {review && <>
          <button type="button" onClick={() => dismiss(notice.key, 'snooze')}>10 分钟后</button>
          <button type="button" onClick={() => dismiss(notice.key, 'mute')}>今天不再提醒</button>
        </>}
        {!review && onView && <button type="button" onClick={() => onView(notice)}>查看安排</button>}
        {onComplete && <button type="button" aria-label={'从提醒完成 ' + notice.title} onClick={onComplete}>标为完成</button>}
      </div>
    </aside>
  );
}

export function TimedRow({ item, prefs, editable, onComplete, onEdit, onDelete }: {
  item: AgendaItem & { slot: Slot }; prefs: CompanionPrefs; editable: boolean;
  onComplete: () => void; onEdit: () => void; onDelete: () => void;
}) {
  const { slot } = item;
  const [deleting, setDeleting] = useState(false);
  return <li className={`scheduled-row${item.done ? ' is-done' : ''}`}>
    <button className="schedule-check" type="button" onClick={onComplete} disabled={!editable || item.done}
      aria-label={item.done ? '已完成' : '完成 ' + item.title}>{item.done && <Glyph name="check" size={14}/>}</button>
    <span className="schedule-range" aria-label={slotLabel(slot)}><b>{slot.start}</b><small>{slot.end}</small></span>
    <button className="schedule-info" type="button" disabled={!editable || item.done} onClick={onComplete} title={item.title}
      aria-label={item.done || !editable ? item.title : '标为完成 ' + item.title}>
      <strong>{item.title}</strong><span>{slot.kind === 'class' ? '课程' : '任务'} · {item.done ? '已完成' : whenLabel(slot, prefs)}</span>
    </button>
    {editable && !item.done && (deleting ? <>
      <button type="button" className="schedule-delete" onClick={onDelete}>确认删除</button>
      <button type="button" className="schedule-op" onClick={() => setDeleting(false)}>取消</button>
    </> : <>
      <button type="button" aria-label={'修改时段 ' + item.title} className="schedule-op" onClick={onEdit}>改</button>
      <button type="button" aria-label={'删除 ' + item.title} className="schedule-op" onClick={() => setDeleting(true)}>删</button>
    </>)}
  </li>;
}
