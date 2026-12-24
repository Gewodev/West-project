import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Track } from '../store/AppContext';
import { alignRecordings, describeAudio, type AudioShape } from './audioAlign';
import { keepPlacedLyrics, type LyricLine, type Lyrics } from './lyrics';
import { shiftLines } from './lyricsAlign';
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

const running = new Map<Lyrics, Promise<Lyrics>>();

/** Both lyric views may ask for the same song; the audio is compared once. */
export function placeLyrics(track: Track, lyrics: Lyrics): Promise<Lyrics> {
  let job = running.get(lyrics);
  if (!job) {
    job = placeLyricsOnRecording(track, lyrics, AbortSignal.timeout(45000))
      .then(lines => keepPlacedLyrics(lyrics, lines))
      .finally(() => running.delete(lyrics));
    running.set(lyrics, job);
  }
  return job;
}

/**
 * Moves the lyric timed for the released audio onto the cut that is playing:
 * a video with an intro, an edit without a verse. Null when both are not the
 * same recording or the audio cannot be read; the lyric is then left as it was.
 */
async function placeLyricsOnRecording(track: Track, lyrics: Lyrics, signal: AbortSignal): Promise<LyricLine[] | null> {
  const reference = lyrics.reference;
  if (!reference?.lines.length || !isTauri()) return null;
  const [released, playing] = await Promise.all([publishedAudio(reference.videoId), playingAudio(track)]);
  if (!playing || signal.aborted) return null;
  const releasedShape = await describeBytes(released);
  if (signal.aborted) return null;
  const playingShape = await describeBytes(playing);
  if (signal.aborted) return null;
  const match = await alignRecordings(releasedShape, playingShape);
  if (!match || signal.aborted) return null;
  const present = reference.lines.filter(line => !match.gaps.some(gap => line.time >= gap.from - 0.3 && line.time < gap.to - 0.3));
  const lines = shiftLines(present, match.segments).filter(line => line.time < playingShape.duration);
  return lines.length >= 3 ? lines : null;
}
