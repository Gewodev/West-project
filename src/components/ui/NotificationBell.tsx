import { useAppSlice } from '../../store/AppContext';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X, Info, CheckCircle2, AlertCircle, Download, RefreshCw, Loader2, Flag } from 'lucide-react';
import { format } from 'date-fns';
import { fmtClock } from '../../store/AppContext';
import { updaterStore, openUpdateDialog } from '../../lib/updaterStore';
import { applyUpdate, relaunchApp } from '../../lib/appUpdate';
import { openQuickReport } from '../../lib/quickReport';
import WestLogo from './WestLogo';

export default function NotificationBell({ compact = false }: { compact?: boolean } = {}) {
  const { notifications, removeNotification, clearNotifications, settings, addNotification } = useAppSlice([
    'notifications',
    'removeNotification',
    'clearNotifications',
    'settings',
    'addNotification',
  ]);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const [busy, setBusy] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = trigger.current?.getBoundingClientRect();
      if (!r) return;
      const panelWidth = 348;
      const panelHeight = 360;
      if (compact) {
        const openDown = r.top < 180;
        const top = openDown
          ? Math.max(12, Math.min(r.bottom + 8, innerHeight - panelHeight))
          : Math.max(12, Math.min(r.top - 260, innerHeight - panelHeight));
        const left = Math.max(12, Math.min(r.left, innerWidth - panelWidth - 12));
        setPosition({ top, left });
      } else {
        setPosition({
          top: Math.max(12, Math.min(r.bottom + 8, innerHeight - panelHeight)),
          left: Math.max(12, Math.min(r.right - panelWidth, innerWidth - panelWidth - 12)),
        });
      }
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, compact]);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const runAction = async (action: { label: string; kind: 'relaunch' | 'open-url' | 'update'; url?: string; sha256?: string }) => {
    if (busy) return;
    if (action.kind === 'relaunch') {
      await relaunchApp();
      return;
    }
    if (action.kind === 'update') {
      if (action.url && action.sha256) {
        setBusy(true);
        try {
          const res = await applyUpdate(action.url, action.sha256);
          addNotification(res.message, res.ok ? 'success' : 'error');
        } catch (err) {
          addNotification(String(err), 'error');
        }
        setBusy(false);
      } else {
        setOpen(false);
        openUpdateDialog();
        const snap = updaterStore.snapshot();
        if (snap.status === 'available') {
          void updaterStore.install();
        }
      }
      return;
    }
    const url = action.url;
    if (!url) return;
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(url);
    } catch {
      try {
        window.open(url, '_blank', 'noopener');
      } catch {
        /* the browser refused to open it */
      }
    }
  };

  const icons = {
    success: <CheckCircle2 size={15} strokeWidth={1.75} />,
    error: <AlertCircle size={15} strokeWidth={1.75} />,
    info: <Info size={15} strokeWidth={1.75} />,
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={compact ? 'orca-sidebar-icon-btn orca-sidebar-bell-btn' : 'notification-trigger'}
        aria-label="Notificaciones"
        title="Notificaciones"
        aria-expanded={open}
        aria-controls="notification-panel"
        onClick={() => setOpen(!open)}
      >
        <Bell size={compact ? 13.5 : 15} strokeWidth={1.65} />
        {notifications.length > 0 &&
          (compact ? (
            <span className="orca-bell-dot" aria-label={`${notifications.length} avisos`}>
              {notifications.length > 9 ? '9+' : notifications.length}
            </span>
          ) : (
            <span className="notification-trigger-count">{notifications.length > 9 ? '9+' : notifications.length}</span>
          ))}
      </button>

      {open &&
        createPortal(
          <div ref={panel} id="notification-panel" role="dialog" aria-label="Notificaciones" className="notification-panel" style={position}>
            <div className="notification-panel-header">
              <div className="notification-panel-title-group">
                <WestLogo size={17} alt="West" />
                <h2>Notificaciones</h2>
                {notifications.length > 0 && <span className="notification-count-pill">{notifications.length}</span>}
              </div>
              <div className="notification-panel-actions">
                {notifications.length > 0 && (
                  <button type="button" className="notification-clear-btn" onClick={clearNotifications}>
                    Limpiar
                  </button>
                )}
                <button type="button" className="notification-close-btn" aria-label="Cerrar notificaciones" onClick={() => setOpen(false)}>
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="notification-list">
              {notifications.length === 0 ? (
                <div className="notification-empty">
                  <WestLogo size={22} variant="mono" />
                  <span>Sin avisos pendientes</span>
                </div>
              ) : (
                [...notifications].reverse().map(n => (
                  <article key={n.id} className={`notification-item notification-${n.type}`}>
                    <span className="notification-item-icon" aria-hidden="true">
                      {icons[n.type as keyof typeof icons] || icons.info}
                    </span>
                    <div className="notification-item-body">
                      <p>{n.message}</p>
                      {n.action && (
                        <button type="button" className="notification-action" disabled={busy} onClick={() => void runAction(n.action!)}>
                          {busy ? (
                            <Loader2 size={12.5} className="spin" />
                          ) : n.action.kind === 'relaunch' ? (
                            <RefreshCw size={12.5} />
                          ) : (
                            <Download size={12.5} />
                          )}
                          <span>{busy ? 'Actualizando…' : n.action.label}</span>
                        </button>
                      )}
                      <div className="notification-item-footer">
                        <time>
                          {(() => {
                            try {
                              return fmtClock(format(new Date(n.timestamp), 'HH:mm'), settings.timeFormat);
                            } catch {
                              return '—';
                            }
                          })()}
                        </time>
                        {n.type === 'error' && (
                          <button
                            type="button"
                            className="notification-report-btn"
                            aria-label={`Reportar error: ${n.message}`}
                            onClick={() => {
                              setOpen(false);
                              requestAnimationFrame(() => {
                                void openQuickReport({
                                  kind: 'problem',
                                  errorMessage: n.message,
                                });
                              });
                            }}
                          >
                            <Flag size={10.5} />
                            <span>Reportar</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="notification-dismiss-btn"
                      aria-label={`Eliminar aviso: ${n.message}`}
                      onClick={() => removeNotification(n.id)}
                    >
                      <X size={13} />
                    </button>
                  </article>
                ))
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
