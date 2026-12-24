import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { peaksOfBuffer } from '../../lib/audioRecorderEngine';
import { loadVoiceClipAudio, patchVoiceClip, type VoiceClipMeta } from '../../lib/voiceClipStore';

export const PLAYBACK_RATES = [1, 1.25, 1.5, 1.75, 2] as const;
export type PlaybackRate = (typeof PLAYBACK_RATES)[number];

export interface ClipPlayer {
  status: 'loading' | 'ready' | 'failed';
  playing: boolean;
  rate: PlaybackRate;
  durationSec: number;
  time: () => number;
  /** Runs while it plays and after every jump, without drawing the screen again. */
  subscribe: (listener: (sec: number) => void) => () => void;
  toggle: () => void;
  seek: (sec: number, play?: boolean) => void;
  setRate: (rate: PlaybackRate) => void;
}

const MAX_DECODE_SEC = 30 * 60;

/** Recordings made before 6.56 only kept the shape of their last seconds. */
async function repairPeaks(clip: VoiceClipMeta, audio: Blob) {
  if (clip.waveformVersion === 2 || clip.durationSec > MAX_DECODE_SEC) return;
  // A low rate is enough to draw and keeps the memory small.
  const buffer = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await audio.arrayBuffer());
  await patchVoiceClip(clip.id, { waveformPeaks: peaksOfBuffer(buffer, 600), waveformVersion: 2 });
}

export function useClipPlayer(clip: VoiceClipMeta | null): ClipPlayer {
  const audio = useRef<HTMLAudioElement | null>(null);
  const listeners = useRef(new Set<(sec: number) => void>());
  const wanted = useRef<number | null>(null);
  const [status, setStatus] = useState<ClipPlayer['status']>('loading');
  const [playing, setPlaying] = useState(false);
  const [rate, setRateState] = useState<PlaybackRate>(1);
  const rateRef = useRef<PlaybackRate>(1);
  const id = clip?.id ?? null;
  const durationSec = clip?.durationSec ?? 0;
  const clipRef = useRef(clip);
  clipRef.current = clip;

  const time = useCallback(() => wanted.current ?? audio.current?.currentTime ?? 0, []);
  const emit = useCallback(() => {
    const now = time();
    for (const listener of listeners.current) listener(now);
  }, [time]);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    let url = '';
    let frame = 0;
    const element = new Audio();
    const loop = () => {
      emit();
      frame = element.paused ? 0 : requestAnimationFrame(loop);
    };
    element.preload = 'metadata';
    element.onplay = () => {
      setPlaying(true);
      if (!frame) loop();
    };
    element.onpause = () => {
      setPlaying(false);
      emit();
    };
    element.onended = () => { element.currentTime = 0; };
    element.onseeked = () => {
      if (!alive || wanted.current === null) return;
      wanted.current = null;
      emit();
    };
    element.onerror = () => { if (alive) setStatus('failed'); };
    element.onloadedmetadata = () => {
      const open = () => {
        element.playbackRate = rateRef.current;
        if (wanted.current !== null) element.currentTime = wanted.current;
        if (alive) setStatus('ready');
      };
      if (Number.isFinite(element.duration)) return open();
      // The browser records without writing the length. Going to the end makes it find it,
      // and from then on every jump is exact.
      element.ontimeupdate = () => {
        element.ontimeupdate = null;
        element.currentTime = wanted.current ?? 0;
        open();
      };
      element.currentTime = Number.MAX_SAFE_INTEGER;
    };
    audio.current = element;
    wanted.current = null;
    setStatus('loading');
    setPlaying(false);
    void loadVoiceClipAudio(id).then(blob => {
      if (!alive) return;
      if (!blob?.size) return setStatus('failed');
      url = URL.createObjectURL(blob);
      element.src = url;
      if (clipRef.current) void repairPeaks(clipRef.current, blob).catch(() => {});
    }).catch(() => { if (alive) setStatus('failed'); });
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      element.pause();
      element.removeAttribute('src');
      element.load();
      if (url) URL.revokeObjectURL(url);
      audio.current = null;
    };
  }, [id, emit]);

  const toggle = useCallback(() => {
    const element = audio.current;
    if (!element?.src) return;
    if (element.paused) void element.play().catch(() => {});
    else element.pause();
  }, []);

  const seek = useCallback((sec: number, play = false) => {
    const element = audio.current;
    if (!element) return;
    const target = Math.max(0, Math.min(durationSec, sec));
    wanted.current = target;
    if (element.readyState > 0) element.currentTime = target;
    if (play && element.src) void element.play().catch(() => {});
    emit();
  }, [durationSec, emit]);

  const setRate = useCallback((next: PlaybackRate) => {
    rateRef.current = next;
    setRateState(next);
    if (audio.current) audio.current.playbackRate = next;
  }, []);

  const subscribe = useCallback((listener: (sec: number) => void) => {
    listeners.current.add(listener);
    return () => { listeners.current.delete(listener); };
  }, []);

  return useMemo(() => ({ status, playing, rate, durationSec, time, subscribe, toggle, seek, setRate }),
    [status, playing, rate, durationSec, time, subscribe, toggle, seek, setRate]);
}
