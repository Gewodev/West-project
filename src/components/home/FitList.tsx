import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface FitListProps<T> {
  items: readonly T[];
  /** Height of one row in px, gap included. */
  row: number;
  /** Second line of columns when the list is at least this wide, in px. */
  columnWidth?: number;
  max?: number;
  render: (item: T, index: number) => ReactNode;
  /** Text for what does not fit, such as `n => \`${n} más\``. It gets a short line of its own. */
  more?: (hidden: number) => ReactNode;
  className?: string;
  label?: string;
}

const MORE = 22;

/** Shows only the rows that fit whole, so a list never ends in half a row. */
export function FitList<T>({ items, row, columnWidth, max = 40, render, more, className = '', label }: FitListProps<T>) {
  const ref = useRef<HTMLUListElement>(null);
  const [fit, setFit] = useState({ height: 0, columns: 1 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const height = element.clientHeight + 1;
      const columns = columnWidth ? Math.max(1, Math.floor(element.clientWidth / columnWidth)) : 1;
      setFit(old => (old.height === height && old.columns === columns ? old : { height, columns }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [columnWidth]);

  const { height, columns } = fit;
  const rowsIn = (space: number) => Math.max(1, Math.floor(space / row));
  const overflow = items.length > Math.min(max, rowsIn(height) * columns);
  const withMore = overflow && Boolean(more) && height >= row + MORE;
  const rows = rowsIn(withMore ? height - MORE : height);
  const shown = Math.min(items.length, max, rows * columns);
  return (
    <ul ref={ref} className={`wh-list ${className}`} aria-label={label}
      style={{ gridTemplate: `repeat(${rows}, ${row}px) / repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: MORE }}>
      {height > 0 && items.slice(0, shown).map(render)}
      {height > 0 && withMore && <li className="wh-more">{more!(items.length - shown)}</li>}
    </ul>
  );
}
