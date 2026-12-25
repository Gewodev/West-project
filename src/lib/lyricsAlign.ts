import type { LyricLine } from './lyrics';

/**
 * Compares lyric timelines by their words, not by their line numbers, so two
 * providers that split verses differently can still be measured against each
 * other. Everything here is pure and synchronous.
 */

export type OffsetSegment = { from: number; offset: number };

export type TimelineComparison = {
  /** Seconds to add to `base` so it matches `other`. */
  offset: number;
  /** Typical disagreement left after applying the segments. */
  spread: number;
  /** Share of the shorter lyric whose words appear in the same order. */
  textMatch: number;
  /** The same, but a lyric with missing verses loses points. */
  completeness: number;
  /** Verses with a known start in both timelines. */
  points: number;
  segments: OffsetSegment[];
};

type Token = { key: string; time?: number; end?: number; start: boolean; line: number };

const MAX_TOKENS = 1400;

const wordKey = (word: string) =>
  word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Providers time either whole words or syllables; rebuild whole words. */
export function lyricTokens(lines: LyricLine[]): Token[] {
  const tokens: Token[] = [];
  for (let line = 0; line < lines.length && tokens.length < MAX_TOKENS; line++) {
    const entry = lines[line];
    let first = true;
    const push = (text: string, time?: number, end?: number) => {
      const key = wordKey(text);
      if (!key) return;
      tokens.push({ key, time: first ? time ?? entry.time : time, end, start: first, line });
      first = false;
    };
    if (entry.words?.length) {
      const syllables = entry.words.some(word => /\s$/.test(word.text));
      let text = '';
      let time: number | undefined;
      for (const word of entry.words) {
        if (time === undefined) time = word.time;
        text += word.text;
        if (!syllables || /\s$/.test(word.text)) {
          for (const [index, part] of text.trim().split(/\s+/).entries()) push(part, index ? undefined : time, word.endTime);
          text = '';
          time = undefined;
        }
      }
      if (text.trim()) for (const [index, part] of text.trim().split(/\s+/).entries()) push(part, index ? undefined : time);
    } else {
      for (const [index, part] of entry.text.split(/\s+/).entries()) push(part, index ? undefined : entry.time);
    }
  }
  return tokens;
}

/** Longest common subsequence; returns matched index pairs in order. */
function matchTokens(a: Token[], b: Token[]): Array<[number, number]> {
  const rows = a.length;
  const cols = b.length;
  if (!rows || !cols) return [];
  const width = cols + 1;
  const table = new Uint16Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      table[i * width + j] = a[i].key === b[j].key
        ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (a[i].key === b[j].key) {
      pairs.push([i++, j++]);
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++;
    else j++;
  }
  return pairs;
}

const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((x, y) => x - y);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const percentile = (values: number[], share: number) => {
  if (!values.length) return Infinity;
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
};

/** Splits the song where the difference jumps: another cut, a removed bridge, an added scene. */
function offsetSegments(points: Array<{ time: number; delta: number }>): OffsetSegment[] {
  if (!points.length) return [];
  const smooth = points.map((_, index) =>
    median(points.slice(Math.max(0, index - 3), index + 4).map(point => point.delta))
  );
  const groups: Array<{ start: number; end: number }> = [{ start: 0, end: 0 }];
  for (let index = 1; index < points.length; index++) {
    const group = groups[groups.length - 1];
    const level = median(smooth.slice(group.start, group.end + 1));
    const ahead = median(smooth.slice(index, index + 4));
    if (Math.abs(ahead - level) > 0.9 && Math.abs(smooth[index] - level) > 0.6) groups.push({ start: index, end: index });
    else group.end = index;
  }
  const solid = groups.filter(group => group.end - group.start >= 3);
  if (!solid.length) return [{ from: -Infinity, offset: median(points.map(point => point.delta)) }];
  return solid.map((group, index) => ({
    from: index ? points[group.start].time - 0.05 : -Infinity,
    offset: median(points.slice(group.start, group.end + 1).map(point => point.delta)),
  }));
}

export function offsetAt(segments: OffsetSegment[], time: number): number {
  let value = segments[0]?.offset ?? 0;
  for (const segment of segments) {
    if (segment.from > time) break;
    value = segment.offset;
  }
  return value;
}

export const hasWords = (lines: LyricLine[]) =>
  lines.filter(line => (line.words?.length || 0) >= 2).length >= Math.max(2, lines.length * 0.4);

/** Measures how `other` differs in time from `base`. */
export function compareTimelines(base: LyricLine[], other: LyricLine[]): TimelineComparison {
  const a = lyricTokens(base);
  const b = lyricTokens(other);
  const pairs = matchTokens(a, b);
  const matched = new Set(pairs.map(([i, j]) => `${i}:${j}`));
  const points: Array<{ time: number; delta: number }> = [];
  for (const [i, j] of pairs) {
    const from = a[i];
    const to = b[j];
    if (from.time === undefined || to.time === undefined || (!from.start && !to.start)) continue;
    // A lone matching "que" or "yeah" says nothing; its neighbour must match too.
    const alone = !matched.has(`${i + 1}:${j + 1}`) && !matched.has(`${i - 1}:${j - 1}`);
    if (alone && !(from.start && to.start && a[i + 1]?.line !== from.line && b[j + 1]?.line !== to.line)) continue;
    points.push({ time: from.time, delta: to.time - from.time });
  }
  const segments = offsetSegments(points);
  const residuals = points.map(point => Math.abs(point.delta - offsetAt(segments, point.time)));
  return {
    offset: median(points.map(point => point.delta)),
    spread: percentile(residuals, 0.6),
    textMatch: pairs.length / Math.max(1, Math.min(a.length, b.length)),
    completeness: (2 * pairs.length) / Math.max(1, a.length + b.length),
    points: points.length,
    segments,
  };
}

export function shiftLines(lines: LyricLine[], segments: OffsetSegment[]): LyricLine[] {
  if (!segments.length || segments.every(segment => Math.abs(segment.offset) < 0.005)) return lines;
  const round = (value: number) => Math.max(0, Math.round(value * 1000) / 1000);
  return lines
    .map(line => {
      const offset = offsetAt(segments, line.time);
      return {
        ...line,
        time: round(line.time + offset),
        ...(line.endTime !== undefined ? { endTime: round(line.endTime + offset) } : {}),
        ...(line.words
          ? {
              words: line.words.map(word => ({
                ...word,
                time: round(word.time + offset),
                ...(word.endTime !== undefined ? { endTime: round(word.endTime + offset) } : {}),
              })),
            }
          : {}),
      };
    })
    .sort((x, y) => x.time - y.time);
}

/**
 * Gives word-by-word timing to verses that only have a start time, taking it
 * from another provider. The words shown stay the ones of `lines`.
 */
export function graftWords(lines: LyricLine[], source: LyricLine[]): LyricLine[] {
  if (!hasWords(source)) return lines;
  const comparison = compareTimelines(lines, source);
  if (comparison.points < 6 || comparison.textMatch < 0.8 || comparison.spread > 0.45) return lines;
  const base = lyricTokens(lines);
  const other = lyricTokens(source);
  const timing = new Map<number, { time: number; end?: number }>();
  for (const [i, j] of matchTokens(base, other)) {
    const time = other[j].time;
    if (time === undefined) continue;
    const offset = offsetAt(comparison.segments, base[i].time ?? lines[base[i].line].time);
    timing.set(i, { time: time - offset, end: other[j].end === undefined ? undefined : other[j].end! - offset });
  }
  const byLine = new Map<number, number[]>();
  base.forEach((token, index) => byLine.set(token.line, [...(byLine.get(token.line) || []), index]));
  return lines.map((line, index) => {
    if (line.words?.length) return line;
    const own = byLine.get(index) || [];
    const parts = line.text.split(/\s+/).filter(part => wordKey(part));
    const limit = lines[index + 1]?.time ?? line.endTime ?? Infinity;
    const inside = (time: number) => time >= line.time - 0.45 && time <= limit + 0.2;
    const known = own.map(token => timing.get(token)).map(value => (value && inside(value.time) ? value : undefined));
    if (parts.length !== own.length || own.length < 2 || known.filter(Boolean).length < own.length * 0.7) return line;
    const starts = known.map(value => value?.time);
    for (let at = 0; at < starts.length; at++) {
      if (starts[at] !== undefined) continue;
      let next = at;
      while (next < starts.length && starts[next] === undefined) next++;
      const from = at ? starts[at - 1]! : line.time;
      const to = next < starts.length ? starts[next]! : Math.min(limit, from + (next - at + 1) * 0.32);
      const steps = next - at + (at ? 1 : 0);
      for (let fill = at; fill < next; fill++) starts[fill] = from + ((to - from) * (fill - at + (at ? 1 : 0))) / Math.max(1, steps);
    }
    for (let at = 1; at < starts.length; at++) if (starts[at]! < starts[at - 1]! - 0.02) return line;
    const round = (value: number) => Math.max(0, Math.round(value * 1000) / 1000);
    const words = parts.map((part, at) => {
      const start = starts[at]!;
      const following = at + 1 < starts.length ? starts[at + 1]! : Math.min(limit, line.endTime ?? Infinity, start + 1.6);
      const end = Math.max(start + 0.06, Math.min(known[at]?.end ?? following, following));
      return { time: round(start), endTime: round(end), text: at + 1 < parts.length ? `${part} ` : part };
    });
    return { ...line, time: Math.min(line.time, words[0].time), words };
  });
}

export type TimedCandidate = {
  /** Provider that produced the timing; copies of one provider share one vote. */
  origin: 'youtube' | 'apple' | 'musixmatch' | 'lrclib' | 'netease' | 'kugou';
  lines: LyricLine[];
  /** Length of the recording these times were made for. */
  duration: number;
  /** Times published for this very recording, not for one with the same name. */
  exact?: boolean;
};

export type TimingChoice<T extends TimedCandidate> = {
  candidate: T;
  lines: LyricLine[];
  /** 0 when nothing confirms the timing for this recording. */
  confidence: number;
  shifted: number;
};

function timingWeight(candidate: TimedCandidate, duration: number): number {
  if (candidate.exact) return 1.5;
  if (!duration || !candidate.duration) return 0;
  const difference = Math.abs(candidate.duration - duration);
  const near = difference <= 1.3 ? 1 : difference <= 2.2 ? 0.4 : 0;
  // Apple times each syllable against the released master. LRCLIB lengths are
  // typed by listeners, and Kugou and NetEase text is often machine-timed.
  const trust = { apple: 2.2, youtube: 1.3, musixmatch: 0.9, lrclib: 0.5, netease: 0.5, kugou: 0.35 }[candidate.origin];
  return near * trust;
}

const VOTE_CAP: Record<TimedCandidate['origin'], number> = { apple: 2.2, youtube: 1.5, musixmatch: 1, lrclib: 1.1, netease: 0.6, kugou: 0.4 };
const TEXT_RANK: Record<TimedCandidate['origin'], number> = { apple: 40, youtube: 36, musixmatch: 34, lrclib: 30, netease: 10, kugou: 6 };

/**
 * Chooses the lyric with the best text and detail, then places it where the
 * independent providers agree this recording is being sung.
 */
export function chooseTimedLyrics<T extends TimedCandidate>(candidates: T[], duration: number): TimingChoice<T> | null {
  // Strongest first: when two timelines are identical, the original keeps the vote.
  const pool = candidates
    .filter(candidate => candidate.lines.length >= 2)
    .sort((a, b) => timingWeight(b, duration) - timingWeight(a, duration))
    .slice(0, 14);
  if (!pool.length) return null;
  const weights = pool.map(candidate => timingWeight(candidate, duration));
  const compared = new Map<string, TimelineComparison>();
  const compare = (from: number, to: number) => {
    const key = `${from}:${to}`;
    let value = compared.get(key);
    if (!value) {
      value = compareTimelines(pool[from].lines, pool[to].lines);
      compared.set(key, value);
    }
    return value;
  };

  const ranked = pool
    .map((candidate, index) => {
      // Text shared with other providers is right; text nobody else has is another song or a bad transcription.
      const peers = pool.map((other, peer) => (peer === index || other.origin === candidate.origin ? -1 : compare(index, peer).completeness)).filter(value => value >= 0);
      const agreement = peers.length ? median(peers) : 0.75;
      const detail = hasWords(candidate.lines) ? 22 : 0;
      const difference = duration && candidate.duration ? Math.abs(candidate.duration - duration) : 6;
      const closeness = candidate.exact ? 12 : Math.max(-6, 10 - difference * 3);
      return { index, agreement, score: TEXT_RANK[candidate.origin] + detail + closeness + (agreement - 0.75) * 70 };
    })
    .filter(entry => entry.agreement >= 0.45)
    .sort((x, y) => y.score - x.score);

  for (const { index } of ranked) {
    const candidate = pool[index];
    const own = weights[index];
    type Vote = { offset: number; weight: number; origin: TimedCandidate['origin']; segments: OffsetSegment[]; peer: number };
    const votes: Vote[] = own > 0 ? [{ offset: 0, weight: own, origin: candidate.origin, segments: [{ from: -Infinity, offset: 0 }], peer: index }] : [];
    pool.forEach((other, peer) => {
      if (peer === index || !weights[peer]) return;
      const result = compare(index, peer);
      if (result.points < 5 || result.textMatch < 0.55 || result.spread > 0.9) return;
      // LRCLIB is full of re-uploads. An identical timeline is not a second opinion.
      const copy = votes.some(vote => {
        const pair = compare(vote.peer, peer);
        return Math.abs(pair.offset) < 0.03 && pair.spread < 0.03;
      });
      if (copy) return;
      const weight = weights[peer] * (result.spread <= 0.35 ? 1 : 0.6);
      votes.push({ offset: result.offset, weight, origin: other.origin, segments: result.segments, peer });
    });
    if (!votes.length) continue;

    let best = { weight: 0, members: [] as Vote[] };
    for (const center of votes) {
      const members = votes.filter(vote => Math.abs(vote.offset - center.offset) <= 0.3);
      const byOrigin = new Map<TimedCandidate['origin'], number>();
      for (const vote of members) byOrigin.set(vote.origin, (byOrigin.get(vote.origin) || 0) + vote.weight);
      const weight = [...byOrigin].reduce((sum, [origin, value]) => sum + Math.min(VOTE_CAP[origin], value), 0);
      if (weight > best.weight + 0.001) best = { weight, members };
    }
    const anchor = [...best.members].sort((x, y) => y.weight - x.weight)[0];
    // Apple's syllables already follow the master; do not average them away.
    const stays = candidate.origin === 'apple' && own > 0 && best.members.some(vote => vote.peer === index);
    if (stays) return { candidate, lines: candidate.lines, confidence: best.weight, shifted: 0 };
    const total = best.members.reduce((sum, vote) => sum + vote.weight, 0);
    const offset = best.members.reduce((sum, vote) => sum + vote.offset * vote.weight, 0) / total;
    const segments = anchor.segments.length > 1 ? anchor.segments : [{ from: -Infinity, offset }];
    return {
      candidate,
      lines: Math.abs(offset) < 0.08 && segments.length === 1 ? candidate.lines : shiftLines(candidate.lines, segments),
      confidence: best.weight,
      shifted: offset,
    };
  }
  return ranked.length ? { candidate: pool[ranked[0].index], lines: pool[ranked[0].index].lines, confidence: 0, shifted: 0 } : null;
}
