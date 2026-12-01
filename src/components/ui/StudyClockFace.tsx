import React, { memo } from 'react';
import { DigitSVG, ColonSVG } from '../LEDDigits';
import { FLOATING_FONTS } from '../../lib/floatingFonts';

export type ClockVisualStyle = 'circular' | 'wall' | 'minimal' | 'led';

export const CLOCK_STYLE_OPTIONS: Array<{
  id: ClockVisualStyle;
  label: string;
  desc: string;
}> = [
  { id: 'circular', label: 'Circular', desc: 'Anillo de progreso' },
  { id: 'wall', label: 'Reloj pared', desc: 'Esfera analógica' },
  { id: 'minimal', label: 'Minimalista', desc: 'Tipografía limpia' },
  { id: 'led', label: 'Digital LED', desc: 'Segmentos clásicos' },
];

const MemoDigit = memo(DigitSVG);
const MemoColon = memo(ColonSVG);

interface StudyClockFaceProps {
  styleType: ClockVisualStyle;
  timeStr: string;
  displaySeconds: number;
  totalSeconds?: number;
  isPomodoro: boolean;
  isBreak: boolean;
  isActive: boolean;
  color: string;
  fontKey?: string;
  compact?: boolean;
  compactSize?: number;
  subLabel?: string;
}

export function StudyClockFace({
  styleType,
  timeStr,
  displaySeconds,
  totalSeconds = 1500,
  isPomodoro,
  isBreak,
  isActive,
  color,
  fontKey = 'led',
  compact = false,
  compactSize,
  subLabel,
}: StudyClockFaceProps) {
  const digits = timeStr.split('');
  const fontInfo = FLOATING_FONTS[fontKey] || FLOATING_FONTS.sans || FLOATING_FONTS.led;

  // Compute progress fraction [0..1]
  const safeTotal = Math.max(1, totalSeconds);
  const progressRatio = isPomodoro || isBreak
    ? Math.max(0, Math.min(1, 1 - displaySeconds / safeTotal))
    : ((displaySeconds % 60) / 60);

  if (styleType === 'circular') {
    const size = compact ? compactSize ?? 88 : 222;
    const strokeWidth = compact ? 4.5 : 7.5;
    const radius = (size - strokeWidth * 2) / 2;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference * (1 - (isPomodoro || isBreak ? Math.max(0.015, 1 - progressRatio) : Math.max(0.08, progressRatio)));
    const tickCount = 48;
    const cx = size / 2;
    const cy = size / 2;

    return (
      <div
        className="study-clock-circular"
        style={{
          position: 'relative',
          width: size,
          height: size,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}
        >
          {/* Subtle perimeter micro ticks */}
          {Array.from({ length: tickCount }, (_, i) => {
            const angle = (i / tickCount) * 2 * Math.PI;
            const rInner = radius - (compact ? 6 : 9);
            const rOuter = radius - (compact ? 3 : 5);
            const x1 = cx + Math.cos(angle) * rInner;
            const y1 = cy + Math.sin(angle) * rInner;
            const x2 = cx + Math.cos(angle) * rOuter;
            const y2 = cy + Math.sin(angle) * rOuter;
            const major = i % 4 === 0;
            return (
              <line
                key={i}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={compact ? 'rgba(255,255,255,0.16)' : 'currentColor'}
                strokeOpacity={compact ? (major ? 0.28 : 0.12) : (major ? 0.22 : 0.08)}
                strokeWidth={major ? 1.3 : 0.8}
                strokeLinecap="round"
              />
            );
          })}

          {/* Track ring */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke={compact ? 'rgba(255,255,255,0.1)' : 'color-mix(in srgb, var(--ink) 10%, transparent)'}
            strokeWidth={strokeWidth}
          />

          {/* Active progress arc */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{
              transition: isActive ? 'stroke-dashoffset 480ms linear, stroke 240ms ease' : 'stroke-dashoffset 280ms ease, stroke 240ms ease',
              filter: `drop-shadow(0 0 ${compact ? 4 : 8}px color-mix(in srgb, ${color} 32%, transparent))`,
            }}
          />
        </svg>

        <div
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: compact ? 1 : 5,
            zIndex: 1,
          }}
        >
          <span
            style={{
              fontFamily: fontKey === 'led' ? 'var(--font-mono)' : fontInfo.family,
              fontSize: compact ? (timeStr.length > 5 ? 16 : 20) : (timeStr.length >= 7 ? 42 : timeStr.length > 5 ? 52 : 64),
              fontWeight: 520,
              letterSpacing: '-0.035em',
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1,
              color: compact ? 'var(--floating-contrast,#f4f4f5)' : 'var(--ink)',
            }}
          >
            {timeStr}
          </span>
          {!compact && subLabel && (
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 620,
                letterSpacing: '0.11em',
                textTransform: 'uppercase',
                color: color,
                opacity: 0.9,
                fontFamily: 'var(--font-mono)',
                marginTop: 2,
              }}
            >
              {subLabel}
            </span>
          )}
        </div>
      </div>
    );
  }

  if (styleType === 'wall') {
    const size = compact ? compactSize ?? 84 : 196;
    const cx = size / 2;
    const cy = size / 2;
    const dialRadius = size / 2 - (compact ? 4 : 6);
    const secs = displaySeconds % 60;
    const mins = (displaySeconds / 60) % 60;
    const hrs = (displaySeconds / 3600) % 12;

    const secAngle = secs * 6;
    const minAngle = mins * 6;
    const hourAngle = hrs * 30;

    return (
      <div
        className="study-clock-wall"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: compact ? 2 : 6,
        }}
      >
        <div style={{ position: 'relative', width: size, height: size }}>
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            {/* Outer bezel */}
            <circle
              cx={cx}
              cy={cy}
              r={dialRadius}
              fill={compact ? 'rgba(255,255,255,0.03)' : 'var(--surface-1)'}
              stroke={compact ? 'rgba(255,255,255,0.16)' : 'var(--line-strong)'}
              strokeWidth={compact ? 1.2 : 1.5}
            />
            {/* 12 hour markers */}
            {Array.from({ length: 12 }, (_, i) => {
              const a = ((i * 30 - 90) * Math.PI) / 180;
              const isQuarter = i % 3 === 0;
              const r1 = dialRadius - (compact ? (isQuarter ? 9 : 6) : (isQuarter ? 14 : 9));
              const r2 = dialRadius - (compact ? 3 : 5);
              return (
                <line
                  key={i}
                  x1={cx + Math.cos(a) * r1}
                  y1={cy + Math.sin(a) * r1}
                  x2={cx + Math.cos(a) * r2}
                  y2={cy + Math.sin(a) * r2}
                  stroke={compact ? 'rgba(255,255,255,0.68)' : 'var(--ink-2)'}
                  strokeOpacity={isQuarter ? 0.85 : 0.35}
                  strokeWidth={isQuarter ? (compact ? 1.6 : 2) : (compact ? 1 : 1.2)}
                  strokeLinecap="round"
                />
              );
            })}

            {/* Hour hand */}
            <g transform={`rotate(${hourAngle} ${cx} ${cy})`}>
              <line
                x1={cx}
                y1={cy + (compact ? 4 : 7)}
                x2={cx}
                y2={cy - dialRadius * 0.48}
                stroke={compact ? 'rgba(255,255,255,0.86)' : 'var(--ink)'}
                strokeWidth={compact ? 2.4 : 3.4}
                strokeLinecap="round"
              />
            </g>

            {/* Minute hand */}
            <g transform={`rotate(${minAngle} ${cx} ${cy})`}>
              <line
                x1={cx}
                y1={cy + (compact ? 5 : 9)}
                x2={cx}
                y2={cy - dialRadius * 0.72}
                stroke={compact ? '#ffffff' : 'var(--ink)'}
                strokeWidth={compact ? 1.8 : 2.5}
                strokeLinecap="round"
              />
            </g>

            {/* Second / Progress accent hand */}
            <g transform={`rotate(${secAngle} ${cx} ${cy})`}>
              <line
                x1={cx}
                y1={cy + (compact ? 7 : 14)}
                x2={cx}
                y2={cy - dialRadius * 0.82}
                stroke={color}
                strokeWidth={compact ? 1.2 : 1.6}
                strokeLinecap="round"
              />
            </g>

            {/* Center jewel */}
            <circle
              cx={cx}
              cy={cy}
              r={compact ? 3 : 4.5}
              fill={color}
            />
          </svg>
        </div>

        {/* Crisp mini digital reference below wall clock */}
        <span
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: compact ? 10 : 13,
            fontWeight: 550,
            lineHeight: 1.1,
            fontVariantNumeric: 'tabular-nums',
            letterSpacing: '0.06em',
            color: compact ? 'var(--floating-contrast,#f4f4f5)' : 'var(--ink-2)',
            padding: compact ? '1px 6px' : '2px 10px',
            borderRadius: 999,
            background: compact ? 'rgba(255,255,255,0.06)' : 'var(--surface-1)',
            border: compact ? '1px solid rgba(255,255,255,0.08)' : '1px solid var(--line)',
          }}
        >
          {timeStr}
        </span>
      </div>
    );
  }

  if (styleType === 'minimal') {
    const pct = Math.round(progressRatio * 100);
    return (
      <div
        className="study-clock-minimal"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: compact ? 6 : 16,
          width: '100%',
          maxWidth: compact ? 140 : 440,
        }}
      >
        <span
          style={{
            fontFamily: fontKey === 'led' ? 'var(--font-heading), var(--font-primary)' : fontInfo.family,
            fontSize: compact
              ? (timeStr.length >= 7 ? 24 : timeStr.length > 5 ? 28 : 36)
              : (timeStr.length >= 7 ? 76 : timeStr.length > 5 ? 92 : 122),
            fontWeight: 320,
            letterSpacing: '-0.04em',
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 0.94,
            color: compact ? color : 'var(--ink)',
            maxWidth: '100%',
            textAlign: 'center',
            whiteSpace: 'nowrap',
          }}
        >
          {timeStr}
        </span>
        <div
          style={{
            width: compact ? 74 : 244,
            height: compact ? 2 : 3,
            borderRadius: 999,
            background: compact ? 'rgba(255,255,255,0.12)' : 'var(--surface-2)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${isPomodoro || isBreak ? Math.max(4, pct) : Math.max(8, pct)}%`,
              height: '100%',
              borderRadius: 999,
              background: color,
              transition: 'width 350ms linear',
            }}
          />
        </div>
      </div>
    );
  }

  // Default: 'led'
  const digitCount = Math.max(4, timeStr.replace(/:/g, '').length);
  const colonCount = (timeStr.match(/:/g) || []).length;
  const digitW = compact
    ? Math.min(21, Math.floor((118 - colonCount * 7) / digitCount))
    : (timeStr.length >= 7 ? 56 : timeStr.length > 5 ? 68 : 98);
  const digitH = compact
    ? (timeStr.length >= 7 ? 32 : timeStr.length > 5 ? 36 : 42)
    : (timeStr.length >= 7 ? 122 : timeStr.length > 5 ? 148 : 196);
  const colonW = compact ? (timeStr.length > 5 ? 6 : 7) : 26;

  if (compact && fontKey !== 'led') {
    return (
      <span
        style={{
          fontFamily: fontInfo.family,
          fontWeight: 300,
          fontSize: timeStr.length >= 7 ? 24 : timeStr.length > 5 ? 30 : 38,
          color,
          letterSpacing: timeStr.length > 5 ? '-0.02em' : '0.01em',
          lineHeight: 1,
          padding: '0 4px',
          maxWidth: '100%',
          whiteSpace: 'nowrap',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {timeStr}
      </span>
    );
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: compact ? (timeStr.length > 5 ? 1.5 : 2) : 7, maxWidth: '100%', overflow: 'hidden' }}>
      {digits.map((ch, i) =>
        ch === ':'
          ? <MemoColon key={i} color={color} width={colonW} height={digitH} />
          : <MemoDigit key={i} d={ch} color={color} width={digitW} height={digitH} />
      )}
    </div>
  );
}

export function ClockStylePreviewThumb({
  styleType,
  accentColor = '#E11D48',
}: {
  styleType: ClockVisualStyle;
  accentColor?: string;
}) {
  if (styleType === 'circular') {
    return (
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="16" fill="none" stroke="currentColor" strokeOpacity="0.16" strokeWidth="3" />
        <circle
          cx="22"
          cy="22"
          r="16"
          fill="none"
          stroke={accentColor}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray="100.5"
          strokeDashoffset="28"
          transform="rotate(-90 22 22)"
        />
        <text x="22" y="24.5" textAnchor="middle" fill="currentColor" fontSize="9.5" fontWeight="600" fontFamily="monospace">
          25:00
        </text>
      </svg>
    );
  }

  if (styleType === 'wall') {
    return (
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="17" fill="none" stroke="currentColor" strokeOpacity="0.32" strokeWidth="1.6" />
        <line x1="22" y1="7" x2="22" y2="10" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.3" />
        <line x1="37" y1="22" x2="34" y2="22" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.3" />
        <line x1="22" y1="37" x2="22" y2="34" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.3" />
        <line x1="7" y1="22" x2="10" y2="22" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.3" />
        <line x1="22" y1="22" x2="22" y2="12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="22" y1="22" x2="30" y2="22" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="22" y1="24" x2="29" y2="14" stroke={accentColor} strokeWidth="1.2" strokeLinecap="round" />
        <circle cx="22" cy="22" r="2" fill={accentColor} />
      </svg>
    );
  }

  if (styleType === 'minimal') {
    return (
      <div style={{ width: 44, height: 44, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
        <span style={{ fontSize: 13, fontWeight: 300, letterSpacing: '-0.03em', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>25:00</span>
        <span style={{ width: 26, height: 2, borderRadius: 2, background: accentColor, display: 'block', opacity: 0.85 }} />
      </div>
    );
  }

  return (
    <div style={{ width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <span style={{ fontFamily: FLOATING_FONTS.led.family, fontSize: 14, letterSpacing: '0.06em', lineHeight: 1, color: accentColor }}>
        25:00
      </span>
    </div>
  );
}
