import { createPortal } from 'react-dom';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  Music,
  Play,
  Pause,
  Heart,
  X,
  SkipForward,
  SkipBack,
  Volume2,
  VolumeX,
  AlignLeft,
  Film,
  Check,
  Sparkles,
  Image as ImageIcon,
} from 'lucide-react';
import { globalAudio, useAppSlice, useAppSnapshot } from '../../store/AppContext';
import { useCoverPalette } from '../../hooks/useCoverPalette';
import { useMusicTransport } from '../../lib/musicTransport';
import { cleanMusicDisplayText } from '../../lib/textSanitize';
import SongArtwork from './SongArtwork';
import LyricsPanel from './LyricsPanel';
import MusicTimeline from './MusicTimeline';
import SymbioteAuraBackground, { type RoomBackdropMode } from './SymbioteAuraBackground';
import MusicRoomVideo, { type RoomVideoPlayer } from './MusicRoomVideo';
import { extractYouTubeId, generalYtControl } from '../../lib/ytEngine';
import { findOfficialMusicVideo } from '../../lib/youtubeMusic';

const ROOM_EFFECTS = [
  { id: 'mesh', label: 'Fluido' },
  { id: 'reactive', label: 'Pulso' },
  { id: 'ambient', label: 'Ambiente' },
  { id: 'still', label: 'Portada fija' },
  { id: 'clear', label: 'Limpio' },
] as const;
type RoomEffect = typeof ROOM_EFFECTS[number]['id'];
type VideoStyle = 'split' | 'canvas';
type VideoSession = { id: string; trackId: string; start: number; resumeAudio: boolean };

export default function MusicListeningRoom({ onBack }: { onBack: () => void }) {
  const [lyrics, setLyrics] = useState(() => sessionStorage.getItem('apheka_room_lyrics') === 'true');
  const [splitTranslation, setSplitTranslation] = useState(false);
  const [effect, setEffect] = useState<RoomEffect>(() => {
    const saved = localStorage.getItem('west_room_effect') as RoomBackdropMode | null;
    return saved === 'still' || saved === 'clear' || saved === 'ambient' || saved === 'reactive' || saved === 'mesh'
      ? saved
      : 'mesh';
  });
  const [videoStyle, setVideoStyle] = useState<VideoStyle>(() =>
    localStorage.getItem('west_room_video_style') === 'split' ? 'split' : 'canvas'
  );
  const [isHalfScreen, setIsHalfScreen] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 980px)').matches : false
  );
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 980px)');
    const sync = () => setIsHalfScreen(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const update = () => setLyrics(sessionStorage.getItem('apheka_room_lyrics') === 'true');
    window.addEventListener('apheka:music-room', update);
    return () => window.removeEventListener('apheka:music-room', update);
  }, []);

  const a = useAppSlice([
    'tracks',
    'currentTrackId',
    'isPlayingMusic',
    'youtubeVideoUrl',
    'repeatMode',
    'toggleMusicPlayback',
    'toggleTrackFavorite',
    'musicVolume',
    'setMusicVolume',
    'updateTrack',
    'settings',
  ]);
  const readState = useAppSnapshot();
  const track = a.tracks.find(t => t.id === a.currentTrackId);
  const candidateVideoId = track?.catalogId?.startsWith('ytm:') ? track.catalogId.slice(4)
    : track?.source === 'youtube' ? extractYouTubeId(track.url || '') : null;
  const directVideoId = !a.settings.musicOffline && candidateVideoId && /^[\w-]{11}$/.test(candidateVideoId) ? candidateVideoId : null;
  const [resolvedVideo, setResolvedVideo] = useState<{ trackId: string; id: string } | null>(null);
  useEffect(() => {
    if (!track || directVideoId || a.settings.musicOffline) return;
    if (resolvedVideo?.trackId === track.id) return;
    const controller = new AbortController();
    void findOfficialMusicVideo(track.title, track.artist, track.duration, controller.signal)
      .then(vid => {
        if (vid && !controller.signal.aborted) setResolvedVideo({ trackId: track.id, id: vid });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [track?.id, track?.title, track?.artist, track?.duration, directVideoId, a.settings.musicOffline, resolvedVideo?.trackId]);
  const videoId = directVideoId || (track && !a.settings.musicOffline && resolvedVideo?.trackId === track.id ? resolvedVideo.id : null);
  const [video, setVideo] = useState<VideoSession | null>(null);
  const videoSession = useRef<VideoSession | null>(null);
  const videoPlayer = useRef<RoomVideoPlayer | null>(null);
  const videoEverPlayed = useRef(false);
  const videoPlaying = useRef(false);
  const [videoStatus, setVideoStatus] = useState({ playing: false, duration: 0, revision: 0 });
  const videoMode = Boolean(video && video.trackId === track?.id);

  const readVideoTime = useCallback(() => videoPlayer.current?.getCurrentTime() ?? NaN, []);
  const seekVideo = useCallback((seconds: number) => {
    videoPlayer.current?.seekTo(seconds, true);
    setVideoStatus(previous => ({ ...previous, revision: previous.revision + 1 }));
  }, []);
  const handleVideoState = useCallback((playing: boolean, duration: number) => {
    videoEverPlayed.current ||= playing;
    videoPlaying.current = playing;
    setVideoStatus(previous => ({ playing, duration, revision: previous.revision + 1 }));
  }, []);
  const toggleVideoPlayback = useCallback(() => {
    if (!videoPlayer.current) return;
    if (videoPlaying.current) videoPlayer.current.pauseVideo();
    else videoPlayer.current.playVideo();
  }, []);

  const closeVideo = useCallback(() => {
    const session = videoSession.current;
    if (!session) return;
    videoSession.current = null;
    const position = videoPlayer.current?.getCurrentTime();
    const seconds = Number.isFinite(position) ? position! : session.start;
    const shouldResume = videoEverPlayed.current ? videoPlaying.current : session.resumeAudio;
    videoPlayer.current?.pauseVideo();
    setVideo(null);
    const state = readState();
    if (state.currentTrackId !== session.trackId || state.isPlayingMusic) return;
    const duration = state.musicDuration || state.tracks.find(item => item.id === session.trackId)?.duration || 0;
    if (duration > 0) state.setMusicProgress(Math.max(0, Math.min(1, seconds / duration)));
    if (shouldResume && !state.settings.musicOffline) state.toggleMusicPlayback();
  }, [readState]);

  const openVideo = () => {
    if (!videoId || !track) return;
    const state = readState();
    const useEmbeddedClock = state.youtubeVideoUrl && generalYtControl.directAudioTrackId !== track.id;
    const currentTime = useEmbeddedClock ? generalYtControl.getTime?.() : globalAudio.currentTime;
    const start = Number.isFinite(currentTime) ? Math.max(0, currentTime!) : Math.max(0, state.musicProgress * (state.musicDuration || track.duration || 0));
    const session = { id: videoId, trackId: track.id, start, resumeAudio: state.isPlayingMusic };
    videoEverPlayed.current = false;
    videoPlaying.current = false;
    setVideoStatus({ playing: false, duration: 0, revision: 0 });
    if (state.isPlayingMusic) state.toggleMusicPlayback();
    videoSession.current = session;
    setVideo(session);
  };

  useEffect(() => () => closeVideo(), [closeVideo]);
  useEffect(() => {
    if (video && (!videoMode || a.settings.musicOffline)) closeVideo();
  }, [a.settings.musicOffline, closeVideo, video, videoMode]);
  useEffect(() => {
    if (a.isPlayingMusic && videoSession.current) closeVideo();
  }, [a.isPlayingMusic, closeVideo]);
  const closeRoom = useCallback(() => { closeVideo(); onBack(); }, [closeVideo, onBack]);
  const cover = track?.coverImage || track?.coverUrl;
  const palette = useCoverPalette(cover);
  const transport = useMusicTransport();
  const dialog = useRef<HTMLElement>(null);
  const [dockTarget, setDockTarget] = useState<HTMLElement | null>(null);
  const attachRoom = useCallback((element: HTMLElement | null) => {
    dialog.current = element;
    if (element) setDockTarget(element);
  }, []);

  useEffect(() => {
    const root = document.querySelector('.single-environment') as HTMLElement | null;
    if (root) root.inert = true;
    return () => {
      if (root) root.inert = false;
    };
  }, []);

  useDialogFocus(dialog, true, closeRoom);

  const openContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.max(12, Math.min(e.clientX, window.innerWidth - 238));
    const y = Math.max(12, Math.min(e.clientY, window.innerHeight - 310));
    setCtxMenu({ x, y });
  }, []);

  useEffect(() => {
    if (!ctxMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest('.quiet-room-ctx-menu')) return;
      setCtxMenu(null);
    };
    const onBlur = () => setCtxMenu(null);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [ctxMenu]);

  useEffect(() => {
    setCtxMenu(null);
  }, [track?.id, videoMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (ctxMenu) {
        e.preventDefault();
        setCtxMenu(null);
        return;
      }
      // Do not close listening room if a nested modal (e.g. Arreglar letra) is open
      const nestedModal = document.querySelector('.lyrics-fix-backdrop, .desktop-edit-backdrop, .west-report-backdrop');
      if (nestedModal) return;
      e.preventDefault();
      closeRoom();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeRoom, ctxMenu]);

  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  useEffect(() => {
    if (track?.lyricsHidden) setLyrics(false);
  }, [track?.id, track?.lyricsHidden]);

  const toggleLyrics = useCallback(() => {
    if (track?.lyricsHidden) void a.updateTrack(track.id, { lyricsHidden: false }, true);
    setLyrics(value => {
      const next = !value;
      sessionStorage.setItem('apheka_room_lyrics', String(next));
      return next;
    });
  }, [track?.id, track?.lyricsHidden, a.updateTrack]);

  const halfLyricsOnly = isHalfScreen && !videoMode;
  const effectiveLyricsVisible = halfLyricsOnly || lyrics || videoMode;

  return createPortal(
    <section
      ref={attachRoom}
      className="music-listening-room quiet-room"
      role="dialog"
      aria-modal="true"
      aria-label="Sala de escucha"
      data-lyrics={effectiveLyricsVisible}
      data-half-screen={halfLyricsOnly}
      data-video={videoMode}
      data-video-style={videoMode ? videoStyle : undefined}
      data-translated={effectiveLyricsVisible && splitTranslation}
      data-ambient={effect !== 'clear' && visible && (a.isPlayingMusic || videoStatus.playing)}
      style={
        {
          '--album-surface': palette?.surfaceColor || '#0c0f14',
          '--album-secondary': palette?.secondaryColor || palette?.accentColor || '#1c2430',
          '--album-accent': palette?.accentColor || '#dce4ea',
          '--room-text': palette?.lyricActiveColor || '#f5f7f8',
          '--room-secondary': palette?.lyricSecondaryColor || '#bac5cb',
        } as React.CSSProperties
      }
    >
      {effect !== 'clear' && <SymbioteAuraBackground
        coverUrl={cover}
        colors={palette?.symbioteColors}
        surfaceColor={palette?.surfaceColor}
        isPlaying={a.isPlayingMusic || videoStatus.playing}
        visible={visible}
        mode={effect}
      />}

      <div className="room-close-zone">
        <button className="room-close" aria-label="Cerrar sala de escucha" title="Cerrar (Esc)" onClick={closeRoom}>
          <X size={19} />
        </button>
      </div>

      {halfLyricsOnly && track && (
        <div className="room-half-header" aria-label="Canción actual">
          <strong>{cleanMusicDisplayText(track.title)}</strong>
          <span>{cleanMusicDisplayText(track.artist)}</span>
        </div>
      )}

      <div className="quiet-room-body">
        {videoMode && video ? <div className="quiet-room-video">
          <MusicRoomVideo
            key={video.id}
            id={video.id}
            start={video.start}
            autoplay={video.resumeAudio}
            volume={a.musicVolume}
            player={videoPlayer}
            loop={a.repeatMode === 'one'}
            onState={handleVideoState}
            onStageClick={toggleVideoPlayback}
            onStageContextMenu={openContextMenu}
            onEnded={() => {
              if (transport.hasNext) {
                closeVideo();
                transport.next();
              } else {
                closeVideo();
              }
            }}
            onAudio={closeVideo}
          />
          <div className="quiet-room-video-hover-zone" data-paused={!videoStatus.playing}>
            <div className="quiet-room-video-bar">
              <div className="quiet-room-video-title-bare">
                <h2>{cleanMusicDisplayText(track?.title)}</h2>
                <p>{cleanMusicDisplayText(track?.artist)}</p>
              </div>
              <div className="quiet-room-video-nav">
                {track && (
                  <button
                    type="button"
                    className={`room-half-btn ${track.isFavorite ? 'is-fav' : ''}`}
                    aria-label="Favorita en video"
                    aria-pressed={track.isFavorite}
                    onClick={() => a.toggleTrackFavorite(track.id)}
                  >
                    <Heart size={16} fill={track.isFavorite ? 'currentColor' : 'none'} />
                  </button>
                )}
                <button
                  type="button"
                  className="room-half-btn"
                  aria-label="Anterior en video"
                  disabled={!transport.hasPrevious}
                  onClick={() => { closeVideo(); transport.previous(); }}
                >
                  <SkipBack size={16} />
                </button>
                <button
                  type="button"
                  className="room-half-play is-compact"
                  aria-label={videoStatus.playing ? 'Pausar video' : 'Reproducir video'}
                  onClick={toggleVideoPlayback}
                >
                  {videoStatus.playing ? <Pause size={17} /> : <Play size={17} style={{ marginLeft: 2 }} />}
                </button>
                <button
                  type="button"
                  className="room-half-btn"
                  aria-label="Siguiente en video"
                  disabled={!transport.hasNext}
                  onClick={() => { closeVideo(); transport.next(); }}
                >
                  <SkipForward size={16} />
                </button>
                <button
                  type="button"
                  className="room-half-btn"
                  aria-label={a.musicVolume ? 'Silenciar video' : 'Activar sonido del video'}
                  onClick={() => a.setMusicVolume(a.musicVolume ? 0 : 0.5)}
                >
                  {a.musicVolume ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
              </div>
            </div>
          </div>
        </div> : !halfLyricsOnly && (
          <div className="quiet-room-track">
            {/* Borderless enlarged cover with hover-revealed playback controls + right-click mode menu */}
            <div
              className="quiet-room-cover-stage"
              onContextMenu={openContextMenu}
              onClick={e => {
                if ((e.target as HTMLElement).closest('button, input')) return;
                toggleLyrics();
              }}
            >
              <div className="quiet-room-cover-media">
                {track ? (
                  <SongArtwork track={track} size="fill" eager />
                ) : (
                  <div className="quiet-room-cover-placeholder">
                    <Music size={74} />
                  </div>
                )}
              </div>

              {track && (
                <div className="quiet-room-cover-overlay">
                  <div className="cover-overlay-top">
                    <button
                      type="button"
                      className={`cover-pill-btn ${lyrics ? 'is-active' : ''}`}
                      aria-label={lyrics ? 'Ocultar letra' : 'Mostrar letra'}
                      aria-pressed={lyrics}
                      onClick={toggleLyrics}
                      title={lyrics ? 'Ocultar letra' : 'Mostrar letra'}
                    >
                      <AlignLeft size={15} />
                      <span>{lyrics ? 'Letra activa' : 'Letra'}</span>
                    </button>
                    <button
                      type="button"
                      className={`cover-icon-btn ${track.isFavorite ? 'is-fav' : ''}`}
                      aria-label="Favorita en la sala de escucha"
                      aria-pressed={track.isFavorite}
                      onClick={() => a.toggleTrackFavorite(track.id)}
                      title={track.isFavorite ? 'Quitar de favoritas' : 'Guardar en favoritas'}
                    >
                      <Heart size={18} fill={track.isFavorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>

                  <div className="cover-overlay-transport">
                    <button
                      type="button"
                      className="cover-transport-btn"
                      aria-label="Anterior en sala de escucha"
                      disabled={!transport.hasPrevious}
                      onClick={transport.previous}
                      title="Anterior"
                    >
                      <SkipBack size={24} />
                    </button>
                    <button
                      type="button"
                      className="cover-play-btn"
                      aria-label={a.isPlayingMusic ? 'Pausar en sala de escucha' : 'Reproducir en sala de escucha'}
                      onClick={a.toggleMusicPlayback}
                      title={a.isPlayingMusic ? 'Pausar' : 'Reproducir'}
                    >
                      {a.isPlayingMusic ? <Pause size={28} /> : <Play size={28} style={{ marginLeft: 3 }} />}
                    </button>
                    <button
                      type="button"
                      className="cover-transport-btn"
                      aria-label="Siguiente en sala de escucha"
                      disabled={!transport.hasNext}
                      onClick={transport.next}
                      title="Siguiente"
                    >
                      <SkipForward size={24} />
                    </button>
                  </div>

                  <div className="cover-overlay-volume">
                    <button
                      type="button"
                      className="cover-vol-btn"
                      aria-label={a.musicVolume ? 'Silenciar en la sala' : 'Activar sonido en la sala'}
                      onClick={() => a.setMusicVolume(a.musicVolume ? 0 : 0.5)}
                    >
                      {a.musicVolume ? <Volume2 size={16} /> : <VolumeX size={16} />}
                    </button>
                    <input
                      aria-label="Volumen en la sala"
                      style={{ '--range-fill': a.musicVolume * 100 + '%' } as React.CSSProperties}
                      type="range"
                      min="0"
                      max="1"
                      step=".01"
                      value={a.musicVolume}
                      onChange={e => a.setMusicVolume(Number(e.target.value))}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="quiet-room-details">
              <h2>{cleanMusicDisplayText(track?.title) || 'Elige una canción'}</h2>
              <p>{cleanMusicDisplayText(track?.artist)}</p>
              {track && <MusicTimeline fallbackDuration={track.duration || 0} />}
            </div>
          </div>
        )}

        {effectiveLyricsVisible && (
          <div className="quiet-room-lyrics">
            <LyricsPanel
              dockTarget={dockTarget}
              key={track?.id}
              fullscreen
              onTranslationActiveChange={setSplitTranslation}
              onHide={halfLyricsOnly || videoMode ? undefined : () => setLyrics(false)}
              videoPlayback={videoMode ? { ...videoStatus, time: readVideoTime, seek: seekVideo } : undefined}
            />
          </div>
        )}
      </div>

      {/* Half-screen hover-revealed bottom playback bar */}
      {halfLyricsOnly && track && (
        <div className="room-half-dock-zone" aria-label="Controles de reproducción">
          <div className="room-half-dock-hint" aria-hidden="true" />
          <div className="room-half-dock">
            <div className="room-half-dock-top">
              <div className="room-half-dock-meta">
                <strong>{cleanMusicDisplayText(track.title)}</strong>
                <span>{cleanMusicDisplayText(track.artist)}</span>
              </div>
              <div className="room-half-dock-controls">
                <button
                  type="button"
                  className={`room-half-btn ${track.isFavorite ? 'is-fav' : ''}`}
                  aria-label="Favorita"
                  aria-pressed={track.isFavorite}
                  onClick={() => a.toggleTrackFavorite(track.id)}
                >
                  <Heart size={16} fill={track.isFavorite ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  className="room-half-btn"
                  aria-label="Anterior"
                  disabled={!transport.hasPrevious}
                  onClick={transport.previous}
                >
                  <SkipBack size={18} />
                </button>
                <button
                  type="button"
                  className="room-half-play"
                  aria-label={a.isPlayingMusic ? 'Pausar' : 'Reproducir'}
                  onClick={a.toggleMusicPlayback}
                >
                  {a.isPlayingMusic ? <Pause size={19} /> : <Play size={19} style={{ marginLeft: 2 }} />}
                </button>
                <button
                  type="button"
                  className="room-half-btn"
                  aria-label="Siguiente"
                  disabled={!transport.hasNext}
                  onClick={transport.next}
                >
                  <SkipForward size={18} />
                </button>
                <button
                  type="button"
                  className="room-half-btn"
                  aria-label={a.musicVolume ? 'Silenciar' : 'Activar sonido'}
                  onClick={() => a.setMusicVolume(a.musicVolume ? 0 : 0.5)}
                >
                  {a.musicVolume ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
              </div>
            </div>
            <div className="room-half-dock-timeline">
              <MusicTimeline fallbackDuration={track.duration || 0} />
            </div>
          </div>
        </div>
      )}

      {ctxMenu && (
        <div
          className="quiet-room-ctx-menu"
          role="menu"
          aria-label="Opciones de visualización de la sala"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
        >
          {videoId && (
            <button
              type="button"
              role="menuitem"
              className="quiet-room-ctx-item is-primary"
              onClick={() => {
                setCtxMenu(null);
                if (videoMode) closeVideo();
                else openVideo();
              }}
            >
              {videoMode ? <ImageIcon size={14} /> : <Film size={14} />}
              <span>{videoMode ? 'Volver a la portada' : 'Ver videoclip y letra'}</span>
            </button>
          )}
          {!videoMode && !halfLyricsOnly && (
            <button
              type="button"
              role="menuitem"
              className="quiet-room-ctx-item"
              onClick={() => {
                setCtxMenu(null);
                toggleLyrics();
              }}
            >
              <AlignLeft size={14} />
              <span>{lyrics ? 'Ocultar letra' : 'Mostrar letra'}</span>
            </button>
          )}
          {videoMode && (
            <>
              <div className="quiet-room-ctx-sep" role="separator" />
              <div className="quiet-room-ctx-label">Encuadre del video</div>
              {([
                { id: 'canvas', label: 'Fondo pantalla completa' },
                { id: 'split', label: 'Video enmarcado' },
              ] as const).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={videoStyle === opt.id}
                  className="quiet-room-ctx-item"
                  onClick={() => {
                    setVideoStyle(opt.id);
                    localStorage.setItem('west_room_video_style', opt.id);
                    setCtxMenu(null);
                  }}
                >
                  <Film size={13} />
                  <span>{opt.label}</span>
                  {videoStyle === opt.id && <Check size={13} className="quiet-room-ctx-check" />}
                </button>
              ))}
            </>
          )}
          <div className="quiet-room-ctx-sep" role="separator" />
          <div className="quiet-room-ctx-label">
            <Sparkles size={11} /> Efecto de fondo
          </div>
          {ROOM_EFFECTS.map(option => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              aria-checked={effect === option.id}
              className="quiet-room-ctx-item"
              onClick={() => {
                setEffect(option.id);
                localStorage.setItem('west_room_effect', option.id);
                setCtxMenu(null);
              }}
            >
              <span>{option.label}</span>
              {effect === option.id && <Check size={13} className="quiet-room-ctx-check" />}
            </button>
          ))}
        </div>
      )}
    </section>,
    document.body
  );
}
