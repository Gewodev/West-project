import { useEffect, useRef } from 'react';
import { globalAudio, useAppSlice } from '../../store/AppContext';
import { generalYtControl } from '../../lib/ytEngine';
import { lyricIndex, type LyricLine } from '../../lib/lyrics';
import { buildLyricSweep, detectLyricGap, lyricSweepProgress, type LyricGapState } from '../../lib/lyricsTiming';
import { sampleAudioMetrics } from '../../lib/audioAnalyser';
import { getPerformanceTier } from '../../lib/performanceProfile';

export default function LyricsPlaybackClock({
  lines,
  duration,
  offset,
  onActive,
  onLineProgress,
  onGapChange,
  onAudioEnergy,
  enabled,
  youtube,
  trackId,
  externalTime,
  revision,
}: {
  lines: LyricLine[];
  duration: number;
  offset: number;
  onActive: (index: number) => void;
  onLineProgress?: (index: number, progress: number, adjustedSeconds?: number) => void;
  onGapChange?: (gap: LyricGapState) => void;
  onAudioEnergy?: (rms: number, bass: number, db?: number, vocalIntensity?: number) => void;
  enabled: boolean;
  youtube: boolean;
  trackId: string;
  externalTime?: () => number;
  revision?: number;
}) {
  const { musicProgress } = useAppSlice(['musicProgress']);
  const progress = useRef(musicProgress);
  progress.current = musicProgress;
  const updateRef = useRef<() => void>(() => {});
  const onActiveRef = useRef(onActive);
  onActiveRef.current = onActive;
  const onLineProgressRef = useRef(onLineProgress);
  onLineProgressRef.current = onLineProgress;
  const onGapRef = useRef(onGapChange);
  onGapRef.current = onGapChange;
  const onEnergyRef = useRef(onAudioEnergy);
  onEnergyRef.current = onAudioEnergy;

  useEffect(() => {
    let previous = -2;
    let sweep: ReturnType<typeof buildLyricSweep> = [];
    let timer = 0;
    let rafId = 0;
    let cancelled = false;
    let sample = NaN;
    let smoothedClock = NaN;
    let lastTickNow = performance.now();
    let lastPoll = -Infinity;
    let lastEnergyEmit = 0;
    let lastGapActive = false;
    let lastGapBefore = -2;
    let lastGapStep = -1;
    let nonVocalMs = 0;
    let latchedGapStart: number | null = null;
    const isEmbedded = Boolean(externalTime || (youtube && generalYtControl.directAudioTrackId !== trackId));
    const useSweep = Boolean(onLineProgressRef.current) && lines.some(line => line.words?.length);

    const readTime = (now: number) => {
      const embedTime = externalTime ?? (youtube && generalYtControl.directAudioTrackId !== trackId ? generalYtControl.getTime : undefined);
      if (!embedTime) {
        if (youtube && generalYtControl.directAudioTrackId !== trackId) return progress.current * duration;
        return globalAudio.currentTime;
      }
      const pollIntervalMs = externalTime ? 60 : 90;
      if (!enabled || now - lastPoll >= pollIntervalMs) {
        lastPoll = now;
        const raw = embedTime();
        if (Number.isFinite(raw) && raw >= 0) {
          if (Math.abs(raw - sample) > 0.75 || !Number.isFinite(smoothedClock) || !enabled) {
            smoothedClock = raw;
          } else {
            // Pull gently toward postMessage sample to kill 250ms staircase jitter.
            smoothedClock += (raw - smoothedClock) * (externalTime ? 0.55 : 0.45);
          }
          sample = raw;
        }
      }
      if (!Number.isFinite(sample)) return externalTime ? 0 : progress.current * duration;
      if (!enabled) return sample;
      const dt = Math.min(0.08, Math.max(0, (now - lastTickNow) / 1000));
      smoothedClock = Number.isFinite(smoothedClock) ? smoothedClock + dt : sample;
      const maxAhead = sample + (externalTime ? 0.24 : 0.42);
      return Math.min(maxAhead, Math.max(sample - 0.15, smoothedClock));
    };

    const update = () => {
      const now = performance.now();
      const frameDtMs = Math.min(80, Math.max(0, now - lastTickNow));
      const raw = readTime(now);
      lastTickNow = now;
      const rawSec = Number.isFinite(raw) ? raw : 0;

      const isFluid = getPerformanceTier() === 'fluid';
      const energySample = !isEmbedded && enabled ? sampleAudioMetrics(globalAudio, true) : null;
      if (energySample && onEnergyRef.current && now - lastEnergyEmit >= (isFluid ? 64 : 32)) {
        lastEnergyEmit = now;
        onEnergyRef.current(energySample.rms, energySample.bass, energySample.db, energySample.vocalIntensity);
      }

      const adjusted = rawSec - offset;

      const index = lyricIndex(lines, adjusted);
      if (index !== previous) {
        previous = index;
        nonVocalMs = 0;
        latchedGapStart = null;
        sweep = useSweep && lines[index]?.words?.length ? buildLyricSweep(lines[index], lines[index + 1]?.time ?? duration) : [];
        onActiveRef.current(index);
      } else if (latchedGapStart !== null && adjusted < latchedGapStart - 0.3) {
        latchedGapStart = null;
        nonVocalMs = 0;
      }

      if (energySample) {
        if (energySample.isSilent || energySample.instrumentalOnly) {
          nonVocalMs = Math.min(12000, nonVocalMs + frameDtMs);
        } else if (energySample.vocalActive) {
          nonVocalMs = 0;
        }
      }

      const gap = detectLyricGap(lines, index, adjusted, duration, {
        silentOrInstrumentalMs: nonVocalMs,
        vocalActive: energySample?.vocalActive,
        latchedStart: latchedGapStart,
      });
      if (gap.active && latchedGapStart === null && index >= 0 && !lines[index]?.endTime) {
        latchedGapStart = adjusted;
      } else if (!gap.active) {
        latchedGapStart = null;
      }

      const gapStep = gap.progress >= 0.76 ? 3 : gap.progress >= 0.42 ? 2 : gap.progress >= 0.08 ? 1 : 0;
      if (
        onGapRef.current &&
        (gap.active !== lastGapActive ||
          gap.beforeIndex !== lastGapBefore ||
          (gap.active && gapStep !== lastGapStep))
      ) {
        lastGapActive = gap.active;
        lastGapBefore = gap.beforeIndex;
        lastGapStep = gapStep;
        onGapRef.current(gap);
      }

      if (onLineProgressRef.current && sweep.length && index >= 0 && !gap.active) {
        onLineProgressRef.current(index, lyricSweepProgress(sweep, adjusted), adjusted);
      }
    };

    const schedule = () => {
      if (cancelled || timer || rafId || !enabled || document.hidden) return;
      if (useSweep && getPerformanceTier() !== 'fluid') {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          if (cancelled || document.hidden) return;
          update();
          schedule();
        });
      } else {
        const delayMs = useSweep ? 34 : 70;
        timer = window.setTimeout(() => {
          timer = 0;
          if (cancelled || document.hidden) return;
          update();
          schedule();
        }, delayMs);
      }
    };

    const resync = () => {
      sample = NaN;
      smoothedClock = NaN;
      lastPoll = -Infinity;
      nonVocalMs = 0;
      latchedGapStart = null;
      lastTickNow = performance.now();
      update();
    };
    const onVisibility = () => {
      if (document.hidden) {
        window.clearTimeout(timer);
        timer = 0;
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        resync();
        schedule();
      }
    };
    const audio = globalAudio;
    const audioEvents = ['seeking', 'seeked', 'loadedmetadata', 'play', 'pause', 'ratechange', 'emptied'] as const;
    if (!externalTime) {
      if (!enabled) audio.addEventListener('timeupdate', update);
      for (const event of audioEvents) audio.addEventListener(event, resync);
    }
    document.addEventListener('visibilitychange', onVisibility);
    updateRef.current = update;
    update();
    schedule();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (rafId) window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      if (!externalTime) {
        audio.removeEventListener('timeupdate', update);
        for (const event of audioEvents) audio.removeEventListener(event, resync);
      }
      updateRef.current = () => {};
    };
  }, [lines, duration, offset, enabled, youtube, trackId, externalTime, revision]);

  useEffect(() => {
    if (!enabled) updateRef.current();
  }, [musicProgress, enabled]);
  return null;
}
