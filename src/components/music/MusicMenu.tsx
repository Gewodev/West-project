import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

/** Closes a floating menu with Escape or a press outside, and returns the focus to its button. */
export function useMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        root.current?.querySelector<HTMLElement>('button')?.focus();
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = [...(root.current?.querySelectorAll<HTMLElement>('.w-menu-item:not(:disabled)') || [])];
      if (!items.length) return;
      event.preventDefault();
      const now = items.indexOf(document.activeElement as HTMLElement);
      items[(now + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', keys, true);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', keys, true);
    };
  }, [open]);
  return { open, setOpen, root };
}

export interface MusicOption { value: string; label: string; count?: number }

/** A filter that names its own choice. Long lists get a search field. */
export function MusicSelect({ label, value, options, icon, active, onChange }: {
  label: string;
  value: string;
  options: MusicOption[];
  icon?: ReactNode;
  active?: boolean;
  onChange: (next: string) => void;
}) {
  const { open, setOpen, root } = useMenu();
  const [search, setSearch] = useState('');
  useEffect(() => { if (!open) setSearch(''); }, [open]);
  const current = options.find(option => option.value === value) || options[0];
  const shown = useMemo(() => {
    const wanted = search.trim().toLocaleLowerCase();
    return wanted ? options.filter(option => option.label.toLocaleLowerCase().includes(wanted)) : options;
  }, [options, search]);
  return (
    <div ref={root} className="msc-select">
      <button type="button" className="unstyled-btn msc-chip" data-active={active || undefined} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${current?.label || ''}`} onClick={() => setOpen(!open)}>
        {icon}<span>{current?.label || label}</span><ChevronDown size={13} />
      </button>
      {open && (
        <div className="w-pop msc-pop">
          {options.length > 8 && (
            <label className="msc-pop-search"><Search size={14} /><input type="text" autoFocus placeholder="Buscar" aria-label={`Buscar en ${label.toLowerCase()}`} value={search} onChange={event => setSearch(event.target.value)} /></label>
          )}
          <div role="listbox" aria-label={label} className="msc-pop-list">
            {shown.slice(0, 300).map(option => (
              <button key={option.value} type="button" role="option" aria-selected={option.value === value} className="unstyled-btn w-menu-item" onClick={() => { onChange(option.value); setOpen(false); }}>
                <span>{option.label}</span>
                {option.count !== undefined && <small>{option.count.toLocaleString('es')}</small>}
                <Check size={15} style={{ visibility: option.value === value ? 'visible' : 'hidden' }} />
              </button>
            ))}
            {!shown.length && <p className="msc-pop-empty">Sin resultados</p>}
          </div>
        </div>
      )}
    </div>
  );
}
