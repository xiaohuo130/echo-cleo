import { useEffect, useRef, useState } from 'react';
import type { Task } from '../../types';
import { dayTasks, todayKey } from '../../lib/taskStore';
import { loadReminder, markFired, muteToday, playChime, stopChime, reminderDue, saveReminder, snooze, type Reminder } from '../reminder';
import {
  createEntry, dueNotices, loadPrefs, loadSlots, noticeTime, orderedItems, PREF_KEY, readMap,
  RECEIPTS_KEY, recordNotices, SLOTS_KEY, slotFor, validSlot, writeMap,
  type CompanionPrefs, type Entry, type Notice, type Receipts, type Slot,
} from './agenda';
import {
  desktop, isBackground, onDesktop, sendSnapshot, showNotice, systemNotify, type Request, type Snapshot,
} from './bridge';

type Owner = {
  tasks: Task[];
  archive: Task[];
  append: (tasks: Task[]) => void;
  complete: (id: string | string[], day: string) => void;
  openSettings: () => void;
  updateDay: () => void;
  theme: string;
  welcome: boolean;
};

/** 主窗口是唯一写入任务、派发提醒的地方。桌宠只收今日清单，不能接触 AI 设置等数据。 */
export function useAgenda(owner: Owner) {
  const [prefs, setPrefs] = useState(loadPrefs);
  const [slots, setSlots] = useState(loadSlots);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [error, setError] = useState('');
  const [review, setReview] = useState(loadReminder);
  const sent = useRef<Receipts>(readMap(RECEIPTS_KEY) as Receipts);
  const day = todayKey();
  const latest = useRef(owner);
  latest.current = owner;

  function persist(key: string, value: object) {
    const ok = writeMap(key, value);
    setError(ok ? '' : '本机存储空间不足，未保存更改。请先清理存储空间。');
    return ok;
  }
  function changePrefs(update: Partial<CompanionPrefs>) {
    const next = { ...prefs, ...update };
    if (!persist(PREF_KEY, next)) return;
    setPrefs(next);
    if (!next.sound || next.mode === 'system') stopChime();
    if (!next.enabled) setNotices(list => list.filter(n => n.kind === 'review'));
  }
  function changeReview(next: Reminder) {
    saveReminder(next);
    setReview(next);
    setNotices(list => list.filter(n => n.kind !== 'review'));
  }
  function changeSlot(id: string, slot?: Slot) {
    const next = { ...slots };
    if (slot && validSlot(slot)) next[id] = slot;
    else delete next[id];
    if (!persist(SLOTS_KEY, next)) return false;
    setSlots(next);
    setNotices(list => list.filter(n => n.id !== id));
    return true;
  }
  function addEntries(entries: Entry[], date: string) {
    if (entries.length === 0 || date < todayKey()) return false;
    const next = { ...slots };
    const additions: Task[] = [];
    for (const entry of entries) {
      if (!entry.title.trim() || (entry.slot && (!validSlot(entry.slot) || entry.slot.day < todayKey()))) return false;
      const task = createEntry(entry, date);
      additions.push(task);
      if (entry.slot) next[task.id] = entry.slot;
    }
    if (entries.some(e => e.slot)) {
      if (!persist(SLOTS_KEY, next)) return false;
      setSlots(next);
    }
    owner.append(additions);
    return true;
  }
  function dismiss(key: string, action?: 'snooze' | 'mute') {
    const notice = notices.find(n => n.key === key);
    if (notice) stopChime();
    if (action && notice?.kind === 'review') {
      changeReview(action === 'mute' ? muteToday(loadReminder()) : snooze(loadReminder()));
    }
    setNotices(list => list.filter(n => n.key !== key));
  }

  const { tasks, archive, theme, welcome } = owner;
  const snapshot = (): Snapshot => ({
    day, prefs, theme, notices, error, welcome,
    items: welcome ? [] : orderedItems(dayTasks(tasks, archive, day), slots, day),
  });
  const actions = useRef<(msg: Request) => void>(() => {});
  actions.current = msg => {
    if (welcome && msg.type !== 'sync') return;
    switch (msg.type) {
      case 'sync':
        void sendSnapshot(snapshot());
        break;
      case 'add':
        if (msg.day === todayKey()) addEntries([msg.entry], msg.day);
        else owner.updateDay();
        break;
      case 'done':
        if (msg.day === todayKey() && dayTasks(tasks, archive, msg.day).some(t => t.id === msg.id && !t.done)) {
          owner.complete(msg.id, msg.day);
        }
        break;
      case 'done-group':
        if (msg.day === todayKey()) {
          const ids = snapshot().items.filter(t => t.group?.id === msg.group && !t.done).map(t => t.id);
          if (ids.length) owner.complete(ids, msg.day);
        }
        break;
      case 'mode': changePrefs({ mode: msg.mode }); break;
      case 'dismiss': dismiss(msg.key, msg.review); break;
    }
  };

  useEffect(() => {
    if (desktop) void sendSnapshot(snapshot());
  }, [tasks, archive, slots, prefs, day, theme, notices, error, welcome]);

  useEffect(() => {
    if (notices.length === 0) stopChime();
  }, [notices.length]);

  const tick = useRef<() => void>(() => {});
  tick.current = () => {
    if (welcome) return;
    const now = new Date();
    if (todayKey(now) !== day) owner.updateDay();
    const due = dueNotices(tasks, slots, prefs, sent.current, now);
    if (due.length) {
      sent.current = recordNotices(sent.current, due, now.getTime());
      persist(RECEIPTS_KEY, sent.current);
    }
    const r = loadReminder();
    if (reminderDue(r, now)) {
      const next = markFired(r, now);
      saveReminder(next);
      setReview(next);
      due.push({
        kind: 'review', day: todayKey(now), key: 'review/' + now.getTime(), title: '要一起复习吗？',
        caption: '每日复习', detail: '有空就去庭院的书桌看看。', expires: now.getTime() + 60 * 60_000,
      });
    }
    setNotices(list => {
      if (!list.length) return list;
      const live = list.filter(n => {
        if (n.expires <= now.getTime()) return false;
        if (!n.id) return true;
        const task = tasks.find(t => t.id === n.id);
        return task && slotFor(task, slots, n.day) && !dayTasks([task], [], n.day)[0]?.done;
      });
      const next = live.map(n => {
        if (n.starts === undefined) return n;
        const label = noticeTime(n.starts, n.expires, now);
        return label.detail === n.detail && label.caption === n.caption ? n : { ...n, ...label };
      });
      return list.length === next.length && next.every((n, i) => n === list[i]) ? list : next;
    });
    if (!due.length) return;
    const first = due[0];
    const more = due.length > 1 ? ` 等 ${due.length} 件` : '';
    const inApp = () => setNotices(list => [...list, ...due]);
    if (desktop && prefs.mode === 'system') {
      void systemNotify(first.title + more, `${first.caption} · ${first.detail}`, prefs.sound)
        .then(() => setError(''))
        .catch(() => {
          setError('Windows 通知未送达，请在系统里检查知响的通知权限，或改用可莉欧和风铃。');
          inApp();
        });
    } else {
      inApp();
      if (prefs.sound) playChime(prefs.volume);
      if (desktop) void isBackground().then(hidden => {
        if (hidden) return showNotice(first.key);
      });
    }
  };

  useEffect(() => {
    const check = () => tick.current();
    const timer = window.setInterval(check, desktop ? 60_000 : 10_000);
    const cleanups = [
      onDesktop('tick', check),
      onDesktop('settings', () => latest.current.openSettings()),
      onDesktop<Request>('action', msg => actions.current(msg)),
    ];
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      cleanups.forEach(fn => fn());
      stopChime();
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  useEffect(() => {
    tick.current();
  }, [tasks, slots, prefs, welcome, review.at, review.off, day]);

  return {
    prefs, changePrefs, review, changeReview, slots, changeSlot, addEntries,
    notices, dismiss, error, clearError: () => setError(''),
  };
}
export type Agenda = ReturnType<typeof useAgenda>;
