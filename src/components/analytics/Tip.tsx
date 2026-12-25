import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface TipContent {
  title: string;
  /** The figure that matters. */
  value?: string;
  /** Beside the figure: "de 2 h" */
  of?: string;
  rows?: { label: string; value: string; color?: string }[];
  note?: string;
}
type Source = (index: number) => TipContent | null;
const Sources = createContext<Map<string, Source> | null>(null);

/** Marks with `data-tip="name:3"` show what `source(3)` returns. */
export function useTip(name: string, source: Source): void {
  const sources = useContext(Sources);
  useEffect(() => {
    sources?.set(name, source);
    return () => { sources?.delete(name); };
  }, [sources, name, source]);
}

type Shown = { content: TipContent; anchor: DOMRect } | null;

/** One tooltip for the whole page. It lives apart, so moving the pointer renders nothing else. */
export function TipArea({ children, ...props }: { children: ReactNode; className?: string }) {
  const sources = useMemo(() => new Map<string, Source>(), []);
  const show = useRef<(shown: Shown) => void>(() => {});
  const current = useRef<Element | null>(null);
  const open = (target: EventTarget | null) => {
    const mark = target instanceof Element ? target.closest('[data-tip]') : null;
    if (mark === current.current) return;
    current.current = mark;
    const [name, index] = mark?.getAttribute('data-tip')?.split(':') ?? [];
    const content = name ? sources.get(name)?.(Number(index)) : null;
    show.current(mark && content ? { content, anchor: (mark.querySelector('[data-anchor]') ?? mark).getBoundingClientRect() } : null);
  };
  return (
    <Sources.Provider value={sources}>
      <div {...props}
        onPointerOver={(event: PointerEvent) => open(event.target)}
        onPointerLeave={() => open(null)}
        onFocus={(event: FocusEvent) => { if (event.target.matches(':focus-visible')) open(event.target); }}
        onBlur={() => open(null)}>
        {children}
      </div>
      <TipLayer show={show} onHide={() => { current.current = null; }} />
    </Sources.Provider>
  );
}

function TipLayer({ show, onHide }: { show: { current: (shown: Shown) => void }; onHide: () => void }) {
  const [shown, setShown] = useState<Shown>(null);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { show.current = setShown; }, [show]);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !shown) return;
    const { anchor } = shown, { offsetWidth: width, offsetHeight: height } = element;
    const x = Math.max(8, Math.min(window.innerWidth - width - 8, anchor.left + anchor.width / 2 - width / 2));
    const above = anchor.top - height - 10;
    element.style.translate = `${Math.round(x)}px ${Math.round(above < 8 ? Math.min(anchor.bottom + 10, window.innerHeight - height - 8) : above)}px`;
  }, [shown]);
  useEffect(() => {
    if (!shown) return;
    const hide = () => { onHide(); setShown(null); };
    window.addEventListener('scroll', hide, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', hide, { capture: true });
  }, [shown, onHide]);
  if (!shown) return null;
  const { content } = shown;
  return createPortal(
    <div ref={box} className="an-tip" role="status">
      <span>{content.title}</span>
      {content.value && <strong>{content.value}{content.of && <small> {content.of}</small>}</strong>}
      {content.rows && content.rows.length > 0 && (
        <dl>
          {content.rows.map((row, index) => (
            <div key={index}>
              <dt>{row.color !== undefined && <i style={{ '--c': row.color || undefined } as CSSProperties} />}{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {content.note && <span>{content.note}</span>}
    </div>,
    document.body,
  );
}
