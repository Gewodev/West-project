import { isTauri } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';
import type { Update } from '@tauri-apps/plugin-updater';
import { checkAppUpdate, compareVersions, type UpdateFinding } from './appUpdate';

/**
 * Auto-actualizador unificado de West (Tauri v2 Updater + GitHub Releases).
 *
 * Consulta el manifiesto firmado `latest.json` desde un único vínculo canónico
 * (https://github.com/Gewodev/West-project/releases/latest/download/latest.json)
 * con respaldo en `update_state` local (`west-installed.txt` / `update-channel.json`).
 */

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installed'
  | 'up-to-date'
  | 'error';

export type UpdaterPhase =
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'restarting'
  | 'error';

export type UpdaterState = {
  status: UpdaterStatus;
  phase: UpdaterPhase;
  version?: string;
  currentVersion?: string;
  notes?: string;
  pubDate?: string;
  progress: number;
  downloaded: number;
  size: number;
  speed: number;
  remainingMs: number;
  source?: 'github' | 'channel' | 'installed';
  channelUrl?: string;
  channelSha256?: string;
  error?: string;
  errorCode?: string;
};

export const updaterSupported = (): boolean => isTauri() && import.meta.env.VITE_WEST_OWNER_BUILD !== '1';

export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 100) return `${mb.toFixed(0)} MB`;
  if (mb >= 10) return `${mb.toFixed(1)} MB`;
  return `${mb.toFixed(2)} MB`;
}

export function fmtSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '—';
  const mbps = bytesPerSec / (1024 * 1024);
  if (mbps >= 1) return `${mbps.toFixed(1)} MB/s`;
  const kbps = bytesPerSec / 1024;
  return `${Math.round(kbps)} KB/s`;
}

export function fmtEta(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Calculando…';
  const secs = Math.max(1, Math.round(ms / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

export interface FetchUpdateResult {
  update: Update | null;
  localFinding: UpdateFinding | null;
  currentVersion: string;
  releasePageUrl?: string;
  error?: string;
  errorCode?: string;
}

const GITHUB_LATEST_API = 'https://api.github.com/repos/Gewodev/West-project/releases/latest';
const GITHUB_RELEASES_API = 'https://api.github.com/repos/Gewodev/West-project/releases?per_page=10';

export type UpdateChannel = 'stable' | 'beta';

interface GithubReleaseInfo {
  version: string;
  htmlUrl?: string;
  installerUrl?: string;
  notes?: string;
  pubDate?: string;
}

type RawGithubRelease = {
  tag_name?: string;
  html_url?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  assets?: Array<{ name?: string; browser_download_url?: string }>;
};

function parseGithubReleaseItem(data: RawGithubRelease | null | undefined): GithubReleaseInfo | null {
  if (!data || data.draft) return null;
  const rawTag = String(data.tag_name || '').trim().replace(/^v/i, '');
  if (!rawTag) return null;
  const assets = Array.isArray(data.assets) ? data.assets : [];
  const exeAsset = assets.find(a =>
    typeof a?.name === 'string' &&
    /west.*setup.*\.exe$/i.test(a.name) &&
    typeof a?.browser_download_url === 'string' &&
    a.browser_download_url.startsWith('https://')
  ) || assets.find(a =>
    typeof a?.name === 'string' &&
    /\.exe$/i.test(a.name) &&
    typeof a?.browser_download_url === 'string' &&
    a.browser_download_url.startsWith('https://')
  );
  return {
    version: rawTag,
    htmlUrl: typeof data.html_url === 'string' ? data.html_url : undefined,
    installerUrl: exeAsset?.browser_download_url,
    notes: typeof data.body === 'string' ? data.body.trim() : undefined,
    pubDate: typeof data.published_at === 'string' ? data.published_at : undefined,
  };
}

async function inspectLatestGithubRelease(
  timeoutMs = 7500,
  channel: UpdateChannel = 'stable'
): Promise<GithubReleaseInfo | null> {
  // Prefer native Rust HTTP client (zero CORS issues, consistent User-Agent, allowlisted URLs)
  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const nativeRes = await invoke<GithubReleaseInfo | null>('check_github_release', { channel });
      if (nativeRes && nativeRes.version) {
        return nativeRes;
      }
    } catch {
      /* fallback to WebView fetch below */
    }
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = channel === 'beta' ? GITHUB_RELEASES_API : GITHUB_LATEST_API;
      const resp = await fetch(url, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json' },
        signal: controller.signal,
      });
      if (resp.ok) {
        const json = await resp.json();
        if (Array.isArray(json)) {
          const candidates = (json as RawGithubRelease[])
            .filter(r => r && !r.draft && (channel === 'beta' || !r.prerelease))
            .map(parseGithubReleaseItem)
            .filter((x): x is GithubReleaseInfo => Boolean(x));
          candidates.sort((a, b) => compareVersions(b.version, a.version));
          if (candidates[0]) return candidates[0];
        } else {
          const parsed = parseGithubReleaseItem(json as RawGithubRelease);
          if (parsed) return parsed;
        }
      }
      // Fallback: if /releases/latest returned 404 or empty, inspect recent releases list
      if (channel === 'stable') {
        const listResp = await fetch(GITHUB_RELEASES_API, {
          cache: 'no-store',
          headers: { Accept: 'application/vnd.github+json' },
          signal: controller.signal,
        });
        if (listResp.ok) {
          const listJson = await listResp.json();
          if (Array.isArray(listJson)) {
            const stable = (listJson as RawGithubRelease[])
              .filter(r => r && !r.draft && !r.prerelease)
              .map(parseGithubReleaseItem)
              .filter((x): x is GithubReleaseInfo => Boolean(x));
            stable.sort((a, b) => compareVersions(b.version, a.version));
            if (stable[0]) return stable[0];
          }
        }
      }
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/** Consulta GitHub Releases (Tauri Updater + API Releases) y canal local sin lanzar excepciones. */
export async function fetchUpdate(
  timeout = 15000,
  channel: UpdateChannel = 'stable'
): Promise<FetchUpdateResult> {
  if (!isTauri()) {
    return {
      update: null,
      localFinding: null,
      currentVersion: '',
      error: 'Las actualizaciones solo están disponibles en la aplicación de escritorio.',
      errorCode: 'not_tauri',
    };
  }

  let currentVersion = '';
  try {
    currentVersion = await getVersion();
  } catch {
    currentVersion = '';
  }

  // 1. Verificar estado local (marcador west-installed.txt o update-channel.json)
  let localFinding: UpdateFinding | null = null;
  try {
    if (currentVersion) {
      localFinding = await checkAppUpdate(currentVersion);
    }
  } catch {
    localFinding = null;
  }

  const buildGithubFinding = (gh: GithubReleaseInfo): FetchUpdateResult | null => {
    if (!currentVersion || compareVersions(gh.version, currentVersion) <= 0) return null;
    const dlUrl = gh.installerUrl || gh.htmlUrl;
    if (!dlUrl) return null;
    return {
      update: null,
      localFinding: {
        version: gh.version,
        kind: 'channel',
        notes: gh.notes,
        message: `Hay una nueva versión disponible: West ${gh.version}.`,
        action: {
          label: 'Descargar actualización',
          kind: 'open-url',
          url: dlUrl,
        },
      },
      currentVersion,
      releasePageUrl: gh.htmlUrl,
    };
  };

  // 2. Consultar endpoint firmado de GitHub Releases (latest.json)
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check({ timeout });

    if (!update) {
      // Comprobar también GitHub Releases API (cubre canal beta y releases cuyo latest.json tarde en propagarse)
      const gh = await inspectLatestGithubRelease(7500, channel);
      if (gh) {
        const ghResult = buildGithubFinding(gh);
        if (ghResult && (!localFinding || compareVersions(gh.version, localFinding.version) >= 0)) {
          return ghResult;
        }
      }
      if (localFinding) {
        return { update: null, localFinding, currentVersion };
      }
      return {
        update: null,
        localFinding: null,
        currentVersion,
        error: 'No hay una versión nueva disponible.',
        errorCode: 'no_update',
      };
    }

    if (typeof update !== 'object') {
      return {
        update: null,
        localFinding,
        currentVersion,
        error: 'Respuesta de actualización inválida del servidor.',
        errorCode: 'invalid_response',
      };
    }

    // Si estamos en canal beta, verificar si hay un prerelease aún más nuevo en GitHub Releases
    if (channel === 'beta') {
      const gh = await inspectLatestGithubRelease(6000, 'beta');
      if (gh && compareVersions(gh.version, update.version) > 0) {
        const ghResult = buildGithubFinding(gh);
        if (ghResult) return ghResult;
      }
    }

    // Siempre priorizar el instalador firmado del release cuando su versión sea >= hallazgo local
    if (localFinding && compareVersions(localFinding.version, update.version) > 0) {
      return { update: null, localFinding, currentVersion };
    }

    return { update, localFinding: null, currentVersion };
  } catch (error) {
    // Si falla red/GitHub pero existe hallazgo en canal local, devolver el canal local
    if (localFinding) {
      return { update: null, localFinding, currentVersion };
    }

    const message = error instanceof Error ? error.message : String(error);
    let errorCode = 'unknown';
    let userMessage = message;
    let releasePageUrl: string | undefined;

    // Normalizar comillas/backticks porque tauri-plugin-updater devuelve:
    // "the `url` field was not set on the updater response"
    const normalizedMsg = message.toLowerCase().replace(/[`'"]/g, '');
    const isManifestProblem =
      normalizedMsg.includes('url field was not set') ||
      normalizedMsg.includes('url field is not set') ||
      normalizedMsg.includes('missing url') ||
      normalizedMsg.includes('missing field') ||
      normalizedMsg.includes('invalid type') ||
      normalizedMsg.includes('not found') ||
      normalizedMsg.includes('404') ||
      normalizedMsg.includes('deserializ') ||
      normalizedMsg.includes('json') ||
      normalizedMsg.includes('signature') ||
      normalizedMsg.includes('endpoint');

    if (isManifestProblem) {
      // Consultar el último release real en GitHub Releases:
      // 1) Si ya tenemos versión igual o superior, confirmar "actualizado" sin falso error.
      // 2) Si existe un release más nuevo con instalador .exe, ofrecerlo limpiamente.
      const gh = await inspectLatestGithubRelease(7500, channel);
      if (gh && currentVersion && compareVersions(gh.version, currentVersion) <= 0) {
        return {
          update: null,
          localFinding: null,
          currentVersion,
          error: 'Ya tienes la versión más reciente instalada.',
          errorCode: 'no_update',
        };
      }
      if (gh) {
        const ghResult = buildGithubFinding(gh);
        if (ghResult) return ghResult;
        releasePageUrl = gh.htmlUrl;
      }
    }

    if (normalizedMsg.includes('url field was not set') || normalizedMsg.includes('url field is not set') || normalizedMsg.includes('missing url')) {
      errorCode = 'missing_url';
      userMessage = 'El manifiesto del release en GitHub aún no incluye el enlace del instalador de Windows.';
    } else if (normalizedMsg.includes('network') || normalizedMsg.includes('fetch') || normalizedMsg.includes('econnrefused') || normalizedMsg.includes('timeout') || normalizedMsg.includes('enotfound')) {
      errorCode = 'network';
      userMessage = 'Error de conexión: no se pudo alcanzar el servidor de actualizaciones.';
    } else if (normalizedMsg.includes('signature') || normalizedMsg.includes('pubkey') || normalizedMsg.includes('verif')) {
      errorCode = 'signature';
      userMessage = 'Error de verificación: la firma de la actualización no es válida.';
    } else if (normalizedMsg.includes('not found') || normalizedMsg.includes('404') || normalizedMsg.includes('release')) {
      errorCode = 'not_found';
      userMessage = 'No se encontró un release público compatible en GitHub.';
    } else if (normalizedMsg.includes('version') || normalizedMsg.includes('downgrade')) {
      errorCode = 'version';
      userMessage = 'La versión disponible no es más nueva que la instalada.';
    }

    return { update: null, localFinding: null, currentVersion, releasePageUrl, error: userMessage, errorCode };
  }
}

export interface ProgressSample {
  progress: number;
  downloaded: number;
  size: number;
  speed: number;
  remainingMs: number;
  phase: UpdaterPhase;
}

/**
 * Descarga e instala la actualización firmada midiendo tamaño real, velocidad EMA
 * y tiempo restante estimado por etapa.
 */
export async function installUpdate(
  update: Update,
  onProgress?: (sample: ProgressSample) => void,
  avgInstallMs = 7000,
): Promise<void> {
  let downloaded = 0;
  let total = 0;
  let emaSpeed = 0;
  let lastTick = performance.now();
  let lastBytes = 0;

  await update.downloadAndInstall(
    event => {
      const now = performance.now();
      if (event.event === 'Started') {
        total = event.data.contentLength ?? 0;
        lastTick = now;
        lastBytes = 0;
        onProgress?.({
          progress: 0,
          downloaded: 0,
          size: total,
          speed: 0,
          remainingMs: total > 0 ? avgInstallMs + 15000 : avgInstallMs,
          phase: 'downloading',
        });
      } else if (event.event === 'Progress') {
        downloaded += event.data.chunkLength;
        const dt = Math.max(0.05, (now - lastTick) / 1000);
        if (dt >= 0.25 || downloaded === total) {
          const instSpeed = (downloaded - lastBytes) / dt;
          emaSpeed = emaSpeed > 0 ? emaSpeed * 0.65 + instSpeed * 0.35 : instSpeed;
          lastTick = now;
          lastBytes = downloaded;
        }
        const pct = total > 0 ? Math.min(0.99, downloaded / total) : 0;
        const downloadEtaMs = emaSpeed > 0 && total > downloaded
          ? ((total - downloaded) / emaSpeed) * 1000
          : 0;
        onProgress?.({
          progress: pct,
          downloaded,
          size: total,
          speed: emaSpeed,
          remainingMs: Math.max(1000, Math.round(downloadEtaMs + avgInstallMs)),
          phase: 'downloading',
        });
      } else if (event.event === 'Finished') {
        onProgress?.({
          progress: 1,
          downloaded: total || downloaded,
          size: total || downloaded,
          speed: emaSpeed,
          remainingMs: avgInstallMs,
          phase: 'verifying',
        });
      }
    },
    { restartAfterInstall: true },
  );
}

const OFFICIAL_RELEASE_EXE_PREFIX = 'https://github.com/Gewodev/West-project/releases/download/';

export function isOfficialReleaseInstallerUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith(OFFICIAL_RELEASE_EXE_PREFIX) &&
    /\.exe$/i.test(trimmed) &&
    !trimmed.includes('..') &&
    !trimmed.includes('?') &&
    !trimmed.includes('#')
  );
}

export async function resolveLatestReleaseInstallerUrl(timeoutMs = 7500): Promise<string | null> {
  const gh = await inspectLatestGithubRelease(timeoutMs);
  if (gh?.installerUrl && isOfficialReleaseInstallerUrl(gh.installerUrl)) {
    return gh.installerUrl;
  }
  return null;
}

/**
 * Instala el paquete oficial de GitHub Releases mediante el comando nativo
 * `download_and_apply_release` cuando el manifiesto `latest.json` falla o falta `url`.
 */
export async function installReleaseFallback(
  url: string,
  onProgress?: (sample: ProgressSample) => void,
  avgInstallMs = 7000,
): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  const { listen } = await import('@tauri-apps/api/event');

  let lastTick = performance.now();
  let lastBytes = 0;
  let emaSpeed = 0;

  const unlisten = await listen<{ downloadedBytes?: number; totalBytes?: number; percent?: number }>(
    'west-update-progress',
    ev => {
      const downloaded = Number(ev.payload?.downloadedBytes || 0);
      const total = Number(ev.payload?.totalBytes || 0);
      const pctNum = Number(ev.payload?.percent ?? 0);
      const now = performance.now();
      const dt = Math.max(0.05, (now - lastTick) / 1000);
      if (dt >= 0.2 || (total > 0 && downloaded >= total)) {
        const inst = Math.max(0, downloaded - lastBytes) / dt;
        emaSpeed = emaSpeed > 0 ? emaSpeed * 0.65 + inst * 0.35 : inst;
        lastTick = now;
        lastBytes = downloaded;
      }
      const progress = total > 0 ? Math.min(1, downloaded / total) : Math.min(1, pctNum / 100);
      const dlEta = emaSpeed > 0 && total > downloaded ? ((total - downloaded) / emaSpeed) * 1000 : 0;
      onProgress?.({
        progress,
        downloaded,
        size: total || downloaded,
        speed: emaSpeed,
        remainingMs: progress >= 1 ? avgInstallMs : Math.max(1000, Math.round(dlEta + avgInstallMs)),
        phase: progress >= 1 ? 'installing' : 'downloading',
      });
    },
  );

  try {
    await invoke('download_and_apply_release', { url });
  } finally {
    try {
      unlisten();
    } catch { /* ignore */ }
  }
}
