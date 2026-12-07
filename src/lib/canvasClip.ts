import { invoke, isTauri } from '@tauri-apps/api/core';
import { catalogFetch, musicConnection } from './musicNetwork';
import { cleanMusicQuery, musicText } from './musicSearch';
import { cleanArtistName } from './trackMetadataEnrich';
import { findOfficialMusicVideos } from './youtubeMusic';

export type CanvasClipResult =
  | { kind: 'clip'; url: string; source: 'itunes-mv' | 'yt-direct'; loopStart: number; loopDuration: number; paletteVideoId?: string }
  | { kind: 'iframe'; videoId: string }
  | { kind: 'none' };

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
  if (clipCache.size >= 100) {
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
 * Intelligent real-video resolver (NEVER animates static covers as fake videoclips):
 * 1) Queries public Official Music Video (YouTube InnerTube) and public iTunes HD MV preview in parallel.
 * 2) In desktop Tauri: resolves crisp direct 1080p/720p H.264 MP4 stream via `get_youtube_video_canvas_stream`
 *    (skipping square 1:1 cover tracks and Art Tracks) or iTunes HD `.m4v` Canvas loop.
 * 3) Falls back to official MV iframe only if direct stream is unavailable; returns `{ kind: 'none' }` when
 *    no genuine music video exists.
 */
export async function resolveTrackCanvasClip(args: ResolveCanvasArgs): Promise<CanvasClipResult> {
  const key = makeKey(args);
  const hit = clipCache.get(key);
  if (hit) return hit;

  if (args.offline || !args.title.trim()) {
    return { kind: 'none' };
  }

  const [itunesSettled, omvSettled] = await Promise.allSettled([
    searchItunesMusicVideoPreview(args.title, args.artist, args.duration, args.signal),
    findOfficialMusicVideos(
      args.title,
      args.artist,
      args.duration,
      args.signal,
      args.directVideoId || undefined
    ),
  ]);
  if (args.signal?.aborted) throw new DOMException('Cancelado', 'AbortError');

  const itunesUrl = itunesSettled.status === 'fulfilled' ? itunesSettled.value : null;
  const omvIds = omvSettled.status === 'fulfilled' ? omvSettled.value : [];

  if (isTauri()) {
    const conn = musicConnection.getTransportOptions();
    const tryDirectStream = async (vid: string): Promise<CanvasClipResult | null> => {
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
          const loopStart = total >= 50 ? Math.round(total * 0.26) : 0;
          const loopDuration = total >= 50 ? 18 : Math.max(8, total - 1);
          return {
            kind: 'clip',
            url: stream.url,
            source: 'yt-direct',
            loopStart,
            loopDuration,
            paletteVideoId: vid,
          };
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
      }
      return null;
    };

    for (const vid of omvIds.slice(0, 3)) {
      const ytClip = await tryDirectStream(vid);
      if (ytClip) return storeCache(key, ytClip);
    }

    if (itunesUrl) {
      return storeCache(key, {
        kind: 'clip',
        url: itunesUrl,
        source: 'itunes-mv',
        loopStart: 1.5,
        loopDuration: 24,
        paletteVideoId: omvIds[0],
      });
    }

    if (!omvIds.length && args.directVideoId) {
      const directClip = await tryDirectStream(args.directVideoId);
      if (directClip) return storeCache(key, directClip);
    }

    // Desktop app: never expose broken/blocked YouTube iframes as a fallback
    return storeCache(key, { kind: 'none' });
  }

  // Browser / Playwright QA runtime
  if (itunesUrl) {
    return storeCache(key, {
      kind: 'clip',
      url: itunesUrl,
      source: 'itunes-mv',
      loopStart: 1.5,
      loopDuration: 24,
      paletteVideoId: omvIds[0],
    });
  }
  const chosenId = omvIds[0] || args.directVideoId;
  if (chosenId) {
    return storeCache(key, { kind: 'iframe', videoId: chosenId });
  }
  return storeCache(key, { kind: 'none' });
}
