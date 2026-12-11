import { createPortal } from 'react-dom';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import toast from 'react-hot-toast';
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
  Image as ImageIcon,
} from 'lucide-react';
import { globalAudio, useAppSlice, useAppSnapshot } from '../../store/AppContext';
import { useCoverPalette } from '../../hooks/useCoverPalette';
import { useLiveAudioQuality } from '../../lib/audioQualityState';
import { extractVideoSceneTheme, type paletteFromPixels, type VideoSceneTheme } from '../../lib/imagePalette';
import { useMusicTransport } from '../../lib/musicTransport';
import { cleanMusicDisplayText } from '../../lib/textSanitize';
import SongArtwork from './SongArtwork';
import LyricsPanel from './LyricsPanel';
import MusicTimeline from './MusicTimeline';
import SymbioteAuraBackground, { type RoomBackdropMode } from './SymbioteAuraBackground';
import MusicRoomVideo, { type RoomVideoPlayer } from './MusicRoomVideo';
import MusicRoomCanvasClip from './MusicRoomCanvasClip';
import { extractYouTubeId, generalYtControl } from '../../lib/ytEngine';
import {
  getCachedCanvasClip,
  resolveTrackCanvasClip,
  type CanvasClipResult,
} from '../../lib/canvasClip';

type RoomEffect = RoomBackdropMode;
type VideoSession = { id: string; trackId: string; start: number; resumeAudio: boolean };

export default function MusicListeningRoom({ onBack }: { onBack: () => void }) {
  const [lyrics, setLyrics] = useState(() => sessionStorage.getItem('apheka_room_lyrics') === 'true');
  const [splitTranslation, setSplitTranslation] = useState(false);
  const [effect] = useState<RoomEffect>(() => {
    const saved = localStorage.getItem('west_room_effect') as RoomBackdropMode | null;
    return saved === 'still' || saved === 'clear' || saved === 'ambient' || saved === 'reactive' || saved === 'mesh'
      ? saved
      : 'mesh';
  });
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

  const [resolvedClipState, setResolvedClipState] = useState<{ trackId: string; result: CanvasClipResult } | null>(null);
  const [canvasModeEnabled, setCanvasModeEnabled] = useState(false);
  const [pendingIframeTrackId, setPendingIframeTrackId] = useState<string | null>(null);

  const cachedClip = track && !a.settings.musicOffline
    ? getCachedCanvasClip({
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        duration: track.duration,
        directVideoId,
      })
    : null;
  const effectiveClip = cachedClip || (track && resolvedClipState && resolvedClipState.trackId === track.id ? resolvedClipState.result : null);

  useEffect(() => {
    if (!track || a.settings.musicOffline || (!canvasModeEnabled && pendingIframeTrackId !== track.id)) return;
    const hit = getCachedCanvasClip({
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      duration: track.duration,
      directVideoId,
    });
    if (hit) {
      setResolvedClipState({ trackId: track.id, result: hit });
      return;
    }
    const controller = new AbortController();
    void resolveTrackCanvasClip({
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      duration: track.duration,
      directVideoId,
      offline: a.settings.musicOffline,
      signal: controller.signal,
    })
      .then(result => {
        if (!controller.signal.aborted) {
          setResolvedClipState({ trackId: track.id, result });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [track?.id, track?.title, track?.artist, track?.duration, directVideoId, a.settings.musicOffline, canvasModeEnabled, pendingIframeTrackId]);

  const [video, setVideo] = useState<VideoSession | null>(null);
  const videoSession = useRef<VideoSession | null>(null);
  const videoPlayer = useRef<RoomVideoPlayer | null>(null);
  const videoEverPlayed = useRef(false);
  const videoPlaying = useRef(false);
  const [videoStatus, setVideoStatus] = useState({ playing: false, duration: 0, revision: 0 });
  const iframeVideoMode = Boolean(video && video.trackId === track?.id);
  const canvasVideoMode = Boolean(
    canvasModeEnabled &&
      track &&
      !a.settings.musicOffline &&
      !iframeVideoMode &&
      effectiveClip?.kind === 'clip'
  );
  const videoMode = iframeVideoMode || canvasVideoMode;
  const canRequestVideo = !!track && !a.settings.musicOffline && effectiveClip?.kind !== 'none';
  const findingVideo = pendingIframeTrackId === track?.id;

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
    setCanvasModeEnabled(false);
    setPendingIframeTrackId(null);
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

  const startIframeSession = useCallback((targetId: string, trackId: string, fallbackDuration: number) => {
    const state = readState();
    const useEmbeddedClock = state.youtubeVideoUrl && generalYtControl.directAudioTrackId !== trackId;
    const currentTime = useEmbeddedClock ? generalYtControl.getTime?.() : globalAudio.currentTime;
    const start = Number.isFinite(currentTime)
      ? Math.max(0, currentTime!)
      : Math.max(0, state.musicProgress * (state.musicDuration || fallbackDuration || 0));
    const session = { id: targetId, trackId, start, resumeAudio: state.isPlayingMusic };
    videoEverPlayed.current = false;
    videoPlaying.current = false;
    setVideoStatus({ playing: false, duration: 0, revision: 0 });
    setCanvasModeEnabled(false);
    setPendingIframeTrackId(null);
    if (state.isPlayingMusic) state.toggleMusicPlayback();
    videoSession.current = session;
    setVideo(session);
  }, [readState]);

  useEffect(() => {
    if (!pendingIframeTrackId || !track || pendingIframeTrackId !== track.id) return;
    if (!effectiveClip) return;
    if (effectiveClip.kind === 'iframe') {
      startIframeSession(effectiveClip.videoId, track.id, track.duration || 0);
    } else if (effectiveClip.kind === 'clip') {
      setPendingIframeTrackId(null);
      setCanvasModeEnabled(true);
    } else {
      setPendingIframeTrackId(null);
      setCanvasModeEnabled(false);
      toast('No se encontró un videoclip oficial para esta canción');
    }
  }, [pendingIframeTrackId, track, effectiveClip, startIframeSession]);

  const openVideo = useCallback(() => {
    if (!track || a.settings.musicOffline) return;
    if (effectiveClip?.kind === 'iframe') {
      startIframeSession(effectiveClip.videoId, track.id, track.duration || 0);
      return;
    }
    if (effectiveClip?.kind === 'clip') {
      setPendingIframeTrackId(null);
      setCanvasModeEnabled(true);
      return;
    }
    if (effectiveClip?.kind === 'none') {
      setPendingIframeTrackId(null);
      setCanvasModeEnabled(false);
      toast('No se encontró un videoclip oficial para esta canción');
      return;
    }
    // Still resolving in background: wait for genuine video without animating static cover
    setPendingIframeTrackId(track.id);
  }, [track, a.settings.musicOffline, effectiveClip, startIframeSession]);

  useEffect(() => () => closeVideo(), [closeVideo]);
  useEffect(() => {
    if (video && (!iframeVideoMode || a.settings.musicOffline)) closeVideo();
  }, [a.settings.musicOffline, closeVideo, video, iframeVideoMode]);
  useEffect(() => {
    if (canvasModeEnabled && a.settings.musicOffline) setCanvasModeEnabled(false);
  }, [a.settings.musicOffline, canvasModeEnabled]);
  useEffect(() => {
    if (a.isPlayingMusic && videoSession.current) closeVideo();
  }, [a.isPlayingMusic, closeVideo]);
  const closeRoom = useCallback(() => { closeVideo(); onBack(); }, [closeVideo, onBack]);
  const cover = track?.coverImage || track?.coverUrl;
  const palette = useCoverPalette(cover, true);
  const paletteVideoId =
    iframeVideoMode ? video?.id : canvasVideoMode && effectiveClip?.kind === 'clip' ? effectiveClip.paletteVideoId : undefined;
  const clipArtwork = canvasVideoMode && effectiveClip?.kind === 'clip' ? effectiveClip.paletteArtworkUrl : undefined;
  const videoArtwork = clipArtwork || (paletteVideoId ? `https://i.ytimg.com/vi/${paletteVideoId}/mqdefault.jpg` : undefined);
  const videoArtworkPalette = useCoverPalette(videoArtwork);
  const [sceneTheme, setSceneTheme] = useState<{ videoId: string; theme: VideoSceneTheme } | null>(null);
  const [framePalette, setFramePalette] = useState<{ url: string; palette: ReturnType<typeof paletteFromPixels> } | null>(null);
  const videoTheme = sceneTheme?.videoId === paletteVideoId ? sceneTheme?.theme : undefined;
  const activeFramePalette = canvasVideoMode && effectiveClip?.kind === 'clip' && framePalette?.url === effectiveClip.url
    ? framePalette.palette : undefined;

  useEffect(() => {
    if (!paletteVideoId || a.settings.musicOffline) return;
    const controller = new AbortController();
    void extractVideoSceneTheme(paletteVideoId, controller.signal)
      .then(theme => {
        if (!controller.signal.aborted && theme) setSceneTheme({ videoId: paletteVideoId, theme });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [paletteVideoId, a.settings.musicOffline]);

  const activeVideoTheme = videoMode ? videoTheme : null;
  const activePalette = activeFramePalette || activeVideoTheme || (videoMode && videoArtworkPalette) || palette;
  const activeAuraSurface = activePalette?.surfaceColor;
  const activeAuraColors = activeFramePalette?.symbioteColors || activeVideoTheme?.palettes[0] || (videoMode && videoArtworkPalette?.symbioteColors) || palette?.symbioteColors;

  const blendedAuraFrames = useMemo(() => {
    if (activeFramePalette) return [activeFramePalette.symbioteColors];
    if (videoMode && videoTheme?.palettes.length) {
      return videoTheme.palettes.slice(0, 4);
    }
    const base = activeAuraColors;
    if (base && base.length >= 4) {
      return [
        base,
        [base[0], base[2], base[4] || base[1], base[1], base[3]],
      ];
    }
    return undefined;
  }, [activeAuraColors, activeFramePalette, videoMode, videoTheme]);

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
    const x = Math.max(12, Math.min(e.clientX, window.innerWidth - 228));
    const y = Math.max(12, Math.min(e.clientY, window.innerHeight - 68));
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
  const videoIsPlaying = iframeVideoMode ? videoStatus.playing : a.isPlayingMusic;
  const roomPlaying = a.isPlayingMusic || videoStatus.playing;
  const canToggleVideo = Boolean(track && !a.settings.musicOffline);
  const liveQuality = useLiveAudioQuality();
  const audioBadge = liveQuality && liveQuality.trackId === track?.id && liveQuality.qualityLabel ? liveQuality.qualityLabel : '';
  const videoBadge = videoMode && effectiveClip?.kind === 'clip' && effectiveClip.qualityLabel ? effectiveClip.qualityLabel : '';
  const qualitySummary = [audioBadge, videoBadge].filter(Boolean).join(' · ');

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
      data-video-style={videoMode ? 'canvas' : undefined}
      data-translated={effectiveLyricsVisible && splitTranslation}
      data-ambient={effect !== 'clear' && visible && roomPlaying}
      onContextMenu={e => {
        if ((e.target as HTMLElement | null)?.closest('button, input, a, .quiet-room-ctx-menu, .lyrics-hover-dock-zone')) {
          return;
        }
        openContextMenu(e);
      }}
      style={
        {
          '--album-surface': activeAuraSurface || '#0c0f14',
          '--album-secondary': activePalette?.secondaryColor || activePalette?.accentColor || '#1c2430',
          '--album-accent': activePalette?.accentColor || '#dce4ea',
          '--room-text': activePalette?.lyricActiveColor || '#f5f7f8',
          '--room-secondary': activePalette?.lyricSecondaryColor || '#bac5cb',
        } as React.CSSProperties
      }
    >
      {effect !== 'clear' && <SymbioteAuraBackground
        colors={activeAuraColors}
        paletteFrames={blendedAuraFrames}
        surfaceColor={activeAuraSurface}
        isPlaying={roomPlaying}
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
        {videoMode && track ? <div className="quiet-room-video">
          {iframeVideoMode && video ? (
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
          ) : effectiveClip?.kind === 'clip' ? (
            <MusicRoomCanvasClip
              key={effectiveClip.url}
              clip={effectiveClip}
              coverUrl={videoArtwork || cover}
              playing={a.isPlayingMusic}
              letterboxScale={videoTheme?.letterboxScale}
              onFramePalette={(url, palette) => setFramePalette({ url, palette })}
              onStageClick={a.toggleMusicPlayback}
              onStageContextMenu={openContextMenu}
              onFallback={() => {
                setResolvedClipState({ trackId: track.id, result: { kind: 'none' } });
                setCanvasModeEnabled(false);
              }}
            />
          ) : null}
          <div className="quiet-room-video-hover-zone" data-paused={!videoIsPlaying}>
            <div className="quiet-room-video-bar">
              <div className="quiet-room-video-title-bare">
                <h2>{cleanMusicDisplayText(track?.title)}</h2>
                <p>
                  <span>{cleanMusicDisplayText(track?.artist)}</span>
                  {qualitySummary && <span className="quiet-room-quality-badge">{qualitySummary}</span>}
                </p>
              </div>
              <div className="quiet-room-video-nav">
                <button
                  type="button"
                  className={`room-half-btn ${track.isFavorite ? 'is-fav' : ''}`}
                  aria-label="Favorita en video"
                  aria-pressed={track.isFavorite}
                  title={track.isFavorite ? 'Quitar de favoritas' : 'Guardar en favoritas'}
                  onClick={() => a.toggleTrackFavorite(track.id)}
                >
                  <Heart size={16} fill={track.isFavorite ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  className="room-half-btn"
                  aria-label="Anterior en video"
                  title="Anterior"
                  disabled={!transport.hasPrevious}
                  onClick={() => {
                    if (iframeVideoMode) closeVideo();
                    transport.previous();
                  }}
                >
                  <SkipBack size={16} />
                </button>
                <button
                  type="button"
                  className="room-half-play is-compact"
                  aria-label={videoIsPlaying ? 'Pausar video' : 'Reproducir video'}
                  title={videoIsPlaying ? 'Pausar' : 'Reproducir'}
                  onClick={iframeVideoMode ? toggleVideoPlayback : a.toggleMusicPlayback}
                >
                  {videoIsPlaying ? <Pause size={17} /> : <Play size={17} style={{ marginLeft: 2 }} />}
                </button>
                <button
                  type="button"
                  className="room-half-btn"
                  aria-label="Siguiente en video"
                  title="Siguiente"
                  disabled={!transport.hasNext}
                  onClick={() => {
                    if (iframeVideoMode) closeVideo();
                    transport.next();
                  }}
                >
                  <SkipForward size={16} />
                </button>
                <button
                  type="button"
                  className="room-half-btn"
                  aria-label={a.musicVolume ? 'Silenciar video' : 'Activar sonido del video'}
                  title={a.musicVolume ? 'Silenciar' : 'Activar sonido'}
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
                    <div className="cover-overlay-top-left">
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
                      {canRequestVideo && (
                        <button
                          type="button"
                          className="cover-pill-btn cover-video-pill"
                          aria-label="Cambiar a video"
                          disabled={findingVideo}
                          onClick={openVideo}
                          title="Ver videoclip y letra"
                        >
                          <Film size={14} />
                          <span>{findingVideo ? 'Buscando video…' : 'Cambiar a video'}</span>
                        </button>
                      )}
                    </div>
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
              videoPlayback={iframeVideoMode ? { ...videoStatus, time: readVideoTime, seek: seekVideo } : undefined}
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

      {ctxMenu && canToggleVideo && (
        <div
          className="quiet-room-ctx-menu"
          role="menu"
          aria-label="Cambiar vista de la sala"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
        >
          <button
            type="button"
            role="menuitem"
            className="quiet-room-ctx-item is-primary"
            disabled={!videoMode && effectiveClip?.kind === 'none'}
            onClick={() => {
              setCtxMenu(null);
              if (videoMode) closeVideo();
              else openVideo();
            }}
          >
            {videoMode ? <ImageIcon size={14} /> : <Film size={14} />}
            <span>
              {videoMode
                ? 'Volver a la portada'
                : effectiveClip?.kind === 'none'
                  ? 'Sin videoclip disponible'
                  : 'Ver videoclip y letra'}
            </span>
          </button>
        </div>
      )}
    </section>,
    document.body
  );
}
