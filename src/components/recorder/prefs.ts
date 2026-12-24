import { useCallback, useState } from 'react';
import type { CaptureMode } from '../../lib/audioRecorderEngine';
import type { TranscriptMode } from './Transcript';

export interface RecorderPrefs {
  mode: CaptureMode;
  deviceId: string;
  live: boolean;
  auto: boolean;
  view: TranscriptMode;
}

const KEY = 'west_grabadora_prefs_v2';

function load(): RecorderPrefs {
  const defaults: RecorderPrefs = { mode: 'aula', deviceId: 'default', live: true, auto: true, view: 'timestamps' };
  try {
    if (localStorage.getItem('west_recorder_view_mode_v1') === 'flow') defaults.view = 'flow';
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<RecorderPrefs>;
    return {
      mode: saved.mode === 'nota' || saved.mode === 'online' ? saved.mode : defaults.mode,
      deviceId: typeof saved.deviceId === 'string' ? saved.deviceId : defaults.deviceId,
      live: saved.live !== false,
      auto: saved.auto !== false,
      view: saved.view === 'flow' || saved.view === 'timestamps' ? saved.view : defaults.view,
    };
  } catch {
    return defaults;
  }
}

export function useRecorderPrefs() {
  const [prefs, setState] = useState(load);
  const setPrefs = useCallback((patch: Partial<RecorderPrefs>) => setState(before => {
    const next = { ...before, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* kept until West closes */ }
    return next;
  }), []);
  return [prefs, setPrefs] as const;
}
