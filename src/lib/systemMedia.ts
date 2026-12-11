import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';

export interface ExternalMediaSession {
  sourceAppId: string;
  appName: string;
  isSpotify: boolean;
  isCurrent: boolean;
  title: string;
  artist: string;
  album: string;
  playbackStatus: 'playing' | 'paused' | 'stopped' | 'idle' | string;
  positionMs: number;
  durationMs: number;
  canPlay: boolean;
  canPause: boolean;
  canNext: boolean;
  canPrevious: boolean;
  thumbnailDataUrl?: string | null;
}

export interface SystemMediaSnapshot {
  available: boolean;
  activeSession: ExternalMediaSession | null;
  spotifySession: ExternalMediaSession | null;
  sessions: ExternalMediaSession[];
}

export type SystemMediaCommand = 'play' | 'pause' | 'toggle' | 'next' | 'previous';

const EMPTY_SNAPSHOT: SystemMediaSnapshot = {
  available: false,
  activeSession: null,
  spotifySession: null,
  sessions: [],
};

function hasTauriBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    isTauri?: boolean;
    __TAURI_INTERNALS__?: { invoke?: unknown };
    __TAURI__?: { core?: { invoke?: unknown } };
  };
  return Boolean(
    win.__TAURI_INTERNALS__?.invoke || win.__TAURI__?.core?.invoke || win.isTauri
  );
}

export async function fetchSystemMediaSnapshot(): Promise<SystemMediaSnapshot> {
  if (!hasTauriBridge()) {
    return EMPTY_SNAPSHOT;
  }
  try {
    const res = await invoke<SystemMediaSnapshot>('system_media_snapshot');
    if (!res || typeof res !== 'object') return EMPTY_SNAPSHOT;
    return {
      available: Boolean(res.available),
      activeSession: res.activeSession ?? null,
      spotifySession: res.spotifySession ?? null,
      sessions: Array.isArray(res.sessions) ? res.sessions : [],
    };
  } catch {
    return EMPTY_SNAPSHOT;
  }
}

export async function sendSystemMediaCommand(
  command: SystemMediaCommand,
  sourceAppId?: string | null
): Promise<boolean> {
  if (!hasTauriBridge()) {
    return false;
  }
  try {
    return Boolean(
      await invoke<boolean>('system_media_command', {
        sourceAppId: sourceAppId ?? null,
        command,
      })
    );
  } catch {
    return false;
  }
}

export function useExternalSystemMedia(enabled = true) {
  const [snapshot, setSnapshot] = useState<SystemMediaSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState<boolean>(false);

  const refresh = useCallback(async () => {
    if (!hasTauriBridge()) {
      setSnapshot(EMPTY_SNAPSHOT);
      return EMPTY_SNAPSHOT;
    }
    setLoading(true);
    try {
      const next = await fetchSystemMediaSnapshot();
      setSnapshot(next);
      return next;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled || !hasTauriBridge()) {
      return;
    }
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const next = await fetchSystemMediaSnapshot();
      if (!cancelled) {
        setSnapshot(next);
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 1500);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void poll();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled]);

  return {
    snapshot,
    loading,
    refresh,
    sendCommand: sendSystemMediaCommand,
  };
}
