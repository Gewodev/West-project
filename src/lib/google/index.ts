import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  cancelWestAccountConnect,
  connectWestAccount,
  disconnectWestAccount,
  isWestAuthCancelled,
  refreshWestAccount,
  restoreWestAccount,
  subscribeToWestAccount,
  westAccountSnapshot,
  westWorkspaceAccessExpired,
} from '../westAccount';

export function isSignedIn() {
  return westAccountSnapshot().workspaceReady === true;
}

export function onAuthChange(listener: (connected: boolean) => void) {
  return subscribeToWestAccount(() => listener(isSignedIn()));
}

export async function restoreSession() {
  await restoreWestAccount();
  return isSignedIn();
}

export async function signIn() {
  await connectWestAccount('workspace');
  return isSignedIn();
}

export const signOut = disconnectWestAccount;
export const cancelSignIn = cancelWestAccountConnect;
export const isSignInCancelled = isWestAuthCancelled;

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!isTauri()) throw new Error('Abre West para Windows para usar tu cuenta de Google.');
  const headers = new Headers(init.headers);
  const account = westAccountSnapshot();
  try {
    const res = await invoke<T>('west_google_request', { args: {
      path, method: (init.method || 'GET').toUpperCase(), body: typeof init.body === 'string' ? init.body : null,
      contentType: headers.get('content-type'),
    } });
    if (!westAccountSnapshot().workspaceReady) {
      void refreshWestAccount();
    }
    return res;
  } catch (error) {
    if (/Renueva el acceso|Google API error: 401/.test(String(error))) westWorkspaceAccessExpired(account);
    throw error;
  }
}
