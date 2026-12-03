import { isTauri } from '@tauri-apps/api/core';
import type { Track } from '../store/AppContext';
import { catalogFetch } from './musicNetwork';
import { musicText } from './musicSearch';
import { toDisplayName } from './musicDb';

const UNKNOWN_ARTIST_RE = /^(?:|artista desconocido|unknown artist|unknown|desconocido|sin artista|various artists?|varios artistas?|youtube|music|música|audio|local)$/i;
const AUDIO_EXTENSION = /\.(?:mp3|flac|m4a|wav|ogg|opus|aac|webm|wma|mp4|aiff|ape)$/i;
const FILE_COLLISION = /\s+\((?:[2-9]|[1-9]\d{1,2})\)$/;

export function audioFileStem(path: string): string {
  return (path.split(/[\\/]/).pop() || '').replace(AUDIO_EXTENSION, '').trim();
}

export function titleFromAudioFilename(path: string): string {
  return audioFileStem(path).replace(FILE_COLLISION, '').trim();
}

export function isUnknownArtist(artist?: string | null): boolean {
  return UNKNOWN_ARTIST_RE.test(String(artist || '').trim());
}

export function cleanMetadataTitle(raw: string): string {
  return String(raw || '')
    .replace(/\.(?:mp3|flac|m4a|wav|ogg|opus|aac|webm)$/i, '')
    .replace(/^\s*\d{1,2}\s*[.\-–—]\s+/, '')
    .replace(
      /\s*[([][^)\]]*(?:official|oficial|music video|video\s*(?:oficial|clip|musical|lyric)?|lyrics?|letra|audio|visualizer|hd|4k|hq|mv|remaster(?:ed)?|explicit|radio edit)[^)\]]*[)\]]/gi,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitArtistTitle(raw: string): { artist?: string; title?: string } {
  const cleaned = cleanMetadataTitle(raw);
  const match = cleaned.match(/^(.+?)\s+[–—-]\s+(.+)$/);
  if (!match) return {};
  const left = match[1].trim();
  const right = match[2].trim();
  if (!left || !right || left.length > 72 || /^\d+$/.test(left)) return {};
  return { artist: toDisplayName(left), title: toDisplayName(right) };
}

function tokenOverlap(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) {
    const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
    if (ratio >= 0.55) return 0.78 + ratio * 0.2;
  }
  const sa = new Set(a.split(' ').filter(Boolean));
  const sb = new Set(b.split(' ').filter(Boolean));
  if (!sa.size || !sb.size) return 0;
  let shared = 0;
  for (const w of sa) if (sb.has(w)) shared++;
  return shared / Math.max(1, sa.size + sb.size - shared);
}

export interface OnlineTrackMatch {
  title: string;
  artist: string;
  coverUrl?: string;
  duration?: number;
  source: 'Deezer' | 'iTunes';
  score: number;
}

function scoreCatalogMatch(
  candTitle: string,
  candArtist: string,
  candDur: number,
  wantTitle: string,
  wantArtist: string,
  wantDur: number,
  rankIndex: number
): number {
  const nt = musicText(cleanMetadataTitle(wantTitle));
  const ct = musicText(cleanMetadataTitle(candTitle));
  const tSim = Math.max(tokenOverlap(nt, ct), tokenOverlap(musicText(wantTitle), musicText(candTitle)));
  if (tSim < 0.72) return 0;

  let aSim = 0.65;
  if (wantArtist && !isUnknownArtist(wantArtist)) {
    const na = musicText(wantArtist);
    const ca = musicText(candArtist);
    aSim = tokenOverlap(na, ca);
    if (aSim < 0.45) return 0;
  }

  let durScore = 0;
  if (wantDur > 15 && candDur > 15) {
    const diff = Math.abs(wantDur - candDur);
    if (diff <= 3) durScore = 36;
    else if (diff <= 7) durScore = 24;
    else if (diff <= 14) durScore = 8;
    else if (diff <= 25) durScore = -12;
    else return 0;
  }

  // Prefer earlier/more popular hit when artist is unknown and title matches cleanly
  const rankBonus = Math.max(0, 12 - rankIndex * 2.5);
  return tSim * 60 + aSim * 30 + durScore + rankBonus;
}

export async function lookupTrackMetadataOnline(
  rawTitle: string,
  rawArtist?: string,
  duration?: number,
  signal?: AbortSignal
): Promise<OnlineTrackMatch | null> {
  const cleanT = cleanMetadataTitle(rawTitle);
  if (!cleanT || cleanT.length < 2) return null;
  const knownArtist = rawArtist && !isUnknownArtist(rawArtist) ? rawArtist.trim() : '';
  const query = knownArtist ? `${knownArtist} ${cleanT}` : cleanT;
  const wantDur = Number(duration) || 0;
  const candidates: OnlineTrackMatch[] = [];

  const providerSignal = () => {
    const timeout = AbortSignal.timeout(5000);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
  };

  // 1. Deezer public catalog (strong Latin, Spanish, Peruvian & global coverage + high-res covers)
  try {
    const res = await catalogFetch(
      `https://api.deezer.com/search?${new URLSearchParams({ q: query, limit: '8' })}`,
      { signal: providerSignal() }
    );
    if (res.ok) {
      const json = await res.json();
      const rows = Array.isArray(json?.data) ? json.data : [];
      rows.forEach((row: any, idx: number) => {
        const title = String(row?.title_short || row?.title || '').trim();
        const artist = String(row?.artist?.name || '').trim();
        const dur = Number(row?.duration) || 0;
        const cover =
          row?.album?.cover_xl ||
          row?.album?.cover_big ||
          row?.album?.cover_medium ||
          undefined;
        if (!title || !artist) return;
        const score = scoreCatalogMatch(title, artist, dur, cleanT, knownArtist, wantDur, idx);
        if (score >= 62) {
          candidates.push({
            title,
            artist,
            coverUrl: typeof cover === 'string' && cover.startsWith('https://') ? cover : undefined,
            duration: dur || undefined,
            source: 'Deezer',
            score: score + (cover ? 8 : 0),
          });
        }
      });
    }
  } catch {
    /* ignore and try iTunes */
  }

  // 2. iTunes / Apple Music Search API (reliable secondary catalog + 1000x1000 square artwork)
  if (!candidates.length || !candidates[0]?.coverUrl || candidates[0].score < 105) {
    try {
      const res = await catalogFetch(
        `https://itunes.apple.com/search?${new URLSearchParams({ term: query, entity: 'song', limit: '8' })}`,
        { signal: providerSignal() }
      );
      if (res.ok) {
        const json = await res.json();
        const rows = Array.isArray(json?.results) ? json.results : [];
        rows.forEach((row: any, idx: number) => {
          const title = String(row?.trackName || '').trim();
          const artist = String(row?.artistName || '').trim();
          const dur = Math.round((Number(row?.trackTimeMillis) || 0) / 1000);
          const rawArt = String(row?.artworkUrl100 || row?.artworkUrl60 || '').trim();
          const cover = rawArt
            ? rawArt.replace(/\/\d+x\d+bb\./i, '/1000x1000bb.')
            : undefined;
          if (!title || !artist) return;
          const score = scoreCatalogMatch(title, artist, dur, cleanT, knownArtist, wantDur, idx);
          if (score >= 62) {
            candidates.push({
              title,
              artist,
              coverUrl: cover && cover.startsWith('https://') ? cover : undefined,
              duration: dur || undefined,
              source: 'iTunes',
              score: score + (cover ? 8 : 0),
            });
          }
        });
      }
    } catch {
      /* ignore */
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] || null;
}

const ARTWORK_CACHE_KEY = 'west_official_artwork_cache_v2';
const artworkMemCache = new Map<string, string | null>();
const artworkInFlight = new Map<string, Promise<string | null>>();
let artworkStorageLoaded = false;

function ensureArtworkStorageLoaded(): void {
  if (artworkStorageLoaded) return;
  artworkStorageLoaded = true;
  try {
    const raw = localStorage.getItem(ARTWORK_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && v.startsWith('https://')) {
          artworkMemCache.set(k, v);
        }
      }
    }
  } catch { /* ignore */ }
}

function persistArtworkCacheEntry(key: string, url: string): void {
  try {
    const raw = localStorage.getItem(ARTWORK_CACHE_KEY);
    const current: Record<string, string> = raw ? JSON.parse(raw) : {};
    current[key] = url;
    const entries = Object.entries(current);
    const trimmed = entries.length > 400 ? Object.fromEntries(entries.slice(entries.length - 360)) : current;
    localStorage.setItem(ARTWORK_CACHE_KEY, JSON.stringify(trimmed));
  } catch { /* ignore */ }
}

export function isOfficialSquareCoverUrl(url?: string | null): boolean {
  if (!url) return false;
  return /cdn-images\.dzcdn\.net|is\d-ssl\.mzstatic\.com|i\.scdn\.co|lh3\.googleusercontent\.com/i.test(url);
}

/**
 * Resolves high-resolution official square album art (Spotify oEmbed -> Deezer cover_xl -> Apple Music 1000x1000).
 * Cached in memory & localStorage so Discover grids and library views upgrade YouTube thumbnails without redundant hits.
 */
export async function resolveOfficialArtwork(
  rawTitle: string,
  rawArtist?: string,
  duration?: number,
  signal?: AbortSignal,
  spotifyUrl?: string
): Promise<string | null> {
  ensureArtworkStorageLoaded();
  const cleanT = cleanMetadataTitle(rawTitle);
  const cleanA = rawArtist && !isUnknownArtist(rawArtist) ? rawArtist.trim() : '';
  if (!cleanT || cleanT.length < 2) return null;
  const spotifyId = spotifyUrl?.match(/^https:\/\/open\.spotify\.com\/track\/([a-zA-Z0-9]+)/i)?.[1];
  const cacheKey = spotifyId
    ? 'spotify:' + spotifyId
    : `${musicText(cleanA)}::${musicText(cleanT)}::${Math.round((duration || 0) / 5)}`;
  if (signal?.aborted) return null;
  if (artworkMemCache.has(cacheKey)) return artworkMemCache.get(cacheKey) ?? null;
  const pending = artworkInFlight.get(cacheKey);
  if (pending) return pending.then(url => signal?.aborted ? null : url);

  const task = (async (): Promise<string | null> => {
    try {
      // Optional direct Spotify oEmbed when a Spotify track URL is known
      if (spotifyId) {
        try {
          const res = await catalogFetch(
            `https://open.spotify.com/oembed?${new URLSearchParams({ url: 'https://open.spotify.com/track/' + spotifyId })}`,
            { signal: AbortSignal.timeout(5000) }
          );
          if (res.ok) {
            const json = await res.json();
            const thumb = typeof json?.thumbnail_url === 'string' ? json.thumbnail_url : '';
            if (thumb.startsWith('https://')) {
              artworkMemCache.set(cacheKey, thumb);
              persistArtworkCacheEntry(cacheKey, thumb);
              return thumb;
            }
          }
        } catch { /* fallback to Deezer / iTunes */ }
      }

      const hit = await lookupTrackMetadataOnline(cleanT, cleanA, duration);
      const url = hit?.coverUrl || null;
      if (url) {
        artworkMemCache.set(cacheKey, url);
        persistArtworkCacheEntry(cacheKey, url);
      }
      return url;
    } catch {
      return null;
    } finally {
      artworkInFlight.delete(cacheKey);
    }
  })();

  artworkInFlight.set(cacheKey, task);
  return task.then(url => signal?.aborted ? null : url);
}

export async function enrichTrackMetadata(
  track: Track,
  options?: { allowOnline?: boolean; preferOnlineTitle?: boolean; signal?: AbortSignal }
): Promise<{ patch: Partial<Track>; changed: boolean }> {
  const allowOnline = options?.allowOnline !== false;
  const preferOnlineTitle = options?.preferOnlineTitle === true;
  let title = cleanMetadataTitle(track.title) || track.title;
  let artist = track.artist || '';
  let coverImage = track.coverImage;
  let coverUrl = track.coverUrl;
  let duration = Number(track.duration) || 0;

  // 1. Split "Artist - Title" from title or filename if artist is missing
  if (isUnknownArtist(artist)) {
    const fromTitle = splitArtistTitle(title);
    if (fromTitle.artist && fromTitle.title) {
      artist = fromTitle.artist;
      title = fromTitle.title;
    } else {
      const fileHint = (track.filePath || track.audioFile || track.url || '').split(/[\\/]/).pop() || '';
      const fromFile = splitArtistTitle(fileHint);
      if (fromFile.artist && fromFile.title) {
        artist = fromFile.artist;
        if (!title || title.length < 3) title = fromFile.title;
      }
    }
  }

  // 2. Re-read embedded ID3/MP4/FLAC tags from local file if artist, cover, or duration is missing
  const needsTags = isUnknownArtist(artist) || (!coverImage && !coverUrl) || duration <= 0;
  const localPath = track.localAudioPath || (track.source === 'local' ? track.url : '') || track.filePath || '';
  if (needsTags && localPath && !/^https?:\/\//i.test(localPath) && isTauri()) {
    try {
      const { extractAudioMetadata } = await import('./audioMetadata');
      const meta = await extractAudioMetadata(localPath);
      if (meta.artist && isUnknownArtist(artist)) {
        artist = toDisplayName(meta.artist);
      }
      if (meta.title && (!title || title.length < 3 || /\.(mp3|m4a|flac|wav|ogg)$/i.test(track.title))) {
        title = toDisplayName(cleanMetadataTitle(meta.title));
      }
      if (meta.coverUrl && !coverImage && !coverUrl) {
        coverImage = meta.coverUrl;
      }
      if (meta.duration && meta.duration > 0 && duration <= 0) {
        duration = Math.round(meta.duration);
      }
    } catch {
      /* ignore file read failure */
    }
  }

  // 3. Online catalog lookup (Deezer + iTunes) when artist or cover is still missing
  const needsOnline = allowOnline && (isUnknownArtist(artist) || (!coverImage && !coverUrl));
  if (needsOnline) {
    const hit = await lookupTrackMetadataOnline(title, artist, duration, options?.signal);
    if (hit) {
      if (isUnknownArtist(artist) && hit.artist) {
        artist = hit.artist;
      }
      if ((preferOnlineTitle || title.length < 4 || title === title.toUpperCase() || title === title.toLowerCase()) && hit.title) {
        title = hit.title;
      }
      if (!coverImage && !coverUrl && hit.coverUrl) {
        coverUrl = hit.coverUrl;
      }
      if (duration <= 0 && hit.duration && hit.duration > 0) {
        duration = hit.duration;
      }
    }
  }

  // Clean display casing
  const finalTitle = toDisplayName(title) || track.title;
  const finalArtist = isUnknownArtist(artist) ? 'Artista desconocido' : toDisplayName(artist);

  const patch: Partial<Track> = {};
  if (finalTitle !== track.title) patch.title = finalTitle;
  if (finalArtist !== track.artist) patch.artist = finalArtist;
  if (coverImage && coverImage !== track.coverImage) patch.coverImage = coverImage;
  if (coverUrl && coverUrl !== track.coverUrl) patch.coverUrl = coverUrl;
  if (duration > 0 && duration !== track.duration) patch.duration = duration;

  return { patch, changed: Object.keys(patch).length > 0 };
}
