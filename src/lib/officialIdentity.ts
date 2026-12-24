import { cleanTitle, extractVariantTokens, recordingMatch, titleMatch } from './recordingMatch';
import { musicText } from './musicSearch';
import { findOfficialRecording, recordingById, searchRecordings, type YouTubeRecording } from './youtubeRecording';

/**
 * Finds who released a song and what it is called, from the released recording
 * itself. File tags, uploader names and file names only suggest where to look:
 * none of them is believed until the released recording agrees.
 */

export type OfficialIdentity = {
  title: string;
  artist: string;
  artistIds: string[];
  cover?: string;
  duration: number;
  videoId: string;
  /** How it was recognised, so the change can be explained. */
  proof: 'source' | 'name' | 'sound';
};

export type IdentityClue = { title: string; artist?: string };

export type IdentityQuestion = {
  /** Exact recording on YouTube Music, when the song came from there. */
  videoId?: string;
  duration?: number;
  /** What we have been told about the song, most believable first. */
  clues: IdentityClue[];
  /** Listens to both recordings. Only asked when the name alone is not enough. */
  sameSound?: (videoId: string) => Promise<boolean | null>;
};

const NOISE = new Set(
  ('official oficial video audio lyrics lyric letra letras con hd hq 4k mv music musica clip videoclip visualizer visualiser ' +
    'feat ft featuring prod by remastered remaster explicit mp3 m4a flac www com y and the el la x track pista kbps 128 192 256 320 ' +
    'topic vevo channel canal records subtitulada subtitulado espanol')
    .split(' ')
);

const words = (value: string) => musicText(value).split(' ').filter(Boolean);
const credits = (recording: YouTubeRecording) => recording.artists.map(artist => artist.name);

/** "Artista - Título", "Título - Artista" or "Artista | Título": both orders are possible. */
function readClue(clue: IdentityClue): IdentityClue[] {
  const title = clue.title.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = title.split(/\s+[-–—|]\s+|\s*\/\/\s*/).map(part => part.trim()).filter(Boolean);
  const pairs: IdentityClue[] = [];
  for (let cut = 1; cut < parts.length && cut <= 3; cut++) {
    const left = parts.slice(0, cut).join(' - ');
    const right = parts.slice(cut).join(' - ');
    pairs.push({ artist: left, title: right }, { artist: right, title: left });
  }
  return clue.artist ? [{ title, artist: clue.artist }, ...pairs] : pairs;
}

/** Everything the released title and artist say is already written in the clue, in any order. */
function writtenIn(clue: IdentityClue, recording: YouTubeRecording): number {
  const text = words(`${clue.title} ${clue.artist || ''}`);
  if (!text.length) return 0;
  const has = new Set(text);
  const title = words(cleanTitle(recording.title));
  if (!title.length || !title.every(word => has.has(word))) return 0;
  const artist = credits(recording).map(words).find(name => name.length && name.every(word => has.has(word)));
  if (!artist) return 0;
  const wanted = extractVariantTokens(clue.title);
  const found = extractVariantTokens(recording.title);
  if ([...found].some(variant => !wanted.has(variant)) || [...wanted].some(variant => !found.has(variant))) return 0;
  const known = new Set([...title, ...credits(recording).flatMap(words)]);
  // The uploader's name may be left over; a long unexplained rest means another song.
  const rest = words(clue.title).filter(word => !known.has(word) && !NOISE.has(word) && !/^\d+$/.test(word));
  return rest.length > Math.max(1, title.length) ? 0 : 0.8 - rest.length * 0.05;
}

const VERSION = /\s*[([][^)\]]*\b(?:en\s+vivo|live|ac[uú]stic[oa]|acoustic|unplugged|remix|slowed|reverb|sped\s*up|speed\s*up|nightcore|instrumental|karaoke|extended|cover)\b[^)\]]*[)\]]/gi;

/** Keeps the published title, without sales notes or guests that are already credited as artists. */
export function displayTitle(raw: string, artists: string[] = []): string {
  const credited = new Set(artists.flatMap(words));
  const clean = raw
    .replace(/\s*[([][^)\]]*\b(?:official|oficial|video\s*(?:clip|musical)?|music\s+video|lyrics?|letra|audio|visuali[sz]er|hd|4k|hq|mv|explicit|remaster(?:ed|izado)?)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s*(?:remaster(?:ed)?(?:\s*\d{4})?|\d{4}\s+remaster(?:ed)?|explicit|(?:official|lyric)\s+(?:music\s+)?video|video\s+oficial)\s*$/i, '')
    .replace(/\s*[([](?:feat\.?|ft\.?|featuring|with|con)\s+([^)\]]+)[)\]]/gi, (whole, guests: string) =>
      words(guests).every(word => credited.has(word) || word === 'y' || word === 'and') ? '' : whole
    )
    .replace(/\s+/g, ' ')
    .trim();
  return clean || raw.trim();
}

/** A video title often repeats the artist: "Shakira - Antología (Official Video)". */
function withoutArtist(title: string, artists: string[]): string {
  const parts = title.split(/\s+[-–—|]\s+/);
  if (parts.length < 2) return title;
  const names = new Set([...artists.flatMap(words), 'ft', 'feat', 'x', 'y', 'and', 'con']);
  const own = (part: string) => words(part).length > 0 && words(part).every(word => names.has(word));
  if (own(parts[0])) return parts.slice(1).join(' - ');
  if (own(parts[parts.length - 1])) return parts.slice(0, -1).join(' - ');
  return title;
}

const identity = (recording: YouTubeRecording, proof: OfficialIdentity['proof']): OfficialIdentity => ({
  title: displayTitle(recording.title, credits(recording)),
  artist: credits(recording).join(', '),
  artistIds: recording.artists.flatMap(artist => (artist.id ? [artist.id] : [])),
  ...(recording.cover && /googleusercontent\.com/.test(recording.cover) ? { cover: recording.cover } : {}),
  duration: recording.duration,
  videoId: recording.id,
  proof,
});

export async function findOfficialIdentity(question: IdentityQuestion, signal: AbortSignal): Promise<OfficialIdentity | null> {
  const source = question.videoId ? await recordingById(question.videoId, signal).catch(() => null) : null;
  if (source?.kind === 'track' && source.artists.length) return identity(source, 'source');

  if (source?.kind === 'video' && source.artists.length) {
    const title = withoutArtist(source.title, credits(source));
    // The video may open with a scene, so its length says little about the song's.
    const released = await findOfficialRecording({ title, artist: credits(source).join(', '), duration: source.duration }, signal, 90).catch(() => null);
    if (released) return { ...identity(released.recording, 'source'), duration: source.duration };
    return { ...identity(source, 'source'), title: displayTitle(title, credits(source)), cover: undefined };
  }

  const duration = question.duration || source?.duration || 0;
  const clues = source ? [{ title: source.title, artist: credits(source).join(', ') }, ...question.clues] : question.clues;
  const seen = new Map<string, { recording: YouTubeRecording; score: number; rank: number }>();
  const queries = new Set<string>();
  for (const clue of clues) {
    const text = cleanTitle(clue.title.replace(/_/g, ' '));
    if (words(text).length === 0) continue;
    // The uploader's name in the query hides the released recording, so ask both ways.
    if (clue.artist) queries.add(`${text} ${clue.artist}`);
    queries.add(text);
  }
  const readings = clues.flatMap(readClue);
  for (const query of [...queries].slice(0, 4)) {
    const rows = await searchRecordings(query, 'track', signal).catch(error => {
      if (signal.aborted) throw error;
      return [] as YouTubeRecording[];
    });
    rows.forEach((recording, rank) => {
      if (!recording.artists.length) return;
      const away = duration && recording.duration ? Math.abs(duration - recording.duration) : undefined;
      let score = 0;
      for (const reading of readings) {
        score = Math.max(
          score,
          recordingMatch({ title: reading.title, artist: reading.artist || '' }, { title: recording.title, artist: credits(recording), album: recording.album })
        );
      }
      for (const clue of clues) score = Math.max(score, writtenIn(clue, recording));
      // Title and artist agree; a lyric video may still add a few seconds of its own.
      if (score && away !== undefined) score = away > 60 ? 0 : score + 0.2 * Math.max(0, 1 - away / 12);
      const previous = seen.get(recording.id);
      if (!previous || score > previous.score) seen.set(recording.id, { recording, score, rank: Math.min(rank, previous?.rank ?? 99) });
    });
    if ([...seen.values()].some(entry => entry.score >= 0.85)) break;
  }

  const named = [...seen.values()].filter(entry => entry.score > 0).sort((a, b) => b.score - a.score || a.rank - b.rank)[0];
  if (named) return identity(named.recording, 'name');

  // Nobody told us the artist. The title and length narrow it down; the sound decides.
  const guesses = [...seen.values()]
    .filter(({ recording }) => duration > 0 && Math.abs(recording.duration - duration) <= 3)
    .filter(({ recording }) =>
      clues.some(clue => {
        const wanted = extractVariantTokens(clue.title);
        const found = extractVariantTokens(recording.title);
        return titleMatch(clue.title, recording.title) >= 0.9 && wanted.size === found.size && [...wanted].every(variant => found.has(variant));
      })
    )
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 3);
  for (const guess of guesses) {
    const same = question.sameSound ? await question.sameSound(guess.recording.id).catch(() => null) : null;
    if (signal.aborted) return null;
    if (same) return identity(guess.recording, 'sound');
  }

  // A slowed or live copy is not released, but its song is: keep the version note.
  for (const clue of clues) {
    const version = clue.title.match(VERSION)?.[0].trim();
    if (!version) continue;
    const plain = clue.title.replace(VERSION, '');
    const base = await findOfficialIdentity({ clues: [{ title: plain, artist: clue.artist }] }, signal);
    if (base) return { ...base, title: `${base.title} ${version}`, cover: undefined, videoId: '', duration };
  }
  return null;
}
