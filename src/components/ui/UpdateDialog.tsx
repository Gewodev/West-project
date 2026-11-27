import React, { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Download,
  ShieldCheck,
  RefreshCw,
  Check,
  AlertCircle,
  ArrowRight,
  Loader2,
} from 'lucide-react';
import { updaterStore, closeUpdateDialog } from '../../lib/updaterStore';
import { fmtBytes, fmtEta, fmtSpeed } from '../../lib/appUpdater';
import WestLogo from './WestLogo';

const STEPS: { key: 'downloading' | 'verifying' | 'installing' | 'restarting'; label: string }[] = [
  { key: 'downloading', label: 'Descargar' },
  { key: 'verifying', label: 'Verificar firma' },
  { key: 'installing', label: 'Instalar' },
  { key: 'restarting', label: 'Reiniciar' },
];

export default function UpdateDialog() {
  const state = useSyncExternalStore(
    updaterStore.subscribe,
    updaterStore.snapshot,
    updaterStore.snapshot
  );
  const open = useSyncExternalStore(
    updaterStore.subscribe,
    updaterStore.isDialogOpen,
    updaterStore.isDialogOpen
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeUpdateDialog();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  if (!open) return null;

  const isDownloading = state.status === 'downloading';
  const isReady = state.status === 'ready' || state.status === 'installed';
  const isError = state.status === 'error';
  const pct = Math.max(0, Math.min(100, Math.round((state.progress || 0) * 100)));

  const currentPhaseIdx =
    state.phase === 'downloading'
      ? 0
      : state.phase === 'verifying'
        ? 1
        : state.phase === 'installing'
          ? 2
          : state.phase === 'restarting' || isReady
            ? 3
            : -1;

  return createPortal(
    <div
      className="west-update-dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Actualización de West"
      data-no-drag=""
      onClick={() => closeUpdateDialog()}
    >
      <div className="west-update-dialog" data-no-drag="" onClick={e => e.stopPropagation()}>
        <header className="west-update-dialog-head">
          <div className="west-update-dialog-title">
            <span className="west-update-dialog-icon">
              <WestLogo size={18} />
            </span>
            <div>
              <h3>{state.version ? `Actualización a West ${state.version}` : 'Actualización de West'}</h3>
              <p>
                {state.currentVersion ? `Versión actual v${state.currentVersion}` : 'Instalación de escritorio'}
                {state.version && (
                  <>
                    <ArrowRight size={11} style={{ display: 'inline', verticalAlign: '-1px', margin: '0 5px' }} />
                    <strong>v{state.version}</strong>
                  </>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="west-update-dialog-close"
            data-no-drag=""
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              closeUpdateDialog();
            }}
            title={isDownloading ? 'Seguir descargando en segundo plano' : 'Cerrar'}
            aria-label="Cerrar diálogo de actualización"
          >
            <X size={15} />
          </button>
        </header>

        {/* 4-Step Pipeline (Frame style) */}
        <ol className="west-update-steps" aria-label="Progreso de actualización">
          {STEPS.map((step, idx) => {
            const done = isReady ? idx <= 2 : currentPhaseIdx > idx;
            const active = !isReady && currentPhaseIdx === idx && !isError;
            return (
              <li
                key={step.key}
                className={`west-update-step ${done ? 'is-done' : active ? 'is-active' : ''}`}
              >
                <span className="west-update-step-dot">
                  {done ? (
                    <Check size={10.5} strokeWidth={2.5} />
                  ) : active ? (
                    <Loader2 size={10.5} className="spin" />
                  ) : (
                    <span>{idx + 1}</span>
                  )}
                </span>
                <span className="west-update-step-label">{step.label}</span>
              </li>
            );
          })}
        </ol>

        {/* Progress Telemetry or Notes */}
        {isDownloading ? (
          <div className="west-update-telemetry">
            <div className="west-update-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <div className="west-update-stats">
              <span>
                {pct}% ·{' '}
                {state.size > 0
                  ? `${fmtBytes(state.downloaded)} / ${fmtBytes(state.size)}`
                  : 'Preparando paquete…'}
              </span>
              <span>
                {state.speed > 0 ? `${fmtSpeed(state.speed)} · ` : ''}
                {state.remainingMs > 0 ? `~${fmtEta(state.remainingMs)}` : ''}
              </span>
            </div>
          </div>
        ) : isError ? (
          <div className="west-update-error-box" role="alert">
            <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <strong>No se pudo completar la actualización</strong>
              <p>{state.error || 'Error inesperado al descargar o verificar el paquete.'}</p>
            </div>
          </div>
        ) : (
          <div className="west-update-notes-box">
            <div className="west-update-notes-meta">
              <ShieldCheck size={13.5} style={{ color: 'var(--success)' }} />
              <span>Firma criptográfica verificada · Tus apuntes, cursos y música se conservan intactos.</span>
            </div>
            {state.notes && (
              <pre className="west-update-notes-body">{state.notes}</pre>
            )}
          </div>
        )}

        <footer className="west-update-dialog-foot" data-no-drag="">
          <button
            type="button"
            className="btn-secondary"
            data-no-drag=""
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              if (isDownloading) {
                closeUpdateDialog();
              } else {
                updaterStore.dismiss(state.version || '');
              }
            }}
          >
            {isDownloading ? 'Ocultar en barra' : 'Más tarde'}
          </button>

          {isError ? (
            <button
              type="button"
              className="btn-primary"
              data-no-drag=""
              onClick={e => {
                e.preventDefault();
                e.stopPropagation();
                void updaterStore.check(true);
              }}
            >
              <RefreshCw size={13.5} /> Reintentar
            </button>
          ) : isReady ? (
            <button
              type="button"
              className="btn-primary"
              data-no-drag=""
              onClick={e => {
                e.preventDefault();
                e.stopPropagation();
                void updaterStore.install(true);
              }}
            >
              <RefreshCw size={13.5} /> Reiniciar ahora
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary"
              data-no-drag=""
              disabled={isDownloading || state.status === 'checking'}
              onClick={e => {
                e.preventDefault();
                e.stopPropagation();
                void updaterStore.install();
              }}
            >
              {isDownloading ? (
                <>
                  <Loader2 size={13.5} className="spin" /> Actualizando…
                </>
              ) : (
                <>
                  <Download size={13.5} /> Actualizar ahora
                </>
              )}
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body
  );
}
