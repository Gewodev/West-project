import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Columns3, LayoutGrid, MapPin, Minus, Plus, RotateCcw } from 'lucide-react';
import {
  GRID_COLS, HOME_PRESETS, applyHomeLayoutMode, placeWidget, tidyLayout, widgetMeta, withCustomLayout,
  type BentoDensity, type BentoWidgetId, type BentoWidgetItem, type DailyGoalWidgetStyle, type HeatmapMonths, type HomeBentoConfig, type HomeLayoutMode, type MusicWidgetStyle, type WidgetSize,
} from '../../lib/homeWidgets';
import { Segmented } from '../ui/kit';
import { useHomeConfig } from './HomeConfig';

/** Floating panel kept inside the window. Closes with Escape or a press outside. */
export function Floating({ x, y, align = 'start', label, className = '', onClose, children }: {
  x: number; y: number; align?: 'start' | 'end'; label: string; className?: string; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const place = () => {
      const { offsetWidth: width, offsetHeight: height, style } = element;
      const left = align === 'end' ? x - width : x;
      style.left = `${Math.max(10, Math.min(left, window.innerWidth - width - 10))}px`;
      style.top = `${Math.max(10, Math.min(y, window.innerHeight - height - 10))}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
  }, [x, y, align]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const onDown = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) close.current(); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); close.current(); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = [...(ref.current?.querySelectorAll<HTMLElement>('.w-menu-item:not(:disabled)') ?? [])];
      const at = items.indexOf(document.activeElement as HTMLElement);
      if (!items.length) return;
      event.preventDefault();
      items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', () => close.current(), { once: true });
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      if (before?.isConnected && (document.activeElement === document.body || !document.activeElement)) before.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<div ref={ref} role="dialog" aria-label={label} className={`w-pop wh-float ${className}`}>{children}</div>, document.body);
}

/** Small drawing of a layout, to scale. */
function LayoutMap({ widgets }: { widgets: readonly (readonly [number, number, number, number])[] }) {
  const maxY = Math.min(13, Math.max(9, ...widgets.map(([, y, , h]) => y + h)));
  const rowUnit = 34 / maxY;
  return (
    <svg className="wh-map" viewBox="0 0 48 34" aria-hidden="true">
      {widgets.filter(([, y]) => y < maxY).map(([x, y, w, h], index) => (
        <rect key={index} x={x * 4 + .6} y={y * rowUnit + .5} width={w * 4 - 1.2} height={Math.max(1.2, Math.min(h, maxY - y) * rowUnit - 1)} rx={1.6} />
      ))}
    </svg>
  );
}
const boxes = (items: BentoWidgetItem[] = []) => items.filter(item => item.enabled).map(item => [item.x, item.y, item.w, item.h] as const);

const DENSITIES: { value: BentoDensity; label: string }[] = [
  { value: 'tight', label: 'Junta' },
  { value: 'balanced', label: 'Media' },
  { value: 'airy', label: 'Amplia' },
];

export function LayoutMenu({ x, y, onClose }: { x: number; y: number; onClose: () => void }) {
  const { config, update } = useHomeConfig();
  const mode = config.layoutMode ?? 'custom';
  const choose = (next: HomeLayoutMode) => update(current => applyHomeLayoutMode(current, next));
  const custom = config.layoutMode === 'custom' ? config.widgets : config.customWidgets;
  return (
    <Floating x={x} y={y} align="end" label="Diseño de Inicio" className="wh-layouts" onClose={onClose}>
      <div className="wh-layout-list">
        {HOME_PRESETS.map(preset => (
          <button key={preset.id} type="button" className="unstyled-btn w-menu-item" aria-pressed={mode === preset.id} onClick={() => choose(preset.id)}>
            <LayoutMap widgets={Object.values(preset.layout)} />
            <span><b>{preset.title}</b><small>{preset.description}</small></span>
            {mode === preset.id && <Check size={15} />}
          </button>
        ))}
        {custom?.length ? (
          <button type="button" className="unstyled-btn w-menu-item" aria-pressed={mode === 'custom'} onClick={() => choose('custom')}>
            <LayoutMap widgets={boxes(custom)} />
            <span><b>El tuyo</b><small>Tu última distribución hecha a mano.</small></span>
            {mode === 'custom' && <Check size={15} />}
          </button>
        ) : null}
      </div>
      <div className="w-menu-sep" />
      <div className="wh-field">
        <span>Separación</span>
        <Segmented label="Separación entre widgets" size="sm" options={DENSITIES} value={config.density} onChange={density => update(current => ({ ...current, density }))} />
      </div>
      {mode === 'custom' && (
        <button type="button" className="unstyled-btn w-menu-item" onClick={() => update(current => withCustomLayout(current, tidyLayout(current.widgets)))}>
          <Columns3 size={15} /><span>Rellenar los huecos</span>
        </button>
      )}
    </Floating>
  );
}

const SIZE_NAMES: Record<WidgetSize, string> = { S: 'Pequeño', M: 'Mediano', L: 'Grande' };

/** Options that belong to one widget. */
function WidgetOptions({ id, config, set }: { id: BentoWidgetId; config: HomeBentoConfig; set: (change: Partial<HomeBentoConfig>) => void }) {
  if (id === 'musica_reciente') {
    const value: MusicWidgetStyle = config.musicWidgetStyle === 'carrusel' ? 'carrusel' : 'reproductor';
    return <Field label="Estilo"><Segmented label="Estilo de música" size="sm" value={value} onChange={musicWidgetStyle => set({ musicWidgetStyle })}
      options={[{ value: 'reproductor', label: 'Portada' }, { value: 'carrusel', label: 'Varias' }]} /></Field>;
  }
  if (id === 'meta_diaria') {
    return <Field label="Estilo"><Segmented label="Estilo de la meta" size="sm" value={config.dailyGoalWidgetStyle ?? 'minimal'} onChange={(dailyGoalWidgetStyle: DailyGoalWidgetStyle) => set({ dailyGoalWidgetStyle })}
      options={[{ value: 'anillo', label: 'Anillo' }, { value: 'barra', label: 'Barra' }, { value: 'minimal', label: 'Número' }]} /></Field>;
  }
  if (id === 'constancia') {
    return <Field label="Meses"><Segmented label="Meses de actividad" size="sm" value={config.heatmapMonths ?? 6} onChange={(heatmapMonths: HeatmapMonths) => set({ heatmapMonths })}
      options={[{ value: 2, label: '2' }, { value: 4, label: '4' }, { value: 6, label: '6' }]} /></Field>;
  }
  return null;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="wh-field"><span>{label}</span>{children}</div>;
}

export function HomeContextMenu({ x, y, id, editing, onClose, onEdit, onAdd, onRemove, onSettings }: {
  x: number; y: number; id?: BentoWidgetId; editing: boolean;
  onClose: () => void; onEdit: () => void; onAdd: () => void; onRemove: (id: BentoWidgetId) => void; onSettings: () => void;
}) {
  const { config, update } = useHomeConfig();
  const item = id && config.widgets.find(widget => widget.id === id);
  const meta = id && widgetMeta(id);
  const size = item && meta && (Object.keys(meta.sizes) as WidgetSize[]).find(key => meta.sizes[key][0] === item.w && meta.sizes[key][1] === item.h);
  const [, rerender] = useState(0);
  const run = (action: () => void) => () => { onClose(); action(); };
  return (
    <Floating x={x} y={y} label={meta ? `Opciones de ${meta.title}` : 'Opciones de Inicio'} className="wh-menu" onClose={onClose}>
      {item && meta && (
        <>
          <Field label={meta.title}>
            <Segmented label={`Tamaño de ${meta.title}`} size="sm" value={size ?? ''} options={(['S', 'M', 'L'] as const).map(value => ({ value: value as WidgetSize | '', label: value, title: SIZE_NAMES[value] }))}
              onChange={value => {
                if (!value) return;
                const [w, h] = meta.sizes[value];
                update(current => {
                  const now = current.widgets.find(widget => widget.id === item.id)!;
                  return withCustomLayout(current, placeWidget(current.widgets, item.id, { x: Math.min(now.x, GRID_COLS - w), y: now.y, w, h }));
                });
                rerender(value => value + 1);
              }} />
          </Field>
          <WidgetOptions id={item.id} config={config} set={change => update(current => ({ ...current, ...change }))} />
          {item.id === 'clima_hora' && <button type="button" className="unstyled-btn w-menu-item" onClick={run(onSettings)}><MapPin size={15} /><span>Cambiar ciudad</span></button>}
          <div className="w-menu-sep" />
        </>
      )}
      {!editing && <button type="button" className="unstyled-btn w-menu-item" onClick={run(onEdit)}><LayoutGrid size={15} /><span>Personalizar Inicio</span></button>}
      <button type="button" className="unstyled-btn w-menu-item" onClick={run(onAdd)}><Plus size={15} /><span>Añadir un widget</span></button>
      {!item && config.layoutMode !== 'balanced' && (
        <button type="button" className="unstyled-btn w-menu-item" onClick={run(() => update(current => applyHomeLayoutMode(current, 'balanced')))}><RotateCcw size={15} /><span>Volver al diseño original</span></button>
      )}
      {item && <button type="button" className="unstyled-btn w-menu-item" data-tone="danger" onClick={run(() => onRemove(item.id))}><Minus size={15} /><span>Quitar de Inicio</span></button>}
    </Floating>
  );
}
