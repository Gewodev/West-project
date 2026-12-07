import { catalogFetch } from './musicNetwork';
import { musicText } from './musicSearch';

export interface CrossPlatformResolution {
  youtubeId?: string;
  youtubeUrl?: string;
  spotifyUrl?: string;
  appleMusicUrl?: string;
  deezerUrl?: string;
  tidalUrl?: string;
  officialCover?: string;
  title?: string;
  artist?: string;
  duration?: number;
  pageUrl?: string;
  source: 'cache' | 'odesli' | 'deezer-isrc';
}

export interface DedicatedServerProbe {
  id: string;
  label: string;
  role: string;
  status: 'ok' | 'degraded' | 'offline';
  latencyMs: number;
  detail: string;
}

const CACHE_KEY = 'west_cross_links_v1';
const MAX_CACHE = 180;
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ODESLI_WINDOW_MS = 60_000;
const ODESLI_MAX_RPM = 8;

type CachedEntry = { at: number; value: CrossPlatformResolution };
let memCache: Map<string, CachedEntry> | null = null;
const odesliHits: number[] = [];
let odesliCooldownUntil = 0;

function ensureCache(): Map<string, CachedEntry> {
  if (memCache) return memCache;
  memCache = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (Array.isArray(raw)) {
      const now = Date.now();
      for (const item of raw) {
        if (item?.k && item?.v && now - Number(item.v.at || 0) < TTL_MS) {
          memCache.set(String(item.k), item.v as CachedEntry);
        }
      }
    }
  } catch {
    /* ignore */
  }
  return memCache;
}

function storeCache(key: string, value: CrossPlatformResolution) {
  const map = ensureCache();
  if (map.size >= MAX_CACHE) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, { at: Date.now(), value: { ...value, source: 'cache' } });
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify([...map.entries()].slice(-MAX_CACHE).map(([k, v]) => ({ k, v })))
    );
  } catch {
    /* ignore */
  }
}

function canCallOdesli(): boolean {
  const now = Date.now();
  if (now < odesliCooldownUntil) return false;
  while (odesliHits.length && now - odesliHits[0] > ODESLI_WINDOW_MS) {
    odesliHits.shift();
  }
  if (odesliHits.length >= ODESLI_MAX_RPM) return false;
  odesliHits.push(now);
  return true;
}

function extractYtId(url?: string): string | undefined {
  if (!url) return undefined;
  const match = url.match(/(?:v=|youtu\.be\/)([\w-]{11})/);
  return match?.[1];
}

/**
 * Resolves exact cross-platform track identifiers via ISRC (Deezer `/track/isrc:`)
 * and Odesli (`api.song.link/v1-alpha.1/links`) with strict client-side caching & 429 protection.
 */
export async function resolveCrossPlatformLinks(params: {
  url?: string;
  isrc?: string;
  title?: string;
  artist?: string;
  duration?: number;
  signal?: AbortSignal;
}): Promise<CrossPlatformResolution | null> {
  const isrc = params.isrc?.trim().toUpperCase();
  const cleanUrl = params.url?.trim();
  const key = isrc ? `isrc:${isrc}` : cleanUrl ? `url:${cleanUrl}` : params.title && params.artist ? `meta:${musicText(params.artist)}|${musicText(params.title)}` : '';
  if (!key) return null;

  const map = ensureCache();
  const cached = map.get(key);
  if (cached && Date.now() - cached.at < TTL_MS) {
    return cached.value;
  }

  let resolved: CrossPlatformResolution | null = null;

  // 1) Fast exact ISRC lookup on Deezer dedicated catalog (no auth/cookies required)
  if (isrc && /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrc)) {
    try {
      const sig = params.signal ? AbortSignal.any([params.signal, AbortSignal.timeout(4500)]) : AbortSignal.timeout(4500);
      const res = await catalogFetch(`https://api.deezer.com/track/isrc:${encodeURIComponent(isrc)}`, { signal: sig });
      if (res.ok) {
        const data = await res.json();
        if (data?.id && !data?.error) {
          resolved = {
            deezerUrl: typeof data.link === 'string' ? data.link : `https://www.deezer.com/track/${data.id}`,
            officialCover: data?.album?.cover_xl || data?.album?.cover_big || undefined,
            title: typeof data.title === 'string' ? data.title : params.title,
            artist: typeof data?.artist?.name === 'string' ? data.artist.name : params.artist,
            duration: Number(data.duration) || params.duration,
            source: 'deezer-isrc',
          };
        }
      }
    } catch {
      /* continue to Odesli */
    }
  }

  // 2) Cross-platform Odesli bridge (`spotify` / `isrc:` / `appleMusic` <-> `youtubeMusic` / `youtube`)
  const queryTarget = cleanUrl || (isrc ? `isrc:${isrc}` : '');
  if (queryTarget && canCallOdesli() && !params.signal?.aborted) {
    try {
      const sig = params.signal ? AbortSignal.any([params.signal, AbortSignal.timeout(5200)]) : AbortSignal.timeout(5200);
      const res = await catalogFetch(
        'https://api.song.link/v1-alpha.1/links?' + new URLSearchParams({ url: queryTarget }),
        { signal: sig }
      );
      if (res.status === 429) {
        odesliCooldownUntil = Date.now() + 120_000;
      } else if (res.ok) {
        const payload = await res.json();
        const links = payload?.linksByPlatform || {};
        const ytUrl = links.youtubeMusic?.url || links.youtube?.url;
        const ytId = extractYtId(ytUrl);
        const entities = Object.values(payload?.entitiesByUniqueId || {}) as Array<Record<string, unknown>>;
        const primaryEntity = entities.find(e => e?.thumbnailUrl && e?.title) || entities[0];
        resolved = {
          ...(resolved || {}),
          youtubeUrl: ytUrl || resolved?.youtubeUrl,
          youtubeId: ytId || resolved?.youtubeId,
          spotifyUrl: links.spotify?.url || resolved?.spotifyUrl,
          appleMusicUrl: links.appleMusic?.url || resolved?.appleMusicUrl,
          deezerUrl: links.deezer?.url || resolved?.deezerUrl,
          tidalUrl: links.tidal?.url || resolved?.tidalUrl,
          officialCover:
            resolved?.officialCover ||
            (typeof primaryEntity?.thumbnailUrl === 'string' ? primaryEntity.thumbnailUrl : undefined),
          title: resolved?.title || (typeof primaryEntity?.title === 'string' ? primaryEntity.title : undefined),
          artist:
            resolved?.artist ||
            (typeof primaryEntity?.artistName === 'string' ? primaryEntity.artistName : undefined),
          pageUrl: typeof payload?.pageUrl === 'string' ? payload.pageUrl : undefined,
          source: 'odesli',
        };
      }
    } catch {
      /* fallback safely */
    }
  }

  if (resolved && (resolved.youtubeId || resolved.deezerUrl || resolved.appleMusicUrl || resolved.officialCover)) {
    storeCache(key, resolved);
  }
  return resolved;
}

async function measureEndpoint(
  id: string,
  label: string,
  role: string,
  url: string,
  init?: RequestInit,
  signal?: AbortSignal
): Promise<DedicatedServerProbe> {
  const started = performance.now();
  try {
    const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(4800)]) : AbortSignal.timeout(4800);
    const res = await catalogFetch(url, { ...(init || {}), signal: sig });
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    if (res.ok) {
      return { id, label, role, status: latencyMs > 1800 ? 'degraded' : 'ok', latencyMs, detail: `${latencyMs} ms` };
    }
    return {
      id,
      label,
      role,
      status: res.status === 429 || res.status >= 500 ? 'degraded' : 'offline',
      latencyMs,
      detail: `HTTP ${res.status}`,
    };
  } catch {
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    return { id, label, role, status: 'offline', latencyMs, detail: 'Sin respuesta' };
  }
}

/** Runs parallel latency checks against all dedicated catalog, audio/video, bridge & lyrics servers. */
export async function probeMusicServers(signal?: AbortSignal): Promise<DedicatedServerProbe[]> {
  return Promise.all([
    measureEndpoint(
      'ytm',
      'YouTube Music',
      'Audio Hi-Fi y Canvas',
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://music.youtube.com', Referer: 'https://music.youtube.com/' },
        body: JSON.stringify({ query: 'Morat', context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20250317.01.00', hl: 'es' } } }),
      },
      signal
    ),
    measureEndpoint(
      'deezer',
      'Deezer Catálogo',
      'Metadatos e ISRC',
      'https://api.deezer.com/search?q=Morat&limit=1',
      undefined,
      signal
    ),
    measureEndpoint(
      'apple',
      'Apple / iTunes HD',
      'Portadas y Canvas HD',
      'https://itunes.apple.com/search?term=Morat&entity=song&limit=1',
      undefined,
      signal
    ),
    measureEndpoint(
      'spotify',
      'Spotify Público',
      'Enlaces y carátulas',
      'https://open.spotify.com/oembed?url=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F4uLU6hMCjMI75M1A2tKUQC',
      undefined,
      signal
    ),
    measureEndpoint(
      'odesli',
      'Odesli / Song.link',
      'Cruce ISRC multiplataforma',
      'https://api.song.link/v1-alpha.1/links?url=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F4uLU6hMCjMI75M1A2tKUQC',
      undefined,
      signal
    ),
    measureEndpoint(
      'lrclib',
      'LRCLIB',
      'Letras sincronizadas',
      'https://lrclib.net/api/search?q=Morat',
      undefined,
      signal
    ),
  ]);
}
