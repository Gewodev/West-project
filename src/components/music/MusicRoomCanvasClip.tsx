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
  clip: Extract<CanvasClipResult, { kind: 'clip' }>;
  coverUrl?: string;
  playing: boolean;
  onStageClick?: () => void;
  onStageContextMenu?: (e: MouseEvent) => void;
  onFallback: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [fading, setFading] = useState(false);
  const [ready, setReady] = useState(false);
  const [cropScale, setCropScale] = useState(1.12);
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
    setReady(false);
    setCropScale(1.12);
  }, [clip.url]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [playing]);

  const clipStart = Math.max(0, clip.loopStart);
  const clipDuration = Math.max(6, clip.loopDuration);

  return (
    <div className="quiet-room-video-frame is-canvas-native">
      {resolvedCover && (
        <img
          className={`quiet-room-canvas-art is-backdrop ${ready ? 'is-hidden' : ''}`}
          src={resolvedCover}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
        />
      )}
      <video
        ref={videoRef}
        className={`quiet-room-canvas-video ${ready && !fading ? 'is-visible' : ''}`}
        style={{ transform: `scale(${cropScale})` }}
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
          if (v.videoWidth > 0 && v.videoHeight > 0) {
            const ratio = v.videoWidth / v.videoHeight;
            const shortEdge = Math.min(v.videoWidth, v.videoHeight);
            setCropScale(shortEdge >= 720 && ratio >= 1.65 ? 1.10 : shortEdge >= 720 && ratio >= 1.25 ? 1.05 : 1.02);
          }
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
      <div
        className="quiet-room-video-shield"
        onClick={onStageClick}
        onContextMenu={onStageContextMenu}
        aria-hidden="true"
      />
    </div>
  );
}
