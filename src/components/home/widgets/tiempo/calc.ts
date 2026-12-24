import { addDays, format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { courseStudySeconds } from '../../../../lib/courseStudy';
import { dayKey, durationText, weekDays } from '../../data/format';

/* Timer */

export const DURATIONS = [15, 25, 45, 60];

/** The usual durations. A custom one takes the place of the closest, so it can be seen and picked again. */
export function durationChoices(seconds: number): number[] {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1 || seconds % 60 || DURATIONS.includes(minutes)) return DURATIONS;
  const closest = DURATIONS.reduce((best, value) => (Math.abs(value - minutes) < Math.abs(best - minutes) ? value : best));
  return DURATIONS.map(value => (value === closest ? minutes : value)).sort((a, b) => a - b);
}

/** 3725 → "1:02:05", 65 → "01:05" */
export function timerText(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  return `${hours ? `${hours}:` : ''}${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
}

/**
 * Part of the ring to paint, 0 to 1. While it runs it aims one second ahead: the one second
 * transition then lands on each value just as the digits show it.
 */
export function ringValue(elapsed: number, running: boolean, countdown: boolean, limit: number, round: number): number {
  const at = elapsed + (running ? 1 : 0);
  if (countdown) return limit > 0 ? Math.max(0, 1 - at / limit) : 0;
  return at === 0 ? 0 : (at % round || round) / round;
}

/* Streak */

export type GoalOf = (day: string) => number;
export type SecondsOf = (day: string) => number;

export const goalMet = (seconds: number, goalMinutes: number) => goalMinutes > 0 && seconds >= goalMinutes * 60;

export function bestStreak(totals: Record<string, number>, goalOf: GoalOf): number {
  let best = 0, run = 0, previous = '';
  for (const day of Object.keys(totals).filter(key => /^\d{4}-\d{2}-\d{2}$/.test(key)).sort()) {
    if (!goalMet(totals[day], goalOf(day))) continue;
    run = previous && dayKey(addDays(parseISO(previous), 1)) === day ? run + 1 : 1;
    previous = day;
    best = Math.max(best, run);
  }
  return best;
}

export interface ChainDay { day: string; met: boolean; today: boolean; future: boolean; title: string }

/** Whole weeks, Monday to Sunday, ending with the current one. */
export function chainWeeks(today: string, weeks: number, goalOf: GoalOf, secondsOf: SecondsOf): ChainDay[][] {
  const monday = parseISO(weekDays(today)[0]);
  return Array.from({ length: weeks }, (_, week) => Array.from({ length: 7 }, (_, index) => {
    const day = dayKey(addDays(monday, (week - weeks + 1) * 7 + index));
    const future = day > today;
    return { day, future, today: day === today, met: !future && goalMet(secondsOf(day), goalOf(day)), title: dayTitle(day, secondsOf(day), goalOf(day), future) };
  }));
}

export function dayTitle(day: string, seconds: number, goalMinutes: number, future = false): string {
  const date = format(parseISO(day), "EEEE d 'de' MMMM", { locale: es });
  if (future) return date;
  const studied = durationText(Math.floor(seconds / 60));
  return goalMinutes > 0 ? `${date}: ${studied} de ${durationText(goalMinutes)}` : `${date}: ${studied}`;
}

/* Activity map */

export interface HeatLayout {
  weeks: number;
  /** Stacked strips of weeks. A tall card reads better with the range folded in two or three. */
  bands: number;
  columns: number;
  cellWidth: number;
  cellHeight: number;
  gap: number;
  /** Where the totals go: beside the map, above it, in one line under it, or nowhere. */
  info: 'side' | 'top' | 'foot' | 'none';
}

export const HEAT_AXIS = 18;
export const HEAT_MONTHS = 17;
const FOOT = 28;
const SIDE = 124;
const YEAR = 53;

/** Picks weeks, strips and cell size so that the map and its totals fill width × height. */
export function heatLayout(width: number, height: number, range: number): HeatLayout {
  const plotWidth = width - HEAT_AXIS;
  const foot = height >= 170 ? FOOT : 0;
  const fold = (bands: number, weeks: number, room: number) => {
    const columns = Math.ceil(weeks / bands);
    return { bands, columns, x: plotWidth / columns, y: (room - bands * HEAT_MONTHS - (bands - 1) * 8) / (7 * bands) };
  };
  let best = fold(1, range, height - foot);
  for (const bands of [2, 3]) {
    const other = fold(bands, range, height - foot);
    if (other.y >= 9 && Math.abs(Math.log(other.x / other.y)) + 0.15 < Math.abs(Math.log(best.x / best.y))) best = other;
  }
  let { bands, columns, x, y } = best;
  let weeks = range;
  let info: HeatLayout['info'] = foot ? 'foot' : 'none';
  const widest = y * 1.7;
  if (bands === 1 && x > widest) {
    // Too wide: totals on the side, and more weeks if even so there is room to spare.
    const spare = plotWidth - widest * weeks;
    if (spare >= SIDE) {
      info = 'side';
      if (foot) y = fold(1, weeks, height).y;
      weeks = Math.max(range, Math.min(YEAR, Math.floor((plotWidth - 250) / (y * 1.7))));
      columns = weeks;
      x = Math.min(y * 1.7, (plotWidth - SIDE) / columns);
    }
  } else if (y > x * 1.25) {
    // Too tall: cells stay almost square and the totals take the space above.
    const full = fold(bands, weeks, height);
    const square = Math.min(full.y, x * 1.15);
    if ((full.y - square) * 7 * bands >= 52) { info = 'top'; y = square; } else y = Math.min(y, x * 1.6);
  }
  const step = Math.min(x, y);
  const gap = step >= 30 ? 4 : step >= 14 ? 3 : 2;
  return { weeks, bands, columns, cellWidth: Math.max(3, x - gap), cellHeight: Math.max(3, Math.floor(y - gap)), gap, info };
}

export interface HeatCell { day: string; level: 0 | 1 | 2 | 3 | 4; future: boolean; today: boolean; title: string; date: number }
export interface HeatBand { rows: HeatCell[][]; months: { name: string; column: number }[] }

/** Level by share of that day's goal: any study, a quarter, three quarters, met. */
export function heatLevel(seconds: number, goalMinutes: number): HeatCell['level'] {
  if (!(seconds > 0)) return 0;
  if (goalMinutes <= 0) return 2;
  const share = seconds / (goalMinutes * 60);
  return share >= 1 ? 4 : share >= 0.75 ? 3 : share >= 0.25 ? 2 : 1;
}

export function heatBands(today: string, weeks: number, bands: number, goalOf: GoalOf, secondsOf: SecondsOf): HeatBand[] {
  const first = addDays(parseISO(weekDays(today)[0]), -(weeks - 1) * 7);
  const columns = Math.ceil(weeks / bands);
  return Array.from({ length: bands }, (_, band) => {
    const count = Math.min(columns, weeks - band * columns);
    const start = addDays(first, band * columns * 7);
    const months: HeatBand['months'] = [];
    for (let column = 0; column < count; column++) {
      const date = addDays(start, column * 7);
      const name = format(date, 'LLL', { locale: es }).replace('.', '');
      const last = months[months.length - 1];
      if (last?.name === name) continue;
      // A name needs about three columns; the month that is almost over gives way.
      if (last && column - last.column < 3) months.pop();
      months.push({ name, column });
    }
    const rows = Array.from({ length: 7 }, (_, weekday) => Array.from({ length: count }, (_, column) => {
      const date = addDays(start, column * 7 + weekday);
      const day = dayKey(date);
      const future = day > today;
      const seconds = future ? 0 : secondsOf(day), goal = goalOf(day);
      return { day, future, today: day === today, date: date.getDate(), level: heatLevel(seconds, goal), title: dayTitle(day, seconds, goal, future) };
    }));
    return { rows, months };
  });
}

/* Study per course */

interface CourseLike { id: string; name: string; color: string }
interface TaskLike { id: string; course: string }
type Session = Parameters<typeof courseStudySeconds>[2][number];
export interface CourseTime { id: string; name: string; color: string; seconds: number }

/**
 * Time of this week per course, most first. `tracked` is what the timer counted: what no saved
 * session explains goes to "Sin curso", so the total matches the rest of Inicio.
 */
export function courseWeek(today: string, courses: CourseLike[], tasks: TaskLike[], sessions: Session[], tracked: number): { rows: CourseTime[]; total: number } {
  const [monday, sunday] = [weekDays(today)[0], weekDays(today)[6]];
  const recent = sessions.filter(session => {
    const start = new Date(session.startedAt);
    if (!Number.isFinite(start.getTime())) return false;
    const day = dayKey(start);
    return day >= monday && day <= sunday;
  });
  // Without task or course counters the shared rule only adds up the sessions it gets.
  const totals = courseStudySeconds(courses.map(({ id, name }) => ({ id, name })), tasks.map(({ id, course }) => ({ id, course })), recent);
  const rows = courses.map(({ id, name, color }) => ({ id, name, color, seconds: totals[id] || 0 })).filter(row => row.seconds >= 60).sort((a, b) => b.seconds - a.seconds);
  const assigned = rows.reduce((sum, row) => sum + row.seconds, 0);
  const total = Math.max(assigned, tracked);
  if (total - assigned >= 60) rows.push({ id: '', name: 'Sin curso', color: '', seconds: total - assigned });
  return { rows, total };
}
