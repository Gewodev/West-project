import type { LyricLine } from './lyrics';

type SweepWord = { start: number; end: number; from: number; to: number };
export type DirectWordTiming = { start: number; end: number };

function wordLength(text: string) {
  return Math.max(1, Array.from(text.replace(/[^\p{L}\p{N}]/gu, '')).length);
}

function syllableWeight(word: string): number {
  const cleaned = word.trim();
  if (!cleaned) return 0.4;
  const groups = (cleaned.match(/[aeiouyáéíóúüàèìòùâêîôû]+/gi) || []).length;
  const letters = wordLength(cleaned);
  return Math.max(1, Math.max(groups, Math.ceil(letters / 3)));
}

function estimateWordWeight(word: string): number {
  const letters = wordLength(word);
  const syllables = syllableWeight(word);
  const commaPause = /[,;:]\s*$/.test(word) ? 0.42 : 0;
  const endPause = /[.!?…]["'’)]?\s*$/.test(word) ? 0.72 : 0;
  return Math.max(0.55, Math.sqrt(letters) * 0.44 + syllables * 0.42 + commaPause + endPause);
}

function alignWordsToText(line: LyricLine): Array<{ from: number; to: number; word: NonNullable<LyricLine['words']>[number] }> | null {
  if (!line.words?.length) return null;
  const text = line.text;
  const aligned: Array<{ from: number; to: number; word: NonNullable<LyricLine['words']>[number] }> = [];
  let cursor = 0;
  for (let i = 0; i < line.words.length; i++) {
    const w = line.words[i];
    const core = w.text.trim() || w.text;
    if (!core) continue;
    let at = text.indexOf(w.text, cursor);
    let coreLen = w.text.length;
    if (at < 0) {
      at = text.indexOf(core, cursor);
      coreLen = core.length;
    }
    if (at < 0 || text.slice(cursor, at).trim()) return null;
    const endOfWord = at + coreLen;
    const next = line.words[i + 1];
    const nextCore = next ? (next.text.trim() || next.text) : '';
    let nextAt = next ? text.indexOf(next.text, endOfWord) : -1;
    if (next && nextAt < 0 && nextCore) nextAt = text.indexOf(nextCore, endOfWord);
    const to = nextAt >= 0 && !text.slice(endOfWord, nextAt).trim() ? nextAt : i === line.words.length - 1 ? text.length : endOfWord;
    aligned.push({ from: cursor, to: Math.max(cursor, to), word: w });
    cursor = Math.max(cursor, to);
  }
  if (aligned.length !== line.words.length || cursor < text.length) return null;
  return aligned;
}

export function buildDirectWordTimings(line: LyricLine, nextTime: number): DirectWordTiming[] | null {
  if (!line.words?.length || line.words.some(word => !Number.isFinite(word.time))) return null;
  const lineEnd = typeof line.endTime === 'number' && line.endTime > line.time ? line.endTime : Infinity;
  const boundary = Math.min(lineEnd, nextTime > line.time ? nextTime : Infinity);
  return line.words.map(word => {
    const start = Math.max(line.time, word.time);
    // Some formats provide real starts only. Those tokens highlight at onset.
    const end = Number.isFinite(word.endTime) ? Math.max(start, Math.min(boundary, word.endTime!)) : start;
    return { start, end };
  });
}

export function buildLyricSweep(line: LyricLine, nextTime: number): SweepWord[] {
  const length = Math.max(1, line.text.length);
  const aligned = alignWordsToText(line);
  const intervals = aligned ? buildDirectWordTimings(line, nextTime) : null;
  if (aligned && intervals) {
    return aligned.map(({ from, to }, index) => ({
      ...intervals[index], from: from / length, to: to / length,
    })).sort((a, b) => a.start - b.start);
  }
  return [{ start: line.time, end: line.time, from: 0, to: 1 }];
}

export function lyricSweepProgress(sweep: SweepWord[], seconds: number): number {
  let low = 0;
  let high = sweep.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sweep[mid].start <= seconds) low = mid + 1;
    else high = mid;
  }
  const word = sweep[low - 1];
  if (!word) return 0;
  if (seconds >= word.end) return word.to;
  return word.from + (word.to - word.from) * (seconds - word.start) / (word.end - word.start);
}

/** Bridges duplicate iframe samples without letting lyrics run during buffering. */
export function createLyricMediaClock() {
  let lastSeconds = NaN;
  let sampledAt = 0;
  let advancing = false;
  return (seconds: number, now: number, playing: boolean): number => {
    if (!Number.isFinite(seconds) || seconds < 0) {
      advancing = false;
      return lastSeconds;
    }
    if (!playing || seconds !== lastSeconds) {
      const interval = seconds - lastSeconds;
      advancing = playing && interval > 0 && interval < 0.5;
      lastSeconds = seconds;
      sampledAt = now;
      return seconds;
    }
    return seconds + (advancing ? Math.max(0, Math.min(0.04, (now - sampledAt) / 1000)) : 0);
  };
}

export interface LyricGapState {
  active: boolean;
  beforeIndex: number;
  progress: number;
  kind?: 'intro' | 'interlude' | 'outro';
  remainingSeconds?: number;
}

export interface AcousticGapHint {
  silentOrInstrumentalMs?: number;
  vocalActive?: boolean;
  latchedStart?: number | null;
}

export function estimateLineNaturalDuration(line: LyricLine): number {
  if (line.endTime && line.endTime > line.time) {
    return Math.max(0.4, line.endTime - line.time);
  }
  const words = Array.from(line.text.matchAll(/\S+\s*/g));
  if (!words.length) return 1.6;
  const totalWeight = words.reduce((acc, [w]) => acc + estimateWordWeight(w), 0);
  return Math.max(1.3, Math.min(9.2, totalWeight * 0.36 + 0.35));
}

export function detectLyricGap(
  lines: LyricLine[],
  activeIndex: number,
  seconds: number,
  duration: number,
  acoustic?: AcousticGapHint
): LyricGapState {
  if (!lines.length) return { active: false, beforeIndex: -1, progress: 0 };
  if (activeIndex < 0) {
    const first = lines[0]?.time ?? 0;
    if (first >= 3.0 && seconds >= 0 && seconds < first) {
      return {
        active: true,
        beforeIndex: 0,
        progress: Math.max(0, Math.min(1, seconds / first)),
        kind: 'intro',
        remainingSeconds: Math.max(0, first - seconds),
      };
    }
    return { active: false, beforeIndex: -1, progress: 0 };
  }
  const current = lines[activeIndex];
  if (!current) return { active: false, beforeIndex: -1, progress: 0 };
  const next = lines[activeIndex + 1];

  // 1. Third-party provider with explicit line endTime (Apple TTML, Netease YRC, Kugou KRC, annotated LRC)
  if (current.endTime && current.endTime > current.time) {
    if (next) {
      const gapStart = current.endTime + 0.35;
      const gapSpan = next.time - current.endTime;
      if (gapSpan >= 3.0 && seconds >= gapStart && seconds < next.time && next.time <= (duration || Infinity)) {
        return {
          active: true,
          beforeIndex: activeIndex + 1,
          progress: Math.max(0, Math.min(1, (seconds - gapStart) / Math.max(0.5, next.time - gapStart))),
          kind: 'interlude',
          remainingSeconds: Math.max(0, next.time - seconds),
        };
      }
      return { active: false, beforeIndex: -1, progress: 0 };
    }
    // Instrumental outro after the last sung line
    if (duration > current.endTime + 4.5 && seconds >= current.endTime + 0.5 && seconds < duration) {
      const gapStart = current.endTime + 0.5;
      return {
        active: true,
        beforeIndex: lines.length,
        progress: Math.max(0, Math.min(1, (seconds - gapStart) / Math.max(0.5, duration - gapStart))),
        kind: 'outro',
        remainingSeconds: Math.max(0, duration - seconds),
      };
    }
    return { active: false, beforeIndex: -1, progress: 0 };
  }

  // 2. Hybrid acoustic decibel + natural phrase-duration detection for LRC without explicit endTime
  const estEnd = current.time + estimateLineNaturalDuration(current);
  const nextBoundary = next ? next.time : (duration > current.time ? duration : 0);
  const beforeIdx = next ? activeIndex + 1 : lines.length;
  const kind: 'interlude' | 'outro' = next ? 'interlude' : 'outro';
  if (nextBoundary > current.time && nextBoundary <= (duration || Infinity)) {
    if (
      acoustic?.latchedStart !== null &&
      acoustic?.latchedStart !== undefined &&
      seconds >= acoustic.latchedStart &&
      seconds < nextBoundary
    ) {
      const start = acoustic.latchedStart;
      return {
        active: true,
        beforeIndex: beforeIdx,
        progress: Math.max(0, Math.min(1, (seconds - start) / Math.max(0.5, nextBoundary - start))),
        kind,
        remainingSeconds: Math.max(0, nextBoundary - seconds),
      };
    }

    const nonVocalMs = acoustic?.silentOrInstrumentalMs ?? 0;
    if (
      nonVocalMs >= 1350 &&
      seconds >= current.time + 1.15 &&
      nextBoundary - seconds >= 2.0 &&
      seconds >= Math.min(estEnd - 0.85, current.time + 1.5)
    ) {
      const start = Math.min(seconds, estEnd);
      return {
        active: true,
        beforeIndex: beforeIdx,
        progress: Math.max(0, Math.min(1, (seconds - start) / Math.max(0.5, nextBoundary - start))),
        kind,
        remainingSeconds: Math.max(0, nextBoundary - seconds),
      };
    }

    const minDeterministicGap = next ? 4.5 : 5.5;
    if (nextBoundary - estEnd >= minDeterministicGap && seconds >= estEnd + 0.6 && seconds < nextBoundary) {
      const start = estEnd + 0.6;
      return {
        active: true,
        beforeIndex: beforeIdx,
        progress: Math.max(0, Math.min(1, (seconds - start) / Math.max(0.5, nextBoundary - start))),
        kind,
        remainingSeconds: Math.max(0, nextBoundary - seconds),
      };
    }
  }

  return { active: false, beforeIndex: -1, progress: 0 };
}

/**
 * Computes a bounded automatic intro shift (seconds) from the first sustained vocal onset
 * when master intro silence differs slightly from catalog timestamps, rejecting shifts that violate outro bounds.
 */
export function computeAutoIntroAlignment(firstVocalSeconds: number, lines: LyricLine[], duration: number): number {
  if (!lines.length || !Number.isFinite(firstVocalSeconds) || firstVocalSeconds < 0.4) return 0;
  const firstLyric = lines[0]?.time ?? 0;
  if (firstLyric < 1.5) return 0;
  const delta = firstVocalSeconds - firstLyric;
  // Never shift backwards on early percussion/instrument noise; only compensate extra intro before vocals.
  if (delta < 0.85 || delta > 4.2) return 0;

  const last = lines[lines.length - 1];
  const lastEnd = last.endTime && last.endTime > last.time
    ? last.endTime
    : last.time + estimateLineNaturalDuration(last);
  if (duration > 20 && (lastEnd + delta > duration + 1.8 || lastEnd + delta < duration * 0.50)) {
    return 0;
  }
  return Math.round(delta * 100) / 100;
}
