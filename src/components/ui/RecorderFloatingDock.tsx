import { memo, useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, Loader2, Maximize2, Pause, Play, Square } from 'lucide-react';
import { recorderSessionStore } from '../../lib/recorderSessionStore';
import './recorder-floating.css';

const WAVE_WEIGHTS = [0.34, 0.52, 0.72, 0.9, 1.0, 0.84, 0.95, 0.76, 0.6, 0.46, 0.64, 0.38];

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default memo(function RecorderFloatingDock({ onOpenRecorder }: { onOpenRecorder: () => void }) {
  const state = useSyncExternalStore(
    recorderSessionStore.subscribe,
    recorderSessionStore.snapshot,
    recorderSessionStore.snapshot
  );
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const visible = (state.recording || state.saving) && !state.studioMounted;

  useEffect(() => {
    if (!visible) return;
    const applyLevel = (level: number) => {
      const amp = state.paused ? 0 : Math.min(1, Math.max(0, level) * 1.35);
      for (let idx = 0; idx < WAVE_WEIGHTS.length; idx++) {
        const el = barRefs.current[idx];
        if (!el) continue;
        const scale = state.paused
          ? 0.18
          : Math.max(0.16, Math.min(1, 0.16 + amp * WAVE_WEIGHTS[idx] * 0.84));
        el.style.transform = `scaleY(${scale.toFixed(3)})`;
      }
    };
    if (state.paused) {
      applyLevel(0);
      return;
    }
    applyLevel(recorderSessionStore.getLiveLevel());
    return recorderSessionStore.subscribeLevel(level => applyLevel(level));
  }, [visible, state.paused]);

  if (!visible) return null;

  return createPortal(
    <aside
      className="west-recorder-dock"
      role="status"
      aria-live="polite"
      aria-label="Grabación en segundo plano"
      data-paused={state.paused}
      data-speaking={state.liveSpeaking}
      data-saving={state.saving}
      data-no-drag=""
      onMouseDown={e => e.stopPropagation()}
    >
      <div className="west-recorder-dock-head" data-no-drag="">
        <span className="west-recorder-dock-status">
          <span className="west-recorder-dock-dot" aria-hidden="true" />
          <span className="west-recorder-dock-label">
            {state.saving
              ? 'Guardando…'
              : state.paused
                ? 'En pausa'
                : state.liveSpeaking
                  ? 'Voz detectada'
                  : 'Grabando'}
          </span>
          {state.bookmarks.length > 0 && (
            <span className="west-recorder-dock-marks" title={`${state.bookmarks.length} marca(s)`}>
              {state.bookmarks.length} m
            </span>
          )}
        </span>
        <span className="west-recorder-dock-clock">{formatClock(state.elapsedSec)}</span>
      </div>

      <div className="west-recorder-dock-wave" aria-hidden="true">
        {WAVE_WEIGHTS.map((_weight, idx) => (
          <span
            key={idx}
            ref={el => {
              barRefs.current[idx] = el;
            }}
          />
        ))}
      </div>

      <div className="west-recorder-dock-actions" data-no-drag="">
        <div className="west-recorder-dock-left">
          <button
            type="button"
            className="west-recorder-dock-icon"
            disabled={state.saving}
            onClick={() => recorderSessionStore.togglePause()}
            aria-label={state.paused ? 'Reanudar grabación' : 'Pausar grabación'}
            title={state.paused ? 'Reanudar' : 'Pausar'}
          >
            {state.paused ? <Play size={13} fill="currentColor" /> : <Pause size={13} />}
          </button>
          <button
            type="button"
            className="west-recorder-dock-icon"
            disabled={state.saving}
            onClick={() => recorderSessionStore.addBookmark()}
            aria-label="Añadir marca de tiempo"
            title="Añadir marca de tiempo"
          >
            <Bookmark size={13} />
          </button>
          <button
            type="button"
            className="west-recorder-dock-icon"
            onClick={onOpenRecorder}
            aria-label="Abrir Grabadora"
            title="Volver a Grabadora"
          >
            <Maximize2 size={13} />
          </button>
        </div>

        <button
          type="button"
          className="west-recorder-dock-stop"
          disabled={state.saving}
          onClick={() => recorderSessionStore.stopAndSave()}
          aria-label="Detener y guardar grabación"
        >
          {state.saving ? <Loader2 size={12} className="spin" /> : <Square size={10} fill="currentColor" />}
          <span>{state.saving ? 'Guardando' : 'Detener'}</span>
        </button>
      </div>
    </aside>,
    document.body
  );
});
