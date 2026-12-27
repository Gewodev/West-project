// The recording in progress. It lives outside the screen, so it goes on while
// the student uses the rest of West.
import toast from 'react-hot-toast';
import {
  type AudioBookmark, type CaptureMode, type CaptureSource, type CaptureTap, type TranscriptSegment,
  formatClock, NoSystemAudioError, openCaptureSource, openCaptureTap, reducePeaks,
} from './audioRecorderEngine';
import { classTranscription, isDesktop, keepAwake, type LiveTranscription } from './classTranscription';
import { isDefaultDemoSchedule, loadScheduleStore, getPlannerScheduleProfileIds, parseTimeToMinutes } from './scheduleProfiles';
import {
  deleteRecordingDraft, loadRecordingDraftAudio, loadRecordingDrafts, saveRecordingPart, saveVoiceClip,
  saveVoiceTranscript, type RecordingDraft, type VoiceClipMeta,
} from './voiceClipStore';

export interface RecordingOptions {
  deviceId?: string;
  mode: CaptureMode;
  live: boolean;
  /** Transcribe on its own when the recording ends. */
  auto: boolean;
  maxHours: number;
  timeFormat?: '12h' | '24h';
}

export interface RecorderSessionSnapshot {
  starting: boolean;
  recording: boolean;
  paused: boolean;
  saving: boolean;
  savePending: boolean;
  /** The microphone was unplugged. What was recorded is saved and West waits for another. */
  reconnecting: boolean;
  title: string;
  mode: CaptureMode;
  elapsedSec: number;
  liveSpeaking: boolean;
  /** Nothing is heard: muted microphone, or too far away. */
  silent: boolean;
  bookmarks: AudioBookmark[];
  live: { segments: TranscriptSegment[]; failure: string | null } | null;
  studioMounted: boolean;
  recentClipId: string | null;
}

const PART_MS = 3000;
const BLOCK_SEC = 0.1;
/** One minute of level for the drawing. */
export const RECENT_LEVELS = 600;
const MAX_LEVELS = 4096;
const CLIP_PEAKS = 600;

let state: RecorderSessionSnapshot = {
  starting: false, recording: false, paused: false, saving: false, savePending: false, reconnecting: false,
  title: '', mode: 'aula', elapsedSec: 0, liveSpeaking: false, silent: false, bookmarks: [], live: null,
  studioMounted: false, recentClipId: null,
};
const listeners = new Set<() => void>();
const levelListeners = new Set<(level: number) => void>();
function updateState(patch: Partial<RecorderSessionSnapshot>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

/** Loudest level of the whole recording in even steps, however long it is. */
class LevelHistory {
  levels: number[] = [];
  private step = 1;
  private pending = 0;
  private count = 0;
  add(level: number) {
    this.pending = Math.max(this.pending, level);
    if (++this.count < this.step) return;
    this.levels.push(Number(this.pending.toFixed(3)));
    this.pending = 0;
    this.count = 0;
    if (this.levels.length >= MAX_LEVELS) {
      this.levels = reducePeaks(this.levels, MAX_LEVELS / 2);
      this.step *= 2;
    }
  }
}

interface Session {
  id: string;
  options: RecordingOptions;
  startedAt: Date;
  source: CaptureSource;
  recorder: MediaRecorder;
  tap: CaptureTap | null;
  live: LiveTranscription | null;
  parts: Blob[];
  history: LevelHistory;
  recordedMs: number;
  runningSince: number | null;
  /** Samples given to the live transcript, to keep both clocks together. */
  liveSamples: number;
  noise: number;
  lastVoiceAt: number;
  lastSoundAt: number;
  watchdog?: number;
  timer?: number;
  finished: boolean;
  /** Set when the microphone disappeared and the class goes on. */
  resume: boolean;
  releaseLock: () => void;
}

let session: Session | null = null;
let recent = new Float32Array(RECENT_LEVELS);
let recentCount = 0;
let level = 0;
let pendingSave: { clip: VoiceClipMeta; audio: Blob; after: (clip: VoiceClipMeta) => void } | null = null;
let wantsReconnect = false;

const seconds = (current: Session) =>
  (current.recordedMs + (current.runningSince === null ? 0 : performance.now() - current.runningSince)) / 1000;

function stopClock(current: Session) {
  current.recordedMs = seconds(current) * 1000;
  current.runningSince = null;
}

function setLevel(next: number) {
  level = next;
  for (const listener of levelListeners) listener(next);
}

/** The class that the schedule has at this moment, to name the recording. */
export function classAt(date: Date): string | null {
  try {
    const store = loadScheduleStore();
    if (isDefaultDemoSchedule(store)) return null;
    const shown = getPlannerScheduleProfileIds(store);
    const day = (date.getDay() + 6) % 7;
    const minute = date.getHours() * 60 + date.getMinutes();
    for (const profile of store.profiles.filter(item => shown.includes(item.id))) {
      // Ten minutes early still counts as the class that is about to start.
      const block = profile.blocks.find(item => item.day === day
        && minute >= parseTimeToMinutes(item.startTime) - 10 && minute < parseTimeToMinutes(item.endTime));
      if (block?.title.trim()) return block.title.trim();
    }
  } catch { /* the schedule only gives a better name */ }
  return null;
}

function nameFor(date: Date, timeFormat?: '12h' | '24h'): string {
  const lesson = classAt(date);
  if (lesson) return `${lesson} · ${date.toLocaleDateString('es', { day: 'numeric', month: 'short' })}`;
  return `Grabación ${date.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit', hour12: timeFormat === '12h' })}`;
}

/** Held while a recording is alive: the next start knows which drafts have no owner. */
function lockDraft(id: string): () => void {
  let release = () => {};
  const released = new Promise<void>(resolve => { release = resolve; });
  // Released before it is granted, it lets go as soon as it arrives.
  void navigator.locks?.request(`west-recording:${id}`, () => released).catch(() => {});
  return release;
}

function draftOf(current: Session): RecordingDraft {
  return {
    id: current.id, title: state.title, startedAt: current.startedAt.toISOString(), mimeType: current.recorder.mimeType,
    durationSec: seconds(current), peaks: reducePeaks(current.history.levels, CLIP_PEAKS), bookmarks: state.bookmarks,
  };
}

function onBlock(current: Session, samples: Int16Array) {
  if (session !== current || state.paused || current.finished) return;
  let peak = 0;
  let sum = 0;
  for (const sample of samples) {
    const value = Math.abs(sample) / 32768;
    if (value > peak) peak = value;
    sum += value * value;
  }
  const loudness = Math.sqrt(sum / samples.length);
  // Follows the noise of the room: down at once, up slowly.
  current.noise = loudness < current.noise ? loudness : current.noise + (loudness - current.noise) * 0.004;
  const now = performance.now();
  const voice = loudness > Math.max(0.0015, current.noise * 2.5);
  if (voice) current.lastVoiceAt = now;
  if (loudness > 0.0004) current.lastSoundAt = now;
  const speaking = now - current.lastVoiceAt < 400;
  const silent = now - current.lastSoundAt > 6000;
  if (speaking !== state.liveSpeaking || silent !== state.silent) updateState({ liveSpeaking: speaking, silent });

  current.history.add(peak);
  recent[recentCount % RECENT_LEVELS] = speaking ? peak : -peak;
  recentCount++;
  setLevel(Math.min(1, Math.sqrt(loudness) * 2.2));

  if (current.live) {
    // The audio engine can start late or stall. Silence in its place keeps the times right.
    const missing = Math.round(seconds(current) * 16_000) - current.liveSamples - samples.length;
    if (missing > 8000) {
      current.live.push(new Int16Array(missing));
      current.liveSamples += missing;
    }
    current.live.push(samples);
    current.liveSamples += samples.length;
  }
}

function newRecorder(stream: MediaStream): MediaRecorder {
  const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
    .find(type => MediaRecorder.isTypeSupported(type));
  try {
    return new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
  } catch {
    return new MediaRecorder(stream);
  }
}

async function open(options: RecordingOptions, title?: string): Promise<void> {
  const source = await openCaptureSource(options.mode, options.deviceId);
  try {
    const recorder = newRecorder(source.stream);
    const startedAt = new Date();
    const id = crypto.randomUUID();
    const now = performance.now();
    const current: Session = {
      id, options, startedAt, source, recorder, tap: null, live: null, parts: [], history: new LevelHistory(),
      recordedMs: 0, runningSince: now, liveSamples: 0, noise: 0.01, lastVoiceAt: -Infinity, lastSoundAt: now,
      finished: false, resume: false, releaseLock: lockDraft(id),
    };
    recorder.ondataavailable = event => {
      if (event.data.size === 0 || current.finished) return;
      current.parts.push(event.data);
      // A failure here does not touch the recording: it only loses its safety copy.
      void saveRecordingPart(draftOf(current), current.parts.length, event.data).catch(() => {});
    };
    recorder.onstop = () => finish(current);
    recorder.onerror = () => {
      toast.error('Se interrumpió la captura de audio. Se guardó lo grabado.');
      stop(current);
    };
    for (const track of source.tracks) {
      track.addEventListener('ended', () => {
        if (session !== current || current.finished) return;
        if (options.mode === 'online') {
          toast('Dejaste de compartir el audio. La clase quedó guardada.');
        } else {
          current.resume = true;
        }
        stop(current);
      });
    }
    recorder.start(PART_MS);
    session = current;
    recent = new Float32Array(RECENT_LEVELS);
    recentCount = 0;
    if (options.live && classTranscription.isLiveReady()) {
      current.live = classTranscription.startLive((segments, failure) => {
        if (session === current) updateState({ live: { segments, failure } });
      });
    }
    keepAwake(true);
    updateState({
      starting: false, reconnecting: false, recording: true, paused: false, saving: false, elapsedSec: 0,
      liveSpeaking: false, silent: false, bookmarks: [], mode: options.mode, title: title ?? nameFor(startedAt, options.timeFormat),
      live: current.live ? { segments: [], failure: null } : null,
    });
    current.timer = window.setInterval(() => tick(current), 500);
    openCaptureTap(source.stream, samples => onBlock(current, samples)).then(tap => {
      if (current.finished) tap.close();
      else current.tap = tap;
    }).catch(() => {
      // No meter and no live text, but the recording goes on.
      current.live?.cancel();
      current.live = null;
      if (session === current && state.live) updateState({ live: null });
    });
  } catch (error) {
    source.close();
    throw error;
  }
}

function tick(current: Session) {
  if (session !== current || state.paused || state.saving) return;
  const elapsedSec = Math.floor(seconds(current));
  if (elapsedSec !== state.elapsedSec) updateState({ elapsedSec });
  if (elapsedSec >= current.options.maxHours * 3600) {
    toast(`La grabación llegó a ${current.options.maxHours} h y se guardó.`);
    stop(current);
  }
}

function stop(current: Session) {
  if (session !== current || state.saving) return;
  stopClock(current);
  window.clearInterval(current.timer);
  updateState({ saving: true });
  // The last part can take a moment. It never holds the recording forever.
  current.watchdog = window.setTimeout(() => finish(current), 2500);
  try {
    if (current.recorder.state !== 'inactive') current.recorder.stop();
  } catch {
    finish(current);
  }
}

function finish(current: Session) {
  if (current.finished) return;
  if (session === current && !state.saving) stopClock(current);
  current.finished = true;
  window.clearTimeout(current.watchdog);
  window.clearInterval(current.timer);
  current.source.close();
  current.tap?.close();
  setLevel(0);
  const draft = draftOf(current);
  const audio = new Blob(current.parts, { type: current.recorder.mimeType || 'audio/webm' });
  session = null;
  keepAwake(false);
  updateState({ recording: false, paused: false, saving: audio.size > 0, elapsedSec: 0, liveSpeaking: false, silent: false, bookmarks: [], live: null });

  if (audio.size === 0) {
    current.live?.cancel();
    current.releaseLock();
    toast.error('No se capturó audio. Revisa el micrófono seleccionado.');
    return;
  }
  const clip: VoiceClipMeta = {
    id: 'voice-' + current.id, title: draft.title, createdAt: draft.startedAt, durationSec: Math.max(1, Math.round(draft.durationSec)),
    waveformPeaks: draft.peaks, waveformVersion: 2, bookmarks: draft.bookmarks,
  };
  const live = current.live;
  pendingSave = {
    clip, audio,
    after: () => {
      void deleteRecordingDraft(current.id).catch(() => {}).then(current.releaseLock);
      void finishTranscript(clip, live, current.options.auto);
    },
  };
  void savePending();
  if (current.resume) void reconnect(current.options, draft.title);
}

/** The live text ends a few seconds after the audio, when the clip already exists. */
async function finishTranscript(clip: VoiceClipMeta, live: LiveTranscription | null, auto: boolean) {
  if (live) {
    const { segments, untilSec, complete } = await live.finish();
    if (segments.length > 0) {
      await saveVoiceTranscript(clip.id, segments, {
        untilSec: complete ? clip.durationSec : untilSec, complete, engine: `en-vivo:${classTranscription.snapshot().model}`,
      }).catch(() => {});
    }
    if (complete) return;
  }
  if (auto && classTranscription.isReady()) classTranscription.transcribe(clip.id);
}

async function savePending() {
  if (!pendingSave) return;
  const { clip, audio, after } = pendingSave;
  try {
    await saveVoiceClip(clip, audio);
    pendingSave = null;
    updateState({ saving: false, savePending: false, recentClipId: clip.id });
    after(clip);
    if (!state.studioMounted) toast.success('Grabación guardada en Grabadora');
  } catch {
    updateState({ saving: false, savePending: true });
    toast.error('No se pudo guardar la grabación. Puedes reintentar sin volver a grabar.');
  }
}

/** A headset that runs out of battery must not cost the rest of the class. */
async function reconnect(options: RecordingOptions, title: string) {
  wantsReconnect = true;
  updateState({ reconnecting: true });
  const base = title.replace(/ · parte \d+$/, '');
  const part = Number(title.match(/ · parte (\d+)$/)?.[1] ?? 1) + 1;
  for (let attempt = 0; attempt < 400 && wantsReconnect; attempt++) {
    if (!state.saving && !state.savePending) {
      try {
        await open({ ...options, deviceId: undefined }, `${base} · parte ${part}`);
        // "Detener" while the microphone was opening.
        if (!wantsReconnect) return recorderSessionStore.stopAndSave();
        toast.success('La grabación sigue con otro micrófono.');
        wantsReconnect = false;
        return;
      } catch { /* there is no microphone yet */ }
    }
    await new Promise(resolve => window.setTimeout(resolve, 1500));
  }
  updateState({ reconnecting: false });
}

let recovery: Promise<number> | null = null;
/** Saves the recordings that a power cut or a crash left halfway. Runs once per start. */
export function recoverRecordings(): Promise<number> {
  recovery ??= (async () => {
    let recovered = 0;
    for (const draft of await loadRecordingDrafts()) {
      if (draft.id === session?.id) continue;
      const recover = async () => {
        const audio = await loadRecordingDraftAudio(draft);
        if (audio.size > 0) {
          await saveVoiceClip({
            id: 'voice-' + draft.id, title: `${draft.title} (recuperada)`, createdAt: draft.startedAt,
            durationSec: Math.max(1, Math.round(draft.durationSec)), waveformPeaks: draft.peaks, waveformVersion: 2, bookmarks: draft.bookmarks,
          }, audio);
          recovered++;
        }
        await deleteRecordingDraft(draft.id);
      };
      try {
        if (!navigator.locks) await recover();
        else await navigator.locks.request(`west-recording:${draft.id}`, { ifAvailable: true }, lock => (lock ? recover() : undefined));
      } catch { /* this draft stays for the next start; the others are still recovered */ }
    }
    if (recovered > 0) {
      toast.success(recovered === 1 ? 'Se recuperó una grabación que quedó a medias.' : `Se recuperaron ${recovered} grabaciones que quedaron a medias.`);
    }
    return recovered;
  })().catch(() => {
    recovery = null;
    return 0;
  });
  return recovery;
}

function whyNotOpened(error: unknown, mode: CaptureMode): string {
  if (error instanceof NoSystemAudioError) return 'Falta el sonido: al elegir la pantalla, activa «Compartir audio».';
  const name = error instanceof DOMException ? error.name : '';
  if (mode === 'online' && name === 'NotAllowedError') return 'No se eligió ninguna pantalla.';
  if (name === 'NotAllowedError') return 'Windows o West no tienen permiso para usar el micrófono.';
  if (name === 'NotFoundError') return 'No se encontró ningún micrófono.';
  if (name === 'NotReadableError') return 'Otra aplicación está usando el micrófono.';
  return 'No se pudo abrir el micrófono.';
}

export const recorderSessionStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  snapshot: () => state,

  subscribeLevel(listener: (level: number) => void) {
    levelListeners.add(listener);
    return () => { levelListeners.delete(listener); };
  },
  getLiveLevel: () => level,
  /** Last minute of levels in a ring: level number n is at n % length. Negative values are noise without voice. */
  recentLevels: () => ({ values: recent, count: recentCount, secondsEach: BLOCK_SEC }),

  setStudioMounted(studioMounted: boolean) {
    if (state.studioMounted !== studioMounted) updateState({ studioMounted });
  },

  async startRecording(options: RecordingOptions): Promise<boolean> {
    if (state.starting || state.recording || state.saving || state.savePending || state.reconnecting) return false;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Este equipo no permite grabar audio.');
      return false;
    }
    wantsReconnect = false;
    updateState({ starting: true, mode: options.mode });
    try {
      await open(options);
      return true;
    } catch (error) {
      updateState({ starting: false });
      toast.error(whyNotOpened(error, options.mode));
      return false;
    }
  },

  togglePause() {
    const current = session;
    if (!current || state.saving) return;
    try {
      if (current.recorder.state === 'recording') {
        current.recorder.pause();
        stopClock(current);
        setLevel(0);
        updateState({ paused: true, elapsedSec: Math.floor(seconds(current)), liveSpeaking: false, silent: false });
      } else if (current.recorder.state === 'paused') {
        current.recorder.resume();
        current.runningSince = performance.now();
        current.lastSoundAt = performance.now();
        updateState({ paused: false });
      }
    } catch { /* the recorder keeps the state it had */ }
  },

  rename(title: string) {
    if (state.recording && title.trim()) updateState({ title: title.trim() });
  },

  addBookmark(customLabel?: string) {
    if (!session || state.saving) return;
    const sec = Math.floor(seconds(session));
    const number = state.bookmarks.length + 1;
    const cleanLabel = typeof customLabel === 'string' && customLabel.trim() ? customLabel.trim() : `Marca ${number}`;
    updateState({ bookmarks: [...state.bookmarks, { id: `bm-${Date.now()}-${number}`, sec, label: cleanLabel }] });
    void saveRecordingPart(draftOf(session), 0).catch(() => {});
    if (!state.studioMounted) toast.success(`${cleanLabel} en ${formatClock(sec)}`);
  },

  stopAndSave() {
    wantsReconnect = false;
    if (state.reconnecting) updateState({ reconnecting: false });
    if (session) stop(session);
  },

  retrySave() {
    if (state.saving || !pendingSave) return;
    updateState({ saving: true });
    return savePending();
  },
};

if (typeof window !== 'undefined' && isDesktop()) {
  // Once West is calm, so it does not slow down the start.
  window.setTimeout(() => void recoverRecordings(), 6000);
}
