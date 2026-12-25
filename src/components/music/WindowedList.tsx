import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type Key, type ReactNode } from 'react';

type Range = { first: number; last: number; columns: number; row: number };

/**
 * Draws only the rows near the screen, whichever ancestor scrolls, so a library
 * of thousands moves like one of ten. With `minColumn` it lays out square cards.
 */
export default function WindowedList<T>({ items, rowHeight, minColumn, gap = 0, itemKey, children, className, label }: {
  items: T[];
  /** Height of a row; for cards, what is added under the square cover. */
  rowHeight: number;
  minColumn?: number;
  gap?: number;
  itemKey: (item: T) => Key;
  children: (item: T, index: number) => ReactNode;
  className?: string;
  label?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<Range>({ first: 0, last: 30, columns: minColumn ? 5 : 1, row: rowHeight });

  const measure = useCallback(() => {
    const box = host.current?.getBoundingClientRect();
    if (!box?.width) return;
    const columns = minColumn ? Math.max(2, Math.floor((box.width + gap) / (minColumn + gap))) : 1;
    const row = (minColumn ? (box.width - gap * (columns - 1)) / columns + rowHeight : rowHeight) + gap;
    const margin = Math.max(400, window.innerHeight * 0.75);
    const first = Math.max(0, Math.floor((-box.top - margin) / row)) * columns;
    const last = Math.max(first + columns, Math.ceil((window.innerHeight - box.top + margin) / row) * columns);
    setRange(now => (now.first === first && now.last === last && now.columns === columns && Math.abs(now.row - row) < 0.5 ? now : { first, last, columns, row }));
  }, [gap, minColumn, rowHeight]);

  useLayoutEffect(() => {
    measure();
    let frame = 0;
    const queue = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure(); }); };
    // Captured, because the scrolling element changes with the window size.
    document.addEventListener('scroll', queue, { capture: true, passive: true });
    window.addEventListener('resize', queue);
    const observer = new ResizeObserver(queue);
    if (host.current) observer.observe(host.current);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('scroll', queue, { capture: true });
      window.removeEventListener('resize', queue);
      observer.disconnect();
    };
  }, [measure, items.length]);

  const total = Math.ceil(items.length / range.columns);
  const first = Math.min(range.first, Math.max(0, (total - 1) * range.columns));
  const last = Math.min(items.length, Math.max(range.last, first + range.columns));
  const style: CSSProperties = {
    height: Math.max(0, total * range.row - gap),
    ['--from' as string]: `${(first / range.columns) * range.row}px`,
    ['--columns' as string]: range.columns,
    ['--gap' as string]: `${gap}px`,
  };
  return (
    <div ref={host} className={`msc-window ${className || ''}`} style={style} role="list" aria-label={label}>
      <div className="msc-window-view">
        {items.slice(first, last).map((item, offset) => (
          <div key={itemKey(item)} role="listitem" aria-setsize={items.length} aria-posinset={first + offset + 1}>
            {children(item, first + offset)}
          </div>
        ))}
      </div>
    </div>
  );
}
