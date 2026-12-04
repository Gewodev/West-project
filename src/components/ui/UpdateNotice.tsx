import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Download, Loader2, RefreshCw, X } from 'lucide-react';
import { updaterStore, openUpdateDialog } from '../../lib/updaterStore';
import { fmtEta, fmtSpeed } from '../../lib/appUpdater';
import WestLogo from './WestLogo';
import '../../update-notice.css';

/**
 * Aviso discreto no bloqueante de actualización en la esquina.
 * Se oculta al instante cuando el usuario pulsa X, «Más tarde» o Escape, o al abrir UpdateDialog
 * (manteniendo intacto el testigo UpdateBadge en la barra superior y Ajustes).
 */
export default function UpdateNotice() {
  const state = useSyncExternalStore(
    updaterStore.subscribe,
    updaterStore.snapshot,
    updaterStore.snapshot
  );
  const dialogOpen = useSyncExternalStore(
    updaterStore.subscribe,
    updaterStore.isDialogOpen,
    updaterStore.isDialogOpen
  );
  const dismissRev = useSyncExternalStore(
    updaterStore.subscribe,
    updaterStore.getDismissRevision,
    updaterStore.getDismissRevision
  );
  const [restarting, setRestarting] = useState(false);

  const version = state.version || '';
  const visibleStatus =
    state.status === 'available' ||
    state.status === 'downloading' ||
    state.status === 'ready';
  const noticeDismissed = dismissRev >= 0 && updaterStore.isNoticeDismissed(version);
  const isVisible = !dialogOpen && !noticeDismissed && visibleStatus;

  const handleDismiss = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    updaterStore.dismiss(version);
  };

  useEffect(() => {
    if (!isVisible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        updaterStore.dismiss(version);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isVisible, version]);

  useEffect(() => {
    if (state.status !== 'ready') setRestarting(false);
  }, [state.status]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isVisible) {
      document.body.dataset.westUpdateNotice = '1';
      return () => {
        delete document.body.dataset.westUpdateNotice;
      };
    }
    delete document.body.dataset.westUpdateNotice;
  }, [isVisible]);

  if (!isVisible) return null;

  const percent = Math.round((state.progress ?? 0) * 100);

  return createPortal(
    <aside
      className="west-update-notice"
      role="status"
      aria-live="polite"
      data-update-status={state.status}
      data-no-drag=""
      onMouseDown={e => e.stopPropagation()}
    >
      <div className="west-update-notice-head" data-no-drag="">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
          <WestLogo size={16} />
          <span className="west-update-notice-tag">
            {state.status === 'ready' ? 'Listo para reiniciar' : 'Actualización'}
          </span>
        </span>
        <button
          type="button"
          className="west-update-notice-close"
          data-no-drag=""
          aria-label="Cerrar aviso de actualización"
          title={state.status === 'downloading' ? 'Ocultar aviso (la descarga continúa en la barra superior)' : 'Descartar aviso'}
          onClick={handleDismiss}
        >
          <X size={15} />
        </button>
      </div>
      <h3>
        {state.status === 'ready'
          ? `West ${version} lista para usar`
          : version
            ? `West ${version} está disponible`
            : 'Hay una versión nueva'}
      </h3>

      {state.status === 'downloading' ? (
        <div
          className="west-update-progress"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          data-no-drag=""
          onClick={e => {
            e.stopPropagation();
            openUpdateDialog();
          }}
          style={{ cursor: 'pointer' }}
          title="Ver detalles de descarga"
        >
          <span style={{ width: percent + '%' }} />
          <small>
            Descargando… {percent}%
            {state.speed > 0 ? ` · ${fmtSpeed(state.speed)}` : ''}
            {state.remainingMs > 0 ? ` · ${fmtEta(state.remainingMs)}` : ''}
          </small>
        </div>
      ) : state.status === 'error' ? (
        <div style={{ color: 'var(--error)', fontSize: 12.5, lineHeight: 1.55 }}>
          <p>{state.error}</p>
        </div>
      ) : (
        <p>
          {state.status === 'ready'
            ? 'Reinicia West para aplicar la nueva versión. Puedes hacerlo ahora o más tarde desde la barra superior.'
            : 'Tus notas, cursos, música y actividad se conservan durante la actualización.'}
        </p>
      )}

      {state.status === 'available' && (
        <footer data-no-drag="">
          <button type="button" className="btn-secondary" data-no-drag="" onClick={handleDismiss}>
            Más tarde
          </button>
          <button
            type="button"
            className="btn-primary"
            data-no-drag=""
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              openUpdateDialog();
              void updaterStore.install();
            }}
          >
            <Download size={14} />
            Actualizar
            <ArrowUpRight size={14} />
          </button>
        </footer>
      )}

      {state.status === 'ready' && (
        <footer data-no-drag="">
          <button type="button" className="btn-secondary" data-no-drag="" disabled={restarting} onClick={handleDismiss}>
            Más tarde
          </button>
          <button
            type="button"
            className="btn-primary"
            data-no-drag=""
            disabled={restarting}
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
              setRestarting(true);
              void updaterStore.install(true).finally(() => {
                window.setTimeout(() => setRestarting(false), 4000);
              });
            }}
          >
            {restarting ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
            {restarting ? 'Reiniciando…' : 'Reiniciar ahora'}
          </button>
        </footer>
      )}

      {state.status === 'error' && (
        <footer data-no-drag="">
          <button type="button" className="btn-secondary" data-no-drag="" onClick={handleDismiss}>
            Cerrar
          </button>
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
            Reintentar
          </button>
        </footer>
      )}
    </aside>,
    document.body
  );
}
