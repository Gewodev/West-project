import { memo } from 'react';
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useAppSlice, type Track } from '../../../../store/AppContext';
import SongArtwork from '../../../music/SongArtwork';
import { Button } from '../../../ui/kit';
import { useHomeConfig } from '../../HomeConfig';
import type { WidgetProps } from '../../types';
import { WidgetCard, WidgetEmpty } from '../../WidgetCard';
import { FitGrid, useBox, type Box } from './FitGrid';
import { useRecentMusic } from './useRecentMusic';

type Music = ReturnType<typeof useRecentMusic>;

/** Renders once a second while something plays, so it stays a leaf. */
function Progress() {
  const { musicProgress } = useAppSlice(['musicProgress']);
  const value = Math.max(0, Math.min(1, Number.isFinite(musicProgress) ? musicProgress : 0));
  return <span className="wv-track-progress" role="progressbar" aria-label="Avance de la canción" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}><i style={{ transform: `scaleX(${value})` }} /></span>;
}

const artistOf = (track: Track) => track.artist || 'Artista desconocido';
const playLabel = (track: Track, playing: boolean) => `${playing ? 'Pausar' : 'Reproducir'} ${track.title}`;
const PlayIcon = ({ playing, size }: { playing: boolean; size: number }) => (playing
  ? <Pause size={size} fill="currentColor" strokeWidth={0} />
  : <Play size={size} fill="currentColor" strokeWidth={0} className="wv-play-icon" />);

interface CoverLayout { place: 'full' | 'above' | 'beside'; controls: 'art' | 'text'; recents: boolean }
/**
 * Where the artwork goes so that it never loses more than a third of its height:
 * over the whole card when the card is close to a square, and whole beside or above the text when not.
 */
function coverLayout({ width, height }: Box): CoverLayout {
  const panel = width - height;
  if (!width) return { place: 'full', controls: 'art', recents: false };
  if (width / height < .8) return { place: 'above', controls: -panel >= 128 ? 'text' : 'art', recents: false };
  if (panel >= 140) return { place: 'beside', controls: 'text', recents: panel >= 400 };
  if (width >= 220 && width / height >= 1.55) return { place: 'beside', controls: 'art', recents: false };
  return { place: 'full', controls: 'art', recents: false };
}

function Cover({ music, always }: { music: Music; always: boolean }) {
  const [ref, box] = useBox<HTMLDivElement>();
  const track = music.recent[0];
  const playing = music.isPlaying(track);
  const { place, controls, recents } = coverLayout(box);
  const others = music.recent.slice(1);
  return (
    <div ref={ref} className="wv-cover" data-place={place} data-controls={controls} data-always={always || undefined} data-recents={(recents && others.length > 0) || undefined}>
      <span className="wv-cover-art west-home-music-art" aria-hidden="true"><SongArtwork track={track} size="fill" eager /></span>
      <button type="button" className="unstyled-btn wv-btn wv-cover-title" title={`${track.title}, ${artistOf(track)}`} aria-label={`${track.title}, ${artistOf(track)}. Abrir Música`} onClick={music.openMusic}>
        <strong>{track.title}</strong>
        <span>{artistOf(track)}</span>
      </button>
      {music.currentTrackId === track.id && <Progress />}
      <div className="wv-cover-controls west-home-music-controls">
        {others.length > 0 && <button type="button" className="unstyled-btn" aria-label="Canción anterior" onClick={() => music.step(-1)}><SkipBack size={15} fill="currentColor" /></button>}
        <button type="button" className="unstyled-btn wv-cover-play" aria-label={playLabel(track, playing)} onClick={() => music.toggle(track)}><PlayIcon playing={playing} size={17} /></button>
        {others.length > 0 && <button type="button" className="unstyled-btn" aria-label="Siguiente canción" onClick={() => music.step(1)}><SkipForward size={15} fill="currentColor" /></button>}
      </div>
      {recents && others.length > 0 && (
        <FitGrid items={others} row={[40, 58]} gap={4} columnWidth={190} className="wv-cover-recents" label="Escuchado antes"
          render={item => (
            <li key={item.id}>
              <button type="button" className="unstyled-btn wv-btn wh-row wv-hover" title={item.title} aria-label={playLabel(item, false)} onClick={() => music.toggle(item)}>
                <span className="wv-thumb"><SongArtwork track={item} size="fill" /></span>
                <span className="wh-row-text"><b>{item.title}</b><small>{artistOf(item)}</small></span>
              </button>
            </li>
          )} />
      )}
    </div>
  );
}

const TILE_TEXT = 42;
const TILE_GAP = 14;
/** Rows and columns that give the artwork the most surface. Two songs win over one a bit larger. */
function tilesFor({ width, height }: Box, count: number) {
  let best = { columns: 1, rows: 1, size: 0 }, bestScore = 0;
  for (let rows = 1; rows <= 3; rows++) {
    const tallest = (height - TILE_GAP * (rows - 1)) / rows - TILE_TEXT;
    for (let columns = 1; columns * rows <= count; columns++) {
      const size = Math.floor(Math.min(tallest, (width - TILE_GAP * (columns - 1)) / columns));
      const score = size * size * columns * rows * (columns * rows > 1 ? 1.2 : 1);
      if (size >= 64 && score > bestScore) { best = { columns, rows, size }; bestScore = score; }
    }
  }
  const spare = best.columns > 1 ? (width - best.size * best.columns) / (best.columns - 1) : 0;
  return { ...best, gap: Math.min(30, spare) };
}

function Carousel({ music }: { music: Music }) {
  const [ref, box] = useBox<HTMLUListElement>();
  const { columns, rows, size, gap } = tilesFor(box, music.recent.length);
  return (
    <ul ref={ref} className="wv-tiles" style={{ gridTemplateColumns: `repeat(${columns}, ${size}px)`, gridAutoRows: size + TILE_TEXT, columnGap: gap }}>
      {size > 0 && music.recent.slice(0, columns * rows).map(track => {
        const playing = music.isPlaying(track);
        return (
          <li key={track.id}>
            <button type="button" className="unstyled-btn wv-btn wv-tile" data-playing={playing || undefined} title={track.title} aria-label={playLabel(track, playing)} onClick={() => music.toggle(track)}>
              <span className="wv-tile-art" style={{ height: size }}>
                <SongArtwork track={track} size="fill" />
                <i aria-hidden="true"><PlayIcon playing={playing} size={14} /></i>
              </span>
              <strong>{track.title}</strong>
              <span>{artistOf(track)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export const Musica = memo(function Musica({ h }: WidgetProps) {
  const { config } = useHomeConfig();
  const music = useRecentMusic();
  const style = config.musicWidgetStyle || 'carrusel';
  if (!music.recent.length) {
    return (
      <WidgetCard title="Música">
        <WidgetEmpty action={<Button size="sm" onClick={music.openMusic}>Abrir Música</Button>}>Aquí verás lo último que escuches.</WidgetEmpty>
      </WidgetCard>
    );
  }
  if (style === 'carrusel' && h >= 3) return <WidgetCard title="Música reciente" plain><Carousel music={music} /></WidgetCard>;
  return <WidgetCard title="Música" plain flush><Cover music={music} always={style === 'reproductor'} /></WidgetCard>;
});
