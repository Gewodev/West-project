import type { LyricLine } from './lyrics';

type SweepWord = { start: number; end: number; from: number; to: number };

function wordLength(text: string) {
  return Math.max(1, Array.from(text.replace(/[^\p{L}\p{N}]/gu, '')).length);
}

function estimateWordWeight(word: string): number {
  const letters = wordLength(word);
  const vowels = (word.match(/[aeiouyáéíóúü]+/gi) || []).length;
  const punctPause = /[,.!?;:…]["'’)]?\s*$/.test(word) ? 0.58 : 0;
  return Math.max(0.65, Math.sqrt(letters) * 0.6 + Math.sqrt(Math.max(1, vowels)) * 0.58 + punctPause);
}

export function buildLyricSweep(line: LyricLine, nextTime: number): SweepWord[] {
  const text = line.text;
  const length = Math.max(1, text.length);
  const explicitEnd = line.endTime && line.endTime > line.time ? line.endTime : undefined;
  const boundary = Math.min(explicitEnd ?? Infinity, nextTime > line.time ? nextTime : Infinity);
  if (line.words?.length) {
    const timings: SweepWord[] = [];
    let cursor = 0;
    for (const [index, word] of line.words.entries()) {
      const at = text.indexOf(word.text, cursor);
      if (at < 0 || text.slice(cursor, at).trim()) break;
      const start = Math.max(line.time, word.time);
      const next = line.words[index + 1];
      let end: number;
      if (typeof word.endTime === 'number' && Number.isFinite(word.endTime) && word.endTime > start) {
        const nextLimit = next?.time && word.endTime > next.time ? next.time : word.endTime;
        end = Math.min(boundary, nextLimit);
      } else {
        const duration = Math.min(1.4, 0.3 + wordLength(word.text) * 0.085);
        end = Math.min(boundary, next?.time ?? explicitEnd ?? Infinity,
          !next && explicitEnd ? Infinity : start + duration);
      }
      const endOfWord = at + word.text.length;
      const nextAt = next ? text.indexOf(next.text, endOfWord) : -1;
      const to = nextAt >= 0 && !text.slice(endOfWord, nextAt).trim() ? nextAt : endOfWord;
      timings.push({ start, end: Math.max(start, end), from: cursor / length, to: to / length });
      cursor = to;
    }
    if (timings.length === line.words.length && cursor === text.length) return timings;
  }

  const words = Array.from(text.matchAll(/\S+\s*/g));
  const weights = words.map(([word]) => estimateWordWeight(word));
  const totalWeight = weights.reduce((total, weight) => total + weight, 0) || 1;
  const naturalDuration = Math.max(0.55, totalWeight * 0.34 + 0.18);
  const end = explicitEnd ? boundary : Math.min(boundary, line.time + naturalDuration);
  const span = Math.max(0.01, end - line.time);
  let start = line.time;
  return words.map((word, index) => {
    const next = index === words.length - 1 ? end : start + span * weights[index] / totalWeight;
    const from = (word.index ?? 0) / length;
    const to = ((word.index ?? 0) + word[0].length) / length;
    const segment = { start, end: next, from, to };
    start = next;
    return segment;
  });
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

export interface LyricGapState {
  active: boolean;
  beforeIndex: number;
  progress: number;
}

export function detectLyricGap(lines: LyricLine[], activeIndex: number, seconds: number, duration: number): LyricGapState {
  if (!lines.length) return { active: false, beforeIndex: -1, progress: 0 };
  if (activeIndex < 0) {
    const first = lines[0]?.time ?? 0;
    if (first >= 3.2 && seconds >= 0 && seconds < first) {
      return { active: true, beforeIndex: 0, progress: Math.max(0, Math.min(1, seconds / first)) };
    }
    return { active: false, beforeIndex: -1, progress: 0 };
  }
  const current = lines[activeIndex];
  const next = lines[activeIndex + 1];
  if (!current?.endTime || !next) return { active: false, beforeIndex: -1, progress: 0 };
  const gapStart = current.endTime + 0.45;
  const gapSpan = next.time - current.endTime;
  if (gapSpan >= 3.6 && seconds >= gapStart && seconds < next.time && next.time <= (duration || Infinity)) {
    return {
      active: true,
      beforeIndex: activeIndex + 1,
      progress: Math.max(0, Math.min(1, (seconds - gapStart) / Math.max(0.5, next.time - gapStart))),
    };
  }
  return { active: false, beforeIndex: -1, progress: 0 };
}
