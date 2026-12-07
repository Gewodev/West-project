import { invoke, isTauri } from '@tauri-apps/api/core';
import { useEffect, useSyncExternalStore } from 'react';
import { musicConnection } from './musicNetwork';

export interface SpotifyAccountStatus {
  connected: boolean;
  clientId: string;
  redirectUri: string;
  displayName: string;
  email: string;
  avatar: string;
  product: string;
  canRefresh: boolean;
}

export interface SpotifyPlaylistItem {
  id: string;
  title: string;
  owner: string;
  cover: string;
  count: number;
  url: string;
}

export interface SpotifyTrackItem {
  id: string;
  rawId?: string;
  title: string;
  channel: string;
  duration: number;
  thumbnail: string;
  webpage_url: string;
  album?: string;
  isrc?: string;
  popularity?: number;
}

export interface SpotifyArtistItem {
  id: string;
  name: string;
  cover: string;
  genres: string;
  url: string;
}

const emptyStatus: SpotifyAccountStatus = {
  connected: false,
  clientId: '',
  redirectUri: 'http://127.0.0.1:47184/spotify-auth',
  displayName: '',
  email: '',
  avatar: '',
  product: '',
  canRefresh: false,
};

let status: SpotifyAccountStatus = emptyStatus;
let loadedOnce = false;
let inflight: Promise<SpotifyAccountStatus> | null = null;
const listeners = new Set<() => void>();

function setStatus(next: SpotifyAccountStatus) {
  status = { ...emptyStatus, ...next };
  loadedOnce = true;
  listeners.forEach(cb => cb());
}

export function spotifyAccountSnapshot(): SpotifyAccountStatus {
  return status;
}

export async function refreshSpotifyAccount(force = false): Promise<SpotifyAccountStatus> {
  if (!isTauri()) {
    setStatus(emptyStatus);
    return emptyStatus;
  }
  if (!force && inflight) return inflight;
  inflight = invoke<SpotifyAccountStatus>('spotify_account_status')
    .then(next => {
      setStatus(next || emptyStatus);
      return status;
    })
    .catch(() => status)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export async function saveSpotifyClientId(clientId: string): Promise<SpotifyAccountStatus> {
  if (!isTauri()) throw new Error('Disponible en West de escritorio.');
  const next = await invoke<SpotifyAccountStatus>('spotify_save_client_id', { clientId });
  setStatus(next);
  return next;
}

export async function connectSpotifyAccount(clientId?: string): Promise<SpotifyAccountStatus> {
  if (!isTauri()) throw new Error('Conecta Spotify desde West de escritorio.');
  const net = musicConnection.getTransportOptions();
  const next = await invoke<SpotifyAccountStatus>('spotify_account_connect', {
    clientId: clientId?.trim() || undefined,
    proxyMode: net.mode,
    proxyUrl: net.mode === 'custom' && net.proxyUrl ? net.proxyUrl : undefined,
  });
  setStatus(next);
  return next;
}

export async function cancelSpotifyConnect(): Promise<void> {
  if (!isTauri()) return;
  await invoke('spotify_account_cancel').catch(() => {});
}

export async function disconnectSpotifyAccount(): Promise<SpotifyAccountStatus> {
  if (!isTauri()) return emptyStatus;
  const next = await invoke<SpotifyAccountStatus>('spotify_account_disconnect');
  setStatus(next);
  return next;
}

export async function browseSpotify(args: {
  view: 'playlists' | 'playlist' | 'saved' | 'top_artists' | 'search';
  id?: string;
  query?: string;
}): Promise<{ items: Array<Record<string, unknown>> }> {
  if (!isTauri()) throw new Error('Disponible en West de escritorio.');
  const net = musicConnection.getTransportOptions();
  return invoke<{ items: Array<Record<string, unknown>> }>('spotify_browse', {
    args: {
      ...args,
      proxyMode: net.mode,
      proxyUrl: net.mode === 'custom' && net.proxyUrl ? net.proxyUrl : undefined,
    },
  });
}

export function isSpotifyAuthCancelled(error: unknown): boolean {
  const msg = String(error instanceof Error ? error.message : error).toLowerCase();
  return msg.includes('cancelad') || msg.includes('cancel');
}

export function useSpotifyAccount(): SpotifyAccountStatus {
  const snapshot = useSyncExternalStore(
    cb => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => status
  );
  useEffect(() => {
    if (!loadedOnce && isTauri()) {
      void refreshSpotifyAccount();
    }
  }, []);
  return snapshot;
}
