import { westAccountSnapshot } from '../westAccount';

function signature(values: unknown[]) {
  const text = JSON.stringify(values);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
}

export function googleSyncLedger(service: 'calendar' | 'tasks') {
  const email = westAccountSnapshot().email?.toLowerCase();
  const key = email ? `west_google_sync_${service}_${signature([email])}` : '';
  let entries = new Map<string, [string, string]>();
  try { if (key) entries = new Map(JSON.parse(localStorage.getItem(key) || '[]')); } catch { /* Begin with the remote version. */ }
  return {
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
