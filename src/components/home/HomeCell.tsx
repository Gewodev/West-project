import { memo, type CSSProperties, type KeyboardEvent } from 'react';
import { Minus } from 'lucide-react';
import { widgetMeta, type BentoWidgetId } from '../../lib/homeCatalog';
import ErrorBoundary from '../ErrorBoundary';
import { HOME_WIDGETS } from './registry';
import { WidgetCard } from './WidgetCard';

export interface CellRect { x: number; y: number; w: number; h: number }

/** Position and size as variables: CSS turns them into pixels, so a window resize renders nothing. */
export function cellStyle({ x, y, w, h }: CellRect, index?: number): CSSProperties {
  return { '--gx': x + 1, '--gy': y + 1, '--gw': w, '--gh': h, '--i': index } as CSSProperties;
}

/** The widget itself, at a size in 12-column units. */
export const WidgetBody = memo(function WidgetBody({ id, w, h }: { id: BentoWidgetId; w: number; h: number }) {
  const Widget = HOME_WIDGETS[id];
  const { title } = widgetMeta(id);
  return (
    <ErrorBoundary inline title={title}>
      {Widget ? <Widget w={w} h={h} /> : <WidgetCard title={title}>{null}</WidgetCard>}
    </ErrorBoundary>
  );
});

interface HomeCellProps extends CellRect {
  id: BentoWidgetId;
  /** Width the widget is told, in 12-column units. */
  unitW: number;
  index: number;
  editing: boolean;
  active: boolean;
  removable: boolean;
  onRemove: (id: BentoWidgetId) => void;
  onKey: (id: BentoWidgetId, event: KeyboardEvent) => void;
}

export const HomeCell = memo(function HomeCell({ id, x, y, w, h, unitW, index, editing, active, removable, onRemove, onKey }: HomeCellProps) {
  const { title } = widgetMeta(id);
  return (
    <article className="wh-cell" data-widget-id={id} data-widget-w={w} data-widget-h={h} data-active={active || undefined} style={cellStyle({ x, y, w, h }, index)}>
      <div className="wh-cell-body" inert={editing}><WidgetBody id={id} w={unitW} h={h} /></div>
      {editing && (
        <>
          <button type="button" className="unstyled-btn wh-cell-grab" onKeyDown={event => onKey(id, event)}
            aria-label={`${title}. Flechas para mover, Mayús y flechas para cambiar el tamaño, Suprimir para quitar.`} />
          {removable && (
            <button type="button" className="unstyled-btn wh-cell-remove" aria-label={`Quitar ${title}`} title="Quitar" onClick={() => onRemove(id)}>
              <Minus size={13} strokeWidth={2.6} />
            </button>
          )}
          <span className="wh-cell-size" aria-hidden="true"><svg viewBox="0 0 30 30"><path d="M26 4A22 22 0 0 1 4 26" /></svg></span>
        </>
      )}
    </article>
  );
});
