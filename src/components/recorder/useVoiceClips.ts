import { useCallback, useEffect, useMemo, useState } from 'react';
import { recoverRecordings } from '../../lib/recorderSessionStore';
import { loadVoiceClips, loadVoiceTranscript, saveVoiceClip, subscribeVoiceClips, type VoiceClipMeta } from '../../lib/voiceClipStore';

export function useVoiceClips() {
  const [clips, setClips] = useState<VoiceClipMeta[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    loadVoiceClips().then(setClips, () => setFailed(true));
  }, []);
  useEffect(() => {
    const stop = subscribeVoiceClips(setClips);
    load();
    void recoverRecordings();
    return stop;
  }, [load]);
  const newestFirst = useMemo(() => clips && [...clips].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [clips]);
  return { clips: newestFirst, failed, retry: load };
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const texts = new Map<string, { version?: string; text: string }>();

/** Recordings whose name or transcript has the words. null while there is nothing to search. */
export function useClipSearch(clips: VoiceClipMeta[] | null, query: string): VoiceClipMeta[] | null {
  const [found, setFound] = useState<VoiceClipMeta[] | null>(null);
  const wanted = plain(query.trim());
  useEffect(() => {
    if (!wanted || !clips) return setFound(null);
    let current = true;
    const timer = window.setTimeout(async () => {
      const result: VoiceClipMeta[] = [];
      for (const clip of clips) {
        if (!current) return;
        if (plain(clip.title).includes(wanted)) { result.push(clip); continue; }
        const version = clip.transcript?.updatedAt;
        let entry = texts.get(clip.id);
        if (!entry || entry.version !== version) {
          const segments = await loadVoiceTranscript(clip).catch(() => []);
          entry = { version, text: plain(segments.map(segment => segment.text).join(' ')) };
          texts.set(clip.id, entry);
        }
        if (entry.text.includes(wanted)) result.push(clip);
      }
      if (current) setFound(result);
    }, 180);
    return () => { current = false; window.clearTimeout(timer); };
  }, [clips, wanted]);
  return wanted ? found : null;
}

/** Adds an audio or video that was recorded elsewhere. */
export async function importAudio(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const durationSec = await new Promise<number>((resolve, reject) => {
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.onerror = () => reject(new Error('unsupported'));
      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration)) return resolve(audio.duration);
        audio.ondurationchange = () => { if (Number.isFinite(audio.duration)) resolve(audio.duration); };
        audio.currentTime = Number.MAX_SAFE_INTEGER;
      };
      audio.src = url;
    });
    const id = 'voice-' + crypto.randomUUID();
    await saveVoiceClip({
      id, title: file.name.replace(/\.[^.]+$/, '') || 'Audio', createdAt: new Date(file.lastModified || Date.now()).toISOString(),
      durationSec: Math.max(1, Math.round(durationSec)), bookmarks: [],
    }, file.slice(0, file.size, file.type || 'audio/mpeg'));
    return id;
  } finally {
    URL.revokeObjectURL(url);
  }
}
