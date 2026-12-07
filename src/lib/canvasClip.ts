import { invoke, isTauri } from '@tauri-apps/api/core';
import { catalogFetch, musicConnection } from './musicNetwork';
import { cleanMusicQuery, musicText } from './musicSearch';
import { cleanArtistName } from './trackMetadataEnrich';
import { findOfficialMusicVideo } from './youtubeMusic';

export type CanvasClipResult =
  | { kind: 'clip'; url: string; source: 'itunes-mv' | 'yt-direct'; loopStart: number; loopDuration: number }
  | { kind: 'iframe'; videoId: string }
  | { kind: 'artwork-motion' };

type ResolveCanvasArgs = {
  trackId: string;
  title: string;
  artist: string;
  duration?: number;
  directVideoId?: string | null;
  offline?: boolean;
  signal?: AbortSignal;
};

const clipCache = new Map<string, CanvasClipResult>();

function makeKey(args: ResolveCanvasArgs): string {
  const t = cleanMusicQuery(args.title);
  const a = cleanArtistName(args.artist);
  return `${args.trackId}|${t}|${a}|${args.directVideoId || ''}|${isTauri() ? 'app' : 'web'}`;
}

export function getCachedCanvasClip(args: ResolveCanvasArgs): CanvasClipResult | null {
  if (!args.trackId || !args.title) return null;
  return clipCache.get(makeKey(args)) || null;
}

function storeCache(key: string, value: CanvasClipResult): CanvasClipResult {
  if (clipCache.size >= 80) {
    const oldest = clipCache.keys().next().value;
    if (oldest) clipCache.delete(oldest);
  }
  clipCache.set(key, value);
  return value;
}

function tokenOverlap(a: string, b: string): number {
  const normA = musicText(a);
  const normB = musicText(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  if (normA.includes(normB) || normB.includes(normA)) {
    return 0.72 + (Math.min(normA.length, normB.length) / Math.max(normA.length, normB.length)) * 0.28;
  }
  const sa = new Set(normA.split(' ').filter(Boolean));
  const sb = new Set(normB.split(' ').filter(Boolean));
  if (!sa.size || !sb.size) return 0;
  let shared = 0;
  for (const tok of sa) if (sb.has(tok)) shared++;
  return shared / Math.min(sa.size, sb.size);
}

const EXCLUDE_MV_VARIANTS = ['karaoke', 'live', 'en vivo', 'concert', 'concierto', 'acoustic', 'acustico', 'remix', 'teaser', 'trailer', 'behind the scenes'];

async function searchItunesMusicVideoPreview(
  title: string,
  artist: string,
  duration?: number,
  signal?: AbortSignal
): Promise<string | null> {
  const cleanT = cleanMusicQuery(title);
  const cleanA = cleanArtistName(artist);
  if (!cleanT) return null;
  const term = [cleanT, cleanA].filter(Boolean).join(' ').slice(0, 140);
  try {
    const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(4800)]) : AbortSignal.timeout(4800);
    const res = await catalogFetch(
      'https://itunes.apple.com/search?' +
        new URLSearchParams({
          term,
          entity: 'musicVideo',
          limit: '6',
        }),
      { signal: sig }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const rows = Array.isArray(json?.results) ? json.results : [];
    const queryLower = musicText(`${title} ${artist}`);
    let bestUrl: string | null = null;
    let bestScore = 0;
    for (const row of rows) {
      const preview = typeof row?.previewUrl === 'string' ? row.previewUrl.trim() : '';
      if (!preview || !/^https:\/\/.+\.(?:m4v|mp4)(?:\?|$)/i.test(preview)) continue;
      const candTitle = String(row?.trackName || '').trim();
      const candArtist = String(row?.artistName || '').trim();
      if (!candTitle || !candArtist) continue;
      const candLower = musicText(candTitle);
      if (EXCLUDE_MV_VARIANTS.some(v => candLower.includes(v) && !queryLower.includes(v))) continue;
      const tSim = tokenOverlap(cleanT, cleanMusicQuery(candTitle));
      const aSim = cleanA ? tokenOverlap(cleanA, cleanArtistName(candArtist)) : 0.7;
      if (tSim < 0.72 || (cleanA && aSim < 0.6)) continue;
      const candDur = Number(row?.trackTimeMillis || 0) / 1000;
      if (candDur > 15 && duration && duration > 15 && Math.abs(candDur - duration) > 55) continue;
      const hdBonus = /(?:1920w|1080p|h264lc)/i.test(preview) ? 12 : /(?:1280w|720p)/i.test(preview) ? 6 : 0;
      const score = tSim * 60 + aSim * 40 + hdBonus;
      if (score > bestScore) {
        bestScore = score;
        bestUrl = preview;
      }
    }
    return bestUrl;
  } catch {
    return null;
  }
}

/**
 * Intelligent 3-tier Canvas clip resolver:
 * 1) Public iTunes HD music video preview (.m4v looping muted Canvas excerpt).
 * 2) Direct muted H.264 MP4 stream from an official music video (desktop Tauri, skipping Topic still covers).
 * 3) YouTube iframe fallback (for official music videos / browser mode) or cinematic artwork motion for Topic audio tracks.
 */
export async function resolveTrackCanvasClip(args: ResolveCanvasArgs): Promise<CanvasClipResult> {
  const key = makeKey(args);
  const hit = clipCache.get(key);
  if (hit) return hit;

  if (args.offline || !args.title.trim()) {
    return { kind: 'artwork-motion' };
  }

  // Tier 1: Official public iTunes Music Video excerpt (instant HD muted .m4v, no Topic static covers, no YouTube UI)
  const itunesUrl = await searchItunesMusicVideoPreview(args.title, args.artist, args.duration, args.signal);
  if (args.signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
  if (itunesUrl) {
    return storeCache(key, {
      kind: 'clip',
      url: itunesUrl,
      source: 'itunes-mv',
      loopStart: 1.5,
      loopDuration: 24,
    });
  }

  // Search for an Official Music Video (distinct from any Topic art-track ID)
  const omvId = await findOfficialMusicVideo(
    args.title,
    args.artist,
    args.duration,
    args.signal,
    args.directVideoId || undefined
  ).catch(() => null);
  if (args.signal?.aborted) throw new DOMException('Cancelado', 'AbortError');

  // Tier 2: Desktop native direct MP4 stream for real music videos (bypasses iframe UI overlays & keeps main audio uninterrupted)
  if (isTauri()) {
    const candidates = [omvId, args.directVideoId].filter((id): id is string => Boolean(id));
    const conn = musicConnection.getTransportOptions();
    for (const vid of candidates) {
      try {
        const stream = await invoke<{ url: string; durationSeconds: number; width: number; height: number }>(
          'get_youtube_video_canvas_stream',
          {
            url: `https://www.youtube.com/watch?v=${vid}`,
            proxyMode: conn.mode,
            proxyUrl: conn.mode === 'custom' ? conn.proxyUrl : undefined,
          }
        );
        if (args.signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
        if (stream?.url) {
          const total = Number(stream.durationSeconds) || 0;
          const loopStart = total >= 50 ? Math.round(total * 0.28) : 0;
          const loopDuration = total >= 50 ? 16 : Math.max(8, total - 1);
          return storeCache(key, {
            kind: 'clip',
            url: stream.url,
            source: 'yt-direct',
            loopStart,
            loopDuration,
          });
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
      }
    }

    // Tier 3 (desktop): If an official music video exists but direct stream wasn't available, fall back to OMV iframe;
    // otherwise use subtle cinematic artwork motion rather than a frozen Topic shirt thumbnail with YouTube pause icons.
    if (omvId) {
      return storeCache(key, { kind: 'iframe', videoId: omvId });
    }
    return storeCache(key, { kind: 'artwork-motion' });
  }

  // Tier 3 (browser / Playwright QA runtime): Keep iframe fallback compatible with YT embed & simulated players
  const chosenId = omvId || args.directVideoId;
  if (chosenId) {
    return storeCache(key, { kind: 'iframe', videoId: chosenId });
  }
  return storeCache(key, { kind: 'artwork-motion' });
}
