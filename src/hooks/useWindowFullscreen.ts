import { useEffect, useSyncExternalStore } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { createFullscreenController } from '../lib/fullscreen';
import { createPointerRecovery } from '../lib/workspacePointer';

const native = isTauri();
const recoverPointer = createPointerRecovery(() => invoke('restore_workspace_pointer'));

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

export const windowFullscreen = createFullscreenController({
  read: async () => native ? invoke<boolean>('get_workspace_fullscreen') : !!document.fullscreenElement,
  write: async active => {
    if (native) await invoke('set_workspace_fullscreen', { active });
    else if (active) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  },
  focusContent: () => resumeFullscreenInput(true),
});

export function useFullscreenLifecycle(onError: (message: string) => void) {
  const error = useWindowFullscreen().error;
  useEffect(() => { if (error) onError(error); }, [error, onError]);
  useEffect(() => {
    let disposed = false;
    const unlisten: (() => void)[] = [];
    const attach = (promise: Promise<() => void>) => {
      void promise.then(stop => disposed ? stop() : unlisten.push(stop)).catch(() => {});
    };
    const resume = () => { if (native) void resumeFullscreenInput(); };
    const visible = () => { if (document.visibilityState === 'visible' && native) void resumeFullscreenInput(true); };
    const refresh = () => { void windowFullscreen.refresh(); };
    const shortcut = (event: KeyboardEvent) => {
      if (event.key !== 'F11' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      if (!event.repeat) void windowFullscreen.toggle();
    };
    refresh();
    if (native) {
      attach(getCurrentWindow().onFocusChanged(({ payload }) => { if (payload) void resumeFullscreenInput(true); }));
      window.addEventListener('keydown', shortcut);
    }
    document.addEventListener('fullscreenchange', refresh);
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', visible);
    return () => {
      disposed = true;
      unlisten.forEach(stop => stop());
      window.removeEventListener('keydown', shortcut);
      document.removeEventListener('fullscreenchange', refresh);
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
}

export function useWindowFullscreen() {
  return useSyncExternalStore(windowFullscreen.subscribe, windowFullscreen.getSnapshot);
}
