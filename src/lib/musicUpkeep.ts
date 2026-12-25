import type { Track } from '../store/AppContext';
import { titleMatch } from './recordingMatch';
import { musicText } from './musicSearch';

/** Finds repeated songs and lost files. It only reports; removing is the caller's decision. */

export type DuplicateGroup = { keep: Track; drop: Track[] };

const place = (value?: string) => (value || '').replace(/\\/g, '/').replace(/\/{2,}/g, '/').trim().toLowerCase();

const videoId = (track: Track) =>
  track.catalogId?.match(/^ytm:([\w-]{11})$/)?.[1] || track.url?.match(/(?:[?&]v=|youtu\.be\/)([\w-]{11})(?![\w-])/)?.[1] || '';

/** The copy worth keeping: the one that plays offline, that was chosen, and that says the most. */
function worth(track: Track): number {
  return (
    (track.source === 'local' ? 8 : track.localAudioPath ? 7 : 0) +
    (track.isFavorite ? 4 : 0) +
    (track.coverSource === 'manual' ? 2 : 0) +
    (track.coverImage || track.coverUrl ? 1 : 0) +
    (track.lyricsOffsetSeconds ? 1 : 0)
  );
}

export function duplicateGroups(tracks: Track[]): DuplicateGroup[] {
  // Search results and songs of open lists are not part of the library.
  const library = tracks.filter(track => track.librarySaved !== false);
  const group = new Map<Track, Track[]>();
  const join = (track: Track, other: Track) => {
    const members = group.get(other) || [other];
    const own = group.get(track) || [track];
    if (members === own) return;
    members.push(...own.filter(item => !members.includes(item)));
    for (const item of members) group.set(item, members);
  };
  const samePlace = new Map<string, Track>();
  const sameName = new Map<string, Track[]>();
  for (const track of library) {
    const keys = [videoId(track) && 'yt:' + videoId(track), place(track.filePath) && 'file:' + place(track.filePath), place(track.url) && 'url:' + place(track.url)];
    for (const key of keys) {
      if (!key) continue;
      const other = samePlace.get(key);
      if (other) join(track, other);
      else samePlace.set(key, track);
    }
    // Without a title or a length two songs cannot be told apart, so neither is touched.
    const title = musicText(track.title || '');
    const artist = musicText(track.artist || '');
    if (!title || !artist || !(track.duration > 0) || /^(?:artista desconocido|unknown artist|sin artista)$/.test(artist)) continue;
    const alike = sameName.get(title) || [];
    const other = alike.find(
      item => musicText(item.artist) === artist && Math.abs(item.duration - track.duration) <= 2 && titleMatch(item.title, track.title) === 1
    );
    if (other) join(track, other);
    alike.push(track);
    sameName.set(title, alike);
  }
  return [...new Set(group.values())].map(members => {
    const ordered = [...members].sort((a, b) => worth(b) - worth(a) || library.indexOf(a) - library.indexOf(b));
    return { keep: ordered[0], drop: ordered.slice(1) };
  });
}

/** What the kept copy must inherit so nothing the person chose is lost. */
export function mergedDuplicate({ keep, drop }: DuplicateGroup): Track {
  const all = [keep, ...drop];
  const cover = all.find(track => track.coverSource === 'manual') || all.find(track => track.coverImage || track.coverUrl);
  return {
    ...keep,
    isFavorite: all.some(track => track.isFavorite),
    ...(cover ? { coverImage: cover.coverImage, coverUrl: cover.coverUrl, coverSource: cover.coverSource } : {}),
    lyricsOffsetSeconds: keep.lyricsOffsetSeconds ?? drop.find(track => track.lyricsOffsetSeconds)?.lyricsOffsetSeconds,
    catalogId: keep.catalogId || drop.find(track => track.catalogId)?.catalogId,
    localAudioPath: keep.localAudioPath || drop.find(track => track.localAudioPath)?.localAudioPath,
  };
}

/** Songs keep their place in a list; the repeated copies point to the kept one. */
export function replaceTrackIds(ids: string[], replaced: Map<string, string>): string[] {
  return ids.some(id => replaced.has(id)) ? [...new Set(ids.map(id => replaced.get(id) || id))] : ids;
}

export type MissingFiles = { missing: Track[]; unreachable: Track[] };

/**
 * `missing`: the folder is there and the file is not. `unreachable`: the folder
 * itself cannot be read, as with a disconnected drive; those are never lost.
 */
export async function findMissingFiles(
  tracks: Track[],
  disk: { exists: (path: string) => Promise<boolean>; musicDir: string; hasCopy: (id: string) => Promise<boolean> }
): Promise<MissingFiles> {
  const result: MissingFiles = { missing: [], unreachable: [] };
  const folders = new Map<string, Promise<boolean>>();
  const folderExists = (path: string) => {
    const folder = path.replace(/[\\/][^\\/]*$/, '');
    let answer = folders.get(folder);
    if (!answer) folders.set(folder, (answer = folder ? disk.exists(folder).catch(() => false) : Promise.resolve(false)));
    return answer;
  };
  const local = tracks.filter(track => track.source === 'local' && track.librarySaved !== false);
  let cursor = 0;
  const work = async () => {
    while (cursor < local.length) {
      const track = local[cursor++];
      const paths = [
        track.url,
        track.localAudioPath,
        track.filePath,
        track.audioFile && disk.musicDir ? `${disk.musicDir.replace(/[\\/]$/, '')}/${track.audioFile}` : '',
      ].filter((path): path is string => !!path && !/^(?:https?|blob|data):/i.test(path));
      if (!paths.length) continue;
      let found = false;
      let blocked = false;
      for (const path of paths) {
        try {
          if (await disk.exists(path)) { found = true; break; }
        } catch { blocked = true; }
      }
      if (found || (await disk.hasCopy(track.id).catch(() => true))) continue;
      const folder = !blocked && (await folderExists(paths[0]));
      result[folder ? 'missing' : 'unreachable'].push(track);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, local.length) }, work));
  return result;
}
