import type { SavedMusicArtist } from './artistIdentity';
import { readNewestMirroredState, writeMirroredState, type MirroredPayload } from './persistentMirror';

const DISK_KEY = 'music_artists';
export const SAVED_ARTISTS_KEY = 'west_music_artists_v1';

export function parseSavedArtists(raw: string | null | undefined): MirroredPayload<SavedMusicArtist[]> | null {
  try {
    const snapshot = JSON.parse(raw || 'null');
    return Array.isArray(snapshot?.data) && Number.isFinite(snapshot.updatedAt) ? snapshot : null;
  } catch {
    return null;
  }
}

export function loadSavedArtistsSync(): SavedMusicArtist[] | null {
  try {
    return parseSavedArtists(localStorage.getItem(SAVED_ARTISTS_KEY))?.data ?? null;
  } catch {
    return null;
  }
}

export async function loadSavedArtists(): Promise<SavedMusicArtist[] | null> {
  let local: MirroredPayload<SavedMusicArtist[]> | null = null;
  try { local = parseSavedArtists(localStorage.getItem(SAVED_ARTISTS_KEY)); } catch { /* Try durable mirrors. */ }
  const mirror = await readNewestMirroredState<SavedMusicArtist[]>(DISK_KEY, SAVED_ARTISTS_KEY, local?.updatedAt ?? 0);
  return Array.isArray(mirror?.data) ? mirror.data : local?.data ?? null;
}

export function persistSavedArtists(artists: SavedMusicArtist[]) {
  const updatedAt = Date.now();
  try {
    localStorage.setItem(SAVED_ARTISTS_KEY, JSON.stringify({ data: artists, updatedAt }));
  } catch { /* IndexedDB and AppData still receive the update. */ }
  writeMirroredState(DISK_KEY, SAVED_ARTISTS_KEY, artists, updatedAt);
}
