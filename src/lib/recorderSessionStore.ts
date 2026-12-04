import toast from 'react-hot-toast';
import {
  createStudioCaptureChain,
  type AudioBookmark,
  type StudioCaptureChain,
  type StudioCaptureFrame,
  type TranscriptSegment,
} from './audioRecorderEngine';
import { saveVoiceClip, type VoiceClipMeta } from './voiceClipStore';

export interface RecorderSessionSnapshot {
  recording: boolean;
  paused: boolean;
  saving: boolean;
  elapsedSec: number;
  liveDb: number | null;
  liveLevel: number;
  liveSpeaking: boolean;
  bookmarks: AudioBookmark[];
  studioMounted: boolean;
  recentClipId: string | null;
  recentClipVersion: number;
}

const GROUP_BREAK_GAP = 1.8;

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

function groupLiveParagraphs(rawSegments: TranscriptSegment[]): TranscriptSegment[] {
  const cleaned = rawSegments
    .map(s => ({
      startSec: Math.max(0, Number(s.startSec) || 0),
      endSec: Math.max(Number(s.startSec) || 0, Number(s.endSec) || 0),
      text: String(s.text || '').replace(/\s+/g, ' ').trim(),
      words: Array.isArray(s.words) ? s.words : undefined,
    }))
    .filter(s => s.text.length > 0);
  if (!cleaned.length) return [];

  const paragraphs: TranscriptSegment[] = [];
  let current: TranscriptSegment = { ...cleaned[0] };
  for (let i = 1; i < cleaned.length; i++) {
    const seg = cleaned[i];
    const gap = seg.startSec - current.endSec;
    const span = seg.endSec - current.startSec;
    const combinedLen = current.text.length + 1 + seg.text.length;
    if (gap > GROUP_BREAK_GAP || combinedLen > 280 || span > 26) {
      paragraphs.push(current);
      current = { ...seg };
    } else {
      current = {
        startSec: current.startSec,
        endSec: Math.max(current.endSec, seg.endSec),
        text: `${current.text} ${seg.text}`,
        words: current.words && seg.words ? [...current.words, ...seg.words] : undefined,
      };
    }
  }
  paragraphs.push(current);
  return paragraphs.map(p => {
    const formatted = p.text.charAt(0).toUpperCase() + p.text.slice(1);
    return { ...p, text: /[.!?…]$/.test(formatted) ? formatted : `${formatted}.` };
  });
}

let state: RecorderSessionSnapshot = {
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
let speechRec: any = null;
let liveTranscriptSegs: TranscriptSegment[] = [];
let liveTranscriptInterim = '';
let liveSegStart = 0;
let peakHistory: { amp: number; speaking: boolean }[] = Array.from({ length: 112 }, () => ({ amp: 0.03, speaking: false }));
let peakHold: number[] = Array.from({ length: 64 }, () => 0);
let elapsedTimer: number | null = null;
let backgroundMeterTimer: number | null = null;
let activeMaxMinutes = 30;
let activeTimeFormat: '12h' | '24h' | undefined;
let stoppingRequested = false;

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
  try {
    if (speechRec) {
      speechRec.onend = null;
      speechRec.onresult = null;
      speechRec.stop();
    }
  } catch { /* ignore */ }
  speechRec = null;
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
    const nextSec = state.elapsedSec + 1;
    updateState({ elapsedSec: nextSec });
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
  if (!state.recording || state.paused || state.studioMounted || !captureChain) return;
  backgroundMeterTimer = window.setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!captureChain || !state.recording || state.paused || state.studioMounted) return;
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
    if (state.recording || state.saving) return false;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Tu dispositivo no expone micrófono o grabadora de audio');
      return false;
    }
    stoppingRequested = false;
    activeMaxMinutes = Math.max(1, Math.min(120, Number(options.maxMinutes) || 30));
    activeTimeFormat = options.timeFormat;

    try {
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(options.deviceId && options.deviceId !== 'default' ? { deviceId: { ideal: options.deviceId } } : {}),
      };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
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

      const mr = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 128000 })
        : new MediaRecorder(stream);

      chunks = [];
      liveTranscriptSegs = [];
      liveTranscriptInterim = '';
      liveSegStart = 0;
      peakHistory = Array.from({ length: 112 }, () => ({ amp: 0.03, speaking: false }));
      peakHold = Array.from({ length: 64 }, () => 0);

      try {
        const SpeechRecCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (typeof SpeechRecCtor === 'function') {
          const rec = new SpeechRecCtor();
          rec.lang = navigator.language && /^es\b/i.test(navigator.language) ? navigator.language : 'es-ES';
          rec.continuous = true;
          rec.interimResults = true;
          rec.maxAlternatives = 1;
          rec.onresult = (event: any) => {
            try {
              if (state.paused) return;
              let interim = '';
              for (let i = event.resultIndex; i < event.results.length; i++) {
                const r = event.results[i];
                const txt = String(r?.[0]?.transcript || '').trim();
                if (!txt) continue;
                if (r.isFinal) {
                  const endSec = Math.max(0.2, state.elapsedSec || 0);
                  const startSec = Math.min(liveSegStart, Math.max(0, endSec - 0.4));
                  const prevSeg = liveTranscriptSegs[liveTranscriptSegs.length - 1];
                  if (!prevSeg || prevSeg.text.toLowerCase() !== txt.toLowerCase() || endSec - prevSeg.endSec > 1.2) {
                    liveTranscriptSegs.push({
                      startSec: Number(startSec.toFixed(2)),
                      endSec: Number(Math.max(startSec + 0.3, endSec).toFixed(2)),
                      text: txt,
                    });
                  }
                  liveSegStart = endSec;
                } else {
                  if (!liveTranscriptInterim) liveSegStart = Math.max(0, state.elapsedSec || 0);
                  interim += (interim ? ' ' : '') + txt;
                }
              }
              liveTranscriptInterim = interim;
            } catch { /* ignore */ }
          };
          rec.onerror = (ev: any) => {
            const code = String(ev?.error || '');
            if (code === 'not-allowed' || code === 'service-not-allowed') speechRec = null;
          };
          rec.onend = () => {
            if (mediaRec && (mediaRec.state === 'recording' || mediaRec.state === 'paused') && speechRec === rec) {
              window.setTimeout(() => {
                if (mediaRec && (mediaRec.state === 'recording' || mediaRec.state === 'paused') && speechRec === rec) {
                  try { rec.start(); } catch { /* ignore */ }
                }
              }, 160);
            }
          };
          speechRec = rec;
          rec.start();
        }
      } catch { /* Web Speech optional */ }

      mr.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      mr.onstop = () => {
        const finalDuration = Math.max(1, state.elapsedSec || 1);
        const capturedWave = peakHistory.map(p => Number(p.amp.toFixed(3)));
        const capturedBookmarks = [...state.bookmarks];
        const rawLiveSegs = [...liveTranscriptSegs];
        if (liveTranscriptInterim.trim()) {
          const s = Math.min(liveSegStart, Math.max(0, finalDuration - 0.3));
          rawLiveSegs.push({
            startSec: Number(s.toFixed(2)),
            endSec: Number(finalDuration.toFixed(2)),
            text: liveTranscriptInterim.trim(),
          });
        }
        const liveParagraphs = rawLiveSegs.length > 0 ? groupLiveParagraphs(rawLiveSegs) : [];
        const liveFullText = liveParagraphs.length > 0
          ? liveParagraphs.map(p => `[${formatClock(p.startSec)}] ${p.text}`).join('\n\n')
          : undefined;
        const mimeType = mr.mimeType || preferredMime || 'audio/webm';
        const capturedChunks = [...chunks];
        chunks = [];
        releaseMediaResources();

        const blob = new Blob(capturedChunks, { type: mimeType });
        updateState({
          recording: false,
          paused: false,
          elapsedSec: 0,
          liveDb: null,
          liveLevel: 0,
          liveSpeaking: false,
          bookmarks: [],
        });

        if (blob.size === 0) {
          updateState({ saving: false });
          toast.error('No se capturó audio del micrófono. Revisa el dispositivo seleccionado.');
          return;
        }

        const reader = new FileReader();
        reader.onerror = () => {
          updateState({ saving: false });
          toast.error('No se pudo guardar el audio grabado. Intenta nuevamente.');
        };
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          if (!dataUrl) {
            updateState({ saving: false });
            toast.error('El audio grabado quedó vacío.');
            return;
          }
          const nowDate = new Date();
          const clip: VoiceClipMeta = {
            id: 'voice-' + crypto.randomUUID(),
            title: `Grabación ${fmtClipClock(`${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')}`, activeTimeFormat)}`,
            createdAt: nowDate.toISOString(),
            durationSec: finalDuration,
            waveformPeaks: capturedWave,
            bookmarks: capturedBookmarks,
            ...(liveParagraphs.length > 0
              ? {
                  transcriptSegments: liveParagraphs,
                  transcriptText: liveFullText,
                  transcriptUpdatedAt: nowDate.toISOString(),
                  transcriptLanguage: 'es',
                  transcriptEngine: 'live-instant',
                }
              : {}),
          };
          void saveVoiceClip(clip, dataUrl)
            .then(() => {
              updateState({
                saving: false,
                recentClipId: clip.id,
                recentClipVersion: state.recentClipVersion + 1,
              });
              toast.success(
                liveParagraphs.length > 0
                  ? 'Grabación y transcripción directa guardadas'
                  : 'Grabación guardada en Grabadora'
              );
            })
            .catch(() => {
              updateState({ saving: false });
              toast.error('No se pudo guardar la grabación. Comprueba el espacio disponible.');
            });
        };
        reader.readAsDataURL(blob);
      };

      mediaRec = mr;
      mr.start(250);
      updateState({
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
    if (!mr || !state.recording) return;
    try {
      if (mr.state === 'recording') {
        mr.pause();
        void captureChain?.audioCtx.suspend().catch(() => {});
        latestLiveLevel = 0;
        notifyLevel(0, false);
        updateState({ paused: true, liveDb: -60, liveLevel: 0, liveSpeaking: false });
        syncBackgroundMeter();
      } else if (mr.state === 'paused') {
        mr.resume();
        void captureChain?.audioCtx.resume().catch(() => {});
        updateState({ paused: false });
        syncBackgroundMeter();
      }
    } catch { /* ignore */ }
  },

  addBookmark() {
    if (!state.recording) return;
    const sec = Math.max(0, state.elapsedSec);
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
    if (!state.recording || stoppingRequested) return;
    stoppingRequested = true;
    updateState({ saving: true });
    try {
      if (speechRec) {
        speechRec.onend = null;
        try { speechRec.stop(); } catch { /* ignore */ }
      }
      const mr = mediaRec;
      if (mr && mr.state !== 'inactive') {
        try { if (mr.state === 'recording') mr.requestData(); } catch { /* ignore */ }
        mr.stop();
      } else {
        releaseMediaResources();
        updateState({ recording: false, paused: false, saving: false, elapsedSec: 0 });
      }
    } catch {
      releaseMediaResources();
      updateState({ recording: false, paused: false, saving: false, elapsedSec: 0 });
    }
  },
};
