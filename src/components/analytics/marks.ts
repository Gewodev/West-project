import type { FocusEvent, KeyboardEvent } from 'react';

/**
 * A chart is one tab stop: the arrows move between its marks (`[data-mark]`). `columns` is how many
 * marks a row has, so that up and down work in grids.
 */
export function moveBetweenMarks(event: KeyboardEvent<HTMLElement>, columns = 1): void {
  const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns, Home: -Infinity, End: Infinity };
  const step = steps[event.key];
  if (!step) return;
  const marks = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-mark]')];
  const at = marks.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  event.preventDefault();
  const next = Number.isFinite(step) ? at + step : step > 0 ? marks.length - 1 : 0;
  marks[next]?.focus();
}

/** The mark that was used last is the one Tab comes back to. */
export function rememberMark(event: FocusEvent<HTMLElement>): void {
  const mark = (event.target as HTMLElement).closest<HTMLElement>('[data-mark]');
  if (!mark) return;
  for (const other of event.currentTarget.querySelectorAll<HTMLElement>('[data-mark][tabindex="0"]')) other.tabIndex = -1;
  mark.tabIndex = 0;
}
