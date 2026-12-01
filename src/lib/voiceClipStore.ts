import { createStore, get, promisifyRequest } from 'idb-keyval';
import type { AudioBookmark, SpeechRegion, TranscriptSegment } from './audioRecorderEngine';

export interface VoiceClipMeta {
  id: string;
  title: string;
  createdAt: string;
  durationSec: number;
  transcriptText?: string;
  transcriptSegments?: TranscriptSegment[];
  transcriptUpdatedAt?: string;
  transcriptLanguage?: string;
  transcriptEngine?: string;
  waveformPeaks?: number[];
  waveformMaxPeaks?: number[];
  speechRegions?: SpeechRegion[];
  bookmarks?: AudioBookmark[];
}

type LegacyClip = VoiceClipMeta & { dataUrl: string };
const legacyKey = 'west_voice_clips_v1';
const indexKey = 'west_voice_clip_index_v2';
const audioKey = (id: string) => 'west_voice_clip_audio_v2:' + id;
const storage = createStore('keyval-store', 'keyval');

function withIndex(update?: (index: VoiceClipMeta[], store: IDBObjectStore) => VoiceClipMeta[]): Promise<VoiceClipMeta[]> {
  return storage('readwrite', store => {
    const done = promisifyRequest(store.transaction);
    let result: VoiceClipMeta[] = [];
    const apply = (index: VoiceClipMeta[]) => {
      result = update ? update(index, store) : index;
      if (result !== index) store.put(result, indexKey);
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
    return done.then(() => result);
  });
}

export const loadVoiceClips = () => withIndex();
export const loadVoiceClipAudio = (id: string) => get<string>(audioKey(id), storage);
export const updateVoiceClips = (update: (index: VoiceClipMeta[]) => VoiceClipMeta[]) => withIndex(update);

export function saveVoiceClip(clip: VoiceClipMeta, dataUrl: string) {
  return withIndex((index, store) => {
    store.put(dataUrl, audioKey(clip.id));
    return [clip, ...index.filter(item => item.id !== clip.id)];
  });
}

export function deleteVoiceClip(id: string) {
  return withIndex((index, store) => {
    store.delete(audioKey(id));
    return index.filter(clip => clip.id !== id);
  });
}

export function purgeVoiceClips(): Promise<void> {
  return withIndex((index, store) => {
    for (const clip of index) store.delete(audioKey(clip.id));
    return [];
  }).then(() => undefined);
}
