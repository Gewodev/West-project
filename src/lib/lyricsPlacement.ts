import type { Track } from '../store/AppContext';
import { keepPlacedLyrics, type LyricLine, type Lyrics } from './lyrics';
import { shiftLines } from './lyricsAlign';
import { compareWithPublished } from './recordingAudio';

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
  if (!reference?.lines.length) return null;
  const match = await compareWithPublished(track, reference.videoId, signal);
  if (!match) return null;
  const present = reference.lines.filter(line => !match.gaps.some(gap => line.time >= gap.from - 0.3 && line.time < gap.to - 0.3));
  const lines = shiftLines(present, match.segments).filter(line => line.time < match.duration);
  return lines.length >= 3 ? lines : null;
}
