export interface AudioEnergySample {
  rms: number;
  bass: number;
  vocal: number;
  db: number;
  isSilent: boolean;
  vocalActive: boolean;
  vocalOnset: number;
  vocalIntensity: number;
  beat: boolean;
  bands: [number, number, number, number, number, number, number, number];
}

interface AttachedAudio {
  ctx: AudioContext;
  analyser: AnalyserNode;
  bins: Uint8Array<ArrayBuffer>;
  prevBass: number;
  prevVocal: number;
  vocalFloor: number;
  lastBeatAt: number;
}

const attachedMap = new WeakMap<HTMLMediaElement, AttachedAudio>();
const failedSet = new WeakSet<HTMLMediaElement>();

function canSafelyAnalyse(audio: HTMLMediaElement): boolean {
  if (audio.crossOrigin === 'anonymous') return true;
  const src = audio.currentSrc || audio.src || '';
  if (!src) return false;
  // Never create a MediaElementAudioSourceNode on cross-origin HTTP streams lacking ACAO,
  // because WebAudio silences non-CORS media elements. Local/blob/asset URLs are always safe.
  return /^(?:blob:|data:|asset:|file:|https?:\/\/(?:asset\.localhost|127\.0\.0\.1|localhost))/i.test(src);
}

function getAttached(audio: HTMLMediaElement): AttachedAudio | null {
  if (failedSet.has(audio) || !canSafelyAnalyse(audio)) return null;
  const existing = attachedMap.get(audio);
  if (existing) {
    if (existing.ctx.state === 'suspended') {
      void existing.ctx.resume().catch(() => {});
    }
    return existing;
  }
  const AudioCtx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(audio);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.72;
    source.connect(analyser);
    analyser.connect(ctx.destination);
    const entry: AttachedAudio = {
      ctx,
      analyser,
      bins: new Uint8Array(analyser.frequencyBinCount),
      prevBass: 0,
      prevVocal: 0,
      vocalFloor: 0.03,
      lastBeatAt: 0,
    };
    attachedMap.set(audio, entry);
    return entry;
  } catch {
    failedSet.add(audio);
    return null;
  }
}

export function sampleAudioMetrics(
  audio: HTMLMediaElement | null | undefined,
  isPlaying: boolean
): AudioEnergySample | null {
  if (!audio || !isPlaying) return null;
  const entry = getAttached(audio);
  if (!entry) return null;
  entry.analyser.getByteFrequencyData(entry.bins);
  const n = entry.bins.length;
  if (!n) return null;

  let total = 0;
  let bassSum = 0;
  const bassCount = Math.min(8, n);
  let vocalSum = 0;
  const vocalStart = Math.min(n - 1, 6);
  const vocalEnd = Math.min(n, 36);

  for (let i = 0; i < n; i++) {
    const v = entry.bins[i] / 255;
    total += v * v;
    if (i < bassCount) bassSum += v;
    if (i >= vocalStart && i < vocalEnd) vocalSum += v;
  }

  const rawRms = Math.sqrt(total / n);
  const rms = Math.min(1, rawRms * 1.45);
  const bass = Math.min(1, bassSum / Math.max(1, bassCount));
  const vocal = Math.min(1, vocalSum / Math.max(1, vocalEnd - vocalStart));
  const rawDb = 20 * Math.log10(Math.max(1e-4, rawRms));
  const db = Math.min(1, Math.max(0, (rawDb + 54) / 48));
  entry.vocalFloor = entry.vocalFloor * 0.96 + Math.min(vocal, entry.vocalFloor + 0.06) * 0.04;
  const vocalActive = vocal > entry.vocalFloor + 0.038 && vocal / Math.max(0.05, rms) > 0.28;
  const vocalOnset = Math.max(0, Math.min(1, (vocal - entry.prevVocal) * 4.5));
  entry.prevVocal = entry.prevVocal * 0.68 + vocal * 0.32;
  const vocalIntensity = Math.min(1, Math.max(0, vocal * 0.62 + db * 0.38));
  const isSilent = vocal < 0.045 && rms < 0.04;
  const now = performance.now();
  const beat = bass > 0.34 && bass - entry.prevBass > 0.085 && now - entry.lastBeatAt > 170;
  if (beat) entry.lastBeatAt = now;
  entry.prevBass = entry.prevBass * 0.72 + bass * 0.28;

  const bands: [number, number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0, 0];
  const step = Math.max(1, Math.floor((n * 0.65) / 8));
  for (let b = 0; b < 8; b++) {
    let acc = 0;
    const from = b * step;
    const to = Math.min(n, from + step);
    for (let k = from; k < to; k++) acc += entry.bins[k] / 255;
    bands[b] = Math.min(1, acc / Math.max(1, to - from));
  }

  return { rms, bass, vocal, db, isSilent, vocalActive, vocalOnset, vocalIntensity, beat, bands };
}
