import { useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { ensureYouTubeApi } from '../../lib/ytEngine';

export type RoomVideoPlayer = {
  getCurrentTime(): number;
  getDuration(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  cueVideoById(options: { videoId: string; startSeconds: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  setVolume(volume: number): void;
  setPlaybackQuality?: (suggestedQuality: string) => void;
  getAvailableQualityLevels?: () => string[];
  unloadModule?: (mod: string) => void;
  destroy(): void;
  getIframe(): HTMLIFrameElement;
};

type PlayerEvent = { target: RoomVideoPlayer; data?: number };

const requestBestQuality = (p: RoomVideoPlayer) => {
  try {
    const levels = p.getAvailableQualityLevels?.() || [];
    const preferred = ['highres', 'hd2160', 'hd1440', 'hd1080', 'hd720'];
    const best = preferred.find(q => levels.includes(q)) || 'hd1080';
    p.setPlaybackQuality?.(best);
  } catch { /* ignore */ }
};

const suppressCaptions = (p: RoomVideoPlayer) => {
  try {
    p.unloadModule?.('captions');
    p.unloadModule?.('cc');
  } catch { /* ignore */ }
};

export default function MusicRoomVideo({
  id,
  start,
  autoplay,
  volume,
  player,
  loop = false,
  onState,
  onEnded,
  onAudio,
  onStageClick,
  onStageContextMenu,
}: {
  id: string;
  start: number;
  autoplay: boolean;
  volume: number;
  player: RefObject<RoomVideoPlayer | null>;
  loop?: boolean;
  onState: (playing: boolean, duration: number) => void;
  onEnded?: () => void;
  onAudio: () => void;
  onStageClick?: () => void;
  onStageContextMenu?: (e: MouseEvent) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const currentVolume = useRef(volume);
  currentVolume.current = volume;
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const onAudioRef = useRef(onAudio);
  onAudioRef.current = onAudio;
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    let mounted = true;
    let instance: RoomVideoPlayer | undefined;
    const unavailable = () => {
      if (!mounted) return;
      window.clearTimeout(timeout);
      player.current = null;
      instance?.destroy();
      instance = undefined;
      setStatus('unavailable');
      onState(false, 0);
      onAudioRef.current();
    };
    const timeout = window.setTimeout(unavailable, 14000);
    void ensureYouTubeApi()
      .then(ready => {
        if (!mounted) return;
        const youtube = (
          window as Window & { YT?: { Player: new (node: HTMLElement, options: object) => RoomVideoPlayer } }
        ).YT;
        if (!ready || !youtube) {
          unavailable();
          return;
        }
        const target = document.createElement('div');
        container.replaceChildren(target);
        instance = new youtube.Player(target, {
          videoId: id,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: Number(autoplay),
            start: Math.floor(start),
            controls: 0,
            cc_load_policy: 0,
            iv_load_policy: 3,
            disablekb: 1,
            fs: 0,
            playsinline: 1,
            rel: 0,
            vq: 'hd1080',
            modestbranding: 1,
            origin: window.location.origin,
            widget_referrer: 'https://com.west.studio/',
          },
          events: {
            onReady: ({ target: readyPlayer }: PlayerEvent) => {
              if (!mounted) return;
              window.clearTimeout(timeout);
              player.current = readyPlayer;
              readyPlayer.getIframe().title = 'Video de YouTube';
              readyPlayer.setVolume(Math.round(currentVolume.current * 100));
              requestBestQuality(readyPlayer);
              suppressCaptions(readyPlayer);
              if (autoplay) {
                if (start > 0) readyPlayer.seekTo(start, true);
                readyPlayer.playVideo();
                onState(true, readyPlayer.getDuration());
              } else {
                if (start > 0) readyPlayer.cueVideoById({ videoId: id, startSeconds: start });
                onState(false, readyPlayer.getDuration());
              }
              setStatus('ready');
            },
            onStateChange: ({ target: livePlayer, data }: PlayerEvent) => {
              if (!mounted || player.current !== livePlayer) return;
              if (data === 1 || data === 3) {
                requestBestQuality(livePlayer);
                suppressCaptions(livePlayer);
              }
              if (data === 0) {
                if (loopRef.current) {
                  livePlayer.seekTo(0, true);
                  livePlayer.playVideo();
                  onState(true, livePlayer.getDuration());
                } else {
                  onState(false, livePlayer.getDuration());
                  onEndedRef.current?.();
                }
                return;
              }
              onState(data === 1, livePlayer.getDuration());
            },
            onError: unavailable,
          },
        });
      })
      .catch(unavailable);

    return () => {
      mounted = false;
      window.clearTimeout(timeout);
      if (player.current === instance) player.current = null;
      instance?.destroy();
    };
  }, [id, start, autoplay, onState, player]);

  useEffect(() => {
    player.current?.setVolume(Math.round(volume * 100));
  }, [player, volume]);

  useEffect(() => {
    const pauseHiddenVideo = () => {
      if (document.hidden) player.current?.pauseVideo();
    };
    document.addEventListener('visibilitychange', pauseHiddenVideo);
    return () => document.removeEventListener('visibilitychange', pauseHiddenVideo);
  }, [player]);

  return (
    <div className="quiet-room-video-frame">
      <div ref={host} className="quiet-room-video-host" aria-hidden={status !== 'ready'} />
      {status !== 'unavailable' && (
        <div
          className="quiet-room-video-shield"
          onClick={onStageClick}
          onContextMenu={onStageContextMenu}
          aria-hidden="true"
        />
      )}
      {status === 'loading' && <p role="status">Cargando video…</p>}
      {status === 'unavailable' && (
        <div className="quiet-room-video-message">
          <p>YouTube no pudo reproducir este video aquí.</p>
          <button type="button" onClick={onAudio}>
            Volver al audio
          </button>
          <a href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer">
            Abrir en YouTube
          </a>
        </div>
      )}
    </div>
  );
}
