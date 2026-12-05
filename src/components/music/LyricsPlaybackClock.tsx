import { useEffect, useRef } from 'react';
import { globalAudio, useAppSlice } from '../../store/AppContext';
import { generalYtControl } from '../../lib/ytEngine';
import { lyricIndex, type LyricLine } from '../../lib/lyrics';
import { buildLyricSweep, lyricSweepProgress } from '../../lib/lyricsTiming';

export default function LyricsPlaybackClock({
  lines, duration, offset, onActive, onLineProgress, enabled, youtube, trackId, externalTime, revision,
}: {
  lines: LyricLine[];
  duration: number;
  offset: number;
  onActive: (index: number) => void;
  onLineProgress?: (index: number, progress: number) => void;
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

  useEffect(() => {
    let previous = -2;
    let sweep: ReturnType<typeof buildLyricSweep> = [];
    let timer = 0;
    let cancelled = false;
    let sample = NaN;
    let sampledAt = 0;
    let lastPoll = -Infinity;
    const cadence = onLineProgress ? 33 : 85;

    const readTime = () => {
      const embedTime = externalTime ?? (youtube && generalYtControl.directAudioTrackId !== trackId ? generalYtControl.getTime : undefined);
      if (!embedTime) {
        if (youtube && generalYtControl.directAudioTrackId !== trackId) return progress.current * duration;
        return globalAudio.currentTime;
      }
      const now = performance.now();
      if (!enabled || now - lastPoll >= 100) {
        lastPoll = now;
        const raw = embedTime();
        if (Number.isFinite(raw) && raw >= 0) {
          if (raw !== sample || !enabled) sampledAt = now;
          sample = raw;
        }
      }
      if (!Number.isFinite(sample)) return externalTime ? 0 : progress.current * duration;
      return sample + (enabled ? Math.min(0.12, (now - sampledAt) / 1000) : 0);
    };

    const update = () => {
      const raw = readTime();
      const adjusted = (Number.isFinite(raw) ? raw : 0) - offset;
      const index = lyricIndex(lines, adjusted);
      if (index !== previous) {
        previous = index;
        if (onLineProgress && index >= 0) {
          sweep = buildLyricSweep(lines[index], lines[index + 1]?.time ?? duration);
        }
        onActive(index);
      }
      if (onLineProgress && index >= 0) onLineProgress(index, lyricSweepProgress(sweep, adjusted));
    };

    const schedule = () => {
      if (cancelled || timer || !enabled || document.hidden) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if (document.hidden) return;
        update();
        schedule();
      }, cadence);
    };
    const resync = () => {
      sample = NaN;
      lastPoll = -Infinity;
      update();
    };
    const onVisibility = () => {
      if (document.hidden) {
        window.clearTimeout(timer);
        timer = 0;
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
      document.removeEventListener('visibilitychange', onVisibility);
      if (!externalTime) {
        globalAudio.removeEventListener('timeupdate', update);
        for (const event of audioEvents) globalAudio.removeEventListener(event, resync);
      }
      updateRef.current = () => {};
    };
  }, [lines, duration, offset, onActive, onLineProgress, enabled, youtube, trackId, externalTime, revision]);

  useEffect(() => { if (!enabled) updateRef.current(); }, [musicProgress, enabled]);
  return null;
}
