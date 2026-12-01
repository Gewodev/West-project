import { usePickerLayer } from '../../hooks/usePickerLayer';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';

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
        data-ui-control=""
        aria-label={ariaLabel}
        onClick={e => {
          e.stopPropagation();
          setOpen(o => !o);
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 7,
          height: compact ? 30 : 34,
          padding: compact ? '0 9px' : '0 11px',
          borderRadius: 8,
          border: open ? '1px solid var(--accent)' : '1px solid var(--line)',
          background: 'var(--surface-1)',
          color: label ? 'var(--ink)' : 'var(--ink-3)',
          fontSize: compact ? 12 : 12.5,
          fontWeight: label ? 540 : 450,
          cursor: 'pointer',
          transition: 'border-color 140ms ease, background 140ms ease',
          minWidth: compact ? 116 : 138,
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
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 16,
              height: 16,
              borderRadius: 4,
              color: 'var(--ink-3)',
            }}
          >
            <X size={11} />
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={popRef}
            popover="manual"
            data-west-picker=""
            data-ui-control=""
            onPointerDown={e => e.stopPropagation()}
            onMouseDown={e => e.stopPropagation()}
            onClick={e => e.stopPropagation()}
            style={{
              position: 'fixed', right: 'auto', bottom: 'auto', margin: 0, pointerEvents: 'auto',
              top: pos.top,
              left: pos.left,
              width: 264,
              zIndex: 100080,
              borderRadius: 12,
              background: 'var(--canvas)',
              border: '1px solid var(--line-strong)',
              boxShadow: '0 16px 40px rgba(0, 0, 0, 0.34)',
              padding: 10,
              fontFamily: 'var(--font-primary)',
              userSelect: 'none',
            }}
          >
            {/* Quick presets */}
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 9 }}>
              {[
                { label: 'Hoy', days: 0 },
                { label: 'Mañana', days: 1 },
                { label: '+3 días', days: 3 },
                { label: 'Próx. sem.', days: 7 },
              ].map(q => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => pickOffset(q.days)}
                  style={{
                    flex: '1 1 auto',
                    height: 24,
                    padding: '0 7px',
                    borderRadius: 6,
                    border: '1px solid var(--line)',
                    background: 'var(--surface-1)',
                    color: 'var(--ink-2)',
                    fontSize: 11,
                    fontWeight: 540,
                    cursor: 'pointer',
                  }}
                >
                  {q.label}
                </button>
              ))}
            </div>

            {/* Month header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 7, padding: '0 2px' }}>
              <button
                type="button"
                onClick={prevMonth}
                aria-label="Mes anterior"
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 7,
                  border: '1px solid var(--line-soft)',
                  background: 'var(--surface-1)',
                  color: 'var(--ink-2)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ChevronLeft size={14} />
              </button>
              <span style={{ fontSize: 12.5, fontWeight: 620, color: 'var(--ink)', letterSpacing: '-0.01em' }}>
                {MONTHS_ES[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                onClick={nextMonth}
                aria-label="Mes siguiente"
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 7,
                  border: '1px solid var(--line-soft)',
                  background: 'var(--surface-1)',
                  color: 'var(--ink-2)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ChevronRight size={14} />
              </button>
            </div>

            {/* Weekday labels */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, marginBottom: 4 }}>
              {DAYS_ES.map(d => (
                <div
                  key={d}
                  style={{
                    textAlign: 'center',
                    fontSize: 10.5,
                    fontWeight: 600,
                    color: 'var(--ink-3)',
                    padding: '2px 0',
                  }}
                >
                  {d}
                </div>
              ))}
            </div>

            {/* Days grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
              {calendarCells.map(cell => {
                const isSel = cell.iso === selectedIso;
                const isToday = cell.iso === todayIso;
                const isBeforeMin = Boolean(min && /^\d{4}-\d{2}-\d{2}/.test(min) && cell.iso < min.slice(0, 10));
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    disabled={isBeforeMin}
                    onClick={() => {
                      if (isBeforeMin) return;
                      onChange(cell.iso);
                      setOpen(false);
                    }}
                    style={{
                      height: 30,
                      borderRadius: 7,
                      border: isToday && !isSel ? '1px solid var(--accent)' : '1px solid transparent',
                      background: isSel ? 'var(--accent)' : 'transparent',
                      color: isSel
                        ? '#fff'
                        : cell.inMonth
                          ? 'var(--ink)'
                          : 'var(--ink-3)',
                      opacity: isBeforeMin ? 0.24 : cell.inMonth || isSel ? 1 : 0.42,
                      fontSize: 12,
                      fontWeight: isSel || isToday ? 650 : 480,
                      cursor: isBeforeMin ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Footer */}
            {allowClear && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, paddingTop: 7, borderTop: '1px solid var(--line-soft)' }}>
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--ink-3)',
                    fontSize: 11.5,
                    cursor: 'pointer',
                    padding: '2px 4px',
                  }}
                >
                  Sin fecha
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  style={{
                    background: 'var(--surface-1)',
                    border: '1px solid var(--line)',
                    borderRadius: 6,
                    color: 'var(--ink-2)',
                    fontSize: 11,
                    fontWeight: 560,
                    cursor: 'pointer',
                    padding: '3px 9px',
                  }}
                >
                  Cerrar
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
