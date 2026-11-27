import type { Update } from '@tauri-apps/plugin-updater';
import {
  fetchUpdate,
  installReleaseFallback,
  installUpdate,
  isOfficialReleaseInstallerUrl,
  resolveLatestReleaseInstallerUrl,
  updaterSupported,
  type UpdaterState,
} from './appUpdater';
import { applyUpdate, compareVersions, relaunchApp } from './appUpdate';
import { getVersion } from '@tauri-apps/api/app';
import { isTauri } from '@tauri-apps/api/core';

/**
 * Estado compartido del auto-actualizador de West:
 * - Persistencia instantánea (`KNOWN_KEY`) para encender el badge al instante.
 * - Deduplicación de avisos por versión (`ANNOUNCED_KEY`).
 * - Registro de aterrizaje tras actualizar (`LANDING_KEY` / `PENDING_TARGET_KEY`).
 * - Medición de tiempos históricos (`TIMINGS_KEY`) para ETA real.
 * - Bucle automático: 2 s al iniciar, cada 6 h (+ jitter) y al recuperar visibilidad o red.
 * - Protección contra reinicios inesperados mientras hay sesión de estudio activa.
 */

type Listener = () => void;

const DISMISS_KEY = 'west_update_dismissed_version';
const KNOWN_KEY = 'west_updater_known_v1';
const ANNOUNCED_KEY = 'west_updater_announced_v1';
const TIMINGS_KEY = 'west_updater_timings_v1';
const LANDING_KEY = 'west_updater_landing_v1';
const PENDING_TARGET_KEY = 'west_updater_pending_target_v1';

const FIRST_CHECK_DELAY_MS = 2000;
const INTERVAL_BASE_MS = 2 * 60 * 60 * 1000;
const INTERVAL_JITTER_MS = 15 * 60 * 1000;
const MIN_VISIBILITY_GAP_MS = 5 * 60 * 1000;
const MIN_ONLINE_GAP_MS = 30 * 1000;

interface KnownUpdateRecord {
  version: string;
  notes?: string;
  pubDate?: string;
  source?: 'github' | 'channel' | 'installed';
  channelUrl?: string;
  channelSha256?: string;
  detectedAt: number;
}

interface TimingSample {
  installMs: number;
  count: number;
}

const INITIAL_STATE: UpdaterState = {
  status: 'idle',
  phase: 'idle',
  progress: 0,
  downloaded: 0,
  size: 0,
  speed: 0,
  remainingMs: 0,
};

let state: UpdaterState = { ...INITIAL_STATE };
let pending: Promise<void> | null = null;
let cachedUpdateHandle: Update | null = null;
let dialogOpen = false;
let noticeDismissedVersion = '';
let dismissRevision = 0;
const dismissedForSession = new Set<string>();
let loopStarted = false;
let autoCheckEnabledGlobal = true;
let updateChannelGlobal: 'stable' | 'beta' = 'stable';
let lastCheckAt = 0;
let loopTimer: number | null = null;
let startTimer: number | null = null;
let landingMessage: string | null = null;
let busyCheckFn: (() => boolean) | null = null;

function normalizeVer(v?: string | null): string {
  return (v || '').trim().replace(/^v/i, '');
}

const listeners = new Set<Listener>();

const emit = () => {
  listeners.forEach(listener => listener());
};

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* noop */
  }
}

function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* noop */
  }
}

function avgInstallMs(): number {
  const sample = readJson<TimingSample>(TIMINGS_KEY);
  return sample?.installMs && sample.installMs > 500 ? sample.installMs : 7500;
}

function recordInstallTiming(ms: number): void {
  const prev = readJson<TimingSample>(TIMINGS_KEY);
  const count = Math.min(10, (prev?.count || 0) + 1);
  const nextAvg = prev?.installMs ? Math.round(prev.installMs * 0.7 + ms * 0.3) : Math.round(ms);
  writeJson(TIMINGS_KEY, { installMs: nextAvg, count });
}

export function setBusyGuard(fn: (() => boolean) | null): void {
  busyCheckFn = fn;
}

export function isDialogOpen(): boolean {
  return dialogOpen;
}

export function setDialogOpen(open: boolean): void {
  if (dialogOpen === open) return;
  dialogOpen = open;
  emit();
}

export function openUpdateDialog(): void {
  dialogOpen = true;
  emit();
}

export function closeUpdateDialog(): void {
  dialogOpen = false;
  emit();
}

export const updaterStore = {
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  snapshot(): UpdaterState {
    return state;
  },

  isDialogOpen(): boolean {
    return dialogOpen;
  },

  getDismissRevision(): number {
    return dismissRevision;
  },

  setDialogOpen(open: boolean) {
    setDialogOpen(open);
  },

  consumeLandingMessage(): string | null {
    const msg = landingMessage;
    landingMessage = null;
    return msg;
  },

  /** Detecta si acabamos de reiniciar tras completar una actualización y limpia caché obsoleta. */
  async recordUpdateLanding(): Promise<string | null> {
    if (!isTauri()) return null;
    try {
      const running = await getVersion();
      const pendingTarget = localStorage.getItem(PENDING_TARGET_KEY) || '';
      const known = readJson<KnownUpdateRecord>(KNOWN_KEY);

      if (known && compareVersions(known.version, running) <= 0) {
        removeKey(KNOWN_KEY);
      }
      const dismissed = updaterStore.dismissedVersion();
      if (dismissed && compareVersions(dismissed, running) <= 0) {
        removeKey(DISMISS_KEY);
      }

      if (pendingTarget && compareVersions(running, pendingTarget) >= 0) {
        removeKey(PENDING_TARGET_KEY);
        removeKey(ANNOUNCED_KEY);
        noticeDismissedVersion = '';
        dismissedForSession.clear();
        dismissRevision += 1;
        writeJson(LANDING_KEY, { version: running, landedAt: Date.now() });
        landingMessage = `West ${running} instalada correctamente. Todos tus datos se conservaron.`;
        emit();
        return landingMessage;
      }
    } catch {
      /* noop */
    }
    return null;
  },

  /** Restaura de inmediato una actualización conocida de sesiones anteriores sin esperar a la red. */
  async restoreKnown(): Promise<void> {
    if (!isTauri()) return;
    try {
      const known = readJson<KnownUpdateRecord>(KNOWN_KEY);
      if (!known?.version) return;
      const running = await getVersion();
      if (compareVersions(known.version, running) <= 0) {
        removeKey(KNOWN_KEY);
        return;
      }
      if (state.status === 'idle' || state.status === 'up-to-date') {
        state = {
          ...state,
          status: known.source === 'installed' ? 'ready' : 'available',
          phase: known.source === 'installed' ? 'restarting' : 'idle',
          version: known.version,
          currentVersion: running,
          notes: known.notes,
          pubDate: known.pubDate,
          source: known.source || 'github',
          channelUrl: known.channelUrl,
          channelSha256: known.channelSha256,
        };
        emit();
      }
    } catch {
      /* noop */
    }
  },

  set(patch: Partial<UpdaterState>) {
    state = { ...state, ...patch };
    emit();
  },

  dismissedVersion(): string {
    try {
      return normalizeVer(localStorage.getItem(DISMISS_KEY));
    } catch {
      return '';
    }
  },

  isNoticeDismissed(version?: string): boolean {
    const norm = normalizeVer(version || state.version);
    if (dismissedForSession.has('__active__')) return true;
    if (norm && dismissedForSession.has(norm)) return true;
    if (noticeDismissedVersion && (noticeDismissedVersion === '__active__' || (norm && noticeDismissedVersion === norm))) {
      return true;
    }
    const stored = updaterStore.dismissedVersion();
    if (norm && stored && stored === norm) {
      return true;
    }
    return false;
  },

  dismiss(version?: string) {
    const targetVersion = normalizeVer(version || state.version);
    noticeDismissedVersion = targetVersion || '__active__';
    dismissedForSession.add(noticeDismissedVersion);
    if (!targetVersion) dismissedForSession.add('__active__');
    try {
      if (targetVersion) localStorage.setItem(DISMISS_KEY, targetVersion);
    } catch {
      /* noop */
    }
    // Mantiene KNOWN_KEY y el estado (available/ready) para UpdateBadge y Ajustes, pero cierra aviso flotante y diálogo.
    if (state.status === 'error') {
      state = { ...INITIAL_STATE, currentVersion: state.currentVersion };
    } else {
      state = { ...state };
    }
    dialogOpen = false;
    dismissRevision += 1;
    emit();
  },

  shouldAnnounce(version: string): boolean {
    const norm = normalizeVer(version);
    if (!norm) return false;
    try {
      const prev = normalizeVer(localStorage.getItem(ANNOUNCED_KEY));
      if (prev === norm) return false;
      localStorage.setItem(ANNOUNCED_KEY, norm);
      return true;
    } catch {
      return true;
    }
  },

  /** Comprueba el endpoint. `manual` fuerza la respuesta visual aunque ya estuviera descartado. */
  async check(manual = false): Promise<void> {
    if (manual) {
      noticeDismissedVersion = '';
      dismissedForSession.clear();
      dismissRevision += 1;
    }
    if (!updaterSupported()) {
      if (manual) {
        updaterStore.set({
          status: 'error',
          phase: 'error',
          error: 'Las actualizaciones automáticas solo están disponibles en West de escritorio.',
        });
      }
      return;
    }
    if (pending) return pending;
    lastCheckAt = Date.now();

    pending = (async () => {
      const prevStatus = state.status;
      if (manual || prevStatus === 'idle' || prevStatus === 'up-to-date') {
        updaterStore.set({ status: 'checking', error: undefined, errorCode: undefined });
      }

      const { update, localFinding, currentVersion, error, errorCode } = await fetchUpdate(15000, updateChannelGlobal);

      // Caso 1: Sin actualización disponible
      if (!update && !localFinding) {
        cachedUpdateHandle = null;
        removeKey(KNOWN_KEY);
        const isRealError = errorCode && errorCode !== 'no_update';
        if (manual) {
          if (isRealError) {
            updaterStore.set({
              status: 'error',
              phase: 'error',
              currentVersion,
              error: error || 'Error desconocido al comprobar actualizaciones.',
              errorCode,
            });
          } else {
            updaterStore.set({
              ...INITIAL_STATE,
              status: 'up-to-date',
              currentVersion,
            });
          }
        } else {
          if (isRealError) {
            console.warn('[Updater] Error silencioso al comprobar:', error, errorCode);
          }
          updaterStore.set({
            ...INITIAL_STATE,
            status: 'up-to-date',
            currentVersion,
          });
        }
        return;
      }

      // Caso 2: Hallazgo local (`installed` requiere reinicio, o `channel`)
      if (localFinding && !update) {
        cachedUpdateHandle = null;
        const isInstalled = localFinding.kind === 'installed';
        if (currentVersion && compareVersions(localFinding.version, currentVersion) <= 0) {
          removeKey(KNOWN_KEY);
          updaterStore.set({
            ...INITIAL_STATE,
            status: 'up-to-date',
            currentVersion,
          });
          return;
        }
        if (manual || (noticeDismissedVersion && noticeDismissedVersion !== localFinding.version)) {
          noticeDismissedVersion = '';
        }
        const known: KnownUpdateRecord = {
          version: localFinding.version,
          notes: localFinding.notes,
          source: isInstalled ? 'installed' : 'channel',
          channelUrl: localFinding.action?.url,
          channelSha256: localFinding.action?.sha256,
          detectedAt: Date.now(),
        };
        writeJson(KNOWN_KEY, known);

        updaterStore.set({
          status: isInstalled ? 'ready' : 'available',
          phase: isInstalled ? 'restarting' : 'idle',
          version: localFinding.version,
          currentVersion,
          notes: localFinding.notes || localFinding.message,
          source: isInstalled ? 'installed' : 'channel',
          channelUrl: localFinding.action?.url,
          channelSha256: localFinding.action?.sha256,
          progress: isInstalled ? 1 : 0,
          downloaded: 0,
          size: 0,
          speed: 0,
          remainingMs: 0,
          error: undefined,
          errorCode: undefined,
        });
        return;
      }

      // Caso 3: Update firmado en GitHub Releases (`latest.json`)
      if (update) {
        cachedUpdateHandle = update;
        if (manual || (noticeDismissedVersion && noticeDismissedVersion !== update.version)) {
          noticeDismissedVersion = '';
        }
        const known: KnownUpdateRecord = {
          version: update.version,
          notes: update.body,
          pubDate: update.date,
          source: 'github',
          detectedAt: Date.now(),
        };
        writeJson(KNOWN_KEY, known);

        if (!manual && updaterStore.dismissedVersion() === update.version) {
          // Sigue visible discretamente si se abre Ajustes o UpdateBadge, pero sin abrir modal
          updaterStore.set({
            status: 'available',
            phase: 'idle',
            version: update.version,
            currentVersion,
            notes: update.body,
            pubDate: update.date,
            source: 'github',
            progress: 0,
            error: undefined,
          });
          return;
        }

        updaterStore.set({
          status: 'available',
          phase: 'idle',
          version: update.version,
          currentVersion,
          notes: update.body,
          pubDate: update.date,
          source: 'github',
          progress: 0,
          downloaded: 0,
          size: 0,
          speed: 0,
          remainingMs: 0,
          error: undefined,
          errorCode: undefined,
        });
      }
    })().finally(() => {
      pending = null;
    });

    return pending;
  },

  /** Inicia el bucle de comprobación automático estilo Frame (2 s, 6 h, visibilidad y red). */
  startLoop(autoCheckEnabled: boolean) {
    autoCheckEnabledGlobal = autoCheckEnabled;
    if (loopStarted || typeof window === 'undefined') return;
    loopStarted = true;

    void updaterStore.recordUpdateLanding();
    void updaterStore.restoreKnown();

    const scheduleNext = () => {
      if (loopTimer) window.clearTimeout(loopTimer);
      const wait = INTERVAL_BASE_MS + Math.floor(Math.random() * INTERVAL_JITTER_MS);
      loopTimer = window.setTimeout(() => {
        if (autoCheckEnabledGlobal) void updaterStore.check(false);
        scheduleNext();
      }, wait);
    };

    if (autoCheckEnabledGlobal) {
      startTimer = window.setTimeout(() => {
        void updaterStore.check(false);
      }, FIRST_CHECK_DELAY_MS);
    }
    scheduleNext();

    document.addEventListener('visibilitychange', () => {
      if (!autoCheckEnabledGlobal) return;
      if (document.visibilityState === 'visible' && Date.now() - lastCheckAt >= MIN_VISIBILITY_GAP_MS) {
        void updaterStore.check(false);
      }
    });

    window.addEventListener('online', () => {
      if (!autoCheckEnabledGlobal) return;
      if (Date.now() - lastCheckAt >= MIN_ONLINE_GAP_MS) {
        void updaterStore.check(false);
      }
    });
  },

  setAutoCheckEnabled(enabled: boolean) {
    autoCheckEnabledGlobal = enabled;
    if (enabled && Date.now() - lastCheckAt >= MIN_ONLINE_GAP_MS) {
      void updaterStore.check(false);
    }
  },

  setUpdateChannel(channel: 'stable' | 'beta') {
    const next = channel === 'beta' ? 'beta' : 'stable';
    if (updateChannelGlobal === next) return;
    updateChannelGlobal = next;
  },

  /** Descarga, verifica e instala la versión disponible con fases y velocidad real. */
  async install(forceRestart = false): Promise<void> {
    const version = state.version;
    if (!version) return;

    if (state.source === 'installed' || state.status === 'ready' || state.status === 'installed') {
      if (!forceRestart && busyCheckFn && busyCheckFn() && !dialogOpen) {
        updaterStore.set({ status: 'ready', phase: 'restarting', progress: 1 });
        return;
      }
      updaterStore.set({ status: 'ready', phase: 'restarting', progress: 1, error: undefined });
      try {
        await relaunchApp();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        updaterStore.set({
          status: 'error',
          phase: 'error',
          error: 'No se pudo reiniciar automáticamente. Cierra y vuelve a abrir West para finalizar (' + msg + ').',
        });
      }
      return;
    }

    const runFallbackExe = async (exeUrl: string): Promise<boolean> => {
      if (!isOfficialReleaseInstallerUrl(exeUrl)) return false;
      const fbStart = performance.now();
      try {
        localStorage.setItem(PENDING_TARGET_KEY, version);
      } catch { /* noop */ }
      updaterStore.set({
        status: 'downloading',
        phase: 'downloading',
        progress: 0,
        downloaded: 0,
        size: 0,
        speed: 0,
        remainingMs: avgInstallMs(),
        error: undefined,
        errorCode: undefined,
      });
      await installReleaseFallback(
        exeUrl,
        sample => {
          updaterStore.set({
            progress: sample.progress,
            downloaded: sample.downloaded,
            size: sample.size,
            speed: sample.speed,
            remainingMs: sample.remainingMs,
            phase: sample.phase,
          });
        },
        avgInstallMs(),
      );
      cachedUpdateHandle = null;
      recordInstallTiming(performance.now() - fbStart);
      updaterStore.set({ status: 'installed', phase: 'restarting', progress: 1, remainingMs: 0 });
      return true;
    };

    if (state.source === 'channel' && state.channelUrl && state.channelSha256) {
      try {
        localStorage.setItem(PENDING_TARGET_KEY, version);
      } catch { /* noop */ }
      updaterStore.set({
        status: 'downloading',
        phase: 'downloading',
        progress: 0.25,
        error: undefined,
      });
      const res = await applyUpdate(state.channelUrl, state.channelSha256);
      if (res.ok) {
        updaterStore.set({ status: 'installed', phase: 'installing', progress: 1 });
      } else {
        updaterStore.set({ status: 'error', phase: 'error', error: res.message });
      }
      return;
    }

    if (state.source === 'channel' && state.channelUrl && isOfficialReleaseInstallerUrl(state.channelUrl)) {
      try {
        await runFallbackExe(state.channelUrl);
      } catch (err) {
        removeKey(PENDING_TARGET_KEY);
        const msg = err instanceof Error ? err.message : String(err);
        updaterStore.set({
          status: 'error',
          phase: 'error',
          error: 'No se pudo completar la actualización: ' + msg,
        });
      }
      return;
    }

    const startedAt = performance.now();
    updaterStore.set({
      status: 'downloading',
      phase: 'downloading',
      progress: 0,
      downloaded: 0,
      size: 0,
      speed: 0,
      remainingMs: avgInstallMs(),
      error: undefined,
      errorCode: undefined,
    });

    try {
      localStorage.setItem(PENDING_TARGET_KEY, version);
    } catch { /* noop */ }

    try {
      let update: Update | null =
        cachedUpdateHandle && cachedUpdateHandle.version === version ? cachedUpdateHandle : null;
      if (!update) {
        const { check } = await import('@tauri-apps/plugin-updater');
        update = await check({ timeout: 20000 });
      }
      if (!update) {
        const fallbackUrl =
          (state.channelUrl && isOfficialReleaseInstallerUrl(state.channelUrl) ? state.channelUrl : null) ||
          (await resolveLatestReleaseInstallerUrl(7500));
        if (fallbackUrl) {
          await runFallbackExe(fallbackUrl);
          return;
        }
        cachedUpdateHandle = null;
        updaterStore.set({
          status: 'error',
          phase: 'error',
          error: 'La versión nueva ya no está disponible en el servidor.',
        });
        return;
      }

      await installUpdate(
        update,
        sample => {
          updaterStore.set({
            progress: sample.progress,
            downloaded: sample.downloaded,
            size: sample.size,
            speed: sample.speed,
            remainingMs: sample.remainingMs,
            phase: sample.phase,
          });
        },
        avgInstallMs(),
      );

      cachedUpdateHandle = null;
      recordInstallTiming(performance.now() - startedAt);
      updaterStore.set({ status: 'installed', phase: 'restarting', progress: 1, remainingMs: 0 });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const norm = message.toLowerCase().replace(/[`'"]/g, '');
      const shouldFallback =
        norm.includes('url field was not set') ||
        norm.includes('url field is not set') ||
        norm.includes('missing url') ||
        norm.includes('missing field') ||
        norm.includes('404') ||
        norm.includes('not found');

      if (shouldFallback) {
        try {
          const fallbackUrl =
            (state.channelUrl && isOfficialReleaseInstallerUrl(state.channelUrl) ? state.channelUrl : null) ||
            (await resolveLatestReleaseInstallerUrl(7500));
          if (fallbackUrl) {
            await runFallbackExe(fallbackUrl);
            return;
          }
        } catch (fbErr) {
          cachedUpdateHandle = null;
          removeKey(PENDING_TARGET_KEY);
          const fbMsg = fbErr instanceof Error ? fbErr.message : String(fbErr);
          updaterStore.set({
            status: 'error',
            phase: 'error',
            error: 'No se pudo completar la actualización: ' + fbMsg,
          });
          return;
        }
      }

      cachedUpdateHandle = null;
      removeKey(PENDING_TARGET_KEY);
      updaterStore.set({
        status: 'error',
        phase: 'error',
        error: 'No se pudo completar la actualización: ' + message,
      });
    }
  },
};
