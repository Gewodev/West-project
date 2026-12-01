import { isTauri } from '@tauri-apps/api/core';

/**
 * Triple-layer persistence mirror (localStorage + IndexedDB + native Tauri AppData JSON).
 * Prevents WebView2 origin/cache resets or updates from ever losing critical user layouts,
 * installed plugins, custom themes, schedules, weather preferences, music index, or study state.
 */

const DIR_NAME = 'west-prefs';
const pendingDiskWrites = new Map<string, Promise<void>>();

export interface MirroredPayload<T> {
  data: T;
  updatedAt: number;
}

function normalizeFileKey(fileKey: string): string {
  return String(fileKey || '').trim().replace(/\.json$/i, '');
}

async function writeDiskJson(fileKey: string, payload: unknown): Promise<void> {
  if (!isTauri()) return;
  try {
    const cleanKey = normalizeFileKey(fileKey);
    if (!cleanKey) return;
    const { BaseDirectory, mkdir, writeTextFile } = await import('@tauri-apps/plugin-fs');
    try {
      await mkdir(DIR_NAME, { baseDir: BaseDirectory.AppData, recursive: true });
    } catch {
      /* directory may already exist */
    }
    await writeTextFile(`${DIR_NAME}/${cleanKey}.json`, JSON.stringify(payload), {
      baseDir: BaseDirectory.AppData,
    });
  } catch {
    /* non-fatal */
  }
}

async function readSingleDiskPath<T>(relPath: string): Promise<MirroredPayload<T> | null> {
  try {
    const { BaseDirectory, exists, readTextFile } = await import('@tauri-apps/plugin-fs');
    const ok = await exists(relPath, { baseDir: BaseDirectory.AppData });
    if (!ok) return null;
    const raw = await readTextFile(relPath, { baseDir: BaseDirectory.AppData });
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MirroredPayload<T> | T;
    if (
      parsed &&
      typeof parsed === 'object' &&
      'data' in (parsed as Record<string, unknown>) &&
      'updatedAt' in (parsed as Record<string, unknown>)
    ) {
      return parsed as MirroredPayload<T>;
    }
    return { data: parsed as T, updatedAt: 1 };
  } catch {
    return null;
  }
}

export async function readDiskJson<T>(fileKey: string): Promise<MirroredPayload<T> | null> {
  if (!isTauri()) return null;
  const cleanKey = normalizeFileKey(fileKey);
  if (!cleanKey) return null;

  const candidates = [`${DIR_NAME}/${cleanKey}.json`];
  // Legacy compatibility: older builds passed a key that already ended in `.json`,
  // producing `<key>.json.json`. Check both so no user file is ever stranded.
  if (fileKey.trim().toLowerCase().endsWith('.json')) {
    candidates.push(`${DIR_NAME}/${fileKey.trim()}.json`);
  } else {
    candidates.push(`${DIR_NAME}/${cleanKey}.json.json`);
  }

  let best: MirroredPayload<T> | null = null;
  for (const relPath of candidates) {
    const hit = await readSingleDiskPath<T>(relPath);
    if (hit && (!best || hit.updatedAt > best.updatedAt)) {
      best = hit;
    }
  }
  return best;
}

export function writeMirroredState<T>(
  fileKey: string,
  idbKey: string,
  data: T,
  updatedAt = Date.now()
): void {
  const payload: MirroredPayload<T> = { data, updatedAt };
  void import('idb-keyval')
    .then(({ set }) => set(idbKey, payload))
    .catch(() => {});
  const cleanKey = normalizeFileKey(fileKey);
  if (!isTauri() || !cleanKey) return;
  const previous = pendingDiskWrites.get(cleanKey) || Promise.resolve();
  const write = previous.then(() => writeDiskJson(cleanKey, payload));
  pendingDiskWrites.set(cleanKey, write);
  void write.finally(() => {
    if (pendingDiskWrites.get(cleanKey) === write) pendingDiskWrites.delete(cleanKey);
  });
}

export async function readNewestMirroredState<T>(
  fileKey: string,
  idbKey: string,
  localUpdatedAt: number
): Promise<MirroredPayload<T> | null> {
  let idbPayload: MirroredPayload<T> | null = null;
  try {
    const { get } = await import('idb-keyval');
    const raw = await get<MirroredPayload<T> | T>(idbKey);
    if (raw && typeof raw === 'object') {
      if (
        'data' in (raw as Record<string, unknown>) &&
        'updatedAt' in (raw as Record<string, unknown>)
      ) {
        idbPayload = raw as MirroredPayload<T>;
      } else {
        const ts =
          typeof (raw as Record<string, unknown>).updatedAt === 'number'
            ? ((raw as Record<string, unknown>).updatedAt as number)
            : 1;
        idbPayload = { data: raw as T, updatedAt: ts };
      }
    }
  } catch {
    /* ignore */
  }

  const diskPayload = await readDiskJson<T>(fileKey);

  let best: MirroredPayload<T> | null = idbPayload;
  if (diskPayload && (!best || diskPayload.updatedAt > best.updatedAt)) {
    best = diskPayload;
  }

  if (best && best.updatedAt > localUpdatedAt) {
    return best;
  }
  return null;
}
