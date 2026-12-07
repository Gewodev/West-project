import type { Track } from '../store/AppContext';
import { readFile, writeFile, mkdir, exists, remove, copyFile, stat } from '@tauri-apps/plugin-fs';
import { appDataDir, join } from '@tauri-apps/api/path';
import { readNewestMirroredState, writeMirroredState } from './persistentMirror';
import { cleanMusicDisplayText } from './textSanitize';

// --- Nombres de archivo legibles: solo el título ("Título.ext") ---
// El artista vive en los metadatos, no en el nombre. Sin caracteres
// prohibidos en Windows, sin puntos/espacios al final, longitud acotada.

export function sanitizeFileName(s: string): string {
  const clean = String(s || '')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '')
    .replace(/[. ]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return clean;
}

const MINOR_WORDS_ES = new Set([
  'de', 'la', 'el', 'los', 'las', 'y', 'e', 'o', 'u', 'en', 'con', 'por',
  'para', 'sin', 'sobre', 'entre', 'del', 'al', 'un', 'una', 'unos', 'unas',
  'lo', 'le', 'les', 'se', 'su', 'sus', 'mi', 'tu', 'que', 'como', 'más', 'mas',
]);

// Mayúsculas tipo título en español: primera letra de cada palabra en
// mayúscula salvo artículos/preposiciones/conjunciones (que van en minúscula
// excepto al inicio o tras signo). SOLO se aplica si el texto viene TODO en
// mayúsculas o TODO en minúsculas; si ya mezcla (AC/DC, Dj Tiësto, will.i.am),
// se respeta tal cual.
export function toTitleCaseEs(s: string): string {
  const clean = String(s || '').replace(/\s+/g, ' ').trim();
  if (!clean) return clean;
  const letters = clean.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, '');
  if (!letters) return clean;
  const hasUpper = /[A-ZÁÉÍÓÚÜÑ]/.test(letters);
  const hasLower = /[a-záéíóúüñ]/.test(letters);
  if (hasUpper && hasLower) return clean;
  const lower = clean.toLowerCase();
  const parts = lower.split(' ');
  return parts
    .map((w, i) => {
      if (!w) return w;
      if (i > 0 && MINOR_WORDS_ES.has(w) && !/[¿¡("'.…!?:\-]$/.test(parts[i - 1])) {
        return w;
      }
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

// Tildes que se pueden restaurar con seguridad: la forma sin tilde casi
// nunca es correcta en títulos/nombres (se excluyen ambiguas como
// esta/solo/papa/tu/mi/si/para/como/martin/torres/etc.).
const ACCENT_DICT: Record<string, string> = {
  cancion: 'canci\u00F3n', corazon: 'coraz\u00F3n', adios: 'adi\u00F3s',
  limon: 'lim\u00F3n', frances: 'franc\u00E9s', avion: 'avi\u00F3n',
  arbol: '\u00E1rbol', angel: '\u00E1ngel', pasion: 'pasi\u00F3n',
  ilusion: 'ilusi\u00F3n', musica: 'm\u00FAsica', camara: 'c\u00E1mara',
  telefono: 'tel\u00E9fono', lapiz: 'l\u00E1piz', album: '\u00E1lbum',
  heroe: 'h\u00E9roe', dia: 'd\u00EDa', mia: 'm\u00EDa', tio: 't\u00EDo',
  rio: 'r\u00EDo', duo: 'd\u00FAo', facil: 'f\u00E1cil', dificil: 'dif\u00EDcil',
  mas: 'm\u00E1s', atras: 'atr\u00E1s', despues: 'despu\u00E9s',
  tambien: 'tambi\u00E9n', jamas: 'jam\u00E1s', ademas: 'adem\u00E1s',
  exito: '\u00E9xito', exitos: '\u00E9xitos', ultimo: '\u00FAltimo',
  ultimos: '\u00FAltimos', proximo: 'pr\u00F3ximo',
  jose: 'Jos\u00E9', maria: 'Mar\u00EDa', jesus: 'Jes\u00FAs',
  ramon: 'Ram\u00F3n', ruben: 'Rub\u00E9n', nino: 'Ni\u00F1o',
  suarez: 'Su\u00E1rez', lopez: 'L\u00F3pez', perez: 'P\u00E9rez',
  garcia: 'Garc\u00EDa', sanchez: 'S\u00E1nchez', diaz: 'D\u00EDaz',
  gomez: 'G\u00F3mez', hernandez: 'Hern\u00E1ndez', alvarez: '\u00C1lvarez',
  rodriguez: 'Rodr\u00EDguez', fernandez: 'Fern\u00E1ndez',
  jimenez: 'Jim\u00E9nez', nunez: 'N\u00FA\u00F1ez', ibanez: 'Ib\u00E1\u00F1ez',
  ramirez: 'Ram\u00EDrez', gonzalez: 'Gonz\u00E1lez', cardenas: 'C\u00E1rdenas',
  roman: 'Rom\u00E1n', simon: 'Sim\u00F3n', tomas: 'Tom\u00E1s',
  nicolas: 'Nicol\u00E1s', andres: 'Andr\u00E9s', sebastian: 'Sebasti\u00E1n',
  victor: 'V\u00EDctor', oscar: '\u00D3scar', cesar: 'C\u00E9sar',
  hector: 'H\u00E9ctor', adrian: 'Adri\u00E1n', ivan: 'Iv\u00E1n',
  raul: 'Ra\u00FAl', saul: 'Sa\u00FAl',
};

// Restaura tildes palabra por palabra (solo ASCII puro sin diacríticos;
// si la palabra ya trae tildes u otro formato intencional, se respeta).
export function restoreAccents(s: string): string {
  return String(s || '').split(/(\s+)/).map(tok => {
    if (/^\s*$/.test(tok)) return tok;
    const m = tok.match(/^([^A-Za-z]*)([A-Za-z]+)([^A-Za-z]*)$/);
    if (!m) return tok;
    const [, pre, core, post] = m;
    if (/[^\x00-\x7F]/.test(core)) return tok;
    const hit = ACCENT_DICT[core.toLowerCase()];
    if (!hit) return tok;
    if (core === core.toUpperCase() && core.length > 1) return pre + hit.toUpperCase() + post;
    if (core === core.toLowerCase()) return pre + hit.toLowerCase() + post;
    return pre + hit + post;
  }).join('');
}

export function toDisplayName(s: string): string {
  return restoreAccents(toTitleCaseEs(s));
}

// Nombre de archivo legible: "Artista - Título.ext" cuando hay artista conocido,
// o "Título.ext" si no se conoce. Único dentro de `taken` (agrega " (2)", " (3)"...).
export function buildAudioFileName(artist: string, title: string, ext: string, taken?: Set<string>): string {
  const t = sanitizeFileName(title) || 'Sin título';
  const aRaw = sanitizeFileName(artist);
  const hasRealArtist = Boolean(
    aRaw && !/^(?:artista desconocido|unknown artist|unknown|desconocido|sin artista|various artists?|varios)$/i.test(aRaw)
  );
  const e = (ext || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp3';
  const rawBase = hasRealArtist ? `${aRaw} - ${t}` : t;
  const base = rawBase.slice(0, 120).replace(/[. ]+$/g, '') || t.slice(0, 100);
  let name = `${base}.${e}`;
  if (taken) {
    let n = 2;
    const lower = new Set([...taken].map(x => x.toLowerCase()));
    while (lower.has(name.toLowerCase())) {
      const suff = ` (${n++})`;
      name = `${base.slice(0, 120 - suff.length - e.length - 1)}${suff}.${e}`;
    }
    taken.add(name);
  }
  return name;
}

const DB_NAME = 'OwaMusicDB';
const METADATA_STORE_NAME = 'tracks_metadata';
const FILES_STORE_NAME = 'tracks_files';
const DB_VERSION = 1;

let db: IDBDatabase | null = null;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (db) {
      return resolve(db);
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      console.error('IndexedDB error:', request.error);
      reject('Error opening IndexedDB.');
    };

    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };

    request.onupgradeneeded = (event) => {
      const dbInstance = (event.target as IDBOpenDBRequest).result;

      if (!dbInstance.objectStoreNames.contains(METADATA_STORE_NAME)) {
        dbInstance.createObjectStore(METADATA_STORE_NAME, { keyPath: 'id' });
      }

      if (!dbInstance.objectStoreNames.contains(FILES_STORE_NAME)) {
        dbInstance.createObjectStore(FILES_STORE_NAME, { keyPath: 'id' });
      }
    };
  });
}

function runDbTx<T>(
  database: IDBDatabase,
  storeName: string,
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>,
  errLabel: string
): Promise<T> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    const request = op(store);
    let settled = false;
    const fail = (reason: unknown) => {
      if (settled) return;
      settled = true;
      reject(`${errLabel}: ${reason}`);
    };
    request.onerror = () => fail(request.error);
    transaction.onerror = () => fail(transaction.error);
    transaction.onabort = () => fail(transaction.error || 'Transaction aborted');
    transaction.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve(request.result);
    };
  });
}

// --- METADATA OPERATIONS (exact AETHER pattern) ---

export async function saveTrackMetadata(track: Track): Promise<void> {
  const database = await openDB();
  const cleanTitle = cleanMusicDisplayText(track.title) || track.title;
  const cleanArtist = cleanMusicDisplayText(track.artist) || track.artist;
  const sanitized = cleanTitle === track.title && cleanArtist === track.artist
    ? track
    : { ...track, title: cleanTitle, artist: cleanArtist };
  await runDbTx(database, METADATA_STORE_NAME, 'readwrite', store => store.put(sanitized), `Error saving metadata for track ${track.id}`);
}

export async function getAllTracksMetadata(): Promise<Track[]> {
  const database = await openDB();
  const res = await runDbTx<Track[]>(database, METADATA_STORE_NAME, 'readonly', store => store.getAll(), 'Error fetching all track metadata');
  return (res || []).map(track => {
    const cleanTitle = cleanMusicDisplayText(track.title);
    const cleanArtist = cleanMusicDisplayText(track.artist);
    return {
      ...track,
      ...(cleanTitle ? { title: cleanTitle } : {}),
      ...(cleanArtist ? { artist: cleanArtist } : {}),
    };
  });
}

export async function deleteTrackMetadata(id: string): Promise<void> {
  const database = await openDB();
  await runDbTx(database, METADATA_STORE_NAME, 'readwrite', store => store.delete(id), 'Error deleting track metadata');
}

export async function clearAllTracksMetadata(): Promise<void> {
  const database = await openDB();
  await runDbTx(database, METADATA_STORE_NAME, 'readwrite', store => store.clear(), 'Error clearing track metadata');
}

// --- FILE OPERATIONS (exact AETHER pattern) ---

export async function addTrackFileToDB(id: string, file: File): Promise<void> {
  const database = await openDB();
  await runDbTx(database, FILES_STORE_NAME, 'readwrite', store => store.put({ id, file }), 'Error adding track file to DB');
}

export async function getTrackFileFromDB(id: string): Promise<File | undefined> {
  const database = await openDB();
  const res = await runDbTx<{ id: string; file?: File } | undefined>(
    database,
    FILES_STORE_NAME,
    'readonly',
    store => store.get(id),
    'Error fetching track file from DB'
  );
  return res?.file;
}

export async function deleteTrackFileFromDB(id: string): Promise<void> {
  const database = await openDB();
  await runDbTx(database, FILES_STORE_NAME, 'readwrite', store => store.delete(id), 'Error deleting track file from DB');
}

export async function clearAllTrackFiles(): Promise<void> {
  const database = await openDB();
  await runDbTx(database, FILES_STORE_NAME, 'readwrite', store => store.clear(), 'Error clearing track files');
}

export async function getAudioFilesDbStats(): Promise<{ count: number; bytes: number }> {
  try {
    const database = await openDB();
    return await new Promise((resolve) => {
      const tx = database.transaction(FILES_STORE_NAME, 'readonly');
      const store = tx.objectStore(FILES_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        let bytes = 0;
        for (const row of rows) {
          const f = row?.file;
          if (f && typeof f.size === 'number') bytes += f.size;
        }
        resolve({ count: rows.length, bytes });
      };
      req.onerror = () => resolve({ count: 0, bytes: 0 });
    });
  } catch {
    return { count: 0, bytes: 0 };
  }
}

/**
 * Elimina de IndexedDB SOLO las copias redundantes de audio que ya existen en
 * disco (o corresponden a canciones eliminadas), liberando cientos de MB / GB
 * sin perder ningún archivo de audio.
 */
export async function purgeRedundantAudioBlobs(
  tracks: Track[],
): Promise<{ removed: number; freedBytes: number }> {
  try {
    const database = await openDB();
    const rows = await new Promise<Array<{ id: string; file?: File }>>((resolve) => {
      const tx = database.transaction(FILES_STORE_NAME, 'readonly');
      const store = tx.objectStore(FILES_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
    if (!rows.length) return { removed: 0, freedBytes: 0 };

    const byId = new Map<string, Track>();
    for (const t of tracks) {
      if (t?.id) byId.set(t.id, t);
    }

    let musicDir = '';
    try { musicDir = await getMusicDir(); } catch { /* ignore */ }

    const toDelete: Array<{ id: string; size: number }> = [];
    for (const row of rows) {
      const id = String(row?.id || '');
      if (!id) continue;
      const size = row?.file && typeof row.file.size === 'number' ? row.file.size : 0;
      const track = byId.get(id);

      // Si la canción ya no existe en la biblioteca o es remota, el blob en IDB es huérfano.
      if (!track || track.source !== 'local') {
        toDelete.push({ id, size });
        continue;
      }

      // Verificar si el archivo de audio existe en disco antes de borrar la copia de IDB.
      const candidates: string[] = [];
      if (track.url && !track.url.startsWith('http') && !track.url.startsWith('blob:') && !track.url.startsWith('data:')) {
        candidates.push(track.url);
      }
      if (track.filePath) candidates.push(track.filePath);
      if (track.audioFile && musicDir) {
        try { candidates.push(await join(musicDir, track.audioFile)); } catch { /* ignore */ }
      }
      if (musicDir) {
        const ext = ((track.url || track.filePath || '').split('.').pop() || 'mp3').toLowerCase();
        try { candidates.push(await join(musicDir, `${track.id}.${ext}`)); } catch { /* ignore */ }
      }

      let foundOnDisk = false;
      for (const p of candidates) {
        try {
          if (await exists(p)) {
            foundOnDisk = true;
            break;
          }
        } catch { /* try next */ }
      }
      if (foundOnDisk) {
        toDelete.push({ id, size });
      }
    }

    let removed = 0;
    let freedBytes = 0;
    for (const item of toDelete) {
      try {
        await deleteTrackFileFromDB(item.id);
        removed++;
        freedBytes += item.size;
      } catch { /* continue */ }
    }
    return { removed, freedBytes };
  } catch {
    return { removed: 0, freedBytes: 0 };
  }
}

// --- LEGACY: keep saveAllTracks/loadAllTracks for backward compat with the debounced save ---
// These will no longer be used for primary persistence but keep for migration

const MUSIC_TRACKS_KEY = 'owa_music_tracks';

export async function saveAllTracks(tracks: Track[]): Promise<void> {
  const { set } = await import('idb-keyval');
  await set(MUSIC_TRACKS_KEY, JSON.stringify(tracks));
}

export async function loadAllTracks(): Promise<Track[]> {
  const { get } = await import('idb-keyval');
  const raw = await get(MUSIC_TRACKS_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as Track[];
  } catch {
    return [];
  }
}

const DELETED_TRACK_IDS_LS_KEY = 'west_deleted_track_ids_v1';
const DELETED_TRACK_IDS_DISK_KEY = 'deleted_tracks';
const DELETED_TRACK_IDS_IDB_KEY = 'west_deleted_track_ids_v1';
const MAX_DELETED_TRACK_IDS = 2500;

function sanitizeIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out.length > MAX_DELETED_TRACK_IDS ? out.slice(-MAX_DELETED_TRACK_IDS) : out;
}

export function readLocalDeletedTrackIds(): string[] {
  try {
    const raw = localStorage.getItem(DELETED_TRACK_IDS_LS_KEY);
    if (!raw) return [];
    return sanitizeIdList(JSON.parse(raw));
  } catch {
    return [];
  }
}

function writeLocalDeletedTrackIds(ids: string[]): void {
  try {
    const clean = sanitizeIdList(ids);
    if (clean.length === 0) {
      localStorage.removeItem(DELETED_TRACK_IDS_LS_KEY);
    } else {
      localStorage.setItem(DELETED_TRACK_IDS_LS_KEY, JSON.stringify(clean));
    }
  } catch { /* ignore storage quota */ }
}

export async function loadDeletedTrackIds(): Promise<Set<string>> {
  const local = readLocalDeletedTrackIds();
  const mirrored = await readNewestMirroredState<string[]>(
    DELETED_TRACK_IDS_DISK_KEY,
    DELETED_TRACK_IDS_IDB_KEY,
    0
  ).catch(() => null);
  const merged = sanitizeIdList([
    ...local,
    ...(Array.isArray(mirrored?.data) ? mirrored.data : []),
  ]);
  if (merged.length > local.length) {
    writeLocalDeletedTrackIds(merged);
  }
  return new Set(merged);
}

export function recordDeletedTrackIds(ids: Iterable<string>): void {
  const incoming = sanitizeIdList(Array.from(ids));
  if (incoming.length === 0) return;
  const prev = readLocalDeletedTrackIds();
  const incomingSet = new Set(incoming);
  const next = sanitizeIdList([...prev.filter(id => !incomingSet.has(id)), ...incoming]);
  writeLocalDeletedTrackIds(next);
  writeMirroredState(DELETED_TRACK_IDS_DISK_KEY, DELETED_TRACK_IDS_IDB_KEY, next);
}

export function unmarkDeletedTrackIds(ids: Iterable<string>): void {
  const restoreSet = new Set(sanitizeIdList(Array.from(ids)));
  if (restoreSet.size === 0) return;
  const prev = readLocalDeletedTrackIds();
  if (!prev.some(id => restoreSet.has(id))) return;
  const next = prev.filter(id => !restoreSet.has(id));
  writeLocalDeletedTrackIds(next);
  writeMirroredState(DELETED_TRACK_IDS_DISK_KEY, DELETED_TRACK_IDS_IDB_KEY, next);
}

export async function removeTracksFromLegacyAllTracks(ids: Iterable<string>): Promise<void> {
  const idSet = new Set(Array.from(ids).filter((id): id is string => typeof id === 'string' && id.length > 0));
  if (idSet.size === 0) return;
  try {
    const { get, set } = await import('idb-keyval');
    const raw = await get(MUSIC_TRACKS_KEY);
    if (!raw) return;
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return;
    const filtered = parsed.filter((t: any) => !t || typeof t !== 'object' || !idSet.has(t.id));
    if (filtered.length !== parsed.length) {
      await set(MUSIC_TRACKS_KEY, JSON.stringify(filtered));
    }
  } catch { /* non-fatal */ }
}

// --- AETHER PATTERN: Store audio files in IndexedDB for reliable playback ---

const MIME_MAP: Record<string, string> = {
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac',
  ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac',
  wma: 'audio/x-ms-wma', opus: 'audio/opus', mp4: 'audio/mp4',
  aiff: 'audio/aiff', ape: 'audio/ape',
};

export async function storeTrackFileInDB(id: string, filePath: string, preloadedData?: Uint8Array): Promise<void> {
  const data = preloadedData || await readFile(filePath);
  const ext = (filePath.split('.').pop() || 'mp3').toLowerCase();
  const mime = MIME_MAP[ext] || 'audio/mpeg';
  const fileName = filePath.split(/[/\\]/).pop() || `${id}.${ext}`;
  const blob = new Blob([data], { type: mime });
  const file = new File([blob], fileName, { type: mime });
  await addTrackFileToDB(id, file);
}

// --- FILESYSTEM OPS (keep for export/import) ---

export async function getMusicDir(): Promise<string> {
  return await join(await appDataDir(), 'music');
}

function normWinPath(p: string): string {
  return String(p || '').replace(/\\/g, '/').replace(/\/+$/g, '').toLowerCase();
}

export function isPathInsideDir(targetPath: string, dirPath: string): boolean {
  const t = normWinPath(targetPath);
  const d = normWinPath(dirPath);
  if (!t || !d) return false;
  return t === d || t.startsWith(`${d}/`);
}

export async function getLocalMusicReferenceStats(
  tracks: Track[],
): Promise<{ linkedExternalCount: number; appDataCopyCount: number; deduplicatableCount: number }> {
  let musicDir = '';
  try {
    musicDir = await getMusicDir();
  } catch {
    return { linkedExternalCount: 0, appDataCopyCount: 0, deduplicatableCount: 0 };
  }
  let linkedExternalCount = 0;
  let appDataCopyCount = 0;
  let deduplicatableCount = 0;

  for (const t of tracks) {
    if (!t || t.source !== 'local') continue;
    const url = t.url || '';
    const orig = t.filePath || '';
    const urlInAppData = Boolean(url && isPathInsideDir(url, musicDir));
    if (urlInAppData) {
      appDataCopyCount++;
      if (orig && !isPathInsideDir(orig, musicDir) && normWinPath(orig) !== normWinPath(url)) {
        deduplicatableCount++;
      }
    } else if (url || orig) {
      linkedExternalCount++;
    }
  }
  return { linkedExternalCount, appDataCopyCount, deduplicatableCount };
}

/**
 * Elimina copias antiguas en AppData/music/ cuando el archivo original del usuario
 * sigue existiendo en su carpeta original (`track.filePath`), y devuelve las
 * actualizaciones de pista para enlazarlas por ruta directa sin duplicar peso.
 */
export async function deduplicateAppDataMusicCopies(
  tracks: Track[],
): Promise<{ updates: Array<{ id: string; url: string }>; removedFiles: number; freedBytes: number }> {
  let musicDir = '';
  try {
    musicDir = await getMusicDir();
  } catch {
    return { updates: [], removedFiles: 0, freedBytes: 0 };
  }
  const updates: Array<{ id: string; url: string }> = [];
  let removedFiles = 0;
  let freedBytes = 0;

  for (const t of tracks) {
    if (!t || t.source !== 'local') continue;
    const url = t.url || '';
    const orig = t.filePath || '';
    if (!url || !orig) continue;
    if (!isPathInsideDir(url, musicDir)) continue;
    if (isPathInsideDir(orig, musicDir) || normWinPath(orig) === normWinPath(url)) continue;

    try {
      if (!(await exists(orig))) continue;
      let copyBytes = 0;
      if (await exists(url)) {
        try {
          const info = await stat(url);
          copyBytes = typeof info?.size === 'number' ? info.size : 0;
        } catch { /* size optional */ }
        try {
          await remove(url);
          removedFiles++;
          freedBytes += copyBytes;
        } catch { /* if locked, still switch reference */ }
      }
      updates.push({ id: t.id, url: orig.replace(/\\/g, '/') });
    } catch { /* keep track untouched */ }
  }
  return { updates, removedFiles, freedBytes };
}

export async function ensureMusicDir(): Promise<string> {
  const dir = await getMusicDir();
  const dirExists = await exists(dir);
  if (!dirExists) {
    await mkdir(dir, { recursive: true });
  }
  return dir;
}

export async function copyAudioToStorage(sourcePath: string, trackId: string, preloadedData?: Uint8Array, fileName?: string): Promise<string> {
  const musicDir = await ensureMusicDir();
  const ext = (sourcePath.split('.').pop() || 'mp3').toLowerCase();
  const destPath = await join(musicDir, fileName || `${trackId}.${ext}`);
  const data = preloadedData || await readFile(sourcePath);
  await writeFile(destPath, data);
  return destPath;
}

// Renombra dentro de la carpeta propia (copy+delete: no requiere permiso rename).
// Devuelve la ruta nueva o lanza si falla (el llamador conserva la anterior).
export async function renameAudioInStorage(oldFileName: string, newFileName: string): Promise<string> {
  if (!oldFileName || !newFileName || oldFileName === newFileName) {
    throw new Error('Nada que renombrar');
  }
  const musicDir = await getMusicDir();
  const oldPath = await join(musicDir, oldFileName);
  const newPath = await join(musicDir, newFileName);
  if (!(await exists(oldPath))) throw new Error('El archivo original ya no existe');
  if (await exists(newPath)) throw new Error('Ya existe un archivo con ese nombre');
  await copyFile(oldPath, newPath);
  await remove(oldPath).catch(() => {});
  return newPath;
}

async function removeManagedFileWithRetry(targetPath: string): Promise<void> {
  if (!(await exists(targetPath))) return;
  try {
    await remove(targetPath);
  } catch {
    await new Promise(resolve => setTimeout(resolve, 300));
    try {
      if (await exists(targetPath)) await remove(targetPath);
    } catch { /* keep non-fatal if OS still holds lock */ }
  }
}

export async function removeAudioFromStorage(
  trackId: string,
  fileName?: string,
  candidatePaths: Array<string | undefined> = [],
): Promise<void> {
  let musicDir = '';
  try {
    musicDir = await getMusicDir();
  } catch {
    return;
  }
  if (!musicDir) return;

  const seen = new Set<string>();
  const targets: string[] = [];
  const registerIfInsideMusicDir = (raw?: string) => {
    const p = String(raw || '').trim();
    if (!p || /^https?:\/\//i.test(p) || p.startsWith('blob:') || p.startsWith('data:')) return;
    if (!isPathInsideDir(p, musicDir)) return;
    const norm = normWinPath(p);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    targets.push(p);
  };

  if (fileName) {
    try {
      registerIfInsideMusicDir(await join(musicDir, fileName));
    } catch { /* ignore */ }
  }
  for (const cand of candidatePaths) {
    registerIfInsideMusicDir(cand);
  }
  const exts = ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'wma', 'opus', 'mp4', 'webm'];
  for (const ext of exts) {
    try {
      registerIfInsideMusicDir(await join(musicDir, `${trackId}.${ext}`));
    } catch { /* ignore */ }
  }

  for (const target of targets) {
    try {
      await removeManagedFileWithRetry(target);
    } catch { /* non-fatal */ }
  }
}

export async function clearAllAudioFiles(): Promise<number> {
  const musicDir = await getMusicDir();
  const dirExists = await exists(musicDir);
  if (!dirExists) return 0;
  const exts = ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'wma', 'opus', 'mp4'];
  let count = 0;
  for (const ext of exts) {
    try {
      const { readDir } = await import('@tauri-apps/plugin-fs');
      const entries = await readDir(musicDir);
      for (const entry of entries) {
        if (entry.isFile) {
          const fullPath = await join(musicDir, entry.name);
          try {
            await remove(fullPath);
            count++;
          } catch { /* skip */ }
        }
      }
      return count;
    } catch { /* try readDir */ }
  }
  return count;
}

export async function exportMusicLibrary(tracks: Track[], destDir: string): Promise<number> {
  await ensureMusicDir();
  const metadata = JSON.stringify({ tracks, exportedAt: new Date().toISOString() }, null, 2);
  const metadataPath = await join(destDir, 'owa_music_metadata.json');
  await writeFile(metadataPath, new TextEncoder().encode(metadata));

  let exportedCount = 0;
  for (const track of tracks) {
    if (track.source !== 'local') continue;
    let srcPath = track.url;
    if (!srcPath) continue;
    let localSrcPath = srcPath;
    try {
      const { exists: fileExists } = await import('@tauri-apps/plugin-fs');
      if (!(await fileExists(localSrcPath))) {
        const musicDir = await getMusicDir();
        const ext = (srcPath.split('.').pop() || 'mp3').toLowerCase();
        const maybeLocal = await join(musicDir, `${track.id}.${ext}`);
        if (await fileExists(maybeLocal)) {
          localSrcPath = maybeLocal;
        } else {
          continue;
        }
      }
      const data = await readFile(localSrcPath);
      const fileName = `${track.id}.${(localSrcPath.split('.').pop() || 'mp3').toLowerCase()}`;
      const destFile = await join(destDir, fileName);
      await writeFile(destFile, data);
      exportedCount++;
    } catch { /* skip this track */ }
  }
  return exportedCount;
}

export async function importMusicLibrary(destDir: string): Promise<{ tracks: Track[]; imported: number }> {
  const { readDir, readTextFile } = await import('@tauri-apps/plugin-fs');
  const metadataPath = await join(destDir, 'owa_music_metadata.json');
  const metaExists = await exists(metadataPath);
  if (!metaExists) {
    throw new Error('No se encontró owa_music_metadata.json en la carpeta seleccionada');
  }
  const metaJson = await readTextFile(metadataPath);
  const { tracks: importedTracks } = JSON.parse(metaJson) as { tracks: Track[]; exportedAt: string };

  const musicDir = await ensureMusicDir();
  let imported = 0;
  for (const track of importedTracks) {
    if (track.source !== 'local') continue;
    const ext = ((track.url || '').split('.').pop() || 'mp3').toLowerCase();
    const srcFile = await join(destDir, `${track.id}.${ext}`);
    const srcExists = await exists(srcFile);
    if (!srcExists) continue;
    const destPath = await join(musicDir, `${track.id}.${ext}`);
    const data = await readFile(srcFile);
    await writeFile(destPath, data);
    track.url = destPath;
    imported++;
  }
  return { tracks: importedTracks, imported };
}
