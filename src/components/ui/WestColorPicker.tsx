import { usePickerLayer } from '../../hooks/usePickerLayer';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Pipette } from 'lucide-react';

export interface WestColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  ariaLabel?: string;
  title?: string;
  presets?: string[];
  className?: string;
  style?: React.CSSProperties;
  swatchSize?: number;
  showHex?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
}

const DEFAULT_PRESETS = [
  '#D4522A', '#EA580C', '#D97706', '#EAB308',
  '#10B981', '#0D9488', '#06B6D4', '#3B82F6',
  '#6366F1', '#8B5CF6', '#EC4899', '#EF4444',
  '#0F0F11', '#18181B', '#E4E4E7', '#FFFFFF',
];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function normalizeHex(input: string, fallback = '#D4522A'): string {
  const cleaned = String(input || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const [r, g, b] = cleaned.split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned}`.toUpperCase();
  }
  return fallback.toUpperCase();
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const norm = normalizeHex(hex);
  const r = parseInt(norm.slice(1, 3), 16) / 255;
  const g = parseInt(norm.slice(3, 5), 16) / 255;
  const b = parseInt(norm.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h, s, v };
}

function hsvToHex(h: number, s: number, v: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = clamp(s, 0, 1);
  const vv = clamp(v, 0, 1);
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hh < 60) {
    r1 = c; g1 = x;
  } else if (hh < 120) {
    r1 = x; g1 = c;
  } else if (hh < 180) {
    g1 = c; b1 = x;
  } else if (hh < 240) {
    g1 = x; b1 = c;
  } else if (hh < 300) {
    r1 = x; b1 = c;
  } else {
    r1 = c; b1 = x;
  }
  const toHex = (n: number) => Math.round(clamp(n, 0, 1) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r1 + m)}${toHex(g1 + m)}${toHex(b1 + m)}`.toUpperCase();
}

export const WestColorPicker: React.FC<WestColorPickerProps> = ({
  value,
  onChange,
  ariaLabel = 'Elegir color',
  title,
  presets = DEFAULT_PRESETS,
  className = '',
  style,
  swatchSize = 20,
  showHex = false,
  disabled = false,
  children,
}) => {
  const safeHex = normalizeHex(value);
  const [open, setOpen] = useState(false);
  const [hsv, setHsv] = useState(() => hexToHsv(safeHex));
  const [hexDraft, setHexDraft] = useState(safeHex);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const svAreaRef = useRef<HTMLDivElement>(null);
  const hueAreaRef = useRef<HTMLDivElement>(null);

  // Sync internal HSV when external value changes while closed or from outside
  useEffect(() => {
    const nextNorm = normalizeHex(value);
    const currentFromHsv = hsvToHex(hsv.h, hsv.s, hsv.v);
    if (nextNorm !== currentFromHsv) {
      setHsv(hexToHsv(nextNorm));
    }
    setHexDraft(nextNorm);
  }, [value]);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const popW = 248;
    const popH = 308;
    const margin = 12;
    let left = rect.left;
    if (left + popW > window.innerWidth - margin) {
      left = Math.max(margin, rect.right - popW);
    }
    if (left < margin) left = margin;

    let top = rect.bottom + 8;
    if (top + popH > window.innerHeight - margin) {
      const above = rect.top - popH - 8;
      top = above >= margin ? above : Math.max(margin, window.innerHeight - popH - margin);
    }
    setCoords({ top, left });
  }, []);

  usePickerLayer(popoverRef, open);
  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onResize = () => updatePosition();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const commitHsv = useCallback(
    (nextH: number, nextS: number, nextV: number) => {
      const next = { h: clamp(nextH, 0, 360), s: clamp(nextS, 0, 1), v: clamp(nextV, 0, 1) };
      setHsv(next);
      const hex = hsvToHex(next.h, next.s, next.v);
      setHexDraft(hex);
      onChange(hex);
    },
    [onChange],
  );

  const handleSvPointer = useCallback(
    (clientX: number, clientY: number) => {
      const box = svAreaRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0 || box.height <= 0) return;
      const s = clamp((clientX - box.left) / box.width, 0, 1);
      const v = clamp(1 - (clientY - box.top) / box.height, 0, 1);
      commitHsv(hsv.h, s, v);
    },
    [commitHsv, hsv.h],
  );

  const handleHuePointer = useCallback(
    (clientX: number) => {
      const box = hueAreaRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0) return;
      const h = clamp(((clientX - box.left) / box.width) * 360, 0, 359.9);
      commitHsv(h, hsv.s, hsv.v);
    },
    [commitHsv, hsv.s, hsv.v],
  );

  const handleEyeDropper = useCallback(async () => {
    const EyeDropperCtor = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (!EyeDropperCtor) return;
    try {
      const result = await new EyeDropperCtor().open();
      if (result?.sRGBHex) {
        const hex = normalizeHex(result.sRGBHex, safeHex);
        setHsv(hexToHsv(hex));
        setHexDraft(hex);
        onChange(hex);
      }
    } catch {
      /* user cancelled */
    }
  }, [onChange, safeHex]);

  const pureHueHex = hsvToHex(hsv.h, 1, 1);
  const currentHex = hsvToHex(hsv.h, hsv.s, hsv.v);
  const supportsEyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={title || ariaLabel}
        className={`west-color-trigger ${className}`.trim()}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((prev) => !prev);
        }}
        style={
          children
            ? style
            : {
                display: 'inline-flex',
                alignItems: 'center',
                gap: showHex ? 8 : 0,
                padding: showHex ? '4px 8px 4px 5px' : 2,
                borderRadius: 8,
                border: '1px solid var(--border-default)',
                background: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
                cursor: disabled ? 'not-allowed' : 'pointer',
                flexShrink: 0,
                ...style,
              }
        }
      >
        {children ?? (
          <>
            <span
              style={{
                width: swatchSize,
                height: swatchSize,
                borderRadius: 6,
                background: safeHex,
                border: '1px solid rgba(255,255,255,0.18)',
                boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.18)',
                display: 'block',
                flexShrink: 0,
              }}
            />
            {showHex && (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-secondary)' }}>
                {safeHex}
              </span>
            )}
          </>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            popover="manual"
            data-west-picker=""
            role="dialog"
            aria-label={ariaLabel}
            className="west-color-popover"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed', right: 'auto', bottom: 'auto', margin: 0, pointerEvents: 'auto',
              top: coords.top,
              left: coords.left,
              width: 248,
              padding: 12,
              borderRadius: 14,
              background: 'var(--bg-elevated, #151518)',
              border: '1px solid var(--border-strong, rgba(255,255,255,0.14))',
              boxShadow: '0 20px 52px rgba(0,0,0,0.52), 0 0 0 1px rgba(255,255,255,0.04)',
              zIndex: 99999,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              userSelect: 'none',
              color: 'var(--text-primary, #f5f5f5)',
            }}
          >
            {/* 2D Saturation / Value square */}
            <div
              ref={svAreaRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                handleSvPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (e.buttons !== 1) return;
                handleSvPointer(e.clientX, e.clientY);
              }}
              style={{
                position: 'relative',
                width: '100%',
                height: 136,
                borderRadius: 9,
                backgroundColor: pureHueHex,
                backgroundImage:
                  'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)',
                cursor: 'crosshair',
                overflow: 'hidden',
                border: '1px solid rgba(255,255,255,0.1)',
                touchAction: 'none',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  left: `${hsv.s * 100}%`,
                  top: `${(1 - hsv.v) * 100}%`,
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  border: '2px solid #ffffff',
                  boxShadow: '0 1px 4px rgba(0,0,0,0.65), inset 0 0 0 1px rgba(0,0,0,0.35)',
                  background: currentHex,
                  transform: 'translate(-50%, -50%)',
                  pointerEvents: 'none',
                }}
              />
            </div>

            {/* Hue slider */}
            <div
              ref={hueAreaRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                handleHuePointer(e.clientX);
              }}
              onPointerMove={(e) => {
                if (e.buttons !== 1) return;
                handleHuePointer(e.clientX);
              }}
              style={{
                position: 'relative',
                width: '100%',
                height: 12,
                borderRadius: 999,
                background:
                  'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
                cursor: 'ew-resize',
                border: '1px solid rgba(255,255,255,0.1)',
                touchAction: 'none',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  left: `${(hsv.h / 360) * 100}%`,
                  top: '50%',
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  background: pureHueHex,
                  border: '2px solid #ffffff',
                  boxShadow: '0 1px 4px rgba(0,0,0,0.6)',
                  transform: 'translate(-50%, -50%)',
                  pointerEvents: 'none',
                }}
              />
            </div>

            {/* Hex input + swatch + optional eyedropper */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 7,
                  background: currentHex,
                  border: '1px solid rgba(255,255,255,0.16)',
                  flexShrink: 0,
                }}
              />
              <input
                type="text"
                aria-label="Código hexadecimal"
                value={hexDraft}
                maxLength={7}
                onChange={(e) => {
                  const raw = e.target.value;
                  setHexDraft(raw);
                  const cleaned = raw.trim().replace(/^#/, '');
                  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
                    const hex = `#${cleaned.toUpperCase()}`;
                    setHsv(hexToHsv(hex));
                    onChange(hex);
                  }
                }}
                onBlur={() => {
                  const norm = normalizeHex(hexDraft, currentHex);
                  setHexDraft(norm);
                  setHsv(hexToHsv(norm));
                  onChange(norm);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const norm = normalizeHex(hexDraft, currentHex);
                    setHexDraft(norm);
                    setHsv(hexToHsv(norm));
                    onChange(norm);
                    setOpen(false);
                  }
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 28,
                  padding: '0 8px',
                  borderRadius: 7,
                  border: '1px solid var(--border-default, rgba(255,255,255,0.12))',
                  background: 'var(--bg-surface, #101013)',
                  color: 'var(--text-primary, #f5f5f5)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 11.5,
                  letterSpacing: '0.03em',
                }}
              />
              {supportsEyeDropper && (
                <button
                  type="button"
                  title="Cuentagotas"
                  aria-label="Cuentagotas"
                  onClick={() => void handleEyeDropper()}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 7,
                    border: '1px solid var(--border-default, rgba(255,255,255,0.12))',
                    background: 'var(--bg-surface, #101013)',
                    color: 'var(--text-secondary)',
                    display: 'grid',
                    placeItems: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <Pipette size={13} />
                </button>
              )}
            </div>

            {/* Preset swatches */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 5 }}>
              {presets.map((swatch) => {
                const norm = normalizeHex(swatch);
                const selected = norm === currentHex;
                return (
                  <button
                    key={norm}
                    type="button"
                    title={norm}
                    aria-label={`Color ${norm}`}
                    onClick={() => {
                      setHsv(hexToHsv(norm));
                      setHexDraft(norm);
                      onChange(norm);
                    }}
                    style={{
                      width: '100%',
                      aspectRatio: '1 / 1',
                      borderRadius: 6,
                      background: norm,
                      border: selected ? '2px solid var(--text-primary, #fff)' : '1px solid rgba(255,255,255,0.14)',
                      display: 'grid',
                      placeItems: 'center',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    {selected && (
                      <Check
                        size={11}
                        strokeWidth={2.8}
                        style={{ color: norm === '#FFFFFF' || norm === '#E4E4E7' || norm === '#EAB308' ? '#111' : '#fff' }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

export default WestColorPicker;
