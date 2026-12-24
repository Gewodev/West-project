import type { AudioSoundPreset } from './audioQualityState';

export type { AudioSoundPreset };

export interface AudioEnergySample {
  rms: number;
  bass: number;
  vocal: number;
  db: number;
  rawDb: number;
  vocalDb: number;
  isSilent: boolean;
  vocalActive: boolean;
  instrumentalOnly: boolean;
  vocalOnset: number;
  vocalIntensity: number;
  beat: boolean;
  bands: [number, number, number, number, number, number, number, number];
}

interface AttachedAudio {
  ctx: AudioContext;
  analyser: AnalyserNode;
  low: BiquadFilterNode;
  mid: BiquadFilterNode;
  presence: BiquadFilterNode;
  high: BiquadFilterNode;
  comp: DynamicsCompressorNode;
  bins: Uint8Array<ArrayBuffer>;
  prevBass: number;
  prevVocal: number;
  vocalFloor: number;
  lastBeatAt: number;
}

const attachedMap = new WeakMap<HTMLMediaElement, AttachedAudio>();
const failedSet = new WeakSet<HTMLMediaElement>();
const activeEntries = new Set<AttachedAudio>();

let currentPreset: AudioSoundPreset = 'flat';
let currentNormalize = false;

const PRESET_GAINS: Record<AudioSoundPreset, [number, number, number, number]> = {
  flat: [0, 0, 0, 0],
  studio: [2.2, 0.4, 2.0, 2.4],
  bass: [4.5, -0.5, 0.8, 1.4],
  vocal: [-1.2, 2.6, 3.6, 1.2],
  night: [-2.0, 1.0, 1.6, -1.8],
};

function applyDspToEntry(entry: AttachedAudio) {
  const now = entry.ctx.currentTime;
  const [gLow, gMid, gPres, gHigh] = PRESET_GAINS[currentPreset] || PRESET_GAINS.flat;
  try {
    entry.low.gain.setTargetAtTime(gLow, now, 0.04);
    entry.mid.gain.setTargetAtTime(gMid, now, 0.04);
    entry.presence.gain.setTargetAtTime(gPres, now, 0.04);
    entry.high.gain.setTargetAtTime(gHigh, now, 0.04);
    const shouldCompress = currentNormalize || currentPreset === 'night';
    entry.comp.threshold.setTargetAtTime(shouldCompress ? -18 : 0, now, 0.05);
    entry.comp.knee.setTargetAtTime(shouldCompress ? 18 : 0, now, 0.05);
    entry.comp.ratio.setTargetAtTime(shouldCompress ? (currentPreset === 'night' ? 4.2 : 2.6) : 1, now, 0.05);
    entry.comp.attack.setTargetAtTime(0.008, now, 0.05);
    entry.comp.release.setTargetAtTime(0.18, now, 0.05);
  } catch {
    /* ignore */
  }
}

export function setAudioSoundProfile(preset: AudioSoundPreset, normalize: boolean) {
  currentPreset = preset;
  currentNormalize = normalize;
  activeEntries.forEach(applyDspToEntry);
}

export function isLocalAudioSource(src: string): boolean {
  // Never create a MediaElementAudioSourceNode on cross-origin HTTP streams lacking ACAO,
  // because WebAudio silences non-CORS media elements. Local/blob/asset URLs are always safe.
  if (/^(?:blob:|data:|asset:|file:)/i.test(src)) return true;
  try {
    const url = new URL(src, window.location.href);
    return !!src && (url.origin === window.location.origin || url.hostname === 'asset.localhost');
  } catch { return false; }
}

function getAttached(audio: HTMLMediaElement): AttachedAudio | null {
  if (failedSet.has(audio) || !(audio.crossOrigin === 'anonymous' || isLocalAudioSource(audio.currentSrc || audio.src))) return null;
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
    const low = ctx.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 80;
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.value = 1200;
    mid.Q.value = 0.85;
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3800;
    presence.Q.value = 1.05;
    const high = ctx.createBiquadFilter();
    high.type = 'highshelf';
    high.frequency.value = 10000;
    const comp = ctx.createDynamicsCompressor();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.72;
    source.connect(low);
    low.connect(mid);
    mid.connect(presence);
    presence.connect(high);
    high.connect(comp);
    comp.connect(analyser);
    analyser.connect(ctx.destination);
    const entry: AttachedAudio = {
      ctx,
      analyser,
      low,
      mid,
      presence,
      high,
      comp,
      bins: new Uint8Array(analyser.frequencyBinCount),
      prevBass: 0,
      prevVocal: 0,
      vocalFloor: 0.03,
      lastBeatAt: 0,
    };
    applyDspToEntry(entry);
    attachedMap.set(audio, entry);
    activeEntries.add(entry);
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

  const sampleRate = entry.ctx.sampleRate || 48000;
  const binHz = sampleRate / entry.analyser.fftSize;
  let total = 0;
  let bassSum = 0;
  const bassStart = Math.max(1, Math.floor(40 / binHz));
  const bassEnd = Math.min(n, Math.max(bassStart + 1, Math.ceil(220 / binHz)));
  let vocalSum = 0;
  const vocalStart = Math.min(n - 1, Math.max(2, Math.floor(280 / binHz)));
  const vocalEnd = Math.min(n, Math.max(vocalStart + 2, Math.ceil(3400 / binHz)));

  for (let i = 0; i < n; i++) {
    const v = entry.bins[i] / 255;
    total += v * v;
    if (i >= bassStart && i < bassEnd) bassSum += v;
    if (i >= vocalStart && i < vocalEnd) vocalSum += v;
  }

  const rawRms = Math.sqrt(total / n);
  const rms = Math.min(1, rawRms * 1.45);
  const bass = Math.min(1, bassSum / Math.max(1, bassEnd - bassStart));
  const vocal = Math.min(1, vocalSum / Math.max(1, vocalEnd - vocalStart));
  const rawDb = 20 * Math.log10(Math.max(1e-4, rawRms));
  const vocalDb = 20 * Math.log10(Math.max(1e-4, vocal));
  const db = Math.min(1, Math.max(0, (rawDb + 54) / 48));
  entry.vocalFloor = Math.max(0.018, entry.vocalFloor * 0.96 + Math.min(vocal, entry.vocalFloor + 0.05) * 0.04);
  const isSilent = rawDb < -44 || (vocal < 0.035 && rms < 0.035);
  const vocalRatio = vocal / Math.max(0.035, rms);
  const vocalActive = !isSilent && vocal > entry.vocalFloor + 0.032 && vocalRatio > 0.34;
  const instrumentalOnly = !isSilent && !vocalActive && rawDb > -36 && rms > 0.075;
  const vocalOnset = Math.max(0, Math.min(1, (vocal - entry.prevVocal) * 4.5));
  entry.prevVocal = entry.prevVocal * 0.68 + vocal * 0.32;
  const vocalIntensity = Math.min(1, Math.max(0, vocal * 0.62 + db * 0.38));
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

  return { rms, bass, vocal, db, rawDb, vocalDb, isSilent, vocalActive, instrumentalOnly, vocalOnset, vocalIntensity, beat, bands };
}
