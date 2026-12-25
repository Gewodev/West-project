import { memo, useDeferredValue, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, Search, X } from 'lucide-react';
import { BENTO_WIDGET_CATALOG, GRID_ROW_HEIGHT, WIDGET_GROUPS, type BentoWidgetCatalogEntry, type BentoWidgetId, type WidgetGroup } from '../../lib/homeCatalog';
import { IconButton, Segmented } from '../ui/kit';
import { WidgetBody } from './HomeCell';
import { useHomeConfig } from './HomeConfig';

const COLUMN = 92, GAP = 15, BOX_W = 226, BOX_H = 148;
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The real widget, drawn small. It mounts when it comes into view. */
const Preview = memo(function Preview({ entry }: { entry: BentoWidgetCatalogEntry }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([box]) => {
      if (!box.isIntersecting) return;
      setNear(true);
      observer.disconnect();
    }, { rootMargin: '120px' });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const [w, h] = entry.sizes.M;
  const width = w * (COLUMN + GAP) - GAP, height = h * (GRID_ROW_HEIGHT + GAP) - GAP;
  const scale = Math.min(.8, (BOX_W - 28) / width, (BOX_H - 28) / height);
  return (
    <div ref={ref} className="wh-preview" inert>
      {near && <div className="wh-preview-cell" style={{ width, height, scale }}><WidgetBody id={entry.id} w={w} h={h} /></div>}
    </div>
  );
});

export function HomeGallery({ left, onAdd, onRemove, onClose }: { left: number; onAdd: (id: BentoWidgetId) => void; onRemove: (id: BentoWidgetId) => void; onClose: () => void }) {
  const { config } = useHomeConfig();
  const [group, setGroup] = useState<WidgetGroup | 'todos'>('todos');
  const [query, setQuery] = useState('');
  const text = plain(useDeferredValue(query).trim());
  const on = new Set(config.widgets.filter(widget => widget.enabled).map(widget => widget.id));
  const found = BENTO_WIDGET_CATALOG.filter(entry => (text ? plain(`${entry.title} ${entry.description}`).includes(text) : group === 'todos' || entry.group === group));

  return createPortal(
    <section className="wh-gallery" role="dialog" aria-label="Añadir widgets" style={{ left }}>
      <header>
        <label className="wh-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar un widget" aria-label="Buscar un widget" autoFocus />
        </label>
        <Segmented label="Grupo" value={group} onChange={setGroup}
          options={[{ value: 'todos', label: 'Todos' }, ...(Object.keys(WIDGET_GROUPS) as WidgetGroup[]).map(value => ({ value, label: WIDGET_GROUPS[value] }))]} />
        <IconButton label="Cerrar" variant="ghost" onClick={onClose}><X size={17} /></IconButton>
      </header>
      <ul className="custom-scroll">
        {found.map(entry => {
          const added = on.has(entry.id);
          return (
            <li key={entry.id} className="wh-pick">
              <Preview entry={entry} />
              <div className="wh-gallery-text"><b>{entry.title}</b><small>{entry.description}</small></div>
              <button type="button" className="unstyled-btn" aria-pressed={added} aria-label={`${added ? 'Quitar' : 'Añadir'} ${entry.title}`} onClick={() => (added ? onRemove(entry.id) : onAdd(entry.id))}>
                <i className="wh-gallery-mark" aria-hidden="true">{added ? <Check size={14} strokeWidth={2.6} /> : <Plus size={14} strokeWidth={2.4} />}</i>
              </button>
            </li>
          );
        })}
        {!found.length && <li className="wh-gallery-none">No hay widgets con «{query.trim()}».</li>}
      </ul>
    </section>,
    document.body,
  );
}
