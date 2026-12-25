import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';

export function parseMinutes(hhmm?: string): number {
  if (!hhmm) return -1;
  const [h, m] = hhmm.split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : -1;
}

/** 95 → "1 h 35 min" */
export function durationText(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const rest = total % 60;
  return rest ? `${Math.floor(total / 60)} h ${rest} min` : `${Math.floor(total / 60)} h`;
}

export type DueTone = 'overdue' | 'today' | 'soon' | 'later';

/** Short, human due date: "Venció ayer", "Hoy", "Mañana", "Vie", "14 ene". */
export function dueText(date: string | undefined, today = format(new Date(), 'yyyy-MM-dd')): { text: string; tone: DueTone } | null {
  const day = date?.slice(0, 10);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const parsed = parseISO(day);
  if (!Number.isFinite(parsed.getTime())) return null;
  const days = differenceInCalendarDays(parsed, parseISO(today));
  if (days < 0) return { text: days === -1 ? 'Venció ayer' : `Venció hace ${-days} días`, tone: 'overdue' };
  if (days === 0) return { text: 'Hoy', tone: 'today' };
  if (days === 1) return { text: 'Mañana', tone: 'soon' };
  if (days < 7) return { text: capitalize(format(parsed, 'EEEE', { locale: es })), tone: 'soon' };
  return { text: format(parsed, 'd MMM', { locale: es }).replace('.', ''), tone: 'later' };
}

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const dayKey = (date: Date) => format(date, 'yyyy-MM-dd');
/** Monday to Sunday of the week that holds `today`. */
export function weekDays(today: string): string[] {
  const date = parseISO(today);
  const monday = addDays(date, -((date.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => dayKey(addDays(monday, index)));
}
