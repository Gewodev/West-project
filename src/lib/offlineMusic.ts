/** Collections the listener wants without a connection (Me gusta, a list, an artist). */
import type { DownloadItem, Track } from '../store/AppContext';
import { extractYouTubeId } from './ytEngine';

export type OfflineSong = { id: string; title: string; artist: string; cover?: string; duration?: number };
export type OfflineCollection = { name: string; songs: OfflineSong[]; at: number };

const STORE = 'west_offline_collections_v1';
let all: Record<string, OfflineCollection> | null = null;
const listeners = new Set<() => void>();

function read(): Record<string, OfflineCollection> {
  if (all) return all;
  try {
    const value = JSON.parse(localStorage.getItem(STORE) || '{}');
    all = value && typeof value === 'object' ? value : {};
  } catch {
    all = {};
  }
  return all!;
}

function write(next: Record<string, OfflineCollection>) {
  all = next;
  try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* quota: kept until West closes */ }
  listeners.forEach(listener => listener());
}

export const offlineMusic = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  get: (key: string): OfflineCollection | undefined => read()[key],
  all: () => Object.values(read()),
  keep(key: string, name: string, songs: OfflineSong[]) {
    const old = read()[key];
    if (old && old.name === name && old.songs.length === songs.length && old.songs.every((song, i) => song.id === songs[i].id)) return;
    write({ ...read(), [key]: { name, songs, at: Date.now() } });
  },
  forget(key: string) {
    const next = { ...read() };
    delete next[key];
    write(next);
  },
};

export const videoLink = (id: string) => `https://www.youtube.com/watch?v=${id}`;

export const trackVideoId = (track: Pick<Track, 'url' | 'catalogId'>) =>
  extractYouTubeId(track.url || '') || (track.catalogId?.startsWith('ytm:') ? track.catalogId.slice(4) : '') || '';

/** Video ids that already have their audio on this computer. */
export function downloadedIds(tracks: Track[]): Set<string> {
  const ids = new Set<string>();
  for (const track of tracks) {
    if (!track.localAudioPath) continue;
    const id = trackVideoId(track);
    if (id) ids.add(id);
  }
  return ids;
}

/** Download jobs for the songs that are neither on disk nor already waiting. */
export function missingJobs(songs: OfflineSong[], folder: string, tracks: Track[], queue: DownloadItem[]) {
  const have = downloadedIds(tracks);
  const waiting = new Set(
    queue.filter(job => job.status === 'queued' || job.status === 'downloading').map(job => extractYouTubeId(job.url))
  );
  const seen = new Set<string>();
  return songs
    .filter(song => song.id.length === 11 && !have.has(song.id) && !waiting.has(song.id) && !seen.has(song.id) && !!seen.add(song.id))
    .map(song => ({
      title: song.title,
      artist: song.artist,
      url: videoLink(song.id),
      type: 'video' as const,
      totalItems: 1,
      thumbnail: song.cover,
      duration: song.duration,
      subfolder: folder,
      offline: true,
    }));
}

/** The songs of a West list that can be fetched: those that came from YouTube. */
export const offlineSongsOf = (tracks: Track[]): OfflineSong[] =>
  tracks.map(track => ({
    id: trackVideoId(track),
    title: track.title,
    artist: track.artist,
    cover: track.coverUrl || undefined,
    duration: track.duration || undefined,
  })).filter(song => song.id.length === 11);
