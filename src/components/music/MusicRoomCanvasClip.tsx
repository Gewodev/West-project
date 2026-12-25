import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import type { CanvasClipResult } from '../../lib/canvasClip';
import { measureLetterboxFraction, paletteFromPixels } from '../../lib/imagePalette';
import { usePerformanceProfile } from '../../lib/performanceProfile';

export default function MusicRoomCanvasClip({
  clip,
  coverUrl,
  playing,
  letterboxScale,
  onFramePalette,
  onStageClick,
  onStageContextMenu,
  onFallback,
  videoRef,
}: {
  clip: Extract<CanvasClipResult, { kind: 'clip' }>;
  coverUrl?: string;
  playing: boolean;
  letterboxScale?: number;
  onFramePalette?: (url: string, palette: ReturnType<typeof paletteFromPixels>) => void;
  onStageClick?: () => void;
  onStageContextMenu?: (e: MouseEvent) => void;
  onFallback: () => void;
  /** Shared with the background, which takes its light from the clip. */
  videoRef: RefObject<HTMLVideoElement | null>;
}) {
  const { tier } = usePerformanceProfile();
  const [ready, setReady] = useState(false);
  const [detectedScale, setDetectedScale] = useState(1);
  const failedRef = useRef(false);
  const frameScannedRef = useRef(false);

  const resolvedCover = useMemo(() => {
    if (!coverUrl) return '';
    return isTauri() && /^(?:[A-Za-z]:[\\/]|\\\\)/.test(coverUrl) ? convertFileSrc(coverUrl) : coverUrl;
  }, [coverUrl]);

  const synchronizePlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (playing && !document.hidden) void video.play().catch(() => {});
    else if (!video.paused) video.pause();
  }, [playing]);

  useEffect(() => {
    synchronizePlayback();
    document.addEventListener('visibilitychange', synchronizePlayback);
    return () => document.removeEventListener('visibilitychange', synchronizePlayback);
  }, [synchronizePlayback]);

  // React owns the src for the life of this keyed element. Pause on disposal,
  // without removing src on a pause, visibility change or Strict Mode cleanup.
  useEffect(() => {
    const video = videoRef.current;
    return () => video?.pause();
  }, []);

  function clipStart(video: HTMLVideoElement) {
    if (!Number.isFinite(video.duration) || video.duration <= 6) return 0;
    return Math.max(0, Math.min(clip.loopStart, video.duration - 6));
  }

  function inspectFrame(video: HTMLVideoElement) {
    if (frameScannedRef.current || video.seeking || !video.videoWidth || !video.videoHeight) return;
    frameScannedRef.current = true;

    // One small readback from the actual clip when the provider allows canvas
    // access. Otherwise the room uses the official video's poster measurement.
    try {
      const sample = document.createElement('canvas');
      sample.width = 48;
      sample.height = 32;
      const painter = sample.getContext('2d');
      if (!painter) return;
      painter.drawImage(video, 0, 0, sample.width, sample.height);
      const pixels = painter.getImageData(0, 0, sample.width, sample.height);
      const bars = video.videoWidth / video.videoHeight >= 1.4
        ? measureLetterboxFraction(pixels.data, pixels.width, pixels.height) : 0;
      if (bars >= .035) setDetectedScale(Math.min(1.9, 1.025 / (1 - 2 * bars)));
      const border = Math.round(pixels.height * bars) * pixels.width * 4;
      const colors = pixels.data.subarray(border, pixels.data.length - border);
      if (colors.some((value, index) => index % 4 !== 3 && value > 22)) onFramePalette?.(clip.url, paletteFromPixels(colors));
    } catch {
      // Cross-origin video stays playable even when the browser forbids sampling.
    }
  }

  const zoom = Math.max(1, detectedScale, letterboxScale || 1);

  return (
    <div className="quiet-room-video-frame is-canvas-native" data-ready={ready}>
      {resolvedCover && (
        <img
          className={ready ? 'quiet-room-canvas-art is-backdrop is-hidden' : 'quiet-room-canvas-art is-backdrop'}
          src={resolvedCover}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
        />
      )}
      <video
        ref={videoRef}
        className={ready ? 'quiet-room-canvas-video is-visible' : 'quiet-room-canvas-video'}
        style={{ scale: zoom }}
        src={clip.url}
        muted
        playsInline
        preload={tier === 'fluid' ? 'metadata' : 'auto'}
        disablePictureInPicture
        disableRemotePlayback
        onLoadedMetadata={event => {
          const video = event.currentTarget;
          const start = clipStart(video);
          if (start > 0.2) video.currentTime = start;
          synchronizePlayback();
        }}
        onLoadedData={event => {
          if (!event.currentTarget.seeking) inspectFrame(event.currentTarget);
          setReady(true);
        }}
        onSeeked={event => inspectFrame(event.currentTarget)}
        onTimeUpdate={event => {
          const video = event.currentTarget;
          if (video.seeking || video.paused || !Number.isFinite(video.duration) || video.duration <= 1) return;
          const start = clipStart(video);
          const end = Math.min(video.duration - 0.12, start + Math.max(6, clip.loopDuration));
          if (video.currentTime >= end) video.currentTime = start;
        }}
        onEnded={event => {
          event.currentTarget.currentTime = clipStart(event.currentTarget);
          synchronizePlayback();
        }}
        onError={() => {
          if (failedRef.current) return;
          failedRef.current = true;
          onFallback();
        }}
      />
      <div
        className="quiet-room-video-shield"
        onClick={onStageClick}
        onContextMenu={onStageContextMenu}
        aria-hidden="true"
      />
    </div>
  );
}
