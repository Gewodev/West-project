import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { convertFileSrc, isTauri } from '@tauri-apps/api/core';
import type { CanvasClipResult } from '../../lib/canvasClip';

export default function MusicRoomCanvasClip({
  clip,
  coverUrl,
  playing,
  onStageClick,
  onStageContextMenu,
  onFallback,
}: {
  clip: Extract<CanvasClipResult, { kind: 'clip' | 'artwork-motion' }>;
  coverUrl?: string;
  playing: boolean;
  onStageClick?: () => void;
  onStageContextMenu?: (e: MouseEvent) => void;
  onFallback: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [fading, setFading] = useState(false);
  const [ready, setReady] = useState(clip.kind !== 'clip');
  const failedRef = useRef(false);
  const loopLockRef = useRef(false);

  const resolvedCover = useMemo(() => {
    if (!coverUrl) return '';
    return isTauri() && /^(?:[A-Za-z]:[\\/]|\\\\)/.test(coverUrl) ? convertFileSrc(coverUrl) : coverUrl;
  }, [coverUrl]);

  useEffect(() => {
    failedRef.current = false;
    loopLockRef.current = false;
    setFading(false);
    setReady(clip.kind !== 'clip');
  }, [clip.kind, clip.kind === 'clip' ? clip.url : '']);

  useEffect(() => {
    if (clip.kind !== 'clip') return;
    const video = videoRef.current;
    if (!video) return;
    if (playing) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [clip.kind, playing]);

  const clipStart = clip.kind === 'clip' ? Math.max(0, clip.loopStart) : 0;
  const clipDuration = clip.kind === 'clip' ? Math.max(6, clip.loopDuration) : 20;

  return (
    <div className="quiet-room-video-frame is-canvas-native">
      {resolvedCover && (
        <img
          className={`quiet-room-canvas-art ${clip.kind === 'clip' ? 'is-backdrop' : ''}`}
          data-playing={playing}
          src={resolvedCover}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
        />
      )}
      {clip.kind === 'clip' && (
        <video
          ref={videoRef}
          className={`quiet-room-canvas-video ${ready && !fading ? 'is-visible' : ''}`}
          src={clip.url}
          muted
          playsInline
          autoPlay={playing}
          preload="auto"
          disablePictureInPicture
          disableRemotePlayback
          onLoadedMetadata={() => {
            const v = videoRef.current;
            if (!v) return;
            const dur = Number.isFinite(v.duration) ? v.duration : 0;
            const safeStart = dur > 4 ? Math.min(clipStart, Math.max(0, dur - 6)) : 0;
            if (safeStart > 0.2) {
              try {
                v.currentTime = safeStart;
              } catch { /* ignore */ }
            }
            if (playing) void v.play().catch(() => {});
          }}
          onCanPlay={() => setReady(true)}
          onTimeUpdate={() => {
            const v = videoRef.current;
            if (!v || loopLockRef.current) return;
            const dur = Number.isFinite(v.duration) ? v.duration : 0;
            if (dur <= 1) return;
            const startAt = Math.min(clipStart, Math.max(0, dur - 6));
            const endAt = Math.min(dur - 0.22, startAt + clipDuration);
            if (v.currentTime >= endAt) {
              loopLockRef.current = true;
              setFading(true);
              window.setTimeout(() => {
                const target = videoRef.current;
                if (target) {
                  try {
                    target.currentTime = startAt;
                  } catch { /* ignore */ }
                  if (playing) void target.play().catch(() => {});
                }
                setFading(false);
                loopLockRef.current = false;
              }, 200);
            }
          }}
          onError={() => {
            if (failedRef.current) return;
            failedRef.current = true;
            onFallback();
          }}
        />
      )}
      <div
        className="quiet-room-video-shield"
        onClick={onStageClick}
        onContextMenu={onStageContextMenu}
        aria-hidden="true"
      />
    </div>
  );
}
