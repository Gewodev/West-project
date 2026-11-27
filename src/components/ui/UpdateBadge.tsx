import React, { useSyncExternalStore } from 'react';
import { Download, AlertCircle, CheckCircle2 } from 'lucide-react';
import { updaterStore, openUpdateDialog } from '../../lib/updaterStore';

/**
 * Insignia testigo minimalista en la barra superior (inspirada en Frame).
 * Permanece invisible cuando West está actualizado y aparece solo cuando existe
 * una versión disponible, en descarga (anillo SVG circular vivo) o lista para reiniciar.
 */
export default function UpdateBadge() {
  const state = useSyncExternalStore(
    updaterStore.subscribe,
    updaterStore.snapshot,
    updaterStore.snapshot
  );

  if (
    state.status !== 'available' &&
    state.status !== 'downloading' &&
    state.status !== 'ready' &&
    state.status !== 'error'
  ) {
    return null;
  }

  const pct = Math.max(0, Math.min(100, Math.round((state.progress || 0) * 100)));
  const r = 6.5;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - pct / 100);

  const label =
    state.status === 'downloading'
      ? `Descargando actualización (${pct}%)`
      : state.status === 'ready'
        ? `West ${state.version || ''} lista para reiniciar`
        : state.status === 'error'
          ? 'Error al actualizar West'
          : `Nueva versión ${state.version || ''} disponible`;

  return (
    <button
      type="button"
      className={`west-update-badge is-${state.status}`}
      onClick={() => openUpdateDialog()}
      title={label}
      aria-label={label}
      data-no-drag=""
    >
      {state.status === 'downloading' ? (
        <>
          <svg className="west-update-ring" width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
            <circle cx="9" cy="9" r={r} className="west-update-ring-track" strokeWidth="2" fill="none" />
            <circle
              cx="9"
              cy="9"
              r={r}
              className="west-update-ring-fill"
              strokeWidth="2"
              fill="none"
              strokeDasharray={circ}
              strokeDashoffset={offset}
              transform="rotate(-90 9 9)"
            />
          </svg>
          <span className="west-update-badge-text">{pct}%</span>
        </>
      ) : state.status === 'ready' ? (
        <>
          <CheckCircle2 size={12.5} strokeWidth={2} />
          <span className="west-update-badge-text">Reiniciar</span>
        </>
      ) : state.status === 'error' ? (
        <>
          <AlertCircle size={12.5} strokeWidth={2} />
          <span className="west-update-badge-text">Reintentar</span>
        </>
      ) : (
        <>
          <span className="west-update-dot" aria-hidden="true" />
          <Download size={12} strokeWidth={1.9} />
          {state.version && <span className="west-update-badge-text">v{state.version}</span>}
        </>
      )}
    </button>
  );
}
