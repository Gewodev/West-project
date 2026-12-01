import React, { useState, useSyncExternalStore } from 'react';
import {
  RefreshCw, Download, CheckCircle2, AlertCircle, Sparkles,
  ShieldCheck, ArrowUpRight, Loader2, PackageCheck
} from 'lucide-react';
import { updaterStore, openUpdateDialog } from '../../lib/updaterStore';
import { fmtBytes, fmtEta, fmtSpeed } from '../../lib/appUpdater';
import { fmtClock, useAppSlice } from '../../store/AppContext';
import { isTauri } from '../../lib/tauri';
import WestSelect from './WestSelect';
import toast from 'react-hot-toast';

export default function AnguUpdatesSettings({ appVersion }: { appVersion: string }) {
  const { settings, updateSettings, addNotification } = useAppSlice([
    'settings',
    'updateSettings',
    'addNotification',
  ]);
  const updaterState = useSyncExternalStore(
    updaterStore.subscribe,
    updaterStore.snapshot,
    updaterStore.snapshot
  );
  const [lastCheckedAt, setLastCheckedAt] = useState<string>(() => {
    try {
      return localStorage.getItem('west_last_update_check_ts') || 'Hoy';
    } catch {
      return 'Hoy';
    }
  });

  const handleManualCheck = async () => {
    const now = new Date();
    const stamp = fmtClock(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`, settings.timeFormat);
    if (!isTauri()) {
      toast('En modo desarrollo web, el canal de actualización está simulado como al día.');
      setLastCheckedAt(`Hoy a las ${stamp}`);
      return;
    }
    await updaterStore.check(true);
    const doneNow = new Date();
    const doneStamp = fmtClock(`${String(doneNow.getHours()).padStart(2, '0')}:${String(doneNow.getMinutes()).padStart(2, '0')}`, settings.timeFormat);
    const formatted = `Hoy a las ${doneStamp}`;
    setLastCheckedAt(formatted);
    try {
      localStorage.setItem('west_last_update_check_ts', formatted);
    } catch {}

    const snap = updaterStore.snapshot();
    if (snap.status === 'available') {
      addNotification(`Nueva versión ${snap.version} disponible para descargar`, 'info');
    } else if (snap.status === 'up-to-date') {
      addNotification('Estás utilizando la versión más reciente de West', 'success');
    }
  };

  const isChecking = updaterState.status === 'checking';
  const isDownloading = updaterState.status === 'downloading';
  const isAvailable = updaterState.status === 'available';
  const isReady = updaterState.status === 'ready';
  const progressPct = Math.round((updaterState.progress ?? 0) * 100);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* ─── Status Hero Card (ANGU CheckForUpdatesRow style) ─── */}
      <div
        className="angu-block"
        style={{
          padding: 20,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
          background: isAvailable || isReady
            ? 'color-mix(in srgb, var(--accent) 8%, var(--canvas))'
            : 'var(--canvas)',
          borderColor: isAvailable || isReady ? 'var(--accent)' : 'var(--line)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 10,
              background: isAvailable || isReady ? 'var(--tint)' : 'var(--surface-1)',
              border: '1px solid var(--line)',
              color: isAvailable || isReady ? 'var(--accent)' : 'var(--success)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {isChecking || isDownloading ? (
              <Loader2 size={20} className="spin" style={{ color: 'var(--accent)' }} />
            ) : isAvailable || isReady ? (
              <Download size={20} />
            ) : updaterState.status === 'error' ? (
              <AlertCircle size={20} style={{ color: 'var(--error)' }} />
            ) : (
              <CheckCircle2 size={20} />
            )}
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 14.5, fontWeight: 650, color: 'var(--ink)' }}>
                {isChecking
                  ? 'Buscando actualizaciones…'
                  : isDownloading
                    ? `Descargando actualización (${progressPct}%)…`
                    : isReady
                      ? `West ${updaterState.version} lista para reiniciar`
                      : isAvailable
                        ? `West ${updaterState.version} está disponible`
                        : 'West está actualizado'}
              </span>
              <span
                style={{
                  fontSize: 11,
                  fontFamily: 'var(--font-mono)',
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: 'var(--surface-1)',
                  border: '1px solid var(--line)',
                  color: 'var(--ink-2)',
                }}
              >
                v{appVersion}
              </span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 3 }}>
              {updaterState.status === 'error'
                ? updaterState.error
                : isDownloading && updaterState.size > 0
                  ? `${fmtBytes(updaterState.downloaded)} / ${fmtBytes(updaterState.size)}${updaterState.speed > 0 ? ` · ${fmtSpeed(updaterState.speed)}` : ''}${updaterState.remainingMs > 0 ? ` · ~${fmtEta(updaterState.remainingMs)}` : ''}`
                  : `Última comprobación: ${lastCheckedAt} · Canal automático verificado`}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {isDownloading ? (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => openUpdateDialog()}
              style={{ height: 34, padding: '0 14px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              Ver progreso ({progressPct}%)
            </button>
          ) : isReady ? (
            <>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  updaterStore.dismiss(updaterState.version || '');
                  toast('Podrás reiniciar West cuando termines desde Ajustes o la barra superior.');
                }}
                style={{ height: 34, padding: '0 12px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                Más tarde
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void updaterStore.install(true)}
                style={{ height: 34, padding: '0 14px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <RefreshCw size={14} /> Reiniciar ahora
              </button>
            </>
          ) : isAvailable ? (
            <>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handleManualCheck()}
                disabled={isChecking}
                style={{ height: 34, padding: '0 12px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <RefreshCw size={13.5} /> Comprobar
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  openUpdateDialog();
                  void updaterStore.install();
                }}
                style={{ height: 34, padding: '0 14px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Download size={14} /> Actualizar ahora <ArrowUpRight size={14} />
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn-primary"
              onClick={() => void handleManualCheck()}
              disabled={isChecking || isDownloading}
              style={{ height: 34, padding: '0 14px', fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              {isChecking ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
              {isChecking ? 'Comprobando…' : 'Buscar actualizaciones'}
            </button>
          )}
        </div>
      </div>

      {/* ─── Update Preferences (Channel & Auto-Check) ─── */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          Dinámica de Actualización
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '12px 0', borderBottom: '1px solid var(--line-soft)' }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 560, color: 'var(--ink)' }}>Canal de distribución</div>
            <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 2 }}>
              El canal Estable recibe versiones verificadas para uso diario; Beta incluye funciones experimentales.
            </div>
          </div>
          <WestSelect
            ariaLabel="Canal de distribución"
            value={settings.updateChannel || 'stable'}
            onChange={val => {
              const ch = val === 'beta' ? 'beta' : 'stable';
              updateSettings({ updateChannel: ch });
              updaterStore.setUpdateChannel(ch);
              void updaterStore.check(true);
            }}
            options={[
              { value: 'stable', label: 'Estable (Recomendado)' },
              { value: 'beta', label: 'Beta / Pre-release' },
            ]}
            style={{ height: 34, minWidth: 215 }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '12px 0', borderBottom: '1px solid var(--line-soft)' }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 560, color: 'var(--ink)' }}>Comprobación automática en segundo plano</div>
            <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 2 }}>
              Busca nuevas versiones al iniciar, cada 2 horas y al volver a la app sin interrumpir tus sesiones.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.autoUpdateCheck !== false}
            onChange={e => {
              updateSettings({ autoUpdateCheck: e.target.checked });
              updaterStore.setAutoCheckEnabled(e.target.checked);
            }}
            style={{ width: 17, height: 17, accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '12px 0' }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 560, color: 'var(--ink)' }}>Conservación íntegra de datos</div>
            <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 2 }}>
              Tus apuntes, mapas mentales, tableros de Pizarra, cursos y biblioteca musical se preservan intactos en cada actualización.
            </div>
          </div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--success)', fontWeight: 600 }}>
            <ShieldCheck size={15} /> Activo
          </span>
        </div>
      </section>

      {/* ─── Release Notes Summary ─── */}
      <section className="angu-block" style={{ padding: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 650, color: 'var(--ink)', marginBottom: 10 }}>
          <PackageCheck size={15} style={{ color: 'var(--accent)' }} /> Notas de la versión actual (v{appVersion})
        </div>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.65, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li><strong>Música restaurada</strong>: Recuperación automática de artistas manuales, portadas, listas de reproducción y rutas locales, junto a portadas exactas en Descubrir.</li>
          <li><strong>Inicio unificado</strong>: Coherencia visual minimalista en todos los widgets, Clima compacto, Pomodoro circular, Racha depurada y bloque unificado de Estadísticas (Actividad, Meta y Tendencia).</li>
          <li><strong>Pizarra y Notas</strong>: Trazos a mano alzada suavizados con curvas continuas y escritura ininterrumpida (sin modo matemática) y bordes superiores limpios en Notas.</li>
          <li><strong>Estudio, Grabadora y Ajustes</strong>: Reloj más legible, panel de Estadísticas minimalista con filtro por modo, reproducción segura de grabaciones y nueva pestaña dedicada de Conexiones.</li>
        </ul>
      </section>
    </div>
  );
}
