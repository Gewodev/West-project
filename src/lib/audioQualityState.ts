import { useSyncExternalStore } from 'react';

export type StreamAudioQuality = 'max' | 'balanced' | 'saver';
export type CanvasVideoQuality = 'max' | 'hd' | 'balanced';
export type AudioSoundPreset = 'flat' | 'studio' | 'bass' | 'vocal' | 'night';

export interface LiveAudioQuality {
  trackId: string;
  codec: string;
  bitrateKbps: number;
  sampleRateHz: number;
  itag: number;
  qualityLabel: string;
  videoLabel?: string;
}

const PREFS_KEY = 'west_audio_prefs_v1';
let currentQuality: LiveAudioQuality | null = null;
const listeners = new Set<() => void>();

export function setLiveAudioQuality(info: LiveAudioQuality | null) {
  currentQuality = info;
  listeners.forEach(cb => cb());
}

export function clearLiveAudioQuality(trackId?: string) {
  if (!currentQuality) return;
  if (trackId && currentQuality.trackId !== trackId) return;
  currentQuality = null;
  listeners.forEach(cb => cb());
}

export function setLiveVideoQualityLabel(trackId: string, videoLabel?: string) {
  if (!videoLabel) return;
  if (currentQuality && currentQuality.trackId === trackId) {
    if (currentQuality.videoLabel === videoLabel) return;
    currentQuality = { ...currentQuality, videoLabel };
    listeners.forEach(cb => cb());
    return;
  }
  currentQuality = {
    trackId,
    codec: '',
    bitrateKbps: 0,
    sampleRateHz: 0,
    itag: 0,
    qualityLabel: '',
    videoLabel,
  };
  listeners.forEach(cb => cb());
}

export function useLiveAudioQuality(): LiveAudioQuality | null {
  return useSyncExternalStore(
    cb => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => currentQuality
  );
}

interface AudioPrefsSnapshot {
  streamAudioQuality: StreamAudioQuality;
  canvasQuality: CanvasVideoQuality;
  audioPreset: AudioSoundPreset;
  audioNormalize: boolean;
}

export function syncAudioPreferencesCache(prefs: Partial<AudioPrefsSnapshot>) {
  try {
    const prev = readAudioPrefs();
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prev, ...prefs }));
  } catch {
    /* ignore */
  }
}

export function readAudioPrefs(): AudioPrefsSnapshot {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        streamAudioQuality: raw.streamAudioQuality === 'balanced' || raw.streamAudioQuality === 'saver' ? raw.streamAudioQuality : 'max',
        canvasQuality: raw.canvasQuality === 'hd' || raw.canvasQuality === 'balanced' ? raw.canvasQuality : 'max',
        audioPreset: ['studio', 'bass', 'vocal', 'night'].includes(raw.audioPreset) ? raw.audioPreset : 'flat',
        audioNormalize: raw.audioNormalize === true,
      };
    }
    const stored = JSON.parse(localStorage.getItem('owa_studio_data') || 'null')?.settings;
    if (stored && typeof stored === 'object') {
      return {
        streamAudioQuality: stored.streamAudioQuality === 'balanced' || stored.streamAudioQuality === 'saver' ? stored.streamAudioQuality : 'max',
        canvasQuality: stored.canvasQuality === 'hd' || stored.canvasQuality === 'balanced' ? stored.canvasQuality : 'max',
        audioPreset: ['studio', 'bass', 'vocal', 'night'].includes(stored.audioPreset) ? stored.audioPreset : 'flat',
        audioNormalize: stored.audioNormalize === true,
      };
    }
  } catch {
    /* ignore */
  }
  return {
    streamAudioQuality: 'max',
    canvasQuality: 'max',
    audioPreset: 'flat',
    audioNormalize: false,
  };
}

export function getStreamAudioQuality(): StreamAudioQuality {
  return readAudioPrefs().streamAudioQuality;
}

export function getCanvasQuality(): CanvasVideoQuality {
  return readAudioPrefs().canvasQuality;
}
