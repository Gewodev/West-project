import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

export interface WheelItem { value: number; label: string; ariaLabel?: string }

/** The drum: put WheelColumn elements inside, with plain text between them if needed. */
export function Wheel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`w-wheel ${className}`}>{children}</div>;
}

export function WheelColumn({ label, items, value, onChange }: {
  label: string;
  items: readonly WheelItem[];
  value: number;
  onChange: (value: number) => void;
}) {
  const column = useRef<HTMLDivElement>(null);
  const selected = Math.max(0, items.findIndex(item => item.value === value));
  const live = useRef({ items, selected, onChange });
  live.current = { items, selected, onChange };
  const settled = useRef(selected);
  const turning = useRef(false);
  const drag = useRef<{ y: number; top: number; moved: boolean; at: number; speed: number } | null>(null);
  const suppressClick = useRef(false);

  const rowHeight = () => column.current?.querySelector('button')?.offsetHeight || 34;
  const turnTo = (index: number, smooth = true) => {
    const next = Math.max(0, Math.min(live.current.items.length - 1, index));
    const top = next * rowHeight();
    settled.current = next;
    turning.current = smooth && Math.abs((column.current?.scrollTop ?? top) - top) > 1;
    column.current?.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' });
    return next;
  };

  // Follow changes that come from outside (typed text, AM/PM) without fighting the finger.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (placed.current && settled.current === selected) return;
    turnTo(selected, placed.current);
    placed.current = true;
  }, [selected, items]);

  useEffect(() => {
    const element = column.current;
    if (!element) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const { items: list, selected: current, onChange: emit } = live.current;
      const index = Math.max(0, Math.min(list.length - 1, Math.round(element.scrollTop / rowHeight())));
      // While a programmed turn is under way only its destination counts.
      if (turning.current && index !== settled.current) return;
      settled.current = index;
      if (index !== current) emit(list[index].value);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    const onEnd = () => { turning.current = false; read(); };
    // A mouse wheel notch moves one value; a trackpad keeps its own momentum.
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaY) < 40) return;
      event.preventDefault();
      const next = turnTo(settled.current + Math.sign(event.deltaY) * (event.shiftKey ? 5 : 1));
      const { items: list, selected: current, onChange: emit } = live.current;
      if (next !== current) emit(list[next].value);
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    element.addEventListener('scrollend', onEnd);
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('scroll', onScroll);
      element.removeEventListener('scrollend', onEnd);
      element.removeEventListener('wheel', onWheel);
    };
  }, []);

  // Touch scrolls natively. A mouse gets the same drag, with a short throw at the end.
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    suppressClick.current = false;
    turning.current = false;
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    drag.current = { y: event.clientY, top: event.currentTarget.scrollTop, moved: false, at: event.timeStamp, speed: 0 };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    if (!from) return;
    const element = event.currentTarget;
    if (!from.moved) {
      if (Math.abs(event.clientY - from.y) < 4) return;
      from.moved = true;
      suppressClick.current = true;
      element.setPointerCapture(event.pointerId);
      element.dataset.dragging = '';
    }
    const before = element.scrollTop;
    element.scrollTop = from.top - (event.clientY - from.y);
    from.speed = (element.scrollTop - before) / Math.max(1, event.timeStamp - from.at);
    from.at = event.timeStamp;
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    drag.current = null;
    if (!from?.moved) return;
    const element = event.currentTarget;
    delete element.dataset.dragging;
    const next = turnTo(Math.round((element.scrollTop + from.speed * 140) / rowHeight()));
    if (next !== live.current.selected) onChange(items[next].value);
  };

  const pick = (index: number, focus = false) => {
    const next = turnTo(index);
    if (next !== selected) onChange(items[next].value);
    if (focus) column.current?.querySelectorAll('button')[next]?.focus({ preventScroll: true });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = { ArrowDown: selected + 1, ArrowUp: selected - 1, PageDown: selected + 5,
      PageUp: selected - 5, Home: 0, End: items.length - 1 };
    if (!(event.key in step)) return;
    event.preventDefault();
    pick(step[event.key], true);
  };

  return (
    <div ref={column} className="w-wheel-col" role="group" aria-label={label} onKeyDown={onKeyDown}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}>
      {items.map((item, index) => (
        <button key={item.value} type="button" className="unstyled-btn" aria-label={item.ariaLabel}
          aria-pressed={index === selected} tabIndex={index === selected ? 0 : -1}
          onClick={() => { if (!suppressClick.current) pick(index); }}>
          {item.label}
        </button>
      ))}
    </div>
  );
}
