import { usePickerLayer } from '../../hooks/usePickerLayer';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface WestSelectOption {
  value: string;
  label: string;
  color?: string;
  description?: string;
  disabled?: boolean;
}

export interface WestSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: WestSelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  compact?: boolean;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export default function WestSelect({
  id,
  value,
  onChange,
  options,
  placeholder = 'Seleccionar…',
  ariaLabel = 'Seleccionar opción',
  compact = false,
  disabled = false,
  className,
  style,
}: WestSelectProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number>(-1);
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 180,
  });

  usePickerLayer(popRef, open);
  const selected = options.find(o => o.value === value) || null;

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const updatePos = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const menuW = Math.min(Math.max(rect.width, 196), window.innerWidth - 20);
      const estH = Math.min(280, options.length * 34 + 14);
      const margin = 10;
      let left = rect.left;
      if (left + menuW > window.innerWidth - margin) {
        left = Math.max(margin, rect.right - menuW);
      }
      let top = rect.bottom + 5;
      if (top + estH > window.innerHeight - margin) {
        top = Math.max(margin, rect.top - estH - 5);
      }
      setPos({ top, left, width: menuW });
    };
    updatePos();
    const selIdx = options.findIndex(o => o.value === value);
    setHoveredIdx(selIdx >= 0 ? selIdx : 0);
    window.addEventListener('resize', updatePos, { passive: true });
    return () => window.removeEventListener('resize', updatePos);
  }, [open, options.length, value]);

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
        triggerRef.current?.focus();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setHoveredIdx(idx => Math.min(options.length - 1, idx + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setHoveredIdx(idx => Math.max(0, idx - 1));
      } else if (e.key === 'Enter' || e.key === ' ') {
        const cur = options[hoveredIdx];
        if (cur && !cur.disabled) {
          e.preventDefault();
          e.stopPropagation();
          onChange(cur.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, options, hoveredIdx, onChange]);

  return (
    <>
      <button
        id={id}
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen(v => !v);
        }}
        className={`input-base west-select-trigger${className ? ` ${className}` : ''}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          height: compact ? 30 : 34,
          minHeight: compact ? 30 : 34,
          minWidth: compact ? 110 : 148,
          padding: compact ? '0 9px' : '0 10px',
          fontSize: compact ? 11.5 : 12.5,
          color: 'var(--ink, var(--text-primary))',
          background: 'var(--surface-1, var(--bg-elevated))',
          border: open ? '1px solid var(--accent)' : '1px solid var(--line, var(--border-default))',
          borderRadius: 8,
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.55 : 1,
          textAlign: 'left',
          boxSizing: 'border-box',
          ...style,
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
            minWidth: 0,
            flex: 1,
            overflow: 'hidden',
          }}
        >
          {selected?.color && (
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: selected.color,
                flexShrink: 0,
              }}
            />
          )}
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              color: selected ? 'var(--ink, var(--text-primary))' : 'var(--ink-3, var(--text-tertiary))',
            }}
          >
            {selected ? selected.label : placeholder}
          </span>
        </span>
        <ChevronDown
          size={13}
          style={{
            color: open ? 'var(--accent)' : 'var(--ink-3, var(--text-tertiary))',
            flexShrink: 0,
            transform: open ? 'rotate(180deg)' : 'none',
            transition: 'transform 140ms ease',
          }}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            popover="manual"
            data-west-picker=""
            role="listbox"
            aria-label={ariaLabel}
            onMouseDown={e => e.stopPropagation()}
            onClick={e => e.stopPropagation()}
            className="no-scrollbar"
            style={{
              position: 'fixed', right: 'auto', bottom: 'auto', margin: 0, pointerEvents: 'auto',
              top: pos.top,
              left: pos.left,
              minWidth: pos.width,
              maxWidth: Math.min(360, window.innerWidth - 20),
              maxHeight: 280,
              overflowY: 'auto',
              zIndex: 100090,
              background: 'var(--bg-elevated-raw, var(--canvas, #141418))',
              border: '1px solid var(--line-strong, rgba(255,255,255,0.16))',
              borderRadius: 11,
              boxShadow: '0 20px 54px rgba(0,0,0,0.52), 0 0 0 1px rgba(255,255,255,0.05)',
              padding: 5,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            {options.map((opt, idx) => {
              const active = opt.value === value;
              const hovered = idx === hoveredIdx;
              return (
                <button
                  key={`${opt.value || '__empty__'}-${idx}`}
                  type="button"
                  role="option"
                  disabled={opt.disabled}
                  aria-selected={active}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onClick={() => {
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    width: '100%',
                    padding: '7px 9px',
                    borderRadius: 7,
                    border: 'none',
                    background: active
                      ? 'color-mix(in srgb, var(--accent) 16%, transparent)'
                      : hovered
                        ? 'color-mix(in srgb, var(--ink) 7%, transparent)'
                        : 'transparent',
                    color: active
                      ? 'var(--ink, var(--text-primary))'
                      : hovered
                        ? 'var(--ink, var(--text-primary))'
                        : 'var(--ink-2, var(--text-secondary))',
                    fontSize: 12,
                    fontWeight: active ? 600 : 480,
                    cursor: opt.disabled ? 'not-allowed' : 'pointer',
                    opacity: opt.disabled ? 0.45 : 1,
                    textAlign: 'left',
                    transition: 'background-color 100ms ease',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                    {opt.color && (
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: opt.color,
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {opt.label}
                    </span>
                  </span>
                  {active && <Check size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
