import assert from 'node:assert/strict';
import { eventsOn, moveSeries, overrideOccurrence, removeOccurrence, sessionsOn } from '../src/lib/plannerOccurrences';
import { nextOccurrence } from '../src/lib/eventOccurrence';
import { endMinutes, hoursToShow, layoutLanes, moveSpan, toClock } from '../src/lib/timeGrid';

const base = { id: 'gym', title: 'Gimnasio', date: '2026-12-07', allDay: false, startTime: '07:00', endTime: '08:00', color: '#111111', repeat: 'custom_days' as const, repeatDays: [0, 2], repeatUntil: '2026-12-31' };
const on = (event: typeof base, iso: string) => eventsOn([event], iso);

assert.equal(on(base, '2026-12-07').length, 1);
assert.equal(on(base, '2026-12-09').length, 1);
assert.equal(on(base, '2026-12-08').length, 0);
assert.equal(on(base, '2027-01-04').length, 0, 'The series ends on its last day');
assert.equal(on(base, '2026-11-30').length, 0, 'Nothing before the first day');

const moved = overrideOccurrence(base, '2026-12-09', { date: '2026-12-11', startTime: '10:00', endTime: '11:00' }) as typeof base;
assert.equal(on(moved, '2026-12-09').length, 0);
const [there] = on(moved, '2026-12-11');
assert.deepEqual([there?.startTime, there?.date, there?.occurrence], ['10:00', '2026-12-11', '2026-12-09'], 'A moved day appears where it was dropped');
const back = overrideOccurrence(moved, '2026-12-09', { date: '2026-12-09', startTime: '07:00', endTime: '08:00' });
assert.equal(back.occurrenceOverrides, undefined, 'Returning it to its place leaves no trace');

// Shape written by 6.55.2, where the moved day was hidden everywhere.
const legacy = { ...base, exceptions: ['2026-12-09'], occurrenceOverrides: { '2026-12-09': { date: '2026-12-11' } } };
assert.equal(on(legacy, '2026-12-11').length, 1, 'Days lost by the previous version come back');
assert.equal(nextOccurrence(legacy, new Date('2026-12-10T09:00:00'))?.date, '2026-12-11');

const gone = removeOccurrence(moved, '2026-12-09');
assert.equal(on(gone as typeof base, '2026-12-11').length, 0);
assert.equal(on(gone as typeof base, '2026-12-14').length, 1);

const shifted = moveSeries(base, '2026-12-09', { date: '2026-12-10', startTime: '09:00', endTime: '10:00' });
assert.deepEqual([shifted.date, shifted.repeatDays, shifted.startTime], ['2026-12-08', [1, 3], '09:00']);
const daily = moveSeries({ ...base, repeat: 'daily' as const }, '2026-12-09', { date: '2026-12-10', startTime: '09:00', endTime: '10:00' });
assert.deepEqual([daily.date, daily.startTime], ['2026-12-07', '09:00'], 'A daily event keeps its first day');

const session = { id: 's', courseId: '', date: '2026-12-07', title: 'x', durationMinutes: 30, type: 'estudio', completed: false, createdAt: '', repeat: 'weekly' as const, exceptions: ['2026-12-14'] };
assert.deepEqual(['2026-12-07', '2026-12-14', '2026-12-21'].map(iso => sessionsOn([session], iso).length), [1, 0, 1]);

const lanes = layoutLanes([{ id: 'a', start: 60, end: 180 }, { id: 'b', start: 90, end: 120 }, { id: 'c', start: 130, end: 170 }, { id: 'd', start: 200, end: 260 }]);
assert.deepEqual(lanes.get('a'), { left: 0, width: 0.5 });
assert.deepEqual(lanes.get('c'), { left: 0.5, width: 0.5 }, 'A freed column is used again');
assert.deepEqual(lanes.get('d'), { left: 0, width: 1 }, 'Without a clash it uses the full width');
const wide = layoutLanes([{ id: 'a', start: 0, end: 60 }, { id: 'b', start: 0, end: 60 }, { id: 'c', start: 0, end: 60 }, { id: 'd', start: 60, end: 90 }, { id: 'e', start: 30, end: 90 }]);
assert.equal(new Set([...wide.values()].map(l => l.left)).size, 4);
assert.equal(endMinutes('23:59', 1380), 1440);
assert.equal(endMinutes('00:00', 1380), 1440);
assert.equal(toClock(1440), '23:59');
assert.deepEqual(moveSpan(600, 690, 1420), { start: 1350, end: 1440 });
assert.deepEqual(hoursToShow([{ start: 480, end: 600 }], [6, 22]), [8, 16]);
assert.deepEqual(hoursToShow([{ start: 1260, end: 1440 }], [6, 22]), [16, 24]);
console.log('PASS repeated events, moved days, series changes and time grid layout');
