











import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { avatarImage, readAvatar } from './avatar';
import type { CardsStore, Task, WordCard } from '../types';
import {
  askWish,
  loadConfig,
  createTaskCard,
  refineWish,
  type WishPlan,
  type WishQuestion,
} from '../lib/ai';
import {
  DRAW_EVERY,
  MAX_DRAWS_PER_DAY,
  drawOne,
  drawnToday,
  earnedDraws,
  loadCards,
  saveCards,
} from '../lib/draw';
import {
  appendArchive,
  carryOver,
  dayTasks,
  daysLeft,
  doneOn,
  loadArchive,
  loadTasks,
  removeFromArchive,
  saveTasks,
  splitWish,
  streakDays,  todayKey,
  weekCounts,
  dateStrip,
} from '../lib/taskStore';
import { parseDue, parseSpanDays, type DueWhen } from './wishDates';
import SettingsModal, { type Pane } from './SettingsModal';
import Welcome from './Welcome';
import Album from './Album';
import WishSheet from './WishSheet';
import { LayeredCard } from '../features/cards/LayeredCard';
import { generateWordArt } from '../lib/cardArt';
import Sleep from './Sleep';
import AvatarModal from './AvatarModal';
import { useAgenda } from './companion/useAgenda';
import { Glyph, NoticeCard, SlotFields, TimedRow, draftSlot } from './companion/Controls';
import { completedDates, finishSeries, isLong, journalSections, journalTitle, loadSlots, markTasksDone, slotFor, validSlot, type Slot } from './companion/agenda';
const ImportSheet = lazy(() => import('./companion/ImportSheet').then(m => ({ default: m.ImportSheet })));

// 打开庭院时再加载世界、村民和室内面板。主页和桌宠不必提前解析整套世界代码。
const loadHome = () => import('./HomeWindow');
const HomeWindow = lazy(loadHome);
function warmHome() {
  // 预读失败时，正式打开仍由地图的重试入口负责。
  void loadHome().then(m => m.prepareHomeArt()).catch(() => {});
}

const DEMO_TASKS: Task[] = [
  { id: '1', title: '背 30 个单词', meta: '约 20 分钟', done: true, garden: true, day: todayKey(), createdAt: Date.now() - 3600e3, doneAt: Date.now() - 95 * 60 * 1000 },
  { id: '2', title: '高数 2.3 极限 · 10 题', meta: '约 40 分钟', done: true, garden: true, day: todayKey(), createdAt: Date.now() - 3600e3, doneAt: Date.now() - 26 * 60 * 1000 },
  { id: '3', title: '整理 C 语言错题本', meta: '约 25 分钟', done: false, garden: false, day: todayKey(), createdAt: Date.now() - 1800e3 },
  { id: '4', title: '给英语角 NPC 写三句台词', meta: '约 15 分钟', done: false, garden: false, day: todayKey(), createdAt: Date.now() - 900e3 },
];

export { groupTaskRows } from './companion/agenda';

/** 卡面是否是本次真画出来的图（生图接口返回 data: 或 http(s)），预生成的 /cards/… 兜底图不算 */
function isGeneratedArt(src: string | undefined): boolean {
  if (!src) return false;
  return !src.startsWith('/cards/') && !src.startsWith('cards/');
}

/** 1–31 的中文写法：十一 / 二十 / 三十一 */
function cnDay(n: number): string {
  const digits = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  if (n <= 9) return digits[n];
  if (n === 10) return '十';
  if (n < 20) return '十' + digits[n - 10];
  const tens = Math.floor(n / 10);
  return digits[tens] + '十' + (n % 10 ? digits[n % 10] : '');
}

const MONTHS_CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];

/** 手账抬头上的真实日期，如「十一月二十 周五」 */
function handDate(d: Date = new Date()): string {
  return `${MONTHS_CN[d.getMonth()]}月${cnDay(d.getDate())} 周${WEEK_CN[d.getDay()]}`;
}

/** 把时间戳说成人话：刚刚 / N 分钟前 / N 小时前 */
function relTime(ts: number, now: number) {
  const sec = Math.max(0, Math.floor((now - ts) / 1000));
  if (sec < 60) return '刚刚';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  return `${Math.floor(hour / 24)} 天前`;
}

/** 首次进入：有存档用存档；没有时 ?demo=1 灌演示任务，否则空手账 */
function initialTasks(): Task[] {
  const schedule = loadSlots();
  const stored = loadTasks().map(t => {
    const slot = schedule[t.id];
    // 恢复旧版结转挪走的课程。用户自己修改过的安排保持原样。
    return !t.done && !isLong(t) && slot?.kind === 'class' && slot.day < t.day && t.meta === '昨天没做完，接着做'
      ? { ...t, day: slot.day, meta: '课程' } : t;
  });
  const known = new Set(stored.map(t => t.id));
  // 旧存档可能把未做的条目留在归档，恢复为可以操作的任务。
  for (const task of loadArchive()) {
    if (!task.done && !task.deleted && task.day >= todayKey() && !known.has(task.id)) {
      stored.push(task);
      known.add(task.id);
    }
  }
  if (stored.length > 0) return stored;
  return /[?&]demo=1/.test(location.href) ? DEMO_TASKS : [];
}


export default function HomeShell() {
  // 整块画布等比缩放：设计稿坐标系固定 1280×840，
  // 窗口怎么变都按 min(vw/1280, vh/840) 统一缩放，比例永不失调。
  useEffect(() => {
    const fit = () => {
      const raw = Math.min(window.innerWidth / 1280, window.innerHeight / 840);
      // 钳一下上下限：窗口被拖到极端尺寸时也不至于缩成看不清或撑成马赛克。
      const k = Math.max(0.6, Math.min(2.2, raw));
      document.documentElement.style.setProperty('--k', String(Math.round(k * 10000) / 10000));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  // 设置弹窗：默认关着；点右上头像开，定位到「个人资料」。
  // 也支持用地址栏直达某一类：/#/today?pane=theme&theme=night
  const [settingsOpen, setSettingsOpen] = useState(() => /[?&]pane=/.test(location.href));
  const [slotEdit, setSlotEdit] = useState<{ id?: string; slot: Slot; title: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const openCompanionSettings = () => { setPane('companion'); setSettingsOpen(true); };
  const [pane, setPane] = useState<Pane>(() => {
    const m = location.href.match(/[?&]pane=(\w+)/);
    const ok = ['profile', 'companion', 'theme', 'data', 'about'];
    return (m && ok.includes(m[1]) ? m[1] : 'profile') as Pane;
  });

  // 主题与昵称存本机，跟静态稿的读写一致（纸/墨夜/青笺）。
  const [theme, setTheme] = useState(() => {
    const m = location.href.match(/[?&]theme=(\w+)/);
    return m?.[1] || localStorage.getItem('echo.theme') || 'paper';
  });
  // 首次进来先问一句名字：没写过 echo.welcome 就弹问名页。
  // 想看/想跳过：?welcome=1 强制弹，?welcome=0 强制不弹（截图调试用）。
  const [needName, setNeedName] = useState(() => {
    if (/[?&]welcome=0/.test(location.href)) return false;
    if (/[?&]welcome=1/.test(location.href)) return true;
    return !localStorage.getItem('echo.welcome');
  });
  const [nickname, setNickname] = useState(() => {
    try {
      const w = JSON.parse(localStorage.getItem('echo.welcome') || '{}');
      if (w && w.name) return String(w.name);
    } catch {
      /* 坏数据就当没写过 */
    }
    return localStorage.getItem('echo.nickname') || '阿响';
  });
  // 头像：预设映射到 /assets 里的图，自定义是上传后裁好的 dataURL（echo.avatar）
  const [avatarSrc, setAvatarSrc] = useState(() => avatarImage(readAvatar()));
  useEffect(() => {
    const update = () => setAvatarSrc(avatarImage(readAvatar()));
    window.addEventListener('echo:avatar', update);
    return () => window.removeEventListener('echo:avatar', update);
  }, []);

  // 卡册：点左下「藏卡」开，也能用 ?album=1 直接看。
  const [albumOpen, setAlbumOpen] = useState(() => /[?&]album=1/.test(location.href));
  /** 从主页点某张卡进来时，把它的 id 交给卡册，直接张开那一张 */
  const [albumCard, setAlbumCard] = useState<string | undefined>(undefined);
  /** 今日卡没达成时的一句话提示，2.4 秒后自己收走 */
  const [drawHint, setDrawHint] = useState<string | null>(null);
  /** 今日手账：真实产品首次进入是空的，用户自己记一件 */
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  /** 一次性迁移：早期愿望折出来的是「只落今天」的一条，改成有期限的每日习惯 */
  useEffect(() => {
    setTasks((list) => {
      let touched = false;
      const next = list.map((task) => {
        if (task.meta !== '由愿望折成' || task.repeat) return task;
        touched = true;
        const end = new Date(`${task.day}T00:00:00`);
        end.setDate(end.getDate() + 29);
        const until = todayKey(end);
        return {
          ...task,
          repeat: 'daily' as const,
          until,
          doneDays: task.doneDays?.length ? task.doneDays : task.done ? [task.day] : [],
          meta: `每天 · 到 ${Number(until.slice(5, 7))} 月 ${Number(until.slice(8, 10))} 日`,
        };
      });
      return touched ? next : list;
    });
  }, []);
  /** 卡册（cleo.cards.v1）：抽卡结果直接进这里，主页扇形与卡册都读它 */
  const [cards, setCards] = useState<CardsStore>(loadCards);
  /** 已完成的历史（跨天归档），用来算连续打卡与本周统计 */
  const [archive, setArchive] = useState<Task[]>(loadArchive);
  /** 手账底部「＋」输入框里正在写的那一句 */
  const [draft, setDraft] = useState('');
  /** 正在行内编辑的任务 id */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDue, setEditDue] = useState('');
  /** 刚抽到的卡：弹一张结果卡，点「看卡册」再进卡册。
   *  ?draw=1 是开发用的直达口（只弹展示，不写卡册），方便验收浮层样式。 */
  /** 抽卡时正在让 AI 选词，防重入 */
  const [drawBusy, setDrawBusy] = useState(false);
  /** 这张卡的图没画出来（接口失败），弹层给「重画」，不拿图库顶替 */
  const [artFailed, setArtFailed] = useState(false);
  const [drawnCard, setDrawnCard] = useState<WordCard | null>(() =>
import.meta.env.DEV && /[?&]draw=1/.test(location.href)
      ? drawOne(loadCards().cards, Math.random, ['复习今天的错题'])
      : null,
  );
  /** 卡面插画正在现画（每次抽卡都真的请求一次生图，不走预生成图库） */
  const [artLoading, setArtLoading] = useState(false);
   




  const [artFailAck, setArtFailAck] = useState(false);
  /** 已经发起过生图的卡 id：一张卡只画一次，防止 effect 重跑重复扣额度 */
  const artJobs = useRef<Set<string>>(new Set());
  /** 手账选中的日期（默认今天；往回 3 天、往后 30 天都能点，?day=YYYY-MM-DD 可直达） */
  const [selDay, setSelDay] = useState<string>(() => {
    const hit = /[?&]day=(\d{4}-\d{2}-\d{2})/.exec(location.href);
    return hit?.[1] ?? todayKey();
  });
  /** 日期带默认收起（页面第一眼就是今天），点标题旁的「翻阅」才展开过去与未来 */
  const [stripOpen, setStripOpen] = useState<boolean>(() => /[?&]strip=1/.test(location.href));
  /** 每 30 秒跳一次，用来把「刚刚」刷新成「3 分钟前」 */
  const [now, setNow] = useState(() => Date.now());
  /** 首次挂载不落盘：否则 ?demo=1 的示例任务会被当成真实数据存进浏览器 */
  const firstRun = useRef(true);
  /** 已经跑过 ?drawtask= 调试口（StrictMode 会重跑 effect，别插两条任务） */
  const drawTaskDone = useRef(false);
  /** 许愿框：折的时候直接读它，避免受控值没同步 */
  const wishRef = useRef<HTMLTextAreaElement>(null);

  // 每次改动都落本机，刷新还在（存储格式统一走 lib/taskStore 与 lib/draw）
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    saveTasks(tasks);
  }, [tasks]);

  useEffect(() => {
    saveCards(cards);
  }, [cards]);

  /**
   * 抽到卡就现画一张插画——每次都真的请求生图接口，不读预生成图库。
   * 先用预生成的同名图顶住（卡面不闪空），画好再换上去；
   * 失败就保留兜底图，绝不把弹层卡住。
   */
  useEffect(() => {
    const card = drawnCard;
    if (!card) return;
    setArtFailAck(false);
    if (artJobs.current.has(card.id)) return;
    artJobs.current.add(card.id);
    setArtFailed(false);
    setArtLoading(true);
    void generateWordArt(card.word, card.artScene).then((url) => {
      setArtLoading(false);
      if (!url) {
        setArtFailed(true);
        return;
      }
      setDrawnCard((prev) => (prev && prev.id === card.id ? { ...prev, artSrc: url } : prev));
      setCards((prev) => ({
        ...prev,
        cards: prev.cards.map((c) => (c.id === card.id ? { ...c, artSrc: url } : c)),
      }));
    });
  }, [drawnCard]);

  /** 手动重画这一张（接口超时/失败后重试，不换词不换卡） */
  const redrawArt = () => {
    const card = drawnCard;
    if (!card) return;
    artJobs.current.delete(card.id);
    setArtFailAck(false);
    setArtFailed(false);
    setArtLoading(true);
    void generateWordArt(card.word, card.artScene).then((url) => {
      setArtLoading(false);
      if (!url) {
        setArtFailed(true);
        return;
      }
      setDrawnCard((prev) => (prev && prev.id === card.id ? { ...prev, artSrc: url } : prev));
      setCards((prev) => ({
        ...prev,
        cards: prev.cards.map((c) => (c.id === card.id ? { ...c, artSrc: url } : c)),
      }));
    });
  };

  /** ?longtask=1：塞一条长期任务，验收「置顶 + 每天一遍」的排法 */
  const longTaskDone = useRef(false);
  useEffect(() => {
    if (!/[?&]longtask=1/.test(location.href) || longTaskDone.current) return;
    longTaskDone.current = true;
    const d = new Date();
    d.setDate(d.getDate() + 1);
    setTasks((list) =>
      list.some((t) => t.id === 'lt-demo')
        ? list
        : [
            {
              id: 'lt-demo',
              title: '做四级阅读 1 篇，限时 8 分钟',
              done: false,
              day: todayKey(),
              createdAt: Date.now(),
              due: todayKey(d),
              repeat: 'daily',
              doneDays: [],
            } as Task,
            ...list,
          ],
    );
  }, []);

  // 今天被选中时，跨午夜自动翻页。只把过往的单次安排交给原有结转逻辑。
  const activeDay = useRef(todayKey());
  const refreshDay = () => {
    const current = todayKey();
    const prev = activeDay.current;
    if (current !== prev) {
      activeDay.current = current;
      setSelDay(selected => selected === prev ? current : selected);
    }
    setNow(Date.now());
  };
  useEffect(() => {
    const timer = window.setInterval(refreshDay, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const calendarDay = todayKey(new Date(now));
  useEffect(() => {
    // 未打勾的课保留在上课那天。普通待办仍然可以续到次日。
    const schedule = loadSlots();
    const past = tasks.filter(t => !isLong(t) && t.day < calendarDay && (t.done || schedule[t.id]?.kind !== 'class'));
    if (!past.length) return;
    const { next, finished } = carryOver(past, calendarDay);
    const pastIds = new Set(past.map(t => t.id));
    setTasks(list => [...next, ...list.filter(t => !pastIds.has(t.id))]);
    if (finished.length) {
      appendArchive(finished);
      setArchive(loadArchive());
    }
  }, [calendarDay]);
  useEffect(() => { setSlotEdit(null); setEditingId(null); }, [selDay]);

  /** 勾选只完成当天这一次。主窗口和小窗都从这里写入。 */
  const completeTask = (id: string | string[], day = selDay) => {
    if (day < todayKey()) return;
    const stamp = Date.now();
    const ids = Array.isArray(id) ? id : [id];
    if (day === selDay) {
      setEditingId(current => current && ids.includes(current) ? null : current);
      setSlotEdit(current => current?.id && ids.includes(current.id) ? null : current);
    }
    setTasks(list => markTasksDone(list, ids, day, stamp));
  };

  const agenda = useAgenda({
    tasks, archive, theme, welcome: needName, complete: completeTask, openSettings: openCompanionSettings,
    updateDay: refreshDay, append: more => setTasks(list => [...list, ...more]),
  });

  // 保存前再次检查。编辑期间任务可能已经在桌宠或提醒中被完成。
  const canChangeTask = (id: string) => selDay >= todayKey()
    && dayTasks(tasks, [], selDay).some(task => task.id === id && !task.done);

  /** 仅允许删掉未完成的安排，结束长期任务时保留全部完成记录。 */
  const removeTask = (id: string) => {
    if (!canChangeTask(id)) return;
    const target = tasks.find(task => task.id === id)!;
    const history = completedDates(target).length > 0;
    if (!history && agenda.slots[id] && !agenda.changeSlot(id)) return;
    if (slotEdit?.id === id) setSlotEdit(null);
    const today = todayKey();
    setTasks(list => list.flatMap(task => task.id === id ? finishSeries(task, today) : [task]));
    if (!history) {
      setArchive(prev => prev.filter(task => task.id !== id));
      removeFromArchive([id]);
    }
  };

  /** 编辑未完成的标题和截止日。 */
  const startEdit = (task: Task) => {
    setEditingId(task.id);
    setEditTitle(task.title);
    setEditDue(task.due ?? '');
  };

  const saveEdit = () => {
    if (!editingId || !canChangeTask(editingId)) { setEditingId(null); return; }
    const title = editTitle.trim();
    if (!title) {
      setEditingId(null);
      return;
    }
    const nextDue = editDue || undefined;
    const target = tasks.find(task => task.id === editingId)!;
    const recorded = completedDates(target);
    if (recorded.some(day => nextDue ? day > nextDue : target.repeat !== 'daily')) {
      setDrawHint('请保留已完成日期，截止日不能早于 ' + [...recorded].sort().at(-1));
      return;
    }
    setTasks((list) =>
      list.map((task) => {
        if (task.id !== editingId || completedDates(task).includes(selDay)) return task;
        // 只写编辑的字段，不能用旧表单覆盖桌宠刚写入的完成记录。
        return {
          ...task,
          title,
          due: nextDue,
          meta: nextDue ? '长期任务' : task.meta,
        };
      }),
    );
    setEditingId(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditTitle('');
    setEditDue('');
  };

  /** 手账底部输入框：回车把这一句记到「当前选中的那天」（过去的日子不许补记） */
  function addTask() {
    if (selDay < todayKey()) return;
    const title = (slotEdit?.id ? slotEdit.title : draft).trim();
    if (!title || (slotEdit && !validSlot(slotEdit.slot))) return;
    if (slotEdit?.id) {
      if (!canChangeTask(slotEdit.id)) { setSlotEdit(null); return; }
      if (!agenda.changeSlot(slotEdit.id, slotEdit.slot)) return;
      setTasks(list => list.map(t => t.id === slotEdit.id ? { ...t, title } : t));
    } else {
      if (!agenda.addEntries([{ title, slot: slotEdit?.slot }], selDay)) return;
      setDraft('');
    }
    setSlotEdit(null);
  }
  function arrange(task: Task) {
    setEditingId(null);
    setSlotEdit({ id: task.id, title: task.title, slot: slotFor(task, agenda.slots, selDay) ?? draftSlot(selDay) });
  }
  function clockButton(task: Task) {
    return <button className="task-mod" type="button" aria-label={'安排时段 ' + task.title} title="添加时段与提醒"
      onKeyDown={e => e.stopPropagation()}
      onClick={e => { e.stopPropagation(); arrange(task); }}><Glyph name="clock" size={14}/></button>;
  }

  /**
   * 许愿弹层：AI 先分析目标、自己决定问几个问题，用户答完再出 4 条。
   * 本地 splitWish 只在 AI 连不上时兜底，并在面板上如实标注。
   */
  const [wishOpen, setWishOpen] = useState(false);
  const [wishText, setWishText] = useState('');
  const [wishSteps, setWishSteps] = useState<string[]>([]);
  const [wishQuestions, setWishQuestions] = useState<WishQuestion[]>([]);
  const [wishAnswers, setWishAnswers] = useState<string[]>([]);
  const [wishSource, setWishSource] = useState<'ai' | 'local'>('local');
  const [wishNotes, setWishNotes] = useState('');
  const [wishBusy, setWishBusy] = useState(false);
  /**
   * 这一组任务的名字。AI 拆愿望时会顺手起名（手账里整组只显示这一行），
   * AI 没给（或连不上）就用愿望原文兜底，保证落库时一定有组名。
   */
  const [wishGroup, setWishGroup] = useState('');
  /** AI 判断这组任务怎么落地：每天一遍 / 逐日不同；以及覆盖多少天 */
  const [wishPlanMode, setWishPlanMode] = useState<'daily' | 'dated'>('daily');
  const [wishSpan, setWishSpan] = useState(30);
  const [wishDays, setWishDays] = useState<number[]>([]);

  const wishDue = useRef<DueWhen | null>(null);
   
  const wishSpanWanted = useRef<number | null>(null);
  const absorbPlan = (
    plan: Pick<WishPlan, 'mode' | 'spanDays' | 'days'>,
    stepCount = 0,
  ) => {
    const due = wishDue.current;
    const wanted = wishSpanWanted.current;
    const anchor = due ? due.offset + 1 : 0;
    const span = Math.max(
      1,
      Math.min(180, due ? Math.max(plan.spanDays, wanted ?? plan.spanDays, anchor) : wanted ?? plan.spanDays),
    );
    const count = Math.max(1, stepCount);
    let mode: 'daily' | 'dated' = plan.mode;
    let days = plan.days.slice();
     

    if (wanted && count >= 2) mode = 'dated';
    if (mode === 'dated') {
      if (days.length === 0 || wanted) {
        days = Array.from({ length: count }, (_, i) =>
          Math.max(1, Math.round(((i + 1) / count) * span)),
        );
      }
      if (anchor) days[days.length - 1] = anchor;
    }
    setWishPlanMode(mode);
    setWishSpan(span);
    setWishDays(days);
  };
  /** 用户动过弹层里的内容后，AI 晚到的结果不再覆盖 */
  const wishTouched = useRef(false);

  /** AI 没给组名时的兜底：去掉「我想/我要」这类前缀，截 12 字 */
  const localGroupName = (text: string): string => {
    const core = text.trim().replace(/^(我)?(想要|想|要|希望|打算|准备|计划)+/g, '').trim();
    return (core || text.trim()).slice(0, 12) || '许愿折成的一组';
  };

  /**
   * 点「折」：
   * - 任务模式：直接落一条，不绕 AI、不开弹层；
   * - 愿望模式：开弹层，先把目标交给 askWish —— AI 自己判断缺什么信息、
   *   要问几问（0–3），并给一版 4 条初稿；用户答完再 refineWish 重出。
   */
  const foldWish = async () => {
    const title = (wishRef.current?.value ?? wish).trim();
    if (!title || wishBusy) return;

    if (wishMode === 'task') {
      /* 任务模式也要认日期：「明天交实验报告」「11 月 30 日比赛」不能塞进今天 */
      const due = parseDue(title);
      const stamp = Date.now();
      const day = due?.day ?? todayKey();
      setTasks((list) => [
        ...list,
        {
          id: `${stamp}-${Math.random().toString(36).slice(2, 7)}`,
          title,
          meta: due ? due.label : '刚记下',
          done: false,
          garden: true,
          day,
          createdAt: stamp,
        },
      ]);
      setSelDay(day);
      setWish('');
      return;
    }

    wishDue.current = parseDue(title);
    wishSpanWanted.current = parseSpanDays(title);
    wishTouched.current = false;
    setWishText(title);
    // 分析期间先不给候选：本地兜底等 AI 真失败再上，否则会看见「半成品草稿」
    setWishSteps([]);
    setWishSource('local');
    setWishGroup(localGroupName(title));
    setWishQuestions([]);
    setWishAnswers([]);
    setWishNotes('');
    setWishOpen(true);

    setWishBusy(true);
    try {
      const plan = await askWish(title, wishDue.current, wishSpanWanted.current);
      if (!wishTouched.current && plan.steps.length > 0) {
        setWishSteps(plan.steps);
        setWishSource('ai');
        setWishGroup(plan.group || localGroupName(title));
        absorbPlan(plan, plan.steps.length);
        setWishQuestions(plan.questions);
        setWishAnswers(plan.questions.map(() => ''));
        setWishNotes('');
      } else if (!wishTouched.current) {
        // 只有 AI 真没结果时才退回本地草稿（此刻 busy 结束前列表仍为空）
        setWishSteps(splitWish(title));
        setWishSource('local');
        setWishNotes('AI 没连上，先给一版本地草稿，可以直接改。');
      }
    } finally {
      setWishBusy(false);
    }
  };

  /** 点某个选项：全部答完后让 AI 按回答重出 4 条 */
  const answerWish = async (index: number, value: string) => {
    const nextAnswers = wishAnswers.map((a, i) => (i === index ? value : a));
    setWishAnswers(nextAnswers);
    wishTouched.current = true;
    if (!wishQuestions.every((_, i) => nextAnswers[i])) return;

    setWishBusy(true);
    // 答完只是「该重算了」：先把上一版草稿清空，AI 真交出结果前列表必须是空的
    const prevSteps = wishSteps;
    setWishSteps([]);
    try {
      const qa = wishQuestions.map((question, i) => ({ q: question.q, a: nextAnswers[i] }));
      const { steps, group, mode, spanDays, days } = await refineWish(
        wishText,
        qa,
        wishDue.current,
        wishSpanWanted.current,
      );
      if (steps.length > 0) {
        setWishSteps(steps);
        setWishSource('ai');
        setWishGroup(group || localGroupName(wishText));
        absorbPlan({ mode, spanDays, days }, steps.length);
        setWishNotes('');
      } else {
        setWishSteps(prevSteps);
      }
    } catch {
      setWishSteps(prevSteps);
    } finally {
      setWishBusy(false);
    }
  };

  /** 「换一版」：有回答就按回答重算，没有就重新分析 */
  const redoWish = async () => {
    if (wishBusy) return;
    setWishBusy(true);
    try {
      const answered =
        wishQuestions.length > 0 && wishQuestions.every((_, i) => wishAnswers[i]);
      if (answered) {
        const { steps, group, mode, spanDays, days } = await refineWish(
          wishText,
          wishQuestions.map((question, i) => ({ q: question.q, a: wishAnswers[i] })),
          wishDue.current,
          wishSpanWanted.current,
        );
        if (steps.length > 0) {
          setWishSteps(steps);
          setWishSource('ai');
          setWishGroup(group || localGroupName(wishText));
          absorbPlan({ mode, spanDays, days }, steps.length);
          return;
        }
      }
      const plan = await askWish(wishText, wishDue.current, wishSpanWanted.current);
      if (plan.steps.length > 0) {
        setWishSteps(plan.steps);
        setWishSource('ai');
        setWishGroup(plan.group || localGroupName(wishText));
        absorbPlan(plan, plan.steps.length);
        setWishQuestions(plan.questions);
        setWishAnswers(plan.questions.map(() => ''));
        setWishNotes('');
      } else {
        setWishSteps(splitWish(wishText));
        setWishSource('local');
        setWishNotes('AI 没连上，先给一版本地草稿。');
      }
    } finally {
      setWishBusy(false);
    }
  };

  /** 许愿折成的是习惯型任务：按「距离考试还有多久」估一个练习天数，没答就按一个月 */
  const wishSpanDays = (answers: string[]): number => {
    const text = answers.join(' ');
    if (/3 个月以上|半年|半年以上/.test(text)) return 120;
    if (/1\s*[-–—~到]\s*3\s*个月|两三个月/.test(text)) return 60;
    if (/1 个月|一个月|不到/.test(text)) return 30;
    return 30;
  };

  /** 弹层确认：把折出来的步骤写成一组「每天一遍、到考前」的任务 */
  const acceptWish = () => {
    const items = wishSteps.map((step) => step.trim()).filter(Boolean);
    if (items.length === 0) return;
    const stamp = Date.now();
    const salt = Math.random().toString(36).slice(2, 7);
    // 落在「当前正在看的那天」：过去的日子不能补记，就用今天；写完把视图切到那天，
    // 保证关掉面板立刻能看见（以前固定写今天，人停在别的日期上就会以为没生成）。
    const start = selDay >= todayKey() ? selDay : todayKey();
    const groupId = `wish-${stamp}-${salt}`;
    const groupName = (wishGroup || localGroupName(wishText)).trim() || '许愿任务';
    // AI 判断是「逐日不同」时：每条落在它自己那一天，普通任务（不重复）
    if (wishPlanMode === 'dated') {
      setTasks((list) => [
        ...list,
        ...items.map((step, i) => {
          const offset = Math.max(0, (wishDays[i] ?? 1) - 1);
          const d = new Date(`${start}T00:00:00`);
          d.setDate(d.getDate() + offset);
          return {
            id: `${stamp}-${salt}-${i}`,
            title: step,
            meta: `第 ${offset + 1} 天`,
            done: false,
            garden: true,
            groupId,
            groupName,
            day: todayKey(d),
            createdAt: stamp + i,
          };
        }),
      ]);
      setSelDay(start);
      setOpenGroups((prev) => ({ ...prev, [groupId]: true }));
      setWish('');
      setWishOpen(false);
      return;
    }
    const days = wishSpan > 1 ? wishSpan : wishSpanDays(wishAnswers);
    const end = new Date(`${start}T00:00:00`);
    end.setDate(end.getDate() + days - 1);
    const until = todayKey(end);
    const untilLabel = `${Number(until.slice(5, 7))} 月 ${Number(until.slice(8, 10))} 日`;
    setTasks((list) => [
      ...list,
      ...items.map((step, i) => ({
        id: `${stamp}-${salt}-${i}`,
        title: step,
        meta: `每天 · 到 ${untilLabel}`,
        done: false,
        garden: true,
        // 愿望折出来的是练习型任务：每天都要做一遍，从今天起铺到考前那天
        repeat: 'daily' as const,
        until,
        doneDays: [] as string[],
        // 同一次许愿的所有步骤归到一组，手账里默认折叠成一行组名
        groupId,
        groupName,
        day: start,
        createdAt: stamp + i,
      })),
    ]);
    setSelDay(start);
    setOpenGroups((prev) => ({ ...prev, [groupId]: true }));
    setWish('');
    setWishOpen(false);
  };

  /** 调试口：?wish=某句话 直接把折解弹层拉开，方便截图验收 */
  useEffect(() => {
    const hit = /[?&]wish=([^&]+)/.exec(location.href);
    if (!hit) return;
    let text = hit[1];
    try {
      text = decodeURIComponent(text);
    } catch {
      /* 没编码就原样用 */
    }
    setWish(text);
    setWishText(text);
    setWishSteps(splitWish(text));
    setWishSource('local');
    setWishGroup(localGroupName(text));
    // ?wishask=1：假装 AI 还问了几个没答的问题，用来验收「问完才出任务」的版式
    if (/[?&]wishask=1/.test(location.href)) {
      setWishQuestions([
        { q: '你距离最近一次考试还有多久？', options: ['不到 1 个月', '1-2 个月', '3-4 个月', '半年以上'] },
        { q: '你目前的基础更接近哪一档？', options: ['90 分以下', '90-120 分', '120 分以上'] },
        { q: '你每天能稳定学多久？', options: ['30 分钟以内', '30-60 分钟', '1-2 小时'] },
      ]);
      setWishAnswers(['', '', '']);
    }
    // ?wishblank=1：假装 AI 还在折，验收「结果没出来时列表为空」的版式
    if (/[?&]wishblank=1/.test(location.href)) {
      setWishSteps([]);
      setWishBusy(true);
    }
    setWishOpen(true);
    // 只在挂载时跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 截图 / 验收用的两个口子（与 ?wish= 分开：那个 effect 没命中 wish 会提前 return）。
   * ?groupdemo=1 塞一组示例任务；?tick=1 过一会自动勾掉组里第一条。
   */
  useEffect(() => {
    if (!/[?&](groupdemo|group|grouptest)=1/.test(location.href)) return;
    const stamp = Date.now();
    const day = todayKey();
    const demo = [
      '背 40 个六级高频词，只认中文',
      '做 1 篇仔细阅读，限时 8 分钟',
      '练 10 分钟听力，对完答案跟读',
    ];
    const timer = window.setTimeout(() => {
      setTasks((list) => [
        ...list,
        ...demo.map((title, i) => ({
          id: `${stamp}-gdemo-${i}`,
          title,
          meta: '每天 · 到 12 月 20 日',
          done: false,
          garden: true,
          // 演示组也按「同一次许愿」的格式打标，验收折叠行为时不会被新判据拆开
          groupId: `wish-${stamp}-gdemo`,
          groupName: '六级冲刺的每天三件',
          repeat: 'daily' as const,
          until: '2026-12-20',
          doneDays: [] as string[],
          day,
          createdAt: stamp + i,
        })),
      ]);
    }, 400);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!/[?&]tick=1/.test(location.href)) return;
    const timer = window.setTimeout(() => {
      setTasks((list) =>
        list.map((task) =>
          task.groupId?.endsWith('-gdemo') && task.title.startsWith('背 40')
            ? { ...task, doneDays: [todayKey()] }
            : task,
        ),
      );
    }, 1800);
    return () => window.clearTimeout(timer);
  }, []);

  // 睡眠页：合上账本后铺满全屏的那张，?sleep=1 可直达。
  const [sleeping, setSleeping] = useState(() => /[?&]sleep=1/.test(location.href));

  // 换头像：?avatar=1 可直达。
  const [avatarOpen, setAvatarOpen] = useState(() => /[?&]avatar=1/.test(location.href));

  // 回声庭院（家园小窗）：?home=1 可直达。
  const [homeOpen, setHomeOpen] = useState(() => /[?&](home|world)=1/.test(location.href));

  useEffect(() => {
    document.body.dataset.theme = theme;
    localStorage.setItem('echo.theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('echo.nickname', nickname);
  }, [nickname]);

  const [wishMode, setWishMode] = useState<'wish' | 'task'>('wish');
  const [wish, setWish] = useState('');

  /**
   * 调试口：?drawtask=背 40 个六级词
   * 塞一条「今天刚做完」的任务，再按它抽一张卡——用来验收「卡和做完的事有关」。
   */
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    if (drawTaskDone.current) return;
    // 注意：[^&#]+ — URL 里的 #/today 不属于参数值，别把整串吃成任务标题
    const hit = /[?&]drawtask=([^&#]+)/.exec(location.href);
    if (!hit) return;
    drawTaskDone.current = true;
    let text = hit[1];
    try {
      text = decodeURIComponent(text);
    } catch {
      /* 没编码就原样用 */
    }
    const day = todayKey();
    const task: Task = {
      id: `drawtask-${Date.now()}`,
      title: text,
      done: true,
      doneAt: Date.now(),
      day,
      createdAt: Date.now(),
      meta: '调试：刚做完',
    };
    setTasks((list) => [task, ...list.filter((t) => t.id !== task.id)]);
    setSelDay(day);
    // 出问题别再「静默不弹」：把原因摆到提示条上，方便一眼看出是抽卡还是渲染的问题
    try {
      setDrawnCard(drawOne(loadCards().cards, Math.random, [text]));
    } catch (err) {
      setDrawHint(`调试抽卡失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  /** 当前真实日期（跨天由 30 秒轮询触发重渲染，这里每次渲染重新算） */
  const today = todayKey();
  /**
   * 今日清单：必须用 dayTasks 投影后的结果——长期任务（repeat: 'daily'）没有 done，
   * 完成状态记在 doneDays 里。以前用 todayTasks 直接数 done，勾了长期任务回声不动。
   */
  const todayList = dayTasks(tasks, archive, today);
  /**
   * 今天真正做完的几件（含长期任务按天投影出来的完成）。
   * 长期任务的完成状态记在 doneDays，光看 todayList 的 done 永远是 false；
   * 抽卡也靠这份标题去匹配卡池主题——做完什么，就容易抽到跟它有关的词。
   */
  const doneTitles = (() => {
    const seen = new Set<string>();
    const titles: string[] = [];
    /* ① 按完成时刻统计：今天提前勾掉的明后天任务也算（doneOn 看 doneAt，不看 day）。 */
    for (const task of doneOn(tasks, archive, today)) {
      seen.add(task.id);
      titles.push(task.title);
    }
    /* ② 兜底旧存档：今天这一栏里 done、但当年没写 doneAt 的。 */
    for (const task of dayTasks(tasks, archive, today)) {
      if (!task.done || seen.has(task.id)) continue;
      seen.add(task.id);
      titles.push(task.title);
    }
    return titles;
  })();
  const doneCount = doneTitles.length;
  const earnedToday = earnedDraws(doneCount);
  const drawnCount = drawnToday(cards.cards, today);
  const availableDraws = Math.max(0, earnedToday - drawnCount);
  /** 已换成卡片的完成件数：一张卡消耗 DRAW_EVERY 件，回声面板的进度要从完成数里扣掉 */
  const spentForDraws = drawnCount * DRAW_EVERY;
  /** 还能累计进「下一张卡」的完成数（0 … DRAW_EVERY-1；够 DRAW_EVERY 就变成可抽） */
  const drawProgress = Math.max(0, doneCount - spentForDraws);
  /** 连续打卡天数 / 本周每天完成件数（统计用归档 + 今日任务） */
  const streak = streakDays(tasks, archive, today);
  const week = weekCounts(tasks, archive, today);
  /** 默认日期带保留原跨度。课表可能延伸到下学期，跳转到更远的日期后，以选中日重排。 */
  const strip = dateStrip(daysLeft(selDay, today) > 30 ? selDay : today, 3, 30);
  /** 日期带可横向滚动：展开时把当前选中日滚到中间，两侧箭头一次翻几天 */
  const stripRef = useRef<HTMLDivElement | null>(null);
  const scrollStrip = (dir: number) => {
    stripRef.current?.scrollBy({ left: dir * 220, behavior: 'smooth' });
  };
  /** 鼠标按住拖动日期带（触屏/触控板走原生滚动，不拦） */
  const dragRef = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const onStripDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const box = stripRef.current;
    if (!box) return;
    const st = { x: e.clientX, left: box.scrollLeft, moved: false };
    dragRef.current = st;
    box.classList.add('dragging');
    // 监听挂在 window 上，不用 setPointerCapture——捕获会把 pointerup 重定向到容器，
    // 日期按钮的 click 就不再触发（表现为「点日期没反应」）
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - st.x;
      if (Math.abs(dx) > 4) st.moved = true;
      box.scrollLeft = st.left - dx;
    };
    const onUp = () => {
      box.classList.remove('dragging');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      // 留到 click 之后清空，方便 click 判断这是拖动还是点选
      window.setTimeout(() => {
        dragRef.current = null;
      }, 0);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };
  useEffect(() => {
    if (!stripOpen) return;
    // 等一帧让 flex 布局算完，再把选中日滚到正中间；用 rect 差值算，避免 offsetLeft 的 offsetParent 坑
    const raf = requestAnimationFrame(() => {
      const box = stripRef.current;
      const on = box?.querySelector<HTMLElement>('.ds-day.on');
      if (!box || !on) return;
      const boxRect = box.getBoundingClientRect();
      const onRect = on.getBoundingClientRect();
      const left = onRect.left - boxRect.left + box.scrollLeft - (box.clientWidth - on.clientWidth) / 2;
      box.scrollLeft = Math.max(0, left);
    });
    return () => cancelAnimationFrame(raf);
  }, [stripOpen, selDay]);
  /** 选中那天的清单；过去的日子只回看，不能改 */
  const selList = dayTasks(tasks, archive, selDay);
  /**
   * 任务组默认收起：手账里只露一行组名，点开才逐条打勾。
   * key 是 groupId，值为 true 表示这组展开了。
   */
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(
    (): Record<string, boolean> =>
      /[?&]open=1/.test(location.href) ? { 'gdemo-group': true } : {},
  );
  const toggleGroup = (id: string) =>
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  const { timed, longList, selRows } = journalSections(selList, agenda.slots, selDay);
  /**
   * 卡面是否已经真的画出来：只有生图接口回来的 data:/http(s) 才算；
   * drawOne 给的 /cards/... 预生成图只是兜底，不能当「画好了」。
   */
  const artReady = Boolean(drawnCard) && isGeneratedArt(drawnCard?.artSrc);
  /**
   * 卡面没到手、失败也还没被用户看过时，遮罩一直盖着、结果弹层不出。
   * 这样「词和释义刚拿到」不会提前放开，卡也就不会空着卡面被收进卡册。
   */
  const artBlocking = Boolean(drawnCard) && !artReady && !artFailAck;
  /** 长期任务（每天一遍 / 有截止日）：不进「另外一块」，置顶排进今天的清单 */
  const selDoneCount = selList.filter((task) => task.done).length;
  const canEdit = selDay >= today;
  const selDate = new Date(`${selDay}T00:00:00`);

  /** 打开卡册；给了 id 就直接翻到那张 */
  const openCard = (id?: string) => {
    setAlbumCard(id);
    setAlbumOpen(true);
  };

  /** 今日卡：达标就真抽一张（写进 cleo.cards.v1），没达标也要有反应 */
  const onDraw = async () => {
    if (drawBusy) return;
    if (availableDraws <= 0) {
      setDrawHint(
        earnedToday >= MAX_DRAWS_PER_DAY
          ? '今天 3 次抽卡都用完了，明天再来。'
          : `再完成 ${DRAW_EVERY - (drawProgress % DRAW_EVERY)} 件 · 卡面显影`,
      );
      return;
    }
    // 词不来自固定卡池：把今天做完的几件事交给模型，让它自己定一个相关的词，
    // 释义/例句一起写出来；卡面插画是拿到词之后当场画的。
    setDrawBusy(true);
    let card: WordCard | null = null;
    try {
      const made = await createTaskCard(doneTitles, cards.cards.map((c) => c.word));
      if (made) {
        const stamp = Date.now();
        card = {
          id: `${stamp}-${Math.random().toString(36).slice(2, 8)}`,
          word: made.word,
          phonetic: made.phonetic,
          pos: made.pos,
          enDef: made.enDef,
          example: made.example,
          exampleZh: made.exampleZh,
          zh: made.zh,
          rarity: made.rarity,
          stage: 'seed',
          waterCount: 0,
          learnCount: 0,
          lastWateredAt: null,
          nextReviewAt: null,
          createdAt: stamp,
          // 初始留空：新词没有预生成图，写死路径会 404 并回退到稀有度底图（图库图，与词无关）。
            // 生图成功后由 effect 把真图写进 artSrc。
            artSrc: '',
          artScene: made.scene,
          fromTask: doneTitles[0],
        };
      }
    } catch {
      /* AI 没连上就退回内置词池 */
    }
    if (!card) card = drawOne(cards.cards, Math.random, doneTitles);
    setCards({
      ...cards,
      cards: [...cards.cards, card],
      meta: {
        ...cards.meta,
        totalDrawn: cards.meta.totalDrawn + 1,
        drawTokens: Math.max(0, cards.meta.drawTokens - 1),
        lastDrawAt: card.createdAt,
      },
    });
    // 新卡重置卡面状态：图没到之前遮罩不撤（artBlocking 由 artSrc 判定）
    setArtFailed(false);
    setArtFailAck(false);
    setDrawnCard(card);
    setDrawBusy(false);
  };  // 提示两秒多自己收走
  useEffect(() => {
    if (!drawHint) return;
    const timer = window.setTimeout(() => setDrawHint(null), 2400);
    return () => window.clearTimeout(timer);
  }, [drawHint]);

  return (
    <div className="stage">
      <div className="app" inert={importing}>
        <header className="topbar">
          <div className="brand">
            <div className="seal" aria-label="知响">
              知<br />响
            </div>
            <div className="brand-text">
              <span className="brand-en">ECHO&nbsp;&nbsp;CLEO</span>
              <span className="brand-cn">知识回响</span>
            </div>
            <svg className="brand-brush" viewBox="0 0 64 7" aria-hidden="true">
              <path
                d="M1 5C13 2 26 6 40 3c8-2 15 1 22-1"
                stroke="#22304f"
                strokeWidth="1.1"
                fill="none"
                strokeLinecap="round"
                opacity=".45"
              />
            </svg>
          </div>
          <div className="top-right">
            <button
              className="user-chip"
              title="个人资料与设置"
              type="button"
              onClick={() => {
                setPane('profile');
                setSettingsOpen(true);
              }}
            >
              <span className="avatar">
                <img src={avatarSrc} alt="我的头像" />
              </span>
              <span className="user-name">
                <b>{nickname}</b>
              </span>
              <svg className="user-gear" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <circle cx="3.2" cy="8" r="1.25" />
                <circle cx="8" cy="8" r="1.25" />
                <circle cx="12.8" cy="8" r="1.25" />
              </svg>
            </button>
          </div>
        </header>

        <section className="left">
          <div className="hang-scroll" aria-hidden="true">
            <span className="rod top" />
            <div className="hang-paper">
              <div className="hang-text">回声手账</div>
              <div className="hang-sub">二〇二六 · 秋</div>
              <div className="hang-seal">
                知<br />响
              </div>
            </div>
            <span className="rod bottom" />
          </div>
          <svg className="hang-string" viewBox="0 0 330 70" aria-hidden="true">
            <path d="M165 6 L14 42 M165 6 L320 42" />
            <circle className="nail" cx="165" cy="4" r="2.6" />
          </svg>

          <button className="homestead" type="button" aria-label="进入回声庭院家园"
            onPointerEnter={warmHome} onFocus={warmHome} onClick={() => setHomeOpen(true)}>
            <span className="hs-mat" />
            <span className="hs-frame">
              <img src="/assets/homestead-a.jpg" alt="回声庭院" />
            </span>
            <span className="hs-ui">
              <span className="hs-corner tl" />
              <span className="hs-corner tr" />
              <span className="hs-corner bl" />
              <span className="hs-corner br" />
              <span className="hs-title">
                <b>回声庭院</b>
                <small>可莉欧的家 · Lv.3</small>
              </span>
              <span className="hs-bottom">
                <span className="hs-enter">
                  进入家园 <b>→</b>
                </span>
              </span>
            </span>
          </button>

          <svg className="sprig" viewBox="0 0 96 84" aria-hidden="true">
            <path className="wood" d="M92 80 C80 60 68 46 52 38 C42 33 38 26 36 18" />
            <path className="wood" d="M52 38 C46 31 40 27 34 25" strokeWidth="1.6" />
            <path className="wood" d="M72 55 C76 46 82 40 90 36" strokeWidth="1.6" />
            <ellipse className="leaf" cx="60" cy="30" rx="6" ry="2.2" transform="rotate(-40 60 30)" />
            <ellipse className="leaf" cx="42" cy="20" rx="5" ry="1.9" transform="rotate(-50 42 20)" />
            <ellipse className="leaf" cx="88" cy="34" rx="4.5" ry="1.8" transform="rotate(-34 88 34)" />
            <ellipse className="leaf" cx="70" cy="48" rx="5" ry="2" transform="rotate(-24 70 48)" />
            <g transform="translate(64 42) rotate(-8)">
              <path className="cord" d="M0 0 L0 8" />
              <rect className="tag" x="-6" y="8" width="12" height="18" rx="1.5" />
              <path d="M-3 13h6M-3 17h6" stroke="#c8b28c" strokeWidth=".55" />
            </g>
          </svg>

          <span className="fox-mat" aria-hidden="true" />
          <img className="fox" src="/assets/fox-sleep.png" alt="" />
          <img className="cleo cleo-day" src="/assets/cleo-pose-write.png" alt="正在写手账的可莉欧" />
          <img className="cleo cleo-night" src="/assets/cleo-pose-night.png" alt="夜里提灯写手账的可莉欧" />
          <img className="cleo cleo-jade" src="/assets/cleo-pose-jade.png" alt="坐在竹下歇息的可莉欧" />
          <div className="note">
            完成了 <em>{doneCount}</em> 件。
            <br />
            {todayList.length === 0
              ? '今天还没安排。'
              : doneCount === todayList.length
                ? '今天都做完了。'
                : `还差 ${todayList.length - doneCount} 件。`}
            <span className="note-streak">
              连续 <b>{streak}</b> 天
            </span>
          </div>
          <span className="cleo-sign" aria-hidden="true">
            可莉欧<i />
          </span>
        </section>

        <section className="center">
          <div className="scroll">
            <div className="scroll-head">
              <div className="scroll-date">
                <div className="d1">
                  {handDate(selDate)}
                  <button
                    type="button"
                    className={stripOpen ? 'date-toggle on' : 'date-toggle'}
                    onClick={() => setStripOpen((open) => !open)}
                    aria-expanded={stripOpen}
                    title="翻阅过去与未来"
                  >
                    {stripOpen ? '收起' : '翻阅'}
                  </button>
                </div>
                <div className="d2">
                  {selDay === today ? '今 日 手 账' : selDay > today ? '来 日 手 账' : '往 日 手 账'}
                  {stripOpen && <input type="date" className="schedule-date" aria-label="跳至指定日期" min={dateStrip(today, 3, 0)[0]}
                    value={selDay} onChange={e => { if (e.target.value && e.target.validity.valid) setSelDay(e.target.value); }}/>}
                  {selDay !== today && <button type="button" className="back-today" onClick={() => setSelDay(today)}>回到今天</button>}
                </div>
              </div>
              <div className="scroll-meta">
                把做过的事
                <br />
                折成回声　<b>{selDoneCount}/{selList.length}</b>
              </div>
            </div>
            <div className="rule" />

            {stripOpen && (
              <div className="date-strip-wrap">
                <button
                  type="button"
                  className="ds-arrow"
                  onClick={() => scrollStrip(-1)}
                  aria-label="往前翻几天"
                >
                  ‹
                </button>
                <div
                  className="date-strip"
                  ref={stripRef}
                  role="tablist"
                  aria-label="手账日期"
                  onPointerDown={onStripDown}
                  onDragStart={(e) => e.preventDefault()}
                >
                  {strip.map((day) => {
                    const items = dayTasks(tasks, archive, day);
                    const done = items.filter((item) => item.done).length;
                    const wd = (new Date(`${day}T00:00:00`).getDay() + 6) % 7;
                    return (
                      <button
                        type="button"
                        role="tab"
                        key={day}
                        aria-selected={day === selDay}
                        className={[
                          'ds-day',
                          day === selDay ? 'on' : '',
                          day === today ? 'is-today' : '',
                          day < today ? 'past' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        onClick={() => {
                          if (dragRef.current?.moved) return;
                          // 只切换日期，日期带保持展开，方便继续翻着挑
                          setSelDay(day);
                        }}
                        title={`${day} · ${items.length} 件`}
                      >
                        <span className="n">{Number(day.slice(-2))}</span>
                        <span className="w">{'一二三四五六日'[wd]}</span>
                        <i className={done > 0 ? 'pip on' : items.length ? 'pip planned' : 'pip'} />
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="ds-arrow"
                  onClick={() => scrollStrip(1)}
                  aria-label="往后翻几天"
                >
                  ›
                </button>
              </div>
            )}




            <ol className="tasks">
              {timed.map(t => <TimedRow key={t.id} item={t} prefs={agenda.prefs}
                editable={canEdit} onComplete={() => completeTask(t.id)}
                onEdit={() => arrange(t)} onDelete={() => removeTask(t.id)} />)}
              {/* 长期任务置顶：不单独分区，做完的这一遍就地打勾、标「今天已完成」 */}
              {longList.map((t) => {
                  const done = t.done;
                  const left = t.due ? daysLeft(t.due, selDay) : null;
                  return (
                    <li
                      key={t.id}
                      className={done ? 'task done' : 'task'}
                      onClick={!canEdit || done ? undefined : () => completeTask(t.id)}
                      title={!canEdit ? '过去的日子只回看' : done ? '这天这一遍已完成' : '标记这天做完后不能撤回'}
                    >
                      <button
                        type="button"
                        className="check"
                        disabled={done || !canEdit}
                        aria-label={done ? '今天已完成' : '标记今天完成'}
                        onClick={(e) => {
                          e.stopPropagation();
                          completeTask(t.id);
                        }}
                      >
                        <svg viewBox="0 0 12 12" fill="none">
                          <path
                            d="M2 6.4l2.6 2.6L10 3.4"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                      <span className="seed">
                        <svg className="seedling" viewBox="0 0 20 24" fill="none">
                          <path d="M10 22V11" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                          <path d="M10 15c-4 0-6-2.4-6-5 3.4-.4 6 1.4 6 5Z" stroke="currentColor" strokeWidth="1.2" />
                          <path d="M10 12c3.4 0 5.6-2 5.6-4.4C12.4 7.2 10 9 10 12Z" stroke="currentColor" strokeWidth="1.2" />
                        </svg>
                        <svg className="sprout" viewBox="0 0 20 24" fill="none">
                          <path d="M10 22V8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                          <path d="M10 13c-4.6.2-7-2.4-7-5.4 4-.4 7 1.8 7 5.4Z" fill="currentColor" opacity=".85" />
                          <path d="M10 9.6c4-.2 6-2.4 6-5C12 4.4 10 6.4 10 9.6Z" fill="currentColor" opacity=".85" />
                        </svg>
                      </span>
                      {editingId === t.id && !done ? (
                        <span className="task-edit" onClick={(e) => e.stopPropagation()}>
                          <input
                            className="te-input"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveEdit();
                              if (e.key === 'Escape') cancelEdit();
                            }}
                            autoFocus
                            maxLength={80}
                            aria-label="改任务名"
                          />
                          <input
                            className="te-date"
                            type="date"
                            value={editDue}
                            onChange={(e) => setEditDue(e.target.value)}
                            aria-label="截止日"
                          />
                          <button type="button" className="te-save" onClick={saveEdit}>
                            保存
                          </button>
                          <button type="button" className="te-cancel" onClick={cancelEdit}>
                            取消
                          </button>
                        </span>
                      ) : (
                        <span className="body">
                          <span className="t-title">{journalTitle(t, selDay)}</span>
                          <span className="t-meta">
                            {done
                              ? selDay === today
                                ? '今天已完成'
                                : '这天已完成'
                              : left === null
                                ? '每天一遍'
                                : left <= 0
                                  ? '今天到期'
                                  : `还有 ${left} 天`}
                          </span>
                        </span>
                      )}
                      {canEdit && !done && editingId !== t.id && (
                        <span className="task-ops">
                          {clockButton(t)}
                          <button
                            type="button"
                            className="task-mod"
                            title="改标题 / 改截止日"
                            aria-label="修改这条"
                            onClick={(e) => {
                              e.stopPropagation();
                              startEdit(t);
                            }}
                          >
                            改
                          </button>
                          <button
                            type="button"
                            className="task-del"
                            title="删掉这条"
                            aria-label="删掉这条"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeTask(t.id);
                            }}
                          >
                            删
                          </button>
                        </span>
                      )}
                    </li>
                  );
                })}
              {selList.length === 0 && longList.length === 0 && (
                <li className="task-empty">
                  <p className="te-main">
                    {selDay === today
                      ? '今天还没有安排。'
                      : selDay > today
                        ? '这天还没有安排。'
                        : '这天没有留下记录。'}
                  </p>
                  <p className="te-sub">
                    {selDay === today
                      ? '写一件想做的事，做完就能折成回声。'
                      : selDay > today
                        ? '写下来，到那天再做。'
                        : '没做完的会滚到第二天，所以这里只留做过的。'}
                  </p>
                </li>
              )}
              {selRows
                .map((row) =>
                row.kind === 'group' ? (
                  (() => {
                    const groupDone = row.items.filter(t => t.done).length;
                    const allDone = groupDone === row.items.length;
                    const open = Boolean(openGroups[row.id]);
                    return (
                      <li
                        key={row.id}
                        className={['task group', allDone ? 'done' : '', open ? 'open' : '']
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <button
                          type="button"
                          className={'check' + (groupDone && !allDone ? ' partial' : '')}
                          disabled={allDone || !canEdit}
                          aria-label={(allDone ? '整组已完成 ' : '完成整组 ') + row.name}
                          role="checkbox" aria-checked={allDone ? true : groupDone ? 'mixed' : false}
                          title={allDone ? '整组已完成' : canEdit ? '完成本组剩余的 ' + (row.items.length - groupDone) + ' 项' : '过去的日子只回看'}
                          onClick={() => completeTask(row.items.filter(t => !t.done).map(t => t.id))}
                        >
                          <svg viewBox="0 0 12 12" fill="none">
                            <path
                              d={groupDone && !allDone ? 'M2.5 6h7' : 'M2 6.4l2.6 2.6L10 3.4'}
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                        <span
                          className="body group-body"
                          onClick={() => toggleGroup(row.id)}
                        >
                          <span className="t-title">{row.name}</span>
                          <span className="t-meta">
                            {allDone
                              ? `整组 ${row.items.length} 条都做完了`
                              : `${groupDone} / ${row.items.length} 做完 · 点开逐条打勾`}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="group-toggle"
                          aria-expanded={open}
                          onClick={() => toggleGroup(row.id)}
                        >
                          {open ? '收起' : '展开'}
                        </button>
                        {open && (
                          <ul className="group-items">
                            {row.items.map((t) => {
                              const done = t.done;
                              return (
                              <li
                                key={t.id}
                                className={done ? 'group-item done' : 'group-item'}
                                onClick={!canEdit || done ? undefined : () => completeTask(t.id)}
                                onKeyDown={
                                  !canEdit || done
                                    ? undefined
                                    : (e) => {
                                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                                          e.preventDefault();
                                          completeTask(t.id);
                                        }
                                      }
                                }
                                role={canEdit && !done ? 'button' : undefined}
                                tabIndex={canEdit && !done ? 0 : -1}
                                title={!canEdit ? '过去的日子只回看' : done ? '已完成' : '点一下，标记这条做完'}
                              >
                                <button
                                  type="button"
                                  className="check"
                                  disabled={done || !canEdit}
                                  aria-label={done ? '已完成' : '完成这一条'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    completeTask(t.id);
                                  }}
                                >
                                  <svg viewBox="0 0 12 12" fill="none">
                                    <path
                                      d="M2 6.4l2.6 2.6L10 3.4"
                                      stroke="currentColor"
                                      strokeWidth="1.8"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                  </svg>
                                </button>
                                <span className="t-title">{journalTitle(t, selDay)}</span>
                              </li>
                              );
                            })}
                          </ul>
                        )}
                      </li>
                    );
                  })()
                ) : (
                ((t) => (
                <li
                  key={t.id}
                  className={t.done ? 'task done' : 'task'}
                  onClick={!canEdit || t.done || editingId === t.id ? undefined : () => completeTask(t.id)}
                  onKeyDown={
                    !canEdit || t.done
                      ? undefined
                      : (e) => {
                          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) completeTask(t.id);
                        }
                  }
                  role={canEdit && !t.done ? 'button' : undefined}
                  tabIndex={canEdit && !t.done ? 0 : -1}
                  title={!canEdit ? '过去的日子只回看' : t.done ? '已完成' : '标记完成后不能撤回'}
                  aria-pressed={t.done}
                >
                  <button
                    type="button"
                    className="check"
                    disabled={t.done || !canEdit}
                    aria-label={t.done ? '已完成' : '标记完成'}
                    onClick={(e) => {
                      e.stopPropagation();
                      completeTask(t.id);
                    }}
                  >
                    <svg viewBox="0 0 12 12" fill="none">
                      <path
                        d="M2 6.4l2.6 2.6L10 3.4"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                  <span className="seed">
                    <svg className="seedling" viewBox="0 0 20 24" fill="none">
                      <path d="M10 22V11" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                      <path d="M10 15c-4 0-6-2.4-6-5 3.4-.4 6 1.4 6 5Z" stroke="currentColor" strokeWidth="1.2" />
                      <path d="M10 12c3.4 0 5.6-2 5.6-4.4C12.4 7.2 10 9 10 12Z" stroke="currentColor" strokeWidth="1.2" />
                    </svg>
                    <svg className="sprout" viewBox="0 0 20 24" fill="none">
                      <path d="M10 22V8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                      <path d="M10 13c-4.6.2-7-2.4-7-5.4 4-.4 7 1.8 7 5.4Z" fill="currentColor" opacity=".85" />
                      <path d="M10 9.6c4-.2 6-2.4 6-5C12 4.4 10 6.4 10 9.6Z" fill="currentColor" opacity=".85" />
                    </svg>
                  </span>
                  {editingId === t.id && !t.done ? (
                    <span className="task-edit" onClick={(e) => e.stopPropagation()}>
                      <input
                        className="te-input"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveEdit();
                          if (e.key === 'Escape') cancelEdit();
                        }}
                        autoFocus
                        maxLength={80}
                        aria-label="改任务名"
                      />
                      <input
                        className="te-date"
                        type="date"
                        value={editDue}
                        onChange={(e) => setEditDue(e.target.value)}
                        aria-label="截止日，留空就是今天做"
                      />
                      <button type="button" className="te-save" onClick={saveEdit}>
                        保存
                      </button>
                      <button type="button" className="te-cancel" onClick={cancelEdit}>
                        取消
                      </button>
                    </span>
                  ) : (
                    <span className="body">
                      <span className="t-title">{journalTitle(t, selDay)}</span>
                      <span className="t-meta">
                        {t.done && t.doneAt
                          ? `${relTime(t.doneAt, now)}完成`
                          : t.due
                            ? `截止 ${t.due}`
                            : t.meta}
                      </span>
                    </span>
                  )}
                  {canEdit && !t.done && editingId !== t.id && (
                    <span className="task-ops">
                      {clockButton(t)}
                      <button
                        type="button"
                        className="task-mod"
                        title="改标题 / 改截止日"
                        aria-label="修改这条"
                        onClick={(e) => {
                          e.stopPropagation();
                          startEdit(t);
                        }}
                      >
                        改
                      </button>
                      <button
                        type="button"
                        className="task-del"
                        title="删掉这条"
                        aria-label="删掉这条"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeTask(t.id);
                        }}
                      >
                        删
                      </button>
                    </span>
                  )}
                </li>
                ))(row.task)
              ))}
            </ol>

            <form
              className={'journal-compose' + (slotEdit ? ' has-slot' : '')}
              onSubmit={(e) => { e.preventDefault(); addTask(); }}
              onKeyDown={e => { if (e.key === 'Escape') setSlotEdit(null); }}
            >
              {slotEdit && <SlotFields slot={slotEdit.slot} prefs={agenda.prefs}
                onChange={slot => setSlotEdit({ ...slotEdit, slot })}/>}
              <div className="journal-entry">
              <input
                value={slotEdit?.id ? slotEdit.title : draft}
                onChange={e => slotEdit?.id ? setSlotEdit({ ...slotEdit, title: e.target.value }) : setDraft(e.target.value)}
                placeholder={
                  !canEdit
                    ? '往回三天只看不改'
                    : selDay === today
                      ? '写一件今天要做的小事，回车记下'
                      : `写给 ${Number(selDay.slice(5, 7))} 月 ${Number(selDay.slice(8))} 日，回车记下`
                }
                aria-label={slotEdit?.id ? '修改定时任务名' : selDay === today ? '新增一条今日任务' : '给这天排一条任务'}
                maxLength={80}
                disabled={!canEdit}
              />
              {canEdit && !slotEdit && <button type="button" className="paper-link entry-clock"
                onClick={() => setSlotEdit({ title: '', slot: draftSlot(selDay) })}><Glyph name="clock" size={15}/>时段</button>}
              {slotEdit && <button type="button" className="paper-link" onClick={() => setSlotEdit(null)}>取消</button>}
              {canEdit && <button className="paper-primary" type="submit" disabled={!(slotEdit?.id ? slotEdit.title : draft).trim() || !!(slotEdit && !validSlot(slotEdit.slot))}>
                {slotEdit?.id ? '保存' : '记下'}</button>}
              </div>
            </form>
            {slotEdit?.id && agenda.slots[slotEdit.id] ?
              <button type="button" className="journal-import" onClick={() => {
                if (slotEdit.id && agenda.changeSlot(slotEdit.id)) setSlotEdit(null);
              }}>移除时段，保留任务</button> :
              <button type="button" className="journal-import" onClick={() => setImporting(true)}><Glyph name="import" size={13}/>导入课表</button>}
            <div className="scroll-quote">把做过的事，折成回声。</div>
          </div>
          <svg className="vine" viewBox="0 0 44 430" aria-hidden="true">
            <path d="M22 2C8 66 38 122 21 184C6 240 34 300 21 356C16 378 20 404 20 428" />
            <ellipse className="leaf" cx="12" cy="88" rx="6" ry="2.6" transform="rotate(-28 12 88)" />
            <ellipse className="leaf" cx="31" cy="150" rx="6" ry="2.6" transform="rotate(26 31 150)" />
            <ellipse className="leaf" cx="12" cy="236" rx="6" ry="2.6" transform="rotate(-30 12 236)" />
            <ellipse className="leaf" cx="31" cy="312" rx="6" ry="2.6" transform="rotate(24 31 312)" />
            <circle className="node on" cx="22" cy="66" r="3.2" />
            <circle className="node on" cx="34" cy="184" r="3.2" />
            <circle className="node" cx="15" cy="302" r="3.2" />
          </svg>
        </section>

        <aside className="right">
          <svg className="hanger" viewBox="0 0 120 58" aria-hidden="true">
            <path d="M60 0C60 18 58 34 60 56" stroke="rgba(34,48,79,.35)" strokeWidth="1" fill="none" />
            <path d="M18 4c14 6 28 8 42 8s28-2 42-8" stroke="rgba(34,48,79,.18)" strokeWidth="1" fill="none" />
          </svg>
          <div className="tanzaku">
            <span className="tz-tie" aria-hidden="true" />
            <div className="tz-title">许愿</div>
            <div className="modes">
              <button type="button" className={wishMode === 'wish' ? 'on' : ''} onClick={() => setWishMode('wish')}>
                愿望
              </button>
              <button type="button" className={wishMode === 'task' ? 'on' : ''} onClick={() => setWishMode('task')}>
                任务
              </button>
            </div>
            <div className="tz-area">
              <textarea
                ref={wishRef}
                value={wish}
                onChange={(e) => setWish(e.target.value)}
                placeholder={wishMode === 'wish' ? '比如：这周把高数第二章过一遍' : '比如：今晚背 30 个单词'}
              />
              <p className="tz-hint">
                <i />
                <span>
                  {wishMode !== 'wish'
                    ? '直接写，不用折'
                    : (() => {
                        const c = loadConfig();
                        return c.baseUrl && c.apiKey && c.model
                          ? 'AI 会先问它缺的信息，再折成几步 · 你都能改'
                          : '还没填 AI · 先给一版本地草稿';
                      })()}
                </span>
              </p>
            </div>
            <div className="tz-submit">
              <small>
                <b>写下来</b>她来折
              </small>
              <button
                className="go"
                type="button"
                title={wishMode === 'wish' ? 'AI 折成几步，再落进手账' : '直接落进手账'}
                onClick={() => void foldWish()}
                disabled={wishBusy}
              >
                {wishBusy ? '…' : '折'}
              </button>
            </div>
          </div>
          <div className="quote">回声不会骗人。</div>
          <div className="echo-panel">
            <div className="ep-top">
              <span className="ep-label">今 日 回 声</span>
              <span className="ep-count">
                <b>{drawProgress}</b>
                <i>/{DRAW_EVERY}</i>
              </span>
            </div>
            <div className="ep-track">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className={i < Math.min(drawProgress, DRAW_EVERY) ? 'ep-seg on' : 'ep-seg'}
                />
              ))}
              <span
                className={drawProgress >= DRAW_EVERY ? 'ep-card on' : 'ep-card'}
                aria-hidden="true"
              />
            </div>
            <div className="ep-note">
              {availableDraws > 0
                ? `有 ${availableDraws} 次抽卡 · 卡面显影`
                : earnedToday >= MAX_DRAWS_PER_DAY
                  ? '今天的卡都领完了 · 明天再来'
                  : `再完成 ${DRAW_EVERY - (drawProgress % DRAW_EVERY)} 件 · 卡面显影`}
            </div>
            <div className="ep-streak">
              <span>
                连续 <b>{streak}</b> 天
              </span>
              <span className="week-dots" aria-label="本周完成情况">
                {week.map((count, index) => (
                  <i key={index} className={count > 0 ? 'on' : ''} title={`${count} 件`} />
                ))}
              </span>
            </div>
          </div>
        </aside>

        <footer className="dock">
          <div className="fan">
            {cards.cards.slice(-4).map((card) => (
              <button
                className="fan-card"
                key={card.id}
                type="button"
                title={`${card.zh} · ${card.word}（${card.rarity}）`}
                onClick={() => openCard(card.id)}
              >
                <LayeredCard
                  rarity={card.rarity}
                  zh={card.zh}
                  en={card.word}
                  pos={`${card.pos} · ${card.enDef}`}
                  stage={card.stage}
                  artSrc={card.artSrc}
                />
              </button>
            ))}
            <div className="fan-card back">
              <span className="cap">
                未 抽
                <i>—</i>
              </span>
            </div>
          </div>
          <div className="dock-meta">
            <button className="seal-count" type="button" onClick={() => openCard()}>
              藏卡<b>{cards.cards.length}</b>张
            </button>
            <button
              className={availableDraws > 0 ? 'draw' : 'draw draw-pending'}
              type="button"
              onClick={onDraw}
            >
              <span>今 日 卡</span>
              <small>
                {availableDraws > 0
                  ? `点开领取 · ${availableDraws} 次`
                  : earnedToday >= MAX_DRAWS_PER_DAY
                    ? '今天领完了'
                    : `还差 ${DRAW_EVERY - (drawProgress % DRAW_EVERY)} 件`}
              </small>
            </button>
            {drawHint && <span className="draw-hint">{drawHint}</span>}
          </div>
        </footer>

      </div>

      {homeOpen && (
        <Suspense fallback={<div className="overlay gate-modal open" role="status">正在进入庭院…</div>}>
          <HomeWindow
            onClose={() => setHomeOpen(false)}
            onGardenChange={() => setCards(loadCards())}
            onSleep={() => {
              setHomeOpen(false);
              setSleeping(true);
            }}
          />
        </Suspense>
      )}

      <WishSheet
        open={wishOpen}
        wish={wishText}
        questions={wishQuestions}
        answers={wishAnswers}
        steps={wishSteps}
        busy={wishBusy}
        source={wishSource}
        notes={wishNotes}
        planMode={wishPlanMode}
        spanDays={wishSpan}
        onAnswer={(index, value) => void answerWish(index, value)}
        onSteps={(next) => {
          wishTouched.current = true;
          setWishSteps(next);
        }}
        onRedo={() => void redoWish()}
        onAccept={acceptWish}
        onClose={() => setWishOpen(false)}
      />

      {avatarOpen && <AvatarModal onClose={() => setAvatarOpen(false)} />}

      {sleeping && <Sleep onReopen={() => setSleeping(false)} />}

      {(drawBusy || artBlocking) && (
        <div className="draw-wait" role="status" aria-live="polite">
          <div className="draw-wait__card">
            <div className="draw-wait__cap">今 日 卡</div>
            {artBlocking && drawnCard ? (
              artFailed ? (
                <>
                  <p className="draw-wait__main">卡面没画出来</p>
                  <p className="draw-wait__sub">
                    接口超时或没接上，词和释义都在。可以重画，或先看看这张卡（卡面空着）。
                  </p>
                  <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 16 }}>
                    <button
                      type="button"
                      onClick={redrawArt}
                      style={{
                        font: 'inherit',
                        fontSize: 12,
                        padding: '6px 16px',
                        borderRadius: 2,
                        border: '1px solid rgba(192,57,43,.9)',
                        background: 'rgba(192,57,43,.9)',
                        color: '#fdf8ee',
                        cursor: 'pointer',
                      }}
                    >
                      重画
                    </button>
                    <button
                      type="button"
                      onClick={() => setArtFailAck(true)}
                      style={{
                        font: 'inherit',
                        fontSize: 12,
                        padding: '6px 16px',
                        borderRadius: 2,
                        border: '1px solid rgba(34,48,79,.35)',
                        background: 'transparent',
                        color: '#22304f',
                        cursor: 'pointer',
                      }}
                    >
                      先看看卡
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="draw-wait__main">正在给「{drawnCard.word}」画卡面</p>
                  <p className="draw-wait__sub">词和释义已经写好，卡面画完才能收进卡册</p>
                  <div className="draw-wait__bar" aria-hidden="true">
                    <span />
                  </div>
                </>
              )
            ) : (
              <>
                <div className="draw-wait__dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
                <p className="draw-wait__main">正在为今天做的事折一个词</p>
                <p className="draw-wait__sub">挑词 · 写释义 · 画卡面，几秒就好</p>
                <div className="draw-wait__bar" aria-hidden="true">
                  <span />
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/*
        卡面没到手（artBlocking）时先不渲染结果弹层：弹层 z-index 高于遮罩，
        提前渲染会盖在遮罩上、让人以为卡已经好了。等图到（或失败被确认）再出。
      */}
      {drawnCard && !artBlocking && (
        <div
          className="draw-result"
          role="dialog"
          aria-label="抽到一张新卡"
          onClick={() => setDrawnCard(null)}
        >
          <div className="dr-inner" onClick={(e) => e.stopPropagation()}>
            <div className="dr-cap">今 日 卡 · {drawnCard.rarity}</div>
            {drawnCard.fromTask && (
              <div className="dr-from">由今天做的「{drawnCard.fromTask}」折出来</div>
            )}
            {artLoading && (
              <div className="dr-painting" aria-live="polite">
                <span className="dr-painting__dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>正在为「{drawnCard.word}」显影…</span>
              </div>
            )}
            <div className={artLoading ? 'dr-card is-painting' : 'dr-card'}>
              <LayeredCard
                rarity={drawnCard.rarity}
                zh={drawnCard.zh}
                en={drawnCard.word}
                pos={`${drawnCard.pos} · ${drawnCard.enDef}`}
                stage={drawnCard.stage}
                artSrc={drawnCard.artSrc}
              />
              {!artLoading && artFailed && (
                <div className="dr-card-fail">
                  <span>这张图没画出来</span>
                  <small>接口超时或没接上，词和卡都在，只是画没出来</small>
                  <button type="button" onClick={redrawArt}>
                    重画
                  </button>
                </div>
              )}
            </div>
            <div className="dr-actions">
              <button
                type="button"
                onClick={() => {
                  const id = drawnCard.id;
                  setDrawnCard(null);
                  openCard(id);
                }}
              >
                看卡册
              </button>
              <button type="button" onClick={() => setDrawnCard(null)}>
                收下
              </button>
            </div>
          </div>
        </div>
      )}

      {albumOpen && (
        <Album onClose={() => setAlbumOpen(false)} initialCardId={albumCard} />
      )}

      {needName && (
        <Welcome
          onDone={(r) => {
            setNickname(r.name);
            // 欢迎页可能刚上传了自定义头像，写完立刻同步到顶栏
            setAvatarSrc(avatarImage(readAvatar()));
            setNeedName(false);
          }}
        />
      )}

      {importing && <Suspense fallback={<div className="timetable-veil" role="status">正在打开课表…</div>}>
        <ImportSheet tasks={tasks} slots={agenda.slots} onClose={() => setImporting(false)}
        onConfirm={lessons => {
          if (!agenda.addEntries(lessons, todayKey())) return false;
          setSelDay(lessons[0].slot.day);
          setImporting(false);
          setDrawHint(`已写入 ${lessons.length} 节课`);
          return true;
        }}/>
      </Suspense>}
      {!!agenda.notices.length && <div className="main-notices">
        <NoticeCard notices={agenda.notices} mode={agenda.prefs.mode} dismiss={agenda.dismiss}
          onView={notice => { setSelDay(notice.day); agenda.dismiss(notice.key); setSettingsOpen(false); }}/>
      </div>}
      {agenda.error && <button type="button" role="alert" className="agenda-error" onClick={agenda.clearError}>{agenda.error}</button>}

      {settingsOpen && (
        <SettingsModal
          agenda={agenda}
          pane={pane}
          onPaneChange={setPane}
          onClose={() => setSettingsOpen(false)}
          theme={theme}
          onThemeChange={setTheme}
          nickname={nickname}
          onNicknameChange={setNickname}
        />
      )}
    </div>
  );
}
