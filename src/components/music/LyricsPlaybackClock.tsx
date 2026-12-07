import { useEffect, useRef } from 'react';
import { globalAudio, useAppSlice } from '../../store/AppContext';
import { generalYtControl } from '../../lib/ytEngine';
import { lyricIndex, type LyricLine } from '../../lib/lyrics';
import { buildLyricSweep, computeAutoIntroAlignment, detectLyricGap, lyricSweepProgress, type LyricGapState } from '../../lib/lyricsTiming';
import { sampleAudioMetrics } from '../../lib/audioAnalyser';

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
    let sampledAt = 0;
    let smoothedClock = NaN;
    let lastTickNow = performance.now();
    let lastPoll = -Infinity;
    let lastEnergyEmit = 0;
    let lastGapActive = false;
    let lastGapBefore = -2;
    let lastGapProgress = -1;
    let silenceMs = 0;
    let nonVocalMs = 0;
    let sustainedVocalMs = 0;
    let autoShift = 0;
    let introChecked = false;
    let latchedGapStart: number | null = null;
    let lineEnteredAt = performance.now();
    let prevRawProg = 0;
    let visualProg = 0;
    const isEmbedded = Boolean(externalTime || (youtube && generalYtControl.directAudioTrackId !== trackId));
    const useSweep = Boolean(onLineProgressRef.current);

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
          sampledAt = now;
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

      const energySample = !isEmbedded && enabled ? sampleAudioMetrics(globalAudio, true) : null;
      if (energySample && onEnergyRef.current && now - lastEnergyEmit >= 32) {
        lastEnergyEmit = now;
        onEnergyRef.current(energySample.rms, energySample.bass, energySample.db, energySample.vocalIntensity);
      }

      if (!introChecked && energySample && offset === 0 && !isEmbedded) {
        if (rawSec > 16) {
          introChecked = true;
        } else if (energySample.vocalActive && energySample.vocalDb > -32) {
          sustainedVocalMs += frameDtMs;
          if (sustainedVocalMs >= 350) {
            const firstVocalAt = Math.max(0, rawSec - 0.35);
            autoShift = computeAutoIntroAlignment(firstVocalAt, lines, duration);
            introChecked = true;
          }
        } else {
          sustainedVocalMs = 0;
        }
      }

      const adjusted = rawSec - offset - (offset === 0 ? autoShift : 0);

      const index = lyricIndex(lines, adjusted);
      if (index !== previous) {
        previous = index;
        prevRawProg = 0;
        visualProg = 0;
        silenceMs = 0;
        nonVocalMs = 0;
        latchedGapStart = null;
        lineEnteredAt = now;
        if (onLineProgressRef.current && index >= 0) {
          sweep = buildLyricSweep(lines[index], lines[index + 1]?.time ?? duration);
        }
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

      if (
        onGapRef.current &&
        (gap.active !== lastGapActive ||
          gap.beforeIndex !== lastGapBefore ||
          (gap.active && Math.abs(gap.progress - lastGapProgress) >= 0.03))
      ) {
        lastGapActive = gap.active;
        lastGapBefore = gap.beforeIndex;
        lastGapProgress = gap.progress;
        onGapRef.current(gap);
      }

      if (onLineProgressRef.current && index >= 0 && !gap.active) {
        const rawProg = lyricSweepProgress(sweep, adjusted);
        const currentLine = lines[index];
        if (currentLine && !currentLine.words?.length && energySample) {
          const isQuietVocal = energySample.isSilent || energySample.instrumentalOnly || (!energySample.vocalActive && energySample.db < 0.22);
          silenceMs = isQuietVocal ? Math.min(2500, silenceMs + frameDtMs) : 0;
          const elapsedSinceEntry = now - lineEnteredAt;
          if (rawProg < prevRawProg - 0.04) {
            visualProg = rawProg;
          } else if (isQuietVocal && elapsedSinceEntry < 1200 && energySample.vocalOnset <= 0.14 && visualProg <= 0.04) {
            // Wait gently before sweeping ahead when a new LRC line begins under instrumental silence.
            visualProg = Math.min(0.03, Math.max(visualProg, rawProg * 0.08));
          } else {
            const dProg = Math.max(0, rawProg - prevRawProg);
            if (silenceMs >= 85) {
              visualProg = Math.min(1, visualProg + dProg * 0.12);
            } else {
              const dbBoost = Number.isFinite(energySample.db)
                ? Math.max(0, Math.min(0.16, (energySample.db - 0.34) * 0.34))
                : 0;
              const pace = 0.86 + energySample.vocalIntensity * 0.26 + energySample.vocalOnset * 0.16 + dbBoost;
              const catchup = Math.max(0, rawProg - visualProg) * (energySample.vocalActive ? 0.34 : 0.18);
              visualProg = Math.min(1, visualProg + dProg * pace + catchup);
              visualProg = Math.max(rawProg - 0.04, Math.min(rawProg + 0.015, visualProg));
            }
          }
          prevRawProg = rawProg;
          onLineProgressRef.current(index, Math.max(0, Math.min(1, visualProg)), adjusted);
        } else {
          prevRawProg = rawProg;
          visualProg = rawProg;
          onLineProgressRef.current(index, rawProg, adjusted);
        }
      }
    };

    const schedule = () => {
      if (cancelled || timer || rafId || !enabled || document.hidden) return;
      if (useSweep) {
        // Run smooth frame pacing for word-by-word sweep (throttled lightly at ~33ms on idle)
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          if (cancelled || document.hidden) return;
          update();
          schedule();
        });
      } else {
        timer = window.setTimeout(() => {
          timer = 0;
          if (cancelled || document.hidden) return;
          update();
          schedule();
        }, 70);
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
    const audioEvents = ['seeking', 'seeked', 'loadedmetadata', 'play', 'pause', 'ratechange', 'emptied'] as const;
    if (!externalTime) {
      if (!enabled) globalAudio.addEventListener('timeupdate', update);
      for (const event of audioEvents) globalAudio.addEventListener(event, resync);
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
        globalAudio.removeEventListener('timeupdate', update);
        for (const event of audioEvents) globalAudio.removeEventListener(event, resync);
      }
      updateRef.current = () => {};
    };
  }, [lines, duration, offset, enabled, youtube, trackId, externalTime, revision]);

  useEffect(() => {
    if (!enabled) updateRef.current();
  }, [musicProgress, enabled]);
  return null;
}
