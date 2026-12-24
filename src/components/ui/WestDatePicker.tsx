import { usePickerLayer } from '../../hooks/usePickerLayer';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Button, IconButton } from './kit';

export interface WestDatePickerProps {
  value: string; // 'YYYY-MM-DD' or ''
  onChange: (next: string) => void;
  min?: string;
  placeholder?: string;
  allowClear?: boolean;
  compact?: boolean;
  style?: React.CSSProperties;
  ariaLabel?: string;
}

const MONTHS_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const DAYS_ES = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseIsoDate(s?: string): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  const dt = new Date(y, m - 1, d);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function formatDisplayDate(s?: string): string {
  const dt = parseIsoDate(s);
  if (!dt) return '';
  const today = new Date();
  const todayIso = toIsoDate(today);
  const tom = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const tomIso = toIsoDate(tom);
  const iso = toIsoDate(dt);
  if (iso === todayIso) return 'Hoy';
  if (iso === tomIso) return 'Mañana';
  const sameYear = dt.getFullYear() === today.getFullYear();
  return sameYear
    ? `${dt.getDate()} ${MONTHS_ES[dt.getMonth()].slice(0, 3).toLowerCase()}`
    : `${dt.getDate()} ${MONTHS_ES[dt.getMonth()].slice(0, 3).toLowerCase()} ${dt.getFullYear()}`;
}

export default function WestDatePicker({
  value,
  onChange,
  min,
  placeholder = 'Sin fecha',
  allowClear = true,
  compact = false,
  style,
  ariaLabel = 'Seleccionar fecha',
}: WestDatePickerProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const parsed = useMemo(() => parseIsoDate(value), [value]);
  const [viewYear, setViewYear] = useState(() => (parsed || new Date()).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => (parsed || new Date()).getMonth());

  useEffect(() => {
    if (open) {
      const base = parseIsoDate(value) || new Date();
      setViewYear(base.getFullYear());
      setViewMonth(base.getMonth());
    }
  }, [open, value]);

  usePickerLayer(popRef, open);
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const popW = 264;
    const popH = 318;
    const margin = 10;
    let left = rect.left;
    if (left + popW > window.innerWidth - margin) {
      left = Math.max(margin, rect.right - popW);
    }
    let top = rect.bottom + 6;
    if (top + popH > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - popH - 6);
    }
    setPos({ top, left });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const calendarCells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const startOffset = (first.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevDays = new Date(viewYear, viewMonth, 0).getDate();
    const cells: { iso: string; day: number; inMonth: boolean }[] = [];
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = prevDays - i;
      const dt = new Date(viewYear, viewMonth - 1, d);
      cells.push({ iso: toIsoDate(dt), day: d, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ iso: toIsoDate(new Date(viewYear, viewMonth, d)), day: d, inMonth: true });
    }
    while (cells.length < 42) {
      const d = cells.length - (startOffset + daysInMonth) + 1;
      const dt = new Date(viewYear, viewMonth + 1, d);
      cells.push({ iso: toIsoDate(dt), day: d, inMonth: false });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const todayIso = toIsoDate(new Date());
  const selectedIso = parsed ? toIsoDate(parsed) : '';

  const pickOffset = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    onChange(toIsoDate(d));
    setOpen(false);
  };

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(y => y - 1);
    } else {
      setViewMonth(m => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(y => y + 1);
    } else {
      setViewMonth(m => m + 1);
    }
  };

  const label = formatDisplayDate(value);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        onClick={e => {
          e.stopPropagation();
          setOpen(o => !o);
        }}
        className="unstyled-btn input-base west-date-trigger"
        aria-expanded={open}
        style={{
          height: compact ? 30 : 34,
          minHeight: compact ? 30 : 34,
          minWidth: compact ? 116 : 138,
          color: label ? 'var(--ink)' : 'var(--ink-3)',
          ...style,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <Calendar size={13} style={{ color: label ? 'var(--accent)' : 'var(--ink-3)', flexShrink: 0 }} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {label || placeholder}
          </span>
        </span>
        {allowClear && label && (
          <span
            role="button"
            tabIndex={-1}
            title="Quitar fecha"
            onClick={e => {
              e.stopPropagation();
              onChange('');
            }}
            className="west-date-clear"
          >
            <X size={12} />
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={popRef}
            popover="manual"
            data-west-picker=""
            onPointerDown={e => e.stopPropagation()}
            onMouseDown={e => e.stopPropagation()}
            onClick={e => e.stopPropagation()}
            className="w-pop west-date-panel"
            style={{ top: pos.top, left: pos.left }}
          >
            <div className="w-chips">
              {[
                { label: 'Hoy', days: 0 },
                { label: 'Mañana', days: 1 },
                { label: '+3 días', days: 3 },
                { label: '+7 días', days: 7 },
              ].map(q => (
                <button key={q.label} type="button" className="unstyled-btn" onClick={() => pickOffset(q.days)}>{q.label}</button>
              ))}
            </div>

            <div className="west-date-head">
              <IconButton label="Mes anterior" variant="ghost" size={28} onClick={prevMonth}><ChevronLeft size={16} /></IconButton>
              <strong>{MONTHS_ES[viewMonth]} {viewYear}</strong>
              <IconButton label="Mes siguiente" variant="ghost" size={28} onClick={nextMonth}><ChevronRight size={16} /></IconButton>
            </div>

            <div className="w-cal">
              {DAYS_ES.map((d, index) => <span key={index}>{d}</span>)}
              {calendarCells.map(cell => (
                <button
                  key={cell.iso}
                  type="button"
                  className="unstyled-btn"
                  aria-pressed={cell.iso === selectedIso}
                  data-today={cell.iso === todayIso || undefined}
                  data-outside={!cell.inMonth || undefined}
                  disabled={Boolean(min && /^\d{4}-\d{2}-\d{2}/.test(min) && cell.iso < min.slice(0, 10))}
                  onClick={() => {
                    onChange(cell.iso);
                    setOpen(false);
                  }}
                >
                  {cell.day}
                </button>
              ))}
            </div>

            {allowClear && (
              <div className="west-date-foot">
                <Button variant="ghost" size="sm" onClick={() => { onChange(''); setOpen(false); }}>Sin fecha</Button>
                <Button size="sm" onClick={() => setOpen(false)}>Cerrar</Button>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
