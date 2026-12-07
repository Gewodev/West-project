import { invoke, isTauri } from '@tauri-apps/api/core';
import { useEffect, useSyncExternalStore } from 'react';

type Status = {
  connected: boolean;
  youtubeReady: boolean;
  youtubeLinked?: boolean;
  youtubeCanRefresh?: boolean;
  name: string;
  email?: string;
  photo?: string;
  workspaceReady?: boolean;
  workspaceLinked?: boolean;
  workspaceCanRefresh?: boolean;
  refreshEndpointMissing?: boolean;
  hydrating?: boolean;
};
const HINT_KEY = 'west_account_hint_v1';

const empty: Status = {
  connected: false,
  youtubeReady: false,
  youtubeLinked: false,
  youtubeCanRefresh: false,
  workspaceReady: false,
  workspaceLinked: false,
  workspaceCanRefresh: false,
  refreshEndpointMissing: false,
  hydrating: false,
  name: '',
};

function readAccountHint(): Status {
  if (typeof window === 'undefined' || !isTauri()) return empty;
  try {
    const raw = localStorage.getItem(HINT_KEY);
    if (!raw) return { ...empty, hydrating: true };
    const p = JSON.parse(raw) as Partial<Status>;
    if (!p || p.connected !== true) return { ...empty, hydrating: true };
    return {
      connected: true,
      youtubeReady: false,
      youtubeLinked: Boolean(p.youtubeLinked),
      youtubeCanRefresh: Boolean(p.youtubeCanRefresh),
      workspaceReady: false,
      workspaceLinked: Boolean(p.workspaceLinked),
      workspaceCanRefresh: Boolean(p.workspaceCanRefresh),
      refreshEndpointMissing: false,
      hydrating: true,
      name: typeof p.name === 'string' ? p.name : '',
      email: typeof p.email === 'string' ? p.email : undefined,
      photo: typeof p.photo === 'string' ? p.photo : undefined,
    };
  } catch {
    return { ...empty, hydrating: true };
  }
}

function writeAccountHint(next: Status) {
  if (typeof window === 'undefined') return;
  try {
    if (!next.connected) {
      localStorage.removeItem(HINT_KEY);
      return;
    }
    localStorage.setItem(HINT_KEY, JSON.stringify({
      connected: true,
      youtubeLinked: Boolean(next.youtubeLinked || next.youtubeReady),
      youtubeCanRefresh: Boolean(next.youtubeCanRefresh),
      workspaceLinked: Boolean(next.workspaceLinked || next.workspaceReady),
      workspaceCanRefresh: Boolean(next.workspaceCanRefresh),
      name: next.name || '',
      email: next.email || '',
      photo: next.photo || '',
    }));
  } catch {
    /* ignore storage quota */
  }
}

let status = readAccountHint();
let statusSeq = 0;
let lastFocusRefresh = 0;
let wakeTimers: number[] = [];
let initial: Promise<void> | undefined;
let refreshing: Promise<void> | undefined;
const listeners = new Set<() => void>();
const clearWakeTimers = () => {
  for (const timer of wakeTimers) window.clearTimeout(timer);
  wakeTimers = [];
};
const publish = (next: Status) => {
  statusSeq += 1;
  const settled: Status = { ...next, hydrating: false };
  status = settled;
  writeAccountHint(settled);
  if (!settled.connected) {
    resetOwnerAccess();
  } else {
    const nextKey = (settled.email || settled.name || 'connected').trim().toLowerCase();
    if (ownerState.key && ownerState.key !== nextKey) {
      resetOwnerAccess();
    }
  }
  const ytReadyOrUnused = !settled.youtubeLinked || settled.youtubeReady;
  const wsReadyOrUnused = !settled.workspaceLinked || settled.workspaceReady;
  if (!settled.connected || (ytReadyOrUnused && wsReadyOrUnused)) {
    clearWakeTimers();
  }
  listeners.forEach(listener => listener());
};
export const subscribeToWestAccount = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const westAccountSnapshot = () => status;

export function restoreWestAccount() {
  if (isTauri() && !initial) {
    const seq = statusSeq;
    initial = invoke<Status>('west_account_status')
      .then(result => {
        if (seq === statusSeq && result && typeof result.connected === 'boolean') publish(result);
      })
      .catch(() => { initial = undefined; })
      .finally(() => {
        if (status.hydrating) {
          status = { ...status, hydrating: false };
          listeners.forEach(listener => listener());
        }
      });
  }
  return initial ?? Promise.resolve();
}

export function refreshWestAccount() {
  if (!isTauri()) return Promise.resolve();
  if (refreshing) return refreshing;
  const seq = statusSeq;
  refreshing = invoke<Status>('west_account_status')
    .then(result => {
      if (seq === statusSeq && result && typeof result.connected === 'boolean') publish(result);
    })
    .catch(() => {})
    .finally(() => {
      refreshing = undefined;
      if (status.hydrating) {
        status = { ...status, hydrating: false };
        listeners.forEach(listener => listener());
      }
    });
  return refreshing;
}

function needsGrantWakeRefresh(snap: Status): boolean {
  return Boolean(
    snap.connected &&
    ((snap.youtubeLinked && !snap.youtubeReady) || (snap.workspaceLinked && !snap.workspaceReady))
  );
}

function scheduleWakeRefresh() {
  if (!isTauri()) return;
  clearWakeTimers();
  if (navigator.onLine) {
    void refreshWestAccount();
  }
  // Windows Wi-Fi frequently reconnects 2-8s after lid open or sleep wake; retry cleanly.
  for (const delay of [3500, 10000]) {
    const timer = window.setTimeout(() => {
      if (!navigator.onLine || document.hidden) return;
      if (needsGrantWakeRefresh(status) || !status.connected) {
        void refreshWestAccount();
      }
    }, delay);
    wakeTimers.push(timer);
  }
}

if (typeof window !== 'undefined') {
  let wasHidden = document.hidden;
  const onResume = () => {
    if (document.hidden) {
      wasHidden = true;
      return;
    }
    const cameBackFromHidden = wasHidden;
    wasHidden = false;
    if (!navigator.onLine) return;
    const nowMs = Date.now();
    if (!cameBackFromHidden && nowMs - lastFocusRefresh < 4_000) return;
    lastFocusRefresh = nowMs;
    if (cameBackFromHidden || needsGrantWakeRefresh(status)) {
      scheduleWakeRefresh();
    } else {
      void refreshWestAccount();
    }
  };
  const onOnline = () => {
    lastFocusRefresh = Date.now();
    scheduleWakeRefresh();
  };
  const onOffline = () => {
    clearWakeTimers();
  };
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  window.addEventListener('focus', onResume);
  document.addEventListener('visibilitychange', onResume);
  if (isTauri()) {
    // Proactive background keepalive even while tab/window is minimized so tokens renew 12-20m before expiry.
    window.setInterval(() => {
      if (navigator.onLine && status.connected) {
        void refreshWestAccount();
      }
    }, 8 * 60 * 1000);
  }
}

export function useWestAccount() {
  useEffect(() => { void restoreWestAccount(); }, []);
  return useSyncExternalStore(subscribeToWestAccount, westAccountSnapshot);
}

let authAttemptSeq = 0;
let authCancelledSeq = 0;

export const WEST_AUTH_CANCELLED = 'WEST_AUTH_CANCELLED';

export function isWestAuthCancelled(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object' && 'name' in error && (error as { name?: unknown }).name === WEST_AUTH_CANCELLED) {
    return true;
  }
  const msg = String(error instanceof Error ? error.message : error);
  return /Conexi[oó]n con Google cancelada|WEST_AUTH_CANCELLED/i.test(msg);
}

function makeCancelledError(): Error {
  const err = new Error('Conexión con Google cancelada.');
  err.name = WEST_AUTH_CANCELLED;
  return err;
}

export async function cancelWestAccountConnect(): Promise<boolean> {
  authCancelledSeq = authAttemptSeq;
  if (!isTauri()) return false;
  try {
    return await invoke<boolean>('west_account_cancel');
  } catch {
    return false;
  }
}

export async function connectWestAccount(grant: 'youtube' | 'workspace' | 'account') {
  if (!isTauri()) throw new Error('Vincula tu cuenta desde West para Windows.');
  const seq = ++authAttemptSeq;
  if (
    grant === 'youtube' &&
    status.youtubeCanRefresh &&
    !status.youtubeReady &&
    !status.refreshEndpointMissing
  ) {
    await refreshWestAccount();
    if (seq <= authCancelledSeq) throw makeCancelledError();
    if (status.youtubeReady) return;
  }
  if (
    grant === 'workspace' &&
    status.workspaceCanRefresh &&
    !status.workspaceReady &&
    !status.refreshEndpointMissing
  ) {
    await refreshWestAccount();
    if (seq <= authCancelledSeq) throw makeCancelledError();
    if (status.workspaceReady) return;
  }
  try {
    const result = await invoke<Status>('west_account_connect', { grant });
    if (seq <= authCancelledSeq) throw makeCancelledError();
    if (result && typeof result.connected === 'boolean') publish(result);
  } catch (error) {
    if (seq <= authCancelledSeq || isWestAuthCancelled(error)) {
      throw makeCancelledError();
    }
    throw error;
  }
}

export async function disconnectWestAccount() {
  await invoke('west_account_disconnect');
  clearOwnerCache();
  resetOwnerAccess();
  publish(empty);
}

const OWNER_CACHE_KEY = 'west_owner_verified_v1';
const OWNER_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function readOwnerCache(expectedKey: string): boolean {
  try {
    if (!expectedKey || typeof localStorage === 'undefined') return false;
    const raw = localStorage.getItem(OWNER_CACHE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { key?: string; allowed?: boolean; verifiedAt?: number };
    return Boolean(
      parsed &&
      parsed.key === expectedKey &&
      parsed.allowed === true &&
      typeof parsed.verifiedAt === 'number' &&
      Date.now() - parsed.verifiedAt <= OWNER_CACHE_TTL_MS
    );
  } catch {
    return false;
  }
}

function writeOwnerCache(key: string, allowed: boolean) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (allowed && key) {
      localStorage.setItem(OWNER_CACHE_KEY, JSON.stringify({ key, allowed: true, verifiedAt: Date.now() }));
    } else {
      localStorage.removeItem(OWNER_CACHE_KEY);
    }
  } catch { /* ignore */ }
}

function clearOwnerCache() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(OWNER_CACHE_KEY);
  } catch { /* ignore */ }
}

type OwnerAccessState = { key: string; allowed: boolean; checked: boolean };
let ownerState: OwnerAccessState = { key: '', allowed: false, checked: false };
const ownerListeners = new Set<() => void>();
let ownerInFlight: Promise<boolean> | null = null;
let ownerInFlightKey = '';

function notifyOwnerListeners() {
  ownerListeners.forEach(listener => listener());
}

function resetOwnerAccess() {
  if (!ownerState.allowed && !ownerState.checked && ownerState.key === '') return;
  ownerState = { key: '', allowed: false, checked: false };
  ownerInFlight = null;
  ownerInFlightKey = '';
  notifyOwnerListeners();
}

export async function checkWestOwnerAccess(force = false): Promise<boolean> {
  if (!status.connected) {
    resetOwnerAccess();
    return false;
  }
  const key = (status.email || status.name || 'connected').trim().toLowerCase();
  const cachedAllowed = readOwnerCache(key);
  if (!isTauri()) {
    if (cachedAllowed && (!ownerState.allowed || ownerState.key !== key)) {
      ownerState = { key, allowed: true, checked: false };
      notifyOwnerListeners();
    }
    return cachedAllowed;
  }
  if (!force && ownerState.checked && ownerState.key === key) {
    return ownerState.allowed;
  }
  if (cachedAllowed && (!ownerState.allowed || ownerState.key !== key)) {
    ownerState = { key, allowed: true, checked: false };
    notifyOwnerListeners();
  }
  if (!force && ownerInFlight && ownerInFlightKey === key) {
    return ownerInFlight;
  }
  ownerInFlightKey = key;
  const req = westAccountData<boolean>('west_is_owner')
    .then(value => {
      const stillSame = status.connected && ((status.email || status.name || 'connected').trim().toLowerCase() === key);
      if (!stillSame) return false;
      const allowed = value === true;
      ownerState = { key, allowed, checked: true };
      writeOwnerCache(key, allowed);
      notifyOwnerListeners();
      return allowed;
    })
    .catch(() => {
      const stillSame = status.connected && ((status.email || status.name || 'connected').trim().toLowerCase() === key);
      if (stillSame) {
        const fallbackAllowed = readOwnerCache(key);
        ownerState = { key, allowed: fallbackAllowed, checked: false };
        notifyOwnerListeners();
        return fallbackAllowed;
      }
      return false;
    })
    .finally(() => {
      if (ownerInFlight === req) {
        ownerInFlight = null;
        ownerInFlightKey = '';
      }
    });
  ownerInFlight = req;
  return req;
}

const subscribeToOwnerAccess = (listener: () => void) => {
  ownerListeners.add(listener);
  return () => { ownerListeners.delete(listener); };
};
const ownerAccessSnapshot = () => {
  if (!status.connected) return false;
  if (ownerState.allowed) return true;
  const key = (status.email || status.name || 'connected').trim().toLowerCase();
  return readOwnerCache(key);
};

export function useWestOwnerAccess(): boolean {
  const account = useWestAccount();
  useEffect(() => {
    if (!account.connected) {
      resetOwnerAccess();
      return;
    }
    void checkWestOwnerAccess();
    const retryOnline = () => {
      if (!ownerState.checked) void checkWestOwnerAccess(true);
    };
    window.addEventListener('online', retryOnline);
    return () => window.removeEventListener('online', retryOnline);
  }, [account.connected, account.email, account.name]);
  return useSyncExternalStore(subscribeToOwnerAccess, ownerAccessSnapshot, () => false);
}

export function musicPreference(musicOnly?: boolean) {
  return invoke<boolean>('west_account_music_preference', { musicOnly: musicOnly ?? null });
}

export function westAccountData<T>(name: string, data: Record<string, unknown> = {}) {
  if (!isTauri()) return Promise.reject(new Error('Disponible en West para Windows.'));
  return invoke<T>('west_account_data', { name, data });
}

export function westWorkspaceAccessExpired(account: Status) {
  if (status === account && status.workspaceReady) publish({ ...status, workspaceReady: false });
}

export type YouTubePageView = 'discover' | 'library' | 'artists' | 'lists' | 'list' | 'favorites';
export type YouTubeItem = { id: string; title: string; channel: string; channelId: string; thumbnail: string; embeddable: boolean; duration?: number; itemCount?: number };
export async function browseYouTube(args: { view: YouTubePageView; query?: string; playlist?: string; page?: string; musicOnly: boolean; fetchAll?: boolean }) {
  const account = status;
  try {
    const res = await invoke<{ items: YouTubeItem[]; next?: string }>('west_youtube_browse', { args });
    if (!status.youtubeReady) {
      publish({ ...status, connected: true, youtubeLinked: true, youtubeReady: true });
    }
    return res;
  } catch (error) {
    if (status === account && /ha caducado|renovar el permiso/.test(String(error))) {
      publish({ ...status, youtubeReady: false });
      void refreshWestAccount();
    }
    throw error;
  }
}
