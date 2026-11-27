import { useEffect, useSyncExternalStore } from 'react';
import { useAppSlice, useAppSnapshot } from '../../store/AppContext';
import { updaterStore, setBusyGuard } from '../../lib/updaterStore';
import toast from 'react-hot-toast';

/**
 * Coordina el bucle automático de actualizaciones estilo Frame, la protección de
 * sesiones activas (busyGuard) y la inyección deduplicada en la campanita de
 * notificaciones + toast al completar una actualización.
 */
export default function UpdateNotificationInjector() {
  const { addNotification, settings } = useAppSlice([
    'addNotification',
    'settings',
  ]);
  const readState = useAppSnapshot();
  const state = useSyncExternalStore(
    updaterStore.subscribe,
    updaterStore.snapshot,
    updaterStore.snapshot
  );

  const autoCheckEnabled = settings.autoUpdateCheck !== false;
  const updateChannel: 'stable' | 'beta' = settings.updateChannel === 'beta' ? 'beta' : 'stable';

  // Inicia el bucle automático una vez (2 s inicio, periódico, visibilitychange, online)
  useEffect(() => {
    updaterStore.setUpdateChannel(updateChannel);
    updaterStore.startLoop(autoCheckEnabled);
  }, []);

  useEffect(() => {
    updaterStore.setAutoCheckEnabled(autoCheckEnabled);
  }, [autoCheckEnabled]);

  useEffect(() => {
    updaterStore.setUpdateChannel(updateChannel);
  }, [updateChannel]);

  // Evita interrumpir al usuario si tiene una sesión de estudio activa
  useEffect(() => {
    setBusyGuard(() => Boolean(readState().isTimerActive));
    return () => setBusyGuard(null);
  }, [readState]);

  // Muestra confirmación única cuando acaba de abrirse la nueva versión instalada
  useEffect(() => {
    const landing = updaterStore.consumeLandingMessage();
    if (landing) {
      addNotification(landing, 'success');
      toast.success(landing, { duration: 4200 });
    }
  }, [state.status, addNotification]);

  // Anuncia en campanita y notificación nativa UNA SOLA VEZ por versión detectada
  useEffect(() => {
    if (state.status !== 'available' && state.status !== 'ready') return;
    const version = state.version || '';
    if (!version) return;
    if (!updaterStore.shouldAnnounce(version)) return;

    const isReady = state.status === 'ready';
    addNotification(
      isReady
        ? `West ${version} ya está instalada. Reinicia para empezar a usarla.`
        : `West ${version} está disponible. Tus datos se conservan al actualizar.`,
      'success',
      {
        kind: isReady ? 'relaunch' : 'update',
        label: isReady ? 'Reiniciar ahora' : 'Actualizar',
      }
    );

    if (typeof window !== 'undefined' && 'Notification' in window) {
      try {
        if (Notification.permission === 'granted') {
          new Notification(
            isReady ? `West ${version} lista para reiniciar` : `West ${version} disponible`,
            {
              body: isReady
                ? 'Reinicia West para aplicar la nueva versión.'
                : 'Se encontró una nueva versión. Haz clic para ver detalles y actualizar.',
              tag: `west-update-${version}`,
              icon: '/icons/icon-192.png',
            }
          );
        }
      } catch {
        /* noop */
      }
    }
  }, [state.status, state.version, addNotification]);

  return null;
}