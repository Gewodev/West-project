import assert from 'node:assert/strict';
import {
  byLength, courseShares, dayKeyOf, dayNumber, filterRows, nextPeriod, periodOf, previousPeriod, productiveSessions,
  readSessions, secondsIn, studyDays, studyHours, studyLevel, studyReport, taskReport, weekdayOf,
} from '../src/lib/studyAnalytics.ts';
import { headline, periodLabel, periodPhrase, rangeText, timeTicks, timeText } from '../src/components/analytics/text.ts';
import { snapshotScore, isStateSnapshot } from '../src/lib/stateSnapshot.ts';

const ALL = { course: '', mode: 'all' } as const;
const goal = () => 60;
let checks = 0;
const equal = (actual: unknown, expected: unknown, message?: string) => { checks++; assert.deepEqual(actual, expected, message); };

/* Which sessions count, and the last seven days */
const today = dayNumber('2026-10-12');
const focus = { id: 'a', type: 'pomodoro', startedAt: new Date(2026, 9, 12, 9).toISOString(), duration: 1800, pauseDuration: 600 };
const sessions = [focus, { ...focus, type: 'break' }, { ...focus, isDistraction: true }, { ...focus, duration: -20 }, { ...focus, startedAt: 'invalid' }];
equal(productiveSessions(sessions).length, 1);
const rows = readSessions(sessions, [], []);
equal(rows.length, 2, 'la distracción se lee, marcada, para la lista');
const days = studyDays(rows, ALL);
equal(weekdayOf(today - 6), 1);
equal(weekdayOf(today), 0);
equal(days.get(today)!.seconds / 60, 30);
const report = studyReport(periodOf('week', today), days, rows, goal, today);
equal(report.now.sessions, 1);
equal([report.now.distractions, report.now.distractedSeconds], [1, 1800]);
equal(report.hours.hours[9].focus, 0.75);
equal(report.hours.hours[8].focus, null);
equal(studyHours(readSessions([{ ...focus, type: 'chrono', pauseDuration: NaN }], [], []), { from: today, to: today }).hours[9].focus, 1);

/* Days and periods */
equal(dayKeyOf(dayNumber('2024-02-29') + 1), '2024-03-01');
equal(weekdayOf(dayNumber('1969-12-28')), 6);
const span = (period: { from: number; to: number }) => [dayKeyOf(period.from), dayKeyOf(period.to)];
equal(span(periodOf('week', dayNumber('2027-01-01'))), ['2026-12-28', '2027-01-03']);
equal(span(periodOf('month', dayNumber('2024-02-10'))), ['2024-02-01', '2024-02-29']);
equal(span(periodOf('quarter', dayNumber('2026-12-23'))), ['2026-10-01', '2026-12-31']);
equal(span(previousPeriod(periodOf('quarter', dayNumber('2026-02-23')))), ['2025-10-01', '2025-12-31']);
equal(span(nextPeriod(periodOf('year', today))), ['2027-01-01', '2027-12-31']);

/* A session that crosses midnight counts on both days and in each hour, once */
const night = readSessions([{ id: 'n', type: 'chrono', startedAt: new Date(2026, 9, 10, 23, 30).toISOString(), endedAt: new Date(2026, 9, 11, 1).toISOString(), duration: 5400 }], [], []);
const nightDays = studyDays(night, ALL, { '2026-10-10': 1800, '2026-10-11': 3600 });
equal([nightDays.get(today - 2)!.seconds, nightDays.get(today - 1)!.seconds], [1800, 3600]);
const nightHours = studyHours(night, { from: today - 2, to: today - 1 });
equal([nightHours.cells[5][23], nightHours.cells[6][0], nightHours.max], [1800, 3600, 3600]);
equal(nightHours.best, { weekday: 6, from: 0 });
equal(secondsIn(nightDays, { from: today - 1, to: today }), 3600);

/* What the timer counted and no session explains has no course; filters leave it out */
const courses = [{ id: 'c1', name: 'Física', color: '#123' }, { id: 'c2', name: 'Arte', color: '#456' }];
const tasks = [{ id: 't1', title: 'Informe', course: 'Arte', status: 'progreso' }];
const day = (date: number, extra: object) => ({ id: String(Math.random()), type: 'pomodoro', startedAt: new Date(2026, 9, date, 10).toISOString(), duration: 1800, ...extra });
const mixed = readSessions([
  day(12, { courseId: 'c1' }), day(12, { taskId: 't1' }), day(12, { subjects: ['c1', 'c2'], type: 'chrono' }), day(12, { courseId: 'borrado' }), day(6, { courseId: 'c1', duration: 3600 }),
], courses, tasks);
const tracked = studyDays(mixed, ALL, { '2026-10-12': 9000, basura: 50 });
equal([...tracked.get(today)!.courses], [['c1', 2700], ['c2', 2700], ['', 3600]]);
equal(tracked.get(today)!.seconds, 9000);
const week = studyReport(periodOf('week', today), tracked, mixed, goal, today);
equal(week.courses.map(item => [item.id, item.seconds, item.previous]), [['c1', 2700, 0], ['c2', 2700, 0], ['', 3600, 0]], 'el lunes se compara solo con el lunes anterior');
equal(courseShares(tracked, { from: today, to: today }, { from: today - 7, to: today - 1 })[0].previous, 3600);
const art = { course: 'c2', mode: 'all' } as const;
equal(secondsIn(studyDays(filterRows(mixed, art), art), week.elapsed), 2700);
const chrono = { course: '', mode: 'chrono' } as const;
equal(secondsIn(studyDays(filterRows(mixed, chrono), chrono), week.elapsed), 1800);

/* Goals, active days and the week in progress */
const wednesday = today + 2;
const goals = studyReport(periodOf('week', wednesday), studyDays([], ALL, {
  '2026-10-05': 7200, '2026-10-06': 3600, '2026-10-09': 9999, '2026-10-12': 3600, '2026-10-13': 3599, '2026-10-14': 30,
}), [], value => (value === wednesday ? 0 : 60), wednesday);
equal([goals.inProgress, span(goals.elapsed), span(goals.before)], [true, ['2026-10-12', '2026-10-14'], ['2026-10-05', '2026-10-07']]);
equal([goals.now.metDays, goals.now.goalDays, goals.now.activeDays, goals.previous.metDays], [1, 2, 2, 2]);
equal(goals.now.focus, null);
equal(goals.buckets.map(bucket => bucket.future), [false, false, false, true, true, true, true]);
equal(goals.hours.best, null);
const year = studyReport(periodOf('year', today), tracked, mixed, goal, today);
equal(year.buckets.length, 53);
equal([year.buckets[0].from, year.buckets[52].to], [year.period.from, year.period.to]);
equal([year.buckets[0].goal, year.buckets[1].goal], [4 * 3600, 7 * 3600]);
equal(year.buckets.reduce((sum, bucket) => sum + bucket.seconds, 0), year.now.seconds);
equal([0, 1, 1000, 2700, 3600].map(value => studyLevel(value, 3600)), [0, 1, 2, 3, 4]);

/* Session length: a difference has to be clear before it is called better */
const lengths = (list: [number, number][]) => byLength(readSessions(list.map(([minutes, pause], index) => day(1 + index, { duration: minutes * 60, pauseDuration: pause * 60 })), [], []));
equal(lengths([[20, 0], [20, 0], [20, 0], [60, 20], [60, 20], [60, 20]]).best, 0);
equal(lengths([[20, 0], [60, 20], [60, 20], [60, 20]]).best, -1);
equal(lengths([[20, 0], [25, 0], [75, 5]]).groups.map(group => group.rows.length), [1, 1, 0, 1]);
const rated = readSessions([day(12, { volmeter: 15 }), day(12, { volmeter: 8, plannedSessionId: 'p' }), day(12, {})], [], []);
equal(rated.map(row => row.rating), [0.75, 0.8, null]);

/* Tasks */
const at = (date: number) => new Date(2026, 9, date, 18).toISOString();
const work = taskReport([
  { id: '1', course: 'Física', status: 'completado', dueDate: '2026-10-12', completedAt: at(12), estimatedMinutes: 60, studyTime: 1800 },
  { id: '2', course: 'Física', status: 'completado', dueDate: '2026-10-11', completedAt: at(12) },
  { id: '3', course: 'Arte', status: 'completado', completedAt: at(6) },
  { id: '4', course: 'Arte', status: 'progreso', dueDate: '2026-10-10' },
  { id: '5', course: '', status: 'inicio', dueDate: '2026-10-12' },
], { from: today, to: today }, { from: today - 7, to: today - 1 }, today);
equal([work.completed, work.dated, work.onTime, work.completedBefore, work.overdue], [2, 2, 1, 1, 1]);
equal([work.done, work.doing, work.waiting], [3, 1, 1]);
equal(work.groups.map(group => group.course), ['Arte', 'Sin curso', 'Física']);
equal([work.groups[2].estimated, work.groups[2].spent], [3600, 1800]);

/* Words */
const sentence = (now: number, before: number, anchor = today, reference = today) => {
  const period = periodOf('week', anchor);
  return headline({ ...studyReport(period, new Map(), [], goal, reference), now: { ...report.now, seconds: now * 60 }, previous: { ...report.now, seconds: before * 60 } }, reference);
};
equal(sentence(654, 534), { lead: 'Esta semana llevas', course: '', change: '2 h más que la semana pasada a estas alturas' });
equal(sentence(60, 180, today - 7), { lead: 'Del 5 al 11 de octubre estudiaste', course: '', change: '2 h menos que la semana anterior' });
equal(sentence(60, 62).change, 'casi lo mismo que la semana pasada a estas alturas');
equal(sentence(60, 0).change, 'sin estudio la semana pasada para comparar');
equal(sentence(0, 0).change, '');
equal(periodPhrase(periodOf('month', dayNumber('2025-11-03')), today), 'En noviembre de 2025');
equal(periodLabel(periodOf('quarter', today), today), 'Oct – dic 2026');
equal(rangeText(periodOf('week', dayNumber('2026-12-30'))), '28 dic – 3 ene');
equal([timeText(45), timeText(5400), timeText(200 * 3600)], ['45 s', '1 h 30 min', '200 h']);
equal(timeTicks(7200).map(value => value / 60), [0, 30, 60, 90, 120]);
equal(timeTicks(0).length, 3);

equal(isStateSnapshot({ tasks: [], notes: [] }), true);
equal(snapshotScore({ _savedAt: 3, tasks: [{ dueDate: '2099-01-01' }] }), 3);
equal(snapshotScore({ tasks: [{ dueDate: '2099-01-01' }] }), 0);
console.log(`${checks}/${checks} analytics and snapshot regression assertions passed`);
