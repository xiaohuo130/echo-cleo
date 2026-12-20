import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import {
  DEFAULT_PREFS, localDay, modes, readMap, slotLabel, validSlot, writeMap, type AgendaItem, type Slot,
} from './agenda';
import {
  desktop, isBackground, onDesktop, openMain, sendRequest, type Snapshot,
} from './bridge';
import { Glyph, NoticeCard, SlotFields, draftSlot, whenLabel } from './Controls';
import './style.css';
import './journal.css';

const POS = 'echo.companion.position.v1';
function readPoint() {
  const { x, y } = readMap(POS);
  return typeof x === 'number' && Number.isInteger(x) && Math.abs(x) <= 1e6
    && typeof y === 'number' && Number.isInteger(y) && Math.abs(y) <= 1e6
    ? { x, y } : null;
}
const blank: Snapshot = {
  day: localDay(new Date()), welcome: true, items: [], prefs: DEFAULT_PREFS, theme: 'paper', notices: [], error: '',
};

type Frame = 'hidden' | 'edge' | 'journal';
function Journal() {
  const [data, setData] = useState(blank);
  const [background, setBackground] = useState(false);
  const [ready, setReady] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState('');
  const [slot, setSlot] = useState<Slot | undefined>();
  const [groups, setGroups] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const focus = useRef(false);
  const request = useRef(Promise.resolve());
  const drag = useRef<{
    id: number; x: number; y: number; grip: { x: number; y: number };
    moved: boolean; waiting: boolean; released: boolean;
  } | null>(null);
  const anchor = useRef(readPoint());
  const { items, day, prefs, notices, theme } = data;
  const mode = prefs.mode;
  const view: Frame = !ready || data.welcome ? 'hidden'
    : expanded ? 'journal' : background && mode !== 'system' ? 'edge' : 'hidden';

  function expand(user: boolean) {
    focus.current = user;
    setExpanded(true);
    void isBackground().then(setBackground);
    void sendRequest({ type: 'sync' });
  }
  function fold() {
    setExpanded(false);
    setSlot(undefined);
  }
  function closeAll() {
    // 与「收起」区分。关闭所有小窗是持久偏好，之后只走系统通知。
    setBackground(false);
    fold();
    void sendRequest({ type: 'mode', mode: 'system' })
      .catch(() => { setExpanded(true); setLocalError('未能关闭小窗，请重试。'); });
  }
  function frame(next: Frame, activate = false) {
    if (!desktop) return;
    const point = anchor.current;
    request.current = request.current.then(() =>
      invoke<void>('companion_frame', { frame: next, anchor: point, focus: activate }),
    ).catch(() => setLocalError('小窗位置更新失败，请从托盘重新打开。'));
  }
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    if (!desktop) return;
    drag.current = null;
    frame(view, focus.current);
    focus.current = false;
  }, [view]);
  useEffect(() => { setSlot(undefined); }, [day]);
  useEffect(() => {
    if (expanded && ready && data.welcome) {
      fold();
      void openMain();
    }
  }, [expanded, ready, data.welcome]);

  useEffect(() => {
    if (!desktop) return;
    let received = false;
    const stops = [
      onDesktop<Snapshot>('snapshot', snap => {
        received = true;
        setData(snap);
        setReady(true);
        setBusy(false);
      }),
      onDesktop<boolean>('background', hidden => {
        setBackground(hidden);
        if (!hidden) fold();
        else void sendRequest({ type: 'sync' });
      }),
      onDesktop('journal', () => expand(true)),
      onDesktop('notice', () => expand(false)),
      onDesktop('fold', fold),
      onDesktop('close', closeAll),
      onDesktop('reset', () => {
        drag.current = null;
        anchor.current = null;
        writeMap(POS, {});
        frame(viewRef.current);
      }),
    ];
    void isBackground().then(setBackground);
    void sendRequest({ type: 'sync' });
    const retry = window.setInterval(() => {
      if (received) window.clearInterval(retry);
      else void sendRequest({ type: 'sync' });
    }, 600);
    return () => {
      stops.forEach(stop => stop());
      window.clearInterval(retry);
    };
  }, []);

  function start(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    drag.current = {
      id: e.pointerId, x: e.screenX, y: e.screenY,
      grip: { x: Math.round(e.clientX), y: Math.round(e.clientY) },
      moved: false, waiting: false, released: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const origin = drag.current;
    if (!origin || origin.id !== e.pointerId || origin.released) return;
    origin.released = e.type !== 'pointermove' || !(e.buttons & 1);
    if (!origin.moved && Math.hypot(e.screenX - origin.x, e.screenY - origin.y) < 4) return;
    origin.moved = true;
    // 移动事件合并。松手时再校正一次，确保短距离快速拖动也能保存。
    if (origin.waiting && !origin.released) return;
    origin.waiting = true;
    const released = origin.released;
    request.current = request.current.then(async () => {
      if (drag.current !== origin || viewRef.current !== 'edge') return;
      const point = await invoke<{ x: number; y: number }>('companion_drag', { grip: origin.grip });
      origin.waiting = false;
      if (origin !== drag.current) return;
      anchor.current = point;
      if (released) writeMap(POS, point);
    }).catch(() => {
      origin.waiting = false;
      setLocalError('拖动未成功，请重试或在设置中重置位置。');
    });
  }

  async function submit() {
    if (busy || !text.trim() || (slot && !validSlot(slot))) return;
    if (day !== localDay(new Date())) {
      await sendRequest({ type: 'sync' });
      setLocalError('日期已更新，请检查时间后再记下。');
      return;
    }
    setLocalError('');
    setBusy(true);
    try {
      await sendRequest({ type: 'add', day, entry: { title: text.trim(), slot } });
      setSlot(undefined);
      setText('');
    } catch {
      setLocalError('未能同步，请重试。');
      setBusy(false);
    }
  }

  if (view === 'hidden') return null;
  if (view === 'edge') return (
    <button type="button" className={'desk-handle ' + mode} onPointerDown={start} onPointerMove={move}
      onPointerUp={move} onPointerCancel={() => { if (drag.current) drag.current.released = true; }}
      onClick={e => { if (!e.detail || !drag.current?.moved) expand(true); }}
      aria-label={modes[mode] + '，展开今日手账'} title="单击打开今日手账，按住可以拖动">
      <img src={mode === 'bell' ? '/companion/bell.png' : '/companion/peek.png'} alt="" draggable={false}/>
      {!!notices.length && <span className="handle-dot" />}
    </button>
  );
  const date = new Date(day + 'T12:00:00');
  const done = items.filter(t => t.done).length;
  // 通知和清单分开显示，来提醒时也不移动勾选位置。
  const rows: { group?: AgendaItem['group']; entries: AgendaItem[] }[] = [];
  for (const t of items) {
    const last = rows[rows.length - 1];
    if (t.group && last?.group?.id === t.group.id) last.entries.push(t);
    else rows.push({ group: t.group, entries: [t] });
  }
  function complete(item: AgendaItem) {
    if (item.done) return;
    void sendRequest({ type: 'done', id: item.id, day })
      .catch(() => setLocalError('勾选未同步，请重试。'));
  }
  function entry(t: AgendaItem) {
    return <li key={t.id} className={'journal-row' + (t.done ? ' is-done' : '') + (t.id === current?.id ? ' is-current' : '')}>
      <button type="button" className="schedule-check" aria-label={(t.done ? '已完成 ' : '完成 ') + t.title}
        disabled={t.done} onClick={() => complete(t)}>
        {t.done && <Glyph name="check" size={13}/>}
      </button>
      <button type="button" className="journal-text" disabled={t.done}
        onClick={() => complete(t)} aria-label={(t.done ? '完成记录 ' : '标为完成 ') + t.title}>
        <b title={t.title}>{t.title}</b>
        <span>{t.slot && slotLabel(t.slot) + ' · '}{t.done ? '已完成' : t.slot ? whenLabel(t.slot, prefs) : t.repeat ? '每天一遍' : '不限时段'}</span>
      </button>
    </li>;
  }
  const current = items.find(t => !t.done && t.id === notices[0]?.id && notices[0]?.day === day);
  return (
    <main className="desktop-journal" onKeyDown={e => {
      if (e.key === 'Escape') { if (slot) setSlot(undefined); else fold(); }
    }}>
      <header className="journal-head">
        <button type="button" className="journal-brand" title="回到主窗口" onClick={() => void openMain()}>
          <img src="/brand/echo.png" alt=""/><span>打开知响</span><Glyph name="open" size={12}/>
        </button>
        <button type="button" title="桌宠与提醒" aria-label="桌宠与提醒" onClick={() => void openMain(true)}><Glyph name="gear" size={18}/></button>
        <button type="button" title="收起手账，保留边缘入口" aria-label="收起手账" onClick={fold}><Glyph name="fold" size={17}/></button>
        <button type="button" aria-label="关闭全部小窗" title="关闭所有小窗，改为仅系统通知。可在托盘中重新开启。" onClick={closeAll}><Glyph name="close" size={16}/></button>
      </header>
      <div className="journal-page">
        <div className="journal-title">
          <h1>今日手账</h1>
          <span>{date.getMonth() + 1} 月 {date.getDate()} 日　周{'日一二三四五六'[date.getDay()]}</span>
        </div>
        <NoticeCard notices={notices} mode={mode} dismiss={(key, review) => void sendRequest({ type: 'dismiss', key, review })}
          onComplete={current ? () => complete(current) : undefined}/>
        {(localError || data.error) && <p className="journal-warning" role="alert">{localError || data.error}</p>}
        <ol className="journal-list">
          {!items.length && <li className="journal-empty">
            {mode !== 'system' && <img src={mode === 'bell' ? '/companion/bell.png' : '/companion/peek.png'} alt=""/>}
            <b>今天还没有安排。</b>
            <span>在下面写一件小事吧。</span>
          </li>}
          {rows.map(({ group, entries }) => {
            if (!group) return entry(entries[0]);
            const count = entries.filter(t => t.done).length;
            const all = count === entries.length;
            const open = !!groups[group.id];
            return <li key={group.id}>
              <div className={'journal-row' + (all ? ' is-done' : '')}>
                <button type="button" className="schedule-check" disabled={all} role="checkbox"
                  aria-checked={all ? true : count ? 'mixed' : false}
                  aria-label={(all ? '整组已完成 ' : '完成整组 ') + group.name}
                  title={all ? '整组已完成' : '完成本组剩余的 ' + (entries.length - count) + ' 项'}
                  onClick={() => void sendRequest({ type: 'done-group', group: group.id, day })
                    .catch(() => setLocalError('勾选未同步，请重试。'))}>
                  {all ? <Glyph name="check" size={13}/> : count ? '−' : null}
                </button>
                <button type="button" className="journal-text" aria-expanded={open}
                  onClick={() => setGroups(prev => ({ ...prev, [group.id]: !open }))}>
                  <b>{group.name}</b>
                  <span>{count} / {entries.length} 做完 · {open ? '收起' : '展开'}</span>
                </button>
              </div>
              {open && <ul className="journal-children">{entries.map(entry)}</ul>}
            </li>;
          })}
        </ol>
        <form className="desktop-compose" onSubmit={e => { e.preventDefault(); void submit(); }}>
          {slot && <SlotFields slot={slot} onChange={setSlot} prefs={prefs}/>}
          <div className="journal-entry">
            <input aria-label="在小窗添加任务" placeholder="写一件今天要做的事" value={text}
              maxLength={80} onChange={e => setText(e.target.value)}/>
            <button type="button" className="paper-link" aria-label="设置时段" title="设置时段" aria-pressed={!!slot}
              onClick={() => setSlot(slot ? undefined : draftSlot(day))}><Glyph name="clock" size={17}/></button>
            <button type="submit" className="paper-primary" disabled={!text.trim() || busy || !!(slot && !validSlot(slot))}>记下</button>
          </div>
        </form>
      </div>
      <footer className="journal-bottom">
        <span>完成 {done} / {items.length}</span>
        <button type="button" title="切换屏幕边缘的入口" onClick={() => void sendRequest({ type: 'mode', mode: mode === 'cleo' ? 'bell' : 'cleo' })}>
          {mode === 'cleo' ? '换成风铃' : '换成可莉欧'}
        </button>
        <button type="button" className="fold-link" onClick={fold}>收起</button>
      </footer>
    </main>
  );
}
createRoot(document.getElementById('journal')!).render(<Journal />);
