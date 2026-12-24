import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface FitListProps<T> {
  items: readonly T[];
  /** Height of one row in px, gap included. */
  row: number;
  /** Second line of columns when the list is at least this wide, in px. */
  columnWidth?: number;
  max?: number;
  render: (item: T, index: number) => ReactNode;
  /** Text for what does not fit, such as `n => \`${n} más\``. It takes the place of the last row. */
  more?: (hidden: number) => ReactNode;
  className?: string;
  label?: string;
}

/** Shows only the rows that fit whole, so a list never ends in half a row. */
export function FitList<T>({ items, row, columnWidth, max = 40, render, more, className = '', label }: FitListProps<T>) {
  const ref = useRef<HTMLUListElement>(null);
  const [fit, setFit] = useState({ rows: 0, columns: 1 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const rows = Math.max(1, Math.floor((element.clientHeight + 1) / row));
      const columns = columnWidth ? Math.max(1, Math.floor(element.clientWidth / columnWidth)) : 1;
      setFit(old => (old.rows === rows && old.columns === columns ? old : { rows, columns }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [row, columnWidth]);

  const room = Math.min(max, fit.rows * fit.columns);
  const overflow = items.length > room;
  const shown = overflow && more && room > 1 ? room - 1 : room;
  const visible = fit.rows ? items.slice(0, shown) : [];
  return (
    <ul ref={ref} className={`wh-list ${className}`} aria-label={label} style={{ gridTemplateColumns: `repeat(${fit.columns}, minmax(0, 1fr))`, gridAutoRows: row }}>
      {visible.map((item, index) => render(item, index))}
      {overflow && more && room > 1 && <li className="wh-more">{more(items.length - shown)}</li>}
    </ul>
  );
}
