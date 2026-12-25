import { addDays, parseISO } from 'date-fns';
import type { AgendaEvent } from '../../data/agenda';
import { dayKey } from '../../data/format';

function repeatsOn(event: AgendaEvent, date: Date): boolean {
  if (event.repeat === 'daily') return true;
  if (event.repeat === 'weekly') return date.getDay() === parseISO(event.date).getDay();
  return event.repeat === 'custom_days' && Boolean(event.repeatDays?.includes((date.getDay() + 6) % 7));
}

/** Every occurrence between two days (yyyy-MM-dd, both included), by date and start time. */
export function occurrences(events: readonly AgendaEvent[], from: string, to: string): AgendaEvent[] {
  const result: AgendaEvent[] = [];
  const days: Date[] = [];
  for (let day = parseISO(from); dayKey(day) <= to; day = addDays(day, 1)) days.push(day);

  for (const event of events) {
    if (!event.date) continue;
    const overrides = event.occurrenceOverrides ?? {};
    const add = (original: string) => {
      const override = overrides[original];
      const date = override?.date ?? original;
      // The planner writes an exception for the old day when it moves one occurrence, so a moved one still counts.
      if (date === original && event.exceptions?.includes(original)) return;
      if (date >= from && date <= to) result.push({ ...event, ...override, date, id: event.id });
    };
    if (!event.repeat || event.repeat === 'none') { add(event.date); continue; }

    const inSeries = (day: string) => day >= event.date && (!event.repeatUntil || day <= event.repeatUntil);
    for (const day of days) {
      const key = dayKey(day);
      if (key === event.date || (inSeries(key) && repeatsOn(event, day))) add(key);
    }
    // Moved into the range from a day outside it.
    for (const original of Object.keys(overrides)) {
      if ((original < from || original > to) && inSeries(original)) add(original);
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || (a.allDay ? '' : a.startTime ?? '').localeCompare(b.allDay ? '' : b.startTime ?? ''));
}
