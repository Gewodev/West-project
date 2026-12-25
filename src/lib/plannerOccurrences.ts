import type { PlanEvent } from '../components/views/planificacion/EventModal';
import type { PlannedSession } from '../store/AppContext';

type Series = Pick<PlanEvent, 'date' | 'repeatDays' | 'repeatUntil'> & { repeat?: string };

export const isRecurring = (item: { repeat?: string }) => !!item.repeat && item.repeat !== 'none';
/** Monday = 0, like the rest of the planner. */
export const weekdayOf = (iso: string) => (new Date(iso + 'T12:00:00').getDay() + 6) % 7;
export function addIsoDays(iso: string, days: number): string {
  const date = new Date(iso + 'T12:00:00');
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export const daysBetween = (from: string, to: string) =>
  Math.round((new Date(to + 'T12:00:00').getTime() - new Date(from + 'T12:00:00').getTime()) / 864e5);

/** ISO dates compare as text, so this stays cheap when a whole year is drawn. */
export function repeatsOn(series: Series, iso: string): boolean {
  if (series.date === iso) return true;
  if (!isRecurring(series) || iso < series.date) return false;
  if (series.repeatUntil && iso > series.repeatUntil) return false;
  if (series.repeat === 'daily') return true;
  if (series.repeat === 'weekly') return weekdayOf(iso) === weekdayOf(series.date);
  return series.repeat === 'custom_days' && !!series.repeatDays?.includes(weekdayOf(iso));
}

/** An event as it happens on one day. `occurrence` is its original day in the series. */
export type EventOccurrence = PlanEvent & { occurrence: string };

export function eventsOn(events: readonly PlanEvent[], iso: string): EventOccurrence[] {
  const result: EventOccurrence[] = [];
  for (const event of events) {
    const overrides = event.occurrenceOverrides;
    if (isRecurring(event) && overrides) {
      // Occurrences moved here from another day keep pointing at that day.
      for (const [day, change] of Object.entries(overrides)) {
        if (day !== iso && change.date === iso) result.push({ ...event, ...change, id: event.id, occurrence: day });
      }
    }
    const change = overrides?.[iso];
    if (change?.date && change.date !== iso) continue;
    if (event.exceptions?.includes(iso) || !repeatsOn(event, iso)) continue;
    result.push({ ...event, ...change, id: event.id, date: iso, occurrence: iso });
  }
  return result;
}

export function sessionsOn(sessions: readonly PlannedSession[], iso: string): PlannedSession[] {
  return sessions.filter(session => !session.exceptions?.includes(iso) && repeatsOn(session, iso));
}

export type EventPatch = Partial<Pick<PlanEvent, 'date' | 'startTime' | 'endTime' | 'allDay'>>;

/** Changes one day of a series and leaves the other days alone. */
export function overrideOccurrence(event: PlanEvent, occurrence: string, change: Partial<PlanEvent>): PlanEvent {
  const merged: Partial<PlanEvent> = { ...event.occurrenceOverrides?.[occurrence], ...change };
  if (merged.date === occurrence) delete merged.date;
  const overrides = { ...event.occurrenceOverrides };
  const base = event as unknown as Record<string, unknown>;
  const clean = Object.fromEntries(Object.entries(merged).filter(([key, value]) =>
    key === 'date' || JSON.stringify(value) !== JSON.stringify(base[key])));
  if (Object.keys(clean).length) overrides[occurrence] = clean;
  else delete overrides[occurrence];
  return {
    ...event,
    exceptions: event.exceptions?.filter(day => day !== occurrence),
    occurrenceOverrides: Object.keys(overrides).length ? overrides : undefined,
  };
}

export function removeOccurrence(event: PlanEvent, occurrence: string): PlanEvent {
  const overrides = { ...event.occurrenceOverrides };
  delete overrides[occurrence];
  return {
    ...event,
    exceptions: [...new Set([...(event.exceptions || []), occurrence])],
    occurrenceOverrides: Object.keys(overrides).length ? overrides : undefined,
  };
}

/** Moves every day of a series by the same amount of days and to the same hours. */
export function moveSeries(event: PlanEvent, occurrence: string, patch: EventPatch): PlanEvent {
  const shift = patch.date ? daysBetween(occurrence, patch.date) : 0;
  const { date: _date, ...times } = patch;
  const shiftKey = (iso: string) => addIsoDays(iso, shift);
  const overrides = Object.entries(event.occurrenceOverrides || {})
    .filter(([day]) => day !== occurrence)
    .map(([day, change]) => [shiftKey(day), change] as const);
  // Every day already has the class: moving it sideways only changes the hours.
  const sideways = event.repeat === 'daily' ? 0 : shift;
  if (!sideways) {
    const kept = { ...event.occurrenceOverrides };
    delete kept[occurrence];
    return { ...event, ...times, occurrenceOverrides: Object.keys(kept).length ? kept : undefined };
  }
  return {
    ...event,
    ...times,
    date: shiftKey(event.date),
    repeatUntil: event.repeatUntil ? shiftKey(event.repeatUntil) : undefined,
    repeatDays: event.repeatDays?.map(day => (((day + shift) % 7) + 7) % 7).sort((a, b) => a - b),
    exceptions: event.exceptions?.map(shiftKey),
    occurrenceOverrides: overrides.length ? Object.fromEntries(overrides) : undefined,
  };
}
