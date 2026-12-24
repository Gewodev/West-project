import { memo, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUp, X } from 'lucide-react';
import { IconButton } from '../../../ui/kit';
import { useToday } from '../../data/clock';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';
import { Check, useRowMotion } from './shared';

interface FocusItem { id: string; text: string; done: boolean }
const storageKey = (day: string) => `west_home_top3_${day}`;

function read(day: string): FocusItem[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(day)) || '[]');
    return Array.isArray(saved) ? saved.filter(item => item && typeof item.text === 'string').slice(0, 3) : [];
  } catch { return []; }
}

/** The three priorities of a day, saved under its date. */
function useTop3() {
  const today = useToday();
  const [changed, setChanged] = useState<{ day: string; items: FocusItem[] } | null>(null);
  const saved = useMemo(() => read(today), [today]);
  const items = changed?.day === today ? changed.items : saved;
  const save = (next: FocusItem[]) => {
    setChanged({ day: today, items: next });
    try { localStorage.setItem(storageKey(today), JSON.stringify(next)); } catch { /* Storage is full or blocked: it stays for this session. */ }
  };
  return { items, save };
}

/** Text that edits in place. An empty value restores the old one, or removes it with `onEmpty`. */
function LineInput({ value, label, placeholder, onSave, onEmpty }: { value: string; label: string; placeholder?: string; onSave: (text: string) => void; onEmpty?: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const text = draft?.trim();
    if (draft != null && text !== value) { if (text) onSave(text); else onEmpty?.(); }
    setDraft(null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') { event.preventDefault(); commit(); }
    if (event.key === 'Escape') { event.stopPropagation(); setDraft(null); event.currentTarget.blur(); }
  };
  return (
    <input className="wa-line-input" value={draft ?? value} aria-label={label} placeholder={placeholder} title={value || undefined} maxLength={160}
      onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={onKeyDown} />
  );
}

export const Enfoque = memo(function Enfoque(_: WidgetProps) {
  const ref = useRef<HTMLOListElement>(null);
  const { items, save } = useTop3();
  useRowMotion(ref, items.map(item => item.id).join());
  const done = items.filter(item => item.done).length;
  const patch = (id: string, change: Partial<FocusItem>) => save(items.map(item => (item.id === id ? { ...item, ...change } : item)));
  const raise = (index: number) => { const next = [...items]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; save(next); };

  return (
    <WidgetCard title="Enfoque del día" className="wa-focus" aside={items.length > 0 && (done === items.length ? 'Listo por hoy' : `${done} de ${items.length}`)}>
      <ol ref={ref} aria-label="Tres prioridades de hoy">
        {items.map((item, index) => (
          <li key={item.id} data-row={item.id} data-done={item.done || undefined}>
            <Check checked={item.done} label={`Marcar ${item.text}`} onChange={() => patch(item.id, { done: !item.done })} />
            <LineInput value={item.text} label={`Prioridad ${index + 1}`} onSave={text => patch(item.id, { text })} onEmpty={() => save(items.filter(other => other.id !== item.id))} />
            <span className="wa-focus-tools">
              {index > 0 && <IconButton label="Subir prioridad" variant="ghost" size={26} onClick={() => raise(index)}><ArrowUp size={14} aria-hidden="true" /></IconButton>}
              <IconButton label="Quitar prioridad" variant="ghost" size={26} onClick={() => save(items.filter(other => other.id !== item.id))}><X size={14} aria-hidden="true" /></IconButton>
            </span>
          </li>
        ))}
        {Array.from({ length: 3 - items.length }, (_unused, index) => {
          const place = items.length + index + 1;
          return (
            <li key={`empty-${place}`} data-empty="">
              <span className="wa-focus-number" aria-hidden="true">{place}</span>
              {index === 0 && (
                <LineInput value="" label={`Añadir prioridad ${place}`} placeholder={items.length ? 'Añadir otra' : '¿Qué es lo más importante hoy?'}
                  onSave={text => save([...items, { id: `f3-${Date.now()}`, text, done: false }])} />
              )}
            </li>
          );
        })}
      </ol>
    </WidgetCard>
  );
});
