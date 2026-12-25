import { memo, type ReactNode } from 'react';
import { ArrowDownCircle, Heart, MoreHorizontal, Pause, Play } from 'lucide-react';
import type { Track } from '../../store/AppContext';
import { canPlayOffline } from '../../lib/musicAvailability';
import SongArtwork from './SongArtwork';

export const songLength = (seconds: number) => {
  const total = Math.max(0, Math.round(seconds || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
};

/** "32 canciones, 1 h 52 min" for the head of any list. */
export function listLength(tracks: Array<{ duration?: number }>): string {
  const count = `${tracks.length.toLocaleString('es')} ${tracks.length === 1 ? 'canción' : 'canciones'}`;
  const minutes = Math.round(tracks.reduce((sum, track) => sum + (track.duration || 0), 0) / 60);
  if (!minutes) return count;
  const hours = Math.floor(minutes / 60);
  return `${count}, ${hours ? `${hours.toLocaleString('es')} h ${minutes % 60} min` : `${minutes} min`}`;
}

export type SongRowProps = {
  track: Track;
  current: boolean;
  playing: boolean;
  disabled?: boolean;
  card?: boolean;
  /** Shown before the cover: a position or a drag handle. */
  lead?: ReactNode;
  /** A tool of this particular list, before the options. */
  extra?: ReactNode;
  onPlay: (track: Track) => void;
  onMore?: (track: Track) => void;
  onFavorite?: (id: string) => void;
};

/** One song, the same in every list. Only the row that changes is painted again. */
const MusicSongRow = memo(function MusicSongRow({ track, current, playing, disabled, card, lead, extra, onPlay, onMore, onFavorite }: SongRowProps) {
  const sounding = current && playing;
  return (
    <article className="msc-song" data-card={card || undefined} data-current={current || undefined}>
      {lead}
      <button type="button" className="unstyled-btn msc-song-art" aria-label={(sounding ? 'Pausar ' : 'Reproducir ') + track.title} disabled={disabled} onClick={() => onPlay(track)}>
        <SongArtwork track={track} size="fill" />
        <span className="msc-song-cue">
          {sounding && <i className="msc-bars" aria-hidden="true"><b /><b /><b /></i>}
          {sounding ? <Pause size={18} fill="currentColor" strokeWidth={0} /> : <Play size={18} fill="currentColor" strokeWidth={0} />}
        </span>
      </button>
      <button type="button" className="unstyled-btn msc-song-name" disabled={disabled} onClick={() => onPlay(track)}>
        <strong title={track.title}>{track.title}</strong>
        <small>{track.artist || 'Sin artista'}</small>
      </button>
      {track.source !== 'local' && canPlayOffline(track) && (
        <span className="msc-song-saved" title="Disponible sin conexión"><ArrowDownCircle size={14} aria-label="Disponible sin conexión" /></span>
      )}
      <span className="msc-song-time">{songLength(track.duration)}</span>
      {onFavorite && (
        <button type="button" className="unstyled-btn msc-song-tool" data-on={track.isFavorite || undefined} aria-pressed={!!track.isFavorite}
          aria-label={(track.isFavorite ? 'Quitar favorita: ' : 'Guardar favorita: ') + track.title} onClick={() => onFavorite(track.id)}>
          <Heart size={17} fill={track.isFavorite ? 'currentColor' : 'none'} />
        </button>
      )}
      {extra}
      {onMore && (
        <button type="button" className="unstyled-btn msc-song-tool" aria-label={'Opciones de ' + track.title} onClick={() => onMore(track)}>
          <MoreHorizontal size={18} />
        </button>
      )}
    </article>
  );
});
export default MusicSongRow;
