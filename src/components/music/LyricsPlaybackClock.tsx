import { useEffect, useRef } from 'react';
import { globalAudio, useAppSelector, useAppSnapshot } from '../../store/AppContext';
import { generalYtControl } from '../../lib/ytEngine';
import { lyricIndex, type LyricLine } from '../../lib/lyrics';
import { buildLyricSweep, createLyricMediaClock, detectLyricGap, lyricSweepProgress, type LyricGapState } from '../../lib/lyricsTiming';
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
  timeRef,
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
  /** Lets the panel ask for the exact second that is sounding. */
  timeRef?: { current: (() => number) | null };
}) {
  const getSnapshot = useAppSnapshot();
  const pausedProgress = useAppSelector(state => enabled ? null : state.musicProgress);
  const updateRef = useRef<() => void>(() => {});
  const onActiveRef = useRef(onActive);
  onActiveRef.current = onActive;
  const onLineProgressRef = useRef(onLineProgress);
  onLineProgressRef.current = onLineProgress;
  const onGapRef = useRef(onGapChange);
  onGapRef.current = onGapChange;
  const onEnergyRef = useRef(onAudioEnergy);
  onEnergyRef.current = onAudioEnergy;
  const hasLineProgress = Boolean(onLineProgress);

  useEffect(() => {
    let previous = -2;
    let sweep: ReturnType<typeof buildLyricSweep> = [];
    let timer = 0;
    let rafId = 0;
    let cancelled = false;
    let embeddedClock = createLyricMediaClock();
    let lastEnergyRead = -Infinity;
    let lastAudioTime = NaN;
    let lastGapActive = false;
    let lastGapBefore = -2;
    let lastGapStep = -1;
    let nonVocalMs = 0;
    let latchedGapStart: number | null = null;
    const useSweep = hasLineProgress && lines.some(line => line.words?.length);

    const readTime = (now: number) => {
      const usesYouTubeIframe = youtube && generalYtControl.directAudioTrackId !== trackId;
      const getTime = externalTime ?? (usesYouTubeIframe ? generalYtControl.getTime : undefined);
      if (getTime) {
        const seconds = embeddedClock(getTime(), now, enabled);
        return Number.isFinite(seconds) ? seconds : 0;
      }
      if (usesYouTubeIframe) return getSnapshot().musicProgress * duration;
      return globalAudio.currentTime;
    };

    if (timeRef) timeRef.current = () => readTime(performance.now());

    const update = () => {
      const now = performance.now();
      const raw = readTime(now);
      const rawSec = Number.isFinite(raw) ? raw : 0;

      const useLocalAudio = !externalTime && (!youtube || generalYtControl.directAudioTrackId === trackId);
      const sampleInterval = getPerformanceTier() === 'fluid' ? 66 : 34;
      let audioElapsed = 0;
      let energySample = null;
      if (enabled && useLocalAudio && now - lastEnergyRead >= sampleInterval) {
        audioElapsed = Number.isFinite(lastAudioTime) ? Math.max(0, Math.min(125, (rawSec - lastAudioTime) * 1000)) : 0;
        lastAudioTime = rawSec;
        lastEnergyRead = now;
        if (audioElapsed > 0) {
          energySample = sampleAudioMetrics(globalAudio, true);
          if (energySample) onEnergyRef.current?.(energySample.rms, energySample.bass, energySample.db, energySample.vocalIntensity);
        }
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
          nonVocalMs = Math.min(12000, nonVocalMs + audioElapsed);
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
      embeddedClock = createLyricMediaClock();
      lastEnergyRead = -Infinity;
      lastAudioTime = NaN;
      nonVocalMs = 0;
      latchedGapStart = null;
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
  }, [lines, duration, offset, enabled, youtube, trackId, externalTime, revision, getSnapshot, hasLineProgress]);

  useEffect(() => {
    if (!enabled) updateRef.current();
  }, [pausedProgress, enabled]);
  return null;
}
