import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { capitalize, durationText } from '../home/data/format.ts';
import { previousPeriod, type Period, type PeriodUnit, type Range, type StudyReport } from '../../lib/studyAnalytics.ts';

/** A day number as a local date, for date-fns. */
export function dateOf(day: number): Date {
  const date = new Date(day * 864e5);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}
const say = (day: number, pattern: string) => format(dateOf(day), pattern, { locale: es }).replace(/\./g, '');
export const yearOf = (day: number) => dateOf(day).getFullYear();

export const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

export const dayTitle = (day: number) => capitalize(say(day, "EEEE d 'de' MMMM"));
export const shortDay = (day: number) => say(day, 'd MMM');
export const monthName = (day: number) => say(day, 'LLL');
export const longDay = (day: number, today: number) => say(day, yearOf(day) === yearOf(today) ? "d 'de' MMMM" : "d 'de' MMMM 'de' yyyy");

/** 21 – 27 dic, 28 dic – 3 ene */
export function rangeText({ from, to }: Range): string {
  if (from === to) return shortDay(from);
  return say(from, 'MMyyyy') === say(to, 'MMyyyy') ? `${say(from, 'd')} – ${shortDay(to)}` : `${shortDay(from)} – ${shortDay(to)}`;
}

/** Name of a period between the two arrows of the control. */
export function periodLabel(period: Period, today: number): string {
  const year = yearOf(period.to) === yearOf(today) ? '' : ` ${yearOf(period.to)}`;
  if (period.unit === 'week') return rangeText(period) + year;
  if (period.unit === 'month') return capitalize(say(period.from, 'LLLL yyyy'));
  if (period.unit === 'quarter') return `${capitalize(monthName(period.from))} – ${monthName(period.to)} ${yearOf(period.to)}`;
  return String(yearOf(period.from));
}

/** "Esta semana", "En noviembre", "De julio a septiembre" */
export function periodPhrase(period: Period, today: number): string {
  if (period.from <= today && today <= period.to) return { week: 'Esta semana', month: 'Este mes', quarter: 'Este trimestre', year: 'Este año' }[period.unit];
  const year = yearOf(period.to) === yearOf(today) ? '' : ` de ${yearOf(period.to)}`;
  if (period.unit === 'week') return `Del ${say(period.from, 'MM') === say(period.to, 'MM') ? say(period.from, 'd') : say(period.from, "d 'de' MMMM")} al ${say(period.to, "d 'de' MMMM")}${year}`;
  if (period.unit === 'month') return `En ${say(period.from, 'LLLL')}${year}`;
  if (period.unit === 'quarter') return `De ${say(period.from, 'LLLL')} a ${say(period.to, 'LLLL')}${year}`;
  return `En ${yearOf(period.from)}`;
}

/** The period before, as it is named in a comparison: "la semana pasada", "noviembre", "2025". */
export function beforePhrase(period: Period, today: number): string {
  const current = period.from <= today && today <= period.to;
  if (period.unit === 'week') return current ? 'la semana pasada' : 'la semana anterior';
  if (period.unit === 'quarter') return current ? 'el trimestre pasado' : 'el trimestre anterior';
  const before = previousPeriod(period);
  return period.unit === 'month' ? say(before.from, 'LLLL') : String(yearOf(before.from));
}
const inPhrase = (unit: PeriodUnit, before: string) => (unit === 'month' || unit === 'year' ? `en ${before}` : before);

/** The opening sentence in three pieces: before the figure, the course after it and what changed. */
export function headline(report: StudyReport, today: number, course = ''): { lead: string; course: string; change: string } {
  const { period, now, previous, inProgress } = report;
  const current = period.from <= today && today <= period.to;
  const before = beforePhrase(period, today);
  const sofar = inProgress ? ' a estas alturas' : '';
  const difference = Math.round(now.seconds / 60) - Math.round(previous.seconds / 60);
  let change: string;
  if (previous.seconds < 60) {
    change = now.seconds < 60 ? '' : `sin estudio ${inPhrase(period.unit, before)} para comparar`;
  } else if (Math.abs(difference) < 5) change = `casi lo mismo que ${inPhrase(period.unit, before)}${sofar}`;
  else change = `${hoursText(Math.abs(difference))} ${difference > 0 ? 'más' : 'menos'} que ${inPhrase(period.unit, before)}${sofar}`;
  return { lead: `${periodPhrase(period, today)} ${current ? 'llevas' : 'estudiaste'}`, course: course ? `de ${course}` : '', change };
}

/** Durations of many hours do not need minutes. */
export const hoursText = (minutes: number): string => (minutes >= 6000 ? `${Math.round(minutes / 60).toLocaleString('es')} h` : durationText(minutes));
export const timeText = (seconds: number): string => (seconds > 0 && seconds < 60 ? `${Math.round(seconds)} s` : hoursText(Math.round(seconds / 60)));
export const percent = (share: number): string => `${Math.round(share * 100)} %`;
/** "3 sesiones", "1 sesión" */
export const count = (value: number, one: string, many: string): string => `${value.toLocaleString('es')} ${value === 1 ? one : many}`;
/** The value of the period before, for the line under each figure. */
export const beforeNote = (unit: PeriodUnit, before: string, value: string): string => `${value} ${inPhrase(unit, before)}`;

/** Round steps for an axis of seconds: three to five lines up to `max`. */
export function timeTicks(max: number): number[] {
  const minutes = Math.max(10, max / 60);
  const steps = [5, 10, 15, 30, 60, 120, 180, 240, 300, 600, 900, 1200, 1800, 3000, 6000];
  const step = steps.find(value => minutes / value <= 4) ?? Math.ceil(minutes / 4 / 600) * 600;
  return Array.from({ length: Math.ceil(minutes / step) + 1 }, (_, index) => index * step * 60);
}
