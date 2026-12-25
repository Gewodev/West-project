import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { useAppSelector, useTaskPresentationSlice, type Task } from '../../../../store/AppContext';

export const tone = (color?: string) => ({ '--tone': color || 'var(--ink-3)' }) as CSSProperties;
const NO_TASKS: Task[] = [];

export const useTimeFormat = () => useAppSelector(state => state.settings?.timeFormat);

/** Every task, ignoring the study seconds that a running timer changes. */
export function useTasks(): Task[] {
  return useTaskPresentationSlice(['tasks']).tasks ?? NO_TASKS;
}
export function usePendingTasks(): Task[] {
  const tasks = useTasks();
  return useMemo(() => tasks.filter(task => task.status !== 'completado'), [tasks]);
}

/** Calendar day of a due date, or '' when it has none. */
export function dueDay(task: Pick<Task, 'dueDate'>): string {
  const day = task.dueDate?.slice(0, 10) ?? '';
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(new Date(`${day}T12:00:00`).getTime()) ? day : '';
}

const PRIORITY = { high: 0, medium: 1, low: 2, none: 3 } as const;
/** Overdue, then today, then by priority and date. */
export function byUrgency(today: string) {
  const group = (day: string) => (!day || day > today ? 2 : day < today ? 0 : 1);
  return (a: Task, b: Task) => {
    const dayA = dueDay(a), dayB = dueDay(b);
    return group(dayA) - group(dayB)
      || (PRIORITY[a.priority] ?? 3) - (PRIORITY[b.priority] ?? 3)
      || (dayA || '9999').localeCompare(dayB || '9999');
  };
}

export const courseName = (task: Task) => (/^(sin curso|general)?$/i.test(task.course?.trim() ?? '') ? '' : task.course);

/** Size in px of the card around `ref`. The layout depends on it, not on the grid units. */
export function useCardSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const card = ref.current?.closest('.wh-card');
    if (!card) return;
    const measure = () => {
      const { offsetWidth: width, offsetHeight: height } = card as HTMLElement;
      setSize(old => (old.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** Slides the children marked with data-row to their new place when `order` changes. */
export function useRowMotion(ref: RefObject<HTMLElement | null>, order: string) {
  const places = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reduceMotion === 'true';
    const next = new Map<string, number>();
    ref.current?.querySelectorAll<HTMLElement>('[data-row]').forEach(row => {
      const id = row.dataset.row!, top = row.offsetTop, before = places.current.get(id);
      next.set(id, top);
      if (!still && before != null && before !== top) {
        row.animate([{ transform: `translateY(${before - top}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.32, .72, 0, 1)' });
      }
    });
    places.current = next;
  }, [ref, order]);
}

/** Round check. While unchecked, the ring can show progress from 0 to 1. */
export function Check({ checked, progress = 0, high, label, title, onChange }: {
  checked: boolean; progress?: number; high?: boolean; label: string; title?: string; onChange: () => void;
}) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} title={title} className="wa-check unstyled-btn" data-high={high || undefined} onClick={onChange}>
      <svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true">
        <circle className="track" cx="11" cy="11" r="9" />
        {progress > 0 && <circle className="part" cx="11" cy="11" r="9" pathLength={1} strokeDasharray={`${Math.min(1, progress)} 1`} />}
        <circle className="full" cx="11" cy="11" r="10" />
        <path className="mark" d="M6.6 11.4l3 3 5.9-6.3" pathLength={1} />
      </svg>
    </button>
  );
}
