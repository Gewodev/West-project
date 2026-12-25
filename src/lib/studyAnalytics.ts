export interface AnalyticsSession {
  type: string;
  startedAt: string;
  duration: number;
  pauseDuration?: number;
  isDistraction?: boolean;
}
export interface StatSession extends AnalyticsSession {
  id: string;
  endedAt?: string;
  title?: string;
  taskId?: string;
  taskTitle?: string;
  plannedSessionId?: string;
  courseId?: string;
  subjects?: string[];
  pauseCount?: number;
  volmeter?: number;
}
export interface StatCourse { id: string; name: string; color: string }
export interface StatTask {
  id: string;
  title?: string;
  course: string;
  courseColor?: string;
  status: string;
  dueDate?: string;
  completedAt?: string;
  estimatedMinutes?: number;
  studyTime?: number;
}

export const seconds = (value: number | undefined): number => Number.isFinite(value) ? Math.max(0, value!) : 0;
const isStudy = (s: AnalyticsSession) => (s.type === 'pomodoro' || s.type === 'chrono') && seconds(s.duration) > 0 && Number.isFinite(Date.parse(s.startedAt));
export function productiveSessions<T extends AnalyticsSession>(sessions: T[]): T[] {
  return sessions.filter(s => isStudy(s) && !s.isDistraction);
}

/* ── Days as whole numbers ───────────────────────────────────────────────
   A calendar day is the count of days since 1970, so ranges are additions
   and no time zone or clock change can move them. */
const DAY = 864e5;
export const dayNumber = (key: string): number => Math.round(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) / DAY);
export const dayKeyOf = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10);
export const localDayNumber = (date: Date): number => Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY);
/** 0 Monday to 6 Sunday. */
export const weekdayOf = (day: number): number => (((day + 3) % 7) + 7) % 7;

export type PeriodUnit = 'week' | 'month' | 'quarter' | 'year';
/** Both ends included. */
export interface Range { from: number; to: number }
export interface Period extends Range { unit: PeriodUnit }

export function periodOf(unit: PeriodUnit, day: number): Period {
  if (unit === 'week') {
    const from = day - weekdayOf(day);
    return { unit, from, to: from + 6 };
  }
  const date = new Date(day * DAY), year = date.getUTCFullYear();
  const length = unit === 'month' ? 1 : unit === 'quarter' ? 3 : 12;
  const month = Math.floor(date.getUTCMonth() / length) * length;
  return { unit, from: Date.UTC(year, month, 1) / DAY, to: Date.UTC(year, month + length, 1) / DAY - 1 };
}
export const previousPeriod = (period: Period): Period => periodOf(period.unit, period.from - 1);
export const nextPeriod = (period: Period): Period => periodOf(period.unit, period.to + 1);

/* ── Sessions ────────────────────────────────────────────────────────── */

export type StudyMode = 'pomodoro' | 'chrono';
export interface StudyRow {
  session: StatSession;
  start: number;
  /** Local day on which it started. */
  day: number;
  hour: number;
  seconds: number;
  paused: number;
  mode: StudyMode;
  distraction: boolean;
  /** Courses it belongs to, in equal parts. Empty: no course. */
  courses: string[];
  /** Self-rating from 0 to 1, or null while it is not evaluated. */
  rating: number | null;
  /** Its time split by local day and hour, so a session that crosses midnight counts on both days. */
  parts: { day: number; hour: number; seconds: number }[];
}

export const ratingScale = (session: StatSession): number => (session.plannedSessionId ? 10 : 20);
/** Share of the session that was not a pause, 0 to 1. */
export const focusShare = (active: number, paused: number): number | null => (active > 0 ? active / (active + paused) : null);

function splitByHour(start: number, span: number, total: number): StudyRow['parts'] {
  const parts: StudyRow['parts'] = [], end = start + span;
  for (let at = start; at < end;) {
    const date = new Date(at);
    const next = at + 36e5 - (date.getMinutes() * 6e4 + date.getSeconds() * 1e3 + date.getMilliseconds());
    const stop = Math.min(next, end);
    parts.push({ day: localDayNumber(date), hour: date.getHours(), seconds: total * (stop - at) / span });
    at = stop;
  }
  return parts;
}

/** Study sessions ready to add up, oldest first. Distractions stay, marked, because the list shows them. */
export function readSessions(sessions: StatSession[], courses: StatCourse[], tasks: StatTask[]): StudyRow[] {
  const ids = new Set(courses.map(course => course.id));
  const byName = new Map(courses.map(course => [course.name, course.id]));
  const taskCourse = new Map(tasks.map(task => [task.id, byName.get(task.course)]));
  const rows: StudyRow[] = [];
  for (const session of sessions) {
    if (!session || !isStudy(session)) continue;
    const start = Date.parse(session.startedAt), date = new Date(start);
    const total = seconds(session.duration), paused = seconds(session.pauseDuration);
    const ended = Date.parse(session.endedAt ?? '');
    const span = Math.max(total * 1000, Math.min(DAY, ended > start ? ended - start : (total + paused) * 1000));
    // Same order as courseStudySeconds: its own course, the course of its task, then its subjects.
    const linked = session.taskId ? taskCourse.get(session.taskId) : undefined;
    const own = session.courseId ? (ids.has(session.courseId) ? [session.courseId] : [])
      : linked ? [linked] : [...new Set((session.subjects ?? []).filter(id => ids.has(id)))];
    rows.push({
      session, start, day: localDayNumber(date), hour: date.getHours(), seconds: total, paused, courses: own,
      mode: session.type === 'chrono' ? 'chrono' : 'pomodoro',
      distraction: Boolean(session.isDistraction),
      rating: Number.isFinite(session.volmeter) ? Math.max(0, Math.min(1, session.volmeter! / ratingScale(session))) : null,
      parts: splitByHour(start, span, total),
    });
  }
  return rows.sort((a, b) => a.start - b.start);
}

export interface StudyFilter { course: string; mode: 'all' | StudyMode }
export const isFiltered = (filter: StudyFilter): boolean => filter.course !== '' || filter.mode !== 'all';
export const filterRows = (rows: StudyRow[], filter: StudyFilter): StudyRow[] => (isFiltered(filter)
  ? rows.filter(row => (filter.mode === 'all' || row.mode === filter.mode) && (!filter.course || row.courses.includes(filter.course)))
  : rows);

/** Seconds per day. `courses` uses '' for what has no course. */
export interface StudyDay { seconds: number; courses: Map<string, number> }
export type StudyDays = Map<number, StudyDay>;

/**
 * Adds up each day. `tracked` is what the timer counted, by yyyy-MM-dd: the part that no saved
 * session explains (the session in progress, a deleted one) goes to "no course". Leave it out when
 * a filter is on, because that part has no course or mode to filter by.
 */
export function studyDays(rows: StudyRow[], filter: StudyFilter, tracked?: Record<string, number>): StudyDays {
  const days: StudyDays = new Map();
  const add = (day: number, course: string, amount: number) => {
    let entry = days.get(day);
    if (!entry) days.set(day, entry = { seconds: 0, courses: new Map() });
    entry.seconds += amount;
    entry.courses.set(course, (entry.courses.get(course) ?? 0) + amount);
  };
  for (const row of rows) {
    if (row.distraction) continue;
    const share = row.courses.length || 1;
    for (const part of row.parts) {
      if (filter.course) add(part.day, filter.course, part.seconds / share);
      else if (!row.courses.length) add(part.day, '', part.seconds);
      else for (const course of row.courses) add(part.day, course, part.seconds / share);
    }
  }
  if (tracked) for (const key of Object.keys(tracked)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    const day = dayNumber(key), rest = seconds(tracked[key]) - (days.get(day)?.seconds ?? 0);
    if (rest >= 1) add(day, '', rest);
  }
  return days;
}

export const secondsIn = (days: StudyDays, range: Range): number => {
  let sum = 0;
  for (let day = range.from; day <= range.to; day++) sum += days.get(day)?.seconds ?? 0;
  return sum;
};

/* ── The report of one period ────────────────────────────────────────── */

/** Goal of a day in minutes, 0 without a goal. */
export type GoalOfDay = (day: number) => number;

export interface RangeSummary {
  seconds: number;
  /** Days with at least one minute of study. */
  activeDays: number;
  /** Days that have a goal, and those that reached it. */
  goalDays: number;
  metDays: number;
  sessions: number;
  /** Mean length of a session in seconds. */
  meanSession: number;
  focus: number | null;
  /** Share of sessions without a single pause. */
  unbroken: number | null;
  rating: number | null;
  distractions: number;
  distractedSeconds: number;
}

const inRange = (rows: StudyRow[], range: Range) => rows.filter(row => row.day >= range.from && row.day <= range.to);

function summarize(days: StudyDays, rows: StudyRow[], range: Range, goalOf: GoalOfDay): RangeSummary {
  let total = 0, activeDays = 0, goalDays = 0, metDays = 0;
  for (let day = range.from; day <= range.to; day++) {
    const studied = days.get(day)?.seconds ?? 0, goal = goalOf(day) * 60;
    total += studied;
    if (studied >= 60) activeDays++;
    if (goal > 0) { goalDays++; if (studied >= goal) metDays++; }
  }
  let active = 0, paused = 0, unbroken = 0, rated = 0, ratings = 0, sessions = 0, distractions = 0, distractedSeconds = 0;
  for (const row of rows) {
    if (row.distraction) { distractions++; distractedSeconds += row.seconds; continue; }
    sessions++;
    active += row.seconds;
    paused += row.paused;
    if (!row.paused && !row.session.pauseCount) unbroken++;
    if (row.rating !== null) { rated++; ratings += row.rating; }
  }
  return {
    seconds: total, activeDays, goalDays, metDays, sessions, distractions, distractedSeconds,
    meanSession: sessions ? active / sessions : 0,
    focus: focusShare(active, paused),
    unbroken: sessions ? unbroken / sessions : null,
    rating: rated ? ratings / rated : null,
  };
}

export interface StudyBucket extends Range {
  seconds: number;
  /** Goal in seconds: of the day, or the sum of the week. */
  goal: number;
  courses: Map<string, number>;
  sessions: number;
  focus: number | null;
  future: boolean;
}

/** One bucket per day, or per week when the period is a year. */
function bucketsOf(period: Period, days: StudyDays, rows: StudyRow[], goalOf: GoalOfDay, today: number): StudyBucket[] {
  const buckets: StudyBucket[] = [];
  const stats = new Map<StudyBucket, { active: number; paused: number }>();
  const byDay = new Map<number, StudyBucket>();
  for (let from = period.from; from <= period.to;) {
    const to = period.unit === 'year' ? Math.min(period.to, from + 6 - weekdayOf(from)) : from;
    const bucket: StudyBucket = { from, to, seconds: 0, goal: 0, courses: new Map(), sessions: 0, focus: null, future: from > today };
    for (let day = from; day <= to; day++) {
      byDay.set(day, bucket);
      bucket.goal += goalOf(day) * 60;
      const entry = days.get(day);
      if (!entry) continue;
      bucket.seconds += entry.seconds;
      for (const [course, amount] of entry.courses) bucket.courses.set(course, (bucket.courses.get(course) ?? 0) + amount);
    }
    buckets.push(bucket);
    from = to + 1;
  }
  for (const row of rows) {
    const bucket = byDay.get(row.day);
    if (!bucket || row.distraction) continue;
    const stat = stats.get(bucket) ?? { active: 0, paused: 0 };
    stat.active += row.seconds;
    stat.paused += row.paused;
    stats.set(bucket, stat);
    bucket.sessions++;
  }
  for (const [bucket, stat] of stats) bucket.focus = focusShare(stat.active, stat.paused);
  return buckets;
}

export interface CourseShare { id: string; seconds: number; previous: number }
export function courseShares(days: StudyDays, range: Range, before: Range | null): CourseShare[] {
  const shares = new Map<string, CourseShare>();
  const add = (part: Range, key: 'seconds' | 'previous') => {
    for (let day = part.from; day <= part.to; day++) {
      for (const [id, amount] of days.get(day)?.courses ?? []) {
        let share = shares.get(id);
        if (!share) shares.set(id, share = { id, seconds: 0, previous: 0 });
        share[key] += amount;
      }
    }
  };
  add(range, 'seconds');
  if (before) add(before, 'previous');
  // "No course" closes the list whatever its size.
  return [...shares.values()].filter(share => share.seconds >= 60 || share.previous >= 60)
    .sort((a, b) => Number(a.id === '') - Number(b.id === '') || b.seconds - a.seconds || b.previous - a.previous);
}

export interface StudyHours {
  /** Seconds by weekday (0 Monday) and hour. */
  cells: number[][];
  /** Seconds by hour, and the focus of the sessions that started in it. */
  hours: { seconds: number; focus: number | null }[];
  max: number;
  /** The weekday and the three hours in a row with most study, null without sessions. */
  best: { weekday: number; from: number } | null;
}
export function studyHours(rows: StudyRow[], range: Range): StudyHours {
  const cells = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const active = new Array<number>(24).fill(0), paused = new Array<number>(24).fill(0);
  for (const row of rows) {
    if (row.distraction || row.day > range.to || row.day < range.from - 1) continue;
    for (const part of row.parts) if (part.day >= range.from && part.day <= range.to) cells[weekdayOf(part.day)][part.hour] += part.seconds;
    if (row.day >= range.from) { active[row.hour] += row.seconds; paused[row.hour] += row.paused; }
  }
  const byHour = active.map((_, hour) => cells.reduce((sum, line) => sum + line[hour], 0));
  const byDay = cells.map(line => line.reduce((sum, value) => sum + value, 0));
  const window = (hour: number) => byHour[hour] + (byHour[hour + 1] ?? 0) + (byHour[hour + 2] ?? 0);
  let from = 0;
  for (let hour = 1; hour <= 21; hour++) if (window(hour) > window(from) + 1) from = hour;
  const top = Math.max(...byDay);
  return {
    cells,
    hours: byHour.map((value, hour) => ({ seconds: value, focus: focusShare(active[hour], paused[hour]) })),
    max: Math.max(...cells.flat()),
    best: top > 0 ? { weekday: byDay.indexOf(top), from } : null,
  };
}

export const LENGTHS = [{ min: 0, max: 25 }, { min: 25, max: 45 }, { min: 45, max: 75 }, { min: 75, max: Infinity }] as const;
export interface LengthGroup { min: number; max: number; rows: StudyRow[]; focus: number | null }
/** Sessions grouped by length, to see which length holds focus best. */
export function byLength(rows: StudyRow[]): { groups: LengthGroup[]; best: number } {
  const groups = LENGTHS.map(({ min, max }) => {
    const group = rows.filter(row => !row.distraction && row.seconds >= min * 60 && row.seconds < max * 60);
    return { min, max, rows: group, focus: focusShare(group.reduce((sum, row) => sum + row.seconds, 0), group.reduce((sum, row) => sum + row.paused, 0)) };
  });
  // Two lengths with three sessions each and two points between them: less than that is chance.
  const solid = groups.filter(group => group.rows.length >= 3).sort((a, b) => b.focus! - a.focus!);
  const clear = solid.length >= 2 && solid[0].focus! - solid[solid.length - 1].focus! >= 0.02;
  return { groups, best: clear ? groups.indexOf(solid[0]) : -1 };
}

export interface StudyReport {
  period: Period;
  /** The part of the period that has already happened. */
  elapsed: Range;
  /** The same number of days of the period before, so that a week in progress is not compared with a whole one. */
  before: Range;
  inProgress: boolean;
  now: RangeSummary;
  previous: RangeSummary;
  buckets: StudyBucket[];
  courses: CourseShare[];
  hours: StudyHours;
  /** Sessions that started in the period, newest first. */
  rows: StudyRow[];
}

export function studyReport(period: Period, days: StudyDays, rows: StudyRow[], goalOf: GoalOfDay, today: number): StudyReport {
  const inProgress = period.from <= today && period.to > today;
  const elapsed = { from: period.from, to: Math.max(period.from, Math.min(period.to, today)) };
  const whole = previousPeriod(period);
  const before = { from: whole.from, to: inProgress ? Math.min(whole.to, whole.from + elapsed.to - elapsed.from) : whole.to };
  const current = inRange(rows, elapsed);
  return {
    period, elapsed, before, inProgress,
    now: summarize(days, current, elapsed, goalOf),
    previous: summarize(days, inRange(rows, before), before, goalOf),
    buckets: bucketsOf(period, days, current, goalOf, today),
    courses: courseShares(days, elapsed, before),
    hours: studyHours(rows, elapsed),
    rows: current.reverse(),
  };
}

/* ── Year map ────────────────────────────────────────────────────────── */

/** Level by share of the goal, as in Inicio: any study, a quarter, three quarters, met. */
export function studyLevel(studied: number, goal: number): 0 | 1 | 2 | 3 | 4 {
  if (!(studied > 0)) return 0;
  if (goal <= 0) return 2;
  const share = studied / goal;
  return share >= 1 ? 4 : share >= 0.75 ? 3 : share >= 0.25 ? 2 : 1;
}

/* ── Tasks ───────────────────────────────────────────────────────────── */

export interface TaskGroup { course: string; color: string; done: number; doing: number; waiting: number; estimated: number; spent: number }
export interface TaskReport {
  /** Completed inside the range. */
  completed: number;
  completedBefore: number;
  /** Of those completed that had a due date: how many, and how many in time. */
  dated: number;
  onTime: number;
  done: number;
  doing: number;
  waiting: number;
  overdue: number;
  groups: TaskGroup[];
}
export function taskReport(tasks: StatTask[], range: Range, before: Range, today: number): TaskReport {
  const report: TaskReport = { completed: 0, completedBefore: 0, dated: 0, onTime: 0, done: 0, doing: 0, waiting: 0, overdue: 0, groups: [] };
  const groups = new Map<string, TaskGroup>();
  for (const task of tasks) {
    const name = task.course?.trim() || 'Sin curso';
    let group = groups.get(name);
    if (!group) groups.set(name, group = { course: name, color: task.courseColor ?? '', done: 0, doing: 0, waiting: 0, estimated: 0, spent: 0 });
    group.estimated += seconds(task.estimatedMinutes) * 60;
    group.spent += seconds(task.studyTime);
    const due = /^\d{4}-\d{2}-\d{2}/.test(task.dueDate ?? '') ? dayNumber(task.dueDate!) : null;
    if (task.status === 'completado') {
      group.done++;
      report.done++;
      const at = Date.parse(task.completedAt ?? '');
      if (!Number.isFinite(at)) continue;
      const day = localDayNumber(new Date(at));
      if (day >= before.from && day <= before.to) report.completedBefore++;
      if (day < range.from || day > range.to) continue;
      report.completed++;
      if (due !== null) { report.dated++; if (day <= due) report.onTime++; }
      continue;
    }
    const state = task.status === 'progreso' ? 'doing' : 'waiting';
    group[state]++;
    report[state]++;
    if (due !== null && due < today) report.overdue++;
  }
  report.groups = [...groups.values()].sort((a, b) => (b.doing + b.waiting) - (a.doing + a.waiting) || b.done - a.done);
  return report;
}
