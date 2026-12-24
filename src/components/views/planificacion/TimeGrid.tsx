import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { DAY_MINUTES, layoutLanes, moveSpan, snapTo, type Lane } from '../../../lib/timeGrid';
import './planner.css';

export interface GridColumn {
  key: string;
  label: string;      // Lun
  detail?: string;    // 24
  title: string;      // jueves 24 de diciembre
  today?: boolean;
  past?: boolean;
}

export interface GridItem {
  id: string;
  column: number;
  start: number;
  end: number;
  title: string;
  detail?: string;
  color: string;
  kind: 'class' | 'event' | 'session' | 'task' | 'log';
  done?: boolean;
  movable?: boolean;
  resizable?: boolean;
}

export interface GridSpan { column: number; start: number; end: number }

interface TimeGridProps {
  label: string;
  columns: GridColumn[];
  items: GridItem[];
  fromHour?: number;
  toHour?: number;
  hourHeight: number;
  /** Stretch the hours to fill the available height when there is room. */
  fill?: boolean;
  formatTime: (minutes: number) => string;
  showNow?: boolean;
  /** Minutes to bring into view, applied again when `centerKey` changes. */
  centerAt?: number;
  centerKey?: string;
  selectedId?: string | null;
  onOpen?: (id: string, anchor: DOMRect) => void;
  onCreate?: (span: GridSpan, anchor: DOMRect) => void;
  onChange?: (id: string, span: GridSpan) => void;
  onHead?: (column: number) => void;
  allDay?: (column: number) => React.ReactNode;
  onZoom?: (direction: 1 | -1) => void;
}

const SNAP = 15;
type Mode = 'move' | 'start' | 'end' | 'create';
interface Draft extends GridSpan { id: string | null; mode: Mode }
interface Gesture {
  mode: Mode;
  item: GridItem | null;
  x: number;
  y: number;
  grab: number;      // minutes between the pointer and the start of the block
  origin: GridSpan;
  live: boolean;
  pointer: number;
  hold?: number;
}

const Block = memo(function Block({ item, lane, top, height, time, dragging, selected, onOpen }: {
  item: GridItem; lane: Lane; top: number; height: number; time: string; dragging: boolean; selected: boolean;
  onOpen?: (id: string, anchor: DOMRect) => void;
}) {
  return (
    <button
      type="button"
      className="wp-block unstyled-btn"
      data-block={item.id}
      data-kind={item.kind}
      data-done={item.done || undefined}
      data-dragging={dragging || undefined}
      data-selected={selected || undefined}
      data-movable={item.movable || undefined}
      data-size={height < 30 ? 'xs' : height < 50 ? 'sm' : 'md'}
      aria-label={`${item.title}, ${time}${item.done ? ', completado' : ''}`}
      title={`${item.title} · ${time}${item.detail ? ` · ${item.detail}` : ''}`}
      onClick={event => onOpen?.(item.id, event.currentTarget.getBoundingClientRect())}
      style={{
        '--tone': item.color,
        top,
        height: Math.max(height - 2, 16),
        left: `${lane.left * 100}%`,
        width: `calc(${lane.width * 100}% - 3px)`,
      } as React.CSSProperties}
    >
      <strong>{item.done && <Check size={11} strokeWidth={3} aria-hidden="true" />}{item.title}</strong>
      <small>{time}</small>
      {item.detail && height >= 58 && <small>{item.detail}</small>}
      {item.resizable && height >= 26 && <><i data-edge="start" /><i data-edge="end" /></>}
    </button>
  );
});

/** Updates on its own clock, so the rest of the grid does not redraw every minute. */
function NowLine({ from, to, hourHeight, columns }: { from: number; to: number; hourHeight: number; columns: GridColumn[] }) {
  const read = () => { const now = new Date(); return now.getHours() * 60 + now.getMinutes(); };
  const [minutes, setMinutes] = useState(read);
  useEffect(() => {
    const timer = window.setInterval(() => setMinutes(read()), 20_000);
    return () => window.clearInterval(timer);
  }, []);
  const today = columns.findIndex(column => column.today);
  if (today < 0 || minutes < from * 60 || minutes > to * 60) return null;
  return (
    <div className="wp-now" aria-hidden="true" style={{
      transform: `translateY(${((minutes - from * 60) / 60) * hourHeight}px)`,
      left: `${(today / columns.length) * 100}%`,
      width: `${100 / columns.length}%`,
    }} />
  );
}

export default function TimeGrid({
  label, columns, items, fromHour = 0, toHour = 24, hourHeight: wantedHeight, fill = false, formatTime, showNow = false,
  centerAt, centerKey, selectedId, onOpen, onCreate, onChange, onHead, allDay, onZoom,
}: TimeGridProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const draftRef = useRef<Draft | null>(null);
  const skipClick = useRef(false);
  const [draft, setDraftState] = useState<Draft | null>(null);
  const [room, setRoom] = useState(0);
  const hours = toHour - fromHour;
  const hourHeight = fill ? Math.max(wantedHeight, Math.floor(room / hours)) : wantedHeight;
  const y = useCallback((minutes: number) => ((minutes - fromHour * 60) / 60) * hourHeight, [fromHour, hourHeight]);

  const setDraft = (next: Draft | null) => {
    const prev = draftRef.current;
    if (prev && next && prev.start === next.start && prev.end === next.end && prev.column === next.column) return;
    draftRef.current = next;
    setDraftState(next);
  };

  useLayoutEffect(() => {
    if (!fill || !scroller.current) return;
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect.height - 10));
    observer.observe(scroller.current);
    return () => observer.disconnect();
  }, [fill]);

  // Bring the useful hours into view when the period changes, not on every edit.
  useLayoutEffect(() => {
    const area = scroller.current;
    if (!area || centerAt === undefined) return;
    area.scrollTop = Math.max(0, y(centerAt) - area.clientHeight * 0.3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerKey]);

  // Keep the same hour under the eyes while zooming.
  const lastHeight = useRef(hourHeight);
  useLayoutEffect(() => {
    const area = scroller.current;
    if (area && lastHeight.current !== hourHeight) {
      const middle = area.scrollTop + area.clientHeight / 2;
      area.scrollTop = middle * (hourHeight / lastHeight.current) - area.clientHeight / 2;
    }
    lastHeight.current = hourHeight;
  }, [hourHeight]);

  useEffect(() => {
    const area = scroller.current;
    if (!area || !onZoom) return;
    let last = 0;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      if (event.timeStamp - last < 60) return;
      last = event.timeStamp;
      onZoom(event.deltaY < 0 ? 1 : -1);
    };
    area.addEventListener('wheel', wheel, { passive: false });
    return () => area.removeEventListener('wheel', wheel);
  }, [onZoom]);

  const { byColumn, byId, lanes } = useMemo(() => {
    const byColumn: GridItem[][] = columns.map(() => []);
    const byId = new Map<string, GridItem>();
    const lanes = new Map<string, Lane>();
    for (const item of items) { byColumn[item.column]?.push(item); byId.set(item.id, item); }
    for (const list of byColumn) {
      const minimum = (20 / hourHeight) * 60; // Short blocks still need their own place
      for (const [id, lane] of layoutLanes(list.filter(item => item.kind !== 'log')
        .map(item => ({ id: item.id, start: item.start, end: Math.max(item.end, item.start + minimum) })))) lanes.set(id, lane);
    }
    return { byColumn, byId, lanes };
  }, [items, columns, hourHeight]);

  const live = useRef({ columns: columns.length, hourHeight, fromHour, toHour, onChange, onCreate });
  live.current = { columns: columns.length, hourHeight, fromHour, toHour, onChange, onCreate };

  const locate = (clientX: number, clientY: number) => {
    const { columns, hourHeight, fromHour } = live.current;
    const rect = canvas.current!.getBoundingClientRect();
    const column = Math.floor(((clientX - rect.left) / rect.width) * columns);
    return {
      column: Math.max(0, Math.min(columns - 1, column)),
      minutes: fromHour * 60 + ((clientY - rect.top) / hourHeight) * 60,
    };
  };

  const update = () => {
    const g = gesture.current;
    if (!g?.live) return;
    const at = locate(pointer.current.x, pointer.current.y);
    const { fromHour, toHour } = live.current;
    const id = g.item?.id ?? null;
    if (g.mode === 'move') {
      const span = moveSpan(g.origin.start, g.origin.end, snapTo(at.minutes - g.grab, SNAP));
      setDraft({ id, mode: g.mode, column: at.column, ...span });
      return;
    }
    const minute = Math.max(fromHour * 60, Math.min(toHour * 60, snapTo(at.minutes, SNAP)));
    if (g.mode === 'create') {
      const start = Math.min(g.origin.start, minute);
      setDraft({ id, mode: g.mode, column: g.origin.column, start, end: Math.max(g.origin.start + SNAP, minute, start + SNAP) });
    } else if (g.mode === 'start') {
      setDraft({ id, mode: g.mode, column: g.origin.column, start: Math.min(minute, g.origin.end - SNAP), end: g.origin.end });
    } else {
      setDraft({ id, mode: g.mode, column: g.origin.column, start: g.origin.start, end: Math.max(minute, g.origin.start + SNAP) });
    }
  };

  const latest = useRef(update);
  latest.current = update;

  useEffect(() => {
    let frame = 0;
    const autoScroll = () => {
      frame = 0;
      const area = scroller.current;
      if (!gesture.current?.live || !area) return;
      const rect = area.getBoundingClientRect();
      const { y: py } = pointer.current;
      const edge = 44;
      const push = py < rect.top + edge ? py - rect.top - edge : py > rect.bottom - edge ? py - rect.bottom + edge : 0;
      if (push) {
        area.scrollTop += Math.max(-14, Math.min(14, push / 3));
        latest.current();
      }
      frame = requestAnimationFrame(autoScroll);
    };
    const begin = () => {
      const g = gesture.current;
      if (!g || g.live) return;
      g.live = true;
      document.documentElement.dataset.wpDrag = g.mode;
      latest.current();
      frame = requestAnimationFrame(autoScroll);
    };
    const finish = () => {
      if (gesture.current?.hold) window.clearTimeout(gesture.current.hold);
      gesture.current = null;
      cancelAnimationFrame(frame);
      delete document.documentElement.dataset.wpDrag;
      setDraft(null);
    };
    const move = (event: PointerEvent) => {
      const g = gesture.current;
      if (!g || event.pointerId !== g.pointer) return;
      pointer.current = { x: event.clientX, y: event.clientY };
      if (g.live) { latest.current(); return; }
      if (Math.hypot(event.clientX - g.x, event.clientY - g.y) < 5) return;
      // A finger that moves before holding is scrolling.
      if (event.pointerType === 'touch') finish();
      else begin();
    };
    const up = (event: PointerEvent) => {
      const g = gesture.current;
      if (!g || event.pointerId !== g.pointer) return;
      const result = draftRef.current;
      const wasLive = g.live;
      finish();
      if (!wasLive) {
        if (g.mode === 'create' && live.current.onCreate) {
          const start = Math.min(DAY_MINUTES - 60, Math.floor(g.origin.start / 30) * 30);
          live.current.onCreate({ column: g.origin.column, start, end: start + 60 }, new DOMRect(event.clientX, event.clientY, 1, 1));
        }
        return;
      }
      skipClick.current = true;
      window.setTimeout(() => { skipClick.current = false; });
      if (!result) return;
      const span = { column: result.column, start: result.start, end: result.end };
      if (g.mode === 'create') live.current.onCreate?.(span, new DOMRect(event.clientX, event.clientY, 1, 1));
      else if (g.item && (span.column !== g.origin.column || span.start !== g.origin.start || span.end !== g.origin.end)) {
        live.current.onChange?.(g.item.id, span);
      }
    };
    const cancel = (event: PointerEvent) => { if (gesture.current?.pointer === event.pointerId) finish(); };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !gesture.current?.live) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      finish();
    };
    const holdScroll = (event: TouchEvent) => { if (gesture.current?.live) event.preventDefault(); };
    const start = (event: Event) => { if ((event as CustomEvent).detail === canvas.current) begin(); };
    const area = canvas.current;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
    area?.addEventListener('wp-hold', start);
    area?.addEventListener('touchmove', holdScroll, { passive: false });
    return () => {
      finish();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      area?.removeEventListener('wp-hold', start);
      area?.removeEventListener('touchmove', holdScroll);
    };
  }, []);

  const press = (event: React.PointerEvent) => {
    if (event.button !== 0 || gesture.current) return;
    const target = event.target as HTMLElement;
    const element = target.closest<HTMLElement>('[data-block]');
    const item = element ? byId.get(element.dataset.block!) ?? null : null;
    const at = locate(event.clientX, event.clientY);
    let mode: Mode;
    if (item) {
      const edge = target.closest<HTMLElement>('[data-edge]')?.dataset.edge as 'start' | 'end' | undefined;
      if (!onChange || !item.movable) return;
      mode = edge && item.resizable ? edge : 'move';
    } else {
      if (!onCreate) return;
      mode = 'create';
    }
    const from = snapTo(at.minutes - SNAP / 2, SNAP);
    pointer.current = { x: event.clientX, y: event.clientY };
    gesture.current = {
      mode, item, x: event.clientX, y: event.clientY, live: false, pointer: event.pointerId,
      grab: item ? at.minutes - item.start : 0,
      origin: item ? { column: item.column, start: item.start, end: item.end } : { column: at.column, start: from, end: from + SNAP },
    };
    if (event.pointerType === 'touch') {
      const node = canvas.current!;
      gesture.current.hold = window.setTimeout(() => node.dispatchEvent(new CustomEvent('wp-hold', { detail: node })), 260);
    }
  };

  // Same edits without a mouse: Alt + arrows moves, with Shift changes the length.
  const keys = (event: React.KeyboardEvent) => {
    if (!event.altKey || !onChange) return;
    const item = byId.get((event.target as HTMLElement).closest<HTMLElement>('[data-block]')?.dataset.block || '');
    if (!item?.movable) return;
    const step = event.key === 'ArrowUp' ? -SNAP : event.key === 'ArrowDown' ? SNAP : 0;
    const side = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!step && !side) return;
    event.preventDefault();
    const column = item.column + side;
    if (column < 0 || column >= columns.length) return;
    if (event.shiftKey && step && item.resizable) {
      onChange(item.id, { column, start: item.start, end: Math.max(item.start + SNAP, Math.min(DAY_MINUTES, item.end + step)) });
    } else onChange(item.id, { column, ...moveSpan(item.start, item.end, item.start + step) });
  };

  const open = useCallback((id: string, anchor: DOMRect) => {
    if (!skipClick.current) onOpen?.(id, anchor);
  }, [onOpen]);

  const template = { '--wp-cols': columns.length } as React.CSSProperties;
  const range = (start: number, end: number) => `${formatTime(start)} – ${formatTime(end)}`;
  const draftItem = draft?.id ? byId.get(draft.id) : undefined;

  return (
    <section className="wp-grid" aria-label={label} style={template} data-compact={hourHeight < 34 || undefined}>
      <div className="wp-head">
        <span aria-hidden="true" />
        {columns.map((column, index) => {
          const inner = <><span>{column.label}</span>{column.detail && <b>{column.detail}</b>}</>;
          return (
            <div key={column.key} className="wp-head-cell" data-today={column.today || undefined}>
              {onHead
                ? <button type="button" className="unstyled-btn" aria-label={`Ver agenda del ${column.title}`} onClick={() => onHead(index)}>{inner}</button>
                : <div aria-label={column.title}>{inner}</div>}
              {allDay && <div className="wp-allday">{allDay(index)}</div>}
            </div>
          );
        })}
      </div>
      <div ref={scroller} className="wp-scroll planner-scroll-body">
        <div className="wp-hours" aria-hidden="true">
          {Array.from({ length: hours }, (_, index) => (
            <span key={index} style={{ height: hourHeight }}>{index > 0 && formatTime((fromHour + index) * 60)}</span>
          ))}
        </div>
        <div
          ref={canvas}
          className="wp-canvas"
          data-editable={onCreate ? true : undefined}
          style={{ height: hours * hourHeight, '--wp-hour': `${hourHeight}px` } as React.CSSProperties}
          onPointerDown={press}
          onKeyDown={keys}
        >
          {columns.map((column, index) => (
            <div key={column.key} className="wp-column" data-today={column.today || undefined} data-past={column.past || undefined}>
              {byColumn[index].map(item => item.kind === 'log'
                ? <span key={item.id} className="wp-log" title={`${item.title} · ${range(item.start, item.end)}`}
                    style={{ '--tone': item.color, top: y(item.start), height: Math.max(4, y(item.end) - y(item.start)) } as React.CSSProperties} />
                : <Block key={item.id} item={item} lane={lanes.get(item.id) || { left: 0, width: 1 }} top={y(item.start)} height={y(item.end) - y(item.start)}
                    time={range(item.start, item.end)} dragging={draft?.id === item.id} selected={selectedId === item.id} onOpen={open} />)}
              {draft && draft.column === index && (
                <div className="wp-ghost" style={{ '--tone': draftItem?.color || 'var(--accent)', top: y(draft.start), height: y(draft.end) - y(draft.start) } as React.CSSProperties}>
                  {draftItem && <strong>{draftItem.title}</strong>}
                  <small>{range(draft.start, draft.end)}</small>
                </div>
              )}
            </div>
          ))}
          {showNow && <NowLine from={fromHour} to={toHour} hourHeight={hourHeight} columns={columns} />}
        </div>
      </div>
    </section>
  );
}
