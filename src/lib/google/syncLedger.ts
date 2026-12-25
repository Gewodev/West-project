import { westAccountSnapshot } from '../westAccount';
import { safeSet } from '../safeStorage';

function signature(values: unknown[]) {
  const text = JSON.stringify(values);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
}

const DISMISSED = 'west_google_dismissed_v1';

/** Lo que la persona borró en West no vuelve a importarse aunque siga en Google. */
export function dismissedGoogleItems(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISSED) || '[]')); } catch { return new Set(); }
}
export function dismissGoogleItems(ids: (string | undefined)[]) {
  const added = new Set(ids.filter((id): id is string => !!id));
  if (!added.size) return;
  // Lo recién borrado va al final para que el recorte nunca lo descarte; safeSet libera espacio si hace falta.
  const kept = [...dismissedGoogleItems()].filter(id => !added.has(id));
  safeSet(DISMISSED, JSON.stringify([...kept, ...added].slice(-2500)));
}

export function googleSyncLedger(service: 'calendar' | 'tasks') {
  const email = westAccountSnapshot().email?.toLowerCase();
  const key = email ? `west_google_sync_${service}_${signature([email])}` : '';
  let entries = new Map<string, [string, string]>();
  try { if (key) entries = new Map(JSON.parse(localStorage.getItem(key) || '[]')); } catch { /* Begin with the remote version. */ }
  return {
    known: (id: string) => entries.has(id),
    /** Nadie cambió nada desde la última vez: las diferencias son solo del formato de Google. */
    settled(id: string, local: unknown[], remote: unknown[]) {
      const previous = entries.get(id);
      return previous?.[0] === signature(local) && previous[1] === signature(remote);
    },
    push(id: string, local: unknown[], remote: unknown[]) {
      const previous = entries.get(id);
      return previous?.[1] === signature(remote) && previous[0] !== signature(local);
    },
    remember(id: string, local: unknown[], remote: unknown[]) {
      entries.delete(id);
      entries.set(id, [signature(local), signature(remote)]);
    },
    save() {
      try { if (key) localStorage.setItem(key, JSON.stringify([...entries].slice(-2500))); } catch { /* Remote data remains available. */ }
    },
  };
}
