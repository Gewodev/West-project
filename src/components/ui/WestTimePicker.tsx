import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Clock } from 'lucide-react';
import { usePickerLayer } from '../../hooks/usePickerLayer';
import { fmtClock, useAppSelector } from '../../store/AppContext';
import { Button, Wheel, WheelColumn } from './kit';
import './west-time-picker.css';

export interface WestTimePickerProps {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  compact?: boolean;
  allowClear?: boolean;
  style?: CSSProperties;
}

const pad = (n: number) => String(n).padStart(2, '0');
const minutes = Array.from({ length: 60 }, (_, value) => ({ value, label: pad(value) }));
const periods = [{ value: 0, label: 'AM' }, { value: 12, label: 'PM' }];
const time = (h: number, m: number) => pad(h) + ':' + pad(m);

function parseTime(raw: string): string | null {
  const normalized = raw.trim().replace(/^(\d{1,2})\s*(AM|PM)$/i, '$1:00 $2');
  const match = normalized.match(/^(\d{1,2}):?(\d{2})\s*(AM|PM)?$/i);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const period = match[3]?.toUpperCase();
  if (minute > 59 || (period ? hour < 1 || hour > 12 : hour > 23)) return null;
  return time(period ? hour % 12 + (period === 'PM' ? 12 : 0) : hour, minute);
}

export default function WestTimePicker({
  id, value, onChange, ariaLabel = 'Seleccionar hora', placeholder = 'Sin hora',
  compact = false, allowClear = false, style,
}: WestTimePickerProps) {
  const format = useAppSelector(state => state.settings.timeFormat) || '24h';
  const is12h = format === '12h';
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const dialogId = useId();
  const [open, setOpen] = useState(false);
  const canonical = parseTime(value);
  const [draft, setDraft] = useState(canonical ?? '08:00');
  const [text, setText] = useState('');
  const [error, setError] = useState(false);
  const [hour, minute] = draft.split(':').map(Number);
  const period = hour >= 12 ? 12 : 0;
  const hours = useMemo(() => Array.from({ length: is12h ? 12 : 24 }, (_, i) => {
    const value = is12h ? period + i : i;
    const label = is12h ? String(i || 12) : pad(i);
    return { value, label, ariaLabel: is12h ? `${label} ${period ? 'PM' : 'AM'}` : undefined };
  }), [is12h, period]);

  const close = (restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  };

  const select = (next: string) => {
    setDraft(next);
    setText(fmtClock(next, format));
    setError(false);
  };

  const apply = () => {
    const next = parseTime(text);
    if (!next) {
      if (allowClear && !text.trim()) {
        onChange('');
        close();
        return;
      }
      setError(true);
      input.current?.focus({ preventScroll: true });
      return;
    }
    if (next !== canonical) onChange(next);
    close();
  };

  usePickerLayer(popover, open);
  useLayoutEffect(() => {
    const panel = popover.current;
    const anchor = trigger.current;
    if (!open || !panel || !anchor) return;
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = panel;
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
      const below = rect.bottom + 6;
      const above = rect.top - height - 6;
      panel.style.left = Math.max(8, left) + 'px';
      const top = below + height <= window.innerHeight - 8 ? below : above;
      panel.style.top = Math.max(8, Math.min(top, window.innerHeight - height - 8)) + 'px';
    };
    position();
    const resize = new ResizeObserver(position);
    resize.observe(panel);
    window.addEventListener('resize', position);
    const positionOnScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !panel.contains(event.target)) position();
    };
    window.addEventListener('scroll', positionOnScroll, true);
    input.current?.focus({ preventScroll: true });
    return () => {
      resize.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', positionOnScroll, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!trigger.current?.contains(target) && !popover.current?.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  return (
    <>
      <button
        id={id} ref={trigger} type="button" aria-label={ariaLabel} aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? dialogId : undefined}
        className="input-base west-time-trigger" data-compact={compact} style={style}
        onClick={() => {
          if (open) close();
          else {
            select(canonical ?? '08:00');
            setOpen(true);
          }
        }}
      >
        <span>{canonical ? fmtClock(canonical, format) : allowClear ? placeholder : fmtClock('08:00', format)}</span>
        <Clock size={compact ? 12 : 14} aria-hidden="true" />
      </button>
      {open && createPortal(
        <div
          id={dialogId} ref={popover} data-west-picker="" popover="manual" role="dialog" aria-label={ariaLabel}
          className="w-pop west-time-panel" onPointerDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()} onKeyDown={event => {
            event.stopPropagation();
            if (event.key !== 'Tab') return;
            const fields = event.currentTarget.querySelectorAll<HTMLElement>('input,button:not(:disabled):not([tabindex="-1"])');
            const first = fields[0];
            const last = fields[fields.length - 1];
            if ((event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
              event.preventDefault();
              (event.shiftKey ? last : first).focus();
            }
          }}
        >
          <div className="west-time-entry">
            <input
              ref={input} type="text" aria-label="Escribir hora" aria-invalid={error}
              aria-describedby={error ? dialogId + '-error' : undefined}
              value={text} placeholder={is12h ? '2:30 PM' : 'HH:MM'}
              onChange={event => {
                setText(event.target.value);
                setError(false);
                const parsed = parseTime(event.target.value);
                if (parsed) setDraft(parsed);
              }}
              onKeyDown={event => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                apply();
              }}
            />
            <Button variant="primary" onClick={apply}>Aplicar hora</Button>
          </div>
          {error && <span id={dialogId + '-error'} role="alert">Escribe una hora válida en el formato {is12h ? '2:30 PM' : 'HH:MM'}.</span>}
          <Wheel className="west-time-wheel">
            <WheelColumn label="Horas" items={hours} value={hour} onChange={next => select(time(next, minute))} />
            <span className="w-wheel-sep" aria-hidden="true">:</span>
            <WheelColumn label="Minutos" items={minutes} value={minute} onChange={next => select(time(hour, next))} />
            {is12h && <WheelColumn label="Período" items={periods} value={period} onChange={next => select(time(hour % 12 + next, minute))} />}
          </Wheel>
          {allowClear && canonical && (
            <Button variant="ghost" size="sm" className="west-time-clear" onClick={() => { onChange(''); close(); }}>Quitar hora</Button>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
