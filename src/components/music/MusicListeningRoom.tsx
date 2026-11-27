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
} from 'lucide-react';
import { useAppSlice } from '../../store/AppContext';
import { useCoverPalette } from '../../hooks/useCoverPalette';
import { useMusicTransport } from '../../lib/musicTransport';
import LyricsPanel from './LyricsPanel';
import MusicTimeline from './MusicTimeline';
import SymbioteAuraBackground from './SymbioteAuraBackground';

export default function MusicListeningRoom({ onBack }: { onBack: () => void }) {
  const [lyrics, setLyrics] = useState(() => sessionStorage.getItem('apheka_room_lyrics') === 'true');
  const [splitTranslation, setSplitTranslation] = useState(false);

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
    'toggleMusicPlayback',
    'toggleTrackFavorite',
    'musicVolume',
    'setMusicVolume',
    'updateTrack',
  ]);
  const track = a.tracks.find(t => t.id === a.currentTrackId);
  const cover = track?.coverImage || track?.coverUrl;
  const palette = useCoverPalette(cover);
  const transport = useMusicTransport();
  const dialog = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = document.querySelector('.single-environment') as HTMLElement | null;
    if (root) root.inert = true;
    return () => {
      if (root) root.inert = false;
    };
  }, []);

  useDialogFocus(dialog, true, onBack);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Do not close listening room if a nested modal (e.g. Arreglar letra) is open
      const nestedModal = document.querySelector('.lyrics-fix-backdrop, .desktop-edit-backdrop');
      if (nestedModal) return;
      e.preventDefault();
      onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);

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

  const trackSeed = `${track?.id || 'none'}|${track?.title || ''}|${track?.artist || ''}`;

  return createPortal(
    <section
      ref={dialog}
      className="music-listening-room quiet-room"
      role="dialog"
      aria-modal="true"
      aria-label="Sala de escucha"
      data-lyrics={lyrics}
      data-translated={lyrics && splitTranslation}
      data-ambient={visible && a.isPlayingMusic}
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
      {/* Living multi-color opaque symbiote aura driven by cover palette & track rhythm */}
      <SymbioteAuraBackground
        trackSeed={trackSeed}
        colors={palette?.symbioteColors}
        surfaceColor={palette?.surfaceColor}
        isPlaying={a.isPlayingMusic}
        isYouTube={Boolean(a.youtubeVideoUrl)}
        visible={visible}
      />

      <div className="room-close-zone">
        <button className="room-close" aria-label="Cerrar sala de escucha" title="Cerrar (Esc)" onClick={onBack}>
          <X size={19} />
        </button>
      </div>

      <div className="quiet-room-body">
        <div className="quiet-room-track">
          {/* Borderless enlarged cover with hover-revealed playback controls inside */}
          <div
            className="quiet-room-cover-stage"
            onClick={e => {
              if ((e.target as HTMLElement).closest('button, input')) return;
              toggleLyrics();
            }}
          >
            <div className="quiet-room-cover-media">
              {cover ? (
                <img src={cover} alt={'Portada de ' + (track?.title || 'canción')} decoding="async" />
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
            <h2>{track?.title || 'Elige una canción'}</h2>
            <p>{track?.artist}</p>
            {track && <MusicTimeline fallbackDuration={track.duration || 0} />}
          </div>
        </div>

        {lyrics && (
          <div className="quiet-room-lyrics">
            <LyricsPanel
              key={track?.id}
              fullscreen
              onTranslationActiveChange={setSplitTranslation}
              onHide={() => setLyrics(false)}
            />
          </div>
        )}
      </div>
    </section>,
    document.body
  );
}
