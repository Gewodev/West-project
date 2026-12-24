import { catalogFetch } from './musicNetwork';
import { recordingMatch, type RecordingIdentity } from './recordingMatch';
import type { LyricLine } from './lyrics';

/**
 * Reads what YouTube Music publishes about one exact recording: official title,
 * credited artists, album, length, cover and timed lyrics. No account needed.
 */

/** `track` is the released audio; `video` the official video; `upload` a third-party copy. */
export type RecordingKind = 'track' | 'video' | 'upload' | 'other';

export type YouTubeRecording = {
  id: string;
  title: string;
  artists: Array<{ name: string; id?: string }>;
  album?: string;
  year?: number;
  duration: number;
  kind: RecordingKind;
  cover?: string;
  lyricsId?: string;
};

const WEB_CLIENT = { clientName: 'WEB_REMIX', clientVersion: '1.20261201.01.00', hl: 'es', gl: 'PE' };
const TIMED_LYRICS_CLIENT = { clientName: 'ANDROID_MUSIC', clientVersion: '7.21.50', hl: 'en', gl: 'US' };
const SEARCH_FILTER = { track: 'EgWKAQIIAWoKEAkQBRAKEAMQBA==', video: 'EgWKAQIQAWoKEAkQBRAKEAMQBA==' };
const REMEMBERED = 200;

const memory = new Map<string, Promise<unknown>>();

/** One request per question, however many views ask; failures are not remembered. */
function remember<T>(key: string, load: () => Promise<T>, signal: AbortSignal): Promise<T> {
  let job = memory.get(key) as Promise<T> | undefined;
  if (!job) {
    job = load();
    memory.set(key, job);
    job.catch(() => memory.delete(key));
    if (memory.size > REMEMBERED) memory.delete(memory.keys().next().value as string);
  }
  if (signal.aborted) return Promise.reject(new DOMException('Cancelado', 'AbortError'));
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new DOMException('Cancelado', 'AbortError'));
    signal.addEventListener('abort', abort, { once: true });
    job!.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

async function request(endpoint: 'next' | 'browse' | 'search', client: object, body: object): Promise<any> {
  const response = await catalogFetch(`https://music.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    // Without a browser agent YouTube answers 200 with an empty page.
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://music.youtube.com',
      Referer: 'https://music.youtube.com/',
      'User-Agent': navigator.userAgent,
    },
    body: JSON.stringify({ context: { client }, ...body }),
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) throw Error(`YouTube Music respondió ${response.status}.`);
  return response.json();
}

/** Walks the response because YouTube nests the same renderer at changing depths. */
function collect(node: any, key: string, out: any[] = [], limit = 80): any[] {
  if (!node || typeof node !== 'object' || out.length >= limit) return out;
  if (Array.isArray(node)) for (const item of node) collect(item, key, out, limit);
  else
    for (const [name, value] of Object.entries(node)) {
      if (name === key) out.push(value);
      collect(value, key, out, limit);
    }
  return out;
}

const runText = (node: any): string => (node?.runs || []).map((run: any) => String(run?.text || '')).join('');

const seconds = (text: string): number => {
  const parts = text.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  return parts ? Number(parts[1] || 0) * 3600 + Number(parts[2]) * 60 + Number(parts[3]) : 0;
};

const kindOf = (value: unknown): RecordingKind =>
  value === 'MUSIC_VIDEO_TYPE_ATV' ? 'track' : value === 'MUSIC_VIDEO_TYPE_OMV' ? 'video' : value === 'MUSIC_VIDEO_TYPE_UGC' ? 'upload' : 'other';

const browseId = (run: any): string => String(run?.navigationEndpoint?.browseEndpoint?.browseId || '');

/** "Bad Bunny y Bomba Estéreo • Un Verano Sin Ti • 4:19" split into its credited parts. */
function readByline(runs: any[]): Pick<YouTubeRecording, 'artists' | 'album' | 'year' | 'duration'> {
  const groups: any[][] = [[]];
  for (const run of runs) {
    if (/^\s*•\s*$/.test(String(run?.text || ''))) groups.push([]);
    else groups[groups.length - 1].push(run);
  }
  const linked = groups[0].filter(run => browseId(run).startsWith('UC'));
  const artists = linked.length
    ? linked.map(run => ({ name: String(run.text).trim(), id: browseId(run) }))
    : groups[0]
        .map(run => ({ name: String(run?.text || '').trim() }))
        .filter(artist => artist.name && !/^(?:[,&y]|and|e)$/i.test(artist.name));
  const album = groups.flat().find(run => browseId(run).startsWith('MPRE'));
  const rest = groups.slice(1).map(group => group.map(run => String(run?.text || '')).join('').trim());
  const year = rest.map(text => /^(?:19|20)\d{2}$/.test(text) ? Number(text) : 0).find(Boolean);
  return {
    artists,
    ...(album ? { album: String(album.text).trim() } : {}),
    ...(year ? { year } : {}),
    duration: rest.map(seconds).find(Boolean) || 0,
  };
}

function readCover(node: any): string | undefined {
  const images = (node?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || node?.thumbnail?.thumbnails || []).filter(
    (image: any) => typeof image?.url === 'string' && /^https:/.test(image.url)
  );
  const best = [...images].sort((a: any, b: any) => (b.width || 0) - (a.width || 0))[0];
  // Album art is square and can be asked for at any size; a video still cannot.
  return best ? String(best.url).replace(/=w\d+-h\d+[^?]*$/, '=w1200-h1200-l90-rj') : undefined;
}

export function youtubeVideoId(track: { catalogId?: string; url?: string } | null | undefined): string {
  const id =
    track?.catalogId?.replace(/^ytm:/, '') || '';
  if (/^[\w-]{11}$/.test(id)) return id;
  return track?.url?.match(/(?:[?&]v=|youtu\.be\/|\/(?:embed|shorts)\/)([\w-]{11})(?![\w-])/)?.[1] || '';
}

export function recordingById(videoId: string, signal: AbortSignal): Promise<YouTubeRecording | null> {
  return remember(
    'id:' + videoId,
    async () => {
      const data = await request('next', WEB_CLIENT, { videoId, isAudioOnly: true });
      const row = collect(data, 'playlistPanelVideoRenderer').find(item => item?.videoId === videoId) || collect(data, 'playlistPanelVideoRenderer')[0];
      if (!row || (row.videoId && row.videoId !== videoId)) return null;
      const title = runText(row.title).trim();
      if (!title) return null;
      return {
        id: videoId,
        title,
        ...readByline(row.longBylineText?.runs || []),
        duration: seconds(runText(row.lengthText)),
        kind: kindOf(collect(row, 'musicVideoType')[0]),
        cover: readCover(row),
        lyricsId: collect(data, 'browseId', [], 400).find(id => typeof id === 'string' && id.startsWith('MPLYt')),
      };
    },
    signal
  );
}

export function searchRecordings(query: string, kind: 'track' | 'video', signal: AbortSignal): Promise<YouTubeRecording[]> {
  const text = query.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!text) return Promise.resolve([]);
  return remember(
    `${kind}:${text.toLocaleLowerCase()}`,
    async () => {
      const data = await request('search', WEB_CLIENT, { query: text, params: SEARCH_FILTER[kind] });
      return collect(data, 'musicResponsiveListItemRenderer', [], 24).flatMap((row: any): YouTubeRecording[] => {
        const columns = (row?.flexColumns || []).map((column: any) => column?.musicResponsiveListItemFlexColumnRenderer?.text);
        const id = String(row?.playlistItemData?.videoId || collect(columns[0], 'videoId')[0] || '');
        const title = runText(columns[0]).trim();
        if (!/^[\w-]{11}$/.test(id) || !title) return [];
        return [{ id, title, ...readByline(columns[1]?.runs || []), kind: kindOf(collect(row, 'musicVideoType')[0]), cover: readCover(row) }];
      });
    },
    signal
  );
}

export type RecordingHit = { recording: YouTubeRecording; score: number };

/** The released audio that matches this title, artist and length, or null rather than a guess. */
export async function findOfficialRecording(
  wanted: RecordingIdentity & { artist: string },
  signal: AbortSignal,
  tolerance = 3,
  kind: 'track' | 'video' = 'track'
): Promise<RecordingHit | null> {
  const rows = await searchRecordings(`${wanted.title} ${wanted.artist}`, kind, signal);
  let best: RecordingHit | null = null;
  for (const recording of rows) {
    const score = recordingMatch(
      wanted,
      { title: recording.title, artist: recording.artists.map(artist => artist.name), duration: recording.duration, album: recording.album },
      tolerance
    );
    if (score > (best?.score || 0)) best = { recording, score };
  }
  return best;
}

export function timedLyrics(lyricsId: string, signal: AbortSignal): Promise<LyricLine[]> {
  return remember(
    'lyrics:' + lyricsId,
    async () => {
      const data = await request('browse', TIMED_LYRICS_CLIENT, { browseId: lyricsId });
      const rows = collect(data, 'timedLyricsData')[0];
      const lines: LyricLine[] = [];
      for (const row of Array.isArray(rows) ? rows : []) {
        const start = Number(row?.cueRange?.startTimeMilliseconds);
        const end = Number(row?.cueRange?.endTimeMilliseconds);
        const text = String(row?.lyricLine || '').replace(/\s+/g, ' ').trim();
        if (!Number.isFinite(start) || !text || /^[♪♫🎵\s]+$/u.test(text)) continue;
        lines.push({ time: start / 1000, ...(end > start ? { endTime: end / 1000 } : {}), text });
      }
      return lines;
    },
    signal
  );
}
