import { capitalize, durationText } from './data/format.ts';

export interface HeadlineInput {
  /** Minutes since midnight. */
  minute: number;
  /** Today's blocks, by start time. */
  slots: readonly { title: string; startMin: number; endMin: number; start: string; kind?: 'class' | 'event' | 'session' }[];
  /** Titles of open tasks due today. */
  dueToday: readonly string[];
  overdue: number;
  name?: string;
  clock?: (hhmm: string) => string;
}

const MAX_TITLE = 46;
function short(title: string): string {
  const text = title.trim();
  if (text.length <= MAX_TITLE) return text;
  const cut = text.slice(0, MAX_TITLE);
  return `${cut.slice(0, Math.max(24, cut.lastIndexOf(' '))).replace(/[\s,:;.]+$/, '')}…`;
}

/** The one thing that matters now, in one sentence. */
export function homeHeadline({ minute, slots, dueToday, overdue, name, clock = value => value }: HeadlineInput): string {
  const current = slots.find(slot => minute >= slot.startMin && minute < slot.endMin);
  if (current) return `${short(current.title)} termina en ${durationText(current.endMin - minute)}`;
  const next = slots.find(slot => slot.startMin > minute);
  if (next && next.startMin - minute <= 60) return `${short(next.title)} empieza en ${durationText(next.startMin - minute)}`;
  if (dueToday.length === 1) return `Hoy vence ${short(dueToday[0])}`;
  if (dueToday.length > 1) return `Hoy vencen ${dueToday.length} tareas`;
  if (next) return `${short(next.title)} a las ${clock(next.start)}`;
  if (overdue > 0) return overdue === 1 ? 'Tienes 1 tarea atrasada' : `Tienes ${overdue} tareas atrasadas`;
  if (slots.some(slot => slot.kind === 'class')) return 'Ya terminaste tus clases de hoy';
  const greeting = minute < 5 * 60 || minute >= 19 * 60 ? 'Buenas noches' : minute < 12 * 60 ? 'Buenos días' : 'Buenas tardes';
  return name ? `${greeting}, ${name}` : greeting;
}

export interface FactsInput {
  studiedMinutes: number;
  goalMinutes: number;
  dueToday: number;
  overdue: number;
  habitsDone: number;
  habits: number;
}

/** What else is going on today, as one plain sentence. */
export function homeFacts({ studiedMinutes, goalMinutes, dueToday, overdue, habitsDone, habits }: FactsInput): string {
  const facts: string[] = [];
  if (goalMinutes > 0 && studiedMinutes >= goalMinutes) facts.push('ya cumpliste tu meta de estudio');
  else if (studiedMinutes > 0) facts.push(goalMinutes > 0 ? `llevas ${durationText(studiedMinutes)} de ${durationText(goalMinutes)} de estudio` : `llevas ${durationText(studiedMinutes)} de estudio`);
  else if (goalMinutes > 0) facts.push(`tu meta de hoy es ${durationText(goalMinutes)}`);
  if (dueToday > 0) facts.push(dueToday === 1 ? 'vence 1 tarea' : `vencen ${dueToday} tareas`);
  else if (overdue > 0) facts.push(overdue === 1 ? 'hay 1 tarea atrasada' : `hay ${overdue} tareas atrasadas`);
  if (habits > 0) facts.push(habitsDone >= habits ? 'marcaste todos tus hábitos' : `van ${habitsDone} de ${habits} hábitos`);
  const last = facts.pop();
  return last ? `${capitalize(facts.length ? `${facts.join(', ')} y ${last}` : last)}.` : '';
}
