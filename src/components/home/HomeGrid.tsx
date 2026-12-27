import {
  useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent, type PointerEvent as ReactPointerEvent, type Ref, type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import {
  GRID_COLS, GRID_ROW_HEIGHT, getWidgetConstraints, nudgeWidget, placeWidget, projectLayoutToColumns, snapColumn, widgetMeta, withCustomLayout,
  type BentoWidgetId, type BentoWidgetItem, type HomeBentoConfig,
} from '../../lib/homeWidgets';
import { useHomeConfig } from './HomeConfig';
import { cellStyle, HomeCell, type CellRect } from './HomeCell';
import { HomeLattice, type GridMetrics } from './HomeLattice';

const GAPS = { tight: 12, balanced: 15, airy: 20 } as const;
const LONG_PRESS = 480;
/** A press on these is meant for them, not for the widget. */
const CONTROLS = 'button:not(.wh-open), a, input, textarea, select, [role="slider"], [contenteditable="true"]';

const columnsFor = (width: number) => (width >= 960 ? GRID_COLS : width >= 640 ? 6 : width >= 420 ? 2 : 1);
const signature = (items: BentoWidgetItem[]) => items.map(item => (item.enabled ? `${item.x},${item.y},${item.w},${item.h}` : '-')).join('|');

/** The entrance plays once per session, not every time the view opens. */
let entered = false;

interface Session {
  id: BentoWidgetId;
  mode: 'move' | 'resize';
  cell: HTMLElement;
  /** Where the pointer started and where it is, in client px. */
  fromX: number;
  fromY: number;
  x: number;
  y: number;
  scroll: number;
  /** Cell at the start, in px and in columns on screen. */
  rect: CellRect;
  lifted: boolean;
  frame: number;
  layout: BentoWidgetItem[];
}

export interface HomeGridHandle { reveal: (id: BentoWidgetId) => void }

interface HomeGridProps {
  ref?: Ref<HomeGridHandle>;
  page: RefObject<HTMLDivElement | null>;
  editing: boolean;
  hasSchedule: boolean;
  onEdit: () => void;
  onRemove: (id: BentoWidgetId) => void;
}

export function HomeGrid({ ref, page, editing, hasSchedule, onEdit, onRemove }: HomeGridProps) {
  const { config, update } = useHomeConfig();
  const gridRef = useRef<HTMLDivElement>(null);
  const lightRef = useRef<HTMLDivElement>(null);
  const lightInnerRef = useRef<HTMLDivElement>(null);
  const session = useRef<Session | null>(null);
  const gap = GAPS[config.density];
  const [metrics, setMetrics] = useState<GridMetrics>({ cols: GRID_COLS, column: 0, gap, left: 0, top: 0 });
  const [active, setActive] = useState<{ id: BentoWidgetId; rect: CellRect } | null>(null);
  const [preview, setPreview] = useState<BentoWidgetItem[] | null>(null);
  const [message, setMessage] = useState('');
  const [entering, setEntering] = useState(!entered);
  const { cols, column } = metrics;

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = () => {
      const width = grid.clientWidth;
      if (!width) return;
      const count = columnsFor(width);
      const next: GridMetrics = { cols: count, column: (width - gap * (count - 1)) / count, gap, left: grid.offsetLeft, top: grid.offsetTop };
      setMetrics(old => (Object.keys(next) as (keyof GridMetrics)[]).every(key => old[key] === next[key]) ? old : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    if (grid.previousElementSibling) observer.observe(grid.previousElementSibling);
    return () => observer.disconnect();
  }, [gap]);

  useEffect(() => {
    entered = true;
    const timer = setTimeout(() => setEntering(false), 1200);
    return () => clearTimeout(timer);
  }, []);

  const widgets = preview ?? config.widgets;
  const layout = useMemo(() => {
    // The ready-made layout starts with the schedule. Someone without one gets their three priorities there.
    const swap = !editing && !hasSchedule && config.layoutMode === 'balanced';
    const shown = swap ? widgets.map(item => (item.id === 'horario_tiempo_real' ? { ...item, id: 'enfoque_dia' as const } : item.id === 'enfoque_dia' ? { ...item, id: 'horario_tiempo_real' as const } : item)) : widgets;
    return projectLayoutToColumns(shown, cols);
  }, [widgets, cols, editing, hasSchedule, config.layoutMode]);

  // While editing, elements keep their place in the document: moving a node restarts its transitions and drops the pointer.
  const order = useRef<BentoWidgetId[]>([]);
  const cells = useMemo(() => {
    const byId = new Map(layout.map(item => [item.id, item]));
    order.current = editing
      ? [...order.current.filter(id => byId.has(id)), ...layout.map(item => item.id).filter(id => !order.current.includes(id))]
      : layout.map(item => item.id);
    return order.current.map(id => byId.get(id)!);
  }, [layout, editing]);
  const rows = layout.reduce((max, item) => Math.max(max, item.y + item.h), 0);

  const state = useRef({ config, layout, metrics, editing });
  state.current = { config, layout, metrics, editing };

  const commit = useCallback((next: BentoWidgetItem[]) => update((current: HomeBentoConfig) => withCustomLayout(current, next)), [update]);

  /** Moves the light to a point of the page, in px. */
  const lightAt = useCallback((x: number, y: number) => {
    const light = lightRef.current, inner = lightInnerRef.current;
    if (!light || !inner) return;
    const half = light.offsetWidth / 2;
    light.style.transform = `translate3d(${x - half}px, ${y - half}px, 0)`;
    inner.style.transform = `translate3d(${half - x}px, ${half - y}px, 0)`;
  }, []);

  useEffect(() => {
    const element = page.current;
    if (!element || !matchMedia('(hover: hover)').matches) return;
    let frame = 0, x = 0, y = 0;
    let box = element.getBoundingClientRect();
    const refreshBox = () => { box = element.getBoundingClientRect(); };
    const onMove = (event: PointerEvent) => {
      x = event.clientX; y = event.clientY;
      if (session.current?.lifted) return;
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        lightAt(x - box.left, y - box.top + element.scrollTop);
        element.dataset.light = '';
      });
    };
    const onLeave = () => { delete element.dataset.light; };
    const resizeObserver = new ResizeObserver(refreshBox);
    resizeObserver.observe(element);
    window.addEventListener('resize', refreshBox, { passive: true });
    element.addEventListener('pointermove', onMove, { passive: true });
    element.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      window.removeEventListener('resize', refreshBox);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerleave', onLeave);
    };
  }, [page, lightAt]);

  const step = useCallback(() => {
    const drag = session.current, scroller = page.current;
    if (!drag || !scroller) return;
    drag.frame = requestAnimationFrame(step);
    const { metrics: { cols: count, column: width, gap: space, left, top }, config: current, layout: shown } = state.current;
    const view = scroller.getBoundingClientRect();
    const edge = 64;
    const push = drag.y > view.bottom - edge ? drag.y - view.bottom + edge : drag.y < view.top + edge ? drag.y - view.top - edge : 0;
    if (push) scroller.scrollTop += Math.max(-18, Math.min(18, push / 3));

    const dx = drag.x - drag.fromX;
    const dy = drag.y - drag.fromY + scroller.scrollTop - drag.scroll;
    const stepX = width + space, stepY = GRID_ROW_HEIGHT + space;
    const item = current.widgets.find(widget => widget.id === drag.id);
    if (!item) return;
    const boxX = drag.rect.x * stepX, boxY = drag.rect.y * stepY;
    let next = drag.layout;

    if (drag.mode === 'move') {
      drag.cell.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(1.035)`;
      lightAt(left + boxX + dx + (drag.rect.w * stepX) / 2, top + boxY + dy + (drag.rect.h * stepY) / 2);
      if (count === GRID_COLS) {
        next = placeWidget(current.widgets, drag.id, { x: snapColumn(current.widgets, drag.id, (boxX + dx) / stepX, item.w), y: (boxY + dy) / stepY });
      } else {
        // On fewer columns the drag changes the reading order: before the widget under the pointer.
        const px = (drag.x - view.left - left) / stepX, py = (drag.y - view.top + scroller.scrollTop - top) / stepY;
        const over = shown.find(other => other.id !== drag.id && px >= other.x && px < other.x + other.w && py >= other.y && py < other.y + other.h);
        const target = over && current.widgets.find(widget => widget.id === over.id);
        if (over && target) {
          const after = py > over.y + over.h / 2;
          next = placeWidget(current.widgets, drag.id, { x: target.x, y: after ? target.y + target.h : target.y - 1 });
        }
      }
    } else {
      const limits = getWidgetConstraints(drag.id);
      const maxCols = Math.min(limits.maxW, GRID_COLS - item.x);
      const scale = GRID_COLS / count;
      const px = Math.max(count === GRID_COLS ? limits.minW * stepX - space : width, Math.min(count === GRID_COLS ? maxCols * stepX - space : count * stepX - space, drag.rect.w * stepX - space + dx));
      const py = Math.max(limits.minH * stepY - space, Math.min(limits.maxH * stepY - space, drag.rect.h * stepY - space + dy));
      drag.cell.style.width = `${px}px`;
      drag.cell.style.height = `${py}px`;
      lightAt(left + boxX + px, top + boxY + py);
      const w = count === GRID_COLS ? Math.round((px + space) / stepX) : item.w + Math.round((dx / stepX) * scale);
      next = placeWidget(current.widgets, drag.id, { x: item.x, y: item.y, w: Math.max(limits.minW, Math.min(maxCols, w)), h: Math.round((py + space) / stepY) });
    }
    if (next !== drag.layout && signature(next) !== signature(drag.layout)) {
      drag.layout = next;
      setPreview(next);
    }
  }, [page, lightAt]);

  const lift = useCallback((drag: Session) => {
    drag.lifted = true;
    setActive({ id: drag.id, rect: drag.rect });
    drag.frame = requestAnimationFrame(step);
  }, [step]);

  const finish = useCallback((save: boolean) => {
    const drag = session.current;
    if (!drag) return;
    session.current = null;
    cancelAnimationFrame(drag.frame);
    if (!drag.lifted) return;
    // Position, transform and size change in the same style update, so the widget glides from where it was let go.
    flushSync(() => {
      if (save && signature(drag.layout) !== signature(state.current.config.widgets)) commit(drag.layout);
      setPreview(null);
      setActive(null);
    });
    const { style } = drag.cell;
    style.transform = style.width = style.height = '';
    style.zIndex = '4';
    setTimeout(() => { style.zIndex = ''; }, 460);
  }, [commit]);

  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.button !== 0 || session.current) return;
    const target = event.target as Element;
    const cell = target.closest<HTMLElement>('[data-widget-id]');
    if (!cell || target.closest('.wh-cell-remove')) return;
    if (!editing && target.closest(CONTROLS)) return;
    const id = cell.dataset.widgetId as BentoWidgetId;
    const rect = state.current.layout.find(item => item.id === id);
    if (!rect) return;
    const drag: Session = {
      id, cell, rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
      mode: editing && target.closest('.wh-cell-size') ? 'resize' : 'move',
      fromX: event.clientX, fromY: event.clientY, x: event.clientX, y: event.clientY,
      scroll: page.current?.scrollTop ?? 0, lifted: false, frame: 0, layout: state.current.config.widgets,
    };
    session.current = drag;

    let press = 0;
    const onMove = (move: PointerEvent) => {
      drag.x = move.clientX;
      drag.y = move.clientY;
      if (drag.lifted) return;
      const distance = Math.hypot(drag.x - drag.fromX, drag.y - drag.fromY);
      if (state.current.editing ? distance > 4 : distance > 7) {
        if (state.current.editing) lift(drag);
        else end(false);
      }
    };
    const swallow = (click: Event) => { click.preventDefault(); click.stopPropagation(); };
    const end = (save: boolean) => {
      clearTimeout(press);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('keydown', onEscape, true);
      finish(save);
      setTimeout(() => window.removeEventListener('click', swallow, true), 60);
    };
    const onUp = () => end(true);
    const onCancel = () => end(false);
    const onEscape = (key: globalThis.KeyboardEvent) => {
      if (key.key !== 'Escape' || !drag.lifted) return;
      key.stopPropagation();
      end(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    window.addEventListener('keydown', onEscape, true);
    if (editing) {
      event.preventDefault();
      cell.querySelector<HTMLElement>('.wh-cell-grab')?.focus({ preventScroll: true });
      try { cell.setPointerCapture(event.pointerId); } catch { /* Synthetic pointers cannot be captured. */ }
      return;
    }
    press = window.setTimeout(() => {
      window.addEventListener('click', swallow, true);
      onEdit();
      lift(drag);
    }, LONG_PRESS);
  };

  const onKey = useCallback((id: BentoWidgetId, event: KeyboardEvent) => {
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); onRemove(id); return; }
    if (!arrow) return;
    event.preventDefault();
    const items = state.current.config.widgets;
    const item = items.find(widget => widget.id === id);
    if (!item) return;
    const next = event.shiftKey
      ? placeWidget(items, id, { x: item.x, y: item.y, w: Math.min(item.w + arrow[0], GRID_COLS - item.x), h: item.h + arrow[1] })
      : nudgeWidget(items, id, arrow[0], arrow[1]);
    if (signature(next) === signature(items)) return;
    commit(next);
    const moved = next.find(widget => widget.id === id)!;
    setMessage(`${widgetMeta(id).title}: columna ${moved.x + 1}, fila ${moved.y + 1}, tamaño ${moved.w} por ${moved.h}`);
  }, [commit, onRemove]);

  useImperativeHandle(ref, () => ({
    reveal(id) {
      requestAnimationFrame(() => {
        const cell = gridRef.current?.querySelector<HTMLElement>(`[data-widget-id="${id}"]`);
        const scroller = page.current, rect = state.current.layout.find(item => item.id === id);
        if (!cell || !scroller || !rect) return;
        const top = state.current.metrics.top + rect.y * (GRID_ROW_HEIGHT + state.current.metrics.gap) - 90;
        scroller.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        cell.dataset.new = '';
        setTimeout(() => { delete cell.dataset.new; }, 900);
      });
    },
  }), [page]);

  const landing = active && layout.find(item => item.id === active.id);
  return (
    <>
      <HomeLattice metrics={metrics} light={lightRef} inner={lightInnerRef} />
      <div
        ref={gridRef}
        className="wh-grid west-bento-grid"
        data-cols={cols}
        data-editing={editing || undefined}
        data-dragging={active ? '' : undefined}
        data-entering={entering || undefined}
        style={{ '--gap': `${gap}px`, '--cols': cols, '--row': `${GRID_ROW_HEIGHT}px`, height: rows * (GRID_ROW_HEIGHT + gap) - gap } as React.CSSProperties}
        onPointerDown={onPointerDown}
      >
        {landing && <div className="wh-landing" style={cellStyle(landing)} />}
        {cells.map((item, index) => {
          const isActive = active?.id === item.id;
          const rect = isActive ? active.rect : item;
          const unitW = cols === GRID_COLS || !column ? rect.w : Math.max(1, Math.min(GRID_COLS, Math.round((rect.w * (column + gap) - gap) / 96)));
          return (
            <HomeCell key={item.id} id={item.id} x={rect.x} y={rect.y} w={rect.w} h={rect.h} unitW={unitW} index={index}
              editing={editing} active={isActive} removable={cells.length > 1} onRemove={onRemove} onKey={onKey} />
          );
        })}
      </div>
      <p className="wh-sr" role="status">{message}</p>
    </>
  );
}
