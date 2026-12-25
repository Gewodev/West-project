import { createStore, promisifyRequest } from 'idb-keyval';
import type { AudioBookmark, SpeechRegion, TranscriptSegment } from './audioRecorderEngine';

export interface VoiceTranscriptSummary {
  words: number;
  /** Second of the recording up to which there is text. */
  untilSec: number;
  complete: boolean;
  engine: string;
  updatedAt: string;
}

export interface VoiceClipMeta {
  id: string;
  title: string;
  createdAt: string;
  durationSec: number;
  bookmarks?: AudioBookmark[];
  waveformPeaks?: number[];
  /** 2: the peaks cover the whole recording. Earlier versions kept only its end. */
  waveformVersion?: number;
  transcript?: VoiceTranscriptSummary;
  // Recordings made before 6.56 carry the text here. It moves to its own record when it changes.
  transcriptText?: string;
  transcriptSegments?: TranscriptSegment[];
  transcriptUpdatedAt?: string;
  transcriptLanguage?: string;
  transcriptEngine?: string;
  waveformMaxPeaks?: number[];
  speechRegions?: SpeechRegion[];
}

type LegacyClip = VoiceClipMeta & { dataUrl: string };
const legacyKey = 'west_voice_clips_v1';
const indexKey = 'west_voice_clip_index_v2';
const audioKey = (id: string) => 'west_voice_clip_audio_v2:' + id;
const transcriptKey = (id: string) => 'west_voice_clip_transcript_v1:' + id;
const storage = createStore('keyval-store', 'keyval');

const listeners = new Set<(index: VoiceClipMeta[]) => void>();
/** Runs after every change, with the recordings as they were saved. */
export function subscribeVoiceClips(listener: (index: VoiceClipMeta[]) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function withIndex(update?: (index: VoiceClipMeta[], store: IDBObjectStore) => VoiceClipMeta[]): Promise<VoiceClipMeta[]> {
  return storage('readwrite', store => {
    const done = promisifyRequest(store.transaction);
    let result: VoiceClipMeta[] = [];
    let changed = false;
    const apply = (index: VoiceClipMeta[]) => {
      result = update ? update(index, store) : index;
      changed = result !== index;
      if (changed) store.put(result, indexKey);
    };
    const indexRequest = store.get(indexKey);
    indexRequest.onsuccess = () => {
      if (Array.isArray(indexRequest.result)) {
        apply(indexRequest.result);
        return;
      }
      const legacy = store.get(legacyKey);
      legacy.onsuccess = () => {
        const index: VoiceClipMeta[] = [];
        const seen = new Set<string>();
        const clips: LegacyClip[] = Array.isArray(legacy.result) ? legacy.result : [];
        for (const clip of clips) {
          if (!clip || typeof clip.id !== 'string' || !clip.id || !clip.dataUrl || typeof clip.dataUrl !== 'string' || seen.has(clip.id)) continue;
          seen.add(clip.id);
          const { dataUrl, ...meta } = clip;
          index.push({
            ...meta,
            title: typeof meta.title === 'string' && meta.title.trim() ? meta.title : 'Grabación',
            createdAt: typeof meta.createdAt === 'string' ? meta.createdAt : new Date().toISOString(),
            durationSec: Number(meta.durationSec) > 0 && Number.isFinite(Number(meta.durationSec)) ? Number(meta.durationSec) : 1,
          });
          store.put(dataUrl, audioKey(meta.id));
        }
        store.put(index, indexKey);
        store.delete(legacyKey);
        apply(index);
      };
    };
    return done.then(() => {
      if (changed) for (const listener of listeners) listener(result);
      return result;
    });
  });
}

function read<T>(key: string): Promise<T | undefined> {
  return storage('readonly', store => promisifyRequest<T | undefined>(store.get(key)));
}

/** Recordings made before 6.56 were saved as text. */
function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  const type = dataUrl.slice(5, dataUrl.indexOf(';')) || 'audio/webm';
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

export const loadVoiceClips = () => withIndex();
export const updateVoiceClips = (update: (index: VoiceClipMeta[]) => VoiceClipMeta[]) => withIndex(update);

export async function loadVoiceClipAudio(id: string): Promise<Blob | undefined> {
  const audio = await read<Blob | string>(audioKey(id));
  return typeof audio === 'string' ? dataUrlToBlob(audio) : audio;
}

export function saveVoiceClip(clip: VoiceClipMeta, audio: Blob) {
  return withIndex((index, store) => {
    store.put(audio, audioKey(clip.id));
    return [clip, ...index.filter(item => item.id !== clip.id)];
  });
}

export function patchVoiceClip(id: string, patch: Partial<VoiceClipMeta>) {
  return withIndex(index => index.some(clip => clip.id === id)
    ? index.map(clip => (clip.id === id ? { ...clip, ...patch } : clip))
    : index);
}

/** Built on the marks the clip has when it is saved, so two quick ones both stay. */
export function addClipBookmark(id: string, sec: number) {
  return withIndex(index => index.map(clip => {
    if (clip.id !== id) return clip;
    const bookmarks = clip.bookmarks ?? [];
    const mark = { id: `bm-${Date.now()}-${bookmarks.length}`, sec, label: `Marca ${bookmarks.length + 1}` };
    return { ...clip, bookmarks: [...bookmarks, mark].sort((a, b) => a.sec - b.sec) };
  }));
}

export function deleteVoiceClip(id: string) {
  return withIndex((index, store) => {
    store.delete(audioKey(id));
    store.delete(transcriptKey(id));
    return index.filter(clip => clip.id !== id);
  });
}

export function hasTranscript(clip: VoiceClipMeta): boolean {
  return Boolean(clip.transcript?.words || clip.transcriptSegments?.length || clip.transcriptText?.trim());
}

export async function loadVoiceTranscript(clip: VoiceClipMeta): Promise<TranscriptSegment[]> {
  const saved = await read<TranscriptSegment[]>(transcriptKey(clip.id));
  if (Array.isArray(saved)) return saved;
  if (clip.transcriptSegments?.length) return clip.transcriptSegments;
  const text = clip.transcriptText?.trim();
  return text ? [{ startSec: 0, endSec: clip.durationSec, text }] : [];
}

/** Keeps the text apart from the list, so a long class does not slow down every other change. */
export function saveVoiceTranscript(id: string, segments: TranscriptSegment[], summary: Omit<VoiceTranscriptSummary, 'words' | 'updatedAt'>) {
  return withIndex((index, store) => {
    // The recording may have been deleted while it was being transcribed.
    if (!index.some(clip => clip.id === id)) return index;
    store.put(segments, transcriptKey(id));
    const words = segments.reduce((total, segment) => total + segment.text.split(/\s+/).filter(Boolean).length, 0);
    return index.map(clip => {
      if (clip.id !== id) return clip;
      const { transcriptText: _text, transcriptSegments: _segments, transcriptUpdatedAt: _at, transcriptEngine: _engine, transcriptLanguage: _language, ...rest } = clip;
      return { ...rest, transcript: { ...summary, words, updatedAt: new Date().toISOString() } };
    });
  });
}

export function purgeVoiceClips(): Promise<void> {
  return withIndex((index, store) => {
    for (const clip of index) {
      store.delete(audioKey(clip.id));
      store.delete(transcriptKey(clip.id));
    }
    return [];
  }).then(async () => {
    for (const draft of await loadRecordingDrafts()) await deleteRecordingDraft(draft.id);
  });
}

// ── Recording in progress ────────────────────────────────────────────────
// Every few seconds of audio are written as they arrive. If West or the
// computer closes in the middle of a class, the next start puts them together.

export interface RecordingDraft {
  id: string;
  title: string;
  startedAt: string;
  mimeType: string;
  durationSec: number;
  peaks: number[];
  bookmarks: AudioBookmark[];
}

const drafts = createStore('west-recorder-drafts', 'parts');
const partsOf = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);

export function saveRecordingPart(draft: RecordingDraft, position: number, part?: Blob): Promise<void> {
  return drafts('readwrite', store => {
    store.put(draft, draft.id);
    if (part) store.put(part, [draft.id, position]);
    return promisifyRequest(store.transaction);
  });
}

export async function loadRecordingDrafts(): Promise<RecordingDraft[]> {
  // Drafts are named by text and their parts by a pair, so this range leaves the audio out.
  return drafts('readonly', store => promisifyRequest<RecordingDraft[]>(store.getAll(IDBKeyRange.bound('', '\uffff'))));
}

export async function loadRecordingDraftAudio(draft: RecordingDraft): Promise<Blob> {
  const parts = await drafts('readonly', store => promisifyRequest<Blob[]>(store.getAll(partsOf(draft.id))));
  return new Blob(parts, { type: draft.mimeType });
}

export function deleteRecordingDraft(id: string): Promise<void> {
  return drafts('readwrite', store => {
    store.delete(id);
    store.delete(partsOf(id));
    return promisifyRequest(store.transaction);
  });
}
