import { useSyncExternalStore } from 'react';

export const CHARVIS_COMING_SOON = true;

const key = 'apheka_ai_suspended';
const listeners = new Set<() => void>();
const readEnabled = () => {
  if (CHARVIS_COMING_SOON) return false;
  try { return localStorage.getItem(key) !== '1'; } catch { return false; }
};
let enabled = readEnabled();

function update(next: boolean) {
  const effective = CHARVIS_COMING_SOON ? false : next;
  if (effective === enabled) return;
  enabled = effective;
  if (!effective && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('apheka:charvis-suspend'));
  }
  listeners.forEach(listener => listener());
}

export function setCharvisEnabled(next: boolean) {
  const effective = CHARVIS_COMING_SOON ? false : next;
  try { localStorage.setItem(key, effective ? '0' : '1'); } catch { /* ignore */ }
  update(effective);
}

function onStorage(event: StorageEvent) {
  if (event.key === key || event.key === null) update(readEnabled());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener('storage', onStorage);
  };
}

export function useCharvisEnabled() {
  return useSyncExternalStore(subscribe, () => (CHARVIS_COMING_SOON ? false : enabled), () => false);
}

