// Studio Audio DSP Capture, Adaptive VAD, Dual-Envelope Waveform Analysis,
// Syllable/Punctuation-Weighted Word Forced Alignment, WAV 16 kHz Export & SRT Export.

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

export interface AlignedSegment {
  segIdx: number;
  startSec: number;
  endSec: number;
  text: string;
  words: WordTiming[];
}

export interface ActiveWordCursor {
  segIdx: number;
  wordIdx: number;
}

export interface DecodedWaveformAnalysis {
  rmsPeaks: number[];
  maxPeaks: number[];
  speechRegions: SpeechRegion[];
  durationSec: number;
}

export interface StudioCaptureFrame {
  rms: number;
  voiceEnergy: number;
  db: number;
  isSpeaking: boolean;
  spectrum: number[];
}

export interface StudioCaptureChain {
  audioCtx: AudioContext;
  analyser: AnalyserNode;
  processedStream: MediaStream;
  sampleFrame: () => StudioCaptureFrame;
  dispose: () => void;
}

// ─── 1. SYLLABLE & PUNCTUATION-WEIGHTED WORD FORCED ALIGNMENT ───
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
 * Aligns every word in a TranscriptSegment to monotonic [startSec, endSec] intervals.
 * Preserves native word-level timestamps when already provided by ASR; otherwise performs
 * syllable- & punctuation-weighted acoustic forced alignment across the segment window.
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

export function alignAllSegments(segments: TranscriptSegment[]): AlignedSegment[] {
  return segments.map((seg, segIdx) => ({
    segIdx,
    startSec: Math.max(0, Number(seg.startSec) || 0),
    endSec: Math.max((Number(seg.startSec) || 0) + 0.12, Number(seg.endSec) || (Number(seg.startSec) || 0) + 0.5),
    text: seg.text,
    words: alignSegmentWords(seg),
  }));
}

/**
 * Finds the active segment & word for a given playback timestamp (seconds).
 * Uses lookahead tolerance so karaoke illumination feels crisp at 60fps.
 */
export function findActiveWordAtTime(
  aligned: AlignedSegment[],
  currentTimeSec: number,
  isPlayingOrActive: boolean
): ActiveWordCursor {
  if (!isPlayingOrActive && currentTimeSec <= 0.001) {
    return { segIdx: -1, wordIdx: -1 };
  }
  if (aligned.length === 0) return { segIdx: -1, wordIdx: -1 };

  // Locate segment via linear/guarded scan (transcript segments are typically < 500)
  let segIdx = -1;
  for (let i = 0; i < aligned.length; i++) {
    const seg = aligned[i];
    const nextStart = i + 1 < aligned.length ? aligned[i + 1].startSec : Infinity;
    if (currentTimeSec >= seg.startSec - 0.12 && currentTimeSec < Math.max(seg.endSec + 0.12, nextStart - 0.02)) {
      segIdx = i;
      break;
    }
  }
  if (segIdx === -1) {
    // If playback passed the last segment, highlight nothing or clamp during play
    const last = aligned[aligned.length - 1];
    if (currentTimeSec >= last.startSec && currentTimeSec <= last.endSec + 0.5) {
      segIdx = aligned.length - 1;
    } else {
      return { segIdx: -1, wordIdx: -1 };
    }
  }

  const words = aligned[segIdx].words;
  if (words.length === 0) return { segIdx, wordIdx: -1 };

  // Binary search on word startSec
  let lo = 0;
  let hi = words.length - 1;
  let wordIdx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].startSec <= currentTimeSec + 0.03) {
      wordIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return { segIdx, wordIdx };
}

// ─── 2. REAL-TIME STUDIO WEBAUDIO DSP CAPTURE CHAIN & ADAPTIVE VAD ───
export function createStudioCaptureChain(rawStream: MediaStream, spectrumBins = 40): StudioCaptureChain | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    const source = audioCtx.createMediaStreamSource(rawStream);

    // 85 Hz High-Pass Filter — removes desk vibration, fan rumble, and plosive sub-bass
    const highPass = audioCtx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 85;
    highPass.Q.value = 0.707;

    // Gentle Studio Vocal Dynamics Compressor — normalizes soft & loud passages cleanly
    const compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.18;

    // High-resolution 1024-FFT Analyser for waveform + voice-band VAD
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.72;

    const destination = audioCtx.createMediaStreamDestination();

    source.connect(highPass);
    highPass.connect(compressor);
    compressor.connect(analyser);
    compressor.connect(destination);

    const timeData = new Float32Array(analyser.fftSize);
    const freqData = new Uint8Array(analyser.frequencyBinCount);

    // Adaptive dual-feature speech-band VAD (300–3400 Hz FFT energy + adaptive noise floor + hangover)
    let noiseFloor = 0.010;
    let voiceBandNoise = 0.035;
    let lastVoiceAt = 0;
    const HANGOVER_MS = 260;
    const nyquist = audioCtx.sampleRate / 2;
    const binHz = nyquist / analyser.frequencyBinCount;
    const voiceBinStart = Math.max(1, Math.floor(300 / binHz));
    const voiceBinEnd = Math.min(analyser.frequencyBinCount - 1, Math.ceil(3400 / binHz));

    const sampleFrame = (): StudioCaptureFrame => {
      analyser.getFloatTimeDomainData(timeData);
      analyser.getByteFrequencyData(freqData);

      let sumSq = 0;
      let zcrCount = 0;
      for (let i = 0; i < timeData.length; i++) {
        const s = timeData[i];
        sumSq += s * s;
        if (i > 0 && ((s >= 0) !== (timeData[i - 1] >= 0))) zcrCount++;
      }
      const rms = Math.sqrt(sumSq / timeData.length);
      const zcr = zcrCount / timeData.length;
      const db = rms > 0.0004 ? Math.max(-60, Math.min(0, Math.round(20 * Math.log10(rms)))) : -60;

      // Compute 300 Hz–3400 Hz speech-band energy & ratio vs full spectrum
      let voiceSum = 0;
      let voicePeak = 0;
      let totalSum = 0.001;
      const voiceBinCount = Math.max(1, voiceBinEnd - voiceBinStart + 1);
      for (let i = 1; i < freqData.length; i++) {
        const v = freqData[i] / 255;
        totalSum += v;
        if (i >= voiceBinStart && i <= voiceBinEnd) {
          voiceSum += v;
          if (v > voicePeak) voicePeak = v;
        }
      }
      const voiceBandMean = voiceSum / voiceBinCount;
      const voiceBandRatio = voiceSum / totalSum;

      // Speech-weighted normalized energy for smooth visual meter
      const speechCombined = Math.max(rms * 3.8, voiceBandMean * 1.15);
      const voiceEnergy = Math.min(1, Math.pow(speechCombined, 0.78));

      // Adaptive noise floor tracking (only adapts during silence so voice never raises the floor)
      const rmsThreshold = Math.max(0.011, noiseFloor * 2.15);
      const bandThreshold = Math.max(0.055, voiceBandNoise * 2.0);
      const instantSpeech =
        (rms > rmsThreshold || voiceBandMean > bandThreshold) &&
        voiceBandRatio > 0.36 &&
        voicePeak > 0.08 &&
        zcr < 0.36;
      const now = performance.now();

      if (instantSpeech) {
        lastVoiceAt = now;
      } else {
        noiseFloor = noiseFloor * 0.965 + Math.min(rms, 0.04) * 0.035;
        voiceBandNoise = voiceBandNoise * 0.965 + Math.min(voiceBandMean, 0.09) * 0.035;
      }

      const isSpeaking = instantSpeech || (now - lastVoiceAt < HANGOVER_MS && rms > noiseFloor * 1.25);

      // Logarithmic speech-focused frequency spectrum (120 Hz .. 7200 Hz)
      const spectrum: number[] = new Array(spectrumBins);
      const minHz = 120;
      const maxHz = Math.min(nyquist * 0.92, 7200);
      const logMin = Math.log(minHz);
      const logSpan = Math.log(maxHz) - logMin;
      for (let i = 0; i < spectrumBins; i++) {
        const hz0 = Math.exp(logMin + (i / spectrumBins) * logSpan);
        const hz1 = Math.exp(logMin + ((i + 1) / spectrumBins) * logSpan);
        const b0 = Math.max(1, Math.min(freqData.length - 1, Math.floor(hz0 / binHz)));
        const b1 = Math.max(b0, Math.min(freqData.length - 1, Math.ceil(hz1 / binHz)));
        let acc = 0;
        for (let b = b0; b <= b1; b++) acc += freqData[b];
        spectrum[i] = acc / ((b1 - b0 + 1) * 255);
      }

      return { rms, voiceEnergy, db, isSpeaking, spectrum };
    };

    const dispose = () => {
      try { source.disconnect(); } catch {}
      try { highPass.disconnect(); } catch {}
      try { compressor.disconnect(); } catch {}
      try { analyser.disconnect(); } catch {}
      void audioCtx.close().catch(() => {});
    };

    // Prefer processed studio stream if it has an active audio track; fall back safely to rawStream
    const processedStream =
      destination.stream && destination.stream.getAudioTracks().length > 0
        ? destination.stream
        : rawStream;

    return { audioCtx, analyser, processedStream, sampleFrame, dispose };
  } catch {
    return null;
  }
}

// ─── 3. OFFLINE DUAL-ENVELOPE WAVEFORM & SPEECH REGION DETECTOR ───
export function analyzeDecodedBuffer(audioBuffer: AudioBuffer, barCount = 112): DecodedWaveformAnalysis {
  const ch = audioBuffer.getChannelData(0);
  const durationSec = Math.max(0.1, audioBuffer.duration || ch.length / Math.max(1, audioBuffer.sampleRate));
  const step = Math.max(1, Math.floor(ch.length / barCount));

  const rawRms: number[] = [];
  const rawMax: number[] = [];
  let globalMaxRms = 0.008;
  let globalMaxPeak = 0.01;

  for (let i = 0; i < barCount; i++) {
    const start = i * step;
    const end = Math.min(ch.length, start + step);
    const stride = Math.max(1, Math.floor((end - start) / 96));
    let sumSq = 0;
    let peak = 0;
    let count = 0;
    for (let j = start; j < end; j += stride) {
      const s = ch[j];
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      sumSq += s * s;
      count++;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, count));
    if (rms > globalMaxRms) globalMaxRms = rms;
    if (peak > globalMaxPeak) globalMaxPeak = peak;
    rawRms.push(rms);
    rawMax.push(peak);
  }

  const rmsPeaks = rawRms.map(v => Number(Math.max(0.06, Math.min(1, v / globalMaxRms)).toFixed(3)));
  const maxPeaks = rawMax.map(v => Number(Math.max(0.08, Math.min(1, v / globalMaxPeak)).toFixed(3)));

  // Adaptive speech-region segmentation via 20th-percentile energy floor
  const sortedRms = [...rawRms].sort((a, b) => a - b);
  const floor = sortedRms[Math.floor(sortedRms.length * 0.2)] || 0.005;
  const speechThresh = Math.max(floor * 2.1, globalMaxRms * 0.16);
  const barSec = durationSec / barCount;

  const rawRegions: SpeechRegion[] = [];
  let regStart: number | null = null;
  for (let i = 0; i < barCount; i++) {
    const active = rawRms[i] >= speechThresh;
    if (active && regStart === null) {
      regStart = i * barSec;
    } else if (!active && regStart !== null) {
      rawRegions.push({ startSec: regStart, endSec: i * barSec });
      regStart = null;
    }
  }
  if (regStart !== null) {
    rawRegions.push({ startSec: regStart, endSec: durationSec });
  }

  // Merge adjacent speech regions separated by short natural pauses (< 0.48s)
  const speechRegions: SpeechRegion[] = [];
  for (const r of rawRegions) {
    const prev = speechRegions[speechRegions.length - 1];
    if (prev && r.startSec - prev.endSec < 0.48) {
      prev.endSec = r.endSec;
    } else {
      speechRegions.push({
        startSec: Number(r.startSec.toFixed(2)),
        endSec: Number(r.endSec.toFixed(2)),
      });
    }
  }

  return {
    rmsPeaks,
    maxPeaks,
    speechRegions: speechRegions.filter(r => r.endSec - r.startSec >= 0.16),
    durationSec,
  };
}

// ─── 4. 16 kHz MONO PCM WAV ENCODER & SRT SUBTITLE EXPORT ───
export function encodeWav16kMono(audioBuffer: AudioBuffer): Blob {
  const targetRate = 16000;
  const src = audioBuffer.getChannelData(0);
  const srcRate = audioBuffer.sampleRate;
  const ratio = srcRate / targetRate;
  const outLength = Math.max(1, Math.floor(src.length / ratio));
  const pcm = new Int16Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = src[idx] ?? 0;
    const s1 = src[Math.min(src.length - 1, idx + 1)] ?? s0;
    const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    pcm[i] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
  }

  const dataBytes = pcm.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM
  view.setUint16(22, 1, true); // NumChannels = 1 (mono)
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true); // ByteRate
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < pcm.length; i++) {
    view.setInt16(offset, pcm[i], true);
    offset += 2;
  }

  return new Blob([buf], { type: 'audio/wav' });
}

function formatSrtTimestamp(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000) % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function exportTranscriptSrt(segments: TranscriptSegment[]): string {
  return segments
    .map((seg, idx) => {
      const start = formatSrtTimestamp(seg.startSec);
      const end = formatSrtTimestamp(Math.max(seg.startSec + 0.5, seg.endSec));
      return `${idx + 1}\n${start} --> ${end}\n${seg.text.trim()}\n`;
    })
    .join('\n');
}
export async function requestRecorderMicrophone(deviceId?: string): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: { ideal: 1 },
        ...(deviceId && deviceId !== 'default' ? { deviceId: { ideal: deviceId } } : {}),
      },
    });
  } catch (error) {
    if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) {
      throw error;
    }
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }
}

export function recorderBlobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result) resolve(reader.result);
      else reject(new Error('El audio grabado quedó vacío.'));
    };
    reader.readAsDataURL(blob);
  });
}
