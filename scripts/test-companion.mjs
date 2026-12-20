/** 本地执行 pnpm test:companion。只用人工构造的任务和本地时间，不发桌面通知。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false, appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, logLevel: 'error',
});
let count = 0;
function check(name, test) {
  test();
  console.log('通过  ' + name);
  count++;
}
try {
  const [a, { parseTimetable }, r, store, avatars] = await Promise.all([
    '/src/app/companion/agenda.ts', '/src/app/companion/timetable.ts',
    '/src/app/reminder.ts', '/src/lib/taskStore.ts', '/src/app/avatar.ts',
  ].map(file => server.ssrLoadModule(file)));
  const day = '2026-12-19', next = '2026-12-20';
  const at = (time, date = day) => new Date(date + 'T' + time);
  const course = { id: 'c1', title: '高等数学', day, done: false };
  const slot = { day, kind: 'class', start: '09:00', end: '10:00', minutes: null };
  const due = (time, { task = course, when = slot, prefs = {}, sent = {}, date = day } = {}) =>
    a.dueNotices([task], { c1: when }, { ...a.DEFAULT_PREFS, ...prefs }, sent, at(time, date));
  check('时段拒绝无效日期、反向时间、未知类别和范围外的提前量', () => {
    assert(a.validSlot(slot));
    for (const invalid of [{ day: '2026-02-29' }, { start: '9:00' }, { start: '10:00' }, { end: '24:00' },
      { end: '08:45' }, { minutes: 14 }, { kind: 'other' }, { start: ['09:00'] }]) {
      assert(!a.validSlot({ ...slot, ...invalid }));
    }
  });
  check('课程开始前十分钟只触发一次，重载后也去重', () => {
    assert.equal(due('08:49:59').length, 0);
    const first = due('08:50:00');
    assert.equal(first.length, 1);
    assert.equal(first[0].detail, '还有 10 分钟开始');
    const sent = a.recordNotices({ old: at('07:00').getTime() }, first, +at('08:50'));
    assert.deepEqual(Object.keys(sent), ['c1/2026-12-19/09:00']);
    assert.equal(due('08:56', { sent: JSON.parse(JSON.stringify(sent)) }).length, 0);
    assert.equal(due('08:56', { sent, when: { ...slot, start: '09:05' } }).length, 1);
  });
  check('唤醒补提醒、到点更新、结束后不补响', () => {
    assert.equal(due('08:56:01')[0].detail, '还有 4 分钟开始');
    assert.equal(due('09:00:10')[0].detail, '现在开始');
    assert.equal(due('09:01:00')[0].detail, '正在进行');
    assert.equal(due('10:00').length, 0);
    assert.equal(due('11:10').length, 0);
  });
  check('完成、删除、单项静音、全局关闭和无时段都不响', () => {
    for (const option of [
      { task: { ...course, done: true } }, { task: { ...course, deleted: true } },
      { when: { ...slot, minutes: -1 } }, { prefs: { enabled: false } }, { when: null },
    ]) assert.equal(due('09:00', option).length, 0);
  });
  check('提前量支持跟随默认和单独覆盖，零分钟表示开始时', () => {
    assert.equal(due('08:30', { prefs: { minutes: 30 } }).length, 1);
    assert.equal(due('08:30', { prefs: { minutes: 30 }, when: { ...slot, minutes: 5 } }).length, 0);
    assert.equal(due('08:59:59', { when: { ...slot, minutes: 0 } }).length, 0);
    assert.equal(due('09:00', { when: { ...slot, minutes: 0 } }).length, 1);
  });
  check('跨午夜按开始日期去重，明天字样到零点消失', () => {
    const task = { ...course, day: next };
    const when = { ...slot, day: next, start: '00:05', end: '00:35' };
    const list = due('23:55', { task, when });
    assert.equal(list[0].caption, '明天 00:05–00:35');
    assert.equal(a.noticeTime(list[0].starts, list[0].expires, at('00:00', next)).caption, '00:05–00:35');
    const sent = a.recordNotices({}, list, +at('23:55'));
    assert.equal(due('00:01', { task, when, sent, date: next }).length, 0);
  });
  check('长期任务按天完成，昨日完成不取消今日安排，到期停止', () => {
    const task = { ...course, repeat: 'daily', until: next, doneDays: [day] };
    assert.equal(due('08:50', { task }).length, 0);
    assert.equal(due('08:50', { task, date: next }).length, 1);
    assert.equal(due('08:50', { task, date: '2026-12-21' }).length, 0);
  });
  check('同刻按上课时间排序，普通任务结转不会继承旧闹钟', () => {
    const second = { ...course, id: 'c2', title: '实验' }, plain = { ...course, id: 'p' };
    const tasks = [plain, second, course];
    const slots = { c1: slot, c2: { ...slot, start: '09:10', minutes: 30 } };
    assert.deepEqual(a.orderedItems(tasks, slots, day).map(t => t.id), ['c1', 'c2', 'p']);
    assert.deepEqual(a.dueNotices(tasks, slots, a.DEFAULT_PREFS, {}, at('08:50')).map(n => n.id), ['c1', 'c2']);
    const carried = store.carryOver(tasks, next).next;
    assert.equal(carried.length, 3);
    assert(carried.every(t => !a.slotFor(t, slots, next)));
    assert.equal(a.dueNotices(carried, slots, a.DEFAULT_PREFS, {}, at('08:52', next)).length, 0);
  });
  check('每日复习独立开关、今日静音与跨午夜推迟', () => {
    const data = { at: '23:55', off: false };
    assert(!r.reminderDue({ ...data, off: true }, at('23:58')));
    assert(r.reminderDue(data, at('23:55')));
    const today = r.markFired(data, at('23:55'));
    assert(!r.reminderDue(today, at('23:57')));
    const later = r.snooze(today, 10, at('23:55'));
    assert(!r.reminderDue(later, at('00:04', next)));
    assert(r.reminderDue(later, at('00:05', next)));
    const shown = r.markFired(later, at('00:05', next));
    assert(!r.reminderDue(shown, at('00:06', next)));
    assert(r.reminderDue(shown, at('23:55', next)));
    assert(!r.reminderDue(r.muteToday(today, at('23:57')), at('23:59')));
  });
  check('CSV、表格粘贴、中文标点、引号、旧课和重复课', () => {
    const csv = '\uFEFF日期,开始,结束,名称,重复周数\r\n2026/12/19,9:00,10:00,"数学,上",3\n' +
      '2026-12-19，9:00，10:00，"数学,上"，3\n2026-12-18\t10:30\t11:30\t物理\t2\nbad';
    const result = parseTimetable(csv, day);
    assert.deepEqual([result.lessons.length, result.duplicate, result.skipped, result.invalid.length], [4, 3, 1, 1]);
    assert.equal(result.lessons[0].title, '数学,上');
    assert.equal(parseTimetable(csv, day, result.lessons).lessons.length, 0);
    assert.throws(() => parseTimetable(Array.from({ length: 601 }, (_, i) => day + ',09:00,10:00,课' + i).join('\n'), day), /600/);
  });
  const calendar = (rule = '', extra = '') => 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:高等数学\nDTSTART:20261219T090000\nDTEND:20261219T100000\n' +
    (rule && 'RRULE:' + rule + '\n') + extra + 'END:VEVENT\nEND:VCALENDAR';
  check('ICS 单次、隔周、排除日期、明确截止时间', () => {
    assert.equal(parseTimetable(calendar(), day).lessons.length, 1);
    const result = parseTimetable(calendar('FREQ=WEEKLY;BYDAY=SA;INTERVAL=2;COUNT=3', 'EXDATE:20270102T090000\n'), day);
    assert.deepEqual(result.lessons.map(l => l.slot.day), [day, '2027-01-16']);
    assert.equal(parseTimetable(calendar('FREQ=WEEKLY;UNTIL=20261226T085959'), day).lessons.length, 1);
    assert.equal(parseTimetable(calendar('FREQ=WEEKLY;UNTIL=20261226'), day).lessons.length, 2);
  });
  check('拒绝未结束的循环、不支持的规则、跨日课和非法时刻', () => {
    for (const data of [calendar('FREQ=WEEKLY'), calendar('FREQ=DAILY;COUNT=3'), calendar('FREQ=WEEKLY;BYDAY=MO,WE;COUNT=3'),
      calendar('FREQ=WEEKLY;COUNT=53'), calendar('FREQ=WEEKLY;UNTIL=20281219'), calendar().replace('19T1000', '20T1000'),
      calendar().replace('19T0900', '19T2400')]) assert.equal(parseTimetable(data, day).invalid.length, 1);
  });
  check('应用、托盘和头像是独立资源，页面无替换托盘图标的权限', () => {
    const read = f => fs.readFileSync(new URL('../' + f, import.meta.url));
    const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
    const acl = JSON.parse(read('src-tauri/capabilities/default.json'));
    const app = read('src-tauri/icons/companion/128x128@2x.png');
    const tray = read('src-tauri/icons/companion/tray.png');
    const user = read('public' + avatars.avatarImage('cleo'));
    assert(conf.bundle.icon.includes('icons/companion/icon.ico'));
    assert(!acl.permissions.some(p => p === 'core:default' || p.startsWith('core:tray:') || p.endsWith('allow-set-icon')));
    assert(!app.equals(user) && !tray.equals(user));
    assert.equal(avatars.avatarImage('data:image/jpeg;base64,x'), 'data:image/jpeg;base64,x');
    assert.match(read('index.html').toString(), /href="\/brand\/echo.png"/);
    assert.equal(tray.readUInt32BE(16), 32);
    assert.equal(tray[25], 6);
  });
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null }, configurable: true });
  const [weekly, pdf, periods, files, art] = await Promise.all([
    '/src/app/companion/weekly.ts', '/src/app/companion/pdfTable.ts',
    '/src/app/companion/periods.ts', '/src/app/companion/tableFiles.ts',
    '/src/app/world/itemArtwork.ts',
  ].map(file => server.ssrLoadModule(file)));
  check('同一清单同步顺序、许愿组、当天勾选和旧数据', () => {
    const tasks = [
      { ...course, id: 'x', repeat: 'daily', done: true },
      { ...course, id: 'a', title: '今天整理照片' },
      { ...course, id: 'b', groupId: 'wish-one', groupName: '读书', createdAt: 20 },
      { ...course, id: 'c', groupId: 'wish-one', groupName: '读书', createdAt: 21, repeat: 'daily' },
      course,
    ];
    const list = store.dayTasks(tasks, [], day);
    const items = a.orderedItems(list, { c1: slot }, day);
    assert.deepEqual(items.map(t => t.id), ['c1','x','c','b','a']);
    assert.deepEqual(items.filter(t => t.group).map(t => t.group.name), ['读书','读书']);
    assert.equal(items.at(-1).title, '整理照片');
    assert(items[1].done);
    const done = a.markTasksDone(tasks, ['b','c'], day, 100);
    assert.equal(store.dayTasks(done, [], day).filter(t => t.done).length, 3);
    assert.equal(store.dayTasks(done, [], next).filter(t => t.done).length, 0);
    const changed = a.markTasksDone(done, ['x'], next, 101);
    assert.deepEqual(changed[0].doneDays, [day, next]);
    assert.equal(a.groupTaskRows([tasks[2], { ...tasks[3], groupName: '写字' }]).length, 2);
  });
  check('普通、长期和分组任务只能完成一次，重复操作不改时间和记录', () => {
    const previous = { ...course, done: true, repeat: 'daily' };
    const both = a.markTasksDone([previous], [course.id], next, 123);
    assert.deepEqual(both[0].doneDays, [day, next]);
    assert.deepEqual(a.markTasksDone(both, [course.id, course.id], next, 456), both);
    assert.deepEqual(a.markTasksDone(both, [course.id], day, 789), both);
    assert(store.dayTasks(both, [], day)[0].done);
    assert(store.dayTasks(both, [], next)[0].done);
    const one = a.markTasksDone([course], [course.id], day, 124);
    assert.equal(a.markTasksDone(one, [course.id], day, 987)[0].doneAt, 124);
    assert.equal(a.markTasksDone(one, [course.id], next, 999)[0].done, true);
    assert.equal('undoCompletion' in a, false);
  });
  check('终止长期任务只清除待办，已完成日期和提前做完的日期都保留', () => {
    const series = { ...course, repeat: 'daily', doneDays: [day], doneAt: 555 };
    const past = a.finishSeries(series, next);
    assert(store.dayTasks(past, [], day)[0].done);
    assert.equal(store.dayTasks(past, [], next).length, 0);
    assert.equal(past[0].doneAt, 555);
    const later = weekly.daysFrom(day, 2), last = weekly.daysFrom(day, 3);
    const history = a.finishSeries({ ...series, doneDays: [day, later, last] }, next);
    assert.equal(store.dayTasks(history, [], next).length, 0);
    for (const date of [day, later, last]) assert(store.dayTasks(history, [], date)[0].done);
    assert.equal(history.filter(t => t.doneAt).length, 1);
    assert.equal(history.find(t => t.id === series.id).doneAt, 555);
    assert.equal(a.finishSeries(course, day).length, 0);
  });
  check('混合单双周、独立周、倒序和无效周次', () => {
    assert.deepEqual(weekly.weekNumbers('3周,7-9周(单),13-17周（单）'), [3,7,9,13,15,17]);
    assert.deepEqual(weekly.weekNumbers('第13周'), [13]);
    assert.deepEqual(weekly.weekNumbers('2-8周(双)，第8周'), [2,4,6,8]);
    for (const value of ['8-5周', '0周', '60周', '1-2周(待定)', '']) assert.throws(() => weekly.weekNumbers(value));
  });
  // 仅用虚构课程和排版坐标，测试中不需要真实学生文件。
  const line = (text, left = 5, top = 30) => ({ text, left, top, width: 20 });
  const termName = line('2026-2027学年第1学期', 3, 3);
  const list = pdf.parsePdfSpans([termName, line('星期一', 10, 60), line('1-2', 70),
    line('写作', 120), line('周数: 1-2周/校区: 绍兴/场地: A101/教师: 甲', 250),
    line('写作', 120), line('周数: 第3周/校区: 绍兴/场地: B201/教师: 乙', 250),
    line('其他课程：无安排甲;无安排乙;')]);
  check('教务 PDF 列表合并星期、节次，表格跨页续接，版式间去重', () => {
    const grid = pdf.parsePdfSpans([termName,
      ...[...'一二三四五六日'].map((d,i) => line('星期'+d, 100 + i * 80, 6)),
      line('写', 80), line('作', 80), line('(1-2节)1-2周/校区:绍兴/场', 80),
      line('地:A101/教师:甲/学分:2.0', 80, 2), line('写作(1-2节)第3周/校区:绍兴/场地:B201/教师:乙/学分:2.0', 80, 10)]);
    assert.equal(list.untimed, 2);
    assert.deepEqual(list.courses, grid.courses);
    const term = periods.defaultTerm(list), now = new Date('2026-09-14T08:00');
    const result = weekly.expandWeekly(list, term, now);
    assert.equal(result.lessons.length, 3);
    assert.equal(result.lessons[0].slot.start, '08:40');
    assert.equal(result.lessons[0].slot.end, '10:15');
    assert.equal(result.lessons[2].title, '写作 · B201');
    assert.equal(weekly.expandWeekly(grid, term, now, result.lessons).duplicate, 3);
    assert.equal(weekly.expandWeekly(grid, { ...term, end: '2026-09-23' }, new Date('2026-09-14T10:16')).lessons.length, 1);
    assert.throws(() => pdf.parsePdfSpans([]));
    assert.throws(() => pdf.parsePdfSpans([line('不完整的表格')]));
  });
  check('作息保留空节、长课间和下午首节，所有学校模板均可用', () => {
    assert.equal(new Set(periods.profiles.map(p => p.id)).size, periods.profiles.length);
    assert.equal(periods.profiles.filter(p => !p.source).length, 4);
    assert.equal(periods.profiles.filter(p => p.source).length, 46);
    for (const profile of periods.profiles) {
      const term = { ...periods.defaultTerm(list), ...periods.profileTimes(profile.id, 2) };
      assert.equal(weekly.verifyTerm(list, term), '', profile.name);
    }
    const winter = periods.profileTimes('nwpu-w', 1);
    assert.equal(winter.periods[4].end, '13:05');
    assert.equal(winter.periods[5].end, '13:50');
    assert(periods.hasMixedHours(winter));
    assert.equal(periods.profileTimes('gxu', 1).periods[10].start, '19:40');
    assert.equal(periods.defaultTerm({ ...list, campus: '南京大学' }).profile, 'nju');
    const term = periods.defaultTerm(list);
    assert.equal(term.periods[4].start, '');
    assert.equal(term.periods[5].start, '13:30');
    const changed = periods.changeDuration(term.periods, 40);
    assert.equal(changed[0].end, '09:20');
    assert.equal(changed[1].start, '09:25');
    assert.equal(changed[5].start, '13:30');
    assert(weekly.verifyTerm(list, { ...term, first: '2026-09-15' }));
    assert(weekly.verifyTerm(list, { ...term, duration: 0 }));
  });
  check('识别粘贴的校方作息，空节不补，起止冲突须纠正', () => {
    const data = periods.parsePeriodText('预备铃 8:00\n第一节 8:10 ～ 8:55\n第二节 9:00 至 9:45\n第五节 不排课\n下午 第六节 13:30–14:20', 4);
    assert.equal(data.periods[4].start, '');
    assert.equal(data.periods[5].end, '14:20');
    assert.equal(data.duration, 45);
    assert.equal(periods.hasMixedHours(data), true);
    assert.throws(() => periods.parsePeriodText('第一节 08:30–09:00\n第一节 09:00–10:00', 1));
    assert.throws(() => periods.parsePeriodText('10:00–09:00', 1));
    const overlapping = periods.parsePeriodText('08:00–08:50\n08:40–09:30', 2);
    assert.match(weekly.verifyTerm(list, { ...periods.defaultTerm(list), ...overlapping }), /重叠/);
  });
  check('粘贴周课表与日期课表不混淆，异常节次不落盘', () => {
    const header = files.WEEKLY_EXAMPLE + '\n';
    const reordered = '2026-2027学年第1学期\n课程名称\t星期几\t周次\t节次\n写作\t周三\t2周\t4';
    assert(files.hasWeekHeader(reordered));
    assert.equal(files.fromText(reordered).table.courses[0].weekday, 3);
    assert.equal(files.hasWeekHeader('2026-12-19,11:00,12:00,星期'), false);
    const data = files.fromText(header + '周二,6-7,画画,"2-4周,6周",A,绍兴');
    assert.deepEqual(data.table.courses[0].weeks, [2,3,4,6]);
    assert.throws(() => files.fromText(header + '周二,8-7,画画,5周,A,绍兴'));
    assert.equal(files.fromText('2026-12-19,11:00,12:00,英语').table, undefined);
  });
  {
    const queue = art.createArtQueue();
    const order = [], release = [];
    function schedule(key) {
      return queue.add(key, () => new Promise(resolve => {
        order.push(key);
        release.push(() => resolve({ ok: true, art: key }));
      }));
    }
    const first = schedule('first');
    const all = [first, schedule('second'), schedule('third'), schedule('hovered')];
    assert.equal(schedule('first'), first);
    queue.promote('hovered', 4);
    await Promise.resolve();
    assert.deepEqual(order, ['first', 'second']);
    release.shift()();
    await first;
    await Promise.resolve();
    assert.deepEqual(order, ['first', 'second', 'hovered']);
    release.shift()();
    await all[1];
    await Promise.resolve();
    for (const finish of release) finish();
    await Promise.all(all);
    check('道具图同词只排一次，同时最多两张，优先显示正在看的物品', () => {
      assert.deepEqual(order, ['first', 'second', 'hovered', 'third']);
    });
  }

  console.log('桌宠与提醒回归通过 ' + count + ' 项');
} finally {
  await server.close();
}
