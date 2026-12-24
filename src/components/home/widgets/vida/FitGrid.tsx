import { useLayoutEffect, useState, type ReactNode } from 'react';

export interface Box { width: number; height: number }

/** Inner size of an element, read before paint and again only when it changes. */
export function useBox<T extends HTMLElement>(): [(node: T | null) => void, Box] {
  const [node, setNode] = useState<T | null>(null);
  const [box, setBox] = useState<Box>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!node) return;
    const measure = () => setBox(old => (old.width === node.clientWidth && old.height === node.clientHeight
      ? old
      : { width: node.clientWidth, height: node.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, box];
}

interface FitGridProps<T> {
  items: readonly T[];
  /** Shortest and tallest useful row, in px. */
  row: readonly [min: number, max: number];
  gap?: number;
  columnWidth?: number;
  columnGap?: number;
  maxRows?: number;
  render: (item: T, rowHeight: number) => ReactNode;
  /** Text for what does not fit. It takes the last cell. */
  more?: (hidden: number) => ReactNode;
  className?: string;
  label?: string;
}

/**
 * Like FitList, but the rows stretch to use the height and the number of columns is the one that
 * leaves them closest to their best size. Only whole rows are shown.
 */
export function FitGrid<T>({ items, row: [min, max], gap = 0, columnWidth, columnGap = 20, maxRows = 40, render, more, className = '', label }: FitGridProps<T>) {
  const [ref, { width, height }] = useBox<HTMLUListElement>();
  const count = items.length;
  const rowsThatFit = Math.min(maxRows, Math.max(1, Math.floor((height + gap) / (min + gap))));
  const widest = columnWidth ? Math.max(1, Math.floor((width + columnGap) / (columnWidth + columnGap))) : 1;
  const most = Math.max(1, Math.min(widest, count));
  const stretch = (rows: number) => (height - gap * (rows - 1)) / rows;
  let columns = most;
  let best = Infinity;
  for (let option = most; option >= 1; option--) {
    const rows = Math.ceil(count / option);
    const miss = Math.abs(stretch(rows) - max);
    if (rows <= rowsThatFit && miss < best) { best = miss; columns = option; }
  }
  const rows = Math.max(1, Math.min(Math.ceil(count / columns), rowsThatFit));
  const rowHeight = Math.floor(Math.min(max, stretch(rows)));
  const room = rows * columns;
  const shown = count <= room ? count : more && room > 1 ? room - 1 : room;
  return (
    <ul ref={ref} className={`wv-grid ${className}`} aria-label={label}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: rowHeight, gap: `${gap}px ${columnGap}px` }}>
      {height > 0 && items.slice(0, shown).map(item => render(item, rowHeight))}
      {height > 0 && shown < count && more && room > 1 && <li className="wv-more">{more(count - shown)}</li>}
    </ul>
  );
}
