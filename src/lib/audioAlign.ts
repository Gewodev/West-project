import type { OffsetSegment } from './lyricsAlign';

/**
 * Finds where one recording of a song sits inside another cut of the same
 * recording (a video with an intro, an edit with a removed bridge). It compares
 * how loudness changes in a few frequency bands, which survives any codec.
 */

const COARSE_RATE = 12.5;
const FINE_RATE = 100;
const WINDOW = 12;
const STEP = 4;
/** Correlation below this is another passage, not the same audio. */
const SAME_AUDIO = 0.62;
const EDGES = [90, 250, 600, 1400, 3200];

export type AudioShape = { duration: number; coarse: Float32Array[]; fine: Float32Array[] };
export type AudioAlignment = { segments: OffsetSegment[]; gaps: Array<{ from: number; to: number }>; confidence: number };

const pause = () => new Promise<void>(resolve => setTimeout(resolve));

/** Loudness change per band, at two time resolutions. `samples` is mono audio. */
export async function describeAudio(samples: Float32Array, sampleRate: number): Promise<AudioShape> {
  const hop = Math.round(sampleRate / FINE_RATE);
  const frames = Math.floor(samples.length / hop);
  const levels: Float32Array[] = [];
  const low = new Float32Array(EDGES.length);
  const energy = EDGES.map(() => new Float32Array(frames));
  const gains = EDGES.map(edge => 1 - Math.exp((-2 * Math.PI * edge) / sampleRate));
  for (let frame = 0; frame < frames; frame++) {
    const end = (frame + 1) * hop;
    const sums = new Float64Array(EDGES.length);
    for (let at = frame * hop; at < end; at++) {
      const sample = samples[at];
      let below = 0;
      for (let band = 0; band < EDGES.length; band++) {
        low[band] += gains[band] * (sample - low[band]);
        const part = low[band] - below;
        sums[band] += part * part;
        below = low[band];
      }
    }
    for (let band = 0; band < EDGES.length; band++) energy[band][frame] = Math.log(1e-7 + sums[band] / hop);
    if (frame % 6000 === 5999) await pause();
  }
  for (const band of energy) levels.push(band);
  const change = (values: Float32Array, lag: number) => {
    const out = new Float32Array(values.length);
    for (let at = lag; at < values.length; at++) out[at] = Math.max(-1.5, Math.min(1.5, values[at] - values[at - lag]));
    return out;
  };
  const ratio = FINE_RATE / COARSE_RATE;
  const coarse = levels.map(values => {
    const out = new Float32Array(Math.floor(values.length / ratio));
    for (let at = 0; at < out.length; at++) {
      let sum = 0;
      for (let step = 0; step < ratio; step++) sum += values[at * ratio + step];
      out[at] = sum / ratio;
    }
    return change(out, 1);
  });
  return { duration: samples.length / sampleRate, coarse, fine: levels.map(values => change(values, 4)) };
}

/** Mean correlation over all bands of `length` frames starting at `a` and `b`. */
function similarity(left: Float32Array[], a: number, right: Float32Array[], b: number, length: number): number {
  let total = 0;
  let used = 0;
  for (let band = 0; band < left.length; band++) {
    const x = left[band];
    const y = right[band];
    let xy = 0;
    let xx = 0;
    let yy = 0;
    for (let at = 0; at < length; at++) {
      const p = x[a + at];
      const q = y[b + at] || 0;
      xy += p * q;
      xx += p * p;
      yy += q * q;
    }
    if (xx < 1e-3) continue;
    used++;
    if (yy > 1e-6) total += xy / Math.sqrt(xx * yy);
  }
  return used ? total / used : 0;
}

type Match = { offset: number; score: number };

/**
 * Offsets to add to a time in `reference` to get the time in `playing`, plus the
 * stretches of `reference` that `playing` does not contain. Null when they are
 * not the same recording.
 */
export async function alignRecordings(reference: AudioShape, playing: AudioShape): Promise<AudioAlignment | null> {
  const size = Math.round(WINDOW * COARSE_RATE);
  const starts: number[] = [];
  for (let time = 0; time + WINDOW <= reference.duration; time += STEP) starts.push(time);
  if (starts.length < 4) return null;
  const last = playing.coarse[0].length - size;
  if (last < 1) return null;

  // Drum loops and choruses sound the same in several places, so a single window
  // cannot decide. Collect every plausible offset, keep the ones many windows
  // share, and score all windows against that short list.
  const votes: Match[] = [];
  for (const [index, time] of starts.entries()) {
    const from = Math.round(time * COARSE_RATE);
    const scores = new Float32Array(last + 1);
    for (let at = 0; at <= last; at++) scores[at] = similarity(reference.coarse, from, playing.coarse, at, size);
    for (let pick = 0; pick < 8; pick++) {
      let best = -1;
      for (let at = 0; at <= last; at++) if (scores[at] > SAME_AUDIO - 0.2 && (best < 0 || scores[at] > scores[best])) best = at;
      if (best < 0) break;
      votes.push({ offset: best / COARSE_RATE - time, score: scores[best] });
      scores.fill(0, Math.max(0, best - 6), best + 7);
    }
    if (index % 8 === 7) await pause();
  }
  const shared: Match[] = [];
  for (let pick = 0; pick < 10 && votes.length; pick++) {
    let top: Match | undefined;
    for (const vote of votes) {
      let total = 0;
      for (const other of votes) if (Math.abs(other.offset - vote.offset) < 0.1) total += other.score;
      if (!top || total > top.score) top = { offset: vote.offset, score: total };
    }
    if (!top || (pick && top.score < 1.6)) break;
    shared.push(top);
    for (let at = votes.length - 1; at >= 0; at--) if (Math.abs(votes[at].offset - top.offset) < 0.1) votes.splice(at, 1);
  }
  if (!shared.length) return null;

  const fineSize = Math.round(WINDOW * FINE_RATE);
  const fineScore = (time: number, offset: number) => {
    const at = Math.round((time + offset) * FINE_RATE);
    return at < 0 || at + fineSize > playing.fine[0].length ? 0 : similarity(reference.fine, Math.round(time * FINE_RATE), playing.fine, at, fineSize);
  };
  // 80 ms steps are too coarse for singing: settle each offset at 10 ms.
  for (const candidate of shared) {
    const probes = starts
      .filter(time => {
        const at = Math.round((time + candidate.offset) * COARSE_RATE);
        return at >= 0 && at <= last && similarity(reference.coarse, Math.round(time * COARSE_RATE), playing.coarse, at, size) > SAME_AUDIO - 0.2;
      })
      .filter((_, index, all) => index % Math.max(1, Math.floor(all.length / 8)) === 0);
    let best = -Infinity;
    let place = candidate.offset;
    for (let step = -12; step <= 12; step++) {
      const offset = candidate.offset + step / FINE_RATE;
      const scores = probes.map(time => fineScore(time, offset)).sort((x, y) => y - x);
      const value = scores.slice(0, 4).reduce((sum, score) => sum + score, 0);
      if (value > best) {
        best = value;
        place = offset;
      }
    }
    candidate.offset = place;
  }
  const options: Match[][] = starts.map(time => shared.map(candidate => ({ offset: candidate.offset, score: fineScore(time, candidate.offset) })));
  await pause();

  // Cheapest path: stay on the same offset unless the audio clearly moved.
  type Step = { cost: number; previous: number };
  const missing: Match = { offset: NaN, score: SAME_AUDIO - 0.08 };
  const states = options.map(list => [...list, missing]);
  const steps: Step[][] = [];
  states.forEach((list, index) => {
    steps.push(
      list.map(state => {
        const own = 1 - state.score;
        if (!index) return { cost: own, previous: -1 };
        let best: Step = { cost: Infinity, previous: 0 };
        states[index - 1].forEach((before, at) => {
          const jump = Number.isNaN(state.offset) || Number.isNaN(before.offset) ? 0.2 : Math.abs(state.offset - before.offset) < 0.06 ? 0 : 1.2;
          const cost = steps[index - 1][at].cost + jump + own;
          if (cost < best.cost) best = { cost, previous: at };
        });
        return best;
      })
    );
  });
  const path = new Array<Match>(states.length);
  let at = steps[steps.length - 1].reduce((best, step, index, all) => (step.cost < all[best].cost ? index : best), 0);
  for (let index = states.length - 1; index >= 0; index--) {
    path[index] = states[index][at];
    at = steps[index][at].previous;
  }

  const solid = path.filter(match => match.score >= SAME_AUDIO && !Number.isNaN(match.offset));
  const confidence = solid.length / path.length;
  if (confidence < 0.45) return null;

  type Run = { from: number; to: number; offsets: number[] };
  const runs: Run[] = [];
  path.forEach((match, index) => {
    if (Number.isNaN(match.offset)) return;
    const run = runs[runs.length - 1];
    if (run && Math.abs(run.offsets[run.offsets.length - 1] - match.offset) < 0.06) {
      run.to = starts[index] + WINDOW;
      run.offsets.push(match.offset);
    } else runs.push({ from: starts[index], to: starts[index] + WINDOW, offsets: [match.offset] });
  });
  const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
  const kept = runs.filter(run => run.offsets.length >= 2);
  // Playback only moves forward. A verse removed from this cut can match its
  // repetition earlier on; the shorter of two overlapping matches is that echo.
  for (let index = 1; index < kept.length; index++) {
    const before = kept[index - 1];
    const run = kept[index];
    if (run.from + middle(run.offsets) >= before.to - WINDOW + middle(before.offsets) - STEP) continue;
    kept.splice(run.offsets.length < before.offsets.length ? index : index - 1, 1);
    index = 0;
  }
  if (!kept.length) return null;
  const segments: OffsetSegment[] = [];
  const gaps: AudioAlignment['gaps'] = [];
  kept.forEach((run, index) => {
    const offset = middle(run.offsets);
    if (!index) {
      segments.push({ from: -Infinity, offset });
      return;
    }
    const before = segments[segments.length - 1].offset;
    if (Math.abs(before - offset) < 0.03) return;
    const cut = changePoint(reference, playing, before, offset, kept[index - 1].to - WINDOW, run.from + WINDOW);
    segments.push({ from: cut, offset });
    // A smaller offset means the playing cut skipped that much of the song.
    if (offset < before) gaps.push({ from: cut, to: cut + before - offset });
  });
  for (const gap of gaps) {
    const segment = segments.find(item => item.from === gap.from);
    if (segment) segment.from = gap.to;
  }
  return { segments, gaps, confidence };
}

/** Where the audio stops following one offset and starts following the next. */
function changePoint(reference: AudioShape, playing: AudioShape, before: number, after: number, from: number, to: number): number {
  const size = Math.round(1.6 * COARSE_RATE);
  const skipped = Math.max(0, before - after);
  let best = (from + to) / 2;
  let score = -Infinity;
  const cost = (offset: number, start: number, end: number) => {
    let sum = 0;
    for (let time = start; time + 1.6 <= end; time += 0.8) {
      const place = Math.round((time + offset) * COARSE_RATE);
      if (place >= 0) sum += similarity(reference.coarse, Math.round(time * COARSE_RATE), playing.coarse, place, size);
    }
    return sum;
  };
  for (let cut = Math.max(0, from); cut <= to; cut += 0.4) {
    const value = cost(before, Math.max(0, from), cut) + cost(after, cut + skipped, to + skipped);
    if (value > score) {
      score = value;
      best = cut;
    }
  }
  return best;
}
