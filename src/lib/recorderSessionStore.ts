import toast from 'react-hot-toast';
import {
  createStudioCaptureChain,
  type AudioBookmark,
  type StudioCaptureChain,
  type StudioCaptureFrame,
  recorderBlobToDataUrl,
  requestRecorderMicrophone,
} from './audioRecorderEngine';
import { saveVoiceClip, type VoiceClipMeta } from './voiceClipStore';

export interface RecorderSessionSnapshot {
  starting: boolean;
  recording: boolean;
  paused: boolean;
  saving: boolean;
  savePending: boolean;
  elapsedSec: number;
  liveDb: number | null;
  liveLevel: number;
  liveSpeaking: boolean;
  bookmarks: AudioBookmark[];
  studioMounted: boolean;
  recentClipId: string | null;
  recentClipVersion: number;
}

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function fmtClipClock(time24: string, fmt?: '12h' | '24h'): string {
  if (fmt !== '12h') return time24;
  const [hh, mm] = time24.split(':').map(Number);
  if (!Number.isFinite(hh)) return time24;
  const suffix = hh >= 12 ? 'p.m.' : 'a.m.';
  const h12 = hh % 12 || 12;
  return `${h12}:${String(mm || 0).padStart(2, '0')} ${suffix}`;
}

let state: RecorderSessionSnapshot = {
  starting: false,
  savePending: false,
  recording: false,
  paused: false,
  saving: false,
  elapsedSec: 0,
  liveDb: null,
  liveLevel: 0,
  liveSpeaking: false,
  bookmarks: [],
  studioMounted: false,
  recentClipId: null,
  recentClipVersion: 0,
};

const listeners = new Set<() => void>();
const notify = () => {
  for (const fn of listeners) fn();
};

const levelListeners = new Set<(level: number, speaking: boolean) => void>();
const notifyLevel = (level: number, speaking: boolean) => {
  for (const fn of levelListeners) fn(level, speaking);
};

let latestLiveLevel = 0;

function updateState(patch: Partial<RecorderSessionSnapshot>) {
  state = { ...state, ...patch };
  notify();
}

let rawStream: MediaStream | null = null;
let mediaRec: MediaRecorder | null = null;
let captureChain: StudioCaptureChain | null = null;
let chunks: Blob[] = [];
let peakHistory: { amp: number; speaking: boolean }[] = Array.from({ length: 112 }, () => ({ amp: 0.03, speaking: false }));
let peakHold: number[] = Array.from({ length: 64 }, () => 0);
let elapsedTimer: number | null = null;
let backgroundMeterTimer: number | null = null;
let activeMaxMinutes = 30;
let activeTimeFormat: '12h' | '24h' | undefined;
let stopWatchdog: number | null = null;
let elapsedMs = 0;
let runningSince: number | null = null;
let pendingSave: { clip: VoiceClipMeta; blob: Blob } | null = null;

function captureSeconds() {
  return (elapsedMs + (runningSince === null ? 0 : performance.now() - runningSince)) / 1000;
}

function freezeCaptureClock() {
  elapsedMs = captureSeconds() * 1000;
  runningSince = null;
}

async function savePendingRecording() {
  if (!pendingSave) return;
  const { clip, blob } = pendingSave;
  try {
    await saveVoiceClip(clip, await recorderBlobToDataUrl(blob));
    pendingSave = null;
    updateState({
      saving: false,
      savePending: false,
      recentClipId: clip.id,
      recentClipVersion: state.recentClipVersion + 1,
    });
    toast.success('Grabación guardada en Grabadora');
  } catch {
    updateState({ saving: false, savePending: true });
    toast.error('No se pudo guardar la grabación. Puedes reintentar sin volver a grabar.');
  }
}

function stopTimers() {
  if (elapsedTimer !== null) {
    window.clearInterval(elapsedTimer);
    elapsedTimer = null;
  }
  if (backgroundMeterTimer !== null) {
    window.clearInterval(backgroundMeterTimer);
    backgroundMeterTimer = null;
  }
}

function releaseMediaResources() {
  stopTimers();
  latestLiveLevel = 0;
  notifyLevel(0, false);
  if (stopWatchdog !== null) {
    window.clearTimeout(stopWatchdog);
    stopWatchdog = null;
  }
  if (mediaRec) {
    mediaRec.ondataavailable = null;
    mediaRec.onstop = null;
    mediaRec.onerror = null;
  }
  if (captureChain) {
    captureChain.dispose();
    captureChain = null;
  }
  if (rawStream) {
    rawStream.getTracks().forEach(t => t.stop());
    rawStream = null;
  }
  mediaRec = null;
}

function ensureElapsedTimer() {
  if (elapsedTimer !== null) return;
  elapsedTimer = window.setInterval(() => {
    if (!state.recording || state.paused) return;
    const nextSec = Math.floor(captureSeconds());
    if (nextSec !== state.elapsedSec) updateState({ elapsedSec: nextSec });
    if (nextSec >= activeMaxMinutes * 60) {
      recorderSessionStore.stopAndSave();
    }
  }, 1000);
}

function syncBackgroundMeter() {
  if (backgroundMeterTimer !== null) {
    window.clearInterval(backgroundMeterTimer);
    backgroundMeterTimer = null;
  }
  if (!state.recording || state.paused || state.saving || state.studioMounted || !captureChain) return;
  backgroundMeterTimer = window.setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!captureChain || !state.recording || state.paused || state.saving || state.studioMounted) return;
    const frame = captureChain.sampleFrame();
    peakHistory.shift();
    peakHistory.push({ amp: Math.max(0.03, frame.voiceEnergy), speaking: frame.isSpeaking });
    latestLiveLevel = frame.voiceEnergy;
    notifyLevel(frame.voiceEnergy, frame.isSpeaking);
    // Solo notificar a React cuando cambia el estado hablado/silencio para no re-renderizar 9 veces/s por nivel crudo.
    if (frame.isSpeaking !== state.liveSpeaking) {
      updateState({
        liveDb: frame.db,
        liveLevel: frame.voiceEnergy,
        liveSpeaking: frame.isSpeaking,
      });
    }
  }, 110);
}

function waitForRecorderStop(mr: MediaRecorder) {
  if (state.saving) return;
  freezeCaptureClock();
  stopTimers();
  updateState({ saving: true });
  stopWatchdog = window.setTimeout(() => finishRecording(mr), 1800);
}

function finishRecording(mr: MediaRecorder) {
  if (mediaRec !== mr) return;
  const blob = new Blob(chunks, { type: mr.mimeType || chunks[0]?.type || 'audio/webm' });
  const finalDuration = Math.max(1, Math.round(captureSeconds()));
  const waveformPeaks = peakHistory.map(p => Number(p.amp.toFixed(3)));
  const bookmarks = state.bookmarks;
  chunks = [];
  releaseMediaResources();
  updateState({
    recording: false,
    paused: false,
    saving: blob.size > 0,
    elapsedSec: 0,
    liveDb: null,
    liveLevel: 0,
    liveSpeaking: false,
    bookmarks: [],
  });

  if (blob.size === 0) {
    toast.error('No se capturó audio del micrófono. Revisa el dispositivo seleccionado.');
    return;
  }

  const nowDate = new Date();
  const time24 = `${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')}`;
  pendingSave = {
    blob,
    clip: {
      id: 'voice-' + crypto.randomUUID(),
      title: `Grabación ${fmtClipClock(time24, activeTimeFormat)}`,
      createdAt: nowDate.toISOString(),
      durationSec: finalDuration,
      waveformPeaks,
      bookmarks,
    },
  };
  void savePendingRecording();
}

export const recorderSessionStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },

  subscribeLevel(fn: (level: number, speaking: boolean) => void) {
    levelListeners.add(fn);
    return () => {
      levelListeners.delete(fn);
    };
  },

  getLiveLevel(): number {
    return state.paused ? 0 : latestLiveLevel;
  },

  snapshot(): RecorderSessionSnapshot {
    return state;
  },

  getCaptureChain(): StudioCaptureChain | null {
    return captureChain;
  },

  getPeakHistory(): { amp: number; speaking: boolean }[] {
    return peakHistory;
  },

  getPeakHold(): number[] {
    return peakHold;
  },

  pushCanvasSample(frame: StudioCaptureFrame, advanceColumn: boolean, updateMeterText: boolean) {
    if (!state.paused) {
      if (advanceColumn) {
        peakHistory.shift();
        peakHistory.push({ amp: Math.max(0.03, frame.voiceEnergy), speaking: frame.isSpeaking });
      } else {
        const last = peakHistory[peakHistory.length - 1];
        if (last) {
          last.amp = Math.max(last.amp, Math.max(0.03, frame.voiceEnergy));
          last.speaking = last.speaking || frame.isSpeaking;
        }
      }
    }
    latestLiveLevel = state.paused ? 0 : frame.voiceEnergy;
    if (updateMeterText) {
      const nextDb = state.paused ? -60 : frame.db;
      const nextSpeaking = !state.paused && frame.isSpeaking;
      if (Math.round(nextDb ?? -999) !== Math.round(state.liveDb ?? -999) || nextSpeaking !== state.liveSpeaking) {
        updateState({
          liveDb: nextDb,
          liveLevel: latestLiveLevel,
          liveSpeaking: nextSpeaking,
        });
      }
    }
  },

  setStudioMounted(mounted: boolean) {
    if (state.studioMounted === mounted) return;
    updateState({ studioMounted: mounted });
    syncBackgroundMeter();
  },

  async startRecording(options: {
    deviceId?: string;
    maxMinutes?: number;
    timeFormat?: '12h' | '24h';
    onDevicesChanged?: () => void;
  }): Promise<boolean> {
    if (state.starting || state.recording || state.saving || state.savePending) return false;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Tu dispositivo no expone micrófono o grabadora de audio');
      return false;
    }
    updateState({ starting: true });
    activeMaxMinutes = Math.max(1, Math.min(120, Number(options.maxMinutes) || 30));
    activeTimeFormat = options.timeFormat;

    try {
      const stream = await requestRecorderMicrophone(options.deviceId);
      rawStream = stream;
      options.onDevicesChanged?.();

      const chain = createStudioCaptureChain(stream, 64);
      captureChain = chain;
      if (chain && chain.audioCtx.state === 'suspended') {
        await chain.audioCtx.resume().catch(() => {});
      }

      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const preferredMime = mimeCandidates.find(m => {
        try { return MediaRecorder.isTypeSupported(m); } catch { return false; }
      }) || '';

      let mr: MediaRecorder;
      try {
        mr = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 64000 })
          : new MediaRecorder(stream);
      } catch {
        try {
          mr = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
        } catch {
          mr = new MediaRecorder(stream);
        }
      }

      chunks = [];
      peakHistory = Array.from({ length: 112 }, () => ({ amp: 0.03, speaking: false }));
      peakHold = Array.from({ length: 64 }, () => 0);

      mr.ondataavailable = ev => {
        if (mediaRec === mr && ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = () => finishRecording(mr);
      mr.onerror = () => {
        if (mediaRec !== mr) return;
        toast.error('Se interrumpió la captura del micrófono.');
        waitForRecorderStop(mr);
      };
      mediaRec = mr;
      mr.start(1000);
      elapsedMs = 0;
      runningSince = performance.now();
      updateState({
        starting: false,
        recording: true,
        paused: false,
        saving: false,
        elapsedSec: 0,
        liveDb: -60,
        liveLevel: 0,
        liveSpeaking: false,
        bookmarks: [],
      });
      ensureElapsedTimer();
      syncBackgroundMeter();
      return true;
    } catch {
      releaseMediaResources();
      updateState({
        starting: false,
        recording: false,
        paused: false,
        saving: false,
        elapsedSec: 0,
        liveDb: null,
        liveLevel: 0,
        liveSpeaking: false,
      });
      toast.error('Permiso de micrófono denegado o no disponible');
      return false;
    }
  },

  togglePause() {
    const mr = mediaRec;
    if (!mr || !state.recording || state.saving) return;
    try {
      if (mr.state === 'recording') {
        mr.pause();
        freezeCaptureClock();
        stopTimers();
        void captureChain?.audioCtx.suspend().catch(() => {});
        latestLiveLevel = 0;
        notifyLevel(0, false);
        updateState({ paused: true, elapsedSec: Math.floor(captureSeconds()), liveDb: -60, liveLevel: 0, liveSpeaking: false });
        syncBackgroundMeter();
      } else if (mr.state === 'paused') {
        mr.resume();
        runningSince = performance.now();
        void captureChain?.audioCtx.resume().catch(() => {});
        updateState({ paused: false });
        ensureElapsedTimer();
        syncBackgroundMeter();
      }
    } catch { /* ignore */ }
  },

  addBookmark() {
    if (!state.recording || state.saving) return;
    const sec = Math.floor(captureSeconds());
    const nextIdx = state.bookmarks.length + 1;
    const bm: AudioBookmark = {
      id: `bm-${Date.now()}-${nextIdx}`,
      sec,
      label: `Marca ${nextIdx}`,
    };
    updateState({ bookmarks: [...state.bookmarks, bm] });
    toast.success(`Marca añadida en ${formatClock(sec)}`);
  },

  stopAndSave() {
    const mr = mediaRec;
    if (!mr || !state.recording || state.saving) return;
    waitForRecorderStop(mr);
    if (mr.state !== 'inactive') {
      try { mr.stop(); } catch { finishRecording(mr); }
    }
  },

  retrySave() {
    if (state.saving || !pendingSave) return;
    updateState({ saving: true });
    return savePendingRecording();
  },
};