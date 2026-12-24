import { get, set } from 'idb-keyval';
import { appDataDir, join } from '@tauri-apps/api/path';
import { exists, writeTextFile } from '@tauri-apps/plugin-fs';
import { isTauri } from './tauri';
import { isStateSnapshot, snapshotScore } from './stateSnapshot';

const STATE_KEY = 'owa_studio_data';

/**
 * Guarda intacta una copia del espacio de trabajo que no se va a usar ahora.
 * Si se entiende, queda con el formato de respaldo para poder importarla desde Ajustes.
 */
export async function saveRescueCopy(raw: string): Promise<void> {
  const id = await fingerprint(raw);
  let name = `rescate-${id}`;
  let content = raw;
  try {
    const value: unknown = JSON.parse(raw);
    if (isStateSnapshot(value)) {
      name = `rescate-${snapshotScore(value)}-${id}`;
      content = JSON.stringify({
        format: 'owa-studio-backup',
        version: 2,
        exportedAt: new Date().toISOString(),
        localStorage: {},
        idb: { key: STATE_KEY, value },
        plannerV3: null,
        stateEvents: null,
      });
    }
  } catch { /* Dañada: se conserva tal cual. */ }
  if (isTauri()) {
    try {
      const path = await join(await appDataDir(), `west-${name}.json`);
      if (!(await exists(path))) await writeTextFile(path, content);
      return;
    } catch { /* Sin disco: queda en la base local. */ }
  }
  const key = `west_${name}`;
  try { if (!(await get(key))) await set(key, content); } catch { /* No queda otro lugar donde guardarla. */ }
}

/** El mismo contenido da siempre el mismo nombre: no se duplica ni tapa a otra copia distinta. */
async function fingerprint(raw: string): Promise<string> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    return Array.from(new Uint8Array(digest, 0, 6), byte => byte.toString(16).padStart(2, '0')).join('');
  } catch { return `${raw.length}-${Date.now()}`; }
}
