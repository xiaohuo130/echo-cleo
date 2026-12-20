import { useState } from 'react';
import { isDay } from './agenda';
import { changeDuration, hasMixedHours, parsePeriodText, plusMinutes, profileTimes, profileGroups, timeValue } from './periods';
import { daysFrom, weekdayNames, type TermSettings, type WeeklyTable } from './weekly';

function ClassDuration({ term, onChange }: { term: TermSettings; onChange: (s: TermSettings) => void }) {
  // 保留编辑到一半的值，避免输入 45 期间用 4 分钟反复挪动整天的时间。
  const [draft, setDraft] = useState(String(term.duration));
  return <label className="duration">每节多少分钟
    <input type="number" min={10} max={180} value={draft} aria-label="每节课时长（分钟）"
      onChange={e => {
        const v = e.target.value, duration = Number(v);
        setDraft(v);
        const valid = Number.isInteger(duration) && duration >= 10 && duration <= 180;
        onChange({ ...term, duration, periods: valid ? changeDuration(term.periods, duration) : term.periods });
      }}/>
  </label>;
}

export function TermFields({ table, term, onChange, onPasteChange }: {
  table: WeeklyTable; term: TermSettings; onChange: (s: TermSettings) => void; onPasteChange: (open: boolean) => void;
}) {
  const last = Math.max(...table.courses.map(c => c.to));
  const maxWeek = Math.max(...table.courses.map(c => c.weeks[c.weeks.length - 1]));
  const [paste, setPaste] = useState(false);
  const [schedule, setSchedule] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const count = new Set(table.courses.map(c => c.title)).size;
  const breaks = [...new Set(term.periods.flatMap((p, i) => {
    const prev = term.periods[i - 1];
    if (!p.start || !prev?.end) return [];
    const gap = timeValue(p.start) - timeValue(prev.end);
    return gap >= 0 && gap <= 30 ? [gap] : [];
  }))].sort((a,b) => a - b);
  const skipped = term.periods.flatMap((p, i) => !p.start && !p.end ? [i + 1] : []);
  function edit(i: number, value: string, start: boolean) {
    const periods = term.periods.map((p, j) => i !== j ? p : start
      ? { start: value, end: plusMinutes(value, term.duration) } : { ...p, end: value });
    onChange({ ...term, periods });
  }
  return <>
    <div className="term-intro">
      <b>{table.term || '本学期'}</b>
      <span>{table.layout}　{count} 门课 · {table.courses.length} 条安排</span>
    </div>
    <div className="term-fields">
      <label className="profile-choice">学校与校区
        <select aria-label="学校与校区" value={term.profile}
          onChange={e => onChange({ ...term, ...profileTimes(e.target.value, last) })}>
          {term.profile === 'personal' && <option value="personal">我的作息</option>}
          {profileGroups.map(group => <optgroup key={group.label} label={group.label}>
            {group.options.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </optgroup>)}
        </select>
      </label>
      <ClassDuration key={term.profile + revision} term={term} onChange={onChange}/>
      <label>第一周的周一
        <input type="date" aria-label="第一周的周一" value={term.first} onChange={e => {
          const first = e.target.value;
          onChange({ ...term, first, end: isDay(first) && (!term.end || first > term.end)
            ? daysFrom(first, maxWeek * 7 - 1) : term.end });
        }}/>
      </label>
      <label>授课截至
        <input type="date" aria-label="授课截至" min={term.first} value={term.end}
          onChange={e => onChange({ ...term, end: e.target.value })}/>
      </label>
    </div>
    <div className="term-tools">
      <span>{hasMixedHours(term) ? '部分课时不同，以逐节时间为准。' : '学校不在列表里，可以粘贴学校的作息表。'}</span>
      <button type="button" className="paper-link" aria-expanded={paste} onClick={() => {
        setPaste(!paste); onPasteChange(!paste); setError('');
      }}>{paste ? '收起粘贴框' : '粘贴作息'}</button>
    </div>
    {paste && <div className="paste-periods">
      <textarea value={schedule} aria-label="粘贴上课作息" maxLength={4000}
        placeholder={'每行一节，保留节号可跳过空节。\n第一节 08:00–08:45\n第二节 08:55–09:40'}
        onChange={e => { setSchedule(e.target.value); setError(''); }}/>
      <button type="button" className="paper-link" disabled={!schedule.trim()} onClick={() => {
        try {
          onChange({ ...term, ...parsePeriodText(schedule, last) });
          setRevision(x => x + 1);
          setPaste(false);
          onPasteChange(false);
          setError('');
        } catch (e) { setError((e as Error).message); }
      }}>使用这份作息</button>
      {error && <p role="alert">{error}</p>}
    </div>}
    <details className="period-list">
      <summary>逐节核对与修改
        <span>{term.periods[0]?.start && term.periods[0].start + ' 开课'}
          {breaks.length > 0 && ' · 课间 ' + breaks.join(' / ') + ' 分钟'}
          {!!skipped.length && ' · 第 ' + skipped.join('、') + ' 节空缺'}</span>
      </summary>
      <div className="period-grid">
        {term.periods.map((p, i) => <div key={i}>
          <span>第 {i + 1} 节</span>
          <input aria-label={'第 ' + (i + 1) + ' 节开始'} type="time" value={p.start}
            onChange={e => edit(i, e.target.value, true)}/>
          <span>至</span>
          <input aria-label={'第 ' + (i + 1) + ' 节结束'} type="time" value={p.end}
            onChange={e => edit(i, e.target.value, false)}/>
        </div>)}
      </div>
    </details>
    <div className="week-review">
      <table aria-label="每周课程">
        <thead><tr><th>星期</th><th>节次</th><th>课程与地点</th><th>周次</th></tr></thead>
        <tbody>{table.courses.map((c, i) => <tr key={i}>
          <td>周{weekdayNames[c.weekday - 1]}</td><td>{c.from}{c.to === c.from ? '' : '–' + c.to}</td>
          <td>{c.title}{c.place && <small>{c.place}</small>}</td><td>{c.weekText}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p>请按校历确认日期与作息。导入后在本机记住作息。
      {!!table.untimed && <span>有 {table.untimed} 门课没有固定时段，不安排提醒。</span>}
    </p>
  </>;
}
