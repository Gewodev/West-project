import { invoke, isTauri } from '@tauri-apps/api/core';
import { useEffect, useSyncExternalStore } from 'react';

type Status = { connected: boolean; youtubeReady: boolean; name: string; email?: string; photo?: string; workspaceReady?: boolean };
const empty: Status = { connected: false, youtubeReady: false, workspaceReady: false, name: '' };
let status = empty;
let initial: Promise<void> | undefined;
const listeners = new Set<() => void>();
const publish = (next: Status) => {
  status = next;
  listeners.forEach(listener => listener());
};
export const subscribeToWestAccount = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const westAccountSnapshot = () => status;

export function restoreWestAccount() {
  if (isTauri() && !initial) {
    const previous = status;
    initial = invoke<Status>('west_account_status').then(result => { if (status === previous) publish(result); }).catch(() => { initial = undefined; });
  }
  return initial ?? Promise.resolve();
}

export function useWestAccount() {
  useEffect(() => { void restoreWestAccount(); }, []);
  return useSyncExternalStore(subscribeToWestAccount, westAccountSnapshot);
}

export async function connectWestAccount(grant: 'youtube' | 'workspace' | 'account') {
  if (!isTauri()) throw new Error('Vincula tu cuenta desde West para Windows.');
  const result = await invoke<Status>('west_account_connect', { grant });
  publish(result);
}

export async function disconnectWestAccount() {
  await invoke('west_account_disconnect');
  publish(empty);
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
export type YouTubeItem = { id: string; title: string; channel: string; channelId: string; thumbnail: string; embeddable: boolean };
export async function browseYouTube(args: { view: YouTubePageView; query?: string; playlist?: string; page?: string; musicOnly: boolean }) {
  const account = status;
  try {
    return await invoke<{ items: YouTubeItem[]; next?: string }>('west_youtube_browse', { args });
  } catch (error) {
    if (status === account && /ha caducado|renovar el permiso/.test(String(error))) {
      publish({ ...status, youtubeReady: false });
    }
    throw error;
  }
}
