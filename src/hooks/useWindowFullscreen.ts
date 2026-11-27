import { useEffect, useSyncExternalStore } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { createPointerRecovery } from '../lib/workspacePointer';

const native = isTauri();
const recoverPointer = createPointerRecovery(() => invoke('restore_workspace_pointer'));

interface DisabledFullscreenState {
  active: boolean;
  busy: boolean;
  error: string | null;
}

const STATIC_STATE: DisabledFullscreenState = Object.freeze({
  active: false,
  busy: false,
  error: null,
});

const listeners = new Set<() => void>();

/** Fullscreen is intentionally disabled across the entire app. */
export const windowFullscreen = {
  getSnapshot: () => STATIC_STATE,
  subscribe: (fn: () => void) => {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
  refresh: async () => false,
  enter: async () => false,
  exit: async () => false,
  toggle: async () => false,
  set: async (_active: boolean) => false,
};

const recoverFocusedContent = createPointerRecovery(async () => {
  if (!native) return;
  if (document.visibilityState === 'visible' && await getCurrentWindow().isFocused()) {
    await getCurrentWebview().setFocus();
    await recoverPointer(true);
  }
});

/** A hidden auxiliary window can leave native input stale; safely recover focus/pointer. */
export function resumeFullscreenInput(force = false) {
  return native && document.visibilityState === 'visible' ? recoverFocusedContent(force) : Promise.resolve();
}

export function useFullscreenLifecycle(_onError: (message: string) => void) {
  useEffect(() => {
    let disposed = false;
    const unlisten: (() => void)[] = [];
    const attach = (promise: Promise<() => void>) => {
      void promise.then(stop => disposed ? stop() : unlisten.push(stop)).catch(() => {});
    };
    const resume = () => { if (native) void resumeFullscreenInput(); };
    const visible = () => { if (document.visibilityState === 'visible' && native) void resumeFullscreenInput(true); };
    // Ensure window is never stuck in fullscreen
    if (native) {
      void getCurrentWindow().isFullscreen().then(isFs => {
        if (isFs) void getCurrentWindow().setFullscreen(false);
      }).catch(() => {});
      attach(getCurrentWindow().onFocusChanged(({ payload }) => { if (payload) void resumeFullscreenInput(true); }));
    }
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', visible);
    return () => {
      disposed = true;
      unlisten.forEach(stop => stop());
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
}

export function useWindowFullscreen() {
  return useSyncExternalStore(windowFullscreen.subscribe, windowFullscreen.getSnapshot);
}
