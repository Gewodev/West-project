// Audio capture, timing of the transcript and subtitle export for Grabadora.

export interface WordTiming {
  text: string;
  startSec: number;
  endSec: number;
}

export interface TranscriptSegment {
  startSec: number;
  endSec: number;
  text: string;
  words?: WordTiming[];
}

export interface SpeechRegion {
  startSec: number;
  endSec: number;
}

export interface AudioBookmark {
  id: string;
  sec: number;
  label: string;
}

// ── Transcript timing ────────────────────────────────────────────────────
const VOWEL_CLUSTER_RE = /[aeiouáéíóúüàèìòùâêîôûäëïöüy]+/gi;

function estimateWordAcousticWeight(rawToken: string): { speakWeight: number; pauseAfter: number } {
  const clean = rawToken.replace(/[^\p{L}\p{N}]/gu, '');
  const vowelClusters = clean.match(VOWEL_CLUSTER_RE)?.length ?? 0;
  const charLen = clean.length;
  // Blend syllable-equivalent vowel clusters with character length for numbers/acronyms
  const syllables = Math.max(1, vowelClusters, Math.ceil(charLen / 3.4));
  const speakWeight = Math.max(0.75, syllables * 0.85 + Math.min(charLen, 18) * 0.08);

  let pauseAfter = 0.08;
  if (/[.!?…]["'»”)]*$/.test(rawToken)) {
    pauseAfter = 1.65;
  } else if (/[;:"'»”)]$/.test(rawToken)) {
    pauseAfter = 1.05;
  } else if (/[,—–-]$/.test(rawToken)) {
    pauseAfter = 0.72;
  }
  return { speakWeight, pauseAfter };
}

/**
 * Time of every word of a segment. Uses the times of the recognizer when it gave them;
 * otherwise spreads the words over the segment by syllables and punctuation.
 */
export function alignSegmentWords(seg: TranscriptSegment): WordTiming[] {
  const start = Math.max(0, Number(seg.startSec) || 0);
  const end = Math.max(start + 0.12, Number(seg.endSec) || start + 0.5);
  const tokens = String(seg.text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) return [];

  if (Array.isArray(seg.words) && seg.words.length === tokens.length) {
    let valid = true;
    let prevStart = -1;
    const out: WordTiming[] = [];
    for (let i = 0; i < seg.words.length; i++) {
      const w = seg.words[i];
      const ws = Number(w.startSec);
      const we = Number(w.endSec);
      if (!Number.isFinite(ws) || !Number.isFinite(we) || ws < prevStart - 0.05) {
        valid = false;
        break;
      }
      prevStart = ws;
      out.push({
        text: tokens[i],
        startSec: Math.max(start, ws),
        endSec: Math.max(Math.max(start, ws) + 0.04, Math.min(end, we)),
      });
    }
    if (valid) return out;
  }

  const weights = tokens.map(estimateWordAcousticWeight);
  const totalWeight = weights.reduce((acc, w, idx) => {
    const isLast = idx === weights.length - 1;
    return acc + w.speakWeight + (isLast ? w.pauseAfter * 0.25 : w.pauseAfter);
  }, 0);

  const duration = Math.max(0.12, end - start);
  const safeTotal = Math.max(0.01, totalWeight);
  let cursor = start;

  return tokens.map((token, idx) => {
    const { speakWeight, pauseAfter } = weights[idx];
    const isLast = idx === tokens.length - 1;
    const speakSpan = (speakWeight / safeTotal) * duration;
    const pauseSpan = ((isLast ? pauseAfter * 0.25 : pauseAfter) / safeTotal) * duration;
    const wStart = cursor;
    const wEnd = isLast ? end : Math.min(end, wStart + speakSpan);
    cursor = Math.min(end, wEnd + pauseSpan);
    return {
      text: token,
      startSec: Number(wStart.toFixed(3)),
      endSec: Number(Math.max(wStart + 0.03, wEnd).toFixed(3)),
    };
  });
}

/** Position of the last item that starts at or before a time, or -1. */
export function indexAtTime(items: readonly { startSec: number }[], sec: number): number {
  let low = 0;
  let high = items.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (items[middle].startSec <= sec) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Text corrected by hand keeps the times of the words that did not change. The
 * new ones share the time between their neighbours.
 */
export function retimeEditedText(segments: readonly TranscriptSegment[], text: string): TranscriptSegment[] {
  const before = segments.flatMap(alignSegmentWords);
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || before.length === 0) return [];
  let head = 0;
  while (head < tokens.length && head < before.length && plain(tokens[head]) === plain(before[head].text)) head++;
  let tail = 0;
  while (tail < tokens.length - head && tail < before.length - head
    && plain(tokens[tokens.length - 1 - tail]) === plain(before[before.length - 1 - tail].text)) tail++;

  const words: WordTiming[] = tokens.slice(0, head).map((token, i) => ({ ...before[i], text: token }));
  const middle = tokens.slice(head, tokens.length - tail);
  if (middle.length > 0) {
    const startSec = head < before.length - tail ? before[head].startSec : before[head - 1]?.endSec ?? before[0].startSec;
    const endSec = before[before.length - tail]?.startSec ?? before[before.length - 1].endSec;
    words.push(...alignSegmentWords({ startSec, endSec: Math.max(startSec + 0.12, endSec), text: middle.join(' ') }));
  }
  for (let i = tail; i > 0; i--) words.push({ ...before[before.length - i], text: tokens[tokens.length - i] });

  const sentences: TranscriptSegment[] = [];
  let current: WordTiming[] = [];
  for (const word of words) {
    current.push(word);
    if (/[.!?…]["'»”)]*$/.test(word.text) || word === words[words.length - 1]) {
      sentences.push({
        startSec: current[0].startSec,
        endSec: current[current.length - 1].endSec,
        text: current.map(item => item.text).join(' '),
        words: current,
      });
      current = [];
    }
  }
  return sentences;
}

export interface TranscriptBlock {
  startSec: number;
  /** First sentence of the block and how many it has. */
  first: number;
  count: number;
}

/** Sentences to paragraphs: a long pause, half a minute or a full paragraph start a new one. */
export function groupIntoBlocks(segments: readonly TranscriptSegment[]): TranscriptBlock[] {
  const blocks: TranscriptBlock[] = [];
  let length = 0;
  segments.forEach((segment, index) => {
    const block = blocks[blocks.length - 1];
    const pause = index > 0 ? segment.startSec - segments[index - 1].endSec : 0;
    if (block && pause < 2.5 && segment.startSec - block.startSec < 32 && length + segment.text.length < 520) {
      block.count++;
      length += segment.text.length;
    } else {
      blocks.push({ startSec: segment.startSec, first: index, count: 1 });
      length = segment.text.length;
    }
  });
  return blocks;
}

export function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const pair = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(safe / 3600);
  return `${hours ? hours + ':' : ''}${pair(Math.floor((safe % 3600) / 60))}:${pair(safe % 60)}`;
}

function formatSrtTimestamp(sec: number): string {
  const total = Math.max(0, Math.round((Number.isFinite(sec) ? sec : 0) * 1000));
  const pair = (value: number, size = 2) => String(Math.floor(value)).padStart(size, '0');
  return `${pair(total / 3_600_000)}:${pair((total / 60_000) % 60)}:${pair((total / 1000) % 60)},${pair(total % 1000, 3)}`;
}

/** Subtitles of two lines at most: 84 characters or 7 seconds. */
export function exportTranscriptSrt(segments: readonly TranscriptSegment[]): string {
  const cues: WordTiming[][] = [];
  for (const segment of segments) {
    let cue: WordTiming[] = [];
    let length = 0;
    for (const word of alignSegmentWords(segment)) {
      if (cue.length > 0 && (length + word.text.length > 83 || word.endSec - cue[0].startSec > 7)) {
        cues.push(cue);
        cue = [];
        length = 0;
      }
      cue.push(word);
      length += word.text.length + 1;
    }
    if (cue.length > 0) cues.push(cue);
  }
  return cues.map((cue, index) => {
    const next = cues[index + 1]?.[0].startSec ?? Infinity;
    const end = Math.min(next, Math.max(cue[0].startSec + 0.8, cue[cue.length - 1].endSec));
    return `${index + 1}\n${formatSrtTimestamp(cue[0].startSec)} --> ${formatSrtTimestamp(end)}\n${cue.map(word => word.text).join(' ')}\n`;
  }).join('\n');
}

// ── Waveform ─────────────────────────────────────────────────────────────

/** Reduces a list of levels keeping the loudest of each group. */
export function reducePeaks(levels: readonly number[], count: number): number[] {
  if (levels.length <= count) return [...levels];
  return Array.from({ length: count }, (_, i) => {
    let peak = 0;
    const end = Math.floor(((i + 1) * levels.length) / count);
    for (let j = Math.floor((i * levels.length) / count); j < end; j++) if (levels[j] > peak) peak = levels[j];
    return peak;
  });
}

export function peaksOfBuffer(buffer: AudioBuffer, count: number): number[] {
  const samples = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(samples.length / count));
  return Array.from({ length: Math.min(count, samples.length) }, (_, i) => {
    let peak = 0;
    for (let j = i * step; j < Math.min(samples.length, (i + 1) * step); j += 4) peak = Math.max(peak, Math.abs(samples[j]));
    return Number(peak.toFixed(3));
  });
}

// ── Microphone and computer sound ────────────────────────────────────────

/** aula: someone far away. nota: your own voice. online: the computer and you. */
export type CaptureMode = 'aula' | 'nota' | 'online';

export async function requestRecorderMicrophone(deviceId?: string, mode: CaptureMode = 'nota'): Promise<MediaStream> {
  // The cleaning filters of a call treat a teacher at the back of the room as noise and erase them.
  const clean = mode === 'nota';
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: clean || mode === 'online',
        noiseSuppression: clean,
        autoGainControl: true,
        channelCount: { ideal: 1 },
        ...(deviceId && deviceId !== 'default' ? { deviceId: { ideal: deviceId } } : {}),
      },
    });
  } catch (error) {
    if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) throw error;
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }
}

export interface CaptureSource {
  /** What gets recorded. */
  stream: MediaStream;
  /** The devices behind it. */
  tracks: MediaStreamTrack[];
  close: () => void;
}

export class NoSystemAudioError extends Error {}

export async function openCaptureSource(mode: CaptureMode, deviceId?: string): Promise<CaptureSource> {
  if (mode !== 'online') {
    const stream = await requestRecorderMicrophone(deviceId, mode);
    const tracks = stream.getAudioTracks();
    return { stream, tracks, close: () => stream.getTracks().forEach(track => track.stop()) };
  }
  const screen = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 1 },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    systemAudio: 'include',
  } as DisplayMediaStreamOptions);
  const sound = screen.getAudioTracks();
  if (sound.length === 0) {
    screen.getTracks().forEach(track => track.stop());
    throw new NoSystemAudioError();
  }
  // Without a microphone the class is still recorded.
  const microphone = await requestRecorderMicrophone(deviceId, mode).catch(() => null);
  const context = new AudioContext();
  const mix = context.createMediaStreamDestination();
  for (const stream of [new MediaStream(sound), microphone]) {
    if (stream) context.createMediaStreamSource(stream).connect(mix);
  }
  // Windows sometimes never starts the mixer. The class alone is better than silence.
  const mixing = context.state === 'running' || await Promise.race([
    context.resume().then(() => true),
    new Promise<boolean>(resolve => window.setTimeout(resolve, 1500, false)),
  ]).catch(() => false);
  return {
    stream: mixing ? mix.stream : new MediaStream(sound),
    tracks: sound,
    close: () => {
      for (const stream of [screen, microphone]) stream?.getTracks().forEach(track => track.stop());
      void context.close().catch(() => {});
    },
  };
}

export interface CaptureTap { close: () => void }

/**
 * Listens to what is being recorded in blocks of 100 ms at 16 kHz, for the
 * meter and the live transcript. The recording never depends on it: Windows
 * sometimes leaves the audio engine suspended.
 */
export async function openCaptureTap(stream: MediaStream, onBlock: (samples: Int16Array) => void): Promise<CaptureTap> {
  const context = new AudioContext({ sampleRate: 16_000, latencyHint: 'playback' });
  try {
    await context.audioWorklet.addModule(`${import.meta.env.BASE_URL}west-recorder-worklet.js`);
    const tap = new AudioWorkletNode(context, 'west-recorder-tap');
    tap.port.onmessage = event => onBlock(new Int16Array(event.data));
    context.createMediaStreamSource(stream).connect(tap).connect(context.destination);
    if (context.state === 'suspended') void context.resume().catch(() => {});
  } catch (error) {
    void context.close().catch(() => {});
    throw error;
  }
  return { close: () => void context.close().catch(() => {}) };
}
