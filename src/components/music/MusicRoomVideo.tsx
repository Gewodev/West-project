import { useEffect, useRef, useState, type RefObject } from 'react';
import { ensureYouTubeApi } from '../../lib/ytEngine';

export type RoomVideoPlayer = {
  getCurrentTime(): number;
  getDuration(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  cueVideoById(options: { videoId: string; startSeconds: number }): void;
  pauseVideo(): void;
  setVolume(volume: number): void;
  destroy(): void;
  getIframe(): HTMLIFrameElement;
};

type PlayerEvent = { target: RoomVideoPlayer; data?: number };

export default function MusicRoomVideo({ id, start, autoplay, volume, player, onState, onAudio }: {
  id: string;
  start: number;
  autoplay: boolean;
  volume: number;
  player: RefObject<RoomVideoPlayer | null>;
  onState: (playing: boolean, duration: number) => void;
  onAudio: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const currentVolume = useRef(volume);
  currentVolume.current = volume;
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
    };
    const timeout = window.setTimeout(unavailable, 14000);
    void ensureYouTubeApi().then(ready => {
      if (!mounted) return;
      const youtube = (window as Window & { YT?: { Player: new (node: HTMLElement, options: object) => RoomVideoPlayer } }).YT;
      if (!ready || !youtube) { unavailable(); return; }
      const target = document.createElement('div');
      container.replaceChildren(target);
      instance = new youtube.Player(target, {
        videoId: id,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: Number(autoplay), start: Math.floor(start), controls: 1, playsinline: 1, rel: 0,
          origin: window.location.origin, widget_referrer: 'https://com.west.studio/',
        },
        events: {
          onReady: ({ target: readyPlayer }: PlayerEvent) => {
            if (!mounted) return;
            window.clearTimeout(timeout);
            player.current = readyPlayer;
            readyPlayer.getIframe().title = 'Video de YouTube';
            readyPlayer.setVolume(Math.round(currentVolume.current * 100));
            if (start > 0) {
              if (autoplay) readyPlayer.seekTo(start, true);
              else readyPlayer.cueVideoById({ videoId: id, startSeconds: start });
            }
            setStatus('ready');
            onState(false, readyPlayer.getDuration());
          },
          onStateChange: ({ target: livePlayer, data }: PlayerEvent) => {
            if (mounted && player.current === livePlayer) onState(data === 1, livePlayer.getDuration());
          },
          onError: unavailable,
        },
      });
    }).catch(unavailable);

    return () => {
      mounted = false;
      window.clearTimeout(timeout);
      if (player.current === instance) player.current = null;
      instance?.destroy();
    };
  }, [id, start, autoplay, onState, player]);

  useEffect(() => { player.current?.setVolume(Math.round(volume * 100)); }, [player, volume]);
  useEffect(() => {
    const pauseHiddenVideo = () => { if (document.hidden) player.current?.pauseVideo(); };
    document.addEventListener('visibilitychange', pauseHiddenVideo);
    return () => document.removeEventListener('visibilitychange', pauseHiddenVideo);
  }, [player]);

  return <div className="quiet-room-video-frame">
    <div ref={host} className="quiet-room-video-host" aria-hidden={status !== 'ready'} />
    {status === 'loading' && <p role="status">Cargando video…</p>}
    {status === 'unavailable' && <div className="quiet-room-video-message">
      <p>YouTube no pudo reproducir este video aquí.</p>
      <button type="button" onClick={onAudio}>Volver al audio</button>
      <a href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noreferrer">Abrir en YouTube</a>
    </div>}
  </div>;
}
