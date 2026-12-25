import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCanvasQuality } from './audioQualityState';
import { getPerformanceTier } from './performanceProfile';
import { catalogFetch, musicConnection } from './musicNetwork';
import { cleanMusicQuery } from './musicSearch';
import { recordingMatch, withoutArtist } from './recordingMatch';
import { cleanArtistName, isJunkUploaderArtist } from './trackMetadataEnrich';
import { findOfficialVideos, recordingById, youtubeIsResting } from './youtubeRecording';

export type CanvasClipResult =
  | {
      kind: 'clip';
      url: string;
      source: 'itunes-mv' | 'yt-direct';
      loopStart: number;
      loopDuration: number;
      paletteVideoId?: string;
      paletteArtworkUrl?: string;
      width?: number;
      height?: number;
      codec?: string;
      qualityLabel?: string;
    }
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

function effectiveCanvasQuality(): string {
  return getPerformanceTier() === 'fluid' ? 'balanced' : getCanvasQuality();
}

function makeKey(args: ResolveCanvasArgs): string {
  const t = cleanMusicQuery(args.title);
  const a = cleanArtistName(args.artist);
  return `${args.trackId}|${t}|${a}|${args.directVideoId || ''}|${effectiveCanvasQuality()}|${isTauri() ? 'app' : 'web'}`;
}

export function getCachedCanvasClip(args: ResolveCanvasArgs): CanvasClipResult | null {
  if (!args.trackId || !args.title) return null;
  return clipCache.get(makeKey(args)) || null;
}

/** Direct links expire; the next request looks for a fresh one. */
export function forgetCanvasClip(args: ResolveCanvasArgs): void {
  clipCache.delete(makeKey(args));
}

function storeCache(key: string, value: CanvasClipResult): CanvasClipResult {
  // "No video" is only an answer when YouTube could be asked.
  if (value.kind === 'none' && youtubeIsResting()) return value;
  if (clipCache.size >= 100) {
    const oldest = clipCache.keys().next().value;
    if (oldest) clipCache.delete(oldest);
  }
  clipCache.set(key, value);
  return value;
}

async function searchItunesMusicVideoPreview(
  title: string,
  artist: string,
  duration?: number,
  signal?: AbortSignal
): Promise<{ url: string; artworkUrl?: string; width: number; height: number } | null> {
  const cleanT = cleanMusicQuery(title);
  const cleanA = cleanArtistName(artist);
  if (!cleanT || !cleanA) return null;
  const term = [cleanT, cleanA].filter(Boolean).join(' ').slice(0, 140);
  try {
    const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(4800)]) : AbortSignal.timeout(4800);
    const res = await catalogFetch(
      'https://itunes.apple.com/search?' +
        new URLSearchParams({
          term,
          entity: 'musicVideo',
          limit: '8',
        }),
      { signal: sig }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const rows = Array.isArray(json?.results) ? json.results : [];
    let bestHit: { url: string; artworkUrl?: string; width: number; height: number } | null = null;
    let bestScore = 0;
    for (const row of rows) {
      const preview = typeof row?.previewUrl === 'string' ? row.previewUrl.trim() : '';
      if (!preview || !/^https:\/\/.+\.(?:m4v|mp4)(?:\?|$)/i.test(preview)) continue;
      const candidate = { title: String(row?.trackName || ''), artist: String(row?.artistName || '') };
      const match = candidate.title && candidate.artist ? recordingMatch({ title, artist }, candidate) : 0;
      if (!match) continue;
      const length = Number(row?.trackTimeMillis || 0) / 1000;
      if (length > 15 && duration && (length - duration < -45 || length - duration > 150)) continue;
      const is1080 = /(?:1920w|1080p|h264lc)/i.test(preview);
      const is720 = /(?:1280w|720p)/i.test(preview);
      const hdBonus = is1080 ? 18 : is720 ? 10 : 0;
      const score = match * 100 + hdBonus;
      if (score > bestScore) {
        bestScore = score;
        bestHit = {
          url: preview,
          artworkUrl: typeof row.artworkUrl100 === 'string' && /^https:\/\/[^/]+\.mzstatic\.com\//i.test(row.artworkUrl100)
            ? row.artworkUrl100 : undefined,
          width: is1080 ? 1920 : is720 ? 1280 : 640,
          height: is1080 ? 1080 : is720 ? 720 : 480,
        };
      }
    }
    return bestHit;
  } catch {
    return null;
  }
}

/** The song's own video first; then its official ones. Nothing is better than another song's video. */
async function officialVideoIds(args: ResolveCanvasArgs): Promise<string[]> {
  const signal = args.signal ? AbortSignal.any([args.signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000);
  const own = args.directVideoId ? await recordingById(args.directVideoId, signal).catch(() => null) : null;
  const named = own && own.kind !== 'upload' && own.artists.length
    ? { title: withoutArtist(own.title, own.artists.map(artist => artist.name)), artist: own.artists.map(artist => artist.name).join(', ') }
    : { title: args.title, artist: isJunkUploaderArtist(args.artist) ? '' : cleanArtistName(args.artist) };
  const videos = named.artist ? await findOfficialVideos({ ...named, duration: args.duration }, signal).catch(() => []) : [];
  return [...new Set([...(own?.kind === 'video' ? [own.id] : []), ...videos.map(video => video.id)])];
}

export async function resolveTrackCanvasClip(args: ResolveCanvasArgs): Promise<CanvasClipResult> {
  const key = makeKey(args);
  const hit = clipCache.get(key);
  if (hit) return hit;

  if (args.offline || !args.title.trim()) {
    return { kind: 'none' };
  }

  const [itunesSettled, omvSettled] = await Promise.allSettled([
    searchItunesMusicVideoPreview(args.title, args.artist, args.duration, args.signal),
    officialVideoIds(args),
  ]);
  if (args.signal?.aborted) throw new DOMException('Cancelado', 'AbortError');

  const itunesHit = itunesSettled.status === 'fulfilled' ? itunesSettled.value : null;
  const omvIds = omvSettled.status === 'fulfilled' ? omvSettled.value : [];

  if (isTauri()) {
    const conn = musicConnection.getTransportOptions();
    const isFluid = getPerformanceTier() === 'fluid';
    const desiredQuality = effectiveCanvasQuality();

    // On 4-8 GB laptops (fluid), immediately use a verified iTunes 720p/1080p H.264 MV clip to avoid slow extra YouTube stream resolves.
    if (isFluid && itunesHit && itunesHit.height >= 720) {
      return storeCache(key, {
        kind: 'clip',
        url: itunesHit.url,
        source: 'itunes-mv',
        paletteArtworkUrl: itunesHit.artworkUrl,
        loopStart: 1.5,
        loopDuration: 24,
        paletteVideoId: omvIds[0],
        width: itunesHit.width,
        height: itunesHit.height,
        codec: 'H.264',
        qualityLabel: itunesHit.height >= 1080 ? 'Canvas 1080p' : 'Canvas 720p',
      });
    }

    const tryDirectStream = async (vid: string): Promise<Extract<CanvasClipResult, { kind: 'clip' }> | null> => {
      try {
        const stream = await invoke<{ url: string; durationSeconds: number; width: number; height: number; codec?: string }>(
          'get_youtube_video_canvas_stream',
          {
            url: `https://www.youtube.com/watch?v=${vid}`,
            proxyMode: conn.mode,
            proxyUrl: conn.mode === 'custom' ? conn.proxyUrl : undefined,
            quality: desiredQuality,
          }
        );
        if (args.signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
        if (stream?.url) {
          const total = Number(stream.durationSeconds) || 0;
          const loopStart = total >= 50 ? Math.round(total * 0.26) : 0;
          const loopDuration = total >= 50 ? 22 : Math.max(8, total - 1);
          const h = Number(stream.height) || 0;
          return {
            kind: 'clip',
            url: stream.url,
            source: 'yt-direct',
            loopStart,
            loopDuration,
            paletteVideoId: vid,
            width: Number(stream.width) || 0,
            height: h,
            codec: stream.codec || 'H.264',
            qualityLabel: h >= 1080 ? 'HD 1080p' : h >= 720 ? 'HD 720p' : undefined,
          };
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
      }
      return null;
    };

    const candidateLimit = isFluid ? 2 : 3;
    const minSatisfiedHeight = isFluid ? 720 : 1080;
    let bestYtClip: Extract<CanvasClipResult, { kind: 'clip' }> | null = null;
    for (const vid of omvIds.slice(0, candidateLimit)) {
      const ytClip = await tryDirectStream(vid);
      if (!ytClip) continue;
      if (!bestYtClip || (ytClip.height || 0) > (bestYtClip.height || 0)) {
        bestYtClip = ytClip;
      }
      if ((bestYtClip.height || 0) >= minSatisfiedHeight) break;
    }

    const itunesHeight = itunesHit?.height || 0;
    const ytHeight = bestYtClip?.height || 0;
    // Pick official iTunes HD 1080p MV preview if YouTube only returned SD (<720p) or matched lower resolution
    if (bestYtClip && (ytHeight >= 720 || ytHeight >= itunesHeight)) {
      return storeCache(key, bestYtClip);
    }

    if (itunesHit) {
      return storeCache(key, {
        kind: 'clip',
        url: itunesHit.url,
        source: 'itunes-mv',
        paletteArtworkUrl: itunesHit.artworkUrl,
        loopStart: 1.5,
        loopDuration: 24,
        paletteVideoId: omvIds[0],
        width: itunesHit.width,
        height: itunesHit.height,
        codec: 'H.264',
        qualityLabel: itunesHit.height >= 1080 ? 'Canvas 1080p' : itunesHit.height >= 720 ? 'Canvas 720p' : undefined,
      });
    }

    if (bestYtClip) {
      return storeCache(key, bestYtClip);
    }

    return storeCache(key, { kind: 'none' });
  }

  // Browser / Playwright QA runtime
  if (itunesHit) {
    return storeCache(key, {
      kind: 'clip',
      url: itunesHit.url,
      source: 'itunes-mv',
      paletteArtworkUrl: itunesHit.artworkUrl,
      loopStart: 1.5,
      loopDuration: 24,
      paletteVideoId: omvIds[0],
      width: itunesHit.width,
      height: itunesHit.height,
      codec: 'H.264',
      qualityLabel: itunesHit.height >= 1080 ? 'Canvas 1080p' : undefined,
    });
  }
  const chosenId = omvIds[0];
  if (chosenId) {
    return storeCache(key, { kind: 'iframe', videoId: chosenId });
  }
  return storeCache(key, { kind: 'none' });
}
