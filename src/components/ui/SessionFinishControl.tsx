import React, { useMemo, useState } from 'react';
import { Minus, Plus, X, Clock, CalendarClock } from 'lucide-react';
import { finishForMinutes, finishForTime, shortClock } from '../../lib/sessionFinish';
import { fmtClock, useAppSlice } from '../../store/AppContext';
import WestTimePicker from './WestTimePicker';

type Timing = { seconds: number; deadline: number; fixedEnd?: boolean };

const PRESET_MINUTES = [15, 25, 45, 60, 90];

function defaultTargetClock(now: number, currentSeconds: number): string {
  const mins = Math.max(15, Math.min(180, Math.round(currentSeconds / 60)));
  const d = new Date(now + mins * 60_000);
  // Snap neatly to next 5-minute mark for ergonomic selection
  const rem = d.getMinutes() % 5;
  if (rem !== 0) d.setMinutes(d.getMinutes() + (5 - rem));
  d.setSeconds(0, 0);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function buildQuickTargets(now: number): { label: string; time: string }[] {
  const out: { label: string; time: string }[] = [];
  const seen = new Set<string>();
  const push = (label: string, ts: number) => {
    const t = shortClock(ts);
    if (!seen.has(t)) {
      seen.add(t);
      out.push({ label, time: t });
    }
  };
  const base = new Date(now);
  base.setSeconds(0, 0);
  // Next :30 or :00 at least 12 min away
  const nextHalf = new Date(base.getTime());
  if (nextHalf.getMinutes() < 30) nextHalf.setMinutes(30);
  else {
    nextHalf.setHours(nextHalf.getHours() + 1);
    nextHalf.setMinutes(0);
  }
  if (nextHalf.getTime() - now < 12 * 60_000) {
    nextHalf.setTime(nextHalf.getTime() + 30 * 60_000);
  }
  push(shortClock(nextHalf.getTime()), nextHalf.getTime());
  push(shortClock(nextHalf.getTime() + 30 * 60_000), nextHalf.getTime() + 30 * 60_000);
  push('+45m', now + 45 * 60_000);
  push('+1h', now + 60 * 60_000);
  return out;
}

function formatDurationLabel(sec: number): string {
  const totalMin = Math.max(1, Math.round(sec / 60));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export default function SessionFinishControl({
  seconds,
  onApply,
  onClose,
}: {
  seconds: number;
  onApply: (timing: Timing) => void;
  onClose: () => void;
}) {
  const { settings } = useAppSlice(['settings']);
  const tf = settings?.timeFormat || '24h';
  const [mode, setMode] = useState<'duration' | 'until'>('duration');
  const [timing, setTiming] = useState<Timing>(() => finishForMinutes(Math.round(seconds / 60)));
  const [targetTime, setTargetTime] = useState<string>(() => defaultTargetClock(Date.now(), seconds));
  const [timeError, setTimeError] = useState<string>('');

  const minutes = Math.round(timing.seconds / 60);
  const quickTargets = useMemo(() => buildQuickTargets(Date.now()), []);

  const changeMinutes = (m: number) => {
    if (Number.isFinite(m)) {
      const clamped = Math.max(1, Math.min(180, Math.round(m)));
      setTiming(finishForMinutes(clamped));
    }
  };

  const resolvedUntil = useMemo(() => {
    if (mode !== 'until') return null;
    try {
      return finishForTime(targetTime);
    } catch (err: unknown) {
      return { error: err instanceof Error ? err.message : 'Hora inválida' };
    }
  }, [mode, targetTime]);

  const untilTiming = resolvedUntil && 'seconds' in resolvedUntil ? resolvedUntil : null;
  const untilError = resolvedUntil && 'error' in resolvedUntil ? resolvedUntil.error : timeError;

  const handleApply = () => {
    if (mode === 'until') {
      try {
        const computed = finishForTime(targetTime);
        setTimeError('');
        onApply(computed);
      } catch (err: unknown) {
        setTimeError(err instanceof Error ? err.message : 'Elige una hora válida.');
      }
      return;
    }
    onApply(finishForMinutes(minutes));
  };

  return (
    <div
      className="session-finish-control"
      style={{
        width: '100%',
        boxSizing: 'border-box',
        padding: 16,
        borderRadius: 12,
        background: 'var(--bg-elevated, #141417)',
        border: '1px solid var(--border-strong, rgba(255,255,255,0.12))',
        boxShadow: '0 8px 22px rgb(0 0 0 / 16%)',
        display: 'flex',
        flexDirection: 'column',
        gap: 13,
      }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          {mode === 'until' ? (
            <CalendarClock size={14} style={{ color: 'var(--accent)' }} />
          ) : (
            <Clock size={14} style={{ color: 'var(--accent)' }} />
          )}
          <strong style={{ fontSize: 13, fontWeight: 620, letterSpacing: '-0.01em', color: 'var(--text-primary)' }}>
            Ajustar Pomodoro
          </strong>
        </div>
        <button
          type="button"
          aria-label="Cerrar duración"
          onClick={onClose}
          style={{
            width: 26,
            height: 26,
            borderRadius: 8,
            border: '1px solid transparent',
            background: 'transparent',
            color: 'var(--text-tertiary)',
            display: 'grid',
            placeItems: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={14} />
        </button>
      </header>

      {/* Minimalist 2-mode segmented toggle */}
      <div
        role="tablist"
        aria-label="Modo de ajuste de Pomodoro"
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 4,
          padding: 3,
          borderRadius: 10,
          background: 'var(--bg-surface, rgba(255,255,255,0.04))',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'duration'}
          onClick={() => setMode('duration')}
          style={{
            height: 30,
            borderRadius: 7,
            border: 'none',
            background: mode === 'duration' ? 'var(--bg-elevated, #1d1d21)' : 'transparent',
            color: mode === 'duration' ? 'var(--text-primary)' : 'var(--text-tertiary)',
            boxShadow: mode === 'duration' ? '0 1px 4px rgba(0,0,0,0.28), inset 0 0 0 1px var(--border-default)' : 'none',
            fontSize: 12,
            fontWeight: mode === 'duration' ? 600 : 500,
            cursor: 'pointer',
            transition: 'all 150ms ease',
          }}
        >
          Duración
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'until'}
          onClick={() => {
            setTargetTime(defaultTargetClock(Date.now(), timing.seconds));
            setTimeError('');
            setMode('until');
          }}
          style={{
            height: 30,
            borderRadius: 7,
            border: 'none',
            background: mode === 'until' ? 'var(--bg-elevated, #1d1d21)' : 'transparent',
            color: mode === 'until' ? 'var(--text-primary)' : 'var(--text-tertiary)',
            boxShadow: mode === 'until' ? '0 1px 4px rgba(0,0,0,0.28), inset 0 0 0 1px var(--border-default)' : 'none',
            fontSize: 12,
            fontWeight: mode === 'until' ? 600 : 500,
            cursor: 'pointer',
            transition: 'all 150ms ease',
          }}
        >
          Termina a:
        </button>
      </div>

      {mode === 'duration' ? (
        <>
          <div className="session-duration-presets" role="group" aria-label="Duraciones rápidas" style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 5 }}>
            {PRESET_MINUTES.map((preset) => {
              const active = minutes === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  className={`session-preset-pill${active ? ' active' : ''}`}
                  aria-pressed={active}
                  onClick={() => changeMinutes(preset)}
                  style={{
                    width: '100%',
                    minWidth: 0,
                    height: 30,
                    padding: '0 4px',
                    borderRadius: 8,
                    border: active ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                    background: active ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'var(--bg-surface)',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    fontSize: 11.5,
                    fontWeight: 600,
                    fontFamily: 'var(--font-mono)',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                  }}
                >
                  {preset}m
                </button>
              );
            })}
          </div>

          <div
            className="session-duration-value"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '8px 10px',
              borderRadius: 11,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <button
              type="button"
              aria-label="Reducir duración cinco minutos"
              disabled={minutes <= 1}
              onClick={() => changeMinutes(minutes <= 5 ? minutes - 1 : minutes - 5)}
              style={{
                width: 30,
                height: 30,
                flexShrink: 0,
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
                display: 'grid',
                placeItems: 'center',
                cursor: minutes <= 1 ? 'not-allowed' : 'pointer',
                opacity: minutes <= 1 ? 0.4 : 1,
              }}
            >
              <Minus size={14} />
            </button>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 6, flex: 1, minWidth: 0 }}>
              <input
                type="number"
                className="unstyled-input session-minutes-input"
                aria-label="Minutos del pomodoro"
                min="1"
                max="180"
                step="1"
                value={minutes}
                onChange={(e) => changeMinutes(Number(e.target.value))}
                style={{
                  width: 78,
                  minWidth: 72,
                  padding: '0 2px',
                  textAlign: 'center',
                  fontSize: 22,
                  fontWeight: 700,
                  fontFamily: 'var(--font-mono)',
                  fontVariantNumeric: 'tabular-nums',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-primary)',
                  outline: 'none',
                  boxShadow: 'none',
                  appearance: 'textfield',
                  MozAppearance: 'textfield',
                }}
              />
              <span style={{ fontSize: 12, color: 'var(--text-tertiary)', fontWeight: 500, flexShrink: 0 }}>min</span>
            </div>
            <button
              type="button"
              aria-label="Aumentar duración cinco minutos"
              disabled={minutes >= 180}
              onClick={() => changeMinutes(minutes + 5)}
              style={{
                width: 30,
                height: 30,
                flexShrink: 0,
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
                display: 'grid',
                placeItems: 'center',
                cursor: minutes >= 180 ? 'not-allowed' : 'pointer',
                opacity: minutes >= 180 ? 0.4 : 1,
              }}
            >
              <Plus size={14} />
            </button>
          </div>

          <input
            className="session-duration-slider"
            aria-label="Ajustar duración del pomodoro"
            type="range"
            min="5"
            max="120"
            step="5"
            value={Math.min(120, Math.max(5, minutes))}
            onChange={(e) => changeMinutes(Number(e.target.value))}
            style={{ width: '100%', accentColor: 'var(--accent)', cursor: 'pointer' }}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>
            <span>Termina aprox.</span>
            <strong style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{fmtClock(shortClock(Date.now() + minutes * 60_000), tf)}</strong>
          </div>
        </>
      ) : (
        <>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: '10px 12px',
              borderRadius: 11,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <label
              htmlFor="west-pomodoro-until-time"
              style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.06em', fontFamily: 'var(--font-mono)' }}
            >
              Hora de finalización
            </label>
            <WestTimePicker
              id="west-pomodoro-until-time"
              ariaLabel="Hora en que termina el pomodoro"
              value={targetTime}
              onChange={(val) => {
                setTargetTime(val);
                setTimeError('');
              }}
              style={{
                width: '100%',
                height: 40,
                minHeight: 40,
                padding: '0 12px',
                borderRadius: 9,
                fontSize: 17,
                fontWeight: 700,
                letterSpacing: '0.04em',
              }}
            />
          </div>

          <div className="session-quick-targets" role="group" aria-label="Horas sugeridas" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
            {quickTargets.map((q) => {
              const active = targetTime === q.time;
              return (
                <button
                  key={q.time}
                  type="button"
                  className={`session-preset-pill${active ? ' active' : ''}`}
                  onClick={() => {
                    setTargetTime(q.time);
                    setTimeError('');
                  }}
                  style={{
                    width: '100%',
                    minWidth: 0,
                    height: 31,
                    padding: '0 6px',
                    borderRadius: 8,
                    border: active ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                    background: active ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'var(--bg-surface)',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    fontSize: 11,
                    fontWeight: 600,
                    fontFamily: 'var(--font-mono)',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                  }}
                >
                  {q.label.startsWith('+') ? q.label : fmtClock(q.time, tf)}
                </button>
              );
            })}
          </div>

          {untilError ? (
            <p style={{ margin: 0, fontSize: 11.5, color: '#f87171', lineHeight: 1.4 }}>{untilError}</p>
          ) : untilTiming ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: 'var(--text-tertiary)' }}>
              <span>Duración calculada</span>
              <strong style={{ color: 'var(--accent)', fontFamily: 'var(--font-mono)', fontWeight: 650 }}>
                {formatDurationLabel(untilTiming.seconds)} · {fmtClock(shortClock(untilTiming.deadline), tf)}
              </strong>
            </div>
          ) : null}
        </>
      )}

      <button
        type="button"
        className="btn-primary"
        disabled={mode === 'until' && !untilTiming}
        onClick={handleApply}
        style={{
          width: '100%',
          height: 36,
          borderRadius: 10,
          fontSize: 12.5,
          fontWeight: 620,
          justifyContent: 'center',
          opacity: mode === 'until' && !untilTiming ? 0.5 : 1,
        }}
      >
        {mode === 'until'
          ? untilTiming
            ? `Terminar a las ${fmtClock(shortClock(untilTiming.deadline), tf)} (${formatDurationLabel(untilTiming.seconds)})`
            : 'Elige una hora válida'
          : `Aplicar ${formatDurationLabel(minutes * 60)}`}
      </button>
    </div>
  );
}
