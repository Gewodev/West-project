import { FLOATING_FONTS } from '../lib/floatingFonts';
import './floating-timer.css';
import { useState, useEffect, useRef, type CSSProperties } from 'react';
import { listen, emit } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { ANIMATIONS } from './FloatingAnimations';
import { StudyClockFace, ClockVisualStyle } from './ui/StudyClockFace';

const FONTS = FLOATING_FONTS;
function timerForeground(background: string) {
  const hex = /^#([\da-f]{6})$/i.exec(background)?.[1];
  if (!hex) return '#f0f1f4';
  const [r,g,b] = [0,2,4].map(index => Number.parseInt(hex.slice(index,index+2),16));
  return r*.2126+g*.7152+b*.0722>148 ? '#22242a' : '#f0f1f4';
}

interface TimerSync {
  sessionTime: number;
  isTimerActive: boolean;
  isRest: boolean;
  sessionType: string;
  pomodoroTime: number;
  shortBreakTime: number;
  longBreakTime?: number;
  restStartTime?: number;
  pomodoroSessions?: number;
  pomodoroGoal?: number;
  pomodoroComplete?: boolean;
}

interface SettingsSync {
  floatingBgMode?: string;
  floatingBgColor?: string;
  floatingFont?: string;
  floatingClockStyle?: ClockVisualStyle;
  floatingHideInFocus?: boolean;
  floatingAnimationType?: string;
  timerFocusColor?: string;
  timerBreakColor?: string;
  timerLongBreakColor?: string;
  timerChronoColor?: string;
  appBgColor?: string;
  accentColor?: string;
}

export default function FloatingTimer() {
  const [time, setTime] = useState('25:00');
  const [displaySecs, setDisplaySecs] = useState(1500);
  const [color, setColor] = useState('#E11D48');
  const [label, setLabel] = useState('Pausado');
  const [bgColor, setBgColor] = useState('#020203');
  const [fontKey, setFontKey] = useState('led');
  const [clockStyle, setClockStyle] = useState<ClockVisualStyle>('led');
  const [hideInFocus, setHideInFocus] = useState(false);
  const [animType, setAnimType] = useState('plant');
  const [closeError, setCloseError] = useState('');
  const [syncState, setSyncState] = useState<TimerSync>({
    sessionTime: 0,
    isTimerActive: false,
    isRest: false,
    sessionType: 'pomodoro',
    pomodoroTime: 1500,
    shortBreakTime: 300,
  });

  const closing = useRef(false);
  const hasSyncedRef = useRef(false);
  const lastRenderedSecsRef = useRef<number>(-1);
  const customColors = useRef({ focus: '#E11D48', brk: '#10B981', longBrk: '#F59E0B', chrono: '#3B82F6' });
  const lastSync = useRef<TimerSync & { tsMono: number }>({
    sessionTime: 0,
    isTimerActive: false,
    isRest: false,
    sessionType: 'pomodoro',
    pomodoroTime: 1500,
    shortBreakTime: 300,
    tsMono: performance.now(),
  });

  function resolveIsLongBreak(s: TimerSync): boolean {
    return !!(s.isRest && s.pomodoroGoal && s.pomodoroSessions && s.pomodoroSessions > 0 && s.pomodoroSessions % s.pomodoroGoal === 0);
  }

  function updateLabel(s: TimerSync) {
    if (s.pomodoroComplete && !s.isRest) setLabel('Completado');
    else if (s.isRest) {
      setLabel(resolveIsLongBreak(s) ? 'Descanso largo' : 'Descanso');
    } else if (s.isTimerActive) setLabel('Concentrado');
    else setLabel('Pausado');
  }

  function updateColor(s: TimerSync) {
    const cc = customColors.current;
    if (s.pomodoroComplete && !s.isRest) {
      setColor(cc.chrono);
    } else if (s.isRest) {
      setColor(resolveIsLongBreak(s) ? cc.longBrk : cc.brk);
    } else if (s.sessionType === 'pomodoro') setColor(cc.focus);
    else setColor(cc.chrono);
  }

  function applySettings(p: SettingsSync) {
    const bgMode = p.floatingBgMode || 'custom';
    setBgColor(bgMode === 'app' ? (p.appBgColor || '#020203') : (p.floatingBgColor || '#020203'));
    setFontKey(p.floatingFont && FONTS[p.floatingFont] ? p.floatingFont : 'led');
    if (p.floatingClockStyle && ['circular', 'wall', 'minimal', 'led'].includes(p.floatingClockStyle)) {
      setClockStyle(p.floatingClockStyle);
    }
    setHideInFocus(!!p.floatingHideInFocus);
    if (p.floatingAnimationType && ANIMATIONS[p.floatingAnimationType]) {
      setAnimType(p.floatingAnimationType);
    }
    customColors.current = {
      focus: p.timerFocusColor || '#E11D48',
      brk: p.timerBreakColor || '#10B981',
      longBrk: p.timerLongBreakColor || '#F59E0B',
      chrono: p.timerChronoColor || '#3B82F6',
    };
    updateColor(lastSync.current);
  }

  function updateDisplay(force = false) {
    const s = lastSync.current;
    const elapsedDelta = s.isTimerActive ? Math.max(0, Math.floor((performance.now() - s.tsMono) / 1000)) : 0;
    const elapsed = s.sessionTime + elapsedDelta;
    let display: number;
    if (s.pomodoroComplete && !s.isRest) {
      display = 0;
    } else if (s.sessionType === 'pomodoro' && !s.isRest) {
      display = Math.max(0, (s.pomodoroTime || 1500) - elapsed);
    } else if (s.isRest) {
      const restElapsed = Math.max(0, elapsed - (s.restStartTime ?? s.sessionTime));
      const restDuration = resolveIsLongBreak(s) && s.longBreakTime ? s.longBreakTime : (s.shortBreakTime || 300);
      display = Math.max(0, restDuration - restElapsed);
    } else {
      display = elapsed;
    }

    if (!force && display === lastRenderedSecsRef.current) return;
    lastRenderedSecsRef.current = display;
    setDisplaySecs(display);
    const m = Math.floor(display / 60);
    const sec = display % 60;
    setTime(`${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`);
  }

  useEffect(() => {
    const bg = bgColor;
    document.documentElement.style.backgroundColor = bg;
    document.body.style.backgroundColor = bg;
    document.body.style.margin = '0';
    document.body.style.padding = '0';
    document.body.style.overflow = 'hidden';
  }, [bgColor]);

  useEffect(() => {
    let disposed = false;
    let tick: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let unlistenTimerFn: (() => void) | null = null;
    let unlistenSettingsFn: (() => void) | null = null;

    const scheduleTick = (forceRender = false) => {
      if (tick !== null) {
        clearTimeout(tick);
        tick = null;
      }
      if (disposed) return;
      updateDisplay(forceRender);
      const s = lastSync.current;
      if (s.isTimerActive && (!s.pomodoroComplete || s.isRest) && document.visibilityState === 'visible') {
        const subSecMs = (performance.now() - s.tsMono) % 1000;
        const delay = Math.max(120, Math.round(1012 - subSecMs));
        tick = setTimeout(() => scheduleTick(false), delay);
      }
    };

    const handleVisibility = () => {
      scheduleTick(true);
    };

    (async () => {
      try {
        const [u1, u2] = await Promise.all([
          listen('timer:sync', (e: any) => {
            if (disposed) return;
            try {
              const p: TimerSync = typeof e.payload === 'string' ? JSON.parse(e.payload) : e.payload;
              hasSyncedRef.current = true;
              lastSync.current = { ...p, tsMono: performance.now() };
              setSyncState(p);
              updateLabel(p);
              updateColor(p);
              scheduleTick(true);
            } catch { /* noop */ }
          }),
          listen('settings:sync', (e: any) => {
            if (disposed) return;
            try {
              const p: SettingsSync = typeof e.payload === 'string' ? JSON.parse(e.payload) : e.payload;
              applySettings(p);
            } catch { /* noop */ }
          }),
        ]);
        if (disposed) {
          u1();
          u2();
          return;
        }
        unlistenTimerFn = u1;
        unlistenSettingsFn = u2;
        emit('settings:sync:request').catch(() => {});
        emit('timer:sync:request').catch(() => {});

        // Reintento de seguridad si la ventana principal tardó en responder
        retryTimer = setTimeout(() => {
          if (!disposed && !hasSyncedRef.current) {
            emit('settings:sync:request').catch(() => {});
            emit('timer:sync:request').catch(() => {});
          }
        }, 350);
      } catch { /* noop */ }
    })();

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      if (tick !== null) clearTimeout(tick);
      if (retryTimer !== null) clearTimeout(retryTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (unlistenTimerFn) unlistenTimerFn();
      if (unlistenSettingsFn) unlistenSettingsFn();
    };
  }, []);

  async function startDrag(e: React.MouseEvent) {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('.close-btn') || t.closest('.floating-timer-action')) return;
    try { await getCurrentWindow().startDragging(); } catch { /* noop */ }
  }

  function handleToggleActive(e: React.MouseEvent) {
    e.stopPropagation();
    emit('timer:toggle').catch(() => {});
  }

  async function closeTimer() {
    if (closing.current) return;
    closing.current = true;
    setCloseError('');
    try { await invoke('close_floating_timer'); }
    catch { setCloseError('No se pudo cerrar. Pulsa la X para reintentar.'); }
    finally { closing.current = false; }
  }

  const s = syncState;
  const isActive = s.isTimerActive;
  const isPomodoro = s.sessionType === 'pomodoro';
  const hideTime = hideInFocus && isActive;
  const showAnimation = hideTime && isPomodoro;
  const AnimComponent = showAnimation && animType && ANIMATIONS[animType]
    ? ANIMATIONS[animType].component
    : null;
  const pomodoroComplete = !!(s.pomodoroComplete && !s.isRest);
  const isLongBreak = resolveIsLongBreak(s);
  const totalSeconds = s.isRest
    ? (isLongBreak && s.longBreakTime ? s.longBreakTime : (s.shortBreakTime || 300))
    : isPomodoro ? (s.pomodoroTime || 1500) : 60;
  const foreground = timerForeground(bgColor);

  return (
    <div
      className="floating-timer-surface"
      onMouseDown={startDrag}
      style={{
        width: '100vw', height: '100vh', overflow: 'hidden',
        background: bgColor, color: foreground, '--floating-contrast': foreground, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        cursor: 'grab', userSelect: 'none', WebkitUserSelect: 'none',
        position: 'relative', gap: 3, padding: '8px 14px', boxSizing: 'border-box',
      } as CSSProperties}
    >
      {!pomodoroComplete && (
        <button
          type="button"
          className="floating-timer-action"
          aria-label={isActive ? 'Pausar temporizador' : 'Reanudar temporizador'}
          title={isActive ? 'Pausar' : 'Reanudar'}
          onMouseDown={e => e.stopPropagation()}
          onClick={handleToggleActive}
          style={{
            position: 'absolute', top: 6, left: 6, zIndex: 20,
            width: 24, height: 24, borderRadius: 7,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: foreground, cursor: 'pointer', lineHeight: 1,
            background: 'transparent', border: 'none', padding: 0,
          }}
        >
          {isActive ? (
            <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor">
              <rect x="3.5" y="2.5" width="3.2" height="11" rx="1" />
              <rect x="9.3" y="2.5" width="3.2" height="11" rx="1" />
            </svg>
          ) : (
            <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor">
              <path d="M4.2 2.8a.9.9 0 0 1 1.36-.77l8.2 5.2a.9.9 0 0 1 0 1.54l-8.2 5.2A.9.9 0 0 1 4.2 13.2V2.8Z" />
            </svg>
          )}
        </button>
      )}

      <button type="button"
        className="close-btn floating-timer-close"
        aria-label="Cerrar timer"
        onMouseDown={e => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); void closeTimer(); }}
        title={closeError || 'Cerrar timer'}
        style={{
          position: 'absolute', top: 6, right: 6, zIndex: 20,
          width: 24, height: 24, borderRadius: 7,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: foreground, cursor: 'pointer', lineHeight: 1,
          background: 'transparent',
          border: 'none',
          padding: 0,
          ...(closeError ? { opacity: 1 } : {}),
        }}
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <line x1="4" y1="4" x2="12" y2="12" />
          <line x1="12" y1="4" x2="4" y2="12" />
        </svg>
      </button>
      {closeError && <span role="alert" style={{ position: 'absolute', bottom: 4, left: 8, right: 8, fontSize: 9, color: '#fca5a5', textAlign: 'center' }}>{closeError}</span>}

      <div style={{ height: 15, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 28px', width: '100%', boxSizing: 'border-box', flexShrink: 0 }}>
        {!showAnimation && !pomodoroComplete && (
          <span style={{
            fontFamily: 'var(--font-primary)', fontWeight: 600, fontSize: 9.2,
            color: foreground, letterSpacing: '0.09em', textTransform: 'uppercase',
            opacity: hideTime ? 0 : 0.82, lineHeight: 1,
            transition: 'opacity 300ms',
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            {hideTime ? '●●●' : label}
          </span>
        )}
      </div>

      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2,
        minHeight: 48, width: '100%', maxWidth: '100%', flexShrink: 0, overflow: 'hidden',
        opacity: (!pomodoroComplete && hideTime && !showAnimation) ? 0 : 1,
        transition: 'opacity 400ms',
      }}>
        {pomodoroComplete ? (
          <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            gap: 5, padding: '0 8px', textAlign: 'center',
          }}>
            <span style={{
              fontFamily: 'var(--font-primary)', fontWeight: 500, fontSize: 11,
              color, letterSpacing: '0.01em', lineHeight: 1.3,
            }}>
              Te espera un descanso
            </span>
            <span style={{
              fontFamily: 'var(--font-primary)', fontWeight: 400, fontSize: 7.5,
              color, opacity: 0.45, letterSpacing: '0.1em', textTransform: 'uppercase', lineHeight: 1,
            }}>
              Completado
            </span>
          </div>
        ) : showAnimation && AnimComponent ? (
          <AnimComponent color={color} />
        ) : (
          <StudyClockFace
            styleType={clockStyle}
            timeStr={time}
            displaySeconds={displaySecs}
            totalSeconds={totalSeconds}
            isPomodoro={isPomodoro}
            isBreak={!!s.isRest}
            isActive={!!isActive}
            color={`color-mix(in srgb, ${color} 72%, ${foreground})`}
            fontKey={fontKey}
            compact
            compactSize={clockStyle === 'wall' ? 48 : 66}
          />
        )}
      </div>
    </div>
  );
}
