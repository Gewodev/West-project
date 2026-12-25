/** Geometry shared by the calendar and the weekly schedule. Times are minutes from 00:00. */

export const DAY_MINUTES = 1440;

export interface TimeSpan { id: string; start: number; end: number }
export interface Lane { left: number; width: number }

export function toMinutes(clock: string | undefined, fallback = 0): number {
  const [h, m] = (clock || '').split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : fallback;
}

/** An end of 23:59 or 00:00 means "until the day ends". */
export function endMinutes(clock: string | undefined, start: number): number {
  const end = toMinutes(clock, start + 60);
  if (end === DAY_MINUTES - 1 || end === 0) return DAY_MINUTES;
  return Math.max(end, start + 5);
}

export function toClock(minutes: number): string {
  const safe = Math.max(0, Math.min(DAY_MINUTES - 1, Math.round(minutes)));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

export const snapTo = (minutes: number, step: number) => Math.round(minutes / step) * step;

/** Moves a span to a new start without letting it leave the day. */
export function moveSpan(start: number, end: number, nextStart: number): { start: number; end: number } {
  const length = end - start;
  const from = Math.max(0, Math.min(DAY_MINUTES - length, nextStart));
  return { start: from, end: from + length };
}

/**
 * Side-by-side lanes for overlapping spans. Each one grows to the right until
 * the next span it overlaps, so a single clash does not shrink the whole morning.
 */
export function layoutLanes(spans: readonly TimeSpan[]): Map<string, Lane> {
  const lanes = new Map<string, Lane>();
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  let group: TimeSpan[] = [];
  let groupEnd = -1;
  const flush = () => {
    const columns: TimeSpan[][] = [];
    const columnOf = new Map<string, number>();
    for (const span of group) {
      let index = columns.findIndex(column => column[column.length - 1].end <= span.start);
      if (index < 0) index = columns.push([]) - 1;
      columns[index].push(span);
      columnOf.set(span.id, index);
    }
    for (const span of group) {
      const from = columnOf.get(span.id)!;
      let to = from + 1;
      while (to < columns.length && !columns[to].some(other => other.start < span.end && other.end > span.start)) to++;
      lanes.set(span.id, { left: from / columns.length, width: (to - from) / columns.length });
    }
    group = [];
  };
  for (const span of sorted) {
    if (group.length && span.start >= groupEnd) { flush(); groupEnd = -1; }
    group.push(span);
    groupEnd = Math.max(groupEnd, span.end);
  }
  if (group.length) flush();
  return lanes;
}

/** Whole hours that hold every span, at least `minHours` tall. */
export function hoursToShow(spans: readonly Omit<TimeSpan, 'id'>[], preferred: [number, number], minHours = 8): [number, number] {
  if (!spans.length) return preferred;
  let from = Math.floor(Math.min(...spans.map(s => s.start)) / 60);
  let to = Math.ceil(Math.max(...spans.map(s => s.end)) / 60);
  while (to - from < minHours && (from > 0 || to < 24)) {
    if (to < 24) to++;
    else from--;
  }
  return [from, to];
}
