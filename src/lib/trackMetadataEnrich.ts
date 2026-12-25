import { isTauri } from '@tauri-apps/api/core';
import type { Track } from '../store/AppContext';
import { catalogFetch } from './musicNetwork';
import { musicText } from './musicSearch';
import { toDisplayName } from './musicDb';
import { creditedArtist } from './artistIdentity';
import { cleanMusicDisplayText } from './textSanitize';
import { findOfficialIdentity, type IdentityClue } from './officialIdentity';
import { offlineCover } from './offlineCover';
import { compareWithPublished } from './recordingAudio';
import { youtubeVideoId } from './youtubeRecording';

const UNKNOWN_ARTIST_RE = /^(?:|artista desconocido|unknown artist|unknown|desconocido|sin artista|various artists?|varios artistas?|youtube|music|música|audio|local)$/i;
const AUDIO_EXTENSION = /\.(?:mp3|flac|m4a|wav|ogg|opus|aac|webm|wma|mp4|aiff|ape)$/i;
const FILE_COLLISION = /\s+\((?:[2-9]|[1-9]\d{1,2})\)$/;
const JUNK_UPLOADER_RE = new RegExp(
  [
    '(?:^|\\b)(?:lyrics?|letras?|sub\\s*esp(?:a[nñ]ol|anol)|subtitulad[oa]s?|traducid[oa]s?|con\\s+letra)(?:\\b|$)',
    '(?:^|\\b)(?:official\\s*(?:audio|video|music\\s*video|lyric\\s*video|visualizer|channel)|(?:audio|video|canal)\\s*oficial|videoclip)(?:\\b|$)',
    '(?:^|\\b)(?:karaoke|nightcore|slowed(?:\\s*(?:\\+|&|and)?\\s*reverb)?|sped\\s*up|8d\\s*audio|bass\\s*boost(?:ed)?|no\\s*copyright|copyright\\s*free)(?:\\b|$)',
    '(?:^|\\b)(?:full\\s*album|playlist|compilaci[oó]n|compilation|recopilaci[oó]n|top\\s*(?:10|20|40|50|100)|descargar|mp3\\s*gratis)(?:\\b|$)',
    '(?:^|\\b)(?:m[uú]sica\\s+(?:para|de|sin|variada|urbana|latina|mix|hits)|reggaet[oó]n\\s+(?:mix|hits)|latin\\s+hits|trap\\s+(?:nation|latino))(?:\\b|$)',
    '(?:^|\\s)(?:track|pista|audio|grabaci[oó]n|recording|voz|voice)\\s*#?\\d+$',
    '^(?:vevo|youtube\\s*music|music\\s*video|lyric\\s*video|oficial|official|sony\\s*music.*|universal\\s*music.*|warner\\s*music.*|music\\s*(?:tv|hd|channel|mix|hits)|(?:hd|hq|4k)\\s*(?:music|audio|video)?|user\\s*\\d+|an[oó]nimo|desconocid[oa]|artista\\s+desconocido|various\\s*artists?|varios\\s*artistas?|unknown(?:\\s*artist)?)$',
  ].join('|'),
  'i'
);
const VERSION_NOISE_SEGMENT_RE = /^(?:\d{1,3}|official|oficial|audio|v[ií]deo|letra|lyrics?|live|en\s+vivo|remix|cover|ac[uú]stic[oa]?|acoustic|sesi[oó]n|session|versi[oó]n|version|edit|radio\s*edit|instrumental|karaoke|extended|remaster(?:ed)?|hd|4k|hq|intro|outro|interlude|bonus(?:\s+track)?)$/i;
const RIGHT_EDITION_RE = /(?:^|\b)(?:official|oficial|audio|video(?:\s+clip)?|lyric\s*video|lyrics?|letra|visualizer|live|en\s+vivo|acoustic|ac[uú]stic[oa]|unplugged|remix|edit|version|versi[oó]n|session|sesi[oó]n|instrumental|karaoke|remaster(?:ed)?|demo|slowed|reverb|sped\s*up|8d|hd|4k|hq)(?:\b|$)|^(?:track|pista|audio|grabaci[oó]n|parte?|pt\.?)\s*\d+$/i;
const EXTRA_VARIANT_WORDS = /\b(?:karaoke|tribute|tributo|lullaby|8-?bit|music\s*box|piano\s*(?:version|cover)|guitar\s*(?:version|cover)|acoustic\s*cover|cover\s*version|instrumental|ringtone|sped\s*up|slowed|remix|nightcore)\b/i;

function decodeHtmlEntities(raw: string): string {
  if (!raw || !raw.includes('&')) return raw;
  return raw
    .replace(/&#(\d+);/g, (full, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    })
    .replace(/&#x([0-9a-f]+);/gi, (full, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    })
    .replace(/&(amp|quot|apos|lt|gt|#39);/gi, m => {
      switch (m.toLowerCase()) {
        case '&amp;': return '&';
        case '&quot;': return '"';
        case '&apos;':
        case '&#39;': return "'";
        case '&lt;': return '<';
        case '&gt;': return '>';
        default: return m;
      }
    });
}

function smartDisplayName(raw: string): string {
  const clean = decodeHtmlEntities(String(raw || '')).replace(/\s+/g, ' ').trim();
  if (!clean) return clean;
  // Preserve short vowel-less uppercase acronyms like "DJ" or "BTS" inside title casing
  return toDisplayName(clean).replace(/\b([A-Z][a-z]{1,3})\b/g, (word) => {
    const origIdx = clean.toUpperCase().indexOf(word.toUpperCase());
    if (origIdx < 0) return word;
    const orig = clean.slice(origIdx, origIdx + word.length);
    if (orig === orig.toUpperCase() && !/[AEIOUÁÉÍÓÚÜY]/.test(orig)) {
      return orig;
    }
    return word;
  });
}

export function audioFileStem(path: string): string {
  return (path.split(/[\\/]/).pop() || '').replace(AUDIO_EXTENSION, '').trim();
}

export function titleFromAudioFilename(path: string): string {
  return audioFileStem(path).replace(FILE_COLLISION, '').trim();
}

export function isUnknownArtist(artist?: string | null): boolean {
  return UNKNOWN_ARTIST_RE.test(String(artist || '').trim());
}

export function isJunkUploaderArtist(artist?: string | null): boolean {
  const clean = decodeHtmlEntities(String(artist || '')).replace(/\s+/g, ' ').trim();
  if (!clean || isUnknownArtist(clean)) return true;
  return JUNK_UPLOADER_RE.test(clean);
}

export function cleanArtistName(raw?: string | null): string {
  let clean = decodeHtmlEntities(String(raw || '')).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  clean = clean.replace(/\s*[–—-]\s*Topic\s*$/i, '').trim();
  const vevo = clean.match(/^(.{2,}?)vevo$/i);
  if (vevo) {
    let base = vevo[1].trim();
    if (!/\s/.test(base) && /[a-záéíóúüñ]/.test(base)) {
      base = base
        .replace(/([a-záéíóúüñ])([A-ZÁÉÍÓÚÜÑ])/g, '$1 $2')
        .replace(/([A-ZÁÉÍÓÚÜÑ])([A-ZÁÉÍÓÚÜÑ][a-záéíóúüñ])/g, '$1 $2');
    }
    clean = base.trim();
  }
  const stripped = clean.replace(/\s+(?:Official|Oficial|Channel|Canal)\s*$/i, '').trim();
  if (stripped.length >= 2 && !isUnknownArtist(stripped)) {
    clean = stripped;
  }
  return clean;
}

export function cleanMetadataTitle(raw: string): string {
  return decodeHtmlEntities(String(raw || ''))
    .replace(/\.(?:mp3|flac|m4a|wav|ogg|opus|aac|webm)$/i, '')
    .replace(/^\s*\d{1,2}\s*[.\-–—]\s+/, '')
    .replace(
      /\s*[([][^)\]]*(?:official|oficial|music video|video\s*(?:oficial|clip|musical|lyric)?|lyrics?|letra|audio|visualizer|visualiser|hd|4k|hq|mv|remaster(?:ed)?|explicit|radio edit)[^)\]]*[)\]]/gi,
      ''
    )
    .replace(/\s+-\s*(?:remaster(?:ed)?(?:\s*\d{4})?|explicit|radio edit|single version)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripFeaturingForSearch(raw: string): string {
  return cleanMetadataTitle(raw)
    .replace(/\s*[([](?:feat\.?|ft\.?|featuring|with|con|prod\.?)\s+[^)\]]*[)\]]/gi, '')
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function primaryArtistName(raw?: string | null): string {
  const clean = cleanArtistName(raw);
  if (!clean || isJunkUploaderArtist(clean)) return '';
  return clean.split(/\s*(?:,|;|&|\b(?:feat\.?|ft\.?|with|con)\b|\s+[x×]\s+)\s*/i)[0]?.trim() || clean;
}

export function extractArtistAndTitleFromYouTube(
  rawTitle: string,
  rawChannel?: string | null
): { title: string; artist: string; extracted: boolean } {
  const decodedTitle = cleanMusicDisplayText(decodeHtmlEntities(String(rawTitle || '')));
  const decodedChannel = cleanMusicDisplayText(decodeHtmlEntities(String(rawChannel || '')));
  const isTopic = /\s*[–—-]\s*Topic\s*$/i.test(decodedChannel);
  const cleanedChannel = cleanArtistName(decodedChannel);
  const cleanedTitle = cleanMetadataTitle(decodedTitle) || decodedTitle || 'Sin título';

  const splitMatch = cleanedTitle.match(/^(.+?)\s+(?:[–—-]|\|)\s+(.+)$/);
  if (isTopic && cleanedChannel) {
    if (splitMatch) {
      const left = splitMatch[1].trim();
      const right = splitMatch[2].trim();
      if (right && (tokenOverlap(musicText(left), musicText(cleanedChannel)) >= 0.72 || creditedArtist(left, cleanedChannel))) {
        return { title: right, artist: cleanedChannel, extracted: false };
      }
    }
    return { title: cleanedTitle, artist: cleanedChannel, extracted: false };
  }

  if (splitMatch) {
    const left = splitMatch[1].trim();
    const right = splitMatch[2].trim();
    const validLeft =
      left.length >= 2 &&
      left.length <= 72 &&
      right.length >= 1 &&
      !VERSION_NOISE_SEGMENT_RE.test(left) &&
      !isJunkUploaderArtist(left);
    if (validLeft) {
      const channelValid = Boolean(cleanedChannel && !isJunkUploaderArtist(cleanedChannel));
      if (channelValid && tokenOverlap(musicText(right), musicText(cleanedChannel)) >= 0.72) {
        return { title: left, artist: cleanedChannel, extracted: true };
      }
      if (channelValid && (tokenOverlap(musicText(left), musicText(cleanedChannel)) >= 0.72 || creditedArtist(left, cleanedChannel))) {
        return { title: right, artist: cleanArtistName(left) || cleanedChannel, extracted: true };
      }
      if (!RIGHT_EDITION_RE.test(right) && (!channelValid || left.split(/\s+/).length <= 6)) {
        return { title: right, artist: cleanArtistName(left) || left, extracted: true };
      }
    }
  }

  return {
    title: cleanedTitle,
    artist: cleanedChannel || 'Artista desconocido',
    extracted: false,
  };
}

export function splitArtistTitle(raw: string): { artist?: string; title?: string } {
  const cleaned = cleanMetadataTitle(raw);
  const match = cleaned.match(/^(.+?)\s+(?:[–—-]|\|)\s+(.+)$/);
  if (!match) return {};
  const left = cleanArtistName(match[1].trim());
  const right = match[2].trim();
  if (
    !left ||
    !right ||
    left.length < 2 ||
    left.length > 72 ||
    VERSION_NOISE_SEGMENT_RE.test(left) ||
    isJunkUploaderArtist(left) ||
    RIGHT_EDITION_RE.test(right)
  ) {
    return {};
  }
  return { artist: smartDisplayName(left), title: smartDisplayName(right) };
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
  source: 'Deezer' | 'iTunes' | 'LRCLIB';
  score: number;
  lyricsVerified?: boolean;
  providerCount?: number;
}

interface RawScoredCandidate {
  title: string;
  artist: string;
  coverUrl?: string;
  duration?: number;
  source: 'Deezer' | 'iTunes' | 'LRCLIB';
  score: number;
  titleSim: number;
  artistSim: number;
  sameArtist: boolean;
  lyricsVerified: boolean;
  isCompilation?: boolean;
}

function normalizedLevenshteinSim(a: string, b: string): number {
  const x = musicText(a);
  const y = musicText(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const maxLen = Math.max(x.length, y.length);
  if (maxLen === 0) return 1;
  const prev = new Array<number>(y.length + 1);
  const curr = new Array<number>(y.length + 1);
  for (let j = 0; j <= y.length; j++) prev[j] = j;
  for (let i = 1; i <= x.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= y.length; j++) {
      const cost = x.charCodeAt(i - 1) === y.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= y.length; j++) prev[j] = curr[j];
  }
  return Math.max(0, 1 - prev[y.length] / maxLen);
}

export function artistSimilarity(a?: string | null, b?: string | null): number {
  const ca = cleanArtistName(a);
  const cb = cleanArtistName(b);
  if (!ca || !cb || isJunkUploaderArtist(ca) || isJunkUploaderArtist(cb)) return 0;
  if (creditedArtist(ca, cb)) return 0.96;
  const na = musicText(ca);
  const nb = musicText(cb);
  return Math.max(tokenOverlap(na, nb), normalizedLevenshteinSim(na, nb));
}

const LYRICS_FILLER_RE = /^(?:yeah+|oh+|uh+|coro|chorus|verso|verse|intro|outro|pre-chorus|bridge|puente|instrumental)$/;
function extractLyricWordSet(raw?: string): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  const cleaned = raw
    .replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const tokens = cleaned.match(/[a-z0-9]{4,}/g) || [];
  for (const w of tokens) {
    if (LYRICS_FILLER_RE.test(w)) continue;
    out.add(w);
    if (out.size >= 75) break;
  }
  return out;
}

export function lyricsTextOverlap(lyricsA?: string, lyricsB?: string): number {
  const setA = extractLyricWordSet(lyricsA);
  const setB = extractLyricWordSet(lyricsB);
  if (setA.size < 6 || setB.size < 6) return 0;
  let shared = 0;
  for (const w of setA) {
    if (setB.has(w)) shared++;
  }
  if (shared < 4) return 0;
  return shared / Math.min(setA.size, setB.size);
}

function hasDisallowedVariantWord(candTitle: string, wantTitle: string): boolean {
  const m = candTitle.match(EXTRA_VARIANT_WORDS);
  if (!m) return false;
  const word = m[0].toLowerCase().split(/\s+/)[0];
  return !wantTitle.toLowerCase().includes(word);
}

function scoreCatalogMatchDetailed(
  candTitle: string,
  candArtist: string,
  candDur: number,
  wantTitle: string,
  wantArtist: string,
  wantDur: number,
  rankIndex: number,
  allowCrossArtist: boolean,
  lyricsMatchRatio = 0
): { score: number; titleSim: number; artistSim: number; sameArtist: boolean; lyricsVerified: boolean } {
  if (hasDisallowedVariantWord(candTitle, wantTitle)) {
    return { score: 0, titleSim: 0, artistSim: 0, sameArtist: false, lyricsVerified: false };
  }

  const nt = musicText(cleanMetadataTitle(wantTitle));
  const ct = musicText(cleanMetadataTitle(candTitle));
  const ntBase = musicText(stripFeaturingForSearch(wantTitle));
  const ctBase = musicText(stripFeaturingForSearch(candTitle));
  const tSim = Math.max(
    tokenOverlap(nt, ct),
    tokenOverlap(ntBase, ctBase),
    tokenOverlap(musicText(wantTitle), musicText(candTitle)),
    normalizedLevenshteinSim(ntBase || nt, ctBase || ct) * 0.96
  );
  const hasKnownArtist = Boolean(wantArtist && !isJunkUploaderArtist(wantArtist));
  const aSim = hasKnownArtist ? Math.max(artistSimilarity(wantArtist, candArtist), artistSimilarity(primaryArtistName(wantArtist), primaryArtistName(candArtist)) * 0.94) : 0;
  const lyricsVerified = lyricsMatchRatio >= 0.30;
  const lyricsBonus = lyricsVerified ? 35 : 0;

  if (hasKnownArtist && aSim >= 0.58) {
    if (tSim < 0.74) return { score: 0, titleSim: tSim, artistSim: aSim, sameArtist: true, lyricsVerified };
    let durScore = 0;
    if (wantDur > 15 && candDur > 15) {
      const diff = Math.abs(wantDur - candDur);
      const maxDurDiff = aSim >= 0.65 && tSim >= 0.80 ? 18 : 8;
      if (diff > maxDurDiff && !lyricsVerified) return { score: 0, titleSim: tSim, artistSim: aSim, sameArtist: true, lyricsVerified };
      durScore = diff <= 3 ? 36 : diff <= 8 ? 24 : diff <= 18 ? 12 : 8;
    }
    const rankBonus = Math.max(0, 10 - rankIndex * 2);
    const total = tSim * 58 + aSim * 30 + durScore + rankBonus + lyricsBonus;
    return { score: total >= 76 ? total : 0, titleSim: tSim, artistSim: aSim, sameArtist: true, lyricsVerified };
  }

  // Missing/junk artist OR cross-artist recovery in deep normalize: strict title + strict duration/lyrics
  const minTitleSim = lyricsVerified ? 0.80 : allowCrossArtist && hasKnownArtist ? 0.88 : 0.90;
  if (tSim < minTitleSim) return { score: 0, titleSim: tSim, artistSim: aSim, sameArtist: false, lyricsVerified };
  if (!lyricsVerified) {
    if (wantDur <= 15 || candDur <= 15) return { score: 0, titleSim: tSim, artistSim: aSim, sameArtist: false, lyricsVerified };
    const diff = Math.abs(wantDur - candDur);
    if (diff > 3) return { score: 0, titleSim: tSim, artistSim: aSim, sameArtist: false, lyricsVerified };
  } else if (wantDur > 15 && candDur > 15 && Math.abs(wantDur - candDur) > 10) {
    return { score: 0, titleSim: tSim, artistSim: aSim, sameArtist: false, lyricsVerified };
  }

  const durScore = wantDur > 15 && candDur > 15 && Math.abs(wantDur - candDur) <= 3 ? 36 : 16;
  const rankBonus = Math.max(0, 12 - rankIndex * 2.5);
  const total = tSim * 60 + 0.35 * 30 + durScore + rankBonus + lyricsBonus;
  const threshold = lyricsVerified ? 82 : 92;
  return { score: total >= threshold ? total : 0, titleSim: tSim, artistSim: aSim, sameArtist: false, lyricsVerified };
}

async function queryMetadataProviders(
  queryTitle: string,
  queryArtist: string,
  cleanT: string,
  knownArtist: string,
  wantDur: number,
  allowCrossArtist: boolean,
  existingLyrics: string | undefined,
  signal?: AbortSignal,
  artworkOnly = false
): Promise<RawScoredCandidate[]> {
  const qCombined = queryArtist ? `${queryArtist} ${queryTitle}`.trim() : queryTitle.trim();
  const providerSignal = () => {
    const timeout = AbortSignal.timeout(4500);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
  };
  const out: RawScoredCandidate[] = [];

  const lrclibUrl = queryArtist
    ? `https://lrclib.net/api/search?${new URLSearchParams({ track_name: queryTitle, artist_name: queryArtist })}`
    : `https://lrclib.net/api/search?${new URLSearchParams({ q: queryTitle })}`;

  const [dzRes, itRes, lrcRes] = await Promise.allSettled([
    catalogFetch(`https://api.deezer.com/search?${new URLSearchParams({ q: qCombined, limit: '8' })}`, { signal: providerSignal() }),
    catalogFetch(`https://itunes.apple.com/search?${new URLSearchParams({ term: qCombined, entity: 'song', limit: '8' })}`, { signal: providerSignal() }),
    artworkOnly ? undefined : catalogFetch(lrclibUrl, { signal: providerSignal() }),
  ]);

  if (dzRes.status === 'fulfilled' && dzRes.value.ok) {
    try {
      const json = await dzRes.value.json();
      const rows = Array.isArray(json?.data) ? json.data : [];
      rows.forEach((row: any, idx: number) => {
        const title = String(row?.title_short || row?.title || '').trim();
        const artist = String(row?.artist?.name || '').trim();
        const dur = Number(row?.duration) || 0;
        const cover = row?.album?.cover_xl || row?.album?.cover_big || row?.album?.cover_medium || undefined;
        if (!title || !artist) return;
        const comp = isCompilationArtwork(row?.album?.title, undefined, artist, row?.album?.record_type);
        const det = scoreCatalogMatchDetailed(title, artist, dur, cleanT, knownArtist, wantDur, idx, allowCrossArtist);
        if (det.score > 0) {
          const albumBoost = !comp && musicText(String(row?.album?.title || '')) === musicText(cleanMetadataTitle(title)) ? 10 : 0;
          out.push({
            title,
            artist,
            coverUrl: typeof cover === 'string' && cover.startsWith('https://') ? cover : undefined,
            duration: dur || undefined,
            source: 'Deezer',
            score: Math.max(1, det.score + (cover ? 8 : 0) + albumBoost + (comp ? -65 : 18)),
            titleSim: det.titleSim,
            artistSim: det.artistSim,
            sameArtist: det.sameArtist,
            lyricsVerified: false,
            isCompilation: comp,
          });
        }
      });
    } catch { /* ignore */ }
  }

  if (itRes.status === 'fulfilled' && itRes.value.ok) {
    try {
      const json = await itRes.value.json();
      const rows = Array.isArray(json?.results) ? json.results : [];
      rows.forEach((row: any, idx: number) => {
        const title = String(row?.trackName || '').trim();
        const artist = String(row?.artistName || '').trim();
        const dur = Math.round((Number(row?.trackTimeMillis) || 0) / 1000);
        const rawArt = String(row?.artworkUrl100 || row?.artworkUrl60 || '').trim();
        const cover = rawArt ? rawArt.replace(/\/\d+x\d+bb\./i, '/1000x1000bb.') : undefined;
        if (!title || !artist) return;
        const comp = isCompilationArtwork(row?.collectionName, row?.collectionArtistName, artist);
        const det = scoreCatalogMatchDetailed(title, artist, dur, cleanT, knownArtist, wantDur, idx, allowCrossArtist);
        if (det.score > 0) {
          const albumBoost = !comp && musicText(String(row?.collectionName || '').replace(/\s*-\s*Single\s*$/i, '')) === musicText(cleanMetadataTitle(title)) ? 10 : 0;
          out.push({
            title,
            artist,
            coverUrl: cover && cover.startsWith('https://') ? cover : undefined,
            duration: dur || undefined,
            source: 'iTunes',
            score: Math.max(1, det.score + (cover ? 8 : 0) + albumBoost + (comp ? -65 : 18)),
            titleSim: det.titleSim,
            artistSim: det.artistSim,
            sameArtist: det.sameArtist,
            lyricsVerified: false,
            isCompilation: comp,
          });
        }
      });
    } catch { /* ignore */ }
  }

  if (lrcRes.status === 'fulfilled' && lrcRes.value?.ok) {
    try {
      const rows = await lrcRes.value.json();
      if (Array.isArray(rows)) {
        rows.slice(0, 8).forEach((row: any, idx: number) => {
          const title = String(row?.trackName || '').trim();
          const artist = String(row?.artistName || '').trim();
          const dur = Math.round(Number(row?.duration) || 0);
          const lrcBody = String(row?.plainLyrics || row?.syncedLyrics || '').trim();
          if (!title || !artist) return;
          const overlap = existingLyrics && lrcBody ? lyricsTextOverlap(existingLyrics, lrcBody) : 0;
          const det = scoreCatalogMatchDetailed(title, artist, dur, cleanT, knownArtist, wantDur, idx, allowCrossArtist, overlap);
          if (det.score > 0) {
            out.push({
              title,
              artist,
              duration: dur || undefined,
              source: 'LRCLIB',
              score: det.score,
              titleSim: det.titleSim,
              artistSim: det.artistSim,
              sameArtist: det.sameArtist,
              lyricsVerified: det.lyricsVerified,
            });
          }
        });
      }
    } catch { /* ignore */ }
  }

  return out;
}

export async function lookupTrackMetadataOnline(
  rawTitle: string,
  rawArtist?: string,
  duration?: number,
  signal?: AbortSignal,
  options?: { deep?: boolean; existingLyrics?: string; isLocalPersonal?: boolean; artworkOnly?: boolean }
): Promise<OnlineTrackMatch | null> {
  let cleanT = cleanMetadataTitle(rawTitle);
  if (!cleanT || cleanT.length < 2) return null;
  const cleanedArtist = cleanArtistName(rawArtist);
  let knownArtist = cleanedArtist && !isJunkUploaderArtist(cleanedArtist) ? cleanedArtist : '';
  if (!knownArtist) {
    const parsed = splitArtistTitle(cleanT);
    if (parsed.artist && parsed.title && !isJunkUploaderArtist(parsed.artist)) {
      knownArtist = cleanArtistName(parsed.artist);
      cleanT = cleanMetadataTitle(parsed.title) || parsed.title;
    }
  }
  const wantDur = Number(duration) || 0;
  const existingLyrics = options?.existingLyrics;
  const hasLyrics = Boolean(existingLyrics && extractLyricWordSet(existingLyrics).size >= 6);
  if (!knownArtist && (options?.artworkOnly || (wantDur <= 15 && !hasLyrics))) return null;

  const deep = options?.deep === true;
  const allCandidates = await queryMetadataProviders(
    cleanT,
    knownArtist,
    cleanT,
    knownArtist,
    wantDur,
    deep,
    existingLyrics,
    signal,
    options?.artworkOnly
  );

  const bestInitialSame = allCandidates.filter(c => c.sameArtist).reduce((m, c) => Math.max(m, c.score), 0);
  const baseTitle = stripFeaturingForSearch(cleanT);
  const leadArtist = primaryArtistName(knownArtist);
  if (
    bestInitialSame < 76 &&
    knownArtist &&
    (baseTitle !== cleanT || (leadArtist && leadArtist !== knownArtist)) &&
    !signal?.aborted
  ) {
    const cleanPass = await queryMetadataProviders(
      baseTitle || cleanT,
      leadArtist || knownArtist,
      cleanT,
      knownArtist,
      wantDur,
      deep,
      existingLyrics,
      signal,
      options?.artworkOnly
    );
    allCandidates.push(...cleanPass);
  }

  // In deep normalization mode, if knownArtist gave weak/no match or lyrics exist, also query by title alone
  // so misspelled artists or wrong YouTube uploader channels can be corrected via consensus + duration/lyrics.
  const bestSameArtist = allCandidates.filter(c => c.sameArtist).reduce((m, c) => Math.max(m, c.score), 0);
  if (deep && knownArtist && (bestSameArtist < 85 || hasLyrics) && !signal?.aborted) {
    const secondPass = await queryMetadataProviders(
      cleanT,
      '',
      cleanT,
      knownArtist,
      wantDur,
      true,
      existingLyrics,
      signal
    );
    allCandidates.push(...secondPass);
  }

  if (!allCandidates.length) return null;

  // Group candidates by canonical (artist, title) across Deezer/iTunes/LRCLIB for consensus & artwork pairing
  interface GroupedCandidate {
    title: string;
    artist: string;
    coverUrl?: string;
    coverIsCompilation?: boolean;
    duration?: number;
    source: 'Deezer' | 'iTunes' | 'LRCLIB';
    score: number;
    titleSim: number;
    sameArtist: boolean;
    lyricsVerified: boolean;
    sources: Set<'Deezer' | 'iTunes' | 'LRCLIB'>;
    artistKey: string;
  }

  const candidatePool = options?.artworkOnly
    ? (() => {
        const nonComp = allCandidates.filter(c => c.coverUrl && !c.isCompilation && c.sameArtist);
        return nonComp.length ? nonComp : allCandidates.filter(c => c.coverUrl && !c.isCompilation);
      })()
    : allCandidates;

  const groups = new Map<string, GroupedCandidate>();
  for (const c of candidatePool) {
    const ak = musicText(cleanArtistName(c.artist));
    const tk = musicText(cleanMetadataTitle(c.title));
    if (!ak || !tk) continue;
    if (options?.artworkOnly && (!c.coverUrl || !c.sameArtist || c.titleSim < 0.78)) continue;
    const gk = `${ak}::${tk}`;
    const existing = groups.get(gk);
    if (!existing) {
      groups.set(gk, {
        title: c.title,
        artist: c.artist,
        coverUrl: c.coverUrl,
        coverIsCompilation: c.isCompilation,
        duration: c.duration,
        source: c.source,
        score: c.score,
        titleSim: c.titleSim,
        sameArtist: c.sameArtist,
        lyricsVerified: c.lyricsVerified,
        sources: new Set([c.source]),
        artistKey: ak,
      });
    } else {
      existing.sources.add(c.source);
      if (c.coverUrl) {
        const upgradeNonComp = Boolean(existing.coverIsCompilation && !c.isCompilation);
        const keepNonComp = Boolean(existing.coverUrl && !existing.coverIsCompilation && c.isCompilation);
        if (!keepNonComp && (!existing.coverUrl || upgradeNonComp || (options?.artworkOnly ? c.score > existing.score : c.source === 'iTunes'))) {
          existing.coverUrl = c.coverUrl;
          existing.coverIsCompilation = c.isCompilation;
        }
      }
      if (!existing.duration && c.duration) existing.duration = c.duration;
      if (c.lyricsVerified) existing.lyricsVerified = true;
      if (c.sameArtist) existing.sameArtist = true;
      if (c.titleSim > existing.titleSim) existing.titleSim = c.titleSim;
      if (c.score > existing.score) {
        existing.score = c.score;
        existing.title = c.title;
        if (c.source !== 'LRCLIB') existing.source = c.source;
      }
    }
  }

  for (const g of groups.values()) {
    // Consensus boost when multiple independent databases agree
    if (g.sources.size >= 2) g.score += 18;
    if (g.sources.size >= 3) g.score += 10;
  }

  const sorted = [...groups.values()].sort((a, b) => b.score - a.score);
  if (!sorted.length) return null;

  // Enforce strict Anti-Random Consensus Gate
  const topSame = sorted.find(g => g.sameArtist);
  let winner: GroupedCandidate | null = null;

  if (!knownArtist) {
    const top = sorted[0];
    if (!top.lyricsVerified && cleanT.length < 4) return null;
    const rival = sorted.find(
      g => g.artistKey !== top.artistKey && !creditedArtist(g.artist, top.artist)
    );
    if (top.sources.size >= 2 || top.lyricsVerified || !rival || top.score - rival.score >= 12) {
      winner = top;
    }
  } else if (topSame && topSame.score >= 76) {
    winner = topSame;
  } else if (deep) {
    // Only replace an existing non-junk artist with unambiguous consensus + strict duration OR lyrics proof
    const candidate = sorted[0];
    const durOk = wantDur > 15 && candidate.duration && candidate.duration > 15
      ? Math.abs(wantDur - candidate.duration) <= (options?.isLocalPersonal ? 2 : 3)
      : false;
    const consensusOk =
      candidate.sources.size >= 2 &&
      candidate.titleSim >= (options?.isLocalPersonal ? 0.94 : 0.90) &&
      durOk &&
      (options?.isLocalPersonal ? cleanT.split(/\s+/).length >= 2 || cleanT.length >= 6 : cleanT.length >= 4);
    if ((candidate.lyricsVerified && candidate.titleSim >= 0.80) || consensusOk) {
      winner = candidate;
    }
  }

  if (!winner) return null;
  return {
    title: winner.title,
    artist: winner.artist,
    coverUrl: winner.coverUrl,
    duration: winner.duration,
    source: winner.source,
    score: winner.score,
    lyricsVerified: winner.lyricsVerified,
    providerCount: winner.sources.size,
  };
}

const ARTWORK_CACHE_KEY = 'west_official_artwork_cache_v7';

function isCompilationArtwork(
  album: unknown,
  albumArtist?: unknown,
  trackArtist?: unknown,
  recordType?: unknown
): boolean {
  if (String(recordType || '').toLowerCase() === 'compile') return true;
  const title = musicText(String(album || ''));
  const artist = musicText(String(albumArtist || ''));
  const mainArtist = musicText(cleanArtistName(String(trackArtist || '')));
  if (artist === 'various artists' || artist === 'varios artistas') return true;
  if (artist && mainArtist && artist !== mainArtist && !creditedArtist(String(albumArtist || ''), String(trackArtist || ''))) {
    return true;
  }
  return /\b(?:nominados?|los nuevos|varios artistas|various artists|greatest hits|grandes exitos|exitos(?:\s+\d{4})?|hits(?:\s+\d{4})?|lo mejor de|best of|recopilacion|compilation|now thats what i call|top\s*(?:10|20|40|50|100)|premios|grammy|antologia|anthology|soundtrack|banda sonora|verano\s+\d{4}|summer\s+\d{4}|party mix|megamix|coleccion)\b/.test(title);
}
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
  try {
    const { hostname, protocol, pathname } = new URL(url);
    return protocol === 'https:' && !/^\/a[-/]/.test(pathname) &&
      /^(?:cdn-images\.dzcdn\.net|is\d+-ssl\.mzstatic\.com|i\.scdn\.co|lh3\.googleusercontent\.com)$/.test(hostname);
  } catch { return false; }
}

function artworkCacheKey(rawTitle: string, rawArtist?: string, duration?: number, spotifyUrl?: string): string | null {
  const cleanT = cleanMetadataTitle(rawTitle);
  if (!cleanT || cleanT.length < 2) return null;
  const spotifyId = spotifyUrl?.match(/^https:\/\/open\.spotify\.com\/track\/([a-zA-Z0-9]+)/i)?.[1];
  if (spotifyId) return 'spotify:' + spotifyId;
  const cleanA = cleanArtistName(rawArtist);
  const validA = cleanA && !isJunkUploaderArtist(cleanA) ? cleanA : '';
  return `${musicText(validA)}::${musicText(cleanT)}::${Math.round((duration || 0) / 5)}`;
}

/** Synchronously reads previously cached official cover art so cards paint without swapping frames. */
export function getCachedOfficialArtwork(
  rawTitle: string,
  rawArtist?: string,
  duration?: number,
  spotifyUrl?: string
): string | null {
  ensureArtworkStorageLoaded();
  const key = artworkCacheKey(rawTitle, rawArtist, duration, spotifyUrl);
  if (!key) return null;
  return artworkMemCache.get(key) ?? null;
}

/**
 * Resolves high-resolution official square album art (Spotify oEmbed -> Deezer cover_xl -> Apple Music 1000x1000).
 * Cached in memory & localStorage so Discover grids and library views upgrade YouTube thumbnails without redundant hits.
 */
export function upgradeGoogleArtworkUrl(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'lh3.googleusercontent.com') return null;
    if (/=w\d+-h\d+/i.test(url)) {
      return url.replace(/=w\d+-h\d+[^/\s]*/i, '=w600-h600-l90-rj');
    }
    return url;
  } catch {
    return null;
  }
}

export async function resolveOfficialArtwork(
  rawTitle: string,
  rawArtist?: string,
  duration?: number,
  signal?: AbortSignal,
  spotifyUrl?: string,
  options?: { bypassCache?: boolean; coverHint?: string }
): Promise<string | null> {
  ensureArtworkStorageLoaded();
  let cleanT = cleanMetadataTitle(rawTitle);
  const cleanA = cleanArtistName(rawArtist);
  let validA = cleanA && !isJunkUploaderArtist(cleanA) ? cleanA : '';
  if (!validA && cleanT) {
    const split = splitArtistTitle(cleanT);
    if (split.artist && split.title && !isJunkUploaderArtist(split.artist)) {
      validA = split.artist;
      cleanT = split.title;
    }
  }
  if (!cleanT || cleanT.length < 2) return null;
  const spotifyId = spotifyUrl?.match(/^https:\/\/open\.spotify\.com\/track\/([a-zA-Z0-9]+)/i)?.[1];
  const cacheKey = artworkCacheKey(cleanT, validA || rawArtist, duration, spotifyUrl);
  if (!cacheKey) return null;
  if (signal?.aborted) return null;
  if (!options?.bypassCache && artworkMemCache.has(cacheKey)) {
    return artworkMemCache.get(cacheKey) ?? null;
  }
  if (!validA && (!duration || duration <= 15) && !spotifyId) {
    return upgradeGoogleArtworkUrl(options?.coverHint);
  }
  const pending = options?.bypassCache ? undefined : artworkInFlight.get(cacheKey);
  if (pending) return pending.then(url => signal?.aborted ? null : url);

  const task = (async (): Promise<string | null> => {
    try {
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

      const released = validA
        ? await findOfficialIdentity({ duration, clues: [{ title: cleanT, artist: validA }] }, AbortSignal.timeout(9000)).catch(() => null)
        : null;
      if (released?.cover) {
        artworkMemCache.set(cacheKey, released.cover);
        persistArtworkCacheEntry(cacheKey, released.cover);
        return released.cover;
      }
      const hit = await lookupTrackMetadataOnline(cleanT, validA, duration, undefined, {
        artworkOnly: true,
        deep: Boolean(options?.bypassCache),
      });
      const url = hit?.coverUrl || upgradeGoogleArtworkUrl(options?.coverHint) || null;
      if (url) {
        artworkMemCache.set(cacheKey, url);
        persistArtworkCacheEntry(cacheKey, url);
      }
      return url;
    } catch {
      return upgradeGoogleArtworkUrl(options?.coverHint);
    } finally {
      artworkInFlight.delete(cacheKey);
    }
  })();

  if (!options?.bypassCache) {
    artworkInFlight.set(cacheKey, task);
  }
  return task.then(url => signal?.aborted ? null : url);
}

export async function enrichTrackMetadata(
  track: Track,
  options?: { allowOnline?: boolean; preferOnlineTitle?: boolean; deepNormalize?: boolean; signal?: AbortSignal }
): Promise<{ patch: Partial<Track>; changed: boolean; official?: 'source' | 'name' | 'sound' }> {
  const allowOnline = options?.allowOnline !== false;
  const preferOnlineTitle = options?.preferOnlineTitle === true;
  const deepNormalize = options?.deepNormalize === true;
  let title = cleanMetadataTitle(track.title) || decodeHtmlEntities(track.title);
  let artist = cleanArtistName(track.artist);
  let coverImage = track.coverImage;
  let coverUrl = track.coverUrl;
  let duration = Number(track.duration) || 0;
  let tagged: IdentityClue | undefined;
  let existingLyrics: string | undefined;

  // 1. Read the file's own tags. They are a hint: whoever uploaded the file may have written them.
  const needsTags =
    isUnknownArtist(artist) ||
    isJunkUploaderArtist(artist) ||
    (!coverImage && !coverUrl) ||
    duration <= 0 ||
    deepNormalize;
  const localPath = track.localAudioPath || (track.source === 'local' ? track.url : '') || track.filePath || '';
  if (needsTags && localPath && !/^https?:\/\//i.test(localPath) && isTauri()) {
    try {
      const { extractAudioMetadata } = await import('./audioMetadata');
      const meta = await extractAudioMetadata(localPath);
      const tagArtist = cleanArtistName(meta.artist);
      if (meta.title || tagArtist) {
        tagged = { title: meta.title || title, artist: tagArtist && !isJunkUploaderArtist(tagArtist) ? tagArtist : undefined };
      }
      if (meta.title && (!title || title.length < 3 || /\.(mp3|m4a|flac|wav|ogg)$/i.test(track.title))) {
        title = cleanMetadataTitle(meta.title) || title;
      }
      if (meta.coverUrl && !coverImage) {
        coverImage = meta.coverUrl;
      }
      if (meta.duration && meta.duration > 0 && duration <= 0) {
        duration = Math.round(meta.duration);
      }
      if (meta.lyrics) {
        existingLyrics = meta.lyrics;
      }
    } catch {
      /* ignore file read failure */
    }
  }

  // Also check any saved/cached lyrics in West's lyrics store during deep normalization
  if (deepNormalize && !existingLyrics && typeof indexedDB !== 'undefined') {
    try {
      const { getTrackLyricsOverride } = await import('./lyrics');
      const lyr = await getTrackLyricsOverride(track.id);
      if (lyr?.plain) existingLyrics = lyr.plain;
    } catch { /* ignore */ }
  }

  // 2. The released recording says what the song is called and who made it
  if (allowOnline && track.source !== 'audius' && (deepNormalize || isJunkUploaderArtist(artist))) {
    const fileName = localPath || track.audioFile || '';
    const official = await findOfficialIdentity(
      {
        videoId: youtubeVideoId(track),
        duration,
        clues: [
          { title: track.title, artist: isJunkUploaderArtist(artist) ? undefined : artist },
          ...(tagged ? [tagged] : []),
          ...(fileName ? [{ title: audioFileStem(fileName) }] : []),
        ],
        sameSound: async videoId => (await compareWithPublished(track, videoId, options?.signal ?? AbortSignal.timeout(45000))) !== null,
      },
      options?.signal ?? AbortSignal.timeout(45000)
    ).catch(() => null);
    if (official) {
      const patch: Partial<Track> = {};
      if (official.title !== track.title) patch.title = official.title;
      if (official.artist !== track.artist) patch.artist = official.artist;
      if (official.artistIds.length && official.artistIds.join() !== track.artistCatalogIds?.join()) patch.artistCatalogIds = official.artistIds;
      if (duration <= 0 && official.duration) patch.duration = official.duration;
      else if (duration !== track.duration) patch.duration = duration;
      if (track.coverSource !== 'manual' && official.cover) {
        if (coverUrl !== official.cover && (deepNormalize || !isOfficialSquareCoverUrl(coverUrl))) patch.coverUrl = official.cover;
        // A picture stored in the file stays until the released one is safely stored in its place.
        if (deepNormalize && coverImage && patch.coverUrl) {
          const stored = await offlineCover(official.cover, options?.signal);
          if (stored) patch.coverImage = stored;
        }
      }
      if (coverImage && !patch.coverImage && coverImage !== track.coverImage) patch.coverImage = coverImage;
      const names = patch.title !== undefined || patch.artist !== undefined || patch.coverUrl !== undefined || patch.coverImage !== undefined;
      return { patch, changed: names || patch.duration !== undefined || patch.artistCatalogIds !== undefined, official: official.proof };
    }
  }

  // 3. Not released, or no connection: tidy up what we were told
  if (tagged?.artist && isJunkUploaderArtist(artist)) {
    artist = tagged.artist;
  } else {
    const isYtSource = track.source === 'youtube' || /^ytm?:/i.test(track.catalogId || '');
    if (isYtSource) {
      const parsedYt = extractArtistAndTitleFromYouTube(title, artist);
      if (parsedYt.extracted || isJunkUploaderArtist(artist)) {
        title = parsedYt.title;
        artist = parsedYt.artist;
      }
    } else if (isJunkUploaderArtist(artist) || deepNormalize) {
      const fromTitle = splitArtistTitle(title);
      if (fromTitle.artist && fromTitle.title && (isJunkUploaderArtist(artist) || deepNormalize)) {
        artist = fromTitle.artist;
        title = fromTitle.title;
      } else if (isJunkUploaderArtist(artist)) {
        const fileHint = (track.filePath || track.audioFile || track.url || '').split(/[\\/]/).pop() || '';
        const fromFile = splitArtistTitle(fileHint);
        if (fromFile.artist && fromFile.title) {
          artist = fromFile.artist;
          if (!title || title.length < 3) title = fromFile.title;
        }
      }
    }
  }

  // 4. Multi-provider catalog + LRCLIB lookup when artist is missing/wrong, official cover missing, or deepNormalize
  const needsOfficialCover = !coverImage && track.coverSource !== 'manual' && !isOfficialSquareCoverUrl(coverUrl);
  const artistMissingOrJunk = isJunkUploaderArtist(artist);
  if (allowOnline && (artistMissingOrJunk || needsOfficialCover || deepNormalize)) {
    const knownForQuery = artistMissingOrJunk ? '' : artist;
    const hit = await lookupTrackMetadataOnline(title, knownForQuery, duration, options?.signal, {
      deep: deepNormalize,
      existingLyrics,
      isLocalPersonal: track.source === 'local',
    });
    if (hit) {
      const cleanHitArtist = cleanArtistName(hit.artist);
      const validHitArtist = Boolean(cleanHitArtist && !isJunkUploaderArtist(cleanHitArtist));
      const allowsArtistCorrection =
        artistMissingOrJunk ||
        (deepNormalize &&
          validHitArtist &&
          (hit.lyricsVerified ||
            artistSimilarity(artist, cleanHitArtist) >= 0.58 ||
            (hit.providerCount ?? 1) >= 2));

      if (validHitArtist && allowsArtistCorrection) {
        artist = cleanHitArtist;
      }
      if ((preferOnlineTitle || title.length < 3) && hit.title) {
        title = hit.title;
      }
      if (needsOfficialCover && hit.coverUrl) {
        coverUrl = hit.coverUrl;
      }
      if (duration <= 0 && hit.duration && hit.duration > 0) {
        duration = hit.duration;
      }
    }
  }

  const finalTitle = smartDisplayName(title) || track.title;
  const finalArtist = isUnknownArtist(artist) ? 'Artista desconocido' : smartDisplayName(artist);

  if (coverUrl && isOfficialSquareCoverUrl(coverUrl)) {
    const ak = artworkCacheKey(finalTitle, finalArtist, duration);
    if (ak) {
      ensureArtworkStorageLoaded();
      artworkMemCache.set(ak, coverUrl);
      persistArtworkCacheEntry(ak, coverUrl);
    }
  }

  const patch: Partial<Track> = {};
  if (finalTitle !== track.title) patch.title = finalTitle;
  if (finalArtist !== track.artist) patch.artist = finalArtist;
  if (coverImage && coverImage !== track.coverImage) patch.coverImage = coverImage;
  if (coverUrl && coverUrl !== track.coverUrl) patch.coverUrl = coverUrl;
  if (duration > 0 && duration !== track.duration) patch.duration = duration;

  return { patch, changed: Object.keys(patch).length > 0 };
}
