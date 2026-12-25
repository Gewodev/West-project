import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Track } from '../store/AppContext';
import { alignRecordings, describeAudio, type AudioAlignment, type AudioShape } from './audioAlign';
import { musicConnection } from './musicNetwork';
import { youtubeVideoId } from './youtubeRecording';

/** Enough detail to compare voices and drums, small enough to analyse in under a second. */
const ANALYSIS_RATE = 11025;
const MAX_LOCAL_BYTES = 60 * 1024 * 1024;

async function describeBytes(bytes: ArrayBuffer): Promise<AudioShape> {
  const context = new OfflineAudioContext(1, 1, ANALYSIS_RATE);
  const audio = await context.decodeAudioData(bytes);
  let mono = audio.getChannelData(0);
  if (audio.numberOfChannels > 1) {
    const right = audio.getChannelData(1);
    mono = mono.map((value, index) => (value + right[index]) / 2);
  }
  return describeAudio(mono, audio.sampleRate);
}

async function publishedAudio(videoId: string): Promise<ArrayBuffer> {
  const { mode, proxyUrl } = musicConnection.getTransportOptions();
  return invoke<ArrayBuffer>('read_comparison_audio', { videoId, proxyMode: mode, proxyUrl: mode === 'custom' ? proxyUrl : undefined });
}

async function playingAudio(track: Track): Promise<ArrayBuffer | null> {
  const path = track.localAudioPath || (track.source === 'local' ? track.url || '' : '');
  if (path && !/^(?:https?|blob|asset):/i.test(path)) {
    const { readFile, stat } = await import('@tauri-apps/plugin-fs');
    if ((await stat(path)).size > MAX_LOCAL_BYTES) return null;
    const bytes = await readFile(path);
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  const id = youtubeVideoId(track);
  return id ? publishedAudio(id) : null;
}

/**
 * Listens to the song and to the released recording and says how one maps onto
 * the other. Null when they are not the same recording or one cannot be read.
 */
export async function compareWithPublished(track: Track, videoId: string, signal: AbortSignal): Promise<(AudioAlignment & { duration: number }) | null> {
  if (!isTauri()) return null;
  const [released, playing] = await Promise.all([publishedAudio(videoId), playingAudio(track)]);
  if (!playing || signal.aborted) return null;
  const releasedShape = await describeBytes(released);
  if (signal.aborted) return null;
  const playingShape = await describeBytes(playing);
  if (signal.aborted) return null;
  const match = await alignRecordings(releasedShape, playingShape);
  return match && !signal.aborted ? { ...match, duration: playingShape.duration } : null;
}
