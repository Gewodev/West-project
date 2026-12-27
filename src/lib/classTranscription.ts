// Transcription of recordings on this computer. The queue lives outside the
// screen: leaving Grabadora does not stop it, and what is already transcribed
// is kept, so an interrupted class continues where it was.
import { Channel, invoke } from '@tauri-apps/api/core';
import type { TranscriptSegment } from './audioRecorderEngine';
import { getStoredAiKeyOverride } from './westAi';
import {
  hasTranscript, loadVoiceClipAudio, loadVoiceClips, loadVoiceTranscript, saveVoiceTranscript, subscribeVoiceClips,
} from './voiceClipStore';

export type VoiceModelId = 'instant' | 'equilibrado' | 'maximo';

export interface VoiceEngineStatus {
  models: { id: VoiceModelId; bytes: number; ready: boolean; pendingBytes: number }[];
  oldEngineBytes: number;
}

export interface TranscriptionState {
  /** null until the desktop app answers, and always in a browser. */
  engine: VoiceEngineStatus | null;
  model: VoiceModelId;
  preparing: { model: VoiceModelId; doneBytes: number; totalBytes: number } | null;
  active: { clipId: string; durationSec: number; untilSec: number; segments: TranscriptSegment[] } | null;
  queue: readonly string[];
  failure: { clipId: string | null; message: string } | null;
}

type WorkerEvent =
  | { type: 'ready' }
  | { type: 'progress'; untilSec: number }
  | { type: 'piece'; untilSec: number; segments: TranscriptSegment[] }
  | { type: 'done'; durationSec: number }
  | { type: 'cancelled' }
  | { type: 'error'; message: string };

export const isDesktop = () => '__TAURI_INTERNALS__' in window;
const MODEL_KEY = 'west_grabadora_model_v2';
const UPLOAD_BYTES = 4 * 1024 * 1024;
const SAVE_EVERY_MS = 12_000;
const ENGINE_NAME: Record<VoiceModelId, string> = {
  instant: 'west-instant',
  equilibrado: 'cohere-transcribe-2-nano',
  maximo: 'cohere-transcribe-2',
};

function storedModel(): VoiceModelId {
  try {
    const saved = localStorage.getItem(MODEL_KEY);
    if (saved === 'maximo' || saved === 'equilibrado' || saved === 'instant') return saved;
    return 'instant';
  } catch {
    return 'instant';
  }
}

let state: TranscriptionState = {
  engine: null, model: storedModel(), preparing: null, active: null, queue: [], failure: null,
};
const listeners = new Set<() => void>();
function update(patch: Partial<TranscriptionState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

const messageOf = (error: unknown, fallback: string) =>
  (typeof error === 'string' ? error : error instanceof Error ? error.message : '') || fallback;

class Cancelled extends Error {}

const isReady = (model: VoiceModelId) =>
  model === 'instant' || Boolean(state.engine?.models.find(item => item.id === model)?.ready);

const speechRecognitionCtor = (): (new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}) | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as ReturnType<typeof speechRecognitionCtor>) : null;
};

async function refresh() {
  if (!isDesktop()) return;
  update({ engine: await invoke<VoiceEngineStatus>('class_asr_status') });
}

let preparation: { requestId: string; model: VoiceModelId; done: Promise<void> } | null = null;
function prepare(model: VoiceModelId): Promise<void> {
  if (model === 'instant') return Promise.resolve();
  if (preparation?.model === model) return preparation.done;
  if (preparation?.model === model) return preparation.done;
  const requestId = crypto.randomUUID();
  const onProgress = new Channel<{ doneBytes: number; totalBytes: number }>();
  onProgress.onmessage = progress => {
    if (preparation?.requestId === requestId) update({ preparing: { model, ...progress } });
  };
  const totalBytes = state.engine?.models.find(item => item.id === model)?.pendingBytes ?? 0;
  update({ preparing: { model, doneBytes: 0, totalBytes }, failure: null });
  const done = invoke<VoiceEngineStatus>('class_asr_prepare', { requestId, modelId: model, onProgress })
    .then(engine => update({ engine }))
    .finally(() => {
      if (preparation?.requestId !== requestId) return;
      preparation = null;
      update({ preparing: null });
    });
  preparation = { requestId, model, done };
  return done;
}

async function upload(audio: Blob, requestId: string, signal: AbortSignal) {
  for (let position = 0; position < audio.size; position += UPLOAD_BYTES) {
    if (signal.aborted) throw new Cancelled();
    const bytes = new Uint8Array(await audio.slice(position, position + UPLOAD_BYTES).arrayBuffer());
    await invoke('class_asr_upload', bytes, { headers: { 'x-west-id': requestId, 'x-west-position': String(position) } });
  }
}

/** Starts a job and settles when the worker finishes. */
function follow(
  start: (onEvent: Channel<WorkerEvent>) => Promise<unknown>,
  onPiece: (segments: TranscriptSegment[], untilSec: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const onEvent = new Channel<WorkerEvent>();
    onEvent.onmessage = event => {
      if (event.type === 'piece') onPiece(event.segments, event.untilSec);
      else if (event.type === 'progress') onPiece([], event.untilSec);
      else if (event.type === 'done') resolve();
      else if (event.type === 'cancelled') reject(new Cancelled());
      else if (event.type === 'error') reject(new Error(event.message));
    };
    start(onEvent).catch(reject);
  });
}

async function transcribeBlob(
  audio: Blob, model: VoiceModelId, startSec: number, durationSec: number, signal: AbortSignal,
  onPiece: (segments: TranscriptSegment[], untilSec: number) => void,
) {
  const requestId = crypto.randomUUID();
  const isInstant = model === 'instant';
  const cancel = () => {
    void invoke(isInstant ? 'west_ai_transcribe_cancel' : 'class_asr_cancel', { requestId }).catch(() => {});
  };
  try {
    await upload(audio, requestId, signal);
    if (signal.aborted) throw new Cancelled();
    signal.addEventListener('abort', cancel, { once: true });
    if (isInstant) {
      await follow(
        onEvent => invoke('west_ai_transcribe_uploaded', {
          requestId, startSec, durationSec, apiKeyOverride: getStoredAiKeyOverride() ?? null, onEvent,
        }),
        onPiece,
      );
    } else {
      await follow(onEvent => invoke('class_asr_transcribe', { requestId, modelId: model, startSec, onEvent }), onPiece);
    }
  } catch (error) {
    // Also deletes the copy of the audio when the job did not start.
    cancel();
    throw signal.aborted ? new Cancelled() : error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

let running: { clipId: string; controller: AbortController; download?: VoiceModelId } | null = null;

async function work(clipId: string) {
  const controller = new AbortController();
  running = { clipId, controller };
  try {
    const clip = (await loadVoiceClips()).find(item => item.id === clipId);
    if (!clip) return;
    const model = state.model;
    if (!isReady(model)) {
      // A download asked for in the panel is not this job's to cancel.
      if (preparation?.model !== model) running.download = model;
      await Promise.race([prepare(model), new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(new Cancelled()), { once: true });
      })]);
    }
    if (controller.signal.aborted) throw new Cancelled();
    const audio = await loadVoiceClipAudio(clipId);
    if (!audio?.size) throw new Error('No se encontró el audio de esta grabación.');

    const unfinished = clip.transcript && !clip.transcript.complete;
    // Transcribing again keeps the text there is until the new one is whole.
    const replaces = hasTranscript(clip) && !unfinished;
    const segments = unfinished ? await loadVoiceTranscript(clip) : [];
    let untilSec = unfinished ? clip.transcript!.untilSec : 0;
    let savedAt = performance.now();
    const engine = ENGINE_NAME[model];
    const show = () => update({ active: { clipId, durationSec: clip.durationSec, untilSec, segments: [...segments] } });
    show();
    try {
      await transcribeBlob(audio, model, untilSec, clip.durationSec, controller.signal, (piece, until) => {
        segments.push(...piece);
        untilSec = until;
        show();
        if (!replaces && piece.length > 0 && performance.now() - savedAt > SAVE_EVERY_MS) {
          savedAt = performance.now();
          void saveVoiceTranscript(clipId, [...segments], { untilSec, complete: false, engine }).catch(() => {});
        }
      });
    } catch (error) {
      if (!replaces && segments.length > 0) await saveVoiceTranscript(clipId, segments, { untilSec, complete: false, engine }).catch(() => {});
      throw error;
    }
    if (segments.length === 0) throw new Error('No se reconoció voz en esta grabación.');
    await saveVoiceTranscript(clipId, segments, { untilSec: clip.durationSec, complete: true, engine });
  } catch (error) {
    if (!(error instanceof Cancelled) && !/cancelada/i.test(messageOf(error, ''))) {
      update({ failure: { clipId, message: messageOf(error, 'No se pudo transcribir esta grabación.') } });
    }
  } finally {
    running = null;
    update({ active: null });
  }
}

let pumping = false;
async function pump() {
  if (pumping) return;
  pumping = true;
  while (state.queue.length > 0) {
    const [next, ...queue] = state.queue;
    // Preparing the engine and sending the audio also count as working on it.
    update({ queue, active: { clipId: next, durationSec: 0, untilSec: 0, segments: [] } });
    await work(next);
  }
  pumping = false;
}

subscribeVoiceClips(index => {
  // Deleting a recording also stops its transcription.
  const exists = (id: string) => index.some(clip => clip.id === id);
  if (running && !exists(running.clipId)) running.controller.abort();
  if (state.queue.some(id => !exists(id))) update({ queue: state.queue.filter(exists) });
});

export interface LiveTranscription {
  push: (samples: Int16Array) => void;
  /** Ends the audio and resolves with everything that was understood. */
  finish: () => Promise<{ segments: TranscriptSegment[]; untilSec: number; complete: boolean }>;
  cancel: () => void;
}

export const classTranscription = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  snapshot: () => state,
  refresh,

  setModel(model: VoiceModelId) {
    try { localStorage.setItem(MODEL_KEY, model); } catch { /* the choice lasts until West closes */ }
    update({ model });
  },

  async prepare(model: VoiceModelId) {
    try {
      await prepare(model);
    } catch (error) {
      const message = messageOf(error, 'No se pudo preparar el motor de voz.');
      if (!/cancelada/i.test(message)) update({ failure: { clipId: null, message } });
    }
  },

  cancelPreparation() {
    if (preparation) void invoke('class_asr_cancel', { requestId: preparation.requestId }).catch(() => {});
  },

  /** Without a model, removes the engine of earlier versions of West. */
  async remove(model?: VoiceModelId) {
    try {
      update({ engine: await invoke<VoiceEngineStatus>('class_asr_remove', { modelId: model ?? null }), failure: null });
    } catch (error) {
      update({ failure: { clipId: null, message: messageOf(error, 'No se pudo liberar el espacio.') } });
    }
  },

  transcribe(clipId: string) {
    if (state.active?.clipId === clipId || state.queue.includes(clipId)) return;
    update({ queue: [...state.queue, clipId], failure: null });
    void pump();
  },

  cancel(clipId: string) {
    if (state.queue.includes(clipId)) update({ queue: state.queue.filter(id => id !== clipId) });
    if (running?.clipId !== clipId) return;
    running.controller.abort();
    if (running.download && preparation?.model === running.download) classTranscription.cancelPreparation();
  },

  dismissFailure: () => update({ failure: null }),
  isReady: () => isReady(state.model),
  isLiveReady: () => state.model === 'instant'
    ? Boolean(speechRecognitionCtor())
    : Boolean(state.engine?.models.find(item => item.id === state.model)?.ready),

  /** Transcribes while recording. Uses browser SpeechRecognition silently on instant mode, or local model when prepared. */
  startLive(onChange: (segments: TranscriptSegment[], failure: string | null) => void): LiveTranscription {
    if (state.model === 'instant') {
      const Ctor = speechRecognitionCtor();
      if (!Ctor) {
        return { push: () => {}, finish: async () => ({ segments: [], untilSec: 0, complete: false }), cancel: () => {} };
      }
      const startedAt = performance.now();
      const segments: TranscriptSegment[] = [];
      let active = true;
      let hadError = false;
      let recognition: InstanceType<typeof Ctor> | null = null;
      try {
        recognition = new Ctor();
        recognition.lang = 'es-ES';
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.onresult = event => {
          if (!active) return;
          const nowSec = Math.max(0.2, (performance.now() - startedAt) / 1000);
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            if (!res.isFinal) continue;
            const text = res[0]?.transcript?.trim();
            if (!text) continue;
            const prevEnd = segments.length ? segments[segments.length - 1].endSec : 0;
            const startSec = Math.max(prevEnd, Math.max(0, nowSec - 3.5));
            segments.push({ startSec: Number(startSec.toFixed(2)), endSec: Number(Math.max(startSec + 0.3, nowSec).toFixed(2)), text });
          }
          if (segments.length) onChange([...segments], null);
        };
        recognition.onerror = () => {
          hadError = true;
          active = false;
        };
        recognition.onend = () => {
          if (active && recognition) {
            try { recognition.start(); } catch { hadError = true; active = false; }
          }
        };
        recognition.start();
      } catch {
        hadError = true;
        active = false;
      }
      return {
        push: () => {},
        async finish() {
          active = false;
          try { recognition?.stop(); } catch { /* noop */ }
          const untilSec = Math.max(0, (performance.now() - startedAt) / 1000);
          return { segments, untilSec, complete: !hadError && segments.length > 0 };
        },
        cancel: () => {
          active = false;
          try { recognition?.abort(); } catch { /* noop */ }
        },
      };
    }

    const requestId = crypto.randomUUID();
    const segments: TranscriptSegment[] = [];
    let untilSec = 0;
    let waiting: Int16Array[] = [];
    let waitingSamples = 0;
    let failure: string | null = null;
    // One message at a time: the pieces of audio must arrive in order.
    let sending: Promise<unknown> = Promise.resolve();

    const ended = follow(onEvent => {
      sending = invoke('class_asr_live_start', { requestId, modelId: state.model, onEvent });
      return sending;
    }, (piece, until) => {
      untilSec = until;
      if (piece.length === 0) return;
      segments.push(...piece);
      onChange([...segments], failure);
    }).catch(error => {
      if (error instanceof Cancelled) return;
      failure = messageOf(error, 'La transcripción en vivo se detuvo. Podrás transcribir al terminar.');
      onChange([...segments], failure);
    });

    const flush = () => {
      if (waitingSamples === 0 || failure) return;
      const batch = new Int16Array(waitingSamples);
      let at = 0;
      for (const block of waiting) { batch.set(block, at); at += block.length; }
      waiting = [];
      waitingSamples = 0;
      const bytes = new Uint8Array(batch.buffer);
      sending = sending.then(() => invoke('class_asr_live_push', bytes, { headers: { 'x-west-id': requestId } })).catch(() => {});
    };
    return {
      push(samples) {
        waiting.push(samples);
        waitingSamples += samples.length;
        if (waitingSamples >= 8000) flush();
      },
      async finish() {
        flush();
        void sending.then(() => invoke('class_asr_live_finish', { requestId })).catch(() => {});
        await ended;
        return { segments, untilSec, complete: !failure };
      },
      cancel: () => { void invoke('class_asr_cancel', { requestId }).catch(() => {}); },
    };
  },
};

/** A short order or note to text. Prefers downloaded local model or zero-download instant mode. */
export async function transcribeShortAudio(audio: Blob, signal: AbortSignal): Promise<string> {
  if (!isDesktop()) throw new Error('La transcripción local requiere West de escritorio.');
  await refresh().catch(() => {});
  const localModel = (['equilibrado', 'maximo'] as const).find(id => Boolean(state.engine?.models.find(item => item.id === id)?.ready));
  const model: VoiceModelId = localModel ?? (state.model === 'instant' ? 'instant' : 'equilibrado');
  if (localModel || model === 'instant') {
    const text: string[] = [];
    await transcribeBlob(audio, model, 0, 0, signal, piece => text.push(...piece.map(segment => segment.text)));
    return text.join(' ');
  }
  const bytes = new Uint8Array(await audio.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  signal.throwIfAborted();
  const requestId = crypto.randomUUID();
  const cancel = () => { void invoke('charvis_asr_cancel', { requestId }).catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const result = await invoke<{ text?: string }>('charvis_local_transcribe', { requestId, audioBase64: btoa(binary) });
    return result.text?.trim() ?? '';
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

/** Copies the audio to a file any phone opens. `path` ends in .m4a or .wav. */
export async function exportAudio(audio: Blob, path: string): Promise<void> {
  const requestId = crypto.randomUUID();
  await upload(audio, requestId, new AbortController().signal);
  await invoke('class_audio_export', { requestId, path });
}

export function keepAwake(on: boolean) {
  if (isDesktop()) void invoke('class_keep_awake', { on }).catch(() => {});
}
