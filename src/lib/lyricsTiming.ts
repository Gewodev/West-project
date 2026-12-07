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

/** Exact per-token [start, end] intervals when provider supplies authentic word-level timestamps. */
export function buildDirectWordTimings(line: LyricLine, nextTime: number): DirectWordTiming[] | null {
  if (!line.words?.length) return null;
  const explicitEnd = line.endTime && line.endTime > line.time ? line.endTime : undefined;
  const boundary = Math.min(explicitEnd ?? Infinity, nextTime > line.time ? nextTime : Infinity);
  const words = line.words;
  const out: DirectWordTiming[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const start = Math.max(line.time, word.time);
    let nextNonBg: (typeof words)[number] | undefined;
    for (let j = i + 1; j < words.length; j++) {
      if (!words[j].isBackground || words[i].isBackground) {
        nextNonBg = words[j];
        break;
      }
    }
    let end: number;
    if (typeof word.endTime === 'number' && Number.isFinite(word.endTime) && word.endTime > start) {
      const nextLimit = nextNonBg?.time && nextNonBg.time > start && word.endTime > nextNonBg.time + 0.12
        ? nextNonBg.time + 0.08
        : word.endTime;
      end = Math.min(boundary, nextLimit);
    } else {
      const dur = Math.min(1.4, 0.24 + wordLength(word.text) * 0.082);
      const nextFloor = nextNonBg?.time && nextNonBg.time > start ? nextNonBg.time : undefined;
      end = Math.min(boundary, nextFloor ?? explicitEnd ?? Infinity, !nextNonBg && explicitEnd ? Infinity : start + dur);
    }
    out.push({ start, end: Math.max(start + 0.06, end) });
  }
  return out;
}

export function buildLyricSweep(line: LyricLine, nextTime: number): SweepWord[] {
  const text = line.text;
  const length = Math.max(1, text.length);
  const explicitEnd = line.endTime && line.endTime > line.time ? line.endTime : undefined;
  const boundary = Math.min(explicitEnd ?? Infinity, nextTime > line.time ? nextTime : Infinity);
  const aligned = alignWordsToText(line);
  if (aligned) {
    const timings: SweepWord[] = [];
    for (let index = 0; index < aligned.length; index++) {
      const { from, to, word } = aligned[index];
      const start = Math.max(line.time, word.time);
      const next = aligned[index + 1]?.word;
      let end: number;
      if (typeof word.endTime === 'number' && Number.isFinite(word.endTime) && word.endTime > start) {
        const nextLimit = next?.time && word.endTime > next.time ? next.time : word.endTime;
        end = Math.min(boundary, nextLimit);
      } else {
        const duration = Math.min(1.4, 0.3 + wordLength(word.text) * 0.085);
        end = Math.min(boundary, next?.time ?? explicitEnd ?? Infinity,
          !next && explicitEnd ? Infinity : start + duration);
      }
      timings.push({ start, end: Math.max(start, end), from: from / length, to: to / length });
    }
    if (timings.length) return timings;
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
